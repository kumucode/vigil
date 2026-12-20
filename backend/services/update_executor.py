"""
services/update_executor.py — Compose update and revert execution for Vigil.

Owns:
  - Update execution    (execute_update)
  - Revert execution    (execute_revert)
  - Update log writes   (_log_update)

Extracted from routes/hosts.py in v2.5.

Callers pass:
  - entry   : TrackedApp ORM object
  - host    : Host ORM object
  - token   : already-decrypted agent token string

No Flask request/response objects cross this boundary.
Results are returned as plain dicts; errors are raised as RuntimeError.
The HTTP layer in routes/hosts.py translates these into HTTP responses.
"""

import logging
import re
import time

from utils import now_str
from models import TrackedApp, Host, UpdateLog, db
from services.agent_client import agent_request, explain_read_error, explain_write_error
from services.notifications import notify_action

log = logging.getLogger(__name__)


# ── Lost-response verification ────────────────────────────────────────────────

def _verify_deployed_version(host, token, entry, expected_version,
                             attempts: int = 6, delay: int = 10):
    """
    Determine whether an update actually applied after the agent connection
    dropped mid-restart.

    A dropped socket tells us nothing about the outcome — `docker compose up -d`
    is often still running, or already finished, on the remote host. Rather than
    guessing, read the compose file back from the agent and look at the tag that
    is actually written there.

    Retries because the agent is usually unreachable for a few seconds while
    compose is still bringing the service up.

    Returns:
        True   — the compose file shows `expected_version` (update landed)
        False  — reachable, but the tag is unchanged (update did not land)
        None   — could not reach the agent at all; outcome unknown
    """
    pattern = re.compile(
        r"image\s*:\s*" + re.escape(entry.image) + r":([\w.\-]+)",
        re.IGNORECASE,
    )
    reached = False

    for i in range(attempts):
        time.sleep(delay)
        try:
            resp = agent_request(host, "/read", token, {"path": entry.install_path})
            reached = True
            content = resp.get("content", "")
            m = pattern.search(content)
            if m:
                found = m.group(1)
                log.info("[VERIFY] attempt %d/%d — compose shows %s:%s (want %s)",
                         i + 1, attempts, entry.image, found, expected_version)
                if found == expected_version:
                    return True
            else:
                log.warning("[VERIFY] attempt %d/%d — image %s not found in compose",
                            i + 1, attempts, entry.image)
        except Exception as exc:                      # noqa: BLE001
            # Agent still restarting / unreachable — keep trying.
            log.info("[VERIFY] attempt %d/%d — agent not reachable yet (%s)",
                     i + 1, attempts, exc)

    # Reached the agent but never saw the new tag → the write did not apply.
    # Never reached it → we genuinely do not know.
    return False if reached else None


# ── Update log ────────────────────────────────────────────────────────────────

def _log_update(
    app_id: int,
    from_ver: str,
    to_ver: str,
    status: str,
    triggered_by: str,
    error: str | None = None,
    backup_path: str | None = None,
    action: str = "update",
) -> None:
    """
    Append a row to the update_log table and commit.
    Called from execute_update and execute_revert.
    """
    entry = UpdateLog(
        app_id=app_id,
        timestamp=now_str(),
        action=action,
        from_version=from_ver,
        to_version=to_ver,
        status=status,
        triggered_by=triggered_by,
        error_message=error,
        backup_path=backup_path,
    )
    db.session.add(entry)
    db.session.commit()


# ── Update ────────────────────────────────────────────────────────────────────

def execute_update(
    entry: TrackedApp,
    host: Host,
    token: str,
    triggered_by: str = "user",
    notify: bool = True,
) -> dict:
    """
    Execute a compose update via the remote agent.

    Steps:
      1. Read current compose file from agent.
      2. Patch the image tag.
      3. Write new compose file + restart via agent.
      4. Update TrackedApp.version and status in DB.
      5. Log the operation.
      6. Update host last_seen / status.
      7. Send notification.

    Returns a result dict:
      {"status": "updated", "from": old_version, "to": new_version}

    Raises RuntimeError with a user-friendly message on any failure.
    The update_log entry is written even on failure (status="failed").
    """
    new_version = entry.latest_version
    old_version = entry.version
    app_id      = entry.id

    # ── Step 1: read current compose ─────────────────────────────────────────
    log.info("[UPDATE] Starting update: app=%s id=%d host=%s path=%s",
             entry.name, app_id, host.name, entry.install_path)
    try:
        read_resp = agent_request(host, "/read", token, {"path": entry.install_path})
        log.info("[COMPOSE] Read compose OK: %d bytes", len(read_resp.get("content","")))
    except RuntimeError as e:
        user_msg = explain_read_error(e, host, entry)
        log.error("[UPDATE] Read failed: %s", user_msg)
        raise RuntimeError(user_msg)

    compose_content = read_resp.get("content", "")
    if not compose_content:
        raise RuntimeError("Agent returned empty compose file.")

    # ── Step 2: patch image tag ───────────────────────────────────────────────
    pattern     = re.compile(
        r"(image\s*:\s*" + re.escape(entry.image) + r")(?::[\w.\-]+)?",
        re.IGNORECASE,
    )
    new_content = pattern.sub(
        lambda m: m.group(1) + ":" + new_version, compose_content
    )

    if new_content == compose_content:
        raise RuntimeError(
            "Could not find the image in the compose file. "
            "Check the image and install path."
        )

    # ── Step 3: write + restart ───────────────────────────────────────────────
    log.info("[COMPOSE] Patched image tag in compose: %s → %s", old_version, new_version)
    log.info("[UPDATE] Sending write+restart to agent…")
    try:
        write_resp = agent_request(host, "/write", token, {
            "path":         entry.install_path,
            "content":      new_content,
            "service_name": entry.service_name or "",
        })
    except RuntimeError as e:
        err_msg = str(e)
        low     = err_msg.lower()

        # ── Lost-response recovery ────────────────────────────────────────
        # "Remote end closed connection without response" / connection reset
        # means we never received the reply — NOT that the update failed.
        # `docker compose up -d` is frequently still running (or already
        # finished) on the remote host when the socket drops. Reporting a
        # hard failure here is wrong and causes users to retry an update
        # that already succeeded.
        #
        # Instead: wait for compose to settle, then read the compose file
        # back from the agent and check which tag is actually deployed.
        if ("remote end closed" in low or "connection reset" in low
                or "without response" in low or "bad status line" in low):
            log.warning(
                "[COMPOSE] Lost the response from '%s' — verifying whether the "
                "update actually landed before reporting failure.", host.name
            )
            verified = _verify_deployed_version(
                host, token, entry, new_version, attempts=6, delay=10
            )
            if verified is True:
                log.info("[COMPOSE] Verified: '%s' is running %s — treating as success.",
                         entry.name, new_version)
                # Fall through as a successful write with no backup path;
                # the agent created its own backup during the write.
                write_resp = {"backup_path": "", "recovered": True}
            elif verified is False:
                user_msg = (
                    f"Connection to '{host.name}' dropped during the restart and the "
                    f"compose file still shows {old_version}. The update did not apply. "
                    f"Check the agent logs (journalctl -u vigil-agent) and retry."
                )
                log.error("[COMPOSE] %s", user_msg)
                _log_update(app_id, old_version, new_version, "failed", triggered_by, user_msg)
                if notify:
                    notify_action(
                        app_name=entry.name, action="update",
                        from_ver=old_version, to_ver=new_version,
                        status="failed", host_name=host.name, error=user_msg,
                    )
                raise RuntimeError(user_msg)
            else:
                # Could not reach the agent to verify either way.
                user_msg = (
                    f"Lost connection to '{host.name}' during the restart and could not "
                    f"reach the agent to confirm the result. The update may still have "
                    f"applied — check the host with: docker compose ps"
                )
                log.error("[COMPOSE] %s", user_msg)
                _log_update(app_id, old_version, new_version, "unknown", triggered_by, user_msg)
                raise RuntimeError(user_msg)
        else:
            user_msg = explain_write_error(e, host)
            log.error("[COMPOSE] Write/restart failed: %s", user_msg)
            _log_update(app_id, old_version, new_version, "failed", triggered_by, user_msg)
            if notify:
                notify_action(
                    app_name=entry.name, action="update",
                    from_ver=old_version, to_ver=new_version,
                    status="failed", host_name=host.name, error=user_msg,
                )
            raise RuntimeError(user_msg)

    backup_path = write_resp.get("backup_path", "")

    # ── Step 4: update TrackedApp ─────────────────────────────────────────────
    entry.version = new_version
    entry.status  = "up-to-date"
    db.session.commit()

    # ── Step 5: log ───────────────────────────────────────────────────────────
    log.info("[UPDATE] Success: %s updated %s → %s on %s",
             entry.name, old_version, new_version, host.name)
    _log_update(app_id, old_version, new_version, "success", triggered_by,
                backup_path=backup_path)

    # ── Step 6: update host status ────────────────────────────────────────────
    host.last_seen = now_str()
    host.status    = "connected"
    db.session.commit()

    # ── Step 7: notification ──────────────────────────────────────────────────
    if notify:
        notify_action(
            app_name=entry.name, action="update",
            from_ver=old_version, to_ver=new_version,
            status="success", host_name=host.name,
        )

    return {"status": "updated", "from": old_version, "to": new_version}


# ── Revert ────────────────────────────────────────────────────────────────────

def execute_revert(
    entry: TrackedApp,
    host: Host,
    token: str,
    log_entry: UpdateLog,
) -> dict:
    """
    Execute a compose revert to a backup via the remote agent.

    Steps:
      1. Send revert request to agent (restores backup file + restarts).
      2. Update TrackedApp.version to the reverted version.
      3. Log the revert.
      4. Update host last_seen / status.
      5. Send notification.

    Returns a result dict:
      {"status": "reverted", "to": reverted_version}

    Raises RuntimeError with a user-friendly message on failure.
    """
    revert_to = log_entry.from_version
    old_ver   = entry.version
    app_id    = entry.id

    # ── Step 1: send revert to agent ──────────────────────────────────────────
    try:
        resp = agent_request(host, "/revert", token, {
            "path":         entry.install_path,
            "backup_path":  log_entry.backup_path,
            "service_name": entry.service_name or "",
        })
    except RuntimeError as e:
        raise RuntimeError(f"Revert failed: {e}")

    # ── Step 2: update TrackedApp ─────────────────────────────────────────────
    entry.version = revert_to
    entry.status  = "up-to-date"
    db.session.commit()

    # ── Step 3: log ───────────────────────────────────────────────────────────
    _log_update(app_id, old_ver, revert_to, "success", "user",
                action="revert", backup_path=resp.get("backup_path"))

    # ── Step 4: update host status ────────────────────────────────────────────
    host.last_seen = now_str()
    host.status    = "connected"
    db.session.commit()

    # ── Step 5: notification ──────────────────────────────────────────────────
    notify_action(
        app_name=entry.name, action="revert",
        from_ver=old_ver, to_ver=revert_to,
        status="success", host_name=host.name,
    )

    return {"status": "reverted", "to": revert_to}
