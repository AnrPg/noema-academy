# Writes bracket-snapshot.json: what NoemaBridge answers for the fake bracket (bracket.py), i.e. the JSON of the line
# `NOEMA-PROBE <nonce> <json>` (the `fusion` part of fusion@1's snapshot, src/contracts/probe-fusion.ts). The web example
# (tools/activities_examples/fusion-first-bracket/) and the TS tests read it; tests/test_snapshot.py checks it is current.
#
#   python3 companion/fusion-addin/fakes/make_fixture.py           # rewrite it
#   python3 companion/fusion-addin/fakes/make_fixture.py --check   # exit 1 when it is out of date
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "NoemaBridge"))

import adsk
import bracket
import snapshot

FIXTURE = os.path.join(HERE, "bracket-snapshot.json")


def build():
    app = adsk.core.Application(version="2.0.24518")
    d = bracket.bracket()
    snap = snapshot.build_snapshot(d, app=app, document=d.parentDocument, enums=adsk, os_name="windows")
    return json.dumps(snap, ensure_ascii=True, indent=2) + "\n"


def main():
    text = build()
    if "--check" in sys.argv:
        with open(FIXTURE, encoding="utf-8") as f:
            if f.read() != text:
                print("bracket-snapshot.json is out of date: run make_fixture.py", file=sys.stderr)
                return 1
        return 0
    with open(FIXTURE, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
