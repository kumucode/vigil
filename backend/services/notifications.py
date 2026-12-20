"""
services/notifications.py — Notification delivery for Vigil.

Owns:
  - Telegram delivery          (send_telegram)
  - Webhook delivery           (send_webhook)
  - Template rendering         (_render_template)
  - Per-app notify policy gate (should_notify)
  - Digest scheduling logic    (_should_send_digest)
  - Digest message building    (_build_digest)
  - Scan summary dispatch      (send_scan_summary)

Extracted from scheduler.py in v2.5.
"""

import logging
import re
from datetime import datetime, timezone, timedelta

import requests
from config import CH_LABELS

log = logging.getLogger(__name__)

# ── Notification template ─────────────────────────────────────────────────────

# Available template variables: {name} {image} {version} {latest} {bump_type} {channel}
DEFAULT_NOTIFY_TEMPLATE = (
    "🐳 *Update: {name}*\n"
    "Current: `{version}`  →  Latest: `{latest}`\n"
    "Bump: `{bump_type}` · Source: {channel}\n"
    "`{image}`"
)

DEFAULT_DIGEST_TEMPLATE = (
    "🐿️ *Vigil — {count} update(s) available*\n\n"
    "{list}\n\n"
    "_{date}_"
)


_VAR_RE = re.compile(r"\{(\w+)\}")


def _fill(tmpl: str, values: dict) -> str:
    """
    Substitute {variable} placeholders, leaving anything else untouched.

    str.format() was used here before v3.0. It raised on any stray brace
    (KeyError for "{foo}", IndexError for "{}", ValueError for a lone "{"),
    which either threw the user's whole template away in favour of the default
    or — for IndexError, which was not caught — aborted the notification run.
    Unknown placeholders now simply stay as written, matching the live preview
    in Settings. "{{" and "}}" still produce literal braces.
    """
    out = _VAR_RE.sub(lambda m: str(values[m.group(1)]) if m.group(1) in values else m.group(0), tmpl)
    return out.replace("{{", "{").replace("}}", "}")


def _render_template(tmpl: str, r: dict) -> str:
    """Render an immediate-notification template for one check result."""
    return _fill(tmpl or DEFAULT_NOTIFY_TEMPLATE, {
        "name":      r.get("name", ""),
        "image":     r.get("image", ""),
        "version":   r.get("version", ""),
        "latest":    r.get("latest", ""),
        "bump_type": r.get("bump_type", ""),
        "channel":   CH_LABELS.get(r.get("channel", ""), "Registry"),
    })


# ── Delivery primitives ───────────────────────────────────────────────────────

# ── Delivery health (RISK-25) ─────────────────────────────────────────────────
#
# Send failures were caught and logged, then forgotten. A revoked Telegram
# token or a dead webhook meant notifications silently stopped with nothing in
# the UI to indicate it. We keep the outcome of the most recent attempt per
# channel so Settings can show it. In-memory by design: it is repopulated on
# the next scan and never blocks a send.

_DELIVERY: dict[str, dict] = {}


def _record_delivery(channel: str, ok: bool, error: str | None = None) -> None:
    _DELIVERY[channel] = {
        "ok":      ok,
        "error":   (error or "")[:300] or None,
        "at":      datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


def delivery_status() -> dict:
    """Last send outcome per channel, for the Settings UI."""
    return dict(_DELIVERY)


def send_telegram(token: str, chat_id: str, text: str) -> None:
    """
    POST a Markdown message to the Telegram Bot API. Raises on failure.

    If Telegram rejects the Markdown itself ("can't parse entities" — typical
    when an app name or error text contains an unbalanced "_" or "*"), the
    message is re-sent as plain text instead of being dropped.
    """
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    try:
        r = requests.post(url, json={"chat_id": chat_id, "text": text, "parse_mode": "Markdown"}, timeout=10)
        if r.status_code == 400 and "parse entities" in (r.text or ""):
            r = requests.post(url, json={"chat_id": chat_id, "text": text}, timeout=10)
        if r.status_code == 401:
            raise RuntimeError("Telegram rejected the bot token (401) — it may have been revoked.")
        if r.status_code == 400:
            raise RuntimeError("Telegram rejected the request (400) — check the chat ID.")
        if r.status_code >= 400:
            raise RuntimeError(f"Telegram returned HTTP {r.status_code}.")
    except RuntimeError as exc:
        _record_delivery("telegram", False, str(exc))
        raise
    except Exception as exc:                           # noqa: BLE001
        # Never echo the exception text verbatim: requests embeds the full
        # URL, and the URL contains the bot token.
        detail = f"Could not reach Telegram ({type(exc).__name__})."
        _record_delivery("telegram", False, detail)
        raise RuntimeError(detail) from None
    _record_delivery("telegram", True)


def send_webhook(url: str, payload: dict) -> None:
    """POST a JSON payload to an arbitrary webhook URL. Best-effort."""
    try:
        r = requests.post(url, json=payload, timeout=10)
        if r.status_code >= 400:
            _record_delivery("webhook", False, f"Endpoint returned HTTP {r.status_code}")
            return
    except Exception as exc:                           # noqa: BLE001
        _record_delivery("webhook", False, str(exc))
        return
    _record_delivery("webhook", True)


# ── Notify policy gate ────────────────────────────────────────────────────────

def should_notify(entry, bump_type: str) -> bool:
    """
    Return True if a notification should be sent for this app/bump combination.

    Respects:
      - notify_policy: always | never | major_only
      - ignored_version: suppress if latest matches ignored
      - snoozed_until:   suppress if still within snooze window
    """
    policy = entry.notify_policy or "always"
    if entry.ignored_version and entry.latest_version == entry.ignored_version:
        return False
    if entry.snoozed_until:
        try:
            if datetime.now(timezone.utc) < datetime.fromisoformat(entry.snoozed_until):
                return False
        except Exception:
            pass
    if policy == "never":
        return False
    if policy == "major_only" and bump_type != "major":
        return False
    return True


# ── Digest helpers ────────────────────────────────────────────────────────────

def _should_send_digest(mode: str) -> bool:
    """
    Evaluate whether a digest notification should fire right now.

    Modes:
      daily    — once per day at digest_time in digest_timezone
      weekly   — once per week on digest_day(s) at digest_time in digest_timezone
      interval — every digest_interval_hours hours
    """
    from models import Settings
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    if mode not in ("daily", "weekly", "interval"):
        return False

    now_utc  = datetime.now(timezone.utc)
    last_str = Settings.get("last_digest_sent", "")

    def _last_dt():
        if not last_str:
            return None
        try:
            return datetime.fromisoformat(last_str)
        except Exception:
            return None

    if mode == "interval":
        try:
            hours = max(1, int(Settings.get("digest_interval_hours", "6")))
        except Exception:
            hours = 6
        last = _last_dt()
        if not last:
            return True
        return (now_utc - last) >= timedelta(hours=hours)

    # Resolve user timezone — fall back to UTC if invalid/missing
    tz_name = Settings.get("digest_timezone", "UTC") or "UTC"
    try:
        tz = ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, Exception):
        tz = timezone.utc
    now = now_utc.astimezone(tz)

    # Parse target time in user's timezone
    try:
        raw_time = Settings.get("digest_time", "09:00") or "09:00"
        th, tm   = map(int, raw_time.split(":"))
        th = max(0, min(23, th))
        tm = max(0, min(59, tm))
    except Exception:
        th, tm = 9, 0

    # Not yet time today (in user's timezone)
    if now.hour < th or (now.hour == th and now.minute < tm):
        return False

    if mode == "daily":
        last = _last_dt()
        if not last:
            return True
        last_local = last.astimezone(tz)
        return last_local.date() < now.date()

    if mode == "weekly":
        try:
            raw         = Settings.get("digest_day", "") or ""
            target_days = {int(d.strip()) for d in raw.split(",") if d.strip().isdigit()}
        except Exception:
            target_days = set()
        if not target_days:
            return False
        if now.weekday() not in target_days:
            return False
        last = _last_dt()
        if not last:
            return True
        last_local = last.astimezone(tz)
        return last_local.date() < now.date()

    return False


def _build_digest(apps: list, template: str | None = None) -> str:
    """Build the digest message body from a list of outdated TrackedApp objects."""
    tmpl      = (template or "").strip() or DEFAULT_DIGEST_TEMPLATE
    lines     = []
    name_lines = []
    for a in apps:
        lines.append(f"• *{a.name}*: `{a.version}` → `{a.latest_version}`")
        name_lines.append(f"• {a.name}")
    list_str  = "\n".join(lines)
    names_str = "\n".join(name_lines)
    date_str  = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return _fill(tmpl, {"count": len(apps), "list": list_str, "names": names_str, "date": date_str})


# ── Dispatch ──────────────────────────────────────────────────────────────────

def dispatch_notifications(notify_list: list, flask_app) -> None:
    """
    Send immediate or digest notifications after a version check run.

    notify_list: list of result dicts from version_checker.check_one()
                 where result["notify"] is True.
    flask_app:   Flask application (for app_context).

    Reads Settings for telegram_token, telegram_chat_id, webhook_url, digest_mode,
    notify_template, digest_template. Writes last_digest_sent on digest send.
    """
    from models import Settings, TrackedApp, db

    with flask_app.app_context():
        token  = Settings.get("telegram_token",  "")
        chatid = Settings.get("telegram_chat_id", "")
        hook   = Settings.get("webhook_url",      "")
        digest = Settings.get("digest_mode",      "immediate")

        if digest == "immediate":
            tmpl = Settings.get("notify_template", "")
            for r in notify_list:
                msg = _render_template(tmpl, r)
                if token and chatid:
                    try:
                        send_telegram(token, chatid, msg)
                    except Exception as e:
                        log.warning("Telegram: %s", e)
                if hook:
                    try:
                        send_webhook(hook, r)
                    except Exception as e:
                        log.warning("Webhook: %s", e)
        else:
            if _should_send_digest(digest):
                # Same per-app gates as immediate mode: ignored version, snooze
                # and notify_policy "never". ("major_only" needs the bump type,
                # which is only known at check time, so it is not applied here.)
                outdated = [
                    a for a in TrackedApp.query.all()
                    if a.status == "outdated"
                    and (a.notify_policy or "always") != "never"
                    and should_notify(a, "major")
                ]
                if outdated:
                    digest_tmpl = Settings.get("digest_template", "")
                    msg = _build_digest(outdated, template=digest_tmpl)
                    if token and chatid:
                        try:
                            send_telegram(token, chatid, msg)
                        except Exception as e:
                            log.warning("Telegram: %s", e)
                    if hook:
                        try:
                            send_webhook(hook, {"digest": [a.to_dict() for a in outdated]})
                        except Exception as e:
                            log.warning("Webhook: %s", e)
                    Settings.set("last_digest_sent", datetime.now(timezone.utc).isoformat())
                    db.session.commit()


def send_scan_summary(flask_app) -> None:
    """
    Send a Telegram scan-summary message if scan_summary_notify is 'on'.
    Called at the end of every scheduled version check run.

    This is the single canonical implementation — the dead POST /api/scan-summary
    endpoint was removed in v2.4 (P2).
    """
    from models import Settings, TrackedApp

    with flask_app.app_context():
        if Settings.get("scan_summary_notify", "off") != "on":
            return
        token   = Settings.get("telegram_token",  "")
        chat_id = Settings.get("telegram_chat_id", "")
        if not token or not chat_id:
            return

        all_apps = TrackedApp.query.all()
        outdated = [a for a in all_apps if a.status == "outdated"]
        err_apps = [a for a in all_apps if a.status == "error"]
        lines    = [
            f"📊 *Vigil scan complete* — "
            f"{datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}"
        ]
        if outdated:
            lines.append(
                f"🔴 {len(outdated)} outdated: "
                + ", ".join(a.name for a in outdated[:10])
            )
        if err_apps:
            lines.append(
                f"⚠️ {len(err_apps)} errors: "
                + ", ".join(a.name for a in err_apps[:5])
            )
        if not outdated and not err_apps:
            lines.append("✅ All apps are up to date.")
        try:
            send_telegram(token, chat_id, "\n".join(lines))
            log.info("Scan summary sent to Telegram.")
        except Exception as exc:
            log.warning("Scan summary telegram error: %s", exc)


def notify_action(
    app_name: str,
    action: str,
    from_ver: str,
    to_ver: str,
    status: str,
    host_name: str = "",
    error: str = "",
) -> None:
    """
    Fire a Telegram + webhook notification after an update or revert action.
    Runs best-effort — never raises.

    Previously _notify_action() in routes/hosts.py.
    Moved here in v2.5 so routes/hosts.py no longer imports from scheduler.
    """
    from models import Settings

    try:
        token   = Settings.get("telegram_token",  "")
        chat_id = Settings.get("telegram_chat_id", "")
        webhook = Settings.get("webhook_url",      "")

        if action == "update" and status == "success":
            icon = "✅"
            verb = "updated"
        elif action == "revert" and status == "success":
            icon = "↩️"
            verb = "reverted"
        elif status == "failed":
            icon = "❌"
            verb = "update failed"
        else:
            icon = "ℹ️"
            verb = action

        lines = [f"{icon} *{app_name}* {verb}"]
        lines.append(f"{from_ver} → {to_ver}")
        if host_name:
            lines.append(f"Host: {host_name}")
        if error:
            lines.append(f"Error: {error}")

        msg = "\n".join(lines)

        if token and chat_id:
            send_telegram(token, chat_id, msg)
        if webhook:
            send_webhook(webhook, {
                "text": msg, "app": app_name,
                "action": action, "status": status,
                "from": from_ver, "to": to_ver,
            })
    except Exception as exc:
        log.warning("notify_action failed: %s", exc)
