# NoemaBridge — Noema's read-only Fusion add-in (plan phase 6 §3; docs/adr/084). Installed by the Noema Companion, with the
# learner's consent in the Companion's own window, into Fusion's API/AddIns folder together with bridge.json.
#
#   run()  registers the custom event `noema.snapshot` and starts the bridge client (bridge_client.py) on a daemon thread;
#   stop() stops it and unregisters the event.
#
# The worker thread only does sockets. Every Fusion API call happens on Fusion's main thread, in the custom event's handler
# (Fusion's rule: https://help.autodesk.com/cloudhelp/ENU/Fusion-360-API/files/Threading_UM.htm). The handler READS: it
# never starts or ends a command, never edits, never saves. When the learner is inside a command (ui.activeCommand is not
# 'SelectCommand') it reads nothing and answers fusion.busy. Plain .py, Python 3.12–3.14, standard library + adsk only.
import json
import os
import sys
import threading
import time
import traceback

import adsk.core
import adsk.fusion

try:  # Fusion loads an add-in as a package (relative imports); a plain import keeps it usable from a script runner too
    from . import bridge_client, snapshot
except ImportError:  # pragma: no cover
    import bridge_client  # type: ignore[no-redef]
    import snapshot  # type: ignore[no-redef]

ADDIN_VERSION = "1.1.0"  # the manifest's version (1.1.0: bridge protocol 2)
EVENT_ID = "noema.snapshot"
SELECT_COMMAND = "SelectCommand"

_app = None
_event = None
_handler = None
_client = None
_pending = {}  # request id → {"req", "deadline", "done": Event, "line"}
_lock = threading.Lock()
_app_info = {"version": None, "os": None}  # read once on the main thread in run(): the worker never calls the API


def os_name():
    return "windows" if sys.platform.startswith("win") else "mac" if sys.platform == "darwin" else sys.platform


def log(msg):
    """Fusion's text-command log, from the main thread only (the worker keeps its messages in `_client.state`)."""
    try:
        if threading.current_thread() is threading.main_thread() and _app is not None:
            _app.log("NoemaBridge: " + msg)
    except Exception:
        pass


def timeout_line(nonce):
    snap = {"app": dict(_app_info), "partial": [{"key": "fusion", "code": snapshot.TIMEOUT}]}
    return snapshot.probe_line(nonce, snap)


def answer(req, deadline):
    """The worker's side: queue the request for the main thread and wait for its line (or time out)."""
    job = {"req": req, "deadline": deadline, "done": threading.Event(), "line": None}
    with _lock:
        _pending[req["id"]] = job
    fired = _app.fireCustomEvent(EVENT_ID, json.dumps({"id": req["id"]}))
    if not fired:
        with _lock:
            _pending.pop(req["id"], None)
        return timeout_line(req["nonce"])
    # the main thread may be inside a long operation of the learner's; wait for the time box, plus a little
    job["done"].wait(max(0.0, deadline - time.monotonic()) + 0.2)
    with _lock:
        _pending.pop(req["id"], None)
    return job["line"] if job["line"] is not None else timeout_line(req["nonce"])


class SnapshotHandler(adsk.core.CustomEventHandler):
    """Runs on Fusion's main thread when the worker fires `noema.snapshot`."""

    def __init__(self):
        super().__init__()

    def notify(self, args):
        job = None
        try:
            info = json.loads(args.additionalInfo or "{}")
            with _lock:
                job = _pending.get(info.get("id"))
            if job is None or time.monotonic() > job["deadline"]:
                return  # the worker already answered (timeout)
            req = job["req"]
            ui = _app.userInterface
            if ui is not None and ui.activeCommand != SELECT_COMMAND:
                snap = snapshot.busy_snapshot(_app, os_name())
            else:
                product = _app.activeProduct
                design = adsk.fusion.Design.cast(product) if product is not None else None
                if design is not None and not design.isValid:
                    design = None
                snap = snapshot.build_snapshot(
                    design,
                    app=_app,
                    document=_app.activeDocument,
                    enums=adsk,
                    clock=time.monotonic,
                    deadline=job["deadline"],
                    parts=req.get("parts"),
                    os_name=os_name(),
                )
            job["line"] = snapshot.probe_line(req["nonce"], snap)
        except Exception:
            log("snapshot failed: " + traceback.format_exc(limit=3))
        finally:
            if job is not None:
                job["done"].set()


def run(context):
    global _app, _event, _handler, _client
    try:
        _app = adsk.core.Application.get()
        _app_info.update(snapshot.read_app(_app, os_name()))
        _event = _app.registerCustomEvent(EVENT_ID)
        _handler = SnapshotHandler()
        _event.add(_handler)
        _client = bridge_client.BridgeClient(
            config_path=os.path.join(bridge_client.addin_dir(), "bridge.json"),
            fusion_version=_app_info["version"],
            addin_version=ADDIN_VERSION,
            snapshot=answer,
            timeout_line=timeout_line,
        )
        _client.start()
        log("started (Fusion %s, Python %s)" % (_app.version, sys.version.split()[0]))
    except Exception:
        log("run failed: " + traceback.format_exc(limit=3))


def stop(context):
    global _event, _handler, _client
    try:
        if _client is not None:
            _client.stop()
        if _event is not None and _handler is not None:
            _event.remove(_handler)
        if _app is not None:
            _app.unregisterCustomEvent(EVENT_ID)
    except Exception:
        log("stop failed: " + traceback.format_exc(limit=3))
    finally:
        with _lock:
            for job in _pending.values():
                job["done"].set()
            _pending.clear()
        _client = _handler = _event = None
