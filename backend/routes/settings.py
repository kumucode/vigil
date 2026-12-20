"""
routes/settings.py — Settings, notifications, health.

  GET    /api/health
  GET    /api/settings
  POST   /api/settings
  POST   /api/settings/test-telegram
"""

import base64
import logging
import os
import re

from flask import Blueprint, jsonify, request

from config import MAX_ICON_BYTES
from models import Settings
from scheduler import get_scheduler_status, reschedule_interval
from utils import clamp, require_auth

log = logging.getLogger(__name__)
bp  = Blueprint("settings", __name__)


# ── Health ────────────────────────────────────────────────────────────────────

@bp.get("/api/health")
def health():
    return jsonify({"status": "ok", "scheduler": get_scheduler_status()})


# ── Public branding (no auth required) ───────────────────────────────────────

@bp.get("/api/settings/branding")
def get_branding():
    """Public endpoint — returns only visual branding (name, logo, theme).
    Called before authentication so the login and change-password screens
    show the correct custom branding and theme.

    An empty theme_preset / app_accent means "never chosen on the server" —
    the client then keeps its locally cached theme."""
    return jsonify({
        "app_name":     Settings.get("app_name",     "Vigil"),
        "app_logo":     Settings.get("app_logo",     ""),
        "app_accent":   Settings.get("app_accent",   ""),
        "theme_preset": Settings.get("theme_preset", ""),
    })


# ── Validation ───────────────────────────────────────────────────────────────

THEME_PRESETS = {"warm-paper", "nordic", "slate", "carbon", "midnight"}
_HEX_RE       = re.compile(r"^#[0-9a-fA-F]{6}$")
_TIME_RE      = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def _int_in(value, lo: int, hi: int) -> bool:
    try:
        return lo <= int(value) <= hi
    except (TypeError, ValueError):
        return False


def _validate_setting(key: str, value) -> str | None:
    """Return an error message for an invalid value, or None when it is fine.
    Empty values are always accepted (they mean "use the default")."""
    if value in (None, ""):
        return None
    if key == "app_accent" and not _HEX_RE.match(str(value)):
        return "Accent colour must be a #RRGGBB hex value."
    if key == "theme_preset" and value not in THEME_PRESETS:
        return f"Unknown theme preset '{value}'."
    if key == "check_interval_hours" and not _int_in(value, 1, 168):
        return "Check interval must be between 1 and 168 hours."
    if key == "digest_interval_hours" and not _int_in(value, 1, 168):
        return "Digest interval must be between 1 and 168 hours."
    if key == "digest_mode" and value not in ("immediate", "daily", "weekly", "interval"):
        return f"Unknown schedule mode '{value}'."
    if key == "digest_time" and not _TIME_RE.match(str(value)):
        return "Digest time must be HH:MM (24-hour)."
    if key == "scan_summary_notify" and value not in ("on", "off"):
        return "Scan summary must be 'on' or 'off'."
    if key in ("auto_update_enabled", "auto_update_dry_run") and str(value).lower() not in ("true", "false"):
        return f"{key} must be true or false."
    if key == "auto_update_max_per_run" and not _int_in(value, 1, 50):
        return "Auto-update limit must be between 1 and 50."
    if key == "webhook_url" and not str(value).strip().startswith(("http://", "https://")):
        return "Webhook URL must start with http:// or https://."
    return None


# ── Settings ──────────────────────────────────────────────────────────────────

@bp.get("/api/settings")
def get_settings():
    _, err = require_auth()
    if err:
        return err
    token = Settings.get("telegram_token", "")

    # RISK-25 — expose the outcome of the last notification send so a revoked
    # token or dead webhook is visible instead of failing silently.
    try:
        from services.notifications import delivery_status
        _delivery = delivery_status()
    except Exception:                                  # noqa: BLE001
        _delivery = {}

    return jsonify({
        "delivery_status":       _delivery,
        "auto_update_enabled":     Settings.get("auto_update_enabled",     "false"),
        "auto_update_dry_run":     Settings.get("auto_update_dry_run",     "true"),
        "auto_update_max_per_run": Settings.get("auto_update_max_per_run", "3"),
        "telegram_token_set":    bool(token),
        "telegram_chat_id":      Settings.get("telegram_chat_id",       ""),
        "webhook_url":           Settings.get("webhook_url",             ""),
        "digest_mode":           Settings.get("digest_mode",             "immediate"),
        "digest_time":           Settings.get("digest_time",             "09:00"),
        "digest_day":            Settings.get("digest_day",              ""),
        "digest_interval_hours": Settings.get("digest_interval_hours",   "6"),
        "digest_template":       Settings.get("digest_template",         ""),
        "digest_timezone":       Settings.get("digest_timezone",         "UTC"),
        "check_interval_hours":  Settings.get("check_interval_hours",
                                              os.getenv("CHECK_INTERVAL_HOURS", "6")),
        "custom_css":            Settings.get("custom_css",              ""),
        "app_name":              Settings.get("app_name",                "Vigil"),
        "app_logo":              Settings.get("app_logo",                ""),
        "app_accent":            Settings.get("app_accent",              ""),
        "theme_preset":          Settings.get("theme_preset",            ""),
        "notify_template":       Settings.get("notify_template",         ""),
        "scan_summary_notify":   Settings.get("scan_summary_notify",     "off"),
    })


@bp.post("/api/settings")
def save_settings():
    _, err = require_auth()
    if err:
        return err
    data    = request.get_json(silent=True) or {}
    allowed = (
        "telegram_token", "telegram_chat_id", "webhook_url",
        "digest_mode", "digest_time", "digest_day", "digest_interval_hours",
        "digest_template", "digest_timezone",
        "check_interval_hours", "custom_css",
        "app_name", "app_logo", "app_accent", "theme_preset",
        "notify_template", "scan_summary_notify",
        "auto_update_enabled", "auto_update_dry_run", "auto_update_max_per_run",
    )

    # Validate everything first, then write — so a bad field can no longer
    # leave half of the form saved.
    problems = [msg for msg in (_validate_setting(k, data[k]) for k in allowed if k in data) if msg]
    if problems:
        return jsonify({"error": " ".join(problems)}), 400

    for key in allowed:
        if key not in data:
            continue
        value = data[key]
        if value is None:
            value = ""
        elif isinstance(value, bool):
            value = "true" if value else "false"
        elif not isinstance(value, str):
            value = str(value)

        if key == "app_logo" and value:
            try:
                _, enc = value.split(",", 1)
                if len(base64.b64decode(enc)) > MAX_ICON_BYTES:
                    return jsonify({"error": "Logo too large (max 512 KB)."}), 413
            except Exception:
                return jsonify({"error": "Invalid logo data."}), 400

        if key == "app_name":
            value = clamp((value or "").strip(), "app_name") or "Vigil"
        elif key == "webhook_url":
            value = clamp((value or "").strip(), "webhook_url")
        elif key == "notify_template":
            value = clamp(value or "", "notify_template")
        elif key == "custom_css":
            if len(value or "") > 50_000:
                log.warning("Large custom_css submitted (%d bytes)", len(value))

        Settings.set(key, value)

        if key == "check_interval_hours":
            try:
                reschedule_interval(max(1, int(value or 6)))
            except Exception as exc:                   # noqa: BLE001
                log.warning("Could not reschedule check interval: %s", exc)

    return jsonify({"status": "saved"})


# ── Telegram test ─────────────────────────────────────────────────────────────

@bp.post("/api/settings/test-telegram")
def test_telegram():
    """Send a test Telegram message using the currently configured credentials."""
    _, err = require_auth()
    if err:
        return err
    data    = request.get_json(silent=True) or {}
    token   = data.get("telegram_token")   or Settings.get("telegram_token",   "")
    chat_id = data.get("telegram_chat_id") or Settings.get("telegram_chat_id", "")

    if not token:
        return jsonify({"error": "No Telegram token configured. Save your token first."}), 400
    if not chat_id:
        return jsonify({"error": "No Chat ID configured. Enter your Chat ID first."}), 400

    from services.notifications import send_telegram
    try:
        send_telegram(token, chat_id,
                      "✅ *Vigil test notification*\n"
                      "Your Telegram integration is working correctly!")
        return jsonify({"status": "sent"})
    except Exception as exc:
        return jsonify({"error": str(exc)}), 502


def _serve_agent_file(filename: str):
    """Serve one of the agent files bundled with Vigil (plain text, from the first location that has it)."""
    import os
    from flask import send_file, abort
    candidates = [
        f"/app/agent/{filename}",
        os.path.join(os.path.dirname(__file__), "..", "..", "agent", filename),
        f"/opt/vigil/agent/{filename}",
    ]
    for path in candidates:
        path = os.path.normpath(path)
        if os.path.exists(path):
            return send_file(path, mimetype="text/plain")
    abort(404, f"{filename} not found")


@bp.get("/agent/install.sh")
def serve_agent_installer():
    """Serve the agent install script directly from Vigil."""
    return _serve_agent_file("install.sh")


@bp.get("/agent/vigil-agent.py")
def serve_agent_script():
    """Serve the agent Python script directly from Vigil."""
    return _serve_agent_file("vigil-agent.py")


@bp.get("/agent/vigil-setup.sh")
def serve_agent_setup_helper():
    """Serve the vigil-setup permission helper (installed on the host as /usr/local/bin/vigil-setup)."""
    return _serve_agent_file("vigil-setup.sh")


@bp.get("/agent/uninstall.sh")
def serve_agent_uninstaller():
    """Serve the agent uninstall script directly from Vigil."""
    return _serve_agent_file("uninstall.sh")
