"""
routes/apps.py — Category and app CRUD, checks, snooze, ignore, history, icons.

  GET    /api/categories
  POST   /api/categories
  PATCH  /api/categories/<id>
  DELETE /api/categories/<id>

  GET    /api/apps
  POST   /api/apps
  POST   /api/apps/import
  GET    /api/apps/export
  POST   /api/apps/recategorize
  PATCH  /api/apps/<id>
  DELETE /api/apps/<id>
  POST   /api/apps/<id>/icon
  POST   /api/apps/<id>/snooze
  DELETE /api/apps/<id>/snooze
  POST   /api/apps/<id>/ignore
  GET    /api/apps/<id>/history
  POST   /api/apps/<id>/check
  POST   /api/check
"""

import base64
import hashlib
import json
import logging
import re
import threading
from datetime import datetime, timedelta, timezone

import yaml
from flask import Blueprint, jsonify, make_response, request

from categories import auto_categorize, recategorize_all
from config import MAX_ICON_BYTES, SKIP_TAGS
from models import Category, Host, TrackedApp, db
from utils import clamp, now_str, require_auth, require_str

log = logging.getLogger(__name__)
bp  = Blueprint("apps", __name__)


# ── Helpers ───────────────────────────────────────────────────────────────────

# Generic leaf names that are not useful as app names (e.g. registry/server → "registry")
_GENERIC_NAMES = {"server", "app", "backend", "frontend", "service",
                  "worker", "api", "main", "core", "base"}


def _parse_image_name(image: str) -> str:
    """Derive a human-readable app name from a Docker image string."""
    base  = image.split(":")[0]
    parts = base.split("/")
    name  = parts[-1]
    if name.lower() in _GENERIC_NAMES and len(parts) > 1:
        candidate = parts[-2]
        if "." not in candidate:
            name = candidate
    return name.replace("-", " ").replace("_", " ").title()


def _split_image_ref(raw: str) -> tuple[str, str | None]:
    """
    Split an image reference into (repository, tag).

    The tag separator is the last ':' that comes AFTER the last '/', so a
    registry port is never mistaken for a tag:
        "nginx:1.27"                  -> ("nginx", "1.27")
        "registry.lan:5000/team/app"  -> ("registry.lan:5000/team/app", None)
        "ghcr.io/o/app:1.2@sha256:.." -> ("ghcr.io/o/app", "1.2")
    Returns tag=None when the reference carries no tag.
    """
    ref = (raw or "").strip().split("@", 1)[0]      # drop any digest
    ci, si = ref.rfind(":"), ref.rfind("/")
    if ci > si:
        return ref[:ci], (ref[ci + 1:] or None)
    return ref, None


def _parse_compose_images(content: str) -> list[dict]:
    """
    Parse a docker-compose YAML and return a list of
    {'image': ..., 'name': ..., 'version': ...} dicts.
    """
    data = yaml.safe_load(content)
    if not isinstance(data, dict):
        raise ValueError("not a docker-compose file (expected a mapping with a 'services' key)")
    services = data.get("services") or {}
    if not isinstance(services, dict):
        raise ValueError("'services' must be a mapping of service names")
    items    = []
    for svc_name, svc in services.items():
        raw = svc.get("image", "") if isinstance(svc, dict) else ""
        if not raw or not isinstance(raw, str):
            continue                                  # build-only service
        repo, tag = _split_image_ref(raw)
        if not repo:
            continue
        tag = tag or "latest"
        items.append({
            "image":   repo,
            "version": tag,
            "name":    _parse_image_name(repo) or svc_name,
        })
    return items


def _norm(s: str | None) -> str:
    return (s or "").lstrip("v")


def _sort_key(s: str | None) -> tuple:
    return tuple(int(x) for x in (_norm(s) or "0").replace("-", ".").split(".") if x.isdigit()) or (0,)


def _derive_status(version: str, latest: str | None) -> str:
    """
    Compute display status from version strings.

    Delegates the actual comparison to services.version_checker._smart_gte so
    the status shown after a manual edit matches exactly what the next
    scheduled scan will compute. Previously this used a local _sort_key that
    silently dropped build-flavour suffixes ("1.27.3-rootless") and could
    disagree with the scanner.
    """
    v = _norm(version)
    p = re.split(r"[.\-]", v)[0] if v else ""
    if v in SKIP_TAGS or p in SKIP_TAGS:
        return "pinned"
    if not latest:
        return "unknown"
    if _norm(version) == _norm(latest):
        return "up-to-date"

    from services.version_checker import _smart_gte
    cmp = _smart_gte(version, latest)
    if cmp is None:
        return "unknown"
    return "up-to-date" if cmp else "outdated"


def _keywords_str(value) -> str:
    """
    Normalise category keywords to the stored comma-separated form.

    The API returns keywords as a list (Category.to_dict) and the UI sends
    them back the same way; a plain comma-separated string is accepted too.
    Assigning the raw list to the Text column raised on commit, so creating
    or editing a category with keywords returned a 500.
    """
    if isinstance(value, (list, tuple)):
        parts = [str(k) for k in value]
    else:
        parts = str(value or "").split(",")
    cleaned = [k.strip().lower() for k in parts if k and k.strip()]
    return clamp(", ".join(dict.fromkeys(cleaned)), "keywords") or ""


def _int_or(value, default):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


# ══════════════════════════════════════════════════════════════════════════════
# CATEGORIES
# ══════════════════════════════════════════════════════════════════════════════

@bp.get("/api/categories")
def list_categories():
    # Intentionally public — frontend needs categories before auth to render login
    cats = Category.query.order_by(Category.sort_order, Category.label).all()
    return jsonify([c.to_dict() for c in cats])


@bp.post("/api/categories")
def create_category():
    _, err = require_auth()
    if err:
        return err
    data = request.get_json(silent=True) or {}

    key, e   = require_str(data, "key",   "Category key",   min_len=1)
    if e: return e
    label, e = require_str(data, "label", "Category label", min_len=1)
    if e: return e
    color = clamp((data.get("color") or "#6b6b8a").strip(), "color")

    key = re.sub(r"[^a-z0-9_]", "", key.lower().replace(" ", "_"))
    if not key or key == "uncategorized":
        return jsonify({"error": "Category key must contain letters or digits."}), 400
    if Category.query.filter_by(key=key).first():
        return jsonify({"error": "Category key already exists."}), 409

    cat = Category(
        key=key, label=label, color=color,
        keywords=_keywords_str(data.get("keywords")),
        sort_order=_int_or(data.get("sort_order"), 100),
    )
    db.session.add(cat)
    db.session.commit()
    if cat.keywords:
        recategorize_all()
    return jsonify(cat.to_dict()), 201


@bp.patch("/api/categories/<int:cat_id>")
def update_category(cat_id):
    _, err = require_auth()
    if err:
        return err
    cat  = db.get_or_404(Category, cat_id)
    data = request.get_json(silent=True) or {}
    if "label"      in data: cat.label      = clamp(str(data["label"] or "").strip(), "label") or cat.label
    if "color"      in data: cat.color      = clamp(str(data["color"] or "").strip(), "color") or cat.color
    if "keywords"   in data: cat.keywords   = _keywords_str(data["keywords"])
    if "sort_order" in data: cat.sort_order = _int_or(data["sort_order"], cat.sort_order)
    db.session.commit()
    if "keywords" in data:
        recategorize_all()
    return jsonify(cat.to_dict())


@bp.delete("/api/categories/<int:cat_id>")
def delete_category(cat_id):
    _, err = require_auth()
    if err:
        return err
    cat = db.get_or_404(Category, cat_id)
    if cat.is_default:
        return jsonify({"error": "Built-in categories cannot be deleted."}), 403
    # Apps in this category go back to Uncategorized (and become eligible for
    # auto-categorisation again). Previously they kept the deleted key and
    # showed up under a category that no longer existed.
    TrackedApp.query.filter_by(category=cat.key).update(
        {"category": "uncategorized", "category_locked": False},
        synchronize_session=False,
    )
    db.session.delete(cat)
    db.session.commit()
    return "", 204


# ══════════════════════════════════════════════════════════════════════════════
# APPS — CRUD
# ══════════════════════════════════════════════════════════════════════════════

@bp.get("/api/apps")
def list_apps():
    _, err = require_auth()
    if err:
        return err
    # Light payload: omits the base64 icon blobs (RISK-21). The dashboard polls
    # this every 60 seconds; inlining icons meant re-sending megabytes each time.
    return jsonify([
        a.to_dict(include_icon=False)
        for a in TrackedApp.query.order_by(TrackedApp.created_at.desc()).all()
    ])


@bp.get("/api/apps/<int:app_id>/icon")
def get_app_icon(app_id):
    """
    Serve one app's custom icon as raw image bytes.

    Split out of the list payload so icons transfer once and then hit the
    browser cache. The icon only changes when the user uploads a new one, so
    a strong ETag plus a long max-age is safe: a changed icon produces a
    different ETag and is re-fetched immediately.
    """
    _, err = require_auth()
    if err:
        return err

    entry = db.session.get(TrackedApp, app_id)
    if not entry or not entry.icon_data:
        return jsonify({"error": "No icon"}), 404

    raw = entry.icon_data or ""
    # Stored as a data URI: "data:image/png;base64,iVBOR..."
    mime = "image/png"
    b64  = raw
    if raw.startswith("data:"):
        try:
            header, b64 = raw.split(",", 1)
            mime = header[5:].split(";")[0] or "image/png"
        except ValueError:
            return jsonify({"error": "Malformed icon data"}), 500
    try:
        blob = base64.b64decode(b64)
    except Exception:                                  # noqa: BLE001
        return jsonify({"error": "Malformed icon data"}), 500

    etag = '"' + hashlib.sha256(blob).hexdigest()[:32] + '"'
    if request.headers.get("If-None-Match") == etag:
        return "", 304

    resp = make_response(blob)
    resp.headers["Content-Type"] = mime
    resp.headers["ETag"]         = etag
    # Short max-age rather than a long one: if the user replaces an icon we
    # want it visible within a minute, not a day. The ETag means the
    # revalidation that follows is a 304 with no body, so the bandwidth win
    # over inlining base64 in every poll is preserved either way.
    resp.headers["Cache-Control"] = "private, max-age=60, must-revalidate"
    return resp


@bp.post("/api/apps")
def add_app():
    _, err = require_auth()
    if err:
        return err
    data = request.get_json(silent=True) or {}

    image, e   = require_str(data, "image",   "Image")
    if e: return e
    name, e    = require_str(data, "name",    "Name")
    if e: return e
    version, e = require_str(data, "version", "Version")
    if e: return e

    if TrackedApp.query.filter_by(image=image).first():
        return jsonify({"error": "Already tracked."}), 409

    raw_cat  = clamp((data.get("category") or "").strip(), "category")
    category = raw_cat if (raw_cat and raw_cat != "uncategorized") else auto_categorize(image)

    entry = TrackedApp(
        image=image, name=name, version=version,
        category=category, status="unknown",
    )
    db.session.add(entry)
    db.session.commit()
    return jsonify(entry.to_dict()), 201


@bp.post("/api/apps/import")
def import_compose():
    _, err = require_auth()
    if err:
        return err
    content = (request.get_json(silent=True) or {}).get("compose", "")
    if not content:
        return jsonify({"error": "No compose content."}), 400
    try:
        items = _parse_compose_images(content)
    except Exception as exc:
        return jsonify({"error": f"YAML error: {exc}"}), 400

    added, skipped = [], []
    for item in items:
        if TrackedApp.query.filter_by(image=item["image"]).first():
            skipped.append(item["image"])
            continue
        db.session.add(TrackedApp(
            image=item["image"], name=item["name"],
            version=item["version"],
            category=auto_categorize(item["image"]),
            status="unknown",
        ))
        added.append(item["image"])
    db.session.commit()
    return jsonify({"added": added, "skipped": skipped}), 201


@bp.post("/api/apps/import-json")
def import_json():
    """Restore apps from a Vigil JSON export.

    Body: { "apps": [...], "replace": bool }

    If replace=true, all existing TrackedApps are deleted first.
    Returns: { "created": N, "updated": N, "skipped": N }
    """
    _, err = require_auth()
    if err:
        return err
    body = request.get_json(silent=True) or {}
    apps_data = body.get("apps", [])
    replace   = bool(body.get("replace", False))

    if not isinstance(apps_data, list) or not apps_data:
        return jsonify({"error": "No apps provided."}), 400

    created = updated = skipped = 0
    # Fields copied verbatim when present (see _coerce below)
    COPY = ("notes", "version_source_url", "app_url", "install_path", "container_id",
            "service_name", "auto_update", "icon_data", "custom_icon",
            "ignored_version", "snoozed_until", "notify_policy")
    MERGE = ("notes", "category", "version_source_url", "app_url", "install_path",
             "container_id", "service_name", "auto_update", "icon_data", "custom_icon")

    def _coerce(key, value):
        if key == "icon_data":
            return value if isinstance(value, str) and value.startswith("data:image/") else None
        if key in ("app_url", "version_source_url"):
            v = str(value).strip()
            return v if v.startswith(("http://", "https://")) else None
        return clamp(str(value), key)

    # One transaction: in replace mode the existing apps are only gone once
    # the whole file has been accepted. (They used to be deleted and
    # committed first, so a bad file left the dashboard empty.)
    try:
        if replace:
            TrackedApp.query.delete(synchronize_session=False)
            db.session.flush()

        known_hosts = {h for (h,) in db.session.query(Host.id).all()}
        seen = set()

        for item in apps_data:
            if not isinstance(item, dict):
                skipped += 1
                continue
            image, tag = _split_image_ref(str(item.get("image") or ""))
            image = clamp(image, "image")
            if not image or image in seen:
                skipped += 1
                continue
            seen.add(image)

            host_id = item.get("host_id")
            host_id = host_id if host_id in known_hosts else None

            existing = None if replace else TrackedApp.query.filter_by(image=image).first()
            if existing:
                # Merge mode: update descriptive fields, keep status/version
                for key in MERGE:
                    if item.get(key) is not None:
                        setattr(existing, key, _coerce(key, item[key]))
                if host_id is not None:
                    existing.host_id = host_id
                updated += 1
                continue

            entry = TrackedApp(
                image    = image,
                name     = clamp(str(item.get("name") or "").strip(), "name") or _parse_image_name(image),
                version  = clamp(str(item.get("version") or "").strip(), "version") or tag or "latest",
                # Status and latest version are recomputed by the next check
                status   = "unknown",
                category = clamp(str(item.get("category") or ""), "category") or auto_categorize(image),
                host_id  = host_id,
            )
            for key in COPY:
                if item.get(key) is not None:
                    setattr(entry, key, _coerce(key, item[key]))
            db.session.add(entry)
            created += 1

        db.session.commit()
    except Exception as exc:                           # noqa: BLE001
        db.session.rollback()
        log.exception("JSON import failed - nothing was changed")
        return jsonify({"error": f"Import failed, nothing was changed: {exc}"}), 400

    return jsonify({"created": created, "updated": updated, "skipped": skipped}), 201


@bp.get("/api/apps/export")
def export_apps():
    _, err = require_auth()
    if err:
        return err
    return jsonify({
        "exported_at": now_str(),
        "apps": [a.to_dict() for a in TrackedApp.query.order_by(TrackedApp.created_at).all()],
    })


@bp.post("/api/apps/recategorize")
def recategorize_apps():
    """Re-run auto-categorisation on all non-locked apps."""
    _, err = require_auth()
    if err:
        return err
    updated = recategorize_all()
    # Light form — this replaces the client's app list, same as /api/apps.
    apps    = [a.to_dict(include_icon=False) for a in TrackedApp.query.order_by(TrackedApp.created_at.desc()).all()]
    return jsonify({"updated": updated, "apps": apps})


@bp.patch("/api/apps/<int:app_id>")
def update_app(app_id):
    _, err = require_auth()
    if err:
        return err
    entry = db.get_or_404(TrackedApp, app_id)
    data  = request.get_json(silent=True) or {}

    if "version" in data:
        entry.version = clamp((data["version"] or "").strip(), "version") or entry.version
        entry.status  = _derive_status(entry.version, entry.latest_version)

    for field in ("category", "notify_policy", "notes",
                  "install_path", "container_id", "ignored_version",
                  "service_name", "auto_update"):
        if field in data:
            setattr(entry, field, clamp(data[field], field))

    # URL fields — only allow http:// and https:// to prevent javascript: and file:// URIs
    for url_field in ("app_url", "version_source_url"):
        if url_field in data:
            raw_url = (data[url_field] or "").strip()
            if raw_url and not raw_url.startswith(("http://", "https://")):
                return jsonify({"error": f"{url_field} must start with http:// or https://"}), 400
            setattr(entry, url_field, clamp(raw_url, url_field) or None)

    if "category" in data:
        chosen = (data["category"] or "").strip()
        entry.category_locked = (chosen != "" and chosen != "uncategorized")

    if "host_id" in data:
        entry.host_id = _int_or(data["host_id"], None) if data["host_id"] else None

    if "custom_icon" in data:
        entry.custom_icon = (clamp(data["custom_icon"], "custom_icon") or "").strip() or None

    new_name = str(data.get("name") or "").strip() if "name" in data else ""

    if "image" in data and str(data["image"] or "").strip():
        new_image, new_tag = _split_image_ref(clamp(str(data["image"]).strip(), "image"))
        if not new_image:
            return jsonify({"error": "Image is required."}), 400

        if new_image != entry.image:
            # A different repository: this is effectively a different app, so
            # everything derived from the old image is reset.
            conflict = TrackedApp.query.filter(
                TrackedApp.image == new_image, TrackedApp.id != app_id
            ).first()
            if conflict:
                return jsonify({"error": "Another app is already tracking that image."}), 409

            # Keep a display name the user chose; only follow the image when
            # the name was still the auto-derived one.
            if not new_name and entry.name == _parse_image_name(entry.image):
                new_name = _parse_image_name(new_image)

            entry.image = new_image
            if "category" not in data:
                best = auto_categorize(new_image)
                if best != "uncategorized":
                    entry.category = best
            entry.latest_version     = None
            entry.status             = "unknown"
            entry.detection_channel  = None
            if "version_source_url" not in data:
                entry.version_source_url = None

        # Same repository, new tag ("app:1.2" -> "app:1.3") is just a version
        # edit. It used to take the reset path above and wipe the custom
        # name, release-notes URL and detected channel.
        if new_tag and new_tag != entry.version:
            entry.version = clamp(new_tag, "version")
            entry.status  = _derive_status(entry.version, entry.latest_version)

    if new_name:
        entry.name = clamp(new_name, "name")

    db.session.commit()
    return jsonify(entry.to_dict())


@bp.delete("/api/apps/<int:app_id>")
def delete_app(app_id):
    _, err = require_auth()
    if err:
        return err
    entry = db.get_or_404(TrackedApp, app_id)
    db.session.delete(entry)
    db.session.commit()
    return "", 204


@bp.post("/api/apps/<int:app_id>/icon")
def upload_icon(app_id):
    _, err = require_auth()
    if err:
        return err
    entry = db.get_or_404(TrackedApp, app_id)
    data  = request.get_json(silent=True) or {}

    # The UI posts {"data_uri": "..."}; {"icon_data": "..."} is accepted too.
    # Only "icon_data" was read before v3.0, so every upload from the UI was
    # treated as "no icon" and silently cleared the icon instead of saving it.
    b64 = data.get("data_uri") or data.get("icon_data")
    if not b64:
        entry.icon_data = None
        db.session.commit()
        return jsonify(entry.to_dict())

    try:
        if not isinstance(b64, str) or not b64.startswith("data:image/"):
            raise ValueError("not an image data URI")
        _, encoded = b64.split(",", 1)
        if len(base64.b64decode(encoded)) > MAX_ICON_BYTES:
            return jsonify({"error": "Icon too large (max 512 KB)."}), 413
    except Exception:
        return jsonify({"error": "Invalid icon data."}), 400

    entry.icon_data   = b64
    entry.custom_icon = None
    db.session.commit()
    return jsonify(entry.to_dict())


@bp.post("/api/apps/<int:app_id>/snooze")
def snooze_app(app_id):
    _, err = require_auth()
    if err:
        return err
    entry = db.get_or_404(TrackedApp, app_id)
    data  = request.get_json(silent=True) or {}
    # The UI posts {"days": N}; an explicit ISO timestamp {"until": "..."} is
    # accepted too. Only "until" was read before v3.0, so snoozing from the UI
    # stored an empty value and never suppressed anything.
    if data.get("days") is not None:
        days = _int_or(data.get("days"), 0)
        if not 1 <= days <= 365:
            return jsonify({"error": "days must be between 1 and 365."}), 400
        until = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()
    elif data.get("until"):
        try:
            parsed = datetime.fromisoformat(str(data["until"]))
        except ValueError:
            return jsonify({"error": "until must be an ISO-8601 timestamp."}), 400
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        until = parsed.isoformat()
    else:
        return jsonify({"error": "Provide days or until."}), 400
    entry.snoozed_until = until
    db.session.commit()
    return jsonify(entry.to_dict())


@bp.delete("/api/apps/<int:app_id>/snooze")
def unsnooze_app(app_id):
    _, err = require_auth()
    if err:
        return err
    entry = db.get_or_404(TrackedApp, app_id)
    entry.snoozed_until = None
    db.session.commit()
    return jsonify(entry.to_dict())


@bp.post("/api/apps/<int:app_id>/ignore")
def ignore_version(app_id):
    _, err = require_auth()
    if err:
        return err
    entry = db.get_or_404(TrackedApp, app_id)
    data  = request.get_json(silent=True) or {}
    entry.ignored_version = clamp(data.get("version"), "version")
    db.session.commit()
    return jsonify(entry.to_dict())


@bp.get("/api/apps/<int:app_id>/history")
def get_history(app_id):
    _, err = require_auth()
    if err:
        return err
    entry = db.get_or_404(TrackedApp, app_id)
    try:
        return jsonify(json.loads(entry.version_history or "[]"))
    except (json.JSONDecodeError, TypeError) as exc:
        log.warning("Failed to parse version_history for app %d: %s", app_id, exc)
        return jsonify([])


# ── Version checks ────────────────────────────────────────────────────────────

@bp.post("/api/apps/<int:app_id>/check")
def check_one_app(app_id):
    """Run a version check for a single app and return the updated record."""
    _, err = require_auth()
    if err:
        return err
    from flask import current_app
    from services.version_checker import check_one
    check_one(app_id, current_app._get_current_object())
    db.session.expire_all()        # check_one committed through its own app context
    entry = db.session.get(TrackedApp, app_id)
    if not entry:
        return jsonify({"error": "Not found"}), 404
    return jsonify(entry.to_dict())


@bp.post("/api/check")
def trigger_check():
    """Manually trigger a full version check for all tracked apps."""
    _, err = require_auth()
    if err:
        return err
    from flask import current_app
    from scheduler import run_version_checks
    data      = request.get_json(silent=True) or {}
    app_ids   = data.get("app_ids")
    flask_app = current_app._get_current_object()
    threading.Thread(
        target=run_version_checks,
        args=(flask_app, app_ids),
        daemon=True,
    ).start()
    return jsonify({"status": "started"})
