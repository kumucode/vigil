#!/usr/bin/env bash
# vigil-setup — decide what the Vigil agent may read and write on this host.
#
# Installed to /usr/local/bin/vigil-setup by the agent installer (agent/install.sh).
# Served by Vigil at  <vigil-url>/agent/vigil-setup.sh
#
#   sudo vigil-setup /path/to/app [/more/apps…]   give the agent access to compose folder(s)
#   sudo vigil-setup --scan [--yes]               find every compose project and grant access
#   sudo vigil-setup --allow /path                add a folder to the agent's allowed paths
#   sudo vigil-setup --check /path                dry-run: what could the agent do there?
#   sudo vigil-setup --status                     service, allowed paths, Docker access
#   sudo vigil-setup --no-sandbox | --sandbox     turn systemd sandboxing off/on (LXC without nesting)
#   sudo vigil-setup --write-unit                 regenerate the systemd unit (used by the installer)
#
# What "give access" means, exactly (nothing is ever done recursively, your data volumes are untouched):
#   • traverse (x) on parent folders the agent cannot enter
#   • read/write/enter (rwx) on the compose folder itself
#   • read/write (rw) on the compose file(s)  — you stay the owner
#   • read (r) on .env and the files named in env_file:
# Done with POSIX ACLs. Where the filesystem has none, it falls back to handing the
# compose file to the agent (ownership) — every change is recorded in granted.list
# so the uninstaller can put things back.

set -uo pipefail

ENV_FILE="${VIGIL_SETUP_ENV:-/etc/vigil-agent/setup.env}"

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; BOLD='\033[1m'; NC='\033[0m'
info() { echo -e "${CYAN}[INFO]${NC} $*"; }
ok()   { echo -e "${GREEN}[OK]${NC}   $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
err()  { echo -e "${RED}[ERR]${NC}  $*" >&2; }
die()  { err "$*"; exit 1; }

COMPOSE_FILES=(docker-compose.yml docker-compose.yaml compose.yml compose.yaml)

# ── environment ───────────────────────────────────────────────────────────────

load_env() {
    [[ -f "$ENV_FILE" ]] || die "The Vigil agent is not installed here (missing $ENV_FILE). Run the agent installer first."
    # shellcheck disable=SC1090
    source "$ENV_FILE"
    : "${AGENT_USER:=vigil-agent}" "${RUN_AS_ROOT:=false}" "${AGENT_DIR:=/opt/vigil-agent}"
    : "${CONFIG_DIR:=/etc/vigil-agent}" "${SERVICE_NAME:=vigil-agent}" "${SANDBOX:=true}"
    : "${PYTHON_BIN:=$(command -v python3 || echo python3)}"
    CONFIG="$CONFIG_DIR/config.yml"
    GRANTED="$CONFIG_DIR/granted.list"
    export VIGIL_CONFIG="$CONFIG"
    if [[ "$RUN_AS_ROOT" == "true" ]]; then AGENT_GROUP="root"; else AGENT_GROUP="$(id -gn "$AGENT_USER" 2>/dev/null || echo "$AGENT_USER")"; fi
    read_bases
}

trim() { local s="$1"; s="${s#"${s%%[![:space:]]*}"}"; s="${s%"${s##*[![:space:]]}"}"; printf '%s' "$s"; }

read_bases() {
    local raw item
    raw=$(grep -E '^allowed_base:' "$CONFIG" 2>/dev/null | head -1 | sed -E "s/^allowed_base:[[:space:]]*//; s/[[:space:]]+#.*\$//; s/^[\"']//; s/[\"']\$//")
    BASES=()
    IFS=',' read -ra _items <<<"${raw:-/home}"
    for item in "${_items[@]}"; do
        item=$(trim "$item"); [[ -n "$item" ]] && BASES+=("${item%/}")
    done
    [[ ${#BASES[@]} -gt 0 ]] || BASES=(/home)
}

under_allowed() {
    local d="$1" b
    for b in "${BASES[@]}"; do
        [[ "$d" == "$b" || "$d" == "$b"/* ]] && return 0
    done
    return 1
}

as_agent() {
    if [[ "$RUN_AS_ROOT" == "true" ]]; then "$@"; return; fi
    if command -v runuser >/dev/null 2>&1; then
        runuser -u "$AGENT_USER" -- "$@"
    elif command -v setpriv >/dev/null 2>&1; then
        setpriv --reuid="$AGENT_USER" --regid="$AGENT_GROUP" --init-groups "$@"
    else
        su -s /bin/sh "$AGENT_USER" -c "$(printf '%q ' "$@")"
    fi
}

agent_cmd() { as_agent env VIGIL_CONFIG="$CONFIG" "$PYTHON_BIN" -I "$AGENT_DIR/vigil-agent.py" "$@"; }

systemd_available() { [[ -z "${VIGIL_SETUP_NO_SYSTEMD:-}" ]] && command -v systemctl >/dev/null 2>&1 && [[ -d /run/systemd/system ]]; }

# ── bookkeeping (lets the uninstaller undo exactly what we did) ───────────────

record() {  # record <kind> <path> [extra]
    local line; line=$(printf '%s\t%s\t%s' "$1" "$2" "${3:-}")
    grep -qxF "$line" "$GRANTED" 2>/dev/null || echo "$line" >> "$GRANTED"
}

# ── permissions ────────────────────────────────────────────────────────────────

have_acl() { command -v setfacl >/dev/null 2>&1; }

# Probe the real filesystem: ACL tools can exist while the filesystem refuses ACLs.
acl_works_in() {
    have_acl || return 1
    local t; t=$(mktemp -p "$1" .vigil-acl-probe.XXXXXX 2>/dev/null) || return 1
    setfacl -m u:root:r "$t" 2>/dev/null; local rc=$?
    rm -f "$t"; return $rc
}

# Compose files the folder holds, plus the files compose reads for it (.env, env_file:).
compose_files_in() {
    local d="$1" f
    for f in "${COMPOSE_FILES[@]}"; do [[ -f "$d/$f" ]] && echo "$d/$f"; done
}

env_files_for() {
    local d="$1"
    [[ -f "$d/.env" ]] && echo "$d/.env"
    "$PYTHON_BIN" -I - "$d" <<'PY' 2>/dev/null
import os, sys
try:
    import yaml
except ImportError:
    sys.exit(0)
d = sys.argv[1]
for name in ("docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"):
    p = os.path.join(d, name)
    if not os.path.isfile(p):
        continue
    try:
        doc = yaml.safe_load(open(p, encoding="utf-8")) or {}
    except Exception:
        continue
    for svc in (doc.get("services") or {}).values():
        ef = (svc or {}).get("env_file")
        items = ef if isinstance(ef, list) else ([ef] if ef else [])
        for it in items:
            path = it.get("path") if isinstance(it, dict) else it
            if isinstance(path, str):
                full = os.path.normpath(os.path.join(d, path))
                if os.path.isfile(full):
                    print(full)
    break
PY
}

grant_traverse() {  # let the agent walk through a folder it cannot enter
    local a="$1"
    if have_acl && setfacl -m "u:${AGENT_USER}:--x" "$a" 2>/dev/null; then
        record acl "$a"; ok "  can now pass through $a (ACL)"
    else
        local mode; mode=$(stat -c '%a' "$a")
        chmod o+x "$a" && record chmod "$a" "$mode" && warn "  $a: no ACL support — added 'o+x' (traverse only; was $mode)"
    fi
}

grant_dir() {
    local arg="$1" dir
    dir=$(readlink -f -- "$arg" 2>/dev/null || echo "$arg")
    [[ -f "$dir" ]] && dir=$(dirname "$dir")
    [[ -d "$dir" ]] || { err "Not a folder: $arg"; return 1; }

    if [[ "$RUN_AS_ROOT" == "true" ]]; then
        ok "The agent runs as root — nothing to grant for $dir"; return 0
    fi
    info "Giving '${AGENT_USER}' access to $dir"
    under_allowed "$dir" || warn "  $dir is outside the agent's allowed paths (${BASES[*]}). Also run: sudo vigil-setup --allow $dir"

    GRANTED_DIR="$dir"

    # 1) every parent folder must be enterable (top-down, so the first blocker is fixed first)
    local chain=() p="$dir" a i
    while [[ "$p" != "/" && -n "$p" ]]; do chain=("$p" ${chain[@]+"${chain[@]}"}); p=$(dirname "$p"); done
    for ((i = 0; i < ${#chain[@]} - 1; i++)); do
        a="${chain[$i]}"
        as_agent test -x "$a" 2>/dev/null || grant_traverse "$a"
    done

    # 2) the folder, its compose file(s), and what compose reads next to them
    local -a files reads
    mapfile -t files < <(compose_files_in "$dir")
    mapfile -t reads < <(env_files_for "$dir" | sort -u)
    [[ ${#files[@]} -gt 0 ]] || warn "  no compose file in $dir (yet) — granting the folder only"

    mkdir -p "$dir/.vigil-backups" && chown "${AGENT_USER}:${AGENT_GROUP}" "$dir/.vigil-backups" 2>/dev/null

    local method=acl f
    if acl_works_in "$dir"; then
        setfacl -m "u:${AGENT_USER}:rwx" "$dir" && record acl "$dir"
        for f in ${files[@]+"${files[@]}"}; do setfacl -m "u:${AGENT_USER}:rw" "$f" && record acl "$f"; done
        for f in ${reads[@]+"${reads[@]}"}; do setfacl -m "u:${AGENT_USER}:r" "$f" && record acl "$f"; done
    else
        method=ownership
        warn "  ACLs are not available on this filesystem (ZFS/overlay without acltype=posixacl, or 'acl' package missing)."
        warn "  Falling back to ownership: the compose file becomes owned by '${AGENT_USER}'. Edit it later with sudo."
        local owner mode
        owner=$(stat -c '%U:%G' "$dir"); mode=$(stat -c '%a' "$dir")
        as_agent test -x "$dir" 2>/dev/null || { chmod o+x "$dir" && record chmod "$dir" "$mode"; }
        for f in ${files[@]+"${files[@]}"}; do
            owner=$(stat -c '%U:%G' "$f")
            chown "${AGENT_USER}:${AGENT_GROUP}" "$f" && record chown "$f" "$owner"
        done
        for f in ${reads[@]+"${reads[@]}"}; do
            as_agent test -r "$f" 2>/dev/null || warn "  $f is not readable by '${AGENT_USER}' — run: sudo chmod o+r $f   (or install the 'acl' package and re-run this command)"
        done
    fi
    record acl-dir "$dir" "$method"
    ok "  access granted via ${method}  (compose files: ${#files[@]}, env files: ${#reads[@]})"
    return 0
}

verify_dir() {
    local dir="$1" out rc
    out=$(agent_cmd --check "$dir" 2>&1); rc=$?
    echo "$out" | sed 's/^/    /'
    return $rc
}

# ── discovery ──────────────────────────────────────────────────────────────────

docker_project_dirs() {
    command -v docker >/dev/null 2>&1 || return 0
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

filesystem_project_dirs() {
    "$PYTHON_BIN" -I "$AGENT_DIR/vigil-agent.py" --discover 2>/dev/null </dev/null | cut -f1
}

scan_and_grant() {
    local yes="$1" dirs=() outside=() d
    local -a all
    mapfile -t all < <( { docker_project_dirs; filesystem_project_dirs; } | grep -v '^$' | sort -u )
    for d in ${all[@]+"${all[@]}"}; do
        [[ -z "$d" ]] && continue
        if under_allowed "$d"; then dirs+=("$d"); else outside+=("$d"); fi
    done
    if [[ ${#dirs[@]} -eq 0 && ${#outside[@]} -eq 0 ]]; then
        warn "No compose projects found under: ${BASES[*]} or among running containers."
        echo "      Later, for any app:  sudo vigil-setup /path/to/app"; return 0
    fi
    if [[ ${#dirs[@]} -gt 0 ]]; then
        echo; echo -e "  ${BOLD}Compose projects found (inside allowed paths):${NC}"
        printf '    • %s\n' "${dirs[@]}"; echo
        if [[ "$yes" != "yes" && -r /dev/tty ]]; then
            local ans; read -rp "  Grant the agent access to all ${#dirs[@]} of them? [Y/n]: " ans </dev/tty
            [[ "${ans:-Y}" =~ ^[Yy]$ ]] || { echo "  Skipped. Do it per app with: sudo vigil-setup /path/to/app"; dirs=(); }
        fi
        for d in ${dirs[@]+"${dirs[@]}"}; do grant_dir "$d"; done
    fi
    if [[ ${#outside[@]} -gt 0 ]]; then
        echo; warn "These compose folders are OUTSIDE the agent's allowed paths (${BASES[*]}):"
        printf '    • %s\n' "${outside[@]}"
        echo "      Allow one with:  sudo vigil-setup --allow $(dirname "${outside[0]}")"
    fi
    return 0
}

# ── systemd unit ──────────────────────────────────────────────────────────────────

write_unit() {
    read_bases
    local rw="" b user_section sandbox_section=""
    for b in "${BASES[@]}"; do rw+=" -$b"; done
    if [[ "$RUN_AS_ROOT" == "true" ]]; then
        user_section="User=root"
    else
        user_section="User=${AGENT_USER}
Group=${AGENT_GROUP}"
        getent group docker >/dev/null 2>&1 && user_section+="
SupplementaryGroups=docker"
    fi
    if [[ "$SANDBOX" == "true" ]]; then
        sandbox_section="NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=${rw# }
PrivateTmp=true"
    fi
    cat > "/etc/systemd/system/${SERVICE_NAME}.service" <<EOF
[Unit]
Description=Vigil Remote Agent
After=network.target docker.service
Wants=docker.service

[Service]
Type=simple
${user_section}
ExecStart=${PYTHON_BIN} ${AGENT_DIR}/vigil-agent.py
Environment=VIGIL_CONFIG=${CONFIG}
Restart=always
RestartSec=5
${sandbox_section}
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF
    systemd_available && systemctl daemon-reload
    return 0
}

restart_service() { systemd_available && systemctl restart "$SERVICE_NAME"; }

set_sandbox() {  # set_sandbox true|false
    sed -i -E '/^SANDBOX=/d' "$ENV_FILE"; echo "SANDBOX=$1" >> "$ENV_FILE"
    SANDBOX="$1"; write_unit; restart_service
    ok "systemd sandboxing is now: $1"
}

allow_dir() {
    local d; d=$(readlink -f -- "$1" 2>/dev/null || echo "$1")
    [[ -d "$d" ]] || die "Not a folder: $1"
    if under_allowed "$d"; then
        ok "$d is already inside an allowed path (${BASES[*]})"
    else
        local new; new=$(IFS=,; echo "${BASES[*]},$d")
        local tmp; tmp=$(mktemp)
        if grep -q '^allowed_base:' "$CONFIG"; then
            awk -v v="$new" '/^allowed_base:/ { print "allowed_base: " v; next } { print }' "$CONFIG" > "$tmp"
        else
            { cat "$CONFIG"; echo "allowed_base: $new"; } > "$tmp"
        fi
        cat "$tmp" > "$CONFIG"; rm -f "$tmp"          # cat keeps owner/mode of the config file
        read_bases
        ok "Allowed paths are now: ${BASES[*]}"
        write_unit; restart_service && ok "Agent restarted"
    fi
    if compose_files_in "$d" | grep -q .; then grant_dir "$d"; fi
    echo "      Next: sudo vigil-setup --scan   (grants access to the compose projects inside)"
}

show_status() {
    echo -e "\n  ${BOLD}Vigil agent status${NC}"
    echo "  Version        : $(agent_cmd --version 2>/dev/null || echo unknown)"
    echo "  Runs as        : $([[ "$RUN_AS_ROOT" == "true" ]] && echo root || echo "$AGENT_USER")"
    echo "  Allowed paths  : ${BASES[*]}"
    echo "  systemd sandbox: $SANDBOX"
    if systemd_available; then
        echo "  Service        : $(systemctl is-active "$SERVICE_NAME" 2>/dev/null)"
    fi
    if as_agent docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
        echo -e "  Docker access  : ${GREEN}OK${NC}"
    else
        echo -e "  Docker access  : ${RED}FAILED${NC} — fix: usermod -aG docker ${AGENT_USER} && systemctl restart ${SERVICE_NAME}"
    fi
    local n=0; [[ -f "$GRANTED" ]] && n=$(grep -c '^acl-dir' "$GRANTED" 2>/dev/null || true)
    echo "  Folders granted: ${n:-0}   (list: $GRANTED)"; echo
}

usage() { sed -n '2,/^$/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

# ── main ───────────────────────────────────────────────────────────────────────────

main() {
    [[ $# -gt 0 ]] || { usage; exit 1; }
    case "$1" in -h|--help) usage; exit 0;; esac
    [[ $EUID -eq 0 ]] || die "Please run as root:  sudo vigil-setup $*"
    load_env

    case "$1" in
        --scan)       scan_and_grant "$([[ "${2:-}" == "--yes" ]] && echo yes || echo ask)";;
        --allow)      [[ -n "${2:-}" ]] || die "Usage: sudo vigil-setup --allow /path"; allow_dir "$2";;
        --check)      [[ -n "${2:-}" ]] || die "Usage: sudo vigil-setup --check /path"; agent_cmd --check "$2";;
        --status)     show_status;;
        --write-unit) write_unit;;
        --no-sandbox) set_sandbox false;;
        --sandbox)    set_sandbox true;;
        -*)           usage; exit 1;;
        *)
            local rc=0 d
            for d in "$@"; do
                if grant_dir "$d"; then verify_dir "$GRANTED_DIR" || rc=1; else rc=1; fi
            done
            exit $rc;;
    esac
}

main "$@"
