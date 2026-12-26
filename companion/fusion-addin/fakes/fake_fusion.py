# Fusion as far as the bridge can tell, for the cross test (companion/src-tauri/src/bridge.rs `bridge_cross`, CI job
# e2e-linux): the add-in itself (NoemaBridge.py, its bridge_client.py and snapshot.py) inside the fake adsk with the fake
# bracket (bracket.py), its custom events run on this process's main thread as Fusion runs them. It dials the Companion with
# <folder>/bridge.json, as the installed add-in does.
#
#   python3 -I -B fake_fusion.py <folder with bridge.json>
#
# It prints "FAKE-FUSION <state>" when the bridge client's state changes, and runs until stdin closes or it is killed.
import os
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "NoemaBridge"))

import adsk  # noqa: E402  (the fake)
import bracket  # noqa: E402
import bridge_client  # noqa: E402
import NoemaBridge  # noqa: E402

FUSION_VERSION = "2.0.24518"


def main():
    folder = os.path.abspath(sys.argv[1])
    bridge_client.addin_dir = lambda: folder
    design = bracket.bracket()
    app = adsk.core.Application(version=FUSION_VERSION, product=design, document=design.parentDocument)
    adsk.core.Application._instance = app
    NoemaBridge.run({})
    done = threading.Event()

    def watch_stdin():
        try:
            sys.stdin.read()
        finally:
            done.set()

    threading.Thread(target=watch_stdin, daemon=True).start()
    last = None
    try:
        while not done.is_set():
            client = NoemaBridge._client
            state = client.state if client is not None else "none"
            if state != last:
                last = state
                print("FAKE-FUSION", state, flush=True)
            app.pump(0.05)  # Fusion's main thread: run the add-in's events
    finally:
        NoemaBridge.stop({})
    return 0


if __name__ == "__main__":
    sys.exit(main())
