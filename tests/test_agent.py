"""
Agent + client tests (stdlib only — run with:  python3 -m unittest discover -s tests -v).

Covers the real failure that motivated them: a user's folder has no compose
file (or the agent cannot enter it) and Vigil used to report
"Agent endpoint not found (/read) — is this a compatible Vigil agent?".

Permission-sensitive cases run the agent CLI as an unprivileged user and are
skipped when the tests are not started as root (or `setpriv` is missing).
"""

import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import textwrap
import threading
import types
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT       = Path(__file__).resolve().parents[1]
AGENT_SRC  = ROOT / "agent" / "vigil-agent.py"
BACKEND    = ROOT / "backend"
TOKEN      = "vigil-" + "a" * 64
COMPOSE    = "services:\n  web:\n    image: nginx:1.25\n"

IS_ROOT    = hasattr(os, "geteuid") and os.geteuid() == 0
HAS_SETPRIV = shutil.which("setpriv") is not None


def _write(path: Path, text: str, mode: int = 0o644) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    path.chmod(mode)
    return path


class Sandbox:
    """A temp tree with an allowed base, a fake `docker`, and a config file."""

    def __init__(self):
        self.tmp   = Path(tempfile.mkdtemp(prefix="vigil-test-"))
        self.tmp.chmod(0o755)
        self.base  = self.tmp / "home"
        self.base.mkdir()
        self.base.chmod(0o755)
        self.bin   = self.tmp / "bin"
        self.bin.mkdir()
        self.log   = self.tmp / "docker-calls.log"
        self.cfg   = _write(self.tmp / "config.yml",
                            f"token: {TOKEN}\nallowed_base: {self.base}\nport: 7799\n")
        self.agent = self.tmp / "vigil-agent.py"
        shutil.copy(AGENT_SRC, self.agent)
        self.agent.chmod(0o755)
        self.fake_docker(fail_up=False)

    def fake_docker(self, fail_up: bool, stderr: str = "boom"):
        script = textwrap.dedent(f"""\
            #!/bin/sh
            echo "$@" >> "{self.log}"
            case "$1 $2" in
              "compose version") echo "Docker Compose version v2.99"; exit 0;;
              "info --format")   echo "27.0"; exit 0;;
              "compose -f")      {'echo "' + stderr + '" >&2; exit 1' if fail_up else 'echo started; exit 0'};;
            esac
            exit 0
        """)
        _write(self.bin / "docker", script, 0o755)

    def env(self):
        e = dict(os.environ)
        e["VIGIL_CONFIG"] = str(self.cfg)
        e["PATH"] = f"{self.bin}:{e.get('PATH', '')}"
        return e

    def cli_check(self, path, as_nobody=False):
        cmd = [sys.executable, "-I", str(self.agent), "--check", str(path)]
        if as_nobody:
            cmd = ["setpriv", "--reuid=65534", "--regid=65534", "--clear-groups"] + cmd
        out = subprocess.run(cmd, env=self.env(), capture_output=True, text=True, timeout=60)
        return out

    def cleanup(self):
        shutil.rmtree(self.tmp, ignore_errors=True)


def load_agent(sb: Sandbox):
    os.environ["VIGIL_CONFIG"] = str(sb.cfg)
    os.environ["PATH"] = f"{sb.bin}:{os.environ.get('PATH', '').replace(str(sb.bin) + ':', '')}"
    spec = importlib.util.spec_from_file_location("vigil_agent_under_test", AGENT_SRC)
    mod  = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_client():
    """Import services.agent_client with the ORM / CA modules stubbed out."""
    models = types.ModuleType("models")
    models.Host = type("Host", (), {})
    sys.modules["models"] = models
    sys.path.insert(0, str(BACKEND))
    spec = importlib.util.spec_from_file_location("agent_client_under_test",
                                                  BACKEND / "services" / "agent_client.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class LiveAgentCase(unittest.TestCase):
    """Starts a real agent HTTP server and talks to it with the real backend client."""

    @classmethod
    def setUpClass(cls):
        cls.sb     = Sandbox()
        cls.agent  = load_agent(cls.sb)
        cls.client = load_client()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), cls.agent.AgentHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        host = types.SimpleNamespace(ip="127.0.0.1", port=cls.server.server_address[1],
                                     tls_enabled=False, id=1, name="Bookstak")
        cls.host = host

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.sb.cleanup()

    def req(self, path, payload):
        return self.client.agent_request(self.host, path, TOKEN, payload)

    # ── the reported bug ──────────────────────────────────────────────────────
    def test_missing_compose_is_not_reported_as_missing_endpoint(self):
        data = self.sb.base / "data-only"           # app DATA folder (the /config volume)
        data.mkdir()
        with self.assertRaises(self.client.AgentError) as cm:
            self.req("/read", {"path": str(data)})
        e = cm.exception
        self.assertEqual(e.code, "no_compose_file")
        self.assertEqual(e.status, 404)
        self.assertNotIn("endpoint not found", str(e).lower())
        self.assertNotIn("compatible vigil agent", str(e).lower())
        self.assertIn("CONTAINS the compose file", str(e))

    def test_candidates_found_via_mount_and_similar_name(self):
        data  = self.sb.base / "boockstack"
        data.mkdir()
        stack = self.sb.base / "stacks" / "bookstack"
        _write(stack / "docker-compose.yml",
               f"services:\n  bookstack:\n    image: lscr.io/linuxserver/bookstack:1\n"
               f"    volumes:\n      - {data}:/config\n")
        with self.assertRaises(self.client.AgentError) as cm:
            self.req("/read", {"path": str(data)})
        cands = cm.exception.details["candidates"]
        self.assertEqual(cands[0]["path"], str(stack))
        self.assertEqual(cands[0]["reason"], "its compose file mounts this folder")
        self.assertIn(str(stack), str(cm.exception))      # shown in the plain message too

    def test_typo_folder_suggests_similar(self):
        good = self.sb.base / "wikijs"
        _write(good / "compose.yaml", COMPOSE)
        with self.assertRaises(self.client.AgentError) as cm:
            self.req("/read", {"path": str(self.sb.base / "wikijz")})
        self.assertEqual(cm.exception.code, "dir_not_found")
        self.assertIn(str(good), str(cm.exception))

    def test_path_not_allowed_is_not_a_token_error(self):
        with self.assertRaises(self.client.AgentError) as cm:
            self.req("/read", {"path": "/etc"})
        self.assertEqual(cm.exception.code, "path_not_allowed")
        self.assertNotIn("token", str(cm.exception).lower())
        self.assertIn("vigil-setup --allow", str(cm.exception))

    def test_wrong_token_is_a_token_error(self):
        with self.assertRaises(self.client.AgentError) as cm:
            self.client.agent_request(self.host, "/read", "vigil-" + "b" * 64, {"path": str(self.sb.base)})
        self.assertEqual(cm.exception.code, "bad_token")

    # ── supported layouts ───────────────────────────────────────────────────────
    def test_compose_yaml_and_file_path_are_accepted(self):
        d = self.sb.base / "modern"
        _write(d / "compose.yaml", COMPOSE)
        self.assertEqual(self.req("/read", {"path": str(d)})["content"], COMPOSE)
        self.assertEqual(self.req("/read", {"path": str(d / "compose.yaml")})["content"], COMPOSE)

    def test_legacy_name_still_wins(self):
        d = self.sb.base / "both"
        _write(d / "docker-compose.yml", "services:\n  a:\n    image: a:1\n")
        _write(d / "compose.yaml", "services:\n  b:\n    image: b:1\n")
        self.assertIn("image: a:1", self.req("/read", {"path": str(d)})["content"])

    # ── write / restore / revert ───────────────────────────────────────────────────
    def test_write_backup_and_docker_f_flag(self):
        d = self.sb.base / "app-w"
        f = _write(d / "docker-compose.yml", COMPOSE)
        new = COMPOSE.replace("1.25", "1.27")
        res = self.req("/write", {"path": str(d), "content": new, "service_name": "web"})
        self.assertEqual(res["status"], "ok")
        self.assertEqual(f.read_text(), new)
        self.assertTrue(Path(res["backup_path"]).read_text() == COMPOSE)
        calls = self.sb.log.read_text()
        self.assertIn(f"compose -f {f} up -d --no-deps web", calls)

    def test_failed_restart_restores_file_and_classifies(self):
        d = self.sb.base / "app-f"
        f = _write(d / "docker-compose.yml", COMPOSE)
        self.sb.fake_docker(fail_up=True, stderr="pull access denied for nginx")
        self.agent._docker_cache.update(at=0.0, val=None)
        try:
            with self.assertRaises(self.client.AgentError) as cm:
                self.req("/write", {"path": str(d), "content": COMPOSE.replace("1.25", "9"),
                                    "service_name": "web"})
        finally:
            self.sb.fake_docker(fail_up=False)
        self.assertEqual(cm.exception.code, "compose_failed")
        self.assertIn("pull access denied", str(cm.exception))
        self.assertEqual(f.read_text(), COMPOSE)           # restored

    def test_user_facing_explanations(self):
        """update_executor shows these — they must never misdiagnose (the old code matched the bare word 'docker')."""
        c = self.client
        host  = types.SimpleNamespace(name="Bookstak", ip="10.0.0.5", port=7777)
        entry = types.SimpleNamespace(name="BookStack", install_path="/home/boockstack")
        # a compose failure that merely MENTIONS docker is not a docker-permission problem
        e = c.AgentError("docker compose failed (exit 1): pull access denied", code="compose_failed")
        msg = c.explain_write_error(e, host)
        self.assertNotIn("usermod", msg)
        self.assertIn("pull access denied", msg)
        # the agent's own explanation survives, with the install path and the fix
        e = c.AgentError("No compose file in '/home/boockstack'.", code="no_compose_file", fix="Set the install path")
        msg = c.explain_read_error(e, host, entry)
        self.assertIn("/home/boockstack", msg)
        self.assertIn("Fix: Set the install path", msg)
        self.assertNotIn("endpoint", msg.lower())
        self.assertNotIn("token", msg.lower())
        # a real token problem is still reported as one
        self.assertIn("token", c.explain_read_error(c.AgentError("x", code="bad_token"), host, entry).lower())
        # plain RuntimeErrors (older code paths) still work
        self.assertIn("boom", c.explain_read_error(RuntimeError("boom"), host, entry))
        self.assertIn("timed out", c.explain_write_error(c.AgentError("[TIMEOUT] x", code="timeout"), host))

    def test_invalid_yaml_rejected_before_touching_file(self):
        d = self.sb.base / "app-y"
        f = _write(d / "docker-compose.yml", COMPOSE)
        with self.assertRaises(self.client.AgentError) as cm:
            self.req("/write", {"path": str(d), "content": "not: [valid", "service_name": ""})
        self.assertIn(cm.exception.code, ("invalid_yaml", "pyyaml_missing"))
        self.assertEqual(f.read_text(), COMPOSE)

    def test_revert_only_accepts_agent_backups_of_that_folder(self):
        d = self.sb.base / "app-r"
        f = _write(d / "docker-compose.yml", COMPOSE)
        res = self.req("/write", {"path": str(d), "content": COMPOSE.replace("1.25", "2.0"), "service_name": "web"})
        out = self.req("/revert", {"path": str(d), "backup_path": res["backup_path"], "service_name": "web"})
        self.assertEqual(out["status"], "reverted")
        self.assertEqual(f.read_text(), COMPOSE)
        evil = _write(self.sb.base / "evil.txt", "services: {}\n")
        with self.assertRaises(self.client.AgentError) as cm:
            self.req("/revert", {"path": str(d), "backup_path": str(evil), "service_name": ""})
        self.assertEqual(cm.exception.code, "backup_not_allowed")
        self.assertEqual(f.read_text(), COMPOSE)

    # ── /check + client fallback ─────────────────────────────────────────────────
    def test_check_report_ok_and_failures(self):
        d = self.sb.base / "app-c"
        _write(d / "docker-compose.yml", COMPOSE)
        rep = self.client.agent_check_path(self.host, TOKEN, str(d))
        self.assertTrue(rep["ok"], rep)
        self.assertEqual([c["status"] for c in rep["checks"]], ["ok"] * 7)
        rep2 = self.client.agent_check_path(self.host, TOKEN, str(self.sb.base / "nothing-here"))
        self.assertFalse(rep2["ok"])
        self.assertEqual(rep2["code"], "dir_not_found")
        self.assertEqual(rep2["checks"][1]["status"], "fail")
        self.assertEqual(rep2["checks"][2]["status"], "skipped")

    def test_health_reports_identity(self):
        h = self.client.agent_health(self.host, TOKEN)
        self.assertEqual(h["version"], self.agent.VERSION)
        self.assertIn("check", h["capabilities"])
        self.assertTrue(h["docker_ok"])

    def test_garbage_and_oversized_bodies_get_a_clean_json_error(self):
        import http.client
        conn = http.client.HTTPConnection("127.0.0.1", self.host.port, timeout=10)
        conn.request("POST", "/read", body=b"{not json", headers={"X-Vigil-Token": TOKEN, "Content-Length": "9"})
        r = conn.getresponse()
        body = json.loads(r.read())
        self.assertEqual((r.status, body["code"]), (400, "bad_request"))
        conn.close()

    def test_bundled_agent_version_matches_agent(self):
        self.assertEqual(self.client.bundled_agent_version(), self.agent.VERSION)
        self.assertTrue(self.client.agent_is_outdated("2.0"))
        self.assertFalse(self.client.agent_is_outdated(self.agent.VERSION))


class LegacyAgentMessages(unittest.TestCase):
    """Agents older than 2.1 send plain messages — they must still be understood."""

    @classmethod
    def setUpClass(cls):
        cls.client = load_client()

    def test_old_404_no_compose(self):
        e = self.client._error_from_http(404, "/read", '{"error": "No docker-compose.yml found in /home/x"}')
        self.assertEqual(e.code, "no_compose_file")
        self.assertIn("/home/x", str(e))
        self.assertNotIn("endpoint", str(e).lower())

    def test_old_404_unknown_endpoint(self):
        e = self.client._error_from_http(404, "/check", '{"error": "Not found"}')
        self.assertEqual(e.code, "agent_outdated")
        self.assertIn("Upgrade", str(e))

    def test_old_403_path_not_allowed(self):
        e = self.client._error_from_http(403, "/read", '{"error": "Path not allowed: /opt/x"}')
        self.assertEqual(e.code, "path_not_allowed")
        self.assertNotIn("token", str(e).lower())

    def test_non_json_body(self):
        e = self.client._error_from_http(502, "/read", "<html>bad gateway</html>")
        self.assertEqual(e.code, "agent_error")
        e2 = self.client._error_from_http(403, "/read", "")
        self.assertEqual(e2.code, "forbidden")


@unittest.skipUnless(IS_ROOT and HAS_SETPRIV, "needs root + setpriv to run the agent as an unprivileged user")
class UnprivilegedAgent(unittest.TestCase):
    """The agent running as a different user than the folder's owner (the LXC case)."""

    @classmethod
    def setUpClass(cls):
        cls.sb = Sandbox()

    @classmethod
    def tearDownClass(cls):
        cls.sb.cleanup()

    def report(self, path):
        out = self.sb.cli_check(path, as_nobody=True)
        return out.returncode, out.stdout

    def test_blocked_parent_is_diagnosed_not_reported_as_missing(self):
        d = self.sb.base / "locked"
        _write(d / "docker-compose.yml", COMPOSE)
        d.chmod(0o700)                                  # root-only: nobody cannot enter
        rc, out = self.report(d)
        self.assertEqual(rc, 1)
        self.assertIn("not allowed to open", out)
        self.assertIn("sudo vigil-setup", out)
        self.assertNotIn("No compose file", out)        # the old, wrong diagnosis

    def test_unreadable_compose(self):
        d = self.sb.base / "unreadable"
        _write(d / "docker-compose.yml", COMPOSE, 0o600)
        rc, out = self.report(d)
        self.assertEqual(rc, 1)
        self.assertIn("cannot read", out)

    def test_readable_but_not_writable(self):
        d = self.sb.base / "readonly"
        _write(d / "docker-compose.yml", COMPOSE, 0o644)
        rc, out = self.report(d)
        self.assertEqual(rc, 1)
        self.assertIn("not allowed to modify", out)

    def test_everything_granted(self):
        d = self.sb.base / "granted"
        f = _write(d / "docker-compose.yml", COMPOSE, 0o666)
        d.chmod(0o777)
        rc, out = self.report(d)
        self.assertEqual(rc, 0, out)
        self.assertIn("All good", out)


if __name__ == "__main__":
    unittest.main(verbosity=2)
