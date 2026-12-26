#!/usr/bin/python3 -IS
"""The probe of a wireshark@1 workspace (plan phase 5 §2d; cloud/runner/images/wireshark/PROBE.md).

    /opt/noema/probe/wireshark <nonce|-> [<target>…] [--queries <json>]

Run by the runner (Workspaces.exec, as the learner, uid 65532, in the learner's own sandbox) with a fresh nonce; `-` reads
the nonce from the first line of stdin instead (it then never shows in the process list). It prints exactly one line:

    NOEMA-PROBE <nonce> <json>

It reads and never writes in the home: the learner's Wireshark profiles (~/.config/wireshark), the recent state, the
capture files the task names as targets (home-relative paths, checked again here; with no target at all, the capture
files under the home) with its own pcap/pcapng reader, and, when the task gives author queries, runs tshark on them (-n,
no Lua plugins of the learner's, no extcaps, an empty personal folder in /tmp, removed afterwards). tshark runs two passes
(-2), as Wireshark's window does, so fields that need later frames (http.response_in, dns.response_in, http.time…) are
there too (review P1).

Captures are read within a budget of their own (review P12): at most LIM['capturesMs'] of the probe's time and
LIM['captureTotalBytes'] read in all, the targets in their order; a capture past either is listed with error noTime or
noBudget (it is not read), so the probe always answers within its time. A capture read before, unchanged (its path, size
and mtime), is answered from a small cache in /tmp (the probe's own, in the learner's sandbox; the learner could forge it
as they could forge the output: docs/adr/074 "Accepted risks").

The pcap/pcapng reader (read_capture, capture_digest) is pure Python, stdlib only, and is shared: the extcap noema-replay
imports it from here, and tools/tool_capture_digest.py loads this file by its path.
"""
import gzip
import hashlib
import io
import json
import os
import re
import struct
import subprocess
import sys
import time

# ---- limits -------------------------------------------------------------------------------------------------------------
LIM = {
    'targets': 8,  # target paths
    'captures': 20,  # capture files read
    'captureBytes': 50 * 1024 * 1024,  # per capture file (on disk; a gzip's content too)
    'frames': 1_000_000,  # per capture file
    'comments': 20,  # comments kept per capture (the section's and the frames')
    'profiles': 21,  # Default and at most 20 more (src/contracts/probe-wireshark.ts WIRESHARK_LIM.profiles)
    'columns': 64,
    'buttons': 64,
    'filters': 64,
    'colorRules': 128,
    'decodeAs': 64,
    'recentFilters': 32,
    'str': 400,  # characters of a string
    'queries': 5,
    'queryFilter': 200,
    'queryFields': 8,
    'queryRows': 50,
    'queryMs': 8000,  # per query
    'totalMs': 18000,  # the whole probe stops starting new work after this
    'capturesMs': 12000,  # captures are not started past this (review P12), so the queries keep some of the time
    'captureTotalBytes': 128 * 1024 * 1024,  # bytes of captures read by one probe, in all (review P12)
    'cacheEntries': 40,  # captures remembered in the cache
    'prefFileBytes': 512 * 1024,
}
PATH_RE = re.compile(r'^(?!\.noema(?:/|$))(?!.*(?:^|/)\.\.?(?:/|$))[A-Za-z0-9._+-]+(?:/[A-Za-z0-9._+-]+)*$')
CAPTURE_EXT = ('.pcapng', '.pcap', '.cap', '.pcapng.gz', '.pcap.gz', '.ntar')
FIELD_RE = re.compile(r'^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$')
PROFILE_RE = re.compile(r'^[^/\x00-\x1f]{1,100}$')
# preferences a task may check (others are dropped); values are kept as the strings Wireshark writes
PREF_ALLOW = (
    'nameres.mac_name', 'nameres.network_name', 'nameres.transport_name', 'nameres.dns_pkt_addr_resolution',
    'nameres.use_external_name_resolver', 'nameres.vlan_name', 'nameres.ss7_pc_name',
    'tcp.relative_sequence_numbers', 'tcp.analyze_sequence_numbers', 'tcp.desegment_tcp_streams',
    'tcp.calculate_timestamps', 'tcp.track_bytes_in_flight', 'tcp.check_checksum', 'udp.check_checksum',
    'ip.defragment', 'ip.check_checksum', 'http.desegment_headers', 'http.desegment_body', 'http.dechunk_body',
    'http.decompress_body', 'tls.keylog_file', 'tls.desegment_ssl_records', 'dns.desegment_dns_messages',
    'gui.packet_list_separator.enabled', 'gui.max_export_objects', 'gui.qt.show_selected_packet',
    'gui.interfaces_show_hidden', 'gui.filter_expressions.show_in_toolbar', 'protocols.display_hidden_proto_items',
)
# keys of a profile's own `recent` file (written on exit only)
RECENT_ALLOW = ('gui.time_format', 'gui.time_precision', 'gui.seconds_format', 'gui.packet_list_colorize',
                'gui.bytes_view', 'gui.packet_diagram_show')
# Wireshark 4.4's default columns, when a profile's preferences do not set gui.column.format
DEFAULT_COLUMNS = (('No.', '%m'), ('Time', '%t'), ('Source', '%s'), ('Destination', '%d'), ('Protocol', '%p'),
                   ('Length', '%L'), ('Info', '%i'))

T0 = time.monotonic()


def elapsed_ms():
    return int((time.monotonic() - T0) * 1000)


def cap(s, n=None):
    s = '' if s is None else str(s)
    n = n or LIM['str']
    return s[:n]


# ======================================================================================================================
# the capture reader: pcap (µs and ns, both byte orders) and pcapng (every section, its interfaces' if_tsresol, EPB, SPB
# and the obsolete PB, comments), optionally gzip-compressed (Wireshark writes .pcapng.gz). Frames are (time ns,
# interface link type, captured bytes).
# ======================================================================================================================
class CaptureError(Exception):
    pass


def _open_bytes(path, max_bytes):
    with open(path, 'rb') as f:
        head = f.read(max_bytes + 1)
    if len(head) > max_bytes:
        raise CaptureError('tooLarge')
    if head[:2] == b'\x1f\x8b':
        try:
            with gzip.GzipFile(fileobj=io.BytesIO(head)) as g:
                data = g.read(max_bytes + 1)
        except (OSError, EOFError) as e:
            raise CaptureError('badGzip') from e
        if len(data) > max_bytes:
            raise CaptureError('tooLarge')
        return data, True
    return head, False


def parse_capture(data, max_frames=LIM['frames']):
    """-> dict(format, linkType, frames=[(ns, linktype, bytes)], comments=[...], error=None|str). Pure."""
    out = {'format': None, 'linkType': None, 'frames': [], 'comments': [], 'error': None, 'nsResolution': False}
    if len(data) < 4:
        out['error'] = 'notCapture'
        return out
    magic = data[:4]
    pcap = {b'\xd4\xc3\xb2\xa1': ('<', False), b'\xa1\xb2\xc3\xd4': ('>', False),
            b'\x4d\x3c\xb2\xa1': ('<', True), b'\xa1\xb2\x3c\x4d': ('>', True)}
    if magic in pcap:
        _parse_pcap(data, out, *pcap[magic], max_frames)
    elif magic == b'\x0a\x0d\x0d\x0a':
        _parse_pcapng(data, out, max_frames)
    else:
        out['error'] = 'notCapture'
    return out


def _parse_pcap(data, out, e, ns, max_frames):
    out['format'] = 'pcap'
    out['nsResolution'] = ns
    if len(data) < 24:
        out['error'] = 'truncated'
        return
    _maj, _min, _tz, _sig, snaplen, network = struct.unpack(e + 'HHiIII', data[4:24])
    lt = network & 0x0FFFFFFF
    out['linkType'] = lt
    off, n = 24, len(data)
    while off < n:
        if off + 16 > n:
            out['error'] = 'truncated'
            return
        sec, frac, incl, _orig = struct.unpack(e + 'IIII', data[off:off + 16])
        off += 16
        if incl > 0x4000000 or off + incl > n:
            out['error'] = 'truncated'
            return
        if len(out['frames']) >= max_frames:
            out['error'] = 'tooManyFrames'
            return
        out['frames'].append((sec * 1_000_000_000 + (frac if ns else frac * 1000), lt, data[off:off + incl]))
        off += incl


def _tsresol_ns(b):
    """if_tsresol -> (numerator, denominator) such that ns = ts * num // den"""
    if b & 0x80:
        return 1_000_000_000, 1 << (b & 0x7F)
    p = b & 0x7F
    return (10 ** (9 - p), 1) if p <= 9 else (1, 10 ** (p - 9))


def _options(body, e):
    """pcapng options -> [(code, value bytes)]"""
    res, off = [], 0
    while off + 4 <= len(body):
        code, ln = struct.unpack(e + 'HH', body[off:off + 4])
        off += 4
        if code == 0:
            break
        res.append((code, body[off:off + ln]))
        off += (ln + 3) & ~3
    return res


def _comment(v):
    return cap(v.decode('utf-8', 'replace').rstrip('\x00'))


def _parse_pcapng(data, out, max_frames):
    out['format'] = 'pcapng'
    off, n = 0, len(data)
    e = '<'
    ifaces = []  # (linktype, snaplen, num, den)
    while off < n:
        if off + 12 > n:
            out['error'] = 'truncated'
            return
        btype = data[off:off + 4]
        if btype == b'\x0a\x0d\x0d\x0a':  # section header: its own byte order
            bom = data[off + 8:off + 12]
            if bom == b'\x4d\x3c\x2b\x1a':
                e = '<'
            elif bom == b'\x1a\x2b\x3c\x4d':
                e = '>'
            else:
                out['error'] = 'badSection'
                return
            ifaces = []
        (btype_i, blen) = struct.unpack(e + 'II', data[off:off + 8])
        if blen < 12 or blen % 4 or off + blen > n:
            out['error'] = 'truncated'
            return
        body = data[off + 8:off + blen - 4]
        if btype_i == 0x0A0D0D0A:
            if len(body) >= 16:
                for code, v in _options(body[16:], e):
                    if code == 1 and len(out['comments']) < LIM['comments']:
                        out['comments'].append({'frame': 0, 'text': _comment(v)})
        elif btype_i == 1:  # interface description
            if len(body) < 8:
                out['error'] = 'badBlock'
                return
            lt, _res, snap = struct.unpack(e + 'HHI', body[:8])
            num, den = 1000, 1  # default: microseconds
            for code, v in _options(body[8:], e):
                if code == 9 and len(v) >= 1:
                    num, den = _tsresol_ns(v[0])
            ifaces.append((lt, snap, num, den))
            if out['linkType'] is None:
                out['linkType'] = lt
            if num < 1000 * den:  # finer than microseconds
                out['nsResolution'] = True
        elif btype_i in (6, 2, 3):  # enhanced, obsolete and simple packet blocks
            if btype_i == 3:
                if len(body) < 4 or not ifaces:
                    out['error'] = 'badBlock'
                    return
                (orig,) = struct.unpack(e + 'I', body[:4])
                lt, snap, num, den = ifaces[0]
                incl = min(orig, snap or orig, len(body) - 4)
                pkt, ts, opts = body[4:4 + incl], 0, b''
            else:
                if len(body) < 20:
                    out['error'] = 'badBlock'
                    return
                if btype_i == 6:
                    iid, th, tl, incl, _orig = struct.unpack(e + 'IIIII', body[:20])
                else:
                    iid, _drops, th, tl, incl, _orig = struct.unpack(e + 'HHIIII', body[:20])
                if iid >= len(ifaces) or 20 + incl > len(body):
                    out['error'] = 'badBlock'
                    return
                lt, snap, num, den = ifaces[iid]
                pkt = body[20:20 + incl]
                ts = ((th << 32) | tl) * num // den
                opts = body[20 + ((incl + 3) & ~3):]
            if len(out['frames']) >= max_frames:
                out['error'] = 'tooManyFrames'
                return
            out['frames'].append((ts, lt, pkt))
            for code, v in _options(opts, e):
                if code == 1 and len(out['comments']) < LIM['comments']:
                    out['comments'].append({'frame': len(out['frames']), 'text': _comment(v)})
        off += blen


def frame_hashes(frames):
    return [hashlib.sha256(f[2]).hexdigest() for f in frames]


def capture_digest(frames):
    """sha256 (hex) of the sorted per-frame sha256 hex values joined by "\\n": the frames' captured bytes only, so the
    order, the timestamps, the file format (pcap/pcapng, µs/ns, gzip) and comments do not change it."""
    return hashlib.sha256('\n'.join(sorted(frame_hashes(frames))).encode('ascii')).hexdigest()


def read_capture(path, max_bytes=LIM['captureBytes'], max_frames=LIM['frames']):
    """-> parse_capture's dict plus gzip; raises CaptureError for an unreadable or too large file"""
    try:
        data, gz = _open_bytes(path, max_bytes)
    except OSError as e:
        raise CaptureError('unreadable') from e
    res = parse_capture(data, max_frames)
    res['gzip'] = gz
    return res


def seconds(ns):
    """ns since the epoch -> seconds (float, µs precision)"""
    return round(ns / 1e9, 6)


# libpcap's names of the common link types (pcap-linktype(7)); others are "LINKTYPE_<n>"
LINK_NAMES = {0: 'NULL', 1: 'ETHERNET', 101: 'RAW', 105: 'IEEE802_11', 113: 'LINUX_SLL', 127: 'IEEE802_11_RADIOTAP',
              228: 'IPV4', 229: 'IPV6', 276: 'LINUX_SLL2'}


def link_name(lt):
    return None if lt is None else LINK_NAMES.get(lt, 'LINKTYPE_%d' % lt)


CACHE = '/tmp/noema-probe-wireshark-cache.json'


def load_cache():
    try:
        with open(CACHE, 'rb') as f:
            c = json.loads(f.read(4 * 1024 * 1024).decode('utf-8'))
        return c if isinstance(c, dict) else {}
    except (OSError, ValueError):
        return {}


def save_cache(c):
    try:
        keep = dict(list(c.items())[-LIM['cacheEntries']:])
        tmp = CACHE + '.%d' % os.getpid()
        with open(tmp, 'w') as f:
            json.dump(keep, f, separators=(',', ':'))
        os.replace(tmp, CACHE)
    except OSError:
        pass


def read_captures(home, names, cache):
    """the summaries of `names`, in order, within the probe's capture budget (time and bytes, review P12); a capture read
    before with the same size and mtime comes from `cache`"""
    out, used = [], 0
    for rel in names:
        p = os.path.join(home, rel)
        try:
            st = os.stat(p)
        except OSError:
            st = None
        key = '%s\0%s\0%d\0%d\0%d' % (home, rel, st.st_ino, st.st_size, st.st_mtime_ns) if st else None
        if key and key in cache and isinstance(cache[key], dict):
            out.append(cache[key])
            continue
        if st and os.path.isfile(p):
            if elapsed_ms() > LIM['capturesMs']:
                out.append({'path': rel, 'ok': False, 'error': 'noTime', 'size': st.st_size,
                            'savedAt': round(st.st_mtime, 3)})
                continue
            if used + min(st.st_size, LIM['captureBytes']) > LIM['captureTotalBytes']:
                out.append({'path': rel, 'ok': False, 'error': 'noBudget', 'size': st.st_size,
                            'savedAt': round(st.st_mtime, 3)})
                continue
            used += min(st.st_size, LIM['captureBytes'])
        item = capture_summary(home, rel, st)
        if key:
            cache[key] = item
        out.append(item)
    return out


def capture_summary(home, rel, st=None):
    p = os.path.join(home, rel)
    item = {'path': rel, 'ok': False}
    try:
        st = st or os.stat(p)
    except OSError:
        item['error'] = 'missing'
        return item
    if not os.path.isfile(p):
        item['error'] = 'notFile'
        return item
    item['size'] = st.st_size
    item['savedAt'] = round(st.st_mtime, 3)
    try:
        r = read_capture(p)
    except CaptureError as e:
        item['error'] = str(e)
        return item
    fr = r['frames']
    item.update({
        'format': r['format'], 'gzip': r['gzip'], 'linkType': link_name(r['linkType']), 'linkTypeNumber': r['linkType'],
        'frames': len(fr),
        'firstTime': seconds(min(f[0] for f in fr)) if fr else None,
        'lastTime': seconds(max(f[0] for f in fr)) if fr else None,
        'comments': [c['text'] for c in r['comments']],
        'commentFrames': [c['frame'] for c in r['comments']],
    })
    if r['error']:
        item['error'] = r['error']
        return item
    item['digest'] = capture_digest(fr)
    item['ok'] = True
    return item


# ======================================================================================================================
# profiles
# ======================================================================================================================
def _read_text(p):
    try:
        with open(p, 'rb') as f:
            b = f.read(LIM['prefFileBytes'] + 1)
    except OSError:
        return None
    return b[:LIM['prefFileBytes']].decode('utf-8', 'replace')


def parse_prefs(text):
    """Wireshark's `name: value` files (preferences, recent, recent_common): continuation lines start with white space;
    `#` comments. -> {name: value} (a repeated key keeps every value in a list under the key + '[]')."""
    res, key = {}, None
    for line in (text or '').splitlines():
        if not line.strip() or line.lstrip().startswith('#'):
            if not line.strip():
                key = None
            continue
        if line[0] in ' \t' and key:
            res[key] = (res[key] + ' ' + line.strip()).strip()
            continue
        m = re.match(r'^([A-Za-z0-9_.\-]+):\s?(.*)$', line)
        if not m:
            key = None
            continue
        key, val = m.group(1), m.group(2).strip()
        res.setdefault(key + '[]', []).append(val)
        res[key] = val
    return res


def _quoted_list(s):
    """the strings of `"a", "b", …` (Wireshark's list prefs), with \\" and \\\\ unescaped"""
    return [m.group(1).replace('\\"', '"').replace('\\\\', '\\') for m in re.finditer(r'"((?:[^"\\]|\\.)*)"', s or '')]


def parse_column_format(fmt):
    """%Cus:<fields>:<occurrence>:<R|U> -> custom column; other % formats as they are"""
    col = {'format': cap(fmt)}
    m = re.match(r'^%Cus:(.*?)(?::(-?\d+))?(?::([RUru]))?$', fmt)
    if m:
        col.update({'format': '%Cus', 'field': cap(m.group(1)), 'occurrence': int(m.group(2) or 0),
                    'resolved': (m.group(3) or 'R').upper() == 'R'})
    return col


def parse_columns(prefs):
    raw = prefs.get('gui.column.format')
    pairs = _quoted_list(raw) if raw else None
    if pairs and len(pairs) % 2 == 0:
        items = [(pairs[i], pairs[i + 1]) for i in range(0, len(pairs), 2)]
        source = 'profile'
    else:
        items, source = list(DEFAULT_COLUMNS), 'default'
    hidden_idx = set()
    if prefs.get('gui.column.hide'):
        for t in prefs['gui.column.hide'].split(','):
            if t.strip().isdigit():
                hidden_idx.add(int(t.strip()))
    hidden_fmt = set(x.strip() for x in (prefs.get('gui.column.hidden') or '').split(',') if x.strip())
    cols = []
    for i, (title, fmt) in enumerate(items[:LIM['columns']], 1):
        c = {'title': cap(title)}
        c.update(parse_column_format(fmt))
        c['hidden'] = i in hidden_idx or (not hidden_idx and fmt in hidden_fmt)
        cols.append(c)
    return cols, source


def _uat_fields(line):
    """a UAT line: "a","b",… with \\xNN escapes in each quoted field"""
    out = []
    for m in re.finditer(r'"((?:[^"\\]|\\.)*)"', line):
        s = re.sub(r'\\x([0-9A-Fa-f]{2})', lambda x: chr(int(x.group(1), 16)), m.group(1))
        out.append(s.replace('\\"', '"').replace('\\\\', '\\'))
    return out


def parse_dfilter_buttons(text):
    res = []
    for line in (text or '').splitlines():
        if not line.startswith('"'):
            continue
        f = _uat_fields(line)
        if len(f) >= 3:
            res.append({'enabled': f[0].upper() == 'TRUE', 'label': cap(f[1]), 'filter': cap(f[2]),
                        'comment': cap(f[3]) if len(f) > 3 else ''})
    return res[:LIM['buttons']]


def parse_dfilters(text):
    res = []
    for line in (text or '').splitlines():
        m = re.match(r'^\s*"((?:[^"\\]|\\.)*)"\s*(.*)$', line)
        if m:
            res.append({'name': cap(m.group(1).replace('\\"', '"')), 'filter': cap(m.group(2).strip())})
    return res[:LIM['filters']]


def _rgb(s):
    try:
        r, g, b = (int(x) for x in s.split(','))
    except ValueError:
        return None
    return '#%02x%02x%02x' % (r >> 8, g >> 8, b >> 8)


def parse_colorfilters(text):
    res = []
    for line in (text or '').splitlines():
        m = re.match(r'^(!?)@(.*?)@(.*)@\[(\d+,\d+,\d+)\]\[(\d+,\d+,\d+)\]\s*$', line)
        if m:
            res.append({'name': cap(m.group(2)), 'filter': cap(m.group(3)), 'disabled': m.group(1) == '!',
                        'background': _rgb(m.group(4)), 'foreground': _rgb(m.group(5))})
    return res[:LIM['colorRules']]


def parse_decode_as(text):
    res = []
    for line in (text or '').splitlines():
        m = re.match(r'^decode_as_entry:\s*(.*)$', line)
        if m:
            f = [x.strip() for x in m.group(1).split(',')]
            if len(f) >= 4:
                res.append({'table': cap(f[0]), 'value': cap(f[1]), 'protocol': cap(f[3])})
    return res[:LIM['decodeAs']]


def read_profile(name, d):
    prefs = parse_prefs(_read_text(os.path.join(d, 'preferences')))
    recent = parse_prefs(_read_text(os.path.join(d, 'recent')))
    cols, source = parse_columns(prefs)
    p = {
        'name': cap(name),
        'columns': cols,
        'columnsSource': source,
        'filterButtons': parse_dfilter_buttons(_read_text(os.path.join(d, 'dfilter_buttons'))),
        'displayFilters': parse_dfilters(_read_text(os.path.join(d, 'dfilters'))),
        'colorRules': parse_colorfilters(_read_text(os.path.join(d, 'colorfilters'))),
        'colorRulesSource': 'profile' if os.path.isfile(os.path.join(d, 'colorfilters')) else 'default',
        'decodeAs': parse_decode_as(_read_text(os.path.join(d, 'decode_as_entries'))),
        'prefs': sorted([{'name': k, 'value': cap(prefs[k])} for k in PREF_ALLOW if k in prefs]
                        + [{'name': 'recent.' + k, 'value': cap(recent[k])} for k in RECENT_ALLOW if k in recent],
                        key=lambda x: x['name']),
    }
    return p


def read_profiles(conf):
    res = [read_profile('Default', conf)]
    pd = os.path.join(conf, 'profiles')
    try:
        names = sorted(os.listdir(pd))
    except OSError:
        names = []
    for n in names:
        if len(res) >= LIM['profiles']:
            break
        if PROFILE_RE.match(n) and os.path.isdir(os.path.join(pd, n)) and not os.path.islink(os.path.join(pd, n)):
            res.append(read_profile(n, os.path.join(pd, n)))
    return res


def read_recent_common(conf):
    rc = parse_prefs(_read_text(os.path.join(conf, 'recent_common')))
    filters = []
    for v in rc.get('recent.display_filter[]', []):
        if v and v not in filters:
            filters.append(cap(v))
    return (cap(rc['gui.last_used_profile']) if rc.get('gui.last_used_profile') else None,
            filters[:LIM['recentFilters']])


# ======================================================================================================================
# author queries: tshark -r <capture> -Y <filter> -T fields -e … (-n, the learner's personal folder hidden)
# ======================================================================================================================
def query_problem(q):
    """why an author query is refused (None: it is fine): {id, capture, filter, fields}, as
    src/contracts/probe-wireshark.ts (wiresharkQueriesProblem) checks it when the task is published"""
    if not isinstance(q, dict):
        return 'notObject'
    if not isinstance(q.get('id'), str) or not re.match(r'^[A-Za-z0-9_-]{1,40}$', q['id']):
        return 'badId'
    c = q.get('capture')
    if not (isinstance(c, str) and PATH_RE.match(c) and not c.startswith('-') and len(c) <= 200
            and c.lower().endswith(CAPTURE_EXT)):
        return 'badCapture'
    flt = q.get('filter', '')
    if not isinstance(flt, str) or len(flt) > LIM['queryFilter'] or '$' in flt or any(ord(ch) < 32 for ch in flt):
        return 'badFilter'
    fields = q.get('fields')
    if (not isinstance(fields, list) or not 1 <= len(fields) <= LIM['queryFields']
            or not all(isinstance(f, str) and FIELD_RE.match(f) for f in fields)):
        return 'badFields'
    return None


def run_query(home, q, tshark, sandbox_home):
    """-> {id, capture, ok, count, truncated, columns: [{field, values}]} or {…, ok: false, error}"""
    res = {'id': q['id'], 'capture': q['capture'], 'ok': False}
    if not os.path.isfile(os.path.join(home, q['capture'])):
        res['error'] = 'missing'
        return res
    # -2: two passes, as Wireshark's window, so a filter on http.response_in or dns.response_in keeps what it shows (review P1)
    cmd = [tshark, '-n', '-2', '-r', os.path.join(home, q['capture']), '-T', 'fields', '-E', 'separator=/t',
           '-E', 'occurrence=a', '-E', 'aggregator=,', '-E', 'quote=n']
    if q.get('filter'):
        cmd += ['-Y', q['filter']]
    for f in q['fields']:
        cmd += ['-e', f]
    env = {'PATH': '/usr/bin:/bin', 'HOME': sandbox_home, 'XDG_CONFIG_HOME': sandbox_home, 'LANG': 'C.UTF-8',
           'WIRESHARK_EXTCAP_DIR': '/opt/noema/empty', 'TMPDIR': '/tmp'}
    budget = min(LIM['queryMs'], LIM['totalMs'] - elapsed_ms())
    if budget <= 500:
        res['error'] = 'noTime'
        return res
    try:
        p = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, timeout=budget / 1000, env=env,
                           cwd=sandbox_home)
    except subprocess.TimeoutExpired:
        res['error'] = 'timeout'
        return res
    except OSError:
        res['error'] = 'noTshark'
        return res
    if p.returncode != 0:
        err = p.stderr.decode('utf-8', 'replace').strip().splitlines()
        res['error'] = 'tshark'
        res['message'] = cap(err[-1] if err else '', 200)
        return res
    lines = p.stdout.decode('utf-8', 'replace').splitlines()
    rows = [ln.split('\t') for ln in lines[:LIM['queryRows']]]
    res.update({'ok': True, 'count': len(lines), 'truncated': len(lines) > LIM['queryRows'],
                'columns': [{'field': f, 'values': [cap(r[i] if i < len(r) else '', 200) for r in rows]}
                            for i, f in enumerate(q['fields'])]})
    return res


# ======================================================================================================================
def scan_captures(home):
    """the capture files under the home (no hidden folders, depth ≤ 4), when the runner names no targets"""
    found = []
    for root, dirs, files in os.walk(home):
        rel = os.path.relpath(root, home)
        depth = 0 if rel == '.' else rel.count('/') + 1
        dirs[:] = sorted(d for d in dirs if not d.startswith('.') and depth < 4)
        for f in sorted(files):
            p = f if rel == '.' else rel + '/' + f
            if f.lower().endswith(CAPTURE_EXT) and PATH_RE.match(p):
                found.append(p)
                if len(found) >= LIM['captures']:
                    return sorted(found)
    return sorted(found)


USAGE = 'usage: wireshark <nonce|-> [<capture>…] [--queries <json>]'


def main(argv):
    """argv: the nonce, then the targets; `--queries <json>` (or --queries=<json>) anywhere before a `--`, after which
    everything is a target"""
    queries, pos, rest = None, [], list(argv)
    while rest:
        a = rest.pop(0)
        if a == '--':
            pos += rest
            break
        if a == '--queries' and rest:
            queries = rest.pop(0)
        elif a.startswith('--queries='):
            queries = a.split('=', 1)[1]
        elif a.startswith('-') and a != '-':
            print('wireshark_probe: unknown option %s' % a[:40], file=sys.stderr)
            return 2
        else:
            pos.append(a)
    if not pos:
        print(USAGE, file=sys.stderr)
        return 2
    nonce, targets_in = pos[0], pos[1:]
    if nonce == '-':
        nonce = sys.stdin.readline().strip()
    if not re.match(r'^[0-9A-Za-z]{8,64}$', nonce):
        print('wireshark_probe: bad nonce', file=sys.stderr)
        return 2
    home = os.environ.get('HOME') or '/home/learner'
    targets, problems = [], []
    for t in targets_in[:LIM['targets']]:
        if PATH_RE.match(t) and len(t) <= 200 and t not in targets:
            targets.append(t)
        else:
            problems.append({'target': cap(t, 200), 'error': 'badPath'})
    conf = os.path.join(home, '.config', 'wireshark')
    last, recent = read_recent_common(conf)
    ws = {'profiles': read_profiles(conf), 'lastProfile': last, 'recentFilters': recent}
    names = [t for t in targets if t.lower().endswith(CAPTURE_EXT)] if targets_in else scan_captures(home)
    cache = load_cache()
    captures = read_captures(home, names[:LIM['captures']], cache)
    save_cache(cache)
    if queries is not None:
        try:
            qs = json.loads(queries)
        except ValueError:
            qs = None
        if not isinstance(qs, list):
            ws['dissected'] = [{'id': '', 'ok': False, 'error': 'badQueries'}]
        else:
            import tempfile
            sandbox_home = tempfile.mkdtemp(prefix='noema-probe-')
            dissected = []
            for q in qs[:LIM['queries']]:
                pr = query_problem(q)
                if pr:
                    qid = q.get('id') if isinstance(q, dict) and isinstance(q.get('id'), str) else ''
                    dissected.append({'id': cap(qid, 40), 'ok': False, 'error': pr})
                else:
                    dissected.append(run_query(home, q, '/usr/bin/tshark', sandbox_home))
            ws['dissected'] = dissected
            try:
                for root, dirs, files in os.walk(sandbox_home, topdown=False):
                    for f in files:
                        os.unlink(os.path.join(root, f))
                    for d in dirs:
                        os.rmdir(os.path.join(root, d))
                os.rmdir(sandbox_home)
            except OSError:
                pass
    out = {'wireshark': ws, 'captures': captures, 'problems': problems, 'ms': elapsed_ms()}
    sys.stdout.write('NOEMA-PROBE %s %s\n' % (nonce, json.dumps(out, separators=(',', ':'), sort_keys=True,
                                                                  ensure_ascii=True)))
    sys.stdout.flush()
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
