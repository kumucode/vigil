"""
scheduler.py — APScheduler lifecycle and version-check orchestration.

Responsibilities (post-v2.5 decomposition):
  - APScheduler lifecycle: start_scheduler, get_scheduler_status, reschedule_interval
  - Job function: run_version_checks (thin orchestrator — delegates to services/)
  - Status globals: _last_run_at, _last_run_ok, _last_run_finished_at

All registry, version comparison, notification, and digest logic has been
extracted to services/version_checker.py and services/notifications.py.

The underscore-prefixed compatibility aliases (_check_one, _send_webhook)
were removed in v3.0 — nothing imported them any more.
"""

import logging
import os
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

from apscheduler.schedulers.background import BackgroundScheduler

from services.version_checker import check_one, resolve_latest_version   # noqa: F401 — public
from services.notifications   import (                                     # noqa: F401
    send_telegram, send_webhook, should_notify,
    dispatch_notifications, send_scan_summary,
)

log = logging.getLogger(__name__)

# ── Scheduler state ───────────────────────────────────────────────────────────

_scheduler            = None
_last_run_at          = None
_last_run_ok          = None
_last_run_finished_at = None   # set at END of run; used by frontend polling

MAX_WORKERS = 10

# Only one full scan at a time. A manual "Check updates" during a scheduled
# scan used to start a second pool of workers against the same rows.
_run_lock = threading.Lock()


# ── Job function (orchestrator) ───────────────────────────────────────────────

def run_version_checks(flask_app, app_ids=None) -> None:
    """
    Main scheduled job.

    Loads app IDs, fans out to version_checker.check_one() via thread pool,
    collects results, dispatches notifications, and fires scan summary.
    All implementation lives in services/; this function is pure orchestration.
    """
    global _last_run_at, _last_run_ok, _last_run_finished_at

    if not _run_lock.acquire(blocking=False):
        log.info("Version check already running — skipping this trigger.")
        return
    try:
        _run_version_checks_locked(flask_app, app_ids)
    finally:
        _run_lock.release()


def _run_version_checks_locked(flask_app, app_ids=None) -> None:
    global _last_run_at, _last_run_ok, _last_run_finished_at

    _last_run_at = datetime.now(timezone.utc).isoformat()
    log.info("Version check started…")

    from models import TrackedApp

    with flask_app.app_context():
        all_ids = app_ids or [a.id for a in TrackedApp.query.all()]

    if not all_ids:
        _last_run_ok = True
        _last_run_finished_at = datetime.now(timezone.utc).isoformat()
        return

    errors      = 0
    notify_list = []

    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        futures = {pool.submit(check_one, aid, flask_app): aid for aid in all_ids}
        for future in as_completed(futures):
            try:
                r = future.result()
                if r:
                    if not r["ok"]:
                        errors += 1
                    elif r.get("notify"):
                        notify_list.append(r)
            except Exception as exc:
                errors += 1
                log.error("Worker error: %s", exc)

    dispatch_notifications(notify_list, flask_app)
    send_scan_summary(flask_app)

    # Unattended updates (RISK-12). Gated behind a global switch that defaults
    # to OFF and a dry-run that defaults to ON, so enabling per-app auto/silent
    # alone can never restart anything. Never raises.
    try:
        from services.auto_updater import run_auto_updates
        run_auto_updates(flask_app)
    except Exception as exc:                          # noqa: BLE001
        log.error("Auto-update pass failed: %s", exc)

    _last_run_ok          = errors == 0
    _last_run_finished_at = datetime.now(timezone.utc).isoformat()

    # Persist so the interval survives a container restart (RISK-26).
    try:
        from models import Settings, db as _db
        with flask_app.app_context():
            Settings.set("last_scan_at", _last_run_finished_at)
            _db.session.commit()
    except Exception as exc:                          # noqa: BLE001
        log.warning("Could not persist last_scan_at: %s", exc)

    log.info("Check done — %d apps, %d errors.", len(all_ids), errors)


# ── Scheduler lifecycle ───────────────────────────────────────────────────────

def start_scheduler(flask_app):
    """Start the APScheduler background job. Called once from app.py on startup."""
    global _scheduler, _last_run_at

    from models import Settings
    with flask_app.app_context():
        try:
            hours = max(1, int(
                Settings.get("check_interval_hours") or
                os.getenv("CHECK_INTERVAL_HOURS", "6")
            ))
        except (TypeError, ValueError):
            log.warning("Invalid check interval — falling back to 6 hours.")
            hours = 6
        # RISK-26 — the last-run timestamp used to live only in memory, so every
        # container restart reset the interval clock. A host that restarts more
        # often than the check interval would therefore never run a scan at all.
        # Persisting it lets us resume the schedule where it left off.
        persisted = Settings.get("last_scan_at") or None

    _scheduler = BackgroundScheduler(daemon=True)

    first_run = None
    if persisted:
        try:
            last = datetime.fromisoformat(persisted)
            if last.tzinfo is None:
                last = last.replace(tzinfo=timezone.utc)
            _last_run_at = persisted
            due = last + timedelta(hours=hours)
            now = datetime.now(timezone.utc)
            if due <= now:
                # We are overdue. Start shortly after boot rather than instantly,
                # so a restart loop cannot hammer the registries.
                first_run = now + timedelta(minutes=2)
                log.info("Scan overdue (last %s) — scheduling in 2 minutes.", persisted)
            else:
                first_run = due
                log.info("Resuming schedule — next scan at %s.", due.isoformat())
        except (TypeError, ValueError) as exc:
            log.warning("Could not parse stored last_scan_at (%s): %s", persisted, exc)
    if first_run is None:
        # No usable record of a previous scan (fresh install, or first boot
        # after upgrading). Without this the first scan only happened a full
        # interval after startup, leaving every app "unknown" for hours.
        first_run = datetime.now(timezone.utc) + timedelta(minutes=2)
        log.info("No previous scan recorded — first scan in 2 minutes.")

    job_kwargs = {
        "trigger": "interval", "hours": hours,
        "id": "version_check", "replace_existing": True,
    }
    if first_run is not None:
        job_kwargs["next_run_time"] = first_run

    _scheduler.add_job(run_version_checks, args=[flask_app], **job_kwargs)
    _scheduler.start()
    log.info("Scheduler started — every %d hour(s).", hours)
    return _scheduler


def get_scheduler_status() -> dict:
    running  = _scheduler is not None and _scheduler.running
    next_run = None
    if _scheduler and running:
        job = _scheduler.get_job("version_check")
        if job and job.next_run_time:
            next_run = job.next_run_time.isoformat()
    return {
        "running":              running,
        "last_run_at":          _last_run_at,
        "last_run_ok":          _last_run_ok,
        "next_run_at":          next_run,
        "last_run_finished_at": _last_run_finished_at,
    }


def reschedule_interval(hours: int) -> None:
    """Update the check interval live — no container restart required."""
    hours = max(1, int(hours))
    if _scheduler and _scheduler.running:
        _scheduler.reschedule_job("version_check", trigger="interval", hours=hours)
        log.info("Scheduler rescheduled — now every %d hour(s).", hours)
