#!/usr/bin/env python3
"""Tests of the Wireshark side of phase 5 that need no image: the capture reader and digest shared by the probe
(cloud/runner/images/wireshark/probe/wireshark_probe.py) and tools/tool_capture_digest.py, the probe's output on the
fixtures (tests/fixtures/wireshark, made by tools/make_wireshark_fixtures.py), and the extcap noema-replay's protocol and
replay.

    python3 tests/tool_capture_digest.py            # the tests (the tshark ones only where tshark runs)
    python3 tests/tool_capture_digest.py --record   # write the probe's recorded outputs into the fixtures

With tshark (in the image: tools/runner_images_test.sh wireshark runs this file there too) it also checks the digest of a
filtered export (tshark -Y … -w) and the probe's author queries; NOEMA_REQUIRE_TSHARK=1 makes their absence a failure.
"""
import gzip
import importlib.util
import io
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import threading

sys.dont_write_bytecode = True

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG = os.path.join(ROOT, 'cloud', 'runner', 'images', 'wireshark')
PROBE = os.path.join(IMG, 'probe', 'wireshark_probe.py')
REPLAY = os.path.join(IMG, 'noema-replay')
FX = os.path.join(ROOT, 'tests', 'fixtures', 'wireshark')
NONCE = '0123456789abcdef0123456789abcdef'
QUERIES = [
    {'id': 'posts', 'capture': 'captures/login.pcapng', 'filter': 'http.request.method == "POST"',
     'fields': ['frame.number', 'http.host', 'urlencoded-form.value']},
    {'id': 'dns', 'capture': 'captures/login.pcapng', 'filter': 'dns.flags.response == 1',
     'fields': ['dns.qry.name', 'dns.a']},
    {'id': 'bad', 'capture': 'captures/login.pcapng', 'filter': '${macro}', 'fields': ['frame.number']},
    {'id': 'other', 'capture': '../elsewhere.pcapng', 'filter': '', 'fields': ['frame.number']},
    {'id': 'gone', 'capture': 'captures/none.pcapng', 'filter': '', 'fields': ['frame.number']},
]


def load(name, path):
    from importlib.machinery import SourceFileLoader
    spec = importlib.util.spec_from_loader(name, SourceFileLoader(name, path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


wp = load('wireshark_probe', PROBE)
tcd = load('tool_capture_digest', os.path.join(ROOT, 'tools', 'tool_capture_digest.py'))
EXPECTED = json.load(open(os.path.join(FX, 'expected.json')))
TSHARK = os.environ.get('NOEMA_TSHARK') or shutil.which('tshark')
fails, passes, skips = [], [0], []


def check(name, cond, detail=''):
    if cond:
        passes[0] += 1
    else:
        fails.append('%s %s' % (name, detail))


def read(p):
    with open(p, 'rb') as f:
        return f.read()


def pcap_of(frames, endian='<', ns=False):
    out = struct.pack(endian + 'IHHiIII', 0xA1B23C4D if ns else 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1)
    for ts, _lt, d in frames:
        frac = ts % 1_000_000_000 if ns else (ts % 1_000_000_000) // 1000
        out += struct.pack(endian + 'IIII', ts // 1_000_000_000, frac, len(d), len(d)) + d
    return out


def probe_run(home, args, stdin=None):
    p = subprocess.run([sys.executable, '-I', '-S', PROBE] + args, cwd=home, input=stdin, capture_output=True,
                       env={'HOME': home, 'PATH': os.environ.get('PATH', '/usr/bin:/bin')}, timeout=60)
    return p.returncode, p.stdout.decode(), p.stderr.decode()


def probe_json(out, nonce=NONCE):
    lines = out.split('\n')
    pre = 'NOEMA-PROBE %s ' % nonce
    assert len(lines) == 2 and lines[1] == '' and lines[0].startswith(pre), out[:300]
    return json.loads(lines[0][len(pre):])


def normalise(d):
    """the parts of a probe output that change from run to run: times of the copy and the probe's own ms"""
    d = json.loads(json.dumps(d))
    d.pop('ms', None)
    for c in d.get('captures', []):
        c.pop('savedAt', None)
    for q in d.get('wireshark', {}).get('dissected', []):
        q.pop('message', None)
    return d


def home_copy(tmp):
    h = os.path.join(tmp, 'home')
    shutil.copytree(os.path.join(FX, 'home'), h)
    return h


# ---- the reader and the digest -----------------------------------------------------------------------------------------
def test_reader():
    ng = wp.parse_capture(read(os.path.join(FX, 'login.pcapng')))
    pc = wp.parse_capture(read(os.path.join(FX, 'login.pcap')))
    exp = EXPECTED['login.pcapng']
    check('pcapng ok', ng['error'] is None and ng['format'] == 'pcapng' and ng['linkType'] == 1, ng['error'])
    check('pcapng frames', len(ng['frames']) == exp['frames'], len(ng['frames']))
    check('pcapng ns', ng['nsResolution'] is True)
    check('pcapng comments', [c['frame'] for c in ng['comments']] == [0, 18] and 'clear text' in ng['comments'][1]['text'],
          ng['comments'])
    check('pcapng digest', wp.capture_digest(ng['frames']) == exp['digest'])
    check('pcap digest = pcapng digest', pc['format'] == 'pcap' and wp.capture_digest(pc['frames']) == exp['digest'])
    check('pcap times', [f[0] // 1000 for f in pc['frames']] == [f[0] // 1000 for f in ng['frames']])
    # the same frames as a big-endian nanosecond pcap, gzip-compressed, reversed: the same digest
    be = pcap_of(list(reversed(ng['frames'])), '>', True)
    gz = gzip.compress(be, mtime=0)
    with tempfile.TemporaryDirectory() as t:
        p = os.path.join(t, 'x.pcap.gz')
        with open(p, 'wb') as f:
            f.write(gz)
        r = wp.read_capture(p)
        check('gzip be ns pcap', r['gzip'] and r['error'] is None and wp.capture_digest(r['frames']) == exp['digest'],
              r['error'])
        dg, n = tcd.file_digest(p)
        check('tool digest of a file', dg == exp['digest'] and n == exp['frames'])
        with open(p, 'wb') as f:
            f.write(b'\0' * 10)
        try:
            wp.read_capture(p, max_bytes=5)
            check('too large', False)
        except wp.CaptureError as e:
            check('too large', str(e) == 'tooLarge', e)
    # one frame less changes it; the empty capture has the digest of the empty string
    check('digest changes', wp.capture_digest(ng['frames'][1:]) != exp['digest'])
    check('empty digest', wp.capture_digest([]) == 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    data = read(os.path.join(FX, 'login.pcapng'))
    t = wp.parse_capture(data[:-7])
    check('truncated', t['error'] == 'truncated' and len(t['frames']) == exp['frames'] - 1, t['error'])
    check('not a capture', wp.parse_capture(b'GIF89a....')['error'] == 'notCapture')
    check('max frames', wp.parse_capture(data, max_frames=3)['error'] == 'tooManyFrames')
    post = [f for f in ng['frames'] if b'POST /login' in f[2]]
    check('post-only digest', wp.capture_digest(post) == EXPECTED['post-only']['digest'])


# ---- the probe -----------------------------------------------------------------------------------------------------------
def test_probe(record):
    with tempfile.TemporaryDirectory() as t:
        h = home_copy(t)
        rc, out, err = probe_run(h, [NONCE, 'captures/login.pcapng', 'captures/none.pcap', '../x', 'notes.txt'])
        check('probe rc', rc == 0, err)
        d = probe_json(out)
        p = os.path.join(FX, 'probe-output.json')
        if record:
            with open(p, 'w') as f:
                f.write(json.dumps(normalise(d), indent=2, sort_keys=True) + '\n')
        check('probe = recorded', normalise(d) == json.load(open(p)), 'differs from probe-output.json (--record?)')
        ws, cap = d['wireshark'], d['captures']
        check('probe digest', cap[0]['ok'] and cap[0]['digest'] == EXPECTED['login.pcapng']['digest'])
        check('probe capture', cap[0]['linkType'] == 'ETHERNET' and cap[0]['firstTime'] == 1768469400.0
              and cap[0]['lastTime'] == 1768469402.3777 and cap[0]['commentFrames'] == [0, 18]
              and cap[0]['comments'][1] == 'the login form, sent in clear text', cap[0])
        check('probe missing', cap[1] == {'path': 'captures/none.pcap', 'ok': False, 'error': 'missing'}, cap[1])
        check('probe bad path', d['problems'] == [{'target': '../x', 'error': 'badPath'}], d['problems'])
        check('probe last profile', ws['lastProfile'] == 'Lesson' and ws['recentFilters'] ==
              ['http.request.method == "POST"', 'dns'], ws['recentFilters'])
        df = ws['profiles'][0]
        host = [c for c in df['columns'] if c.get('field') == 'http.host']
        check('probe custom column', len(host) == 1 and host[0]['title'] == 'Host' and not host[0]['hidden'])
        check('probe hidden column', [c['title'] for c in df['columns'] if c['hidden']] == ['Length'])
        check('probe button', df['filterButtons'][0] == {'enabled': True, 'label': 'Logins', 'comment': 'HTTP form posts',
                                                         'filter': 'http.request.method == "POST"'},
              df['filterButtons'])
        check('probe colour rule', df['colorRules'][0]['background'] == '#ffcc00'
              and df['colorRules'][0]['disabled'] is False and df['colorRules'][1]['disabled'] is True)
        check('probe decode as', df['decodeAs'] == [{'table': 'tcp.port', 'value': '8080', 'protocol': 'HTTP'}])
        check('probe prefs allow-list', df['prefs'] == [
            {'name': 'nameres.mac_name', 'value': 'FALSE'}, {'name': 'recent.gui.time_format', 'value': 'UTC'},
            {'name': 'recent.gui.time_precision', 'value': 'AUTO'},
            {'name': 'tcp.relative_sequence_numbers', 'value': 'FALSE'}], df['prefs'])
        check('probe second profile', [p['name'] for p in ws['profiles']] == ['Default', 'Lesson'])
        # an empty home: Wireshark's defaults
        e = os.path.join(t, 'empty')
        os.mkdir(e)
        rc, out, _ = probe_run(e, [NONCE])
        d = probe_json(out)
        check('probe defaults', d['captures'] == [] and d['wireshark']['profiles'][0]['columnsSource'] == 'default'
              and len(d['wireshark']['profiles'][0]['columns']) == 7 and d['wireshark']['lastProfile'] is None)
        # the nonce on stdin; a bad nonce, a missing --, an unknown option
        rc, out, _ = probe_run(h, ['-', 'notes.txt'], stdin=(NONCE + '\n').encode())
        check('probe stdin nonce', rc == 0 and probe_json(out)['captures'] == [])
        # no target at all: the capture files under the home (not under .config or other hidden folders)
        rc, out, _ = probe_run(h, [NONCE])
        check('probe scan', [c['path'] for c in probe_json(out)['captures']] ==
              ['captures/live/login.pcapng', 'captures/login.pcapng'])
        # the targets after --; --queries before it, in either spelling
        rc, out, _ = probe_run(h, ['--queries=[]', '--', NONCE, 'captures/login.pcapng'])
        d = probe_json(out)
        check('probe --', d['wireshark']['dissected'] == [] and d['captures'][0]['ok'])
        for args in (['bad nonce!'], [], ['--x', NONCE], ['--queries']):
            rc, out, _ = probe_run(h, args)
            check('probe refuses %r' % args, rc == 2 and out == '')
        # queries: checked before tshark runs
        check('query ok', wp.query_problem(QUERIES[0]) is None)
        check('query macro', wp.query_problem(QUERIES[2]) == 'badFilter')
        check('query outside the home', wp.query_problem(QUERIES[3]) == 'badCapture')
        check('query not a capture', wp.query_problem(dict(QUERIES[0], capture='notes.txt')) == 'badCapture')
        check('query fields', wp.query_problem(dict(QUERIES[0], fields=['a b'])) == 'badFields')
        check('query long', wp.query_problem(dict(QUERIES[0], filter='x' * 201)) == 'badFilter')
        rc, out, _ = probe_run(h, [NONCE, '--queries', 'nope'])
        check('queries not json', probe_json(out)['wireshark']['dissected'] == [{'id': '', 'ok': False,
                                                                                  'error': 'badQueries'}])


def test_probe_tshark(record):
    if not TSHARK:
        skips.append('tshark: not installed (the image runs these)')
        return
    with tempfile.TemporaryDirectory() as t:
        h = home_copy(t)
        rc, out, err = probe_run(h, [NONCE, 'captures/login.pcapng', '--queries', json.dumps(QUERIES)])
        d = probe_json(out)
        p = os.path.join(FX, 'probe-output-queries.json')
        if record:
            with open(p, 'w') as f:
                f.write(json.dumps(normalise(d), indent=2, sort_keys=True) + '\n')
        check('queries = recorded', normalise(d) == json.load(open(p)), 'differs from probe-output-queries.json')
        q = {x['id']: x for x in d['wireshark']['dissected']}
        check('query posts', q['posts']['ok'] and q['posts']['count'] == 1 and q['posts']['columns'] == [
            {'field': 'frame.number', 'values': ['18']}, {'field': 'http.host', 'values': ['shop.example']},
            {'field': 'urlencoded-form.value', 'values': ['learner,hunter2']}], q['posts'])
        check('query dns', q['dns']['columns'] == [{'field': 'dns.qry.name', 'values': ['shop.example', 'shop.example']},
                                                   {'field': 'dns.a', 'values': ['198.51.100.20', '']}], q['dns'])
        check('query refused', q['bad']['error'] == 'badFilter' and q['other']['error'] == 'badCapture'
              and q['gone'] == {'id': 'gone', 'capture': 'captures/none.pcapng', 'ok': False, 'error': 'missing'})
        # tool_capture_digest with a filter: tshark's export, the probe's digest
        dg, n, ver = tcd.filtered(os.path.join(FX, 'login.pcapng'), EXPECTED['post-only']['filter'], TSHARK)
        check('export digest', dg == EXPECTED['post-only']['digest'] and n == 1, (dg, n))
        check('tshark version', ver.startswith('TShark (Wireshark) 4.4.'), ver)
        dg, n, _ = tcd.filtered(os.path.join(FX, 'login.pcapng'), 'tcp.port == 1', TSHARK)
        check('export nothing', n == 0 and dg == wp.capture_digest([]))
        # review P1: two passes, as Wireshark's window: a request's link to its response (a later frame) is there
        two = subprocess.run([TSHARK, '-n', '-2', '-r', os.path.join(FX, 'login.pcapng'), '-Y', 'http.response_in'],
                             capture_output=True, env=dict(os.environ, HOME=t)).stdout.decode().splitlines()
        dg, n, _ = tcd.filtered(os.path.join(FX, 'login.pcapng'), 'http.response_in', TSHARK)
        check('export two passes', n == len(two) and n >= 1, (n, len(two)))
        rc, out, err = probe_run(h, [NONCE, 'captures/login.pcapng', '--queries', json.dumps([
            {'id': 'linked', 'capture': 'captures/login.pcapng', 'filter': 'http.response_in',
             'fields': ['frame.number', 'http.response_in']}])])
        lq = probe_json(out)['wireshark']['dissected'][0]
        check('query two passes', lq['ok'] and lq['count'] == len(two) and all(lq['columns'][1]['values']), lq)
        # the learner exports the POST as pcap (µs): the same digest
        o = os.path.join(t, 'post.pcap')
        subprocess.run([TSHARK, '-n', '-r', os.path.join(FX, 'login.pcapng'), '-Y', EXPECTED['post-only']['filter'],
                        '-F', 'pcap', '-w', o], check=True, capture_output=True, env=dict(os.environ, HOME=t))
        r = wp.read_capture(o)
        check('pcap export digest', r['format'] == 'pcap' and wp.capture_digest(r['frames']) == EXPECTED['post-only']['digest'])


def test_capture_budget():
    """review P12: captures are read within a time and a byte budget of their own; past it a capture is listed, not read;
    an unchanged capture comes from the cache"""
    with tempfile.TemporaryDirectory() as t:
        h = home_copy(t)
        src = os.path.join(FX, 'login.pcapng')
        size = os.path.getsize(src)
        names = []
        for i in range(6):
            n = 'captures/many/c%d.pcapng' % i
            os.makedirs(os.path.dirname(os.path.join(h, n)), exist_ok=True)
            shutil.copyfile(src, os.path.join(h, n))
            names.append(n)
        old = dict(wp.LIM)
        try:
            wp.LIM['captureTotalBytes'] = size * 4
            got = wp.read_captures(h, names, {})
            check('budget: the first four read', [c['ok'] for c in got] == [True] * 4 + [False] * 2, got)
            check('budget: the rest listed', [c.get('error') for c in got[4:]] == ['noBudget'] * 2
                  and all(c['size'] == size and 'savedAt' in c for c in got[4:]), got[4:])
            wp.LIM['captureTotalBytes'] = old['captureTotalBytes']
            wp.LIM['capturesMs'] = -1
            cache = {}
            got = wp.read_captures(h, names, cache)
            check('time: none read past the budget', [c.get('error') for c in got] == ['noTime'] * 6, got)
            wp.LIM['capturesMs'] = old['capturesMs']
            first = wp.read_captures(h, names[:1], cache)
            wp.LIM['capturesMs'] = -1
            again = wp.read_captures(h, names[:1], cache)
            check('cache: an unchanged capture is answered again', again == first and again[0]['ok'], again)
            with open(os.path.join(h, names[0]), 'ab') as f:
                f.write(b'\0')
            changed = wp.read_captures(h, names[:1], cache)
            check('cache: a changed one is not', changed[0].get('error') == 'noTime', changed)
        finally:
            wp.LIM.clear()
            wp.LIM.update(old)


# ---- the extcap ---------------------------------------------------------------------------------------------------------
def replay(home, args, fifo_read=False):
    cmd = [sys.executable, '-I', '-S', REPLAY] + args
    env = {'HOME': home, 'PATH': os.environ.get('PATH', '/usr/bin:/bin')}
    if not fifo_read:
        p = subprocess.run(cmd, capture_output=True, env=env, timeout=30)
        return p.returncode, p.stdout.decode(), p.stderr.decode(), None
    fifo = os.path.join(home, 'fifo')
    os.mkfifo(fifo)
    buf = io.BytesIO()

    def reader():
        with open(fifo, 'rb') as f:
            buf.write(f.read())

    th = threading.Thread(target=reader)
    th.start()
    p = subprocess.run(cmd + ['--fifo', fifo], capture_output=True, env=env, timeout=30)
    th.join(10)
    os.unlink(fifo)
    return p.returncode, p.stdout.decode(), p.stderr.decode(), buf.getvalue()


def replay_in_process(home, iface, max_packets, max_bytes):
    """noema-replay's capture() in this process, looping with no pause at the highest speed, with its total bounds set to
    these: (the frames written, its exit code, its stderr), and an exception if one was raised"""
    import contextlib
    import importlib.machinery
    import importlib.util
    loader = importlib.machinery.SourceFileLoader('noema_replay_t', REPLAY)
    spec = importlib.util.spec_from_loader('noema_replay_t', loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    mod.MAX_REPLAY_PACKETS, mod.MAX_REPLAY_BYTES, mod.MAX_PPS, mod.LOOP_PAUSE_S = max_packets, max_bytes, 10 ** 6, 0.0
    fifo = os.path.join(home, 'fifo-bound')
    os.mkfifo(fifo)
    buf = io.BytesIO()
    th = threading.Thread(target=lambda: buf.write(open(fifo, 'rb').read()))
    th.start()
    err = io.StringIO()
    old_home = os.environ.get('HOME')
    os.environ['HOME'] = home
    try:
        with contextlib.redirect_stderr(err):
            rc = mod.capture(iface, fifo, 100.0, True, 0.0, None)
        th.join(10)
        return (wp.parse_capture(buf.getvalue())['frames'], rc, err.getvalue()), None
    except Exception as e:  # noqa: BLE001 (reported by the test)
        return ([], -1, ''), repr(e)
    finally:
        if old_home is None:
            os.environ.pop('HOME', None)
        else:
            os.environ['HOME'] = old_home
        os.unlink(fifo)


def test_extcap():
    with tempfile.TemporaryDirectory() as t:
        h = home_copy(t)
        shutil.copy(os.path.join(FX, 'login.pcap'), os.path.join(h, 'captures', 'live', 'old.pcap'))
        with open(os.path.join(h, 'captures', 'live', 'notes.txt'), 'w') as f:
            f.write('not a capture')
        rc, out, _, _ = replay(h, ['--extcap-interfaces', '--extcap-version=4.4'])
        lines = out.splitlines()
        check('interfaces', rc == 0 and lines[0].startswith('extcap {version=1.0}') and lines[1:] == [
            'interface {value=noema-replay-login.pcapng}{display=Lesson traffic: login.pcapng}',
            'interface {value=noema-replay-old.pcap}{display=Lesson traffic: old.pcap}'], out)
        rc, out, _, _ = replay(h, ['--extcap-interface', 'noema-replay-login.pcapng', '--extcap-dlts'])
        check('dlts', rc == 0 and out.startswith('dlt {number=1}{name=EN10MB}'), out)
        rc, out, _, _ = replay(h, ['--extcap-interface', 'noema-replay-nope', '--extcap-dlts'])
        check('dlts unknown', rc == 2)
        rc, out, _, _ = replay(h, ['--extcap-interface', 'noema-replay-login.pcapng', '--extcap-config'])
        calls = [ln.split('{call=')[1].split('}')[0] for ln in out.splitlines() if ln.startswith('arg ')]
        check('config', rc == 0 and calls == ['--speed', '--loop', '--max-gap'], out)
        check('config says no capture filters', 'Capture filters are not supported' in out and 'type=string' not in out, out)
        # a whole replay at 50× (about 50 ms): every frame, the same bytes, live times
        rc, _o, err, data = replay(h, ['--extcap-interface', 'noema-replay-login.pcapng', '--capture', '--speed', '50'],
                                   True)
        r = wp.parse_capture(data)
        check('replay', rc == 0 and r['error'] is None and r['format'] == 'pcap' and r['nsResolution'], (rc, err))
        check('replay frames', wp.capture_digest(r['frames']) == EXPECTED['login.pcapng']['digest'], len(r['frames']))
        check('replay is now', r['frames'] and r["frames"][0][0] > 1_770_000_000 * 10 ** 9)
        # a loop stopped after 50 frames
        rc, _o, err, data = replay(h, ['--extcap-interface', 'noema-replay-old.pcap', '--capture', '--speed', '100',
                                       '--loop', '--count', '50'], True)
        r = wp.parse_capture(data)
        check('loop', rc == 0 and len(r['frames']) == 50 and r['frames'][34][2] == r['frames'][0][2], (rc, err))
        # review P14: a loop with no pause at the highest speed is still bounded (MAX_PPS, LOOP_PAUSE_S)
        import time as _t
        t0 = _t.monotonic()
        rc, _o, err, data = replay(h, ['--extcap-interface', 'noema-replay-old.pcap', '--capture', '--speed', '100',
                                       '--max-gap', '0', '--loop', '--count', '400'], True)
        took = _t.monotonic() - t0
        r = wp.parse_capture(data)
        # 400 packets: 399 gaps of at least 1/MAX_PPS and 11 loop pauses of LOOP_PAUSE_S
        floor = 399 / 2000 + (400 // 35) * 0.1
        check('flood floor', rc == 0 and len(r['frames']) == 400 and took >= floor * 0.9, (rc, took, floor))
        rc, _o, err, _d = replay(h, ['--extcap-interface', 'noema-replay-login.pcapng', '--capture',
                                     '--extcap-capture-filter', 'tcp port 80', '--fifo', os.path.join(t, 'f')])
        check('capture filter refused', rc == 4 and 'display filter' in err, (rc, err))
        # review 2 P14: one capture stops after MAX_REPLAY_PACKETS packets or MAX_REPLAY_BYTES bytes, loop or not (the
        # module's limits made small here, the replay run in this process)
        for limit, (pk, by) in (('packets', (60, 1 << 30)), ('bytes', (10 ** 6, 3000))):
            got, rc_err = replay_in_process(h, 'noema-replay-old.pcap', pk, by)
            frames, rc, err = got
            if limit == 'packets':
                check('total bound: packets', rc == 0 and len(frames) == 60 and 'stopped after 60 packets' in err,
                      (rc, len(frames), err))
            else:
                sent = sum(len(f[2]) for f in frames)
                check('total bound: bytes', rc == 0 and by - 1600 < sent <= by and 'stopped after %d packets' % len(frames)
                      in err, (rc, len(frames), sent, err))
            check('total bound: no error (%s)' % limit, rc_err is None, rc_err)


def main(argv):
    record = '--record' in argv
    test_reader()
    test_probe(record)
    test_probe_tshark(record)
    test_capture_budget()
    test_extcap()
    gen = subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'make_wireshark_fixtures.py'), '--check'],
                         capture_output=True, text=True)
    check('fixtures are what the script makes', gen.returncode == 0, gen.stdout)
    if os.environ.get('NOEMA_REQUIRE_TSHARK') and skips:
        fails.extend(skips)
    for s in skips:
        print('skip: ' + s)
    for f in fails:
        print('FAIL: ' + f)
    print('tool_capture_digest: %d passed, %d failed, %d skipped' % (passes[0], len(fails), len(skips)))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
