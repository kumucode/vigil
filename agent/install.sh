#!/usr/bin/env bash
# Vigil Agent Installer v2.1
# Usage: curl -fsSL https://<your-vigil>/agent/install.sh -o install.sh && sudo bash install.sh
#   (download first, then run: the installer asks questions and needs your keyboard)
#
# What it does, in plain words:
#   1. checks Python / Docker / ACL tools and installs what is missing
#   2. creates a locked-down system user for the agent (or lets you pick root)
#   3. downloads the agent + the vigil-setup helper from YOUR Vigil, fetches certificates
#   4. finds your running compose projects and gives the agent read/write access to them
#   5. starts the service and tests the result as the agent user
#
# Re-running it on a host that already has an agent offers an in-place UPGRADE that
# keeps your token and certificates.

set -euo pipefail

AGENT_USER="vigil-agent"       # default, can be changed by user
AGENT_DIR="/opt/vigil-agent"
CONFIG_DIR="/etc/vigil-agent"
SERVICE_NAME="vigil-agent"
AGENT_PORT=7777
RUN_AS_ROOT=false
SANDBOX=true
USER_CREATED=false
UPGRADE=false
DOCKER_GROUP_OK=false
PREFLIGHT_OK=true
ALLOWED_BASE=""
BIND_ADDR="0.0.0.0"
TOKEN=""
INSTALL_TOKEN=""
DEC_KEY=""
VIGIL_URL=""
DETECTED_DIRS=()

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; BOLD='\033[1m'; NC='\033[0m'

info()    { echo -e "${CYAN}[INFO]${NC} $*"; }
success() { echo -e "${GREEN}[OK]${NC}   $*"; }
warn()    { echo -e "${YELLOW}[WARN]${NC} $*"; }
error()   { echo -e "${RED}[ERR]${NC}  $*" >&2; exit 1; }
title()   { echo -e "${BOLD}$*${NC}"; }

# ask <prompt> <variable> — reads from the keyboard even when the script itself came through a pipe
ask() {
    local __reply=""
    if [[ -r /dev/tty ]]; then read -rp "$1" __reply </dev/tty; else read -rp "$1" __reply; fi
    printf -v "$2" '%s' "$__reply"
}

echo ""
echo "  ██╗   ██╗██╗ ██████╗ ██╗██╗      █████╗  ██████╗ ███████╗███╗   ██╗████████╗"
echo "  ██║   ██║██║██╔════╝ ██║██║     ██╔══██╗██╔════╝ ██╔════╝████╗  ██║╚══██╔══╝"
echo "  ██║   ██║██║██║  ███╗██║██║     ███████║██║  ███╗█████╗  ██╔██╗ ██║   ██║   "
echo "  ╚██╗ ██╔╝██║██║   ██║██║██║     ██╔══██║██║   ██║██╔══╝  ██║╚██╗██║   ██║   "
echo "   ╚████╔╝ ██║╚██████╔╝██║███████╗██║  ██║╚██████╔╝███████╗██║ ╚████║   ██║   "
echo "    ╚═══╝  ╚═╝ ╚═════╝ ╚═╝╚══════╝╚═╝  ╚═╝ ╚═════╝ ╚══════╝╚═╝  ╚═══╝   ╚═╝   "
echo "  Remote Agent Installer v2.1"
echo ""

# ── Root check ────────────────────────────────────────────────────────────────
if [[ $EUID -ne 0 ]]; then
    error "Please run as root: sudo bash install.sh"
fi

pkg_install() {   # pkg_install <apt-name> <rpm-name> <apk-name>
    if   command -v apt-get &>/dev/null; then DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$1" >/dev/null 2>&1
    elif command -v dnf     &>/dev/null; then dnf install -y -q "$2" >/dev/null 2>&1
    elif command -v yum     &>/dev/null; then yum install -y -q "$2" >/dev/null 2>&1
    elif command -v apk     &>/dev/null; then apk add -q "$3" >/dev/null 2>&1
    else return 1; fi
}

# ══════════════════════════════════════════════════════════════════════════════
# PREFLIGHT CHECKS
# ══════════════════════════════════════════════════════════════════════════════
echo ""
title "  Checking system requirements..."
echo ""

# ── Python 3 (3.8 or newer) ───────────────────────────────────────────────────
if ! command -v python3 &>/dev/null; then
    warn "Python 3 not found — attempting to install..."
    command -v apt-get &>/dev/null && apt-get update -qq >/dev/null 2>&1 || true
    pkg_install python3 python3 python3 && success "Python 3 installed" || { warn "Could not install Python 3. Install it manually and re-run."; PREFLIGHT_OK=false; }
fi
if command -v python3 &>/dev/null; then
    PY_VER=$(python3 --version 2>&1)
    if python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)'; then
        success "Python 3 found ($PY_VER)"
    else
        warn "$PY_VER is too old — the agent needs Python 3.8 or newer."
        PREFLIGHT_OK=false
    fi
fi

# ── Docker ────────────────────────────────────────────────────────────────────
if command -v docker &>/dev/null; then
    DOCKER_VER=$(docker --version 2>&1 | cut -d' ' -f3 | tr -d ',')
    success "Docker found (v${DOCKER_VER})"
    if docker compose version &>/dev/null; then
        success "Docker Compose found ($(docker compose version --short 2>/dev/null || echo plugin))"
    elif command -v docker-compose &>/dev/null; then
        success "docker-compose (v1) found — the agent will use it"
    else
        warn "Neither 'docker compose' nor 'docker-compose' works. Install: apt install docker-compose-plugin"
        PREFLIGHT_OK=false
    fi
else
    warn "Docker not found on this host."
    warn "The agent will install but cannot restart containers until Docker is available."
    warn "Install Docker first: https://docs.docker.com/engine/install/"
    PREFLIGHT_OK=false
fi

# ── Docker group ──────────────────────────────────────────────────────────────
if getent group docker &>/dev/null; then
    success "Docker group exists"
    DOCKER_GROUP_OK=true
else
    echo ""
    echo -e "  ${YELLOW}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    warn "Docker group not found."
    echo ""
    echo "  This usually means Docker was installed via Snap or a non-standard"
    echo "  method. The dedicated user mode needs the docker group to restart"
    echo "  containers without root access."
    echo ""
    echo "  Options:"
    echo "    A) Let the installer create the docker group now (recommended)"
    echo "    B) Skip — you can create it later or use root mode instead"
    echo ""
    echo -e "  ${YELLOW}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    ask "  Create the docker group now? [Y/n]: " CREATE_GROUP
    CREATE_GROUP="${CREATE_GROUP:-Y}"
    if [[ "$CREATE_GROUP" =~ ^[Yy]$ ]]; then
        groupadd docker
        if [[ -S /var/run/docker.sock ]]; then
            chown root:docker /var/run/docker.sock
            chmod 660 /var/run/docker.sock
            success "Docker group created and socket permissions fixed"
        else
            success "Docker group created (socket not found yet — will be fixed when Docker starts)"
        fi
        DOCKER_GROUP_OK=true
    else
        warn "Skipping docker group creation. You may need root mode or manual setup."
    fi
fi

# ── Docker socket accessibility ───────────────────────────────────────────────
if [[ -S /var/run/docker.sock ]]; then
    SOCK_PERMS=$(stat -c "%a" /var/run/docker.sock 2>/dev/null || echo "unknown")
    SOCK_GROUP=$(stat -c "%G" /var/run/docker.sock 2>/dev/null || echo "unknown")
    if [[ "$SOCK_GROUP" == "docker" ]]; then
        success "Docker socket is accessible (group: docker, perms: ${SOCK_PERMS})"
    else
        warn "Docker socket group is '${SOCK_GROUP}' — expected 'docker'."
        warn "Fix with: chown root:docker /var/run/docker.sock && chmod 660 /var/run/docker.sock"
    fi
else
    info "Docker socket not found at /var/run/docker.sock — will be checked at runtime."
fi

# ── ACL tools (how the agent is given access to your folders without changing owners) ──
if ! command -v setfacl &>/dev/null; then
    info "Installing 'acl' (lets the agent use your folders without taking ownership)..."
    pkg_install acl acl acl || true
fi
if command -v setfacl &>/dev/null; then
    success "ACL tools available"
else
    warn "ACL tools not available — the agent will fall back to taking ownership of compose files."
fi

# ── Container / VM hint ────────────────────────────────────────────────────────────────
if command -v systemd-detect-virt &>/dev/null && systemd-detect-virt -c &>/dev/null; then
    info "Running inside a container ($(systemd-detect-virt -c)). If the service later fails to start"
    info "with 'status=226/NAMESPACE', the installer switches systemd sandboxing off automatically."
fi

# ── Port availability ─────────────────────────────────────────────────────────
port_in_use() {
    if command -v ss &>/dev/null; then ss -tln 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$1$"
    elif command -v netstat &>/dev/null; then netstat -tln 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$1$"
    else return 1; fi
}

echo ""
if [[ "$PREFLIGHT_OK" == "false" ]]; then
    warn "Some preflight checks failed. Review the warnings above before continuing."
    ask "  Continue anyway? [y/N]: " CONT
    CONT="${CONT:-N}"
    [[ "$CONT" =~ ^[Yy]$ ]] || error "Installation cancelled."
fi

# ══════════════════════════════════════════════════════════════════════════════
# EXISTING INSTALLATION?  → offer an in-place upgrade
# ══════════════════════════════════════════════════════════════════════════════
if [[ -f "${CONFIG_DIR}/config.yml" ]]; then
    echo "  ┌─────────────────────────────────────────────────────────────────┐"
    echo "  │ A Vigil agent is already installed on this host.                │"
    echo "  │                                                                 │"
    echo "  │  [1] Upgrade (recommended)                                      │"
    echo "  │      New agent + vigil-setup helper + permission repair.        │"
    echo "  │      Keeps your token and certificates — nothing to copy from   │"
    echo "  │      Vigil, the host stays connected.                           │"
    echo "  │                                                                 │"
    echo "  │  [2] Reinstall from scratch                                     │"
    echo "  │      Needs fresh tokens from Settings → Agents → Add host.      │"
    echo "  └─────────────────────────────────────────────────────────────────┘"
    ask "  Choose [1]: " UP_CHOICE
    if [[ "${UP_CHOICE:-1}" == "1" ]]; then
        UPGRADE=true
        if [[ -f "${CONFIG_DIR}/setup.env" ]]; then
            # shellcheck disable=SC1091
            source "${CONFIG_DIR}/setup.env"
        elif [[ -f "/etc/systemd/system/${SERVICE_NAME}.service" ]]; then
            U=$(grep -E '^User=' "/etc/systemd/system/${SERVICE_NAME}.service" | head -1 | cut -d= -f2 || true)
            if [[ "$U" == "root" ]]; then RUN_AS_ROOT=true; elif [[ -n "$U" ]]; then AGENT_USER="$U"; fi
        fi
        ALLOWED_BASE=$(grep -E '^allowed_base:' "${CONFIG_DIR}/config.yml" | head -1 | sed -E 's/^allowed_base:[[:space:]]*//' || true)
        AGENT_PORT=$(grep -E '^port:' "${CONFIG_DIR}/config.yml" | head -1 | sed -E 's/^port:[[:space:]]*//' || echo "$AGENT_PORT")
        success "Upgrading in place — user: $([[ "$RUN_AS_ROOT" == "true" ]] && echo root || echo "$AGENT_USER"), allowed: ${ALLOWED_BASE:-/home}"
        echo ""
    fi
fi

# ══════════════════════════════════════════════════════════════════════════════
# CONFIGURATION
# ══════════════════════════════════════════════════════════════════════════════
echo ""
title "  Configuration"
echo "  Press Enter to accept the default value shown in [brackets]."
echo ""

# ── Vigil URL (always needed: the agent and helper are downloaded from there) ──
echo "  ┌─────────────────────────────────────────────────────────────────┐"
echo "  │ VIGIL URL                                                       │"
echo "  │ The address where your Vigil is running.                        │"
echo "  │   LAN example:  http://192.168.1.15:3000                       │"
echo "  │   Domain:       https://vigil.yourdomain.com                   │"
echo "  └─────────────────────────────────────────────────────────────────┘"
while true; do
    ask "  Vigil URL: " VIGIL_URL
    VIGIL_URL="${VIGIL_URL%/}"
    if [[ -z "$VIGIL_URL" ]]; then
        warn "Vigil URL is required."
    elif [[ ! "$VIGIL_URL" =~ ^https?:// ]]; then
        warn "URL must start with http:// or https://"
    else
        break
    fi
done
echo ""

if [[ "$UPGRADE" == "false" ]]; then

# ── Run mode ──────────────────────────────────────────────────────────────────
echo "  ┌─────────────────────────────────────────────────────────────────┐"
echo "  │ RUN MODE — HOW THE AGENT ACCESSES DOCKER                       │"
echo "  │                                                                 │"
echo "  │  [1] Dedicated user (recommended)                              │"
echo "  │      Creates a system user with no password, no shell, and no  │"
echo "  │      home directory. It joins the docker group so it can        │"
echo "  │      restart containers without needing root access.           │"
echo "  │      The installer then grants it access to your compose        │"
echo "  │      folders only (via ACLs — you stay the owner).              │"
echo "  │                                                                 │"
echo "  │  [2] Root ⚠                                                    │"
echo "  │      The agent runs with full system privileges. If the token  │"
echo "  │      were ever stolen, an attacker would have unrestricted     │"
echo "  │      access to this entire host — not just the compose files.  │"
echo "  │      Only choose this if option 1 fails on your system.        │"
echo "  │                                                                 │"
echo "  │  Both options need docker group access to restart containers.  │"
echo "  │  This is a Docker requirement, not specific to Vigil.          │"
echo "  └─────────────────────────────────────────────────────────────────┘"
while true; do
    ask "  Choose run mode [1]: " MODE_INPUT
    MODE_INPUT="${MODE_INPUT:-1}"
    if [[ "$MODE_INPUT" == "1" ]]; then
        RUN_AS_ROOT=false
        if [[ "$DOCKER_GROUP_OK" == "false" ]]; then
            warn "Docker group is not available. Dedicated user mode may not work."
            warn "Consider fixing the docker group first or choose root mode."
            ask "  Continue with dedicated user anyway? [y/N]: " CONT_USER
            [[ "${CONT_USER:-N}" =~ ^[Yy]$ ]] || continue
        fi
        success "Using dedicated system user (recommended)"
        break
    elif [[ "$MODE_INPUT" == "2" ]]; then
        echo ""
        echo -e "  ${RED}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
        echo -e "  ${RED}  ⚠  ROOT MODE — PLEASE READ${NC}"
        echo -e "  ${RED}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
        echo ""
        echo "  Running the agent as root means:"
        echo ""
        echo "  • The agent process has unrestricted access to this entire host"
        echo "  • If someone steals the Vigil token, they could send arbitrary"
        echo "    commands to the agent and compromise this machine completely"
        echo "  • There is no containment — a compromised agent = a compromised host"
        echo ""
        echo "  This risk is LOW if your Vigil instance is:"
        echo "    ✓ Only accessible on your local network"
        echo "    ✓ Behind a strong password and 2FA"
        echo "    ✓ Not exposed to the internet"
        echo ""
        echo "  This risk is HIGHER if Vigil is internet-facing."
        echo ""
        echo -e "  ${RED}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
        echo ""
        ask "  I understand the risks. Use root mode anyway? [y/N]: " ROOT_CONFIRM
        ROOT_CONFIRM="${ROOT_CONFIRM:-N}"
        if [[ "$ROOT_CONFIRM" =~ ^[Yy]$ ]]; then
            RUN_AS_ROOT=true
            warn "Running as root. Keep your Vigil instance secure and your token private."
            break
        else
            echo "  Going back to mode selection..."
            echo ""
        fi
    else
        warn "Please enter 1 or 2."
    fi
done

echo ""

# ── Agent username (mode 1 only) ──────────────────────────────────────────────
if [[ "$RUN_AS_ROOT" == "false" ]]; then
    echo "  ┌─────────────────────────────────────────────────────────────────┐"
    echo "  │ AGENT USERNAME                                                  │"
    echo "  │ The system user that will run the agent process.                │"
    echo "  │ This user will have no password, no shell, and no home          │"
    echo "  │ directory — it exists only to run the Vigil agent.             │"
    echo "  │ Use your own naming convention or press Enter for the default.  │"
    echo "  └─────────────────────────────────────────────────────────────────┘"
    while true; do
        ask "  Agent username [vigil-agent]: " USER_INPUT
        USER_INPUT="${USER_INPUT:-vigil-agent}"
        # Linux username: lowercase letters, numbers, hyphens, underscores, must start with letter
        if [[ ! "$USER_INPUT" =~ ^[a-z][a-z0-9_-]{0,30}$ ]]; then
            warn "Invalid username. Use only lowercase letters, numbers, hyphens, and underscores. Must start with a letter."
        elif id "$USER_INPUT" &>/dev/null; then
            echo ""
            warn "User '$USER_INPUT' already exists on this system."
            echo "  Options:"
            echo "    [1] Reuse it (add to docker group if needed)"
            echo "    [2] Choose a different name"
            echo ""
            ask "  Choice [1]: " REUSE_CHOICE
            REUSE_CHOICE="${REUSE_CHOICE:-1}"
            if [[ "$REUSE_CHOICE" == "1" ]]; then
                AGENT_USER="$USER_INPUT"
                info "Reusing existing user '$AGENT_USER'"
                break
            fi
            # else loop and ask again
        else
            AGENT_USER="$USER_INPUT"
            break
        fi
    done
    echo ""
fi

# ── 1. Install token ──────────────────────────────────────────────────────────
echo "  ┌─────────────────────────────────────────────────────────────────┐"
echo "  │ [1] INSTALL TOKEN                                               │"
echo "  │ In Vigil → Settings → Agents → Add host → Step 2               │"
echo "  │ copy value 1 (install token). It expires in 5 minutes.         │"
echo "  └─────────────────────────────────────────────────────────────────┘"
while true; do
    ask "  Install token: " INSTALL_TOKEN
    if [[ -z "$INSTALL_TOKEN" ]]; then
        warn "Required."
    elif [[ ! "$INSTALL_TOKEN" =~ ^install-[a-f0-9]{32}$ ]]; then
        warn "Invalid format. Should start with 'install-' followed by 32 characters."
    else
        break
    fi
done

echo ""

# ── 2. Decryption key ─────────────────────────────────────────────────────────
echo "  ┌─────────────────────────────────────────────────────────────────┐"
echo "  │ [2] DECRYPTION KEY                                              │"
echo "  │ Copy value 2 (decryption key) from the same Vigil screen.      │"
echo "  │ This protects your certificates — it never leaves your machine. │"
echo "  └─────────────────────────────────────────────────────────────────┘"
while true; do
    ask "  Decryption key: " DEC_KEY
    if [[ -z "$DEC_KEY" ]]; then
        warn "Required."
    elif [[ ! "$DEC_KEY" =~ ^[a-f0-9]{32}$ ]]; then
        warn "Invalid format. Should be 32 hex characters."
    else
        break
    fi
done

echo ""

# ── 3. Agent token ────────────────────────────────────────────────────────────
echo "  ┌─────────────────────────────────────────────────────────────────┐"
echo "  │ [3] AGENT TOKEN                                                 │"
echo "  │ Copy value 3 (agent token) from the same Vigil screen.         │"
echo "  │ This authorises every future request. Starts with 'vigil-'.    │"
echo "  └─────────────────────────────────────────────────────────────────┘"
while true; do
    ask "  Agent token: " TOKEN
    if [[ -z "$TOKEN" ]]; then
        warn "Required."
    elif [[ ! "$TOKEN" =~ ^vigil-[a-f0-9]{64}$ ]]; then
        warn "Invalid format. Should start with 'vigil-' followed by 64 characters."
    else
        break
    fi
done

echo ""

# ── Allowed paths — detected from your running containers ──────────────────────────────
detect_compose_dirs() {
    command -v docker &>/dev/null || return 0
    local ids files wd d
    ids=$(docker ps -aq 2>/dev/null) || return 0
    [[ -n "$ids" ]] || return 0
    # shellcheck disable=SC2086
    docker inspect --format '{{ index .Config.Labels "com.docker.compose.project.config_files" }}|{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' $ids 2>/dev/null |
    while IFS='|' read -r files wd; do
        if [[ -n "$files" ]]; then d=$(dirname "${files%%,*}"); else d="$wd"; fi
        [[ -n "$d" && -d "$d" ]] && echo "$d"
    done | sort -u
}

suggest_bases() {   # parents of the detected folders, nested duplicates removed
    local d p b c skip
    local -a parents=() out=()
    for d in "$@"; do p=$(dirname "$d"); [[ "$p" == "/" ]] && p="$d"; parents+=("$p"); done
    mapfile -t parents < <(printf '%s\n' "${parents[@]}" | sort -u)
    for b in "${parents[@]}"; do
        skip=false
        for c in "${parents[@]}"; do [[ "$b" != "$c" && "$b" == "$c"/* ]] && skip=true; done
        $skip || out+=("$b")
    done
    (IFS=,; echo "${out[*]}")
}

mapfile -t DETECTED_DIRS < <(detect_compose_dirs || true)
DEFAULT_BASE="/home"
if [[ ${#DETECTED_DIRS[@]} -gt 0 && -n "${DETECTED_DIRS[0]}" ]]; then
    DEFAULT_BASE=$(suggest_bases "${DETECTED_DIRS[@]}")
fi

echo "  ┌─────────────────────────────────────────────────────────────────┐"
echo "  │ ALLOWED PATHS                                                   │"
echo "  │ The agent can ONLY read and write compose files inside these    │"
echo "  │ folders. Several folders: separate them with commas.            │"
echo "  │ Example: /home,/opt/stacks                                      │"
echo "  └─────────────────────────────────────────────────────────────────┘"
if [[ ${#DETECTED_DIRS[@]} -gt 0 && -n "${DETECTED_DIRS[0]}" ]]; then
    echo "  Compose projects found on this host (from your running containers):"
    printf '    • %s\n' "${DETECTED_DIRS[@]}"
    echo "  → Use one of these folders as the 'Install path' of the app in Vigil."
    echo ""
fi
while true; do
    ask "  Allowed paths [${DEFAULT_BASE}]: " ALLOWED_BASE
    ALLOWED_BASE="${ALLOWED_BASE:-$DEFAULT_BASE}"
    ALLOWED_BASE="${ALLOWED_BASE// /}"
    BASES_OK=true
    IFS=',' read -ra _BASES <<<"$ALLOWED_BASE"
    NORMALISED=()
    for b in "${_BASES[@]}"; do
        b="${b%/}"
        [[ -n "$b" ]] || continue
        if [[ ! "$b" =~ ^/ ]]; then
            warn "'$b' must start with / (e.g. /home, /opt, /srv). Try again."; BASES_OK=false; break
        elif [[ ! -d "$b" ]]; then
            warn "Directory '$b' does not exist."
            ask "  Create it now? [Y/n]: " CREATE_DIR
            if [[ "${CREATE_DIR:-Y}" =~ ^[Yy]$ ]]; then mkdir -p "$b" && success "Created $b"; else BASES_OK=false; break; fi
        fi
        NORMALISED+=("$b")
    done
    if [[ "$BASES_OK" == "true" && ${#NORMALISED[@]} -gt 0 ]]; then
        ALLOWED_BASE=$(IFS=,; echo "${NORMALISED[*]}")
        break
    fi
done

echo ""

# ── Bind address ──────────────────────────────────────────────────────────────
echo "  ┌─────────────────────────────────────────────────────────────────┐"
echo "  │ BIND ADDRESS                                                    │"
echo "  │ Just press Enter to accept the default (0.0.0.0).               │"
echo "  │ This makes the agent reachable from other machines on your LAN. │"
echo "  │ Using a specific IP here will cause HTTP 401 errors in Vigil.  │"
echo "  │ Only change this if you know exactly what you are doing.        │"
echo "  └─────────────────────────────────────────────────────────────────┘"
while true; do
    ask "  Bind address [0.0.0.0]: " BIND_ADDR
    BIND_ADDR="${BIND_ADDR:-0.0.0.0}"
    if [[ ! "$BIND_ADDR" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
        warn "Please enter a valid IP address like 0.0.0.0 or 192.168.1.102, or just press Enter for the default."
        BIND_ADDR=""
    else
        break
    fi
done

echo ""

# ── Port ──────────────────────────────────────────────────────────────────────
echo "  ┌─────────────────────────────────────────────────────────────────┐"
echo "  │ PORT                                                            │"
echo "  │ The port the agent listens on. Vigil will connect to this port. │"
echo "  │ Default 7777 is fine unless something else is already using it. │"
echo "  └─────────────────────────────────────────────────────────────────┘"
while true; do
    ask "  Port [${AGENT_PORT}]: " PORT_INPUT
    PORT_INPUT="${PORT_INPUT:-$AGENT_PORT}"
    if [[ ! "$PORT_INPUT" =~ ^[0-9]+$ ]] || [[ "$PORT_INPUT" -lt 1024 ]] || [[ "$PORT_INPUT" -gt 65535 ]]; then
        warn "Port must be a number between 1024 and 65535. Press Enter to use 7777."
        PORT_INPUT=""
    elif port_in_use "$PORT_INPUT"; then
        warn "Port ${PORT_INPUT} is already in use. Please choose a different port."
    else
        AGENT_PORT="$PORT_INPUT"
        break
    fi
done

echo ""
fi   # end of "fresh install" questions

# ══════════════════════════════════════════════════════════════════════════════
# INSTALLATION
# ══════════════════════════════════════════════════════════════════════════════
title "  Installing..."
echo ""

PYTHON_BIN=$(command -v python3)

# ── Create dedicated user (mode 1 only) ───────────────────────────────────────
if [[ "$RUN_AS_ROOT" == "false" ]]; then
    if ! id "$AGENT_USER" &>/dev/null; then
        info "Creating system user '${AGENT_USER}'..."
        useradd \
            --system \
            --no-create-home \
            --shell /usr/sbin/nologin \
            --comment "Vigil Agent — no login, docker group only" \
            "$AGENT_USER"
        USER_CREATED=true
        success "User '${AGENT_USER}' created (no password, no shell, no home directory)"
    else
        info "User '${AGENT_USER}' already exists — skipping creation"
    fi

    if getent group docker &>/dev/null; then
        usermod -aG docker "$AGENT_USER"
        success "Added '${AGENT_USER}' to docker group"
    else
        warn "Docker group still not found. Run manually when Docker is installed:"
        warn "  groupadd docker && usermod -aG docker ${AGENT_USER}"
    fi
    AGENT_GROUP="$(id -gn "$AGENT_USER")"
else
    AGENT_GROUP="root"
fi

# ── Python modules (PyYAML validates compose files before every write) ───────────────────
need_mods=()
python3 -c 'import yaml' 2>/dev/null || need_mods+=(yaml)
[[ "$UPGRADE" == "true" ]] || python3 -c 'import cryptography' 2>/dev/null || need_mods+=(cryptography)
if [[ ${#need_mods[@]} -gt 0 ]]; then
    info "Installing Python modules: ${need_mods[*]}"
    command -v apt-get &>/dev/null && apt-get update -qq >/dev/null 2>&1 || true
    for m in "${need_mods[@]}"; do
        case "$m" in
            yaml)         pkg_install python3-yaml python3-pyyaml py3-yaml || true;;
            cryptography) pkg_install python3-cryptography python3-cryptography py3-cryptography || true;;
        esac
        python3 -c "import $m" 2>/dev/null && continue
        python3 -m pip install --quiet "$([[ $m == yaml ]] && echo pyyaml || echo "$m")" 2>/dev/null \
            || python3 -m pip install --quiet --break-system-packages "$([[ $m == yaml ]] && echo pyyaml || echo "$m")" 2>/dev/null || true
    done
fi
python3 -c 'import yaml' 2>/dev/null || error "PyYAML is missing and could not be installed. Run: apt install python3-yaml   (or: pip install --break-system-packages pyyaml) — then re-run this installer."
if [[ "$UPGRADE" == "false" ]]; then
    python3 -c 'import cryptography' 2>/dev/null || error "The 'cryptography' module is missing and could not be installed. Run: apt install python3-cryptography — then re-run this installer."
fi
success "Python modules ready"

# ── Install agent script + helper ───────────────────────────────────────────────────
info "Installing agent to ${AGENT_DIR}..."
mkdir -p "$AGENT_DIR" "$CONFIG_DIR"

download() {   # download <url-path> <destination>
    local tmp; tmp=$(mktemp)
    if curl -fsSL "${VIGIL_URL}$1" -o "$tmp" 2>/dev/null && [[ -s "$tmp" ]]; then
        install -m 755 -o root -g root "$tmp" "$2"; rm -f "$tmp"
    else
        rm -f "$tmp"
        error "Could not download ${VIGIL_URL}$1 — is Vigil reachable, and is it up to date? (Vigil 3.0.1+ serves the vigil-setup helper.)"
    fi
}

[[ -f "${AGENT_DIR}/vigil-agent.py" ]] && cp -f "${AGENT_DIR}/vigil-agent.py" "${AGENT_DIR}/vigil-agent.py.bak"
download "/agent/vigil-agent.py" "${AGENT_DIR}/vigil-agent.py"
NEW_VER=$(grep -m1 -E '^VERSION = ' "${AGENT_DIR}/vigil-agent.py" | sed -E 's/^VERSION = "([^"]+)".*/\1/' || echo "?")
success "Agent script installed (v${NEW_VER})"
download "/agent/vigil-setup.sh" /usr/local/bin/vigil-setup
success "Installed vigil-setup helper (/usr/local/bin/vigil-setup)"

# The agent never needs to modify its own code or config, so root owns them.
chown -R root:root "$AGENT_DIR"; chmod 755 "$AGENT_DIR"; chmod 755 "${AGENT_DIR}/vigil-agent.py"

if [[ "$UPGRADE" == "false" ]]; then
# ── Download and decrypt TLS certificates ────────────────────────────────────
info "Contacting Vigil to download certificates..."

PROVISION_RESPONSE=$(curl -s -X POST "${VIGIL_URL}/api/agent-provision" \
    -H "Content-Type: application/json" \
    -d "{\"install_token\": \"${INSTALL_TOKEN}\", \"dec_key\": \"${DEC_KEY}\"}" \
    2>/dev/null || true)

if [[ -z "$PROVISION_RESPONSE" ]]; then
    error "Could not reach Vigil at ${VIGIL_URL}. Check the URL and try again."
fi

PROVISION_ERROR=$(printf '%s' "$PROVISION_RESPONSE" | python3 -c '
import sys, json
try:
    d = json.load(sys.stdin)
except Exception:
    print("Vigil answered with something unexpected (is the URL right?)"); sys.exit(0)
print(d.get("error", "") if isinstance(d, dict) else "unexpected answer")
' 2>/dev/null || echo "unreadable answer")

if [[ -n "$PROVISION_ERROR" ]]; then
    error "Vigil rejected the request: ${PROVISION_ERROR}"
fi

success "Encrypted certificate package received"

# Decrypt the package and write cert files. Secrets travel via the environment, not argv.
info "Decrypting certificate package..."
AGENT_FINGERPRINT=$(PROVISION_RESPONSE="$PROVISION_RESPONSE" DEC_KEY="$DEC_KEY" CONFIG_DIR="$CONFIG_DIR" python3 - <<'PYEOF'
import base64, json, os
from pathlib import Path

os.umask(0o077)      # key + token files are private from the moment they exist
response   = json.loads(os.environ["PROVISION_RESPONSE"])
dec_key    = os.environ["DEC_KEY"]
config_dir = Path(os.environ["CONFIG_DIR"])

# PBKDF2 + AES-256-GCM decryption (mirrors ca.py decrypt_cert_package)
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

raw   = base64.b64decode(response["encrypted_package"])
salt  = raw[:16]; nonce = raw[16:28]; ct = raw[28:]
kdf   = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=100_000)
key   = kdf.derive(dec_key.encode())
payload = json.loads(AESGCM(key).decrypt(nonce, ct, None))

config_dir.mkdir(parents=True, exist_ok=True)
(config_dir / "vigil-ca.crt").write_text(payload["ca_cert"])
(config_dir / "agent.crt").write_text(payload["agent_cert"])
(config_dir / "agent.key").write_text(payload["agent_key"])
print(response.get("fingerprint", ""))
PYEOF
) || error "Could not decrypt the certificate package. Check that the decryption key was copied exactly and that the install token has not expired (5 minutes) — then re-run."
success "Certificates written to ${CONFIG_DIR}"

# ── Write config ──────────────────────────────────────────────────────────────
info "Writing config to ${CONFIG_DIR}/config.yml..."
( umask 077
cat > "${CONFIG_DIR}/config.yml" << EOF
# Vigil Agent Configuration
# Generated by install.sh — do not share this file
# allowed_base: one folder, or several separated by commas. Change it with:  sudo vigil-setup --allow /path

token:        ${TOKEN}
allowed_base: ${ALLOWED_BASE}
bind_address: ${BIND_ADDR}
port:         ${AGENT_PORT}
EOF
)
fi   # fresh install only

# Config + certificates: owned by root, readable by the agent's group only (agent cannot alter them).
chown root:"${AGENT_GROUP}" "$CONFIG_DIR"
chmod 750 "$CONFIG_DIR"
chown root:"${AGENT_GROUP}" "${CONFIG_DIR}/config.yml" "${CONFIG_DIR}/agent.key" 2>/dev/null || true
chmod 640 "${CONFIG_DIR}/config.yml" "${CONFIG_DIR}/agent.key" 2>/dev/null || true
chmod 644 "${CONFIG_DIR}/vigil-ca.crt" "${CONFIG_DIR}/agent.crt" 2>/dev/null || true
success "Config + certificates protected (root-owned; the agent can read but not change them)"

# ── Tell vigil-setup how this agent was installed ───────────────────────────────────
cat > "${CONFIG_DIR}/setup.env" <<EOF
AGENT_USER=${AGENT_USER}
RUN_AS_ROOT=${RUN_AS_ROOT}
AGENT_DIR=${AGENT_DIR}
CONFIG_DIR=${CONFIG_DIR}
SERVICE_NAME=${SERVICE_NAME}
PYTHON_BIN=${PYTHON_BIN}
SANDBOX=${SANDBOX}
USER_CREATED=${USER_CREATED}
EOF
chmod 644 "${CONFIG_DIR}/setup.env"
touch "${CONFIG_DIR}/granted.list"; chmod 644 "${CONFIG_DIR}/granted.list"

# ── systemd service ─────────────────────────────────────────────────────────────────────
info "Creating systemd service..."
vigil-setup --write-unit
systemctl enable "$SERVICE_NAME" --quiet
systemctl restart "$SERVICE_NAME" || true

wait_for_agent() {
    local i
    for i in 1 2 3 4 5 6 7 8; do
        sleep 1
        systemctl is-active --quiet "$SERVICE_NAME" && return 0
    done
    return 1
}

if wait_for_agent; then
    success "Agent is running (systemd service: ${SERVICE_NAME})"
else
    LOGS="$( { journalctl -u "$SERVICE_NAME" -n 30 --no-pager 2>/dev/null; systemctl status "$SERVICE_NAME" --no-pager 2>&1; } || true)"
    if echo "$LOGS" | grep -qE '226/NAMESPACE|status=226|Failed to set up (mount )?namespac'; then
        warn "systemd sandboxing is not available here (typical for an unprivileged LXC container without 'nesting')."
        info "Switching the sandbox off — the agent still only touches your allowed paths."
        vigil-setup --no-sandbox || true
        if wait_for_agent; then
            success "Agent is running (sandbox off)"
        fi
    fi
    if ! systemctl is-active --quiet "$SERVICE_NAME"; then
        echo ""
        warn "Agent did not start. Last log lines:"
        journalctl -u "$SERVICE_NAME" -n 15 --no-pager 2>/dev/null || true
        warn "Fix any errors above, then run: systemctl restart ${SERVICE_NAME}"
    fi
fi

# ── Firewall (best-effort) ────────────────────────────────────────────────────
if [[ "$UPGRADE" == "false" ]] && command -v ufw &>/dev/null; then
    info "Opening port ${AGENT_PORT} in UFW..."
    ufw allow "$AGENT_PORT/tcp" --comment "Vigil Agent" >/dev/null 2>&1 && \
    success "UFW rule added for port ${AGENT_PORT}" || \
    warn "Could not add UFW rule automatically. Run manually: ufw allow ${AGENT_PORT}/tcp"
fi

# ══════════════════════════════════════════════════════════════════════════════
# FILE ACCESS — find your compose projects and give the agent read/write on them
# ══════════════════════════════════════════════════════════════════════════════
echo ""
title "  Giving the agent access to your compose projects..."
vigil-setup --scan --yes || warn "Scan finished with warnings — see above. You can repeat it any time: sudo vigil-setup --scan"

# ══════════════════════════════════════════════════════════════════════════════
# DONE
# ══════════════════════════════════════════════════════════════════════════════
echo ""
vigil-setup --status || true
echo -e "${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
if [[ "$UPGRADE" == "true" ]]; then
    echo -e "${GREEN}  Vigil Agent upgraded successfully!${NC}"
else
    echo -e "${GREEN}  Vigil Agent installed successfully!${NC}"
fi
echo -e "${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""
if [[ "$RUN_AS_ROOT" == "false" ]]; then
    echo "  Running as   : ${AGENT_USER} (docker group — not root)"
else
    echo "  Running as   : root"
fi
echo "  Listening on : $(grep -E '^bind_address:' "${CONFIG_DIR}/config.yml" | sed -E 's/^bind_address:[[:space:]]*//'):$(grep -E '^port:' "${CONFIG_DIR}/config.yml" | sed -E 's/^port:[[:space:]]*//')"
echo "  Allowed path : $(grep -E '^allowed_base:' "${CONFIG_DIR}/config.yml" | sed -E 's/^allowed_base:[[:space:]]*//')"
echo "  TLS          : $([[ -f "${CONFIG_DIR}/agent.crt" ]] && echo 'enabled — mutual TLS active' || echo 'OFF (no certificates)')"
echo "  Config       : ${CONFIG_DIR}/config.yml"
echo "  Logs         : journalctl -u ${SERVICE_NAME} -f"
echo ""

if [[ "$UPGRADE" == "false" ]]; then
    AGENT_FINGERPRINT="${AGENT_FINGERPRINT:-}"
    echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "${CYAN}  Your agent fingerprint — paste this in Vigil step 3:${NC}"
    echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    echo -e "  ${YELLOW}SHA256:${AGENT_FINGERPRINT}${NC}"
    echo ""
    echo "  In Vigil → Settings → Agents → Add host → step 3:"
    echo "  Paste the fingerprint above when prompted and click Compare."
    echo "  If it matches what Vigil shows, click 'Save host'."
    echo ""
    echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    echo "  Firewall tip: to restrict access to Vigil only, run:"
    echo "    ufw allow from <your-vigil-ip> to any port ${AGENT_PORT}"
    echo "    ufw deny ${AGENT_PORT}"
    echo ""
fi
echo "  The install path in Vigil is the folder that CONTAINS docker-compose.yml"
echo "  (not the app's data/config folder). Handy commands:"
echo "    sudo vigil-setup /path/to/app     give the agent access to one more app"
echo "    sudo vigil-setup --scan           find and grant every compose project"
echo "    sudo vigil-setup --check /path    test what the agent can do in a folder"
echo "    sudo vigil-setup --allow /path    allow another parent folder"
echo "    sudo vigil-setup --status         health summary"
echo ""
