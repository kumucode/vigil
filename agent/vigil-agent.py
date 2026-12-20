#!/usr/bin/env python3
"""
vigil-agent.py — Lightweight Vigil remote agent (v2.1).

Exposes a minimal HTTP API so Vigil can read, write, and restart
docker-compose services on this host.  Only files under the allowed
folders can be touched.  All requests require a matching X-Vigil-Token
header.

Endpoints:
  GET  /health      — liveness + identity (version, user, allowed folders)
  POST /read        — read the compose file of a directory
  POST /write       — write new compose content + restart service
  POST /revert      — restore a specific backup file + restart service
  POST /check       — dry-run permission report for a directory (changes nothing)

Every failure is answered with a JSON body of the form
    {"error": "<human sentence>", "code": "<machine code>",
     "fix": "<exact command to run>", "details": {...}}
so Vigil can show the user precisely what is wrong and how to fix it,
instead of a generic "not found".

Command line (no server is started):
  vigil-agent.py --check /path/to/app     permission report for one folder
  vigil-agent.py --discover               list compose folders under allowed paths
  vigil-agent.py --version

Config file: /etc/vigil-agent/config.yml
  token:        vigil-xxxx...    (plaintext, chmod 600)
  allowed_base: /home            (one folder, or several separated by commas)
  bind_address: 0.0.0.0
  port:         7777
"""

from __future__ import annotations

import difflib
import hmac
import json
import logging
import os
import pwd
import shlex
import shutil
import socket
import ssl
import subprocess
import sys
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

VERSION = "2.1"
CAPABILITIES = ("read", "write", "revert", "check")

# Compose file names the agent understands. The first two are the historic
# names (checked first so existing behaviour never changes); the last two are
# the names Docker Compose v2 prefers for new projects.
COMPOSE_NAMES = ("docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml")

# ── Config ────────────────────────────────────────────────────────────────────

CONFIG_PATH    = os.environ.get("VIGIL_CONFIG", "/etc/vigil-agent/config.yml")
BACKUP_DIR     = ".vigil-backups"
MAX_BACKUPS    = 10
MAX_BODY_BYTES = 10 * 1024 * 1024   # 10 MB — reject oversized requests

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] vigil-agent: %(message)s",
)
log = logging.getLogger(__name__)


def _load_config() -> dict:
    try:
        import yaml
        with open(CONFIG_PATH) as f:
            return yaml.safe_load(f) or {}
    except ImportError:
        # fallback: simple key: value parser
        cfg = {}
        with open(CONFIG_PATH) as f:
            for line in f:
                line = line.strip()
                if ":" in line and not line.startswith("#"):
                    k, _, v = line.partition(":")
                    cfg[k.strip()] = v.strip()
        return cfg
    except FileNotFoundError:
        log.error("Config not found at %s", CONFIG_PATH)
        sys.exit(1)


def _parse_bases(raw) -> list[Path]:
    """allowed_base may be one path, a comma-separated string, or a YAML list."""
    if isinstance(raw, (list, tuple)):
        items = [str(x) for x in raw]
    else:
        items = str(raw if raw else "/home").replace(";", ",").split(",")
    bases: list[Path] = []
    for item in items:
        item = item.strip()
        if not item:
            continue
        try:
            p = Path(item).resolve()
        except (OSError, RuntimeError):
            continue
        if p not in bases:
            bases.append(p)
    return bases or [Path("/home")]


CFG           = _load_config()
TOKEN         = str(CFG.get("token", "") or "")
ALLOWED_BASES = _parse_bases(CFG.get("allowed_base", "/home"))
ALLOWED_BASE  = ALLOWED_BASES[0]          # kept for backwards compatibility
BIND_ADDR     = CFG.get("bind_address", "0.0.0.0")
PORT          = int(CFG.get("port", 7777))
# How long `docker compose up -d` may run before the agent gives up.
# Must stay BELOW the backend's AGENT_TIMEOUT_WRITE (180s) if you want the
# agent's own error message to reach Vigil; raise both together for very
# slow hosts. Configurable via compose_timeout in config.yml.
COMPOSE_TIMEOUT = int(CFG.get("compose_timeout", 300))

if not TOKEN:
    log.error("No token configured. Set 'token' in %s", CONFIG_PATH)
    sys.exit(1)


# ── Structured failures ───────────────────────────────────────────────────────

class AgentFailure(Exception):
    """An expected, explainable failure that is reported to Vigil as JSON."""

    def __init__(self, status: int, code: str, message: str,
                 fix: str = "", details: dict | None = None):
        super().__init__(message)
        self.status  = status
        self.code    = code
        self.message = message
        self.fix     = fix
        self.details = details or {}

    def body(self) -> dict:
        out = {"error": self.message, "code": self.code}
        if self.fix:
            out["fix"] = self.fix
        if self.details:
            out["details"] = self.details
        return out


def _agent_user() -> str:
    try:
        return pwd.getpwuid(os.geteuid()).pw_name
    except KeyError:
        return str(os.geteuid())


def _bases_text() -> str:
    return ", ".join(str(b) for b in ALLOWED_BASES)


def _grant_fix(path) -> str:
    """The one command that fixes nearly every permission problem."""
    return (f"sudo vigil-setup {shlex.quote(str(path))}\n"
            f"(command not found? re-run the Vigil agent installer — choose "
            f"'Upgrade' and it installs vigil-setup without changing your token)")


# ── Security helpers ──────────────────────────────────────────────────────────

def _check_token(req_token: str) -> bool:
    """Constant-time comparison — prevents timing-based token guessing."""
    return hmac.compare_digest(req_token.encode(), TOKEN.encode())


def _under_base(p: Path) -> bool:
    for base in ALLOWED_BASES:
        try:
            p.relative_to(base)
            return True
        except ValueError:
            continue
    return False


def _safe_path(directory) -> Path | None:
    """
    Resolve the directory and verify it is under an allowed folder.
    Returns the resolved Path or None if the path is rejected.

    A path that points straight at a compose file is accepted and mapped
    to the folder that contains it.
    """
    if not directory or not isinstance(directory, str):
        return None
    try:
        p = Path(directory).resolve()
        if p.name in COMPOSE_NAMES and not os.path.isdir(p):
            p = p.parent
    except (OSError, RuntimeError):
        return None
    return p if _under_base(p) else None


# ── Filesystem diagnosis ──────────────────────────────────────────────────────
# Python's Path.exists()/is_file() return False (or raise, depending on the
# Python version) when a PARENT folder is not traversable. That used to look
# exactly like "file does not exist". These helpers tell the two apart.

def _probe_dir(d: Path) -> tuple[str, Path]:
    """
    Walk down to `d` one component at a time.
    Returns ("ok", d), ("missing", first-missing-part) or
    ("blocked", folder-the-agent-cannot-enter).
    """
    cur = Path(d.anchor or "/")
    for part in d.parts[1:]:
        nxt = cur / part
        try:
            os.stat(nxt)
        except PermissionError:
            return "blocked", cur
        except OSError:                      # ENOENT, ENOTDIR, ...
            return "missing", nxt
        cur = nxt
    if not os.path.isdir(d):
        return "missing", d
    if not os.access(d, os.X_OK):
        return "blocked", d
    return "ok", d


def _find_compose(d: Path) -> Path | None:
    for name in COMPOSE_NAMES:
        p = d / name
        if os.path.isfile(p):
            return p
    return None


def _is_readonly_fs(p: Path) -> bool:
    try:
        return bool(os.statvfs(p).f_flag & os.ST_RDONLY)
    except OSError:
        return False


SKIP_DIRS = {"node_modules", "__pycache__", "proc", "sys", "lost+found", "venv", ".venv"}


def _walk_compose(root: Path, max_depth: int, deadline: float, max_dirs: int = 3000):
    """Yield (folder, compose-file-name) pairs below `root`, bounded in depth, count and time."""
    base_depth, seen = len(root.parts), 0
    for dirpath, dirnames, filenames in os.walk(root, onerror=lambda _e: None):
        seen += 1
        if seen > max_dirs or time.monotonic() > deadline:
            return
        depth = len(Path(dirpath).parts) - base_depth
        if depth >= max_depth:
            dirnames[:] = []
        else:
            dirnames[:] = [d for d in dirnames if not d.startswith(".") and d not in SKIP_DIRS]
        for name in COMPOSE_NAMES:
            if name in filenames:
                yield Path(dirpath), name
                break


def _mentions(compose: Path, needle: str) -> bool:
    try:
        if compose.stat().st_size > 512 * 1024:
            return False
        return needle in compose.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return False


def _similar_dirs(path: Path) -> list[str]:
    """Sibling folders whose name is close to `path.name` (catches typos)."""
    try:
        names = [n for n in os.listdir(path.parent) if os.path.isdir(path.parent / n)]
    except OSError:
        return []
    return [str(path.parent / n)
            for n in difflib.get_close_matches(path.name, names, n=3, cutoff=0.7)
            if n != path.name]


def _find_candidates(path: Path) -> list[dict]:
    """
    Where might the compose file the user is looking for actually be?
    Ordered most-likely first, de-duplicated, at most 8 entries.
    """
    found: dict[str, dict] = {}
    deadline = time.monotonic() + 2.5

    def add(folder: Path, name: str, reason: str) -> None:
        found.setdefault(str(folder), {"path": str(folder), "file": name, "reason": reason})

    # 1) the compose file is in a folder that mounts the path the user gave us
    #    (typical when the user typed the app's DATA folder instead of its compose folder)
    needle = str(path)
    for base in ALLOWED_BASES:
        for folder, name in _walk_compose(base, 4, deadline):
            if _mentions(folder / name, needle):
                add(folder, name, "its compose file mounts this folder")
    # 2) a folder with a very similar name (typos such as boockstack/bookstack)
    for sib in _similar_dirs(path):
        hit = _find_compose(Path(sib))
        if hit:
            add(Path(sib), hit.name, "similar folder name")
    # 3) just inside the folder
    if os.path.isdir(path):
        for folder, name in _walk_compose(path, 2, deadline):
            add(folder, name, "inside this folder")
    # 4) parent folders
    parent = path.parent
    for _ in range(3):
        if not _under_base(parent):
            break
        hit = _find_compose(parent)
        if hit:
            add(parent, hit.name, "parent folder")
        parent = parent.parent
    order = {"its compose file mounts this folder": 0, "similar folder name": 1,
             "inside this folder": 2, "parent folder": 3}
    return sorted(found.values(), key=lambda c: order.get(c["reason"], 9))[:8]


def _locate(directory) -> tuple[Path, Path]:
    """
    Resolve `directory` to (folder, compose file) or raise an AgentFailure that
    explains exactly which step failed and what to do about it.
    """
    user = _agent_user()
    safe = _safe_path(directory)
    if safe is None:
        raise AgentFailure(
            403, "path_not_allowed",
            f"'{directory}' is outside the folders this agent may use ({_bases_text()}).",
            fix=(f"Allow it:  sudo vigil-setup --allow {shlex.quote(str(directory))}\n"
                 f"or choose a folder inside: {_bases_text()}"),
            details={"allowed": [str(b) for b in ALLOWED_BASES]},
        )

    state, at = _probe_dir(safe)
    if state == "missing":
        similar = _similar_dirs(safe)
        hint = f" Did you mean: {', '.join(similar)}?" if similar else ""
        raise AgentFailure(
            404, "dir_not_found",
            f"Folder '{safe}' does not exist on this host (nothing at '{at}').{hint}",
            fix="Fix the install path in Vigil (check the spelling) — use the folder that "
                "contains docker-compose.yml.",
            details={"candidates": _find_candidates(safe), "similar": similar},
        )
    if state == "blocked":
        raise AgentFailure(
            403, "dir_no_access",
            f"The agent (user '{user}') is not allowed to open '{at}'. "
            f"The folder probably exists, but its permissions keep this user out.",
            fix=_grant_fix(safe),
            details={"blocked_at": str(at), "agent_user": user},
        )

    compose = _find_compose(safe)
    if compose is None:
        cands = _find_candidates(safe)
        hint = ""
        if cands:
            top = "; ".join(f"{c['path']} ({c['reason']})" for c in cands[:3])
            hint = f" Compose files found nearby: {top}."
        raise AgentFailure(
            404, "no_compose_file",
            f"No compose file ({', '.join(COMPOSE_NAMES[:2])}, compose.yml…) in '{safe}'. "
            f"The install path must be the folder that CONTAINS the compose file — "
            f"not an app data/config folder.{hint}",
            fix="Set the install path to the folder holding docker-compose.yml. "
                "If that folder is outside the allowed folders: sudo vigil-setup --allow <folder>",
            details={"candidates": cands},
        )
    if not os.access(compose, os.R_OK):
        raise AgentFailure(
            403, "compose_not_readable",
            f"The agent (user '{user}') cannot read '{compose}'.",
            fix=_grant_fix(safe), details={"agent_user": user},
        )
    return safe, compose


def _require_writable(safe: Path, compose: Path) -> None:
    user = _agent_user()
    if _is_readonly_fs(compose):
        raise AgentFailure(
            403, "readonly_fs",
            f"'{compose}' is on a read-only mount for the agent. The agent's systemd "
            f"service only allows writing inside: {_bases_text()}.",
            fix=f"sudo vigil-setup --allow {shlex.quote(str(safe))}",
        )
    if not os.access(compose, os.W_OK):
        raise AgentFailure(
            403, "compose_not_writable",
            f"The agent (user '{user}') can read '{compose}' but is not allowed to modify it.",
            fix=_grant_fix(safe), details={"agent_user": user},
        )
    bdir = safe / BACKUP_DIR
    target = bdir if os.path.isdir(bdir) else safe
    if not os.access(target, os.W_OK | os.X_OK):
        raise AgentFailure(
            403, "backup_dir_unwritable",
            f"The agent (user '{user}') cannot create backups in '{target}'.",
            fix=_grant_fix(safe), details={"agent_user": user},
        )


# ── Docker helpers ────────────────────────────────────────────────────────────

_docker_cache: dict = {"at": 0.0, "val": None}


def _docker_status(force: bool = False) -> dict:
    """Is Docker + Compose usable by the agent user?  Cached for 30 s."""
    now = time.monotonic()
    if not force and _docker_cache["val"] and now - _docker_cache["at"] < 30:
        return _docker_cache["val"]

    user = _agent_user()
    st: dict = {"ok": False, "compose_cmd": None, "version": "", "code": "", "message": "", "fix": ""}
    try:
        if not shutil.which("docker"):
            st.update(code="docker_not_found",
                      message=f"The 'docker' command is not available to the agent (PATH={os.environ.get('PATH', '')}).",
                      fix="Install Docker: https://docs.docker.com/engine/install/")
        else:
            r = subprocess.run(["docker", "compose", "version"], capture_output=True, text=True, timeout=15)
            if r.returncode == 0:
                st["compose_cmd"], st["version"] = ["docker", "compose"], r.stdout.strip()
            elif shutil.which("docker-compose"):
                r2 = subprocess.run(["docker-compose", "version"], capture_output=True, text=True, timeout=15)
                if r2.returncode == 0:
                    st["compose_cmd"] = ["docker-compose"]
                    st["version"] = (r2.stdout.splitlines() or [""])[0].strip()
            if st["compose_cmd"] is None:
                st.update(code="compose_not_found",
                          message="Docker is installed but neither 'docker compose' nor 'docker-compose' works.",
                          fix="Debian/Ubuntu: sudo apt install docker-compose-plugin")
            else:
                info = subprocess.run(["docker", "info", "--format", "{{.ServerVersion}}"],
                                      capture_output=True, text=True, timeout=20)
                if info.returncode == 0:
                    st["ok"] = True
                else:
                    low = (info.stderr or "").lower()
                    if "permission denied" in low:
                        st.update(code="docker_permission",
                                  message=f"User '{user}' is not allowed to talk to the Docker daemon.",
                                  fix=f"sudo usermod -aG docker {user} && sudo systemctl restart vigil-agent")
                    else:
                        st.update(code="docker_daemon_down",
                                  message="The Docker daemon is not reachable: " + (info.stderr or "").strip()[:200],
                                  fix="sudo systemctl start docker")
    except subprocess.TimeoutExpired:
        st.update(code="docker_timeout", message="Docker did not answer within 15–20 seconds.",
                  fix="Check that the Docker daemon is healthy: sudo systemctl status docker")
    except OSError as exc:
        st.update(code="docker_not_found", message=f"Could not run docker: {exc}",
                  fix="Install Docker: https://docs.docker.com/engine/install/")
    _docker_cache.update(at=now, val=st)
    return st


def _restart_service(compose_path: Path, service_name: str) -> str:
    """
    Run `docker compose -f <file> up -d --no-deps [service]` and return
    stdout+stderr combined.  Failures are classified into AgentFailure codes.
    """
    st = _docker_status()
    if st["compose_cmd"] is None:
        raise AgentFailure(500, st["code"] or "compose_not_found", st["message"], st["fix"])

    cmd = st["compose_cmd"] + ["-f", str(compose_path), "up", "-d", "--no-deps"]
    if service_name:
        cmd.append(service_name)
    try:
        result = subprocess.run(
            cmd, cwd=str(compose_path.parent),
            capture_output=True, text=True, timeout=COMPOSE_TIMEOUT,
        )
    except subprocess.TimeoutExpired:
        raise AgentFailure(
            500, "compose_timeout",
            f"docker compose timed out after {COMPOSE_TIMEOUT}s. The container may still be "
            f"starting — check with: docker compose ps")
    except OSError as exc:
        raise AgentFailure(500, "docker_not_found", f"Could not run docker: {exc}",
                           "Install Docker: https://docs.docker.com/engine/install/")

    output = (result.stdout + result.stderr).strip()
    if result.returncode != 0:
        low = output.lower()
        user = _agent_user()
        if "permission denied" in low and ("docker.sock" in low or "docker daemon" in low):
            raise AgentFailure(
                500, "docker_permission",
                f"User '{user}' is not allowed to talk to the Docker daemon.",
                f"sudo usermod -aG docker {user} && sudo systemctl restart vigil-agent")
        if "cannot connect to the docker daemon" in low or "is the docker daemon running" in low:
            raise AgentFailure(500, "docker_daemon_down",
                               "The Docker daemon is not reachable.", "sudo systemctl start docker")
        raise AgentFailure(500, "compose_failed",
                           f"docker compose failed (exit {result.returncode}): {output[-1500:]}")
    return output


# ── Backup helpers ────────────────────────────────────────────────────────────

def _backup(compose_path: Path) -> str:
    """Create a timestamped backup and return its path string."""
    backup_dir = compose_path.parent / BACKUP_DIR
    user = _agent_user()
    try:
        backup_dir.mkdir(parents=True, exist_ok=True)
        # Microseconds keep names unique: two backups within one second (an update
        # followed immediately by a revert) used to overwrite each other.
        ts   = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%S-%f")
        dest = backup_dir / f"docker-compose.{ts}.yml"
        shutil.copyfile(compose_path, dest)      # content only — never touches ownership/mode
    except PermissionError:
        raise AgentFailure(
            403, "backup_dir_unwritable",
            f"The agent (user '{user}') cannot create backups in '{backup_dir}'.",
            fix=_grant_fix(compose_path.parent))
    except OSError as exc:
        raise AgentFailure(500, "backup_failed", f"Could not create a backup: {exc}")
    _prune_backups(backup_dir)
    log.info("Backed up %s → %s", compose_path, dest)
    return str(dest)


def _prune_backups(backup_dir: Path):
    """Keep only the most recent MAX_BACKUPS files."""
    files = sorted(backup_dir.glob("docker-compose.*.yml"), key=lambda f: f.name)
    for old in files[:-MAX_BACKUPS]:
        try:
            old.unlink(missing_ok=True)
        except OSError:
            pass


# ── Permission report (used by /check and --check) ───────────────────────────

_STEPS = [
    ("allowed", "Folder is inside an allowed path"),
    ("enter",   "Agent can open the folder"),
    ("compose", "Compose file found"),
    ("read",    "Compose file is readable"),
    ("write",   "Compose file can be modified"),
    ("backup",  "Backups can be created"),
    ("docker",  "Docker + Compose usable by the agent"),
]
_CODE_TO_STEP = {
    "path_not_allowed": "allowed", "dir_not_found": "enter", "dir_no_access": "enter",
    "no_compose_file": "compose", "compose_not_readable": "read",
    "readonly_fs": "write", "compose_not_writable": "write", "backup_dir_unwritable": "backup",
}


def _check_report(directory) -> dict:
    """Run every access check without changing anything."""
    failed: dict[str, AgentFailure] = {}
    compose_file = ""
    reached = len(_STEPS)

    try:
        safe, compose = _locate(directory)
        compose_file = str(compose)
        try:
            _require_writable(safe, compose)
        except AgentFailure as f:
            failed[_CODE_TO_STEP.get(f.code, "write")] = f
        dk = _docker_status(force=True)
        if not dk["ok"]:
            failed["docker"] = AgentFailure(500, dk["code"], dk["message"], dk["fix"])
    except AgentFailure as f:
        step = _CODE_TO_STEP.get(f.code, "enter")
        failed[step] = f
        reached = [s for s, _ in _STEPS].index(step) + 1

    checks = []
    for i, (sid, label) in enumerate(_STEPS):
        if sid in failed:
            status = "fail"
        elif i < reached:
            status = "ok"
        else:
            status = "skipped"
        checks.append({"id": sid, "label": label, "status": status})

    first = next((failed[s] for s, _ in _STEPS if s in failed), None)
    report = {
        "ok": first is None, "path": str(directory), "compose_file": compose_file,
        "agent_user": _agent_user(), "version": VERSION, "checks": checks,
    }
    if first:
        report.update(error=first.message, code=first.code, fix=first.fix)
        cands = first.details.get("candidates")
        if cands:
            report["candidates"] = cands
    return report


def _print_report(rep: dict) -> None:
    icon = {"ok": "✓", "fail": "✗", "skipped": "·"}
    print(f"\n  Vigil agent {rep['version']} — access check for {rep['path']}")
    print(f"  Running as user: {rep['agent_user']}\n")
    for c in rep["checks"]:
        print(f"   {icon[c['status']]}  {c['label']}")
    if rep["ok"]:
        print(f"\n  All good. Compose file: {rep['compose_file']}\n")
        return
    print(f"\n  Problem : {rep['error']}")
    if rep.get("fix"):
        print("  Fix     : " + rep["fix"].replace("\n", "\n            "))
    for c in rep.get("candidates", []):
        print(f"  Maybe   : {c['path']}  ({c['reason']})")
    print()


# ── Request handler ───────────────────────────────────────────────────────────

class AgentHandler(BaseHTTPRequestHandler):

    # HTTP/1.1 keeps the connection well-defined and requires Content-Length,
    # which _send() always sets.
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        log.info(fmt, *args)

    def _safe_dispatch(self, fn):
        """
        Run a handler and GUARANTEE a response is written.

        Without this, any unexpected exception propagates out of the handler
        and BaseHTTPRequestHandler closes the socket having written nothing.
        The client then raises RemoteDisconnected("Remote end closed
        connection without response") with no indication of what failed.
        """
        try:
            fn()
        except AgentFailure as f:
            if f.status == 413:
                self.close_connection = True      # unread body still on the socket
            log.warning("%s → %s: %s", self.path, f.code, f.message)
            self._try_send(f.status, f.body())
        except BrokenPipeError:
            # Client vanished mid-write — nothing useful we can send.
            log.warning("Client disconnected before the response was complete")
        except Exception as exc:                      # noqa: BLE001
            log.exception("Unhandled error in %s", self.path)
            self._try_send(500, {
                "error": f"{type(exc).__name__}: {exc}",
                "code":  "internal_error",
                "path":  self.path,
            })

    def _try_send(self, status: int, body: dict):
        try:
            self._send(status, body)
        except Exception:                              # noqa: BLE001
            log.error("Could not deliver the %s response to the client", status)

    def _send(self, status: int, body: dict):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", len(data))
        self.end_headers()
        self.wfile.write(data)

    def _auth(self) -> bool:
        token = self.headers.get("X-Vigil-Token", "")
        if not _check_token(token):
            self._send(401, {"error": "Unauthorized", "code": "bad_token"})
            return False
        return True

    def _read_body(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            raise AgentFailure(400, "bad_request", "Invalid Content-Length header")
        if length > MAX_BODY_BYTES:
            raise AgentFailure(413, "too_large",
                               f"Request body too large (max {MAX_BODY_BYTES // 1024 // 1024} MB)")
        if not length:
            return {}
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            raise AgentFailure(400, "bad_request", "Request body is not valid JSON")
        if not isinstance(data, dict):
            raise AgentFailure(400, "bad_request", "Request body must be a JSON object")
        return data

    def do_GET(self):
        self._safe_dispatch(self._do_GET)

    def _do_GET(self):
        if self.path == "/health":
            if not self._auth():
                return
            dk = _docker_status()
            self._send(200, {
                "status":        "ok",
                "version":       VERSION,
                "capabilities":  list(CAPABILITIES),
                "allowed_base":  str(ALLOWED_BASE),
                "allowed_bases": [str(b) for b in ALLOWED_BASES],
                "agent_user":    _agent_user(),
                "docker_ok":     dk["ok"],
                "docker_problem": dk["message"] if not dk["ok"] else "",
            })
        else:
            raise AgentFailure(404, "unknown_endpoint", f"Unknown endpoint: {self.path}")

    def do_POST(self):
        self._safe_dispatch(self._do_POST)

    def _do_POST(self):
        if not self._auth():
            return
        routes = {
            "/read":   self._handle_read,
            "/write":  self._handle_write,
            "/revert": self._handle_revert,
            "/check":  self._handle_check,
        }
        handler = routes.get(self.path)
        if handler is None:
            raise AgentFailure(404, "unknown_endpoint", f"Unknown endpoint: {self.path}")
        handler()

    def _handle_check(self):
        data = self._read_body()
        self._send(200, _check_report(data.get("path", "")))

    def _handle_read(self):
        data = self._read_body()
        safe_dir, compose_path = _locate(data.get("path", ""))
        try:
            content = compose_path.read_text(encoding="utf-8")
        except PermissionError:
            raise AgentFailure(403, "compose_not_readable",
                               f"The agent (user '{_agent_user()}') cannot read '{compose_path}'.",
                               _grant_fix(safe_dir))
        self._send(200, {"content": content, "path": str(compose_path), "dir": str(safe_dir)})

    def _handle_write(self):
        data         = self._read_body()
        directory    = data.get("path", "")
        content      = data.get("content", "")
        service_name = data.get("service_name", "")

        if not content:
            raise AgentFailure(400, "bad_request", "No content provided")

        safe_dir, compose_path = _locate(directory)
        _require_writable(safe_dir, compose_path)

        # Validate it's parseable YAML before writing — strictly required
        try:
            import yaml as _yaml
        except ImportError:
            raise AgentFailure(
                500, "pyyaml_missing",
                "PyYAML is not installed on the agent host. Vigil refuses to write compose "
                "files without YAML validation.",
                "sudo apt install python3-yaml   (or: pip install pyyaml)  then: sudo systemctl restart vigil-agent")
        try:
            parsed = _yaml.safe_load(content)
        except Exception as e:                               # noqa: BLE001
            raise AgentFailure(400, "invalid_yaml", f"Invalid YAML: {e}")
        if not isinstance(parsed, dict) or "services" not in parsed:
            raise AgentFailure(400, "invalid_compose", "Invalid compose file: missing 'services' key.")

        backup_path = _backup(compose_path)
        try:
            compose_path.write_text(content, encoding="utf-8")
        except PermissionError:
            raise AgentFailure(403, "compose_not_writable",
                               f"The agent (user '{_agent_user()}') cannot modify '{compose_path}'.",
                               _grant_fix(safe_dir))
        log.info("Wrote %s", compose_path)

        try:
            output = _restart_service(compose_path, service_name)
            log.info("Restarted service '%s': %s", service_name or "(all)", output[:200])
        except AgentFailure as f:
            # Restore backup on restart failure (content only — keeps ownership/ACLs)
            restored = True
            try:
                shutil.copyfile(backup_path, compose_path)
            except OSError as exc:
                restored = False
                log.error("Could not restore backup after failed restart: %s", exc)
            log.error("Restart failed%s: %s", ", restored backup" if restored else "", f.message)
            body = f.body()
            body["restored"] = restored
            self._send(500, body)
            return

        self._send(200, {"status": "ok", "backup_path": backup_path, "output": output[:500]})

    def _handle_revert(self):
        data         = self._read_body()
        directory    = data.get("path", "")
        backup_path  = data.get("backup_path", "")
        service_name = data.get("service_name", "")

        safe_dir, compose_path = _locate(directory)
        _require_writable(safe_dir, compose_path)

        # Only genuine agent backups of THIS folder may be restored — a backup
        # path must never be a way to copy an arbitrary file over a compose file.
        try:
            backup = Path(backup_path).resolve()
        except (OSError, RuntimeError):
            raise AgentFailure(403, "backup_not_allowed", "Backup path not allowed")
        if not _under_base(backup) or backup.parent != (safe_dir / BACKUP_DIR).resolve():
            raise AgentFailure(403, "backup_not_allowed", "Backup path not allowed")
        if not backup.is_file():
            raise AgentFailure(404, "backup_not_found", f"Backup not found: {backup_path}")

        new_backup = _backup(compose_path)         # keep the current file before reverting
        try:
            shutil.copyfile(backup, compose_path)
        except PermissionError:
            raise AgentFailure(403, "compose_not_writable",
                               f"The agent (user '{_agent_user()}') cannot modify '{compose_path}'.",
                               _grant_fix(safe_dir))
        log.info("Reverted %s from %s", compose_path, backup)

        output = _restart_service(compose_path, service_name)
        self._send(200, {"status": "reverted", "backup_path": new_backup, "output": output[:500]})


# ── TLS setup ─────────────────────────────────────────────────────────────────

CERT_FILE = Path("/etc/vigil-agent/agent.crt")
KEY_FILE  = Path("/etc/vigil-agent/agent.key")
CA_FILE   = Path("/etc/vigil-agent/vigil-ca.crt")

TLS_AVAILABLE = CERT_FILE.exists() and KEY_FILE.exists() and CA_FILE.exists()


def _build_tls_context() -> "ssl.SSLContext | None":
    """
    Build a mutual TLS context.  Agent presents its own cert (signed by
    Vigil's CA) and requires the caller to present a cert signed by the
    same CA.  Returns None if cert files are missing.
    """
    if not TLS_AVAILABLE:
        return None
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(str(CERT_FILE), str(KEY_FILE))
    ctx.load_verify_locations(str(CA_FILE))
    ctx.verify_mode    = ssl.CERT_REQUIRED
    ctx.check_hostname = False
    return ctx


# ── Entry point ───────────────────────────────────────────────────────────────

class VigilAgentServer(ThreadingHTTPServer):
    """
    Threaded server so a long `docker compose up -d` never blocks health
    checks or a second request, and with TCP keepalive so an idle
    connection is not silently dropped by a firewall mid-deploy.
    """
    daemon_threads      = True    # don't block shutdown on in-flight jobs
    allow_reuse_address = True    # restart without TIME_WAIT delays
    request_queue_size  = 16

    def server_bind(self):
        self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
        # Linux tuning: first probe after 30s idle, then every 10s, 6 times.
        for opt, val in (("TCP_KEEPIDLE", 30), ("TCP_KEEPINTVL", 10), ("TCP_KEEPCNT", 6)):
            if hasattr(socket, opt):
                try:
                    self.socket.setsockopt(socket.IPPROTO_TCP, getattr(socket, opt), val)
                except OSError:
                    pass
        super().server_bind()


def _cli(argv: list[str]) -> int | None:
    """Handle command-line helpers. Returns an exit code, or None to start the server."""
    if "--version" in argv:
        print(VERSION)
        return 0
    if "--check" in argv:
        i = argv.index("--check")
        if i + 1 >= len(argv):
            print("usage: vigil-agent.py --check /path/to/app")
            return 2
        rep = _check_report(argv[i + 1])
        _print_report(rep)
        return 0 if rep["ok"] else 1
    if "--discover" in argv:
        deadline = time.monotonic() + 10
        n = 0
        for base in ALLOWED_BASES:
            for folder, name in _walk_compose(base, 4, deadline):
                print(f"{folder}\t{name}")
                n += 1
        if n == 0:
            print(f"No compose files found under: {_bases_text()}", file=sys.stderr)
        return 0
    return None


if __name__ == "__main__":
    code = _cli(sys.argv[1:])
    if code is not None:
        sys.exit(code)

    log.info("Agent %s starting — user=%s allowed=%s bind=%s:%d",
             VERSION, _agent_user(), _bases_text(), BIND_ADDR, PORT)
    server  = VigilAgentServer((BIND_ADDR, PORT), AgentHandler)
    ssl_ctx = _build_tls_context()

    if ssl_ctx:
        server.socket = ssl_ctx.wrap_socket(server.socket, server_side=True)
        log.info("Vigil agent listening on %s:%d (TLS enabled — mutual auth)",
                 BIND_ADDR, PORT)
    else:
        log.warning(
            "TLS certificates not found — starting in plain HTTP mode. "
            "Run the installer to provision certificates for encrypted communication."
        )
        log.info("Vigil agent listening on %s:%d (plain HTTP — upgrade recommended)",
                 BIND_ADDR, PORT)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        log.info("Agent stopped.")
