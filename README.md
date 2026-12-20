<div align="center">

<img src="docs/screenshots/logo.png" alt="Vigil logo" height="110"/>

# Vigil

**Never miss a Docker update again.**

Self-hosted · Multi-theme UI · 2FA · Telegram alerts · Zero cloud dependency

[![Version](https://img.shields.io/badge/version-3.0.1-e0a83c.svg)](./CHANGELOG.md)
[![Status](https://img.shields.io/badge/status-alpha-e05c5c.svg)](#alpha-notice)
[![License: MIT](https://img.shields.io/badge/License-MIT-5865F2.svg)](./LICENSE)
[![Docker Compose](https://img.shields.io/badge/deploy-docker%20compose-2496ED.svg)](./docker-compose.yml)
[![Python](https://img.shields.io/badge/backend-Python%203.12%2B-3776AB.svg)](./backend)
[![React](https://img.shields.io/badge/frontend-React%2018-61DAFB.svg)](./frontend)

</div>

---

> **⚠️ Alpha release — v3.0**
>
> Vigil is functional and has been tested in real self-hosted environments,
> but it is still early software. You may encounter rough edges. If you do,
> [open an issue](https://github.com/YOUR-GITHUB-USERNAME/vigil/issues) — that's exactly
> how alpha software gets better. Core data (your app list, settings, categories)
> is persisted in SQLite and will survive updates.

---

## What is this?

Vigil is a lightweight, self-hosted dashboard that watches your Docker images and tells you when updates are available — before you find out the hard way that you've been running a six-month-old version of something important.

You add your apps once (or paste a `docker-compose.yml` to import them all at once), and Vigil handles the rest: checking Docker Hub, GitHub Container Registry, GitLab, Gitea/Forgejo, Quay.io, and LinuxServer.io on a schedule, then alerting you via Telegram or webhook the moment something new drops.

Everything runs on your own hardware. No accounts, no subscriptions, no data leaving your server.

---

## Who is this for?

**You run self-hosted services.** Whether it's five containers or fifty — Jellyfin, Nextcloud, Vaultwarden, Portainer, Grafana, or anything else — keeping track of which ones are up to date quickly becomes a spreadsheet problem. Vigil solves that.

You do not need to be a developer to use it. If you've ever run `docker compose up -d`, you can deploy and use Vigil.

---

## Why does it matter?

Outdated containers are one of the most common and preventable sources of vulnerabilities in self-hosted setups. Most people update reactively — after something breaks, or after a security notice surfaces somewhere. Vigil makes it proactive.

Beyond security, it's just convenient. One glance at the dashboard tells you the full picture: what's current, what's outdated, what errored out, and what you've deliberately pinned.

---

## Features

### Dashboard
- Color-coded status for every app: ✅ up-to-date · 🔴 outdated · ⚠️ error · 📌 pinned · ❓ unknown
- Current version vs latest version, side by side
- Full version history per app (capped at 20 entries)
- Snooze an update (skip it for now) or ignore a specific version permanently
- Manual "check now" per app, or trigger a full scan from the dashboard
- Two view modes: **Grid** (cards) and **Compact Table**

### Tracking
- **Docker Hub** — official and community images
- **GitHub Container Registry** (`ghcr.io`)
- **GitLab Registry**
- **Gitea / Forgejo** (via `GITEA_TOKEN`)
- **Quay.io**
- **LinuxServer.io** (`lscr.io`)
- Smart tag filtering — ignores `latest`, `nightly`, `edge`, `beta`, `stable` and focuses on real version numbers
- Handles `nightly-X.Y.Z` style prefixed version tags correctly

### Organisation
- Auto-categorises apps on import (Media, Networking, Monitoring, Security, Storage, Database, DevOps)
- Fully customisable categories — rename, recolor, add keywords, reorder
- Icon per app: search 3,000+ app icons, paste an image URL, or upload one (up to 512 KB)
- Notes, install paths, and domain URL per app

### Notifications
- **Telegram** — instant alerts when an update is available
- **Webhooks** — works with ntfy, Gotify, Discord, Slack, and anything that accepts a POST
- Per-app notification policy (always · only major · mute)
- Scan summary digest — a single message listing everything that needs attention

### Import & Export
- Paste any `docker-compose.yml` and all images are imported in one click
- Export your full app list as JSON for backup or migration
- Restore from a Vigil JSON export
- Auto-detection of image name, version tag, and category on import

### Appearance (v3.0)
- **Five built-in themes** — Warm Vintage · Nordic · Slate · Carbon · Midnight; your choice is stored on the server and follows you across browsers
- **Official logo built in** — shipped as a transparent PNG with the frontend (no longer stored in the database); upload your own in Settings → Branding to replace it
- **One token system** — every colour comes from the `C` object built in `frontend/src/theme/palettes.js`; every size from the scale in `theme/globalCss.js`
- **Readable everywhere** — status, button and accent-coloured text is checked against WCAG AA (4.5:1) in every theme; a custom accent is automatically darkened/lightened for text
- **No clipped text** — long names wrap then ellipsize, and every truncated value has its full text on hover
- **Responsive top bar** — labels fold into icons on narrower screens; nothing leaves the viewport down to 360 px
- **Accent colour picker** — HSV colour wheel, live preview
- **Custom CSS injection** — restyle anything without touching the source

### Remote Agents (v2.3+)
- Deploy `vigil-agent.py` on any LXC or VM; Vigil drives updates remotely
- Mutual TLS with a private CA — all agent traffic is encrypted and authenticated
- One installer (`install.sh`) sets up the agent as a systemd service, finds your running compose projects and gives the agent read/write access to exactly those folders — you stay the owner of your files
- Re-running the installer on an existing agent offers an in-place **Upgrade** (keeps token and certificates)
- **Test access** button next to every install path: tells you which step fails (folder, compose file, read, write, backup, Docker) and the exact command that fixes it
- `sudo vigil-setup` on the host: grant access to one more app, scan for all, allow another folder, or run a health check
- 4-step wizard: Name & IP → Install agent → Verify cert → Done
- Fingerprint verification with per-segment red/green highlighting
- Automatic backup before every write; revert from the update log

### Security
- bcrypt password hashing (cost factor 12)
- TOTP two-factor authentication (Google Authenticator, Authy, any RFC 6238 app)
- 8 one-time backup codes, stored hashed — shown once, never in plaintext
- Rate-limited login and TOTP endpoints (10 attempts / 60 seconds per IP)
- `SECURE_COOKIES` flag for HTTPS deployments behind a reverse proxy
- AES-256-GCM encrypted agent tokens; PBKDF2-derived key

---

## Getting started

### Requirements

- Docker and Docker Compose (v2) installed on your server
- That's it

### Deploy in 3 steps

```bash
# 1. Get the code
git clone https://github.com/YOUR-GITHUB-USERNAME/vigil /opt/vigil
cd /opt/vigil

# 2. Create your config file (everything is optional to start)
cp .env.example .env

# 3. Build and launch
docker compose up -d --build
```

Open **http://your-server-ip:3000** in a browser.

**Default login: `admin` / `admin`**
You will be asked to set a new password immediately on first login.

---

### Configuration

All settings live in your `.env` file. Nothing requires a rebuild to change.

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | The port you'll open in your browser |
| `CHECK_INTERVAL_HOURS` | `6` | How often Vigil polls for updates |
| `TELEGRAM_TOKEN` | — | Bot token from [@BotFather](https://t.me/botfather) |
| `TELEGRAM_CHAT_ID` | — | Your chat ID from [@userinfobot](https://t.me/userinfobot) |
| `GITHUB_TOKEN` | — | Raises GitHub API rate limit from 60 → 5,000 req/hr |
| `GITLAB_TOKEN` | — | For private GitLab registry access |
| `GITEA_TOKEN` | — | For Gitea / Forgejo / Codeberg registry access |
| `SECURE_COOKIES` | *(auto)* | Auto-enables when `ALLOWED_ORIGIN` is `https://`. Set `true`/`false` to force. |
| `ALLOWED_ORIGIN` | *(unset)* | Same-origin only by default. Set only if the UI is served from a different origin than the API, e.g. `https://track.example.com`. `*` is accepted but unsafe. |
| `SECRET_KEY` | auto-generated | Flask secret key — set explicitly to survive container recreates |

---

### Exposing it to the internet

Vigil is designed to run behind a reverse proxy that handles HTTPS. It does not terminate TLS itself — that's intentional, keeping the codebase lean and letting you use whichever proxy you prefer.

| Proxy | Best for | Notes |
|---|---|---|
| [**Nginx Proxy Manager**](https://nginxproxymanager.com/) | Beginners | GUI-driven, free SSL via Let's Encrypt in a few clicks |
| [**Traefik**](https://traefik.io/) | Docker-heavy setups | Label-based config, automatic certificate renewal |
| [**Caddy**](https://caddyserver.com/) | Simplicity | One-line config, automatic HTTPS by default |

Once your proxy handles HTTPS, add two lines to your `.env`:

```env
SECURE_COOKIES=true
ALLOWED_ORIGIN=https://track.yourdomain.com
```

> **LAN only?** If Vigil is only accessible on your home network
> (e.g. `192.168.1.x:3000`), you don't need any of this. Just run it and use it.

---

## Things to pay attention to

**Change the default password immediately.**
Vigil forces this on first login, but worth saying explicitly. `admin/admin` is the starting point, not a valid credential.

**Enable 2FA.**
It takes 30 seconds and adds a meaningful layer of protection, especially if the dashboard is accessible over the internet. Go to Settings → Security after logging in.

**Save your backup codes.**
When you enable 2FA, you'll be shown 8 one-time backup codes. Download or copy them somewhere safe (a password manager is ideal). These are the only way back in if you lose access to your authenticator app.

**Add a GitHub token if you track many ghcr.io images.**
Without a token, GitHub's API allows 60 unauthenticated requests per hour. A read-only personal access token raises it to 5,000/hr.

**Set `SECRET_KEY` explicitly in production.**
If you don't, Flask generates a random key on each start, which invalidates all agent tokens when the container restarts. Add `SECRET_KEY=your-random-string` to `.env`.

**Vigil is single-user by design.**
There is one admin account. It's built for personal or small-team self-hosted use, not as a multi-tenant service.

---

## Project layout

Every source file is kept under 1,500 lines. Files split in v3.0 are marked ✂ —
see the [3.0.0] entry in [CHANGELOG.md](./CHANGELOG.md) for where each piece went
(3.0.1 added `agent/vigil-setup.sh`, `components/PathCheck.jsx` and `tests/`).

```
vigil/
├── frontend/
│   ├── index.html                     Shell, pre-paint reset, favicon links
│   ├── public/                        favicon.png, apple-touch-icon.png
│   ├── vite.config.js                 Dev proxy → VIGIL_API_TARGET (default localhost:5000)
│   └── src/
│       ├── App.jsx                ✂   Composition root: wires hooks → screens/dialogs (~640 lines)
│       ├── main.jsx
│       ├── assets/vigil-logo.png      Official logo (cropped to the artwork)
│       ├── theme/                     ✂ split out of hooks/useTheme.js
│       │   ├── palettes.js            THEME_PRESETS + buildPalette() → the C token object
│       │   └── globalCss.js           buildCss(C) → global stylesheet; size scale documented here
│       ├── hooks/
│       │   ├── useTheme.js        ✂   Preset / dark / accent / view state; memoises C + css
│       │   ├── useAuth.js             Session, login state, password/username/TOTP forms
│       │   ├── useSettings.js         Settings form load/save, custom CSS injection
│       │   ├── useApps.js             Apps list + list actions (check, update, snooze, ignore…)
│       │   ├── useCategories.js       Categories, lookups, auto-categorisation, CRUD
│       │   ├── useHostWizard.js       Agent hosts + "Add host" wizard state
│       │   ├── useIconSearch.js       Icon library search (Customise dialog)
│       │   ├── useColumnLayout.js     Resizable table columns
│       │   └── useToast.js            Toast notifications
│       ├── components/
│       │   ├── Topbar.jsx             Brand, search, global actions (responsive)
│       │   ├── DropdownMenu.jsx       Shared popover menu (Import / Export, account)
│       │   ├── StatisticsCards.jsx    Status counters (double as filters)
│       │   ├── DashboardToolbar.jsx   Status pills, category dropdown, sort
│       │   ├── ApplicationCard.jsx    One app — grid card or table row
│       │   ├── CompactTable.jsx       Table view header + rows
│       │   ├── CardMenu.jsx           Per-app quick actions + ⋯ menu (viewport-aware)
│       │   ├── CategoryPopover.jsx    Create / edit category dialog
│       │   ├── BrandLogo.jsx          Official logo (src/assets/vigil-logo.png), sized by height
│       │   ├── PathCheck.jsx          "Test access" for an install path (agent dry-run + fixes)
│       │   ├── Icon.jsx · AppIcon.jsx · ChannelPill.jsx · Toast.jsx · Tooltip.jsx
│       │   ├── AccentColorPicker.jsx · TzSelect.jsx
│       │   └── Step2Body.jsx · Step3Poll.jsx      Agent wizard steps
│       ├── dialogs/
│       │   ├── SettingsDialog.jsx ✂   Settings shell: header, sidebar, footer
│       │   ├── settings/              One file per Settings tab
│       │   │   ├── NotificationsTab.jsx · TelegramTab.jsx · AppearanceTab.jsx
│       │   │   ├── BrandingTab.jsx · AgentsTab.jsx · SecurityTab.jsx · SystemTab.jsx
│       │   │   └── BackupCodesDialog.jsx
│       │   ├── HostWizard.jsx         4-step agent setup wizard
│       │   ├── UpdateErrorDialog.jsx  Failed-update troubleshooting steps
│       │   ├── AddAppDialog.jsx · ImportDialog.jsx · ImportAppsDialog.jsx
│       │   ├── OverrideDialog.jsx     "Customise" (icon search, URLs, agent binding)
│       │   └── HistoryDialog.jsx · QuickEditDialogs.jsx · UpdateDialog.jsx · UpdateLogDialog.jsx
│       ├── pages/
│       │   ├── AuthShell.jsx          Shared frame for the pre-login screens
│       │   ├── LoginScreen.jsx
│       │   └── ChangePasswordScreen.jsx
│       └── services/
│           ├── api.js                 Fetch helpers; readable error messages
│           ├── utils.js               Colour + contrast helpers, image parsing, CSS template
│           ├── designTokens.js        STATUS_LABEL
│           └── categories.js          Built-in category keywords
│
├── backend/
│   ├── app.py                         Flask app factory, session config, CORS
│   ├── config.py                      Constants, rate limiter, channel labels
│   ├── models.py                      SQLAlchemy models
│   ├── migrations.py                  20 incremental SQLite migrations
│   ├── scheduler.py                   APScheduler orchestrator (one scan at a time)
│   ├── utils.py                       require_auth(), helpers
│   ├── ca.py                          Private CA, mTLS, AES-256-GCM
│   ├── categories.py                  Auto-categorisation
│   ├── routes/
│   │   ├── auth.py · apps.py · hosts.py · settings.py
│   └── services/
│       ├── notifications.py           Telegram, webhook, digest, templates
│       ├── version_checker.py         Registry fetchers, version comparison
│       ├── agent_client.py            mTLS HTTP client, structured AgentError, path check, error wording
│       ├── update_executor.py         Compose patching, update/revert logic
│       └── auto_updater.py            Unattended updates (off by default)
│
├── agent/
│   ├── vigil-agent.py                 Standalone agent v2.1 (/read /write /revert /check, --check CLI)
│   ├── vigil-setup.sh                 Installed as /usr/local/bin/vigil-setup: grants/inspects folder access
│   ├── install.sh                     Installer: preflight, user, certs, auto-detect + grant, upgrade mode
│   └── uninstall.sh                   Removes everything and reverts the grants it recorded
│
├── tests/                             test_agent.py · test_setup_helper.py (stdlib unittest)
├── nginx/default.conf                 Reverse proxy config
├── docker-compose.yml
├── .env.example                       Annotated config template
├── install.sh                         First-time Vigil installer
├── CHANGELOG.md · SECURITY.md · README.md
└── SESSION_MEMORY.md                  Maintainer hand-off notes
```

---

## Setting up an agent (and fixing it when something is off)

1. In Vigil: **Settings → Agents → Add host**, then on the host run the installer it shows. It detects your
   running compose projects, suggests the allowed folders, and grants the agent access to them.
2. In Vigil, edit an app → **Install path** → press **Test access**. Every step is checked as the agent
   sees it: allowed folder → can open it → compose file found → readable → modifiable → backups → Docker.
3. The **install path is the folder that contains `docker-compose.yml`** — not the app's data/config folder
   (for example the folder you mount as `/config`). If you enter the wrong one, the test suggests the right one.

On the host:

| Command | What it does |
|---|---|
| `sudo vigil-setup /path/to/app` | Gives the agent access to one app (traverse parents, rwx on the folder, rw on the compose file, r on `.env`/`env_file`) |
| `sudo vigil-setup --scan` | Finds every compose project (running containers + filesystem) and grants access |
| `sudo vigil-setup --allow /opt/stacks` | Adds a folder to the agent's allowed paths (config + systemd) |
| `sudo vigil-setup --check /path/to/app` | Dry run: shows what the agent could and couldn't do there |
| `sudo vigil-setup --status` | Service state, allowed paths, Docker access |
| `sudo vigil-setup --no-sandbox` | Turns systemd sandboxing off (unprivileged LXC without *nesting*) |

Access is granted with POSIX ACLs, so file owners do not change. On filesystems without ACL support the
installer falls back to handing the compose file to the agent, and records every change so `uninstall.sh`
can put it back. Nothing is ever changed recursively — data volumes are untouched.

**Upgrading an existing agent:** download `install.sh` from your Vigil (`/agent/install.sh`), run it with
`sudo bash install.sh` and choose **[1] Upgrade**. No new tokens needed.

---

## Tech stack

| Layer | Technology | Why |
|---|---|---|
| Frontend | React 18 + Vite | Fast dev experience, minimal build output |
| Styling | CSS-in-JS via `theme/palettes.js` + `theme/globalCss.js` | Single source of truth for colours and sizes |
| Backend | Python 3.12 / Flask | Readable, low ceremony, easy to contribute to |
| Database | SQLite | Zero-config, single file, perfect for personal deployments |
| Auth | bcrypt + Flask sessions | No external auth service required |
| Background jobs | APScheduler | In-process, no Redis or message queue needed |
| Crypto | `cryptography` library | AES-256-GCM agent tokens, RSA certs |
| Proxy | Nginx (Alpine) | Tiny, fast, handles the frontend/API split cleanly |

No Kubernetes. No microservices. No message queues. No external databases. The entire stack runs in four containers and fits comfortably on a $5 VPS.

---

## Security

See **[SECURITY.md](./SECURITY.md)** for the full security model: what's protected, what isn't, and how to harden your deployment.

Short version: Vigil does the right things for a single-user self-hosted app (bcrypt, secure cookies, rate limiting, 2FA with backup codes, mutual TLS for agents). It does not pretend to be an enterprise-grade multi-tenant system. Know what you're running.

---

## Development setup

```bash
# Backend
cd backend
pip install -r requirements.txt
mkdir -p ./data
DATA_DIR=./data python app.py
# API available at http://localhost:5000

# Frontend (separate terminal)
cd frontend
npm install
npm run dev
# UI at http://localhost:5173 — proxies /api/* to :5000 automatically

# Agent + installer tests (stdlib only; the permission tests need root)
python3 -m unittest discover -s tests -v
```

---

## Screenshots

### Warm Vintage Theme
![Dashboard Warm](docs/screenshots/Dashboard-dark-mode.png)

### Settings
![Settings](docs/screenshots/Settings.png)

---

## Contributing & community

Vigil started as a personal tool to solve a real itch — keeping track of 30+ self-hosted containers without losing the plot. If you've found it useful, have ideas, or spotted something broken, you're warmly welcome here.

- 🐛 **Found a bug?** Open an issue with what you expected vs what happened, and your deployment context (Docker version, OS, browser).
- 💡 **Have an idea?** Open an issue and describe the use case.
- 🔧 **Want to contribute code?** Fork the repo, make your change, and open a pull request. Small focused PRs get reviewed faster.
- 🔒 **Security issue?** Please don't open a public issue — see [SECURITY.md](./SECURITY.md) for how to report it responsibly.
- ⭐ **Like the project?** A GitHub star helps other self-hosters find it.

---

<div align="center">

Made for the self-hosted community · MIT License

*If something's broken, confusing, or missing — that's a bug worth reporting.*

</div>
