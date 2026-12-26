#!/usr/bin/env python3
"""The expected digest of a wireshark@1 check, computed when the task is built (plan phase 5 §2d).

    python3 tools/tool_capture_digest.py <capture> ["<display filter>"] [--json]

With a filter, tshark keeps the frames it matches (`tshark -n -2 -r <capture> -Y <filter> -w <tmp>`, as Wireshark's
File ▸ Export Specified Packets ▸ Displayed does: two passes, so fields that need later frames, such as http.response_in,
match as in the window; review P1), then the digest is computed on what it wrote; without one, on the
capture itself. The digest is the probe's (cloud/runner/images/wireshark/probe/wireshark_probe.py, loaded here by its
path, so both compute the same thing with the same code): sha256 over the sorted sha256 values of the frames' captured
bytes, joined by newlines. It ignores the file format (pcap or pcapng, µs or ns, gzip), timestamps, frame order and
comments, so a learner's export of the right packets matches however it was saved.

Prints the digest (or, with --json, {"digest", "frames", "filter", "tshark"}). Needs tshark only with a filter
(NOEMA_TSHARK names another binary, e.g. `docker run … tshark`). Exit 2 on a bad capture or a tshark error.
"""
import importlib.util
import json
import os
import shlex
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROBE = os.path.join(ROOT, 'cloud', 'runner', 'images', 'wireshark', 'probe', 'wireshark_probe.py')


def load_probe():
    spec = importlib.util.spec_from_file_location('wireshark_probe', PROBE)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def file_digest(path):
    wp = load_probe()
    r = wp.read_capture(path)
    if r['error']:
        raise wp.CaptureError(r['error'])
    return wp.capture_digest(r['frames']), len(r['frames'])


def filtered(path, flt, tshark=None):
    """-> (digest, frames, tshark version line) of the frames of `path` that `flt` matches"""
    tshark = shlex.split(tshark or os.environ.get('NOEMA_TSHARK') or 'tshark')
    with tempfile.TemporaryDirectory(prefix='noema-digest-') as d:
        out = os.path.join(d, 'out.pcapng')
        env = dict(os.environ, HOME=d, XDG_CONFIG_HOME=d)
        p = subprocess.run(tshark + ['-n', '-2', '-r', path, '-Y', flt, '-w', out], capture_output=True, env=env,
                           stdin=subprocess.DEVNULL, timeout=120)
        if p.returncode != 0:
            raise RuntimeError(p.stderr.decode('utf-8', 'replace').strip() or 'tshark failed')
        if not os.path.exists(out):  # tshark writes nothing when nothing matched? it writes an empty file
            dg, n = load_probe().capture_digest([]), 0
        else:
            dg, n = file_digest(out)
        v = subprocess.run(tshark + ['-v'], capture_output=True, stdin=subprocess.DEVNULL, timeout=60)
        return dg, n, v.stdout.decode('utf-8', 'replace').splitlines()[0] if v.stdout else ''


def main(argv):
    as_json = '--json' in argv
    args = [a for a in argv if a != '--json']
    if not 1 <= len(args) <= 2:
        print(__doc__.strip().splitlines()[2].strip(), file=sys.stderr)
        return 2
    path = args[0]
    flt = args[1] if len(args) == 2 and args[1].strip() else None
    try:
        if flt:
            dg, n, ver = filtered(path, flt)
        else:
            (dg, n), ver = file_digest(path), None
    except (OSError, RuntimeError, subprocess.SubprocessError) as e:
        print('tool_capture_digest: %s' % e, file=sys.stderr)
        return 2
    except Exception as e:  # CaptureError of the loaded module
        print('tool_capture_digest: %s: %s' % (path, e), file=sys.stderr)
        return 2
    if as_json:
        print(json.dumps({'digest': dg, 'frames': n, 'filter': flt, 'tshark': ver}, sort_keys=True))
    else:
        print(dg)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
