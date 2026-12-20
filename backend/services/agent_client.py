"""
services/agent_client.py — HTTP/HTTPS client for Vigil remote agents.

Owns:
  - URL construction          (_agent_url)
  - mTLS context creation     (build_tls_context)
  - Agent HTTP request        (agent_request)
  - Agent health check        (agent_health)
  - Agent access check        (agent_check_path)
  - Structured agent errors   (AgentError)

Extracted from routes/hosts.py in v2.5.

v3.0.1: agent errors keep their machine code + exact fix command instead of
being flattened ("HTTP 404" used to be reported as "endpoint not found" even
when the agent was really saying "no compose file in that folder").

All functions are pure network/TLS concerns with no Flask request or
response objects. They receive ORM objects (Host) and plain values;
they return dicts or raise RuntimeError on failure.
"""

import json
import logging
import re
import ssl
import urllib.error
import urllib.request

from pathlib import Path

from models import Host

log = logging.getLogger(__name__)

AGENT_TIMEOUT_READ  = 30   # seconds — /health and /read (fast operations)
AGENT_TIMEOUT_WRITE = 180  # seconds — /write and /revert (docker compose up)


class AgentError(RuntimeError):
    """
    A failure talking to (or reported by) a Vigil agent.

    Subclasses RuntimeError so every existing `except RuntimeError` keeps
    working.  `str(err)` is the full user-facing text, including the exact
    command to run when the agent supplied one.

    Attributes:
        code     machine-readable reason ("no_compose_file", "dir_no_access", …)
        status   HTTP status returned by the agent (None for network errors)
        fix      command / instruction that resolves the problem ("" if unknown)
        details  extra data from the agent (e.g. {"candidates": [...]})
    """

    def __init__(self, message: str, *, code: str = "", status: int | None = None,
                 fix: str = "", details: dict | None = None):
        self.message = message
        self.code    = code
        self.status  = status
        self.fix     = fix
        self.details = details or {}
        super().__init__(f"{message}\n\nFix: {fix}" if fix else message)


# Codes an agent can return that already carry a complete, actionable message.
# update_executor passes these straight to the user instead of re-wording them.
ACTIONABLE_CODES = frozenset({
    "path_not_allowed", "dir_not_found", "dir_no_access", "no_compose_file",
    "compose_not_readable", "compose_not_writable", "readonly_fs",
    "backup_dir_unwritable", "backup_failed", "backup_not_allowed", "backup_not_found",
    "docker_not_found", "compose_not_found", "docker_permission", "docker_daemon_down",
    "docker_timeout", "compose_failed", "compose_timeout",
    "pyyaml_missing", "invalid_yaml", "invalid_compose", "agent_outdated",
})


def _legacy_code(message: str) -> str:
    """Agents older than 2.1 send plain messages without a code — recognise them."""
    low = message.lower()
    if low.startswith("path not allowed"):
        return "path_not_allowed"
    if "no docker-compose.yml found" in low:
        return "no_compose_file"
    if "permission denied reading" in low:
        return "compose_not_readable"
    if "permission denied writing" in low or "cannot write backup" in low:
        return "compose_not_writable"
    if "cannot create backup directory" in low:
        return "backup_dir_unwritable"
    if "pyyaml is not installed" in low:
        return "pyyaml_missing"
    return ""


_LEGACY_FIX = {
    "path_not_allowed": ("Add the folder's parent to 'allowed_base' in /etc/vigil-agent/config.yml "
                         "on that host (comma-separated for several) and run: sudo systemctl restart vigil-agent. "
                         "Upgrading the agent (re-run its installer) adds the one-step 'vigil-setup --allow'."),
    "no_compose_file":  ("Set the install path to the folder that CONTAINS docker-compose.yml "
                         "(not the app's data/config folder)."),
    "compose_not_readable": "Upgrade the agent (re-run its installer → Upgrade), then: sudo vigil-setup <folder>",
    "compose_not_writable": "Upgrade the agent (re-run its installer → Upgrade), then: sudo vigil-setup <folder>",
    "backup_dir_unwritable": "Upgrade the agent (re-run its installer → Upgrade), then: sudo vigil-setup <folder>",
}


def _error_from_http(status: int, path: str, body: str) -> AgentError:
    """Turn an HTTP error answer from the agent into an AgentError — without losing its message."""
    payload: dict = {}
    try:
        parsed = json.loads(body)
        if isinstance(parsed, dict):
            payload = parsed
    except ValueError:
        pass

    message = str(payload.get("error") or "").strip()
    code    = str(payload.get("code") or "")
    fix     = str(payload.get("fix") or "")
    details = payload.get("details") if isinstance(payload.get("details"), dict) else {}

    if status == 401:
        return AgentError("Agent rejected the token — regenerate the host token in Settings → Agents.",
                          code="bad_token", status=401)

    # An old agent answers an unknown URL with exactly {"error": "Not found"}.
    if status == 404 and (not message or message == "Not found" or code == "unknown_endpoint"):
        return AgentError(
            f"This agent does not support '{path}'. It is either an older Vigil agent or "
            f"something else is answering on that port.",
            code="agent_outdated", status=404,
            fix="Re-run the agent installer on that host and choose 'Upgrade' (keeps your token and certificates).")

    if message:
        code = code or _legacy_code(message)
        if not fix and not payload.get("code"):
            fix = _LEGACY_FIX.get(code, "")
        return AgentError(message, code=code or "agent_error", status=status, fix=fix, details=details)

    if status == 403:
        return AgentError("Agent denied access — check the token matches the one installed on the agent.",
                          code="forbidden", status=403)
    return AgentError(f"Agent returned HTTP {status}: {body[:200]}", code="agent_error", status=status)


def _agent_url(host: Host, path: str) -> str:
    """Build the full URL for an agent endpoint."""
    scheme = "https" if host.tls_enabled else "http"
    return f"{scheme}://{host.ip}:{host.port}{path}"


def build_tls_context(host: Host) -> ssl.SSLContext | None:
    """
    Build a mutual TLS SSL context for outbound connections to an agent.

    - Verifies the agent's certificate against Vigil's Private CA.
    - Presents Vigil's own client certificate so the agent can verify Vigil.

    Returns None if TLS is not enabled for this host.
    Raises RuntimeError if TLS is enabled but the context cannot be built
    (e.g. CA cert or client cert files are missing).
    """
    if not host.tls_enabled:
        return None
    from ca import _ca_cert_path, vigil_client_cert_paths, ensure_vigil_client_cert
    try:
        cert_path, key_path = vigil_client_cert_paths()
        if not cert_path.exists() or not key_path.exists():
            ensure_vigil_client_cert()
        if not _ca_cert_path().exists():
            raise FileNotFoundError(f"CA cert not found at {_ca_cert_path()}")
        ctx = ssl.create_default_context()
        ctx.load_verify_locations(str(_ca_cert_path()))
        ctx.load_cert_chain(str(cert_path), str(key_path))
        ctx.check_hostname = False
        ctx.verify_mode    = ssl.CERT_REQUIRED
        return ctx
    except Exception as e:
        log.error("Could not create TLS context for host %d: %s", host.id, e)
        raise RuntimeError(
            f"TLS is enabled for this host but the client certificate could not be "
            f"loaded: {e}. Check backend logs and try restarting Vigil."
        )


def agent_request(
    host: Host,
    path: str,
    token: str,
    payload: dict | None = None,
) -> dict:
    """
    POST to an agent endpoint and return the parsed JSON response.

    Uses a longer timeout for write/revert operations since docker compose
    up can take minutes when pulling a new image layer.

    Raises RuntimeError with a human-readable message on any failure.
    """
    url     = _agent_url(host, path)
    data    = json.dumps(payload or {}).encode()
    ssl_ctx = build_tls_context(host)
    is_write = path in ("/write", "/revert")
    timeout  = AGENT_TIMEOUT_WRITE if is_write else AGENT_TIMEOUT_READ

    log.info("[AGENT] %s %s://%s:%s%s (timeout=%ds)",
             "POST", "https" if host.tls_enabled else "http",
             host.ip, host.port, path, timeout)

    req = urllib.request.Request(
        url,
        data=data,
        headers={
            "Content-Type":  "application/json",
            "X-Vigil-Token": token,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ssl_ctx) as resp:
            result = json.loads(resp.read().decode())
            log.info("[AGENT] %s %s → 200 OK", "POST", path)
            return result

    except urllib.error.HTTPError as e:
        body = e.read().decode(errors="replace")
        log.error("[AGENT] %s %s → HTTP %d: %s", "POST", path, e.code, body)
        raise _error_from_http(e.code, path, body)

    except urllib.error.URLError as e:
        reason = str(e.reason)
        log.error("[AGENT] %s %s → URLError: %s", "POST", path, reason)
        # timed out
        if "timed out" in reason.lower() or "timeout" in reason.lower():
            if is_write:
                raise AgentError(
                    f"[TIMEOUT] Agent did not respond within {AGENT_TIMEOUT_WRITE}s. "
                    "Docker Compose may still be running on the remote host — "
                    "check the agent logs before retrying.", code="timeout")
            raise AgentError(
                f"Agent unreachable — connection timed out after {AGENT_TIMEOUT_READ}s. "
                "Verify the agent is running and the host IP/port are correct.", code="timeout")
        # connection refused
        if "connection refused" in reason.lower():
            raise AgentError(
                f"Agent offline — connection refused at {host.ip}:{host.port}. "
                "Ensure the vigil-agent service is running on the remote host.", code="offline")
        # name resolution
        if "name or service not known" in reason.lower() or "nodename nor servname" in reason.lower():
            raise AgentError(
                f"Cannot resolve host '{host.ip}' — check the hostname/IP in Settings → Agents.",
                code="dns")
        raise AgentError(f"Agent unreachable: {reason}", code="unreachable")

    except TimeoutError:
        log.error("[TIMEOUT] %s %s exceeded %ds", "POST", path, timeout)
        raise AgentError(
            f"[TIMEOUT] Request to agent timed out after {timeout}s. "
            "The agent may be overloaded or unreachable.", code="timeout")
    except AgentError:
        raise
    except Exception as e:
        log.error("[AGENT] Unexpected error on %s %s: %s", "POST", path, e)
        raise AgentError(str(e), code="unexpected")


def agent_health(host: Host, token: str) -> dict:
    """
    GET /health on the agent and return the parsed JSON response.
    Raises RuntimeError on failure.
    """
    url     = _agent_url(host, "/health")
    ssl_ctx = build_tls_context(host)
    req     = urllib.request.Request(
        url,
        headers={"X-Vigil-Token": token},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=AGENT_TIMEOUT_READ,
                                    context=ssl_ctx) as resp:
            return json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        raise _error_from_http(e.code, "/health", e.read().decode(errors="replace"))
    except Exception as e:
        raise AgentError(str(e), code="unreachable")


def bundled_agent_version() -> str:
    """Version of the agent script that this Vigil serves at /agent/vigil-agent.py ('' if unknown)."""
    here = Path(__file__).resolve()
    for p in (Path("/app/agent/vigil-agent.py"),
              here.parents[2] / "agent" / "vigil-agent.py",
              Path("/opt/vigil/agent/vigil-agent.py")):
        try:
            m = re.search(r'^VERSION\s*=\s*"([^"]+)"', p.read_text(), re.M)
            if m:
                return m.group(1)
        except OSError:
            continue
    return ""


def _version_tuple(v: str) -> tuple:
    return tuple(int(x) if x.isdigit() else 0 for x in re.split(r"[.\-]", v or "0"))


def agent_is_outdated(agent_version: str) -> bool:
    latest = bundled_agent_version()
    return bool(latest) and _version_tuple(agent_version) < _version_tuple(latest)


def agent_check_path(host: Host, token: str, path: str) -> dict:
    """
    Ask the agent whether it can use `path` (read, write, back up, restart).

    Returns the agent's report:
        {"ok": bool, "checks": [...], "error": str, "code": str, "fix": str, "candidates": [...]}

    Agents older than 2.1 have no /check endpoint — fall back to a plain /read
    so the user still gets a real answer instead of an error.
    """
    try:
        return agent_request(host, "/check", token, {"path": path})
    except AgentError as e:
        if e.code != "agent_outdated":
            raise
    try:
        resp = agent_request(host, "/read", token, {"path": path})
    except AgentError as e:
        if e.code in ("agent_outdated", "bad_token", "offline", "timeout", "dns", "unreachable"):
            raise
        return {"ok": False, "path": path, "error": e.message, "code": e.code, "fix": e.fix,
                "candidates": e.details.get("candidates", []), "legacy_agent": True, "checks": []}
    return {"ok": True, "path": path, "compose_file": resp.get("path", ""), "legacy_agent": True,
            "checks": [], "note": "Read access confirmed. Upgrade the agent for full write/backup/Docker checks."}


# ── Error explanation (used by services/update_executor.py) ─────────────────────

def explain_read_error(e: RuntimeError, host, entry) -> str:
    """
    Turn a failed /read into the message the user sees.

    Agent-supplied explanations (code in ACTIONABLE_CODES) are passed through
    untouched — the agent knows exactly which step failed and what fixes it.
    Never guess from words such as "403" or "not found": that is how a missing
    compose file used to be reported as "endpoint not found".
    """
    code = getattr(e, "code", "")
    text = str(e)
    if code == "bad_token":
        return f"Agent token invalid or expired — regenerate the token for '{host.name}' in Settings → Agents."
    if code in ACTIONABLE_CODES:
        return f"Could not read the compose file for '{entry.name}' on '{host.name}' " \
               f"(install path: {entry.install_path or 'not set'}).\n\n{text}"
    if code == "timeout":
        return f"Agent unreachable — connection timed out reading compose file from '{host.name}'. Check the agent is online."
    if code == "offline":
        return f"Agent offline — could not connect to '{host.name}' ({host.ip}:{host.port})."
    return f"Could not read compose file from '{host.name}': {text}"


def explain_write_error(e: RuntimeError, host) -> str:
    """Turn a failed /write into the message the user sees (see explain_read_error)."""
    code = getattr(e, "code", "")
    text = str(e)
    low  = text.lower()
    if code == "bad_token":
        return f"Agent token invalid or expired — regenerate the token for '{host.name}' in Settings → Agents."
    if code in ACTIONABLE_CODES:
        return f"Update failed on '{host.name}'.\n\n{text}"
    if code == "timeout" or "TIMEOUT" in text or "timed out" in low:
        return (f"Update timed out on '{host.name}'. Docker Compose may still be running — "
                f"check agent logs before retrying.")
    return f"Compose restart failed on '{host.name}': {text}"
