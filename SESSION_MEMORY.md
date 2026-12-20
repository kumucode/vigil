# Vigil — Session Memory & Continuity File
> Last updated: December 2026 session (v3.0.1)  
> **Start every new session by reading this file first.**

---

## What is Vigil?

Vigil is a self-hosted Docker image version tracker. It monitors a list of Docker container images (e.g. `jellyfin/jellyfin:latest`, `lscr.io/linuxserver/sonarr`) and tells the user when a newer version is available upstream. Think of it as a homelab update dashboard.

**Key capabilities:**
- Tracks images from Docker Hub, GitHub Releases, GitLab, Gitea/Forgejo, Quay.io, and LinuxServer.io (lscr.io)
- Detects version bump type: major / minor / patch / unknown
- Sends Telegram and webhook notifications when updates are detected
- Supports remote agents (vigil-agent.py) deployed on other LXC/VM hosts, communicating over mutual TLS
- Full web UI (React SPA) with grid and compact-table views, five themes, categories, icon search, import/export

**Deployment:** Self-hosted via Docker Compose. Not a public SaaS — for personal homelab use.

---

## Current State: v3.0.1

v3.0.1 = agent v2.1 + installer v2.1 + `vigil-setup` + "Test access" (see `CHANGELOG.md` → `[3.0.1]` and the *Agent architecture (v2.1)* section below).

v3.0 = Phase P7 (frontend decomposition) complete + a bug-fix / UI-polish pass.
Full details: `CHANGELOG.md` → `[3.0.0]`.

### Deployed on:
- **Vigil host:** LXC 101, IP `192.168.1.10:3000` (Proxmox homelab)
- **Agents on:** Navidrome host LXC, BookStack host LXC (separate containers)

### Source of truth between sessions
- Project file **`vigil-v3.0.zip`** (latest release). Restore it into `/home/claude/vigil/`.
- This file (`SESSION_MEMORY.md`) is inside the zip and mirrored as a Project doc.

### Deploy commands:
```bash
# Full rebuild (use for ANY backend or frontend change)
docker compose down && docker compose build --no-cache && docker compose up -d

# Backend only
docker compose build --no-cache backend && docker compose up -d

# Frontend only
docker compose build --no-cache frontend && docker compose up -d

# ⚠️ NEVER use: docker compose down -v  (destroys DB volume tracker-data)
```

### Deploy method (homelab):
1. Download `vigil-v3.0.zip`
2. `rsync` to LXC 101
3. `unzip -o vigil-v3.0.zip -d /opt/vigil/`
4. `cd /opt/vigil && docker compose build --no-cache && docker compose up -d`
5. Migration v20 runs on first boot (data only — clears the old seeded JPEG logo; the bundled PNG is shown).

---

## File Structure

The canonical, annotated tree is **README.md → "Project layout"** (kept in sync
with the code). Rule: **every source file stays under 1,500 lines**; when a file
is split, record old → new in the CHANGELOG "Restructured" table and update the
README tree in the same change.

Frontend map (v3.0):
```
frontend/src/
├── App.jsx            composition root — hooks → screens/dialogs (~640 lines)
├── theme/             palettes.js (C tokens, presets) · globalCss.js (stylesheet + size scale)
├── hooks/             useTheme · useAuth · useSettings · useApps · useCategories ·
│                      useHostWizard · useIconSearch · useColumnLayout · useToast
├── components/        Topbar · DropdownMenu · StatisticsCards · DashboardToolbar ·
│                      ApplicationCard · CompactTable · CardMenu · CategoryPopover ·
│                      BrandLogo · Icon · AppIcon · ChannelPill · Toast · Tooltip · …
├── dialogs/           SettingsDialog (shell) + settings/<Tab>.jsx · HostWizard ·
│                      UpdateErrorDialog · OverrideDialog · Add/Import/History/… dialogs
├── pages/             AuthShell · LoginScreen · ChangePasswordScreen
└── services/          api.js · utils.js · designTokens.js · categories.js
```
Backend: unchanged layout since v2.5 (`routes/` + `services/`), plus
`services/auto_updater.py`. `_default_logo.py` was deleted in v3.0.

---

## Technology Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18.3.1 + Vite 5.4.1 (modular SPA, no router) |
| Backend | Flask 3.1.0 + Flask-SQLAlchemy 3.1.1 |
| Database | SQLite (via SQLAlchemy, WAL mode), 20 migrations |
| Scheduler | APScheduler 3.10.4 (BackgroundScheduler, daemon=True) |
| HTTP client | requests 2.32.3 |
| Crypto | cryptography 44.0.2 (AES-256-GCM, RSA, x509) |
| Passwords | bcrypt 4.2.1 |
| YAML | pyyaml 6.0.2 |
| TOTP QR | reportlab 4.2.5 (try/except fallback if missing) |
| Timezones | tzdata 2024.2 |
| Production server | gunicorn 22.0.0 (1 worker, 4 threads, 300s timeout) |
| Proxy | nginx:1.27-alpine |

---

## Database Schema (20 migrations, LATEST_VERSION = 20)

### Tables
| Table | Purpose | Growth risk |
|-------|---------|------------|
| `schema_version` | Single row, tracks migration level | None |
| `users` | Single admin user (no multi-user) | None |
| `categories` | 7 defaults + user-defined | Low |
| `tracked_apps` | Core: one row per image | `icon_data` col can be 512KB/row |
| `hosts` | Remote agent hosts | Low |
| `install_tokens` | Single-use, 5-min TTL tokens | Low — used tokens are deleted |
| `update_log` | Per-app update history | No auto-retention, manual clear only |
| `settings` | Key-value store (app config, tokens) | `app_logo` can be large |

### Key model fields of note
- `tracked_apps.icon_data`: base64 PNG up to 512KB
- `tracked_apps.version_history`: JSON array, capped at 20 by `MAX_HISTORY`
- `tracked_apps.auto_update`: read by `services/auto_updater.py` after each scan — gated by a global switch (off) and dry-run (on) in Settings → System
- `users.totp_secret`: encrypted at rest (same AES key as agent tokens); legacy plaintext is upgraded on login
- `settings.host_{id}_token`: AES-256-GCM encrypted agent token
- `hosts.token_hash`: vestigial, nullable since v19, no longer written

---

## Feature Inventory

### Authentication
- Username/password with bcrypt
- TOTP 2FA (custom RFC 6238 implementation using stdlib only)
- 8 backup codes (bcrypt-hashed)
- Session cookie (Flask built-in cookie sessions; flask-session was removed)
- Rate limiting on auth endpoints (`@rate_limited(max_hits=10, window_seconds=60)`)

### Version Checking
- Scheduler: `BackgroundScheduler`, interval from `CHECK_INTERVAL_HOURS` env var (default 6h)
- Per-app concurrent checks: `ThreadPoolExecutor(max_workers=10)`
- Status values: `up-to-date` (green), `outdated` (red), `error` (orange), `unknown` (purple), `pinned` (grey)
- Version bump detection: major / minor / patch / unknown
- `_is_version_tag()` and `_smart_gte()` for version comparison logic
  - Handles `nightly-X.Y.Z` style channel-prefixed tags → treated as versions
  - `1.2-nightly`, `1.2-stable` → treated as pinned (floating suffix)
  - `nightly` bare → pinned

### Registry Channels
| Key | Display | Label | Notes |
|-----|---------|-------|-------|
| `dockerhub` | Docker Hub 🐋 | `CH_LABELS["dockerhub"]` | |
| `github` | GitHub Releases 🐙 | | |
| `gitlab` | GitLab 🦊 | | |
| `gitea` | Gitea/Forgejo 🍵 | | `GITEA_TOKEN` env var (documented in .env.example) |
| `quay` | Quay.io 🔵 | | |
| `lscr` | LinuxServer 🐧 | `CH_LABELS["lscr"]` | Routes through `fetch_dockerhub_latest` but returns `"lscr"` key |
| `unknown` | Unknown ❓ | | |

> `CH_LABELS` is defined once, in `backend/config.py` (since P3). Keep it in sync with `CHANNEL_META` in `frontend/src/components/ChannelPill.jsx`.

### Notifications
- Telegram bot (`TELEGRAM_TOKEN`, `TELEGRAM_CHAT_ID`)
- Webhook (POST JSON)
- Per-app toggle for notification on major/minor/patch bumps
- Configurable notification template
- Digest mode (scheduled summary)

### Remote Agents (v2.3 — mTLS)
- Private CA auto-generated on first Vigil start (`vigil-ca.key`, `vigil-ca.crt` in `/data`)
- Per-agent certificates signed by CA
- Certificate packages encrypted AES-256-GCM + PBKDF2
- Install tokens: single-use, 5-minute expiry, bcrypt-hashed
- **Decryption key never travels over network** — user types it locally
- 4-step wizard: (1) Run installer, (2) Install token, (3) Decryption key, (4) Agent token
- Fingerprint verification UI with per-segment red/green highlighting
- DB migration v18: `cert_fingerprint`, `tls_enabled` on hosts; `install_tokens` table

### UI / UX
- Modular React SPA (no router): `App.jsx` composes hooks, screens and dialogs
- 2 view modes: grid (cards) and compact table
- 5 theme presets (Warm Vintage, Nordic, Slate, Carbon, Midnight), stored server-side
- Top bar: Add app · Check updates (+ scheduler dot) · Import / Export menu · view toggle · theme · settings · account menu (sign out)
- Custom CSS injection; accent color HSV picker
- App logo upload (black-background stripping still applied to uploads); empty = bundled official logo (`assets/vigil-logo.png`)
- Import/export (JSON) and docker-compose import
- Category management (defaults + user-defined; create/edit dialog)
- Icon search via jsDelivr CDN (walkxcode/dashboard-icons + selfh.st/icons) in the Customise dialog
- Copy-to-clipboard for version strings (with HTTP fallback); "Latest" clickable in both views

---

## Agent architecture (v2.1)

- **Error contract**: the agent answers failures as JSON `{error, code, fix, details}`. `services/agent_client.py` turns
  them into `AgentError` (`.message .code .status .fix .details`; `str()` = message + "Fix: …"). Old agents (<2.1)
  send plain messages; `_legacy_code`/`_LEGACY_FIX` recognise them. NEVER map an HTTP status to a message again —
  404 means "no compose file" as often as "unknown URL" (that was the v3.0 bug). Only code `unknown_endpoint` = outdated agent.
- **Wording** for read/write failures lives in `explain_read_error/explain_write_error` (agent_client.py), not in update_executor.
- **Install path** = folder that CONTAINS the compose file, never the data/config volume. `POST /api/hosts/<id>/check-path`
  → agent `/check` (7 steps) + candidates (compose files mounting the folder, similar names, children, parents).
  UI: `components/PathCheck.jsx` (OverrideDialog + QuickEditDialogs).
- **Permissions**: `vigil-setup` grants POSIX ACLs (rwx folder, rw compose, r env files, --x on blocked parents, never
  recursive); fallback = chown compose file + `.vigil-backups` to the agent. Everything recorded in
  `/etc/vigil-agent/granted.list`; uninstall.sh reverts it. `/opt/vigil-agent` and `/etc/vigil-agent` are root-owned
  (agent can read only) — do not hand them back to the agent user.
- systemd unit is generated by `vigil-setup --write-unit` from `/etc/vigil-agent/setup.env` + `config.yml`
  (`ReadWritePaths=-<base>`, `SupplementaryGroups=docker` only if the group exists, sandbox off via `--no-sandbox` for unprivileged LXC `226/NAMESPACE`).
- `agent/vigil-agent.py` keeps `VERSION = "2.1"` on ONE line (backend regex reads it). Backend Dockerfile copies agent files
  individually: a new agent file needs a `COPY` line there AND a route in `routes/settings.py::_serve_agent_file`.
- Agent code: `from __future__ import annotations` (Python 3.8/3.9 hosts), `copyfile` not `copy2`, backup names with microseconds,
  `/revert` only inside that folder's `.vigil-backups`.
- Installer: reads prompts from `/dev/tty` (works with `curl | bash`); installs python3-yaml/cryptography via distro packages (PEP 668);
  Upgrade mode when `/etc/vigil-agent/config.yml` exists.
- Tests: `tests/test_agent.py`, `tests/test_setup_helper.py` (stdlib unittest). Not covered: real `setfacl`, systemd, real LXC.
- UpdateErrorDialog must never suggest destructive commands (old "stop all containers / prune -af" step removed).

## Critical Gotchas (Never Re-introduce)

1. **`CH_LABELS`** lives once, in `backend/config.py`. Adding a registry channel = update it AND `CHANNEL_META` in `frontend/src/components/ChannelPill.jsx`.

2. **Logo:** the official logo is the gold squirrel with the radar dish — `frontend/src/assets/vigil-logo.png`, rendered by `components/BrandLogo.jsx`. An empty `settings.app_logo` means "use it". It is landscape: always size by **height, width auto** (never a square box). Never seed a logo into the DB again (v2.x JPEG seed → migration v20).

3. **`_auto_categorize()` strips to bare leaf name** — `linuxserver/bookstack` → `bookstack`. Keywords must match the leaf name.

4. **Working directory is lost between sessions** — restore from the latest project zip at session start (see rituals below).

5. **React hooks must all be declared before any conditional `return`** in `App()` (React error #310 → black screen). App.jsx has a `RULE` comment marking the line.

6. **Colours come only from `C`** (`theme/palettes.js`). No hex literals in components. Accent-coloured *text/icons* use `C.accentText` (contrast-safe); `C.accent` is for fills and borders only. Every token pair is checked against WCAG AA 4.5:1.

7. **Text must never clip silently.** Truncate only with ellipsis (`.trunc` or the clamp classes) and always add a `title` with the full value. Font stacks keep their system fallbacks (`--font-ui`, `--font-mono`, `--font-display`); no line-height < 1.3, no text < 11 px.

8. **Menus/popovers inside cards or tables render in a portal** (see `CardMenu.jsx` `Popover`) so the frame cannot clip them.

9. **UI ↔ API field names:** icon upload sends `data_uri`, snooze sends `days`, the theme is `theme_preset` + `app_accent`. The backend accepts these (and the older `icon_data` / `until`). When adding a field, grep both sides.

10. **Image references:** always split with `routes/apps._split_image_ref()` — the tag is after the last `:` that follows the last `/` (registry ports!). Never `rsplit(":", 1)`.

11. **`_tls_context()` raises instead of returning None** — no silent HTTP fallback for mTLS agents.

12. **Agent timeout split:** `AGENT_TIMEOUT_READ = 30s`, `AGENT_TIMEOUT_WRITE = 180s`.

13. **NEVER use `docker compose down -v`** — destroys the `tracker-data` volume (SQLite DB).

---

## Architecture Stabilization Program

This is an ongoing multi-session project. The goal is to systematically assess and improve Vigil's codebase.

### Program Status

| Step | Status | Output Document |
|------|--------|----------------|
| Step 1 — Discovery & Inventory | ✅ Complete | `vigil-architecture-inventory.md` |
| Step 2 — Dependency & Risk Audit | ✅ Complete | `vigil-dependency-risk-audit.md` |
| Step 3 — Architecture Mapping | ✅ Complete | `vigil-architecture-mapping.md` |
| Step 4a — Dead Code & Redundancy Analysis | ✅ Complete | `vigil-dead-code-analysis.md` |
| Step 5 — Target Architecture Design | ✅ Complete | `vigil-target-architecture.md` |
| Step 6 — Refactor Execution Plan | ✅ Complete | `vigil-refactor-execution-plan.md` |
| Step 7 — Architecture Stabilization Review | ✅ Complete | `vigil-stabilization-review.md` |
| Step 8 — Implementation (P1–P7 complete) | ✅ Complete (v3.0) | see below |

### Implementation Status (Phases Executed)

| Phase | Name | Status | Key changes |
|-------|------|--------|-------------|
| P1 | Documentation & Minor Fixes | ✅ Complete | .env.example, package.json 2.3.0, bookstack keyword, config.py constants |
| P2 | Dead Code Removal | ✅ Complete | 6 dead fns, flask-session, scan-summary route removed |
| P3 | Utility Consolidation | ✅ Complete | CH_LABELS→config, SKIP_TAGS→config (24-entry), apps._derive_status updated |
| P4 | Configuration Deduplication | ✅ Complete | _seed_config_from_env(), scheduler reads DB, migration v19, token_hash writes stopped |
| P5 | Scheduler Decomposition | ✅ Complete | services/notifications.py, services/version_checker.py; scheduler.py 877→143L; _FLOAT_WORDS bug fixed |
| P6 | Backend Route Thinning | ✅ Complete | services/agent_client.py, services/update_executor.py; hosts.py 726→479L |
| P7 | Frontend Decomposition | ✅ Complete (v3.0) | App.jsx → ~640L composition root; theme/, hooks/, settings tabs split; every file < 1,500 lines |

**Versioning:** Phases P1–P4 → v2.4 | Phases P5–P6 → v2.5 | Phase P7 → completed in v3.0

**Critical bug fixed in P5:** _FLOAT_WORDS was a local var inside _semver_key, referenced by _smart_gte — caused NameError (silent worker error) on every outdated-app comparison. Fixed by promoting to module level in version_checker.py.


### Reports produced (all in `/mnt/user-data/outputs/`):

**`vigil-architecture-inventory.md`** — Step 1 output:
- Complete file inventory (all source files, roles, line counts)
- All features catalogued
- Known bugs / dead code identified
- Configuration surface mapped
- Agent architecture described

**`vigil-architecture-mapping.md`** — Step 3 output:
- 10 detailed architecture reports:
  1. System Architecture Overview
  2. Data Flow Diagram
  3. Database Schema Analysis
  4. Security Surface Map
  5. Scheduler Architecture
  6. Frontend Architecture
  7. Agent Architecture
  8. Registry Integration Map
  9. Configuration Architecture
  10. Deployment Architecture

**`vigil-dependency-risk-audit.md`** — Step 2 output:
- Report 1: Dependency Necessity Matrix (all 12 backend deps + frontend + CDN)
- Report 2: Dependency Risk Assessment (risk level + justification per dep)
- Report 3: Configuration Risk Analysis (dangerous defaults, drift, undocumented vars)
- Report 4: Database Growth Analysis (unbounded tables, large payload fields)
- Report 5: Security Surface Inventory (auth, TOTP, certs, tokens, encryption)
- Report 6: Scheduler Risk Analysis (failure points, race conditions, recovery)
- Report 7: Frontend Maintainability Assessment (hook density, component complexity)
- Report 8: Risk Register (26 risks, RISK-01 through RISK-26)

**`vigil-dead-code-analysis.md`** — Step 4a output:
- Report 1: Unused Imports (flask-session confirmed dead; App.jsx imports all active)
- Report 2: Unused Functions (5 dead in utils.py; Host.check_token; hosts._check_token; ca.decrypt_cert_package; settings.scan_summary route)
- Report 3: Unused Models & Fields (auto_update unexecuted by scheduler; Host.token_hash written never read; triggered_by has two dead values)
- Report 4: Duplicate Logic Inventory (7 groups: norm×3, sort_key×3, derive_status×2, parse_image_name×2, parse_compose_images×2, CH_LABELS×2, scan_summary×2)
- Report 5: Duplicate Configuration Paths (CHECK_INTERVAL_HOURS, Telegram creds, agent token dual-representation)
- Report 6: UI Contract Analysis (auto_update auto/silent = UI-Only; triggered_by schedule/telegram = Partial)
- Report 7: Legacy Artifact Inventory (plain: token, bare token, SHA-256 backup codes, category list divergence)
- Report 8: Authoritative Path Analysis (version check, notification, auth, status calculation, scheduler)
- Report 9: Complexity Hotspots (App.jsx 4515L/87useState, scheduler.py 877L/10resp, hosts.py 760L/11resp)
- Report 10: Cleanup Candidate Register (31 candidates: CC-01 through CC-31)

---

**`vigil-target-architecture.md`** — Step 5 output:
- Report 1: Architectural Principles (P1–P8: single source of truth, explicit ownership, separation of concerns, no dead code, no duplication, explicit legacy policy, complexity at point of introduction, passive scheduler)
- Report 2: Target Backend Architecture (9 modules: services/version_checker, services/notifications, services/update_executor; scheduler reduced to ~80L orchestrator)
- Report 3: Target Frontend Architecture (App.jsx → pages/ + components/ + context/ + hooks/ + api.js + constants.js; target ~150L App.jsx)
- Report 4: Configuration Architecture (DB as single source of truth; env vars seed once on first run; no drift possible)
- Report 5: Scheduler Architecture (scheduler owns only APScheduler lifecycle + orchestration; all logic delegated to services)
- Report 6: Notification Architecture (single notifications.py; CH_LABELS defined once; dead scan-summary endpoint removed)
- Report 7: Data Ownership Architecture (explicit authoritative writer per entity per field group)
- Report 8: Legacy Compatibility Strategy (plain: token — retain; bare token — retain; SHA-256 backup codes — retain; _DEFAULT_CATEGORIES — deprecate; Host.token_hash — deprecate via migration v19/v20)
- Report 9: Refactor Domains (7 domains, sequenced by risk: doc fixes → dead code → utils → config → scheduler → routes → frontend)
- Report 10: Target Architecture Blueprint (module map, dependency direction, source of truth summary, ownership model, file size targets, implementation phases)


**`vigil-refactor-execution-plan.md`** — Step 6 output:
- Report 1: Refactor Strategy (philosophy, ordering rationale, risk management, rollback strategy)
- Report 2: Refactor Phases (7 phases, each independently releasable)
- Report 3: Dead Code Removal Plan (per-CC-ID phase assignment, pre-flight greps, risk)
- Report 4: Backend Refactor Plan (file-by-file implementation sequence with code sketches)
- Report 5: Frontend Refactor Plan (11-step extraction order, api.js design)
- Report 6: Configuration Migration Plan (check_interval, Telegram, agent token — current/intermediate/target state)
- Report 7: Database Migration Plan (migration v19 nullable, migration v20 drop deferred to v2.6+)
- Report 8: Testing Strategy (manual verification checklist per phase, high-risk area callouts)
- Report 9: Release Plan (v2.4 config fixes, v2.5 decomposition, v2.6 frontend, v3.0 future)
- Report 10: Execution Blueprint (master phase list, dependency graph, risk profile, expected outcomes, session structure)


**`vigil-stabilization-review.md`** — Step 7 output:
- Report 1: Goal Validation (5 objectives evaluated across v2.3→v2.4→v2.5→v2.6 timeline)
- Report 2: Roadmap Completeness (11 missing items: LICENSE, CONTRIBUTING, .github/, auto_update, WAL mode, rate limiting, etc.)
- Report 3: Remaining Architectural Risks (12 post-v2.6 risks, 0 High / 4 Medium / 8 Low)
- Report 4: Feature Contract Review (auto_update auto/silent = Misleading; 12/13 features fully implemented)
- Report 5: Public GitHub Readiness (Strengths: SECURITY.md, CHANGELOG, clean arch; Blockers: LICENSE, placeholder URLs, .github/)
- Report 6: Production Readiness (GO with limitations; 6 reliability gaps remain post-roadmap)
- Report 7: Portainer Compatibility (Portainer-deployable via Git method; not via YAML paste without pre-built images)
- Report 8: Security Baseline (7/10; strengths: mTLS, AES tokens, TOTP; weaknesses: TOTP plaintext, ALLOWED_ORIGIN=*)
- Report 9: v3.0 Readiness Scorecard (6.75/10 overall; Arch 8, Maintain 8, Reliable 6, Security 7, Docs 6, Deploy 7, Contrib 5, Ops 7)
- Report 10: Final Recommendations (Roadmap: GO | Public GitHub: NO-GO now / Conditional GO post-v2.6 | Production: GO | v3.0: Conditional GO)


## Risk Register Summary (26 Risks)

> Historical register from the Step 2 audit. Many are resolved — see **What's Next → Done since v2.3**.
> RISK-18 (App.jsx monolith) and RISK-19 (CardMenu hooks) are resolved by v3.0 / P7.

### Security Risks (High Priority)
| Risk ID | Description |
|---------|-------------|
| RISK-01 | `flask-session` installed but unused — unnecessary attack surface |
| RISK-02 | `ALLOWED_ORIGIN=*` default with `supports_credentials=True` |
| RISK-03 | `SECURE_COOKIES` defaults false — session cookie over plain HTTP |
| RISK-04 | TOTP secrets stored **plaintext** in DB |
| RISK-05 | `/api/agent-provision` public endpoint has no rate limiting |
| RISK-24 | `reportlab` carries full PDF/XML CVE surface for single use case |

### Reliability Risks
| Risk ID | Description |
|---------|-------------|
| RISK-06 | `install_tokens` used tokens never deleted — unbounded growth |
| RISK-07 | `update_log` no automatic retention |
| RISK-08 | `CHECK_INTERVAL_HOURS` config drift: env var vs DB diverge after restart |
| RISK-09 | Telegram creds config drift: env var vs DB diverge |
| RISK-10 | `SECRET_KEY` loss silently invalidates all agent tokens |
| RISK-16 | No Docker Hub rate limit handling |
| RISK-17 | SQLite concurrent writes (10 threads, no WAL mode) |
| RISK-25 | Notification failures are silent |
| RISK-26 | Scheduler re-fires immediately on every restart |

### Architecture / Maintainability
| Risk ID | Description |
|---------|-------------|
| RISK-11 | `host.token_hash` vestigial — written but never verified |
| RISK-12 | `auto_update` field unimplemented despite UI support |
| RISK-13 | `triggered_by` field in update_log only ever writes "user" |
| RISK-14 | `container_id` column name misleading (stores label, not Docker ID) |
| RISK-15 | `GITEA_TOKEN` env var undocumented in `.env.example` |
| RISK-18 | `App.jsx` 4,515-line monolith — 87 useState, hooks ordering fragile |
| RISK-19 | `CardMenu` nested inside `App()` with hooks — hooks violation risk |
| RISK-20 | `app_logo` transmitted on every settings load (large payload) |
| RISK-21 | `icon_data` in `GET /api/apps` — potentially multi-MB responses |
| RISK-22 | External CDN icons with no SRI verification |
| RISK-23 | `SESSION_LIFETIME_HOURS` documented as "idle timeout" but is absolute |

---

## Bugs Previously Fixed (Don't Re-introduce)

| Bug | Fix Summary |
|-----|------------|
| Black screen on load | `useState` hooks were after conditional early return in `App()` |
| Docker healthcheck failing | `wget` in busybox image → changed to `curl` |
| Migration crash | `NOT NULL totp_enabled` without default on new column |
| `appAccent` undefined on LoginScreen | Was reading from settings before they loaded |
| `_contrastOn`/`_hexToRgba` closure error | Moved from inside `App()` to module level |
| Logo black background | JPEG replaced with transparent PNG using Pillow darkness threshold |
| lscr.io labeled "Docker Hub" | Added `lscr` to both `CH_LABELS` locations + `CHANNEL_META` in App.jsx |
| BookStack uncategorized | Added `bookstack` to `_BUILTIN_KEYWORDS` storage list |
| BookStack no icon | Added to `ICON_MAP` |
| Install banner said "DOCKER" | Replaced with "VIGIL" ASCII art |
| Agent write timeout too short | Split to READ=30s / WRITE=180s |
| nginx 502 on long updates | Added separate nginx location blocks with 300s proxy_read_timeout |
| mTLS client cert missing | Added `vigil-client.crt`/`vigil-client.key` for Vigil's outbound connection |
| Permission errors on `.vigil-backups` | Installer now chowns all compose dirs to vigil-agent user |
| CardMenu dropdown disappearing | `mousedown` listener on open caused race; fixed with `setTimeout(..., 10)` |
| `nightly-0.8.9.15` misclassified as pinned | Updated `_is_version_tag()` to handle keyword-prefixed version tags |
| Dashboard crash `catDropRef is not defined` (v2.7.9) | Category-dropdown state moved into `DashboardToolbar.jsx` |
| Icon uploads silently cleared the icon | Backend reads `data_uri` (UI key) as well as `icon_data` |
| Snooze stored an empty value | Backend accepts `days` (UI key) as well as `until` |
| Settings save reset notification template | `notify_template` / `scan_summary_notify` loaded into the form |
| Category create/edit with keywords → 500 | `_keywords_str()` normalises list/string |
| Registry port parsed as tag | `_split_image_ref()` everywhere |
| Seeded JPEG logo (rough edges), re-seeded every boot | Logo bundled as transparent PNG; migration v20 clears the untouched seed |
| Two scans at once | `_run_lock` in `scheduler.py` |
| Low-contrast buttons / status text in light themes | Opacities/tones raised to AA; table in CHANGELOG [3.0.0] |

---

## Session Start Ritual (Every Session)

```bash
# 1. Restore the latest release from the Project files
mkdir -p /home/claude/vigil && cd /home/claude/vigil
unzip -o <path-to>/vigil-v3.0.1.zip

# 2. Verify key facts
grep '"version"' frontend/package.json            # 3.0.1
python3 -m unittest discover -s tests            # 33 tests (permission tests need root)
grep -n "LATEST_VERSION\|20: migration_20" backend/migrations.py
find . -name "*.js*" -o -name "*.py" | grep -v node_modules | xargs wc -l | sort -rn | head -5   # all < 1500
```

---

## Session End Ritual (Every Session)

```bash
# 1. Verify: ruff check backend agent --select F,E9 ; python -m py_compile on touched files;
#    frontend bundles; grep both sides of any changed API field.
# 2. Update CHANGELOG.md, README "Project layout" (if files moved) and this file.
# 3. Pack (bump the version in the name):
cd /home/claude/vigil
zip -r /mnt/user-data/outputs/vigil-vX.Y.zip . \
  -x "*.pyc" "*/__pycache__/*" "*/node_modules/*" ".git/*" "frontend/dist/*" "*.ruff_cache/*" "*/.ruff_cache/*"
```

---

## What's Next (Pending Work)

### Verify on the real host (could not be run in the v3.0 session)
1. `npm run build` with the real Vite toolchain (v3.0 was validated with an esbuild production bundle using Vite's strict `.js`/`.jsx` rules, plus a headless-browser pass over 34 screens; Vite itself was not installable offline).
2. A full backend boot (`docker compose up`) — v3.0 backend changes were verified with ruff, py_compile and targeted tests (settings routes via Flask test client, helpers, migration v20 on SQLite), not a full SQLAlchemy run.

### Open items
3. **`update_log` retention** (RISK-07) — still manual clear only. Auto-delete entries older than N days.
4. **Automated tests** — none in the repo. The v3.0 helper tests are a good seed for a `backend/tests/` folder.
5. **`SECURE_COOKIES` / `ALLOWED_ORIGIN` defaults** (RISK-02/03) — document or tighten for internet-facing installs.
6. **Expand LinuxServer icon/keyword coverage** — ongoing.

### Done since v2.3 (for reference)
flask-session removed · TOTP secrets encrypted (RISK-04) · `/api/agent-provision` rate limited (RISK-05) ·
used install tokens deleted (RISK-06) · `GITEA_TOKEN` documented (RISK-15) · Docker Hub rate-limit handling (RISK-16) ·
session-lifetime wording fixed (RISK-23) · unattended updates implemented behind a switch (RISK-12) ·
scheduler resumes after restart (RISK-26) · WAL mode (RISK-17).

---

## Constants & Defaults

| Constant | Value |
|----------|-------|
| Default accent color | per preset — Warm Vintage `#964B07` (default preset) |
| Topbar height | ~60px (38px controls) |
| Logo size (navbar) | 44px tall, width auto (~64px wide) |
| Logo size (login screen) | 88px tall, width auto |
| Backend health endpoint | `curl http://localhost:5000/api/health` every 20s |
| Frontend health endpoint | `curl http://localhost/` every 10s |
| Default port | 3000 (`PORT` env var) |
| Data volume | `tracker-data` |
| Max icon size | 512 KB (`MAX_ICON_BYTES = 512 * 1024`) |
| Version history cap | 20 entries (`MAX_HISTORY = 20`) |
| DB migrations | 20 (LATEST_VERSION = 20) |
| Gunicorn workers | 1 (required for APScheduler) |
| Gunicorn threads | 4 |
| Gunicorn timeout | 300s |
| Scheduler max workers | 10 (ThreadPoolExecutor) |
| Agent read timeout | 30s |
| Agent write timeout | 180s |
| Install token TTL | 5 minutes |

---

## Homes' Preferences

- Communicates in mixed Spanish/English; brief and direct.
- Prefers fixes confirmed with a grep/verify step before repacking.
- No unnecessary explanations — just do the work.
- Compact summary table for multi-fix sessions.
- Always ends session with a repacked, version-numbered zip (latest: `vigil-v3.0.zip`).
