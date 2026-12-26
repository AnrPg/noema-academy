# NoemaBridge — the bridge client (plan phase 6 §3b, §1d "Bridge secret"). Standard library only, and no adsk: the add-in
# (NoemaBridge.py) gives it two callables, so tests/test_bridge.py runs it against a fake Companion with no Fusion.
#
# The add-in never listens. A daemon thread dials OUT to the Companion's bridge listener on 127.0.0.1:<port> (bridge.json,
# written by the Companion at install), proves it holds the bridge secret, then answers the Companion's requests, one at a
# time, reconnecting with back-off when the connection drops. The protocol (newline-delimited JSON) is in ../README.md
# §"Bridge protocol"; companion/BRIDGE.md, when it exists, is the reference and wins.
import hashlib
import hmac
import json
import os
import re
import secrets
import socket
import threading
import time

PROTOCOL = "noema-bridge/1"
HOST = "127.0.0.1"  # loopback only, whatever bridge.json says
NONCE_RE = re.compile(r"^[A-Za-z0-9_-]{8,128}$")
ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,64}$")
MAX_REQUEST_BYTES = 64 * 1024  # a request line (the Companion's) at most
MAX_MS = 8000  # FUSION_LIM.ms: the most a request may take on Fusion's main thread
MIN_MS = 250
SEND_MARGIN_S = 0.3  # kept back from the time box to write the answer
HANDSHAKE_S = 1.5  # how long the add-in waits for the Companion's challenge before the plain hello (auth "auto")
BACKOFF_S = (1, 2, 4, 8, 15, 30)


def proof(secret, role, challenge):
    """HMAC-SHA256 (hex) of `noema-bridge/1 <role> <challenge>` under the bridge secret."""
    msg = ("%s %s %s" % (PROTOCOL, role, challenge)).encode("utf-8")
    return hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def read_config(path):
    """bridge.json: {"port": int, "secret": str, "auth"?: "hmac"|"secret"|"auto"}; None when missing or wrong."""
    try:
        with open(path, "r", encoding="utf-8") as f:
            raw = f.read(4096)
        cfg = json.loads(raw)
    except (OSError, ValueError):
        return None
    if not isinstance(cfg, dict):
        return None
    port, secret = cfg.get("port"), cfg.get("secret")
    if not isinstance(port, int) or isinstance(port, bool) or not (1024 <= port <= 65535):
        return None
    if not isinstance(secret, str) or not (16 <= len(secret) <= 512):
        return None
    auth = cfg.get("auth", "auto")
    if auth not in ("hmac", "secret", "auto"):
        auth = "auto"
    return {"port": port, "secret": secret, "auth": auth}


def budget_seconds(until, now_ms=None):
    """A request's time box in seconds: `until` is the deadline in epoch ms (a value above 10^12), or else a number of ms;
    capped at 8 s (FUSION_LIM.ms). None or 0 or less: nothing is left."""
    if isinstance(until, bool) or not isinstance(until, (int, float)):
        return MAX_MS / 1000.0
    if until > 1e12:
        now_ms = time.time() * 1000.0 if now_ms is None else now_ms
        ms = until - now_ms
    else:
        ms = until
    if ms <= 0:
        return 0.0
    return max(MIN_MS, min(ms, MAX_MS)) / 1000.0


class LineReader:
    """Lines of a socket, each at most `limit` bytes (a longer one is an error: the connection is closed)."""

    def __init__(self, sock, limit=MAX_REQUEST_BYTES):
        self.sock, self.limit, self.buf = sock, limit, b""

    def line(self):
        while b"\n" not in self.buf:
            if len(self.buf) > self.limit:
                raise ValueError("line too long")
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("closed")
            self.buf += chunk
        line, self.buf = self.buf.split(b"\n", 1)
        if len(line) > self.limit:
            raise ValueError("line too long")
        return line.decode("utf-8")


def send(sock, obj):
    sock.sendall((json.dumps(obj, ensure_ascii=True, separators=(",", ":")) + "\n").encode("ascii"))


class BridgeClient:
    """The add-in's side of the bridge.

    config_path: bridge.json; fusion_version: Fusion's version (sent in the hello); addin_version: ours;
    snapshot(request, deadline) → the probe line `NOEMA-PROBE <nonce> <json>` (called on THIS thread; NoemaBridge.py hands it
    to Fusion's main thread and waits); timeout_line(nonce) → the line when the main thread did not answer in time."""

    def __init__(self, config_path, fusion_version, addin_version, snapshot, timeout_line, log=None,
                 clock=time.monotonic, sleep=None):
        self.config_path = config_path
        self.fusion_version = fusion_version
        self.addin_version = addin_version
        self.snapshot = snapshot
        self.timeout_line = timeout_line
        self.log = log or (lambda msg: None)
        self.clock = clock
        self._stop = threading.Event()
        self._sleep = sleep or self._stop.wait
        self._sock = None
        self._thread = None
        self.state = "idle"  # idle | no-config | connecting | connected | refused | stopped

    # ---- lifecycle ----
    def start(self):
        self._thread = threading.Thread(target=self.run, name="NoemaBridge", daemon=True)
        self._thread.start()

    def stop(self, join_s=2.0):
        self._stop.set()
        s = self._sock
        if s is not None:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            try:
                s.close()
            except OSError:
                pass
        if self._thread is not None and self._thread is not threading.current_thread():
            self._thread.join(join_s)
        self.state = "stopped"

    def run(self):
        attempt = 0
        while not self._stop.is_set():
            cfg = read_config(self.config_path)
            if cfg is None:
                self.state = "no-config"
            else:
                self.state = "connecting"
                served = self.session(cfg)
                if served:
                    attempt = 0
            if self._stop.is_set():
                break
            self._sleep(BACKOFF_S[min(attempt, len(BACKOFF_S) - 1)])
            attempt += 1

    # ---- one connection ----
    def session(self, cfg):
        """Connect, authenticate, serve until the connection ends. True when it was authenticated (back-off resets)."""
        try:
            sock = socket.create_connection((HOST, cfg["port"]), timeout=3.0)
        except OSError as e:
            self.log("bridge: no listener on %d (%s)" % (cfg["port"], e))
            return False
        self._sock = sock
        authed = False
        try:
            reader = LineReader(sock)
            if not self.handshake(sock, reader, cfg):
                self.state = "refused"
                return False
            authed = True
            self.state = "connected"
            sock.settimeout(None)
            while not self._stop.is_set():
                self.serve_one(sock, reader.line())
        except (OSError, ValueError, ConnectionError) as e:
            if not self._stop.is_set():
                self.log("bridge: connection ended (%s)" % e)
        finally:
            self._sock = None
            try:
                sock.close()
            except OSError:
                pass
        return authed

    def handshake(self, sock, reader, cfg):
        """auth "hmac": the Companion sends {"challenge"}; the add-in answers with an HMAC proof and its own challenge; the
        Companion's {"welcome"} must prove the secret too (so a program squatting the port learns nothing). auth "secret":
        the plan's plain hello {"hello":"fusion","secret":…}. auth "auto": hmac when a challenge comes within 1.5 s, else
        the plain hello."""
        hello = {"hello": "fusion", "v": 1, "fusion": self.fusion_version, "addin": self.addin_version}
        challenge = None
        if cfg["auth"] in ("hmac", "auto"):
            sock.settimeout(HANDSHAKE_S if cfg["auth"] == "auto" else 5.0)
            try:
                first = json.loads(reader.line())
                challenge = first.get("challenge") if isinstance(first, dict) else None
                if not isinstance(challenge, str) or not (16 <= len(challenge) <= 256):
                    return False
            except TimeoutError:
                if cfg["auth"] == "hmac":
                    return False
            except ValueError:
                return False
        sock.settimeout(5.0)
        if challenge is None:
            send(sock, dict(hello, secret=cfg["secret"]))
            reply = json.loads(reader.line())
            return isinstance(reply, dict) and reply.get("ok") is True
        mine = secrets.token_hex(16)
        send(sock, dict(hello, proof=proof(cfg["secret"], "fusion", challenge), challenge=mine))
        reply = json.loads(reader.line())
        welcome = reply.get("welcome") if isinstance(reply, dict) else None
        return isinstance(welcome, str) and hmac.compare_digest(welcome, proof(cfg["secret"], "companion", mine))

    def serve_one(self, sock, raw):
        """One request line → one answer line (unknown ops and bad requests get {"id","error"})."""
        try:
            req = json.loads(raw)
        except ValueError:
            send(sock, {"id": None, "error": "bad-request"})
            return
        if not isinstance(req, dict):
            send(sock, {"id": None, "error": "bad-request"})
            return
        rid = req.get("id")
        if not isinstance(rid, str) or not ID_RE.match(rid):
            send(sock, {"id": None, "error": "bad-request"})
            return
        op = req.get("op")
        if op == "ping":
            send(sock, {"id": rid, "pong": True, "fusion": self.fusion_version, "addin": self.addin_version})
            return
        if op != "snapshot":
            send(sock, {"id": rid, "error": "unknown-op"})
            return
        nonce = req.get("nonce")
        if not isinstance(nonce, str) or not NONCE_RE.match(nonce):
            send(sock, {"id": rid, "error": "bad-nonce"})
            return
        parts = req.get("parts")
        if parts is not None and (not isinstance(parts, list) or not all(isinstance(p, str) for p in parts[:32])):
            send(sock, {"id": rid, "error": "bad-request"})
            return
        budget = budget_seconds(req.get("until"))
        if budget <= 0:
            send(sock, {"id": rid, "line": self.timeout_line(nonce)})
            return
        deadline = self.clock() + budget
        line = self.snapshot({"id": rid, "nonce": nonce, "parts": parts[:32] if parts else None}, deadline - SEND_MARGIN_S)
        send(sock, {"id": rid, "line": line if line is not None else self.timeout_line(nonce)})


def new_secret():
    """A bridge secret as the Companion would write it (for tests and the fake Companion)."""
    return secrets.token_urlsafe(32)


def addin_dir():
    return os.path.dirname(os.path.abspath(__file__))
