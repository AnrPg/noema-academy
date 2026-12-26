# A stand-in for the Companion's bridge listener, for MANUAL_TEST.md: test the add-in inside real Fusion before (or without)
# the Companion. Standard library only; run it with any Python 3.10+ on the same computer as Fusion.
#
#   python3 fake_companion.py --addin-dir "<Fusion's AddIns folder>/NoemaBridge" [--port 47617] [--auth hmac|secret]
#
# It writes <addin-dir>/bridge.json (a fresh secret), listens on 127.0.0.1 only, waits for the add-in (start it from
# Utilities › Add-Ins, or restart Fusion), then asks for a snapshot each time you press Enter (type `ping`, `busy-test`,
# a list of parts such as `parameters,sketches`, or `q`). Each answer is printed with its size and time, and saved to
# ./snapshot-<n>.json. It never sends anything off the computer.
import argparse
import json
import os
import secrets
import socket
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "NoemaBridge"))
import bridge_client as bc  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--addin-dir", required=True, help="the installed NoemaBridge folder (bridge.json is written there)")
    ap.add_argument("--port", type=int, default=47617)
    ap.add_argument("--auth", choices=("hmac", "secret"), default="hmac")
    ap.add_argument("--until-ms", type=int, default=8000)
    a = ap.parse_args()

    secret = secrets.token_hex(32)
    cfg_path = os.path.join(a.addin_dir, "bridge.json")
    with open(cfg_path, "w", encoding="utf-8") as f:
        json.dump({"port": a.port, "secret": secret, "auth": a.auth}, f)
    if hasattr(os, "chmod"):
        try:
            os.chmod(cfg_path, 0o600)
        except OSError:
            pass
    print("wrote %s; listening on 127.0.0.1:%d (auth %s)" % (cfg_path, a.port, a.auth))

    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", a.port))
    srv.listen(1)
    conn, _ = srv.accept()
    conn.settimeout(30)
    r = bc.LineReader(conn, 2 * 1024 * 1024)
    if a.auth == "hmac":
        challenge = secrets.token_hex(16)
        bc.send(conn, {"challenge": challenge})
        hello = json.loads(r.line())
        if hello.get("proof") != bc.proof(secret, "fusion", challenge):
            print("the add-in's proof is wrong: refused", hello)
            return 1
        bc.send(conn, {"welcome": bc.proof(secret, "companion", hello["challenge"])})
    else:
        hello = json.loads(r.line())
        if hello.get("secret") != secret:
            print("wrong secret: refused")
            return 1
        bc.send(conn, {"ok": True})
    print("add-in connected:", {k: v for k, v in hello.items() if k not in ("proof", "secret", "challenge")})

    n = 0
    while True:
        cmd = input("Enter = snapshot | ping | parts,a,b | q > ").strip()
        if cmd == "q":
            return 0
        n += 1
        if cmd == "ping":
            req = {"id": "p%d" % n, "op": "ping"}
        else:
            req = {"id": "r%d" % n, "op": "snapshot", "nonce": "manual-%04d" % n, "until": int(time.time() * 1000) + a.until_ms}
            if cmd:
                req["parts"] = [p.strip() for p in cmd.split(",") if p.strip()]
        t0 = time.monotonic()
        bc.send(conn, req)
        ans = json.loads(r.line())
        ms = (time.monotonic() - t0) * 1000
        if "line" not in ans:
            print("%.0f ms" % ms, ans)
            continue
        line = ans["line"]
        lead = "NOEMA-PROBE %s " % req["nonce"]
        ok = line.startswith(lead)
        body = json.loads(line[len(lead):]) if ok else None
        out = "snapshot-%d.json" % n
        with open(out, "w", encoding="utf-8") as f:
            json.dump(body, f, indent=2)
        print("%.0f ms, %d bytes, nonce %s, partial %s, keys %s → %s" % (
            ms, len(line), "ok" if ok else "WRONG", (body or {}).get("partial"), sorted(body or {}), out))


if __name__ == "__main__":
    sys.exit(main())
