# The e2e's Fusion (plan phase 6 §8 e2e-linux): Fusion cannot run in CI, so this runs the add-in's OWN bridge client, taken
# from the folder the Companion installed it into (proving the install copied working files), with the fake bracket's
# snapshot in place of Fusion's main thread. It dials the Companion with the bridge.json the Companion wrote there.
#
#   python3 -I fake_fusion.py <installed NoemaBridge folder> <bracket-snapshot.json>
#
# It prints "FAKE-FUSION <state>" when the bridge's state changes and runs until it is killed.
import json
import os
import sys
import time

addin, fixture = sys.argv[1], sys.argv[2]
sys.path.insert(0, addin)
import bridge_client  # noqa: E402  (the installed copy)
import snapshot  # noqa: E402

with open(fixture, encoding="utf-8") as f:
    SNAP = json.load(f)


def answer(req, deadline):
    return snapshot.probe_line(req["nonce"], SNAP)


def timeout_line(nonce):
    return snapshot.probe_line(nonce, {"app": SNAP.get("app"), "partial": [{"key": "fusion", "code": snapshot.TIMEOUT}]})


client = bridge_client.BridgeClient(
    os.path.join(addin, "bridge.json"), "2.0.24518", "1.0.0", answer, timeout_line, log=lambda m: print("FAKE-FUSION log", m, flush=True)
)
client.start()
last = None
while True:
    if client.state != last:
        last = client.state
        print("FAKE-FUSION", last, flush=True)
    time.sleep(0.05)
