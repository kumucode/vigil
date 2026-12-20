"""
app.py — Flask application factory for Vigil.

Creates the Flask app, wires up the database, runs migrations,
seeds default data, starts the scheduler, and registers all route
blueprints.  Route logic lives in routes/.

Quick-start:
  docker compose up -d
  open http://<server-ip>:3000

Default credentials: admin / admin  (forced change on first login)
"""

import logging
import os
import secrets
from datetime import timedelta

from flask import Flask
from flask_cors import CORS

from migrations import run_migrations
from models import db
from categories import ensure_default_categories, recategorize_all
from scheduler import start_scheduler

log = logging.getLogger(__name__)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)


def _seed_config_from_env(flask_app: Flask) -> None:
    """
    One-time seeding of environment variable values into the Settings table.

    Only seeds keys that are absent or empty in the database — never overwrites
    a value the user has already configured via the UI.

    This resolves the dual-source drift problem for check_interval_hours and
    Telegram credentials: env vars serve as initial-setup convenience; after
    first run the database is always authoritative.

    See: vigil-refactor-execution-plan.md Phase P4, CONFIG-01/CONFIG-02.
    """
    from models import Settings

    seeds = [
        ("check_interval_hours", os.getenv("CHECK_INTERVAL_HOURS", "6")),
        ("telegram_token",       os.getenv("TELEGRAM_TOKEN",       "")),
        ("telegram_chat_id",     os.getenv("TELEGRAM_CHAT_ID",     "")),
    ]
    seeded = []
    for key, env_val in seeds:
        if env_val and not Settings.get(key):
            Settings.set(key, env_val)
            seeded.append(key)
            log.info("Config: seeded '%s' from environment.", key)

    if seeded:
        from models import db as _db
        _db.session.commit()
        log.info("Config seeding complete: %s", seeded)
    else:
        log.info("Config seeding: no keys needed seeding.")


def create_app() -> Flask:
    flask_app = Flask(__name__)

    # ── Database ───────────────────────────────────────────────────────────────
    data_dir = os.getenv("DATA_DIR", "/data")
    db_path  = os.path.join(data_dir, "tracker.db")
    flask_app.config["SQLALCHEMY_DATABASE_URI"]        = f"sqlite:///{db_path}"
    flask_app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

    # ── Secret key: persisted across restarts, generated once ─────────────────
    secret_file = os.path.join(data_dir, ".secret_key")
    if os.path.exists(secret_file):
        with open(secret_file, "rb") as f:
            flask_app.config["SECRET_KEY"] = f.read()
    else:
        key = secrets.token_bytes(32)
        with open(secret_file, "wb") as f:
            f.write(key)
        flask_app.config["SECRET_KEY"] = key

    # ── Session / cookie security ──────────────────────────────────────────────
    # SESSION_LIFETIME_HOURS is an absolute session lifetime (not idle timeout):
    # sessions expire N hours after login regardless of activity.
    _session_hours = int(os.getenv("SESSION_LIFETIME_HOURS", "12"))
    flask_app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(hours=_session_hours)
    flask_app.config["SESSION_COOKIE_HTTPONLY"]    = True
    flask_app.config["SESSION_COOKIE_SAMESITE"]    = "Lax"

    # RISK-03 — the session cookie used to travel in cleartext by default.
    # Explicit opt-in/opt-out still wins; when unset we mark the cookie Secure
    # only if the deployment declares an https origin, so a plain-HTTP LAN
    # install keeps working while a TLS install is protected automatically.
    _secure_env = os.getenv("SECURE_COOKIES", "").strip().lower()
    if _secure_env in ("1", "true", "yes"):
        _secure_cookies = True
    elif _secure_env in ("0", "false", "no"):
        _secure_cookies = False
    else:
        _secure_cookies = os.getenv("ALLOWED_ORIGIN", "").strip().lower().startswith("https://")
    flask_app.config["SESSION_COOKIE_SECURE"] = _secure_cookies

    db.init_app(flask_app)

    # ── CORS ───────────────────────────────────────────────────────────────────
    # RISK-02 — this used to default to "*" while supports_credentials=True,
    # so any site the user visited could make authenticated requests to Vigil
    # using their live session cookie. The default is now same-origin only.
    # Set ALLOWED_ORIGIN explicitly to serve the UI from another origin.
    _origin_env = os.getenv("ALLOWED_ORIGIN", "").strip()
    if not _origin_env:
        # Same-origin: the browser sends no Origin header for these requests,
        # so no CORS headers are required and none are granted.
        log.info("[CORS] ALLOWED_ORIGIN unset — same-origin only (recommended).")
        CORS(flask_app, resources={r"/api/*": {"origins": []}},
             supports_credentials=True)
    elif _origin_env == "*":
        log.warning(
            "[CORS] ALLOWED_ORIGIN='*' with credentials enabled means ANY website "
            "can make authenticated requests to Vigil using the logged-in user's "
            "session cookie. Set it to your actual origin, e.g. "
            "https://vigil.example.com"
        )
        CORS(flask_app, resources={r"/api/*": {"origins": "*"}},
             supports_credentials=True)
    else:
        origins = [o.strip() for o in _origin_env.split(",") if o.strip()]
        log.info("[CORS] Allowed origins: %s", ", ".join(origins))
        CORS(flask_app, resources={r"/api/*": {"origins": origins}},
             supports_credentials=True)

    # ── Database init & seeding ────────────────────────────────────────────────
    with flask_app.app_context():
        db.create_all()

        # RISK-17 — the scheduler runs 10 concurrent check threads against
        # SQLite. In the default rollback-journal mode a writer blocks all
        # readers, producing "database is locked" errors under load. WAL lets
        # readers and a writer proceed together; busy_timeout makes competing
        # writers wait instead of failing immediately.
        try:
            with db.engine.connect() as _conn:
                _mode = _conn.exec_driver_sql("PRAGMA journal_mode=WAL;").scalar()
                _conn.exec_driver_sql("PRAGMA busy_timeout=5000;")
                _conn.exec_driver_sql("PRAGMA synchronous=NORMAL;")
            if str(_mode).lower() == "wal":
                log.info("[DB] journal_mode=WAL, busy_timeout=5000ms")
            else:
                log.warning("[DB] Could not enable WAL (mode=%s) — continuing in %s.",
                            _mode, _mode)
        except Exception as exc:                       # noqa: BLE001
            # Never block startup over a performance pragma.
            log.warning("[DB] Could not apply SQLite pragmas: %s", exc)

        run_migrations(db.engine)
        log.info("Database ready at %s", db_path)
        ensure_default_categories()
        recategorize_all()

        # Seed env-var config values into DB on first run (idempotent).
        # Must run after migrations so the settings table exists.
        _seed_config_from_env(flask_app)

    # ── Private CA (TLS for agent communication) ───────────────────────────────
    try:
        from ca import ensure_ca, ensure_vigil_client_cert
        ensure_ca()
        ensure_vigil_client_cert()
    except Exception as e:
        log.warning("Could not initialise Private CA: %s — agent TLS unavailable", e)

    # ── Scheduler ─────────────────────────────────────────────────────────────
    start_scheduler(flask_app)

    # ── Blueprints ─────────────────────────────────────────────────────────────
    from routes.auth     import bp as auth_bp
    from routes.apps     import bp as apps_bp
    from routes.settings import bp as settings_bp
    from routes.hosts    import bp as hosts_bp

    flask_app.register_blueprint(auth_bp)
    flask_app.register_blueprint(apps_bp)
    flask_app.register_blueprint(settings_bp)
    flask_app.register_blueprint(hosts_bp)

    return flask_app


app = create_app()


# ── Entry point (dev only — production uses gunicorn via entrypoint.sh) ────────
if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")), debug=False)
