"""
services/version_checker.py — Registry fetching and version comparison for Vigil.

Owns:
  - Registry fetchers       (fetch_dockerhub_latest, fetch_github_*, fetch_gitlab_*,
                              fetch_gitea_latest, fetch_quay_latest)
  - Tag routing             (resolve_latest_version)
  - Version comparison      (_semver_key, _smart_gte, _version_bump_type)
  - Tag classification      (_is_version_tag, _extract_tag_prefix, etc.)
  - Per-app check worker    (check_one)  ← renamed from _check_one; now public

Extracted from scheduler.py in v2.5.

Bug fixed in this extraction:
  _FLOAT_WORDS was previously defined as a local variable inside _semver_key
  and referenced by _smart_gte. This caused a NameError on every version
  comparison where current != latest, silently caught as 'Worker error' in
  run_version_checks. Promoted to module level here to fix it.
"""

import json
import logging
import os
import time
import re
from datetime import datetime, timezone

import requests
from config import SKIP_TAGS

log = logging.getLogger(__name__)

# ── Constants ─────────────────────────────────────────────────────────────────

DOCKERHUB_API = "https://hub.docker.com/v2/repositories"
GITHUB_API    = "https://api.github.com"
QUAY_API      = "https://quay.io/api/v1/repository"

MAX_WORKERS = 10
MAX_HISTORY = 20

# Module-level alias used throughout this module
_SKIP_TAGS = SKIP_TAGS

# _FLOAT_WORDS: the same set as _SKIP_TAGS.
# Previously defined as a local variable inside _semver_key, which caused
# _smart_gte to throw NameError when it referenced this name. Promoted here.
_FLOAT_WORDS = SKIP_TAGS

_VERSION_RE = re.compile(r"^\d+[\.\\d]*")

# Matches OS/distro suffixes in compound tags like "latest-ubuntu18.04", "1.2.3-alpine3.18"
_OS_SUFFIX_RE = re.compile(
    r"[.-](ubuntu[\d.]*|debian[\d.]*|alpine[\d.]*|centos[\d.]*|fedora[\d.]*"
    r"|rhel[\d.]*|buster|bullseye|bookworm|focal|jammy|noble|bionic|xenial"
    r"|slim|fpm|cli|apache|nginx|arm64|amd64|arm32|armhf|armv7|windows)$",
    re.IGNORECASE,
)

# Common suffixes that ghcr.io image names have that the actual GitHub repo doesn't
_GHCR_REPO_SUFFIXES = [
    "-server", "-web", "-worker", "-microservices", "-machine-learning",
    "-proxy", "-api", "-backend", "-frontend", "-app", "-cli", "-agent",
    "-daemon", "-service", "-hub", "-core", "-base", "-node", "-client",
]


# ── Auth helpers ──────────────────────────────────────────────────────────────

def _gh_headers() -> dict:
    t = os.getenv("GITHUB_TOKEN", "")
    return {"Authorization": f"token {t}"} if t else {}


def _gl_headers() -> dict:
    t = os.getenv("GITLAB_TOKEN", "")
    return {"PRIVATE-TOKEN": t} if t else {}


# ── Rate-limit aware HTTP (RISK-16) ───────────────────────────────────────────
#
# Unauthenticated Docker Hub allows roughly 100 pulls per 6 hours per IP, and
# the tag API is metered too. A 30-app homelab checking every 6 hours hits this
# routinely. Previously a 429 surfaced as a generic exception, every app landed
# in `error`, and the scheduler kept hammering the endpoint on the next run.
#
# This layer:
#   • recognises 429 / 401-with-rate-limit as a distinct, retryable condition
#   • honours Retry-After when the registry supplies it
#   • retries with exponential backoff inside a single check
#   • sets a per-registry cooldown so the remaining apps in the same scan fail
#     fast with a clear message instead of burning the rest of the quota

class RateLimited(RuntimeError):
    """Registry refused the request because a rate limit was hit."""
    def __init__(self, registry: str, retry_after: int | None = None):
        self.registry    = registry
        self.retry_after = retry_after
        when = f" Retry in ~{retry_after}s." if retry_after else ""
        super().__init__(
            f"{registry} rate limit reached.{when} "
            f"Add an API token to raise the quota."
        )


# registry name → unix timestamp until which we should not call it again
_COOLDOWN: dict[str, float] = {}
_RETRY_BACKOFF = (2, 6, 15)   # seconds between attempts within one check


def _cooldown_remaining(registry: str) -> int:
    return max(0, int(_COOLDOWN.get(registry, 0) - time.time()))


def _set_cooldown(registry: str, seconds: int) -> None:
    _COOLDOWN[registry] = max(_COOLDOWN.get(registry, 0), time.time() + seconds)
    log.warning("[RATELIMIT] %s cooling down for %ds", registry, seconds)


def _http_get(url: str, registry: str, headers: dict | None = None, timeout: int = 12):
    """
    GET with rate-limit detection, backoff and a per-registry cooldown.
    Raises RateLimited when the registry is throttling us.
    """
    remaining = _cooldown_remaining(registry)
    if remaining:
        raise RateLimited(registry, remaining)

    last_exc = None
    for attempt, pause in enumerate((0,) + _RETRY_BACKOFF):
        if pause:
            time.sleep(pause)
        try:
            r = requests.get(url, headers=headers or {}, timeout=timeout)
        except requests.RequestException as exc:
            last_exc = exc
            continue

        # Explicit throttling
        if r.status_code == 429 or (
            r.status_code == 401 and "rate" in (r.text or "").lower()[:400]
        ):
            retry_after = None
            for hdr in ("Retry-After", "retry-after"):
                if hdr in r.headers:
                    try:
                        retry_after = int(float(r.headers[hdr]))
                    except (TypeError, ValueError):
                        pass
                    break
            if attempt < len(_RETRY_BACKOFF):
                log.info("[RATELIMIT] %s returned %d — retrying (%d/%d)",
                         registry, r.status_code, attempt + 1, len(_RETRY_BACKOFF))
                continue
            cooldown = retry_after or 900          # default 15 min
            _set_cooldown(registry, cooldown)
            raise RateLimited(registry, cooldown)

        # Surface how much quota is left, when the registry tells us
        rem = r.headers.get("RateLimit-Remaining") or r.headers.get("ratelimit-remaining")
        if rem is not None:
            try:
                if int(str(rem).split(";")[0]) <= 5:
                    log.warning("[RATELIMIT] %s quota nearly exhausted (remaining=%s)",
                                registry, rem)
            except (TypeError, ValueError):
                pass

        r.raise_for_status()
        return r

    raise RuntimeError(f"{registry} unreachable: {last_exc}")


# ── Version comparison ────────────────────────────────────────────────────────

def _semver_key(tag: str) -> tuple:
    """
    Parse a tag into a tuple of ints for semver comparison.
    Strips leading 'v' and handles:
      - Plain semver:             "v2.5.6"       → (2, 5, 6)
      - Trailing floating suffix: "13.0-latest"  → (13, 0)
      - Channel-versioned tags:   "nightly-0.8.9.15" → (0, 8, 9, 15)
    """
    t = tag.lstrip("v").lower()
    # Strip leading channel keyword prefix (e.g. "nightly-0.8.9.15" → "0.8.9.15")
    for kw in _FLOAT_WORDS:
        m = re.match(r"^" + re.escape(kw) + r"[.\-_](\d.*)$", t)
        if m:
            t = m.group(1)
            break
    # Strip trailing floating suffix (e.g. "13.0-latest" → "13.0")
    m2 = re.match(r"^([\d.]+)[.-]([a-zA-Z]+)$", t)
    if m2 and m2.group(2) in _FLOAT_WORDS:
        t = m2.group(1)
    try:
        return tuple(int(x) for x in re.split(r"[.\-_]", t) if x.isdigit())
    except Exception:
        return (0,)


# Build-flavour suffixes. These identify a *build* of a version, not a
# different version, so they must be ignored when deciding newer/older.
# "1.27.3-rootless" is the same release as "1.27.3".
_BUILD_VARIANTS = frozenset({
    "alpine", "ubuntu", "debian", "slim", "rootless", "rootfs", "distroless",
    "buster", "bullseye", "bookworm", "trixie", "jammy", "focal", "noble",
    "amd64", "arm64", "armv7", "armhf", "arm32v7", "arm64v8", "x86", "x64",
    "fpm", "apache", "cli", "nginx", "standalone", "full", "lite", "core",
    "windowsservercore", "nanoserver", "jre", "jdk", "openjdk", "python",
})

# Pre-release markers. Unlike build flavours these DO affect ordering:
# at equal version numbers, a pre-release is OLDER than the plain release.
_PRERELEASE_MARKERS = ("rc", "alpha", "beta", "pre", "preview", "snapshot", "m")

_NUM_CORE_RE = re.compile(r"\d+(?:\.\d+)*")


def _tag_parts(tag: str):
    """
    Decompose a Docker tag into (channel, version_numbers, suffix).

      "nightly-0.9.1.7"  → ("nightly", (0, 9, 1, 7), "")
      "1.27.3-rootless"  → (None,      (1, 27, 3),   "rootless")
      "v1.3.0-ls123"     → (None,      (1, 3, 0),    "ls123")
      "1.0.0-rc2"        → (None,      (1, 0, 0),    "rc2")
      "latest"           → (None,      None,         "latest")

    Returning the numeric core separately is what lets us compare tags whose
    build flavours differ — previously any suffix made the comparison bail.
    """
    if not tag:
        return None, None, ""
    t = tag.strip().lstrip("vV").lower()

    # Leading channel word, e.g. "nightly-0.9.1.7"
    channel = None
    m = re.match(r"^([a-z]+)[.\-_](?=\d)", t)
    if m and m.group(1) in _FLOAT_WORDS:
        channel = m.group(1)
        t = t[m.end():]

    m2 = _NUM_CORE_RE.search(t)
    if not m2:
        return channel, None, t                    # no numeric part at all
    nums   = tuple(int(x) for x in m2.group(0).split("."))
    suffix = (t[:m2.start()] + " " + t[m2.end():]).strip(" -._")
    return channel, nums, suffix


def _is_prerelease(suffix: str) -> bool:
    s = (suffix or "").strip("-._ ")
    return any(re.match(rf"^{m}[\d.\-_]*$", s) for m in _PRERELEASE_MARKERS)


def _pad(a: tuple, b: tuple):
    n = max(len(a), len(b))
    return a + (0,) * (n - len(a)), b + (0,) * (n - len(b))


def _smart_gte(cur: str, lat: str):
    """
    True  → cur is at or ahead of lat (up-to-date)
    False → cur is behind lat          (outdated)
    None  → genuinely not comparable

    Handles:
      - Plain semver:            "1.25.5"  vs "1.27.3"
      - Build flavours:          "1.25.5"  vs "1.27.3-rootless"
      - Channel-versioned tags:  "nightly-0.9.0.10" vs "nightly-0.9.1.7"
      - Asymmetric channels:     "0.9.0.10" vs "nightly-0.9.1.7"
      - Pre-releases:            "1.0.0-rc2" vs "1.0.0"
      - Channel short codes:     "pr-4990" vs "pr-5218"

    Only returns None when neither side yields a version number to compare,
    because an "unknown" badge on an app that is visibly behind destroys
    confidence in the whole dashboard.
    """
    if not cur or not lat:
        return True
    _n = lambda s: s.lstrip("vV")
    nc, nl = _n(cur), _n(lat)
    if nc.lower() == nl.lower():
        return True

    c_chan, c_nums, c_sfx = _tag_parts(nc)
    l_chan, l_nums, l_sfx = _tag_parts(nl)

    # ── Both sides carry version numbers → compare them ──────────────────
    if c_nums and l_nums:
        a, b = _pad(c_nums, l_nums)
        if a != b:
            return a >= b

        # Same numbers. A build flavour (alpine/rootless/…) is the same
        # release, so treat as up-to-date. A pre-release is older than the
        # plain release of the same number.
        c_pre, l_pre = _is_prerelease(c_sfx), _is_prerelease(l_sfx)
        if c_pre and not l_pre:
            return False            # 1.0.0-rc2  <  1.0.0
        if l_pre and not c_pre:
            return True             # 1.0.0      >  1.0.0-rc2
        return True                 # same version, different build or equal

    # ── No numbers on either side: channel short codes, e.g. pr-4990 ─────
    mc = re.match(r"^(.*[a-zA-Z][.\-_]?)(\d+)$", nc)
    ml = re.match(r"^(.*[a-zA-Z][.\-_]?)(\d+)$", nl)
    if mc and ml and mc.group(1).lower() == ml.group(1).lower():
        return int(mc.group(2)) >= int(ml.group(2))

    return None


def _version_bump_type(old: str, new: str) -> str:
    try:
        o = tuple(int(x) for x in old.lstrip("v").split("."))
        n = tuple(int(x) for x in new.lstrip("v").split("."))
        if n[0] > o[0]:
            return "major"
        if len(n) > 1 and len(o) > 1 and n[1] > o[1]:
            return "minor"
        return "patch"
    except Exception:
        return "unknown"


# ── Tag classification helpers ────────────────────────────────────────────────

def _is_version_tag(tag: str) -> bool:
    """
    Returns True if the tag looks like a specific version number.

    Rules:
      - Bare floating keywords (nightly, latest, stable…) → False
      - Compound tags ENDING in a floating keyword (1.2-nightly, 13.0-latest) → False
      - Plain semver / date-version starting with a digit → True
      - Channel-versioned tags: floating keyword FOLLOWED BY a version number
        e.g. "nightly-0.8.9.15", "beta-1.2.3", "edge-20240101" → True
      - Channel-build short codes (pr-5229, rc1, v2-s6) → True
    """
    if not tag:
        return False

    t_lower = tag.lower()

    # Bare floating keyword
    if t_lower in _SKIP_TAGS:
        return False

    # Compound tag ENDING in a floating keyword → floating
    for kw in _SKIP_TAGS:
        if re.search(r"[.\-_]" + re.escape(kw) + r"$", t_lower):
            return False

    # Channel-versioned tag: starts with a floating keyword + separator + version digits
    for kw in _SKIP_TAGS:
        m = re.match(r"^" + re.escape(kw) + r"[.\-_](\d[\d.\-_a-zA-Z]*)$", t_lower)
        if m and re.search(r"\d", m.group(1)):
            return True

    t = tag.lstrip("v")
    # Plain semver or date-version: starts with digit
    if re.match(r"^\d", t):
        return True
    # Channel-build short codes: letter-prefix + digits (e.g. pr-5229, rc1)
    if re.match(r"^.*[a-zA-Z][.-]?\d+$", t) and re.search(r"\d", t):
        return True
    return False


def _extract_tag_prefix(image: str):
    """
    Return the floating keyword if the stored tag is a compound floating tag,
    in either direction:
      - keyword-first:  "nightly-0.8.9.15" → "nightly"
      - version-first:  "13.0-latest"       → "latest"
    Returns None for plain versions or bare floating words.
    """
    if ":" not in image:
        return None
    tag = image.split(":", 1)[1]
    for keyword in _SKIP_TAGS:
        if re.match(r"^" + re.escape(keyword) + r"[.-](\d[\d.]*)$", tag):
            return keyword          # keyword-first: "nightly-0.8.9.15"
        if re.match(r"^(\d[\d.]*)[.-]" + re.escape(keyword) + r"$", tag):
            return keyword          # version-first: "13.0-latest"
    return None


def _extract_version_series(image: str):
    """
    For version-first compound tags like "13.0-latest", extract the version
    series prefix ("13.0") so we can find the newest tag in that series.
    Returns None for keyword-first or plain tags.
    """
    if ":" not in image:
        return None
    tag = image.split(":", 1)[1]
    for keyword in _SKIP_TAGS:
        m = re.match(r"^(\d[\d.]*)[.-]" + re.escape(keyword) + r"$", tag)
        if m:
            return m.group(1)       # e.g. "13.0"
    return None


def _extract_channel_prefix(tag: str):
    """
    Detect channel-build style tags like "v2-s6", "v2-s12", "2.1-ls45", "pr-4990".
    Returns (prefix, build_num) e.g. ("v2-s", 6) for "v2-s6".
    Returns (None, None) for plain versions, semver, or bare floating words.
    """
    if tag in _SKIP_TAGS:
        return None, None
    m = re.match(r"^(.*[a-zA-Z][.-]?)([0-9]+)$", tag)
    if m:
        prefix, num = m.group(1), int(m.group(2))
        if len(prefix) >= 2 and re.search(r"[a-zA-Z]", prefix):
            return prefix, num
    return None, None


# ── Registry fetchers ─────────────────────────────────────────────────────────

def fetch_dockerhub_latest(
    image: str,
    tag_prefix=None,
    channel_tag=None,
    version_series=None,
):
    """
    Fetch the latest tag from Docker Hub.

    tag_prefix:     if set (e.g. "nightly"), only consider tags starting with
                    "nightly-" and return the one with the highest version suffix.
    channel_tag:    full tag string for OS-suffix and channel-build detection.
    version_series: for version-first compound tags, the version series prefix.
    """
    parts  = image.split("/")
    ns, repo = ("library", parts[0]) if len(parts) == 1 else (parts[0], "/".join(parts[1:]))

    def _fetch_all_tags(page_size=100, ordering="name"):
        url = f"{DOCKERHUB_API}/{ns}/{repo}/tags/?page_size={page_size}&ordering={ordering}"
        r   = _http_get(url, "Docker Hub")
        return [t["name"] for t in r.json().get("results", [])]

    if tag_prefix:
        all_tags   = _fetch_all_tags(100)
        prefix_re  = re.compile(r"^" + re.escape(tag_prefix) + r"[.-](\d[\d.]*)$")
        matched    = [(t, m.group(1)) for t in all_tags if (m := prefix_re.match(t))]
        if matched:
            matched.sort(key=lambda x: _semver_key(x[1]), reverse=True)
            return matched[0][0], "dockerhub"
        if tag_prefix in all_tags:
            return tag_prefix, "dockerhub"
        all_tags_plain = [t for t in all_tags if t not in _SKIP_TAGS and _VERSION_RE.match(t)]
        ver = sorted(all_tags_plain, key=_semver_key, reverse=True)[0] if all_tags_plain else None
        return ver, "dockerhub"

    # OS/distro-suffix compound tags (e.g. "latest-ubuntu18.04", "1.2-alpine")
    if channel_tag:
        os_m = _OS_SUFFIX_RE.search(channel_tag)
        if os_m:
            os_suffix   = os_m.group(0)
            all_tags    = _fetch_all_tags(100)
            suffix_tags = [t for t in all_tags if t.endswith(os_suffix)]
            versioned   = []
            for t in suffix_tags:
                prefix = t[:-len(os_suffix)]
                if _VERSION_RE.match(prefix):
                    versioned.append((t, prefix))
            if versioned:
                versioned.sort(key=lambda x: _semver_key(x[1]), reverse=True)
                return versioned[0][0], "dockerhub"
            if channel_tag in all_tags:
                return channel_tag, "dockerhub"

    # Version-series tags (e.g. "13.0-latest" → find newest "13.0.x")
    if version_series:
        all_tags    = _fetch_all_tags(100)
        series_re   = re.compile(r"^" + re.escape(version_series) + r"\.([0-9][0-9.]*)$")
        series_matched = [(t, m.group(1)) for t in all_tags if (m := series_re.match(t))]
        if series_matched:
            series_matched.sort(key=lambda x: _semver_key(x[1]), reverse=True)
            return series_matched[0][0], "dockerhub"
        if channel_tag and channel_tag in all_tags:
            return channel_tag, "dockerhub"

    # Channel-build tag detection (e.g. "v2-s6", "2.1-ls45")
    if channel_tag:
        ch_prefix, _ = _extract_channel_prefix(channel_tag)
        if ch_prefix:
            all_tags = _fetch_all_tags(100, ordering="last_updated")
            ch_re    = re.compile(r"^" + re.escape(ch_prefix) + r"([0-9]+)$")
            ch_matched = [(t, int(m.group(1))) for t in all_tags if (m := ch_re.match(t))]
            if not ch_matched:
                all_tags2  = _fetch_all_tags(100, ordering="name")
                ch_matched = [(t, int(m.group(1))) for t in all_tags2 if (m := ch_re.match(t))]
            if ch_matched:
                ch_matched.sort(key=lambda x: x[1], reverse=True)
                return ch_matched[0][0], "dockerhub"
            if channel_tag in all_tags:
                return channel_tag, "dockerhub"

    # Default: semver-sort recently-pushed tags
    tags  = _fetch_all_tags(50, ordering="last_updated")
    vtags = [t for t in tags if t not in _SKIP_TAGS and _VERSION_RE.match(t)]
    ver   = _pick_best_tag(vtags, channel_tag)
    return ver, "dockerhub"


def _pick_best_tag(candidates: list[str], current_tag: str | None = None) -> str | None:
    """
    Choose the newest tag, preferring the build flavour the user already tracks.

    Without this, an app on plain "1.25.5" could be told its latest is
    "1.27.3-rootless" — a different build of the image. The version is right
    but the tag is one the user is not running, which is confusing and makes
    the suggested update wrong.

    If nothing matches the tracked flavour we fall back to the whole list, so
    a genuinely newer release is never hidden.
    """
    if not candidates:
        return None

    want_variant = ""
    if current_tag:
        _, _, want_variant = _tag_parts(current_tag)
        if _is_prerelease(want_variant):
            want_variant = ""          # don't pin the user to an rc forever

    if want_variant:
        same = [t for t in candidates if _tag_parts(t)[2] == want_variant]
        if same:
            return sorted(same, key=_semver_key, reverse=True)[0]
    else:
        # Tracking a plain version → prefer plain tags over flavoured ones.
        plain = [t for t in candidates if not _tag_parts(t)[2]]
        if plain:
            return sorted(plain, key=_semver_key, reverse=True)[0]

    return sorted(candidates, key=_semver_key, reverse=True)[0]


def fetch_github_latest(owner: str, repo: str):
    url = f"{GITHUB_API}/repos/{owner}/{repo}/releases/latest"
    r   = _http_get(url, "GitHub", headers=_gh_headers())
    r.raise_for_status()
    ver = r.json().get("tag_name", "").lstrip("v") or None
    return ver, "github"


def fetch_github_latest_smart(owner: str, repo_image: str):
    """
    Try to find the GitHub release for a ghcr.io image.
    The image repo name (e.g. 'immich-server') often differs from the
    actual GitHub repo name (e.g. 'immich'). Tries multiple candidates.
    """
    candidates = [repo_image]
    for suffix in _GHCR_REPO_SUFFIXES:
        if repo_image.endswith(suffix):
            base = repo_image[:-len(suffix)]
            if base and base not in candidates:
                candidates.append(base)
    owner_as_repo = owner.removesuffix("-app").removesuffix("-org").removesuffix("-project")
    if owner_as_repo not in candidates:
        candidates.append(owner_as_repo)
    if owner not in candidates:
        candidates.append(owner)

    last_exc = None
    for candidate in candidates:
        try:
            ver, ch = fetch_github_latest(owner, candidate)
            if ver:
                return ver, ch
        except Exception as e:
            last_exc = e
            continue
    if last_exc:
        raise last_exc
    return None, "github"


def fetch_gitlab_latest(host: str, namespace: str, project: str):
    encoded = f"{namespace}%2F{project}"
    url     = f"https://{host}/api/v4/projects/{encoded}/releases?per_page=1"
    r       = _http_get(url, "GitLab", headers=_gl_headers())
    r.raise_for_status()
    releases = r.json()
    if releases:
        ver = releases[0].get("tag_name", "").lstrip("v") or None
        return ver, "gitlab"
    return None, "gitlab"


def fetch_gitea_latest(host: str, owner: str, repo: str):
    """Query Gitea/Forgejo Releases API. Works with gitea.com, codeberg.org, any self-hosted."""
    url     = f"https://{host}/api/v1/repos/{owner}/{repo}/releases?limit=1&pre-release=false"
    token   = os.getenv("GITEA_TOKEN", "")
    headers = {"Authorization": f"token {token}"} if token else {}
    r       = _http_get(url, "Gitea", headers=headers)
    r.raise_for_status()
    releases = r.json()
    if releases:
        ver = releases[0].get("tag_name", "").lstrip("v") or None
        return ver, "gitea"
    return None, "gitea"


def fetch_quay_latest(namespace: str, repo: str, tag_prefix=None):
    """Query Quay.io tag list, with optional tag_prefix support."""
    url  = f"{QUAY_API}/{namespace}/{repo}/tag/?limit=100&onlyActiveTags=true"
    r    = _http_get(url, "Quay.io")
    r.raise_for_status()
    tags = [t["name"] for t in r.json().get("tags", [])]
    if tag_prefix:
        prefix_re = re.compile(r"^" + re.escape(tag_prefix) + r"[-.](\d[\d.]*)$")
        matched   = [(t, m.group(1)) for t in tags if (m := prefix_re.match(t))]
        if matched:
            matched.sort(key=lambda x: _semver_key(x[1]), reverse=True)
            return matched[0][0], "quay"
        return None, "quay"
    vtags = [t for t in tags if t not in _SKIP_TAGS and _VERSION_RE.match(t)]
    ver   = sorted(vtags, key=_semver_key, reverse=True)[0] if vtags else None
    return ver, "quay"


# ── Registry router ───────────────────────────────────────────────────────────

def resolve_latest_version(image: str, version_hint=None):
    """
    Route to the right registry channel based on the image prefix.
    Returns (version | None, channel_string).
    """
    plain          = image.split(":")[0]
    tag_prefix     = _extract_tag_prefix(image)
    version_series = _extract_version_series(image)
    if not tag_prefix and version_hint:
        _img_with_tag  = plain + ":" + version_hint
        tag_prefix     = _extract_tag_prefix(_img_with_tag)
        version_series = _extract_version_series(_img_with_tag)

    # GitHub Container Registry
    if plain.startswith("ghcr.io/"):
        path  = plain.removeprefix("ghcr.io/")
        parts = path.split("/")
        if len(parts) >= 2:
            try:
                ver, ch = fetch_github_latest_smart(parts[0], parts[1])
                if ver:
                    return ver, ch
            except Exception:
                pass
        try:
            return fetch_dockerhub_latest(path, tag_prefix=tag_prefix, channel_tag=version_hint)
        except Exception:
            return None, "unknown"

    # LinuxServer (lscr.io)
    if plain.startswith("lscr.io/"):
        path = plain.removeprefix("lscr.io/")
        try:
            ver, _ = fetch_dockerhub_latest(
                path, tag_prefix=tag_prefix,
                channel_tag=version_hint, version_series=version_series,
            )
            return ver, "lscr"
        except Exception:
            return None, "unknown"

    # GitLab Container Registry
    if plain.startswith("registry.gitlab.com/"):
        path  = plain.removeprefix("registry.gitlab.com/")
        parts = path.split("/")
        if len(parts) >= 2:
            try:
                return fetch_gitlab_latest("gitlab.com", parts[0], parts[1])
            except Exception:
                pass
        return None, "unknown"

    # Quay.io
    if plain.startswith("quay.io/"):
        path  = plain.removeprefix("quay.io/")
        parts = path.split("/")
        if len(parts) >= 2:
            try:
                return fetch_quay_latest(parts[0], parts[1], tag_prefix=tag_prefix)
            except Exception:
                return None, "unknown"

    # Gitea / Forgejo / Codeberg
    parts = plain.split("/")
    if len(parts) >= 3:
        host = parts[0]
        if any(h in host for h in ("gitea", "forgejo", "codeberg")):
            try:
                return fetch_gitea_latest(host, parts[1], parts[2])
            except Exception:
                return None, "unknown"

    # Default: Docker Hub
    try:
        return fetch_dockerhub_latest(
            plain,
            tag_prefix=tag_prefix,
            channel_tag=version_hint,
            version_series=version_series,
        )
    except Exception:
        return None, "unknown"


# ── Per-app check worker ──────────────────────────────────────────────────────

def check_one(app_id: int, flask_app) -> dict | None:
    """
    Check a single app for version updates.

    Previously _check_one() in scheduler.py (private). Now public so routes/apps.py
    can call it directly without importing a private scheduler function.

    Returns a result dict:
      {"id": int, "ok": bool, "notify": bool, ...}  on success
      {"id": int, "ok": False}                        on registry error
      None                                            if app_id not found
    """
    from models import TrackedApp, db
    from services.notifications import should_notify

    with flask_app.app_context():
        entry = db.session.get(TrackedApp, app_id)
        if not entry:
            return None

        now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

        try:
            latest, channel = resolve_latest_version(entry.image, version_hint=entry.version)
        except RateLimited as exc:
            # A rate limit says nothing about the app — it means we could not
            # look. Keep the previously known version and channel so the card
            # does not flip to a misleading error state, and leave the status
            # as-is rather than overwriting good data with noise.
            entry.last_error      = str(exc)
            entry.last_checked_at = now_str
            db.session.commit()
            log.warning("[RATELIMIT] Skipped %s: %s", entry.image, exc)
            return {"id": app_id, "ok": False, "rate_limited": True}
        except Exception as exc:
            entry.status            = "error"
            entry.last_error        = str(exc)
            entry.last_checked_at   = now_str
            entry.detection_channel = "unknown"
            db.session.commit()
            log.warning("Check failed for %s: %s", entry.image, exc)
            return {"id": app_id, "ok": False}

        prev_status = entry.status
        prev_latest = entry.latest_version
        bump        = _version_bump_type(entry.version, latest) if latest else "unknown"

        entry.last_checked_at   = now_str
        entry.last_error        = None
        entry.detection_channel = channel

        _norm     = lambda s: s.lstrip("v") if s else s
        _ver_norm = _norm(entry.version) if entry.version else ""

        _is_floating = not _is_version_tag(_ver_norm)

        if _is_floating:
            entry.status = "pinned"
            if not latest:
                latest = entry.version
            entry.latest_version        = latest
            entry.last_successful_check = now_str

        elif latest or (entry.version and entry.version not in _SKIP_TAGS):
            if not latest:
                latest = entry.version
            entry.latest_version        = latest
            entry.last_successful_check = now_str
            if _norm(entry.version) == _norm(latest):
                entry.status = "up-to-date"
            else:
                cmp = _smart_gte(_norm(entry.version), _norm(latest))
                if cmp is None:
                    entry.status = "unknown"
                elif cmp:
                    entry.status = "up-to-date"
                else:
                    entry.status = "outdated"
        else:
            entry.status = "unknown"

        if latest and latest != prev_latest:
            try:
                history = json.loads(entry.version_history or "[]")
            except Exception:
                history = []
            history.insert(0, {"version": latest, "detected_at": now_str, "bump_type": bump})
            entry.version_history = json.dumps(history[:MAX_HISTORY])

        db.session.commit()

        return {
            "id":          app_id,
            "ok":          True,
            "name":        entry.name,
            "image":       entry.image,
            "version":     entry.version,
            "latest":      latest,
            "prev_status": prev_status,
            "new_status":  entry.status,
            "bump_type":   bump,
            "channel":     channel,
            "notify": (
                entry.status == "outdated"
                and prev_status != "outdated"
                and should_notify(entry, bump)
            ),
        }
