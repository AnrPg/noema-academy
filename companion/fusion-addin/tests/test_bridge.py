# The bridge client (bridge_client.py) and the add-in (NoemaBridge.py) against a fake Companion listener and the fake adsk:
# the handshake (HMAC both ways, companion/BRIDGE.md; no plain-secret hello), requests and answers, the time box (`until`, a
# budget in ms), and that every Fusion call happens on the main thread. The same client against the Companion's own
# listener: companion/src-tauri/src/bridge.rs `bridge_cross_the_add_in_itself`. Run: python3 -m unittest discover -s companion/fusion-addin/tests
import json
import os
import socket
import sys
import tempfile
import threading
import time
import unittest

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
ADDIN = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ADDIN, "fakes"))
sys.path.insert(0, os.path.join(ADDIN, "NoemaBridge"))

import adsk
import bracket
import bridge_client as bc

SECRET = "s3cret-" + "x" * 40


class FakeCompanion:
    """The Companion's bridge listener, as companion/BRIDGE.md has it ("plain": a listener that sends no challenge)."""

    def __init__(self, mode="hmac", bad_welcome=False):
        self.mode, self.bad_welcome = mode, bad_welcome
        self.srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.srv.bind(("127.0.0.1", 0))
        self.srv.listen(1)
        self.srv.settimeout(10)
        self.port = self.srv.getsockname()[1]
        self.hello = None
        self.conn = None
        self.reader = None

    def accept(self):
        self.conn, _ = self.srv.accept()
        self.conn.settimeout(15)
        self.reader = bc.LineReader(self.conn, 2 * 1024 * 1024)
        if self.mode == "hmac":
            challenge = "c" * 32
            bc.send(self.conn, {"challenge": challenge})
            self.hello = json.loads(self.reader.line())
            mine = self.hello.get("challenge")
            if self.hello.get("v") != 2 or self.hello.get("proof") != bc.proof(SECRET, "fusion", challenge, mine, self.port):
                self.conn.close()
                return False
            welcome = "0" * 64 if self.bad_welcome else bc.proof(SECRET, "companion", challenge, mine, self.port)
            bc.send(self.conn, {"welcome": welcome})
        else:
            self.hello = json.loads(self.reader.line())
            return False
        return True

    def ask(self, req):
        bc.send(self.conn, req)
        return json.loads(self.reader.line())

    def close(self):
        for s in (self.conn, self.srv):
            try:
                s and s.close()
            except OSError:
                pass


def write_config(folder, port, auth=None):
    cfg = {"port": port, "secret": SECRET}
    if auth:
        cfg["auth"] = auth
    path = os.path.join(folder, "bridge.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(cfg, f)
    return path


class Helpers(unittest.TestCase):
    def test_budget(self):
        self.assertEqual(bc.budget_seconds(None), 8.0)
        self.assertEqual(bc.budget_seconds(3000), 3.0)
        self.assertEqual(bc.budget_seconds(60000), 8.0)
        self.assertEqual(bc.budget_seconds(10), 0.25)
        self.assertEqual(bc.budget_seconds(0), 0.0)
        self.assertEqual(bc.budget_seconds(-5), 0.0)
        self.assertEqual(bc.budget_seconds(1000), 1.0)  # the least the Companion sends
        # always a budget, never a deadline: an epoch-ms value is a (huge) budget, so the 8 s box
        self.assertEqual(bc.budget_seconds(1_800_000_000_000), 8.0)
        self.assertEqual(bc.budget_seconds(True), 8.0)
        self.assertEqual(bc.budget_seconds("3000"), 8.0)

    def test_config(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "bridge.json")
            self.assertIsNone(bc.read_config(p))
            for bad in ('{"port": 80, "secret": "%s"}' % SECRET, '{"port": 47613, "secret": "short"}', '[1]', 'nope',
                        '{"port": true, "secret": "%s"}' % SECRET):
                with open(p, "w") as f:
                    f.write(bad)
                self.assertIsNone(bc.read_config(p), bad)
            # what the Companion writes (companion/src-tauri/src/programs/fusion.rs write_bridge_json): extra keys ignored
            with open(p, "w") as f:
                json.dump({"bridge": 1, "auth": "hmac", "host": "10.0.0.1", "port": 47614, "secret": "ab" * 32,
                           "companion": "0.1.0"}, f)
            self.assertEqual(bc.read_config(p), {"port": 47614, "secret": "ab" * 32})
            write_config(d, 47613)
            self.assertEqual(bc.read_config(p), {"port": 47613, "secret": SECRET})
            for auth in ("secret", "auto", "weird"):
                write_config(d, 47613, auth=auth)
                self.assertIsNone(bc.read_config(p), auth)

    def test_proof_differs_by_role_challenges_and_port(self):
        p = bc.proof(SECRET, "fusion", "abc", "def", 47617)
        self.assertEqual(len(p), 64)
        self.assertNotEqual(p, bc.proof(SECRET, "companion", "abc", "def", 47617))
        self.assertNotEqual(p, bc.proof(SECRET, "fusion", "abd", "def", 47617))
        self.assertNotEqual(p, bc.proof(SECRET, "fusion", "abc", "deg", 47617))
        self.assertNotEqual(p, bc.proof(SECRET, "fusion", "abc", "def", 47618), "a relay from another port fails")
        # the Companion's own value (companion/src-tauri/src/bridge.rs proof_is_the_add_ins)
        self.assertEqual(bc.proof("k", "fusion", "c", "a", 47617),
                         "409a62305521e92f4796891359ec4a8961dd83b6bb0befa74751fc3b698e896b")


class Client(unittest.TestCase):
    def start(self, mode="hmac", auth=None, bad_welcome=False, snapshot=None):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.comp = FakeCompanion(mode, bad_welcome)
        self.addCleanup(self.comp.close)
        path = write_config(self.tmp.name, self.comp.port, auth)
        self.seen = []

        def snap(req, deadline):
            self.seen.append((req, deadline - time.monotonic()))
            return "NOEMA-PROBE %s {}" % req["nonce"]

        self.client = bc.BridgeClient(path, "2.0.1", "1.1.0", snapshot or snap,
                                      lambda nonce: "NOEMA-PROBE %s {\"timeout\":1}" % nonce)
        self.client.start()
        self.addCleanup(self.client.stop)

    def wait_state(self, state, timeout=5):
        end = time.time() + timeout
        while time.time() < end and self.client.state != state:
            time.sleep(0.02)
        self.assertEqual(self.client.state, state)

    def test_hmac_session(self):
        self.start("hmac")
        self.assertTrue(self.comp.accept())
        self.assertNotIn("secret", self.comp.hello)  # the secret never goes over the wire
        self.assertEqual((self.comp.hello["hello"], self.comp.hello["fusion"]), ("fusion", "2.0.1"))
        self.wait_state("connected")
        self.assertEqual(self.comp.ask({"id": "p1", "op": "ping"})["pong"], True)
        r = self.comp.ask({"id": "r1", "op": "snapshot", "nonce": "nonce-0001", "until": 3000, "parts": ["parameters"]})
        self.assertEqual(r, {"id": "r1", "line": "NOEMA-PROBE nonce-0001 {}"})
        req, left = self.seen[0]
        self.assertEqual(req["parts"], ["parameters"])
        self.assertLess(left, 3.0)
        self.assertGreater(left, 2.0)

    def test_bad_requests(self):
        self.start("hmac")
        self.assertTrue(self.comp.accept())
        self.assertEqual(self.comp.ask({"id": "r1", "op": "snapshot", "nonce": "bad nonce!"})["error"], "bad-nonce")
        self.assertEqual(self.comp.ask({"id": "r2", "op": "save"})["error"], "unknown-op")
        self.assertEqual(self.comp.ask({"op": "ping"})["error"], "bad-request")
        self.assertEqual(self.comp.ask({"id": "r3", "op": "snapshot", "nonce": "nonce-0001", "parts": "all"})["error"],
                         "bad-request")
        # no time left: the timeout line, the main thread is not asked
        r = self.comp.ask({"id": "r4", "op": "snapshot", "nonce": "nonce-0001", "until": 0})
        self.assertEqual(r["line"], 'NOEMA-PROBE nonce-0001 {"timeout":1}')
        self.assertEqual(self.seen, [])

    def test_companion_must_prove_the_secret(self):
        self.start("hmac", bad_welcome=True)
        self.comp.accept()
        self.wait_state("refused")
        # the connection is closed by the add-in: nothing is served
        self.comp.conn.settimeout(3)
        self.assertEqual(self.comp.conn.recv(10), b"")

    def test_no_challenge_no_hello(self):
        # a listener that sends no challenge (a program squatting the port) gets nothing: the add-in waits, then hangs up
        self.start("plain")
        self.comp.conn, _ = self.comp.srv.accept()
        self.comp.conn.settimeout(8)
        self.assertEqual(self.comp.conn.recv(1000), b"")
        self.wait_state("refused", timeout=3)

    def test_other_auth_is_refused(self):
        self.start("hmac", auth="secret")
        self.wait_state("no-config")

    def test_reconnects(self):
        self.start("hmac")
        self.assertTrue(self.comp.accept())
        self.wait_state("connected")
        self.comp.conn.close()
        self.assertTrue(self.comp.accept())  # back-off 1 s after a served session
        self.assertEqual(self.comp.ask({"id": "p", "op": "ping"})["pong"], True)


class AddIn(unittest.TestCase):
    """NoemaBridge.py with the fake Application: the worker fires the event, this (main) thread runs it."""

    def setUp(self):
        import NoemaBridge

        self.nb = NoemaBridge
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.comp = FakeCompanion("hmac")
        self.addCleanup(self.comp.close)
        write_config(self.tmp.name, self.comp.port, "hmac")
        self.orig_dir = bc.addin_dir
        bc.addin_dir = lambda: self.tmp.name
        self.addCleanup(lambda: setattr(bc, "addin_dir", self.orig_dir))
        self.design = bracket.bracket()
        self.app = adsk.core.Application(version="2.0.24518", product=self.design, document=self.design.parentDocument)
        adsk.core.Application._instance = self.app
        self.nb.run({})
        self.addCleanup(self.nb.stop, {})
        self.assertTrue(self.comp.accept())
        self.assertEqual(self.comp.hello["fusion"], "2.0.24518")

    def ask_pumping(self, req, pump=True):
        out = {}
        t = threading.Thread(target=lambda: out.setdefault("r", self.comp.ask(req)))
        t.start()
        if pump:
            self.assertTrue(self.app.pump(5))
        t.join(15)
        return out["r"]

    def payload(self, r, nonce):
        lead = "NOEMA-PROBE %s " % nonce
        self.assertTrue(r["line"].startswith(lead))
        return json.loads(r["line"][len(lead):])

    def test_snapshot_on_main_thread(self):
        r = self.ask_pumping({"id": "a", "op": "snapshot", "nonce": "nonce-0001", "until": 4000})
        v = self.payload(r, "nonce-0001")
        self.assertEqual(v["document"]["name"], "Bracket v3")
        self.assertEqual(len(v["features"]), 3)
        self.assertNotIn("partial", v)

    def test_busy(self):
        self.app.userInterface.activeCommand = "ExtrudeCommand"
        v = self.payload(self.ask_pumping({"id": "b", "op": "snapshot", "nonce": "nonce-0002", "until": 4000}),
                         "nonce-0002")
        self.assertEqual(v["partial"], [{"key": "fusion", "code": "fusion.busy"}])
        self.assertNotIn("document", v)

    def test_main_thread_never_answers(self):
        t0 = time.monotonic()
        v = self.payload(self.ask_pumping({"id": "c", "op": "snapshot", "nonce": "nonce-0003", "until": 500}, pump=False),
                         "nonce-0003")
        self.assertEqual(v["partial"], [{"key": "fusion", "code": "fusion.timeout"}])
        self.assertEqual(v["app"]["version"], "2.0.24518")
        self.assertLess(time.monotonic() - t0, 3)
        # the late event is dropped on the main thread (the worker already answered)
        self.assertTrue(self.app.pump(1))

    def test_no_design(self):
        self.app.activeProduct = None
        v = self.payload(self.ask_pumping({"id": "d", "op": "snapshot", "nonce": "nonce-0004", "until": 4000}),
                         "nonce-0004")
        self.assertEqual(v["partial"], [{"key": "fusion", "code": "fusion.no_design"}])

    def test_stop_unregisters(self):
        self.nb.stop({})
        self.assertEqual(self.app.events, {})


if __name__ == "__main__":
    unittest.main()
