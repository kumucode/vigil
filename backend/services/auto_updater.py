"""
services/auto_updater.py — scheduled unattended updates (RISK-12).

Background
----------
`TrackedApp.auto_update` has existed in the schema and the UI since v2.0 with
four values (off / ask / auto / silent), but the scheduler never read it. Apps
set to "auto" or "silent" therefore promised unattended updates and silently
did nothing — a trust bug, not a missing feature.

This module implements it, behind deliberately conservative safety gates
because the action it performs is "restart the user's containers without
asking".

Safety model
------------
1. GLOBAL KILL-SWITCH  — Settings["auto_update_enabled"], default "false".
   Nothing runs unless the operator turns this on, regardless of how many
   apps are individually set to auto/silent.

2. DRY RUN            — Settings["auto_update_dry_run"], default "true".
   The first time you enable the feature it only reports what it *would*
   have done. You must explicitly turn dry-run off to let it act.

3. PER-SCAN CAP       — Settings["auto_update_max_per_run"], default 3.
   Bounds the blast radius: a misconfiguration restarts at most N services
   per scan rather than the entire homelab at once.

4. ELIGIBILITY        — an app must be outdated, have a host and install path,
   not be snoozed, and not have this exact version ignored.

Modes
-----
  off     no action (default)
  ask     no action here — notification only, user triggers manually
  auto    update, then notify
  silent  update, no notification
"""

import logging

log = logging.getLogger(__name__)

# Only these two modes act unattended.
_ACTING_MODES = ("auto", "silent")

DEFAULTS = {
    "auto_update_enabled":     "false",
    "auto_update_dry_run":     "true",
    "auto_update_max_per_run": "3",
}


def _flag(Settings, key: str) -> bool:
    return str(Settings.get(key, DEFAULTS.get(key, "false"))).strip().lower() in ("1", "true", "yes")


def _eligible(entry) -> tuple[bool, str]:
    """Return (eligible, reason_if_not)."""
    from datetime import datetime, timezone

    if (entry.auto_update or "off") not in _ACTING_MODES:
        return False, "mode is not auto/silent"
    if entry.status != "outdated":
        return False, f"status is {entry.status}"
    if not entry.host_id:
        return False, "no remote host configured"
    if not entry.install_path:
        return False, "no install path configured"
    if not entry.latest_version:
        return False, "no target version known"
    if entry.ignored_version and entry.ignored_version == entry.latest_version:
        return False, f"version {entry.latest_version} is ignored"
    if entry.snoozed_until:
        try:
            if datetime.now(timezone.utc) < datetime.fromisoformat(entry.snoozed_until):
                return False, "snoozed"
        except (TypeError, ValueError):
            pass
    return True, ""


def run_auto_updates(flask_app) -> dict:
    """
    Apply unattended updates for eligible apps.

    Called by the scheduler after a version scan completes. Never raises —
    a failure here must not break the scan that produced it.

    Returns a summary dict for logging/telemetry.
    """
    from models import TrackedApp, Settings

    summary = {"considered": 0, "eligible": 0, "updated": 0,
               "failed": 0, "skipped": 0, "dry_run": False, "enabled": False}

    try:
        with flask_app.app_context():
            enabled = _flag(Settings, "auto_update_enabled")
            dry_run = _flag(Settings, "auto_update_dry_run")
            try:
                cap = max(0, int(Settings.get("auto_update_max_per_run",
                                              DEFAULTS["auto_update_max_per_run"])))
            except (TypeError, ValueError):
                cap = int(DEFAULTS["auto_update_max_per_run"])

            summary["enabled"] = enabled
            summary["dry_run"] = dry_run

            if not enabled:
                # Say so once per scan only if somebody has apps configured,
                # so the log isn't noisy for users who never wanted this.
                waiting = TrackedApp.query.filter(
                    TrackedApp.auto_update.in_(_ACTING_MODES),
                    TrackedApp.status == "outdated",
                ).count()
                if waiting:
                    log.info(
                        "[AUTO] %d app(s) are set to auto/silent and outdated, but "
                        "auto-update is disabled globally. Enable it in "
                        "Settings → System to allow unattended updates.", waiting
                    )
                return summary

            candidates = TrackedApp.query.filter(
                TrackedApp.auto_update.in_(_ACTING_MODES)
            ).all()
            summary["considered"] = len(candidates)

            plan = []
            for entry in candidates:
                ok, reason = _eligible(entry)
                if not ok:
                    summary["skipped"] += 1
                    log.debug("[AUTO] Skipping %s — %s", entry.name, reason)
                    continue
                plan.append({
                    "id":     entry.id,
                    "name":   entry.name,
                    "from":   entry.version,
                    "to":     entry.latest_version,
                    "mode":   entry.auto_update,
                })

            summary["eligible"] = len(plan)
            if not plan:
                return summary

            if len(plan) > cap:
                log.warning("[AUTO] %d apps eligible but per-run cap is %d — "
                            "deferring the rest to the next scan.", len(plan), cap)
                plan = plan[:cap]

    except Exception as exc:                            # noqa: BLE001
        log.error("[AUTO] Could not build the auto-update plan: %s", exc)
        return summary

    # ── Dry run: report, change nothing ──────────────────────────────────
    if summary["dry_run"]:
        for p in plan:
            log.info("[AUTO][DRY-RUN] Would update %s: %s → %s (mode=%s)",
                     p["name"], p["from"], p["to"], p["mode"])
        log.info("[AUTO][DRY-RUN] %d update(s) simulated. Turn off dry-run in "
                 "Settings → System to apply them for real.", len(plan))
        return summary

    # ── Execute ──────────────────────────────────────────────────────────
    from models import TrackedApp, Host, db
    from services.update_executor import execute_update
    from routes.hosts import _get_token

    for p in plan:
        log.info("[AUTO] Updating %s: %s → %s (mode=%s)",
                 p["name"], p["from"], p["to"], p["mode"])
        try:
            with flask_app.app_context():
                entry = db.session.get(TrackedApp, p["id"])
                if not entry:
                    summary["skipped"] += 1
                    continue
                host = db.session.get(Host, entry.host_id)
                if not host:
                    summary["skipped"] += 1
                    log.warning("[AUTO] %s skipped — linked host is missing.", p["name"])
                    continue
                token = _get_token(host.id)
                if not token:
                    summary["skipped"] += 1
                    log.warning("[AUTO] %s skipped — no agent token; regenerate it "
                                "in Settings → Agents.", p["name"])
                    continue

                # triggered_by="schedule" distinguishes these rows in the update
                # log from ones the user started by hand.
                execute_update(entry, host, token, triggered_by="schedule",
                               notify=(p["mode"] == "auto"))

            summary["updated"] += 1
            log.info("[AUTO] %s updated to %s", p["name"], p["to"])
        except Exception as exc:                        # noqa: BLE001
            summary["failed"] += 1
            # execute_update already wrote an UpdateLog row and notified.
            log.error("[AUTO] %s failed: %s", p["name"], exc)

    log.info("[AUTO] Done — %d updated, %d failed, %d skipped.",
             summary["updated"], summary["failed"], summary["skipped"])
    return summary
