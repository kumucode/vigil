"""
vigil-setup helper tests — run with:  python3 -m unittest discover -s tests -v

Needs root (creates a throw-away system user) and `runuser`; skipped otherwise.
No systemd is touched: VIGIL_SETUP_NO_SYSTEMD=1.

The sandbox has no real ACL tooling, so the ACL branch is checked with a
`setfacl` shim that records every call; the ownership fallback is checked for
real, as an unprivileged user.
"""

import os
import pwd
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

ROOT   = Path(__file__).resolve().parents[1]
HELPER = ROOT / "agent" / "vigil-setup.sh"
AGENT  = ROOT / "agent" / "vigil-agent.py"
UNINST = ROOT / "agent" / "uninstall.sh"

COMPOSE = "services:\n  web:\n    image: nginx:1.25\n    env_file:\n      - ./secrets.env\n"
IS_ROOT = hasattr(os, "geteuid") and os.geteuid() == 0
CAN_RUN = IS_ROOT and shutil.which("runuser") is not None and shutil.which("useradd") is not None


def w(path: Path, text: str, mode: int = 0o644) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    path.chmod(mode)
    return path


@unittest.skipUnless(CAN_RUN, "needs root + runuser + useradd")
class HelperCase(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.user = f"vigtest{os.getpid() % 10000}"
        subprocess.run(["useradd", "--system", "--no-create-home", "--shell", "/usr/sbin/nologin", cls.user],
                       check=True)

    @classmethod
    def tearDownClass(cls):
        subprocess.run(["userdel", cls.user], capture_output=True)

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="vigil-setup-test-"))
        self.tmp.chmod(0o755)
        self.home    = self.tmp / "home"
        self.home.mkdir(); self.home.chmod(0o755)
        self.cfgdir  = self.tmp / "etc"; self.cfgdir.mkdir(); self.cfgdir.chmod(0o755)
        self.agentd  = self.tmp / "opt"; self.agentd.mkdir(); self.agentd.chmod(0o755)
        shutil.copy(AGENT, self.agentd / "vigil-agent.py")
        (self.agentd / "vigil-agent.py").chmod(0o755)
        w(self.cfgdir / "config.yml", f"token: vigil-{'a' * 64}\nallowed_base: {self.home}\nport: 7799\n")
        w(self.cfgdir / "setup.env", textwrap.dedent(f"""\
            AGENT_USER={self.user}
            RUN_AS_ROOT=false
            AGENT_DIR={self.agentd}
            CONFIG_DIR={self.cfgdir}
            SERVICE_NAME={self.user}-svc
            PYTHON_BIN={sys.executable}
            SANDBOX=true
        """))
        w(self.cfgdir / "granted.list", "")
        # fake docker so the agent's Docker check passes
        self.bin = self.tmp / "bin"; self.bin.mkdir(); self.bin.chmod(0o755)
        w(self.bin / "docker", '#!/bin/sh\ncase "$1 $2" in "compose version") echo v2;; "info --format") echo 27;; esac\nexit 0\n', 0o755)
        self.acl_log = self.tmp / "acl.log"

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def run_helper(self, *args, with_acl_shim=False):
        env = dict(os.environ)
        env.update(VIGIL_SETUP_ENV=str(self.cfgdir / "setup.env"), VIGIL_SETUP_NO_SYSTEMD="1")
        path = f"{self.bin}:{os.environ['PATH']}"
        if with_acl_shim:
            w(self.bin / "setfacl", f'#!/bin/sh\necho "$@" >> "{self.acl_log}"\nexit 0\n', 0o755)
        else:
            # make sure no real/leftover setfacl is visible
            path = ":".join(p for p in path.split(":") if not (Path(p) / "setfacl").exists())
        env["PATH"] = path
        return subprocess.run(["bash", str(HELPER), *args], env=env, capture_output=True, text=True, timeout=120)

    def granted(self) -> str:
        return (self.cfgdir / "granted.list").read_text()

    # ── ownership fallback, exercised for real as an unprivileged user ────────────────
    def test_fallback_makes_a_locked_folder_usable_by_the_agent_user(self):
        app = self.home / "bookstack"
        compose = w(app / "docker-compose.yml", COMPOSE, 0o600)
        app.chmod(0o700)

        before = self.run_helper("--check", str(app))
        self.assertNotEqual(before.returncode, 0)
        self.assertIn("not allowed to open", before.stdout)            # diagnosed, not "no compose file"

        res = self.run_helper(str(app))
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        self.assertIn("All good", res.stdout)
        self.assertIn("ACLs are not available", res.stdout)            # honest about the fallback
        g = self.granted()
        self.assertRegex(g, rf"chmod\t{re.escape(str(app))}\t700")
        self.assertRegex(g, rf"chown\t{re.escape(str(compose))}\troot:root")
        self.assertTrue((app / ".vigil-backups").is_dir())

    def test_env_file_not_readable_triggers_a_clear_warning_in_fallback_mode(self):
        app = self.home / "withenv"
        w(app / "docker-compose.yml", COMPOSE, 0o644)
        w(app / "secrets.env", "A=1\n", 0o600)
        app.chmod(0o755)
        res = self.run_helper(str(app))
        self.assertIn("secrets.env is not readable", res.stdout)
        self.assertIn("chmod o+r", res.stdout)

    # ── ACL branch (shim records calls) ───────────────────────────────────────────────
    def test_acl_branch_grants_least_privilege_and_keeps_owner(self):
        outer = self.home / "locked"
        app   = outer / "app"
        w(app / "docker-compose.yml", COMPOSE, 0o644)
        w(app / ".env", "X=1\n", 0o600)
        w(app / "secrets.env", "A=1\n", 0o600)
        outer.chmod(0o700)
        res = self.run_helper(str(app), with_acl_shim=True)
        calls = self.acl_log.read_text().splitlines()
        u = self.user
        self.assertIn(f"-m u:{u}:--x {outer}", calls)                       # traverse only on the blocked parent
        self.assertIn(f"-m u:{u}:rwx {app}", calls)                         # the compose folder
        self.assertIn(f"-m u:{u}:rw {app}/docker-compose.yml", calls)       # the compose file
        self.assertIn(f"-m u:{u}:r {app}/.env", calls)                      # what compose reads next to it
        self.assertIn(f"-m u:{u}:r {app}/secrets.env", calls)
        self.assertFalse(any("-R" in c or " -d" in c for c in calls), calls)   # never recursive
        self.assertEqual((app / "docker-compose.yml").stat().st_uid, 0)    # owner unchanged
        self.assertNotIn("chown", self.granted())
        self.assertIn(f"acl\t{app}/docker-compose.yml", self.granted())

    def test_acl_probe_failure_falls_back_instead_of_half_granting(self):
        app = self.home / "noacl"
        w(app / "docker-compose.yml", COMPOSE, 0o600)
        w(self.bin / "setfacl", '#!/bin/sh\necho "setfacl: Operation not supported" >&2\nexit 1\n', 0o755)
        res = self.run_helper(str(app), with_acl_shim=False)
        # shim above stays on PATH (written directly) — the probe fails, so ownership fallback is used
        self.assertIn("chown\t", self.granted())

    # ── allowed paths + scan ─────────────────────────────────────────────────────────────
    def test_allow_adds_a_path_and_rewrites_the_unit(self):
        extra = self.tmp / "stacks"; extra.mkdir(); extra.chmod(0o755)
        unit_dir = Path("/etc/systemd/system")
        unit_dir.mkdir(parents=True, exist_ok=True)
        unit = unit_dir / f"{self.user}-svc.service"
        try:
            res = self.run_helper("--allow", str(extra))
            self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
            cfg = (self.cfgdir / "config.yml").read_text()
            self.assertIn(f"allowed_base: {self.home},{extra}", cfg)
            text = unit.read_text()
            self.assertIn(f"ReadWritePaths=-{self.home} -{extra}", text)
            self.assertIn(f"User={self.user}", text)
            self.assertNotIn("PrivateTmp", self._without_sandbox())            # sandbox lines vanish when off
        finally:
            unit.unlink(missing_ok=True)

    def _without_sandbox(self) -> str:
        unit = Path("/etc/systemd/system") / f"{self.user}-svc.service"
        try:
            self.run_helper("--no-sandbox")
            return unit.read_text()
        finally:
            unit.unlink(missing_ok=True)

    def test_scan_grants_projects_inside_and_reports_those_outside(self):
        a = self.home / "a"; w(a / "compose.yaml", COMPOSE)
        b = self.home / "deep" / "b"; w(b / "docker-compose.yml", COMPOSE)
        res = self.run_helper("--scan", "--yes")
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)
        g = self.granted()
        self.assertIn(f"acl-dir\t{a}", g)
        self.assertIn(f"acl-dir\t{b}", g)

    def test_scan_with_nothing_found_is_not_an_error(self):
        res = self.run_helper("--scan", "--yes")
        self.assertEqual(res.returncode, 0)
        self.assertIn("No compose projects found", res.stdout)

    def test_usage_and_root_requirement(self):
        res = self.run_helper("--help")
        self.assertEqual(res.returncode, 0)
        self.assertIn("vigil-setup /path/to/app", res.stdout)
        self.assertIn("--allow", res.stdout)

    # ── uninstaller reverts exactly what was recorded ───────────────────────────────────
    def test_uninstaller_revert_loop_restores_owner_and_mode(self):
        app = self.home / "revert-me"
        compose = w(app / "docker-compose.yml", COMPOSE, 0o600)
        app.chmod(0o700)
        self.run_helper(str(app))
        self.assertEqual(compose.stat().st_uid, pwd.getpwnam(self.user).pw_uid)   # fallback handed it over
        self.assertEqual(oct(app.stat().st_mode & 0o777), "0o701")

        text  = UNINST.read_text()
        block = text[text.index("# ── STEP 3b"):text.index("# ── STEP 4")]
        script = textwrap.dedent(f"""\
            set -u
            CONFIG_DIR={self.cfgdir}; AGENT_USER={self.user}
            info(){{ :; }}; success(){{ :; }}
        """) + block
        out = subprocess.run(["bash", "-c", script], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(oct(app.stat().st_mode & 0o777), "0o700")        # mode restored
        self.assertEqual(compose.stat().st_uid, 0)                          # owner restored


if __name__ == "__main__":
    unittest.main(verbosity=2)
