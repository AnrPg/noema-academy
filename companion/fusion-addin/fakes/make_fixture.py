# Writes bracket-snapshot.json: what NoemaBridge answers for the fake bracket (bracket.py `bracket()`, the finished design of
# the example task fusion-first-bracket), i.e. the JSON of the line `NOEMA-PROBE <nonce> <json>` (the `fusion` part of
# fusion@1's snapshot, src/contracts/probe-fusion.ts). This file is the source; tests/fixtures/fusion/first-bracket.json,
# which the web app's tests grade the task on, is a byte-for-byte copy (checked here, by tests/test_snapshot.py and by
# src/contracts/companion.test.ts).
#
#   python3 companion/fusion-addin/fakes/make_fixture.py           # rewrite both
#   python3 companion/fusion-addin/fakes/make_fixture.py --check   # exit 1 when either is out of date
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
# the copy the web app's tests read (absent when the add-in folder is used on its own)
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
COPY = os.path.join(REPO, "tests", "fixtures", "fusion", "first-bracket.json")


def build():
    app = adsk.core.Application(version="2.0.24518")
    d = bracket.bracket()
    snap = snapshot.build_snapshot(d, app=app, document=d.parentDocument, enums=adsk, os_name="windows")
    return json.dumps(snap, ensure_ascii=True, indent=2) + "\n"


def targets():
    return [FIXTURE] + ([COPY] if os.path.isdir(os.path.dirname(COPY)) else [])


def main():
    text = build()
    if "--check" in sys.argv:
        bad = 0
        for path in targets():
            try:
                with open(path, encoding="utf-8") as f:
                    same = f.read() == text
            except OSError:
                same = False
            if not same:
                print("%s is out of date: run make_fixture.py" % os.path.relpath(path, REPO), file=sys.stderr)
                bad = 1
        return bad
    for path in targets():
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
