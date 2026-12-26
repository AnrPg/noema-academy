#!/usr/bin/env python3
"""Makes the Wireshark fixtures (tests/fixtures/wireshark/): crafted traffic, never a real capture.

    python3 tools/make_wireshark_fixtures.py            # write the fixtures
    python3 tools/make_wireshark_fixtures.py --check    # exit 1 when a fixture differs from what this script makes

login.pcapng: a learner's machine (192.0.2.10, TEST-NET-1) asks its DNS server (192.0.2.53) for shop.example (and an
AAAA that gets no answer), opens HTTP to 198.51.100.20 (TEST-NET-2): GET /login (a form), POST /login with
user=learner&password=hunter2 (302 to /account), GET /logo.png (a 16×16 PNG made here), each over its own TCP
connection with a full handshake and close. Times are fixed (2026-01-15 09:30 UTC), the section has a comment, the
POST frame has a comment. Also written:

  login.pcap               the same frames as a microsecond pcap (the digest must not change with the format)
  logo.png                 the PNG the capture carries (what File ▸ Export Objects ▸ HTTP saves)
  expected.json            the digests (all frames; the POST-only export) and the PNG's sha256
  home/.config/wireshark/  a learner's profile as Wireshark 4.4 writes it: a custom column http.host, a filter button,
                           a saved display filter, a colouring rule, a Decode As entry, a second profile "Lesson", the
                           recent state (the probe's recorded output, probe-output.json, is made by
                           tests/tool_capture_digest.py --record)
"""
import hashlib
import json
import os
import struct
import sys
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests', 'fixtures', 'wireshark')
T0 = 1768469400  # 2026-01-15T09:30:00Z

CLIENT, SERVER, DNS = '192.0.2.10', '198.51.100.20', '192.0.2.53'
MAC_C, MAC_GW = bytes.fromhex('020000000a01'), bytes.fromhex('020000000001')


def ip4(s):
    return bytes(int(x) for x in s.split('.'))


def csum(b):
    if len(b) % 2:
        b += b'\0'
    s = sum(struct.unpack('!%dH' % (len(b) // 2), b))
    while s >> 16:
        s = (s & 0xFFFF) + (s >> 16)
    return (~s) & 0xFFFF


def ipv4(src, dst, proto, payload, ident):
    h = struct.pack('!BBHHHBBH4s4s', 0x45, 0, 20 + len(payload), ident, 0x4000, 64, proto, 0, ip4(src), ip4(dst))
    h = h[:10] + struct.pack('!H', csum(h)) + h[12:]
    return h + payload


def l4sum(src, dst, proto, seg):
    pseudo = ip4(src) + ip4(dst) + struct.pack('!BBH', 0, proto, len(seg))
    return csum(pseudo + seg)


def udp(src, dst, sport, dport, data):
    seg = struct.pack('!HHHH', sport, dport, 8 + len(data), 0) + data
    c = l4sum(src, dst, 17, seg) or 0xFFFF
    return seg[:6] + struct.pack('!H', c) + seg[8:]


def tcp(src, dst, sport, dport, seq, ack, flags, data=b''):
    seg = struct.pack('!HHIIBBHHH', sport, dport, seq, ack, 5 << 4, flags, 64240, 0, 0) + data
    c = l4sum(src, dst, 6, seg)
    return seg[:16] + struct.pack('!H', c) + seg[18:]


def eth(src_is_client, ip):
    a, b = (MAC_GW, MAC_C) if src_is_client else (MAC_C, MAC_GW)
    return a + b + b'\x08\x00' + ip


def dns_name(n):
    return b''.join(bytes([len(p)]) + p.encode() for p in n.split('.')) + b'\0'


def dns_query(tid, name, qtype):
    return struct.pack('!HHHHHH', tid, 0x0100, 1, 0, 0, 0) + dns_name(name) + struct.pack('!HH', qtype, 1)


def dns_answer(tid, name, qtype, addr):
    q = dns_name(name) + struct.pack('!HH', qtype, 1)
    if addr is None:  # no data
        return struct.pack('!HHHHHH', tid, 0x8180, 1, 0, 0, 0) + q
    rr = b'\xc0\x0c' + struct.pack('!HHIH', qtype, 1, 300, 4) + ip4(addr)
    return struct.pack('!HHHHHH', tid, 0x8180, 1, 1, 0, 0) + q + rr


def png_16():
    """a 16×16 RGB PNG (a red square with a white diagonal), made here"""
    rows = b''
    for y in range(16):
        row = b'\0'
        for x in range(16):
            row += b'\xff\xff\xff' if x == y else b'\xc0\x20\x20'
        rows += row

    def chunk(t, d):
        return struct.pack('!I', len(d)) + t + d + struct.pack('!I', zlib.crc32(t + d) & 0xFFFFFFFF)

    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('!IIBBBBB', 16, 16, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b''))


FORM = (b'<!doctype html>\n<html><head><title>Shop login</title></head><body>\n'
        b'<img src="/logo.png" alt="Shop">\n<form method="post" action="/login">\n'
        b'<label>User <input name="user"></label>\n<label>Password <input name="password" type="password"></label>\n'
        b'<button>Log in</button>\n</form>\n</body></html>\n')


def http_resp(status, ctype, body, extra=b''):
    h = b'HTTP/1.1 ' + status + b'\r\nServer: lesson\r\nDate: Thu, 15 Jan 2026 09:30:01 GMT\r\n'
    if ctype:
        h += b'Content-Type: ' + ctype + b'\r\n'
    h += extra + b'Content-Length: ' + str(len(body)).encode() + b'\r\nConnection: close\r\n\r\n'
    return h + body


def frames():
    """-> [(seconds float offset, ethernet frame bytes, comment or None)]"""
    out, ident = [], [100]
    t = [0.0]

    def add(dt, src_is_client, src, dst, proto_payload, proto, comment=None):
        t[0] += dt
        ident[0] += 1
        out.append((t[0], eth(src_is_client, ipv4(src, dst, proto, proto_payload, ident[0])), comment))

    # DNS: A shop.example -> 198.51.100.20; AAAA -> no data
    add(0.0, True, CLIENT, DNS, udp(CLIENT, DNS, 53001, 53, dns_query(0x1a2b, 'shop.example', 1)), 17)
    add(0.012, False, DNS, CLIENT, udp(DNS, CLIENT, 53, 53001, dns_answer(0x1a2b, 'shop.example', 1, SERVER)), 17)
    add(0.001, True, CLIENT, DNS, udp(CLIENT, DNS, 53002, 53, dns_query(0x1a2c, 'shop.example', 28)), 17)
    add(0.011, False, DNS, CLIENT, udp(DNS, CLIENT, 53, 53002, dns_answer(0x1a2c, 'shop.example', 28, None)), 17)

    def conn(sport, request, response, gap, comment=None):
        c, s = 1000 * sport, 5000 * sport
        add(gap, True, CLIENT, SERVER, tcp(CLIENT, SERVER, sport, 80, c, 0, 0x02), 6)
        add(0.020, False, SERVER, CLIENT, tcp(SERVER, CLIENT, 80, sport, s, c + 1, 0x12), 6)
        add(0.0005, True, CLIENT, SERVER, tcp(CLIENT, SERVER, sport, 80, c + 1, s + 1, 0x10), 6)
        add(0.0004, True, CLIENT, SERVER, tcp(CLIENT, SERVER, sport, 80, c + 1, s + 1, 0x18, request), 6, comment)
        add(0.021, False, SERVER, CLIENT, tcp(SERVER, CLIENT, 80, sport, s + 1, c + 1 + len(request), 0x10), 6)
        add(0.004, False, SERVER, CLIENT,
            tcp(SERVER, CLIENT, 80, sport, s + 1, c + 1 + len(request), 0x18, response), 6)
        add(0.0006, True, CLIENT, SERVER,
            tcp(CLIENT, SERVER, sport, 80, c + 1 + len(request), s + 1 + len(response), 0x10), 6)
        add(0.001, False, SERVER, CLIENT,
            tcp(SERVER, CLIENT, 80, sport, s + 1 + len(response), c + 1 + len(request), 0x11), 6)
        add(0.0004, True, CLIENT, SERVER,
            tcp(CLIENT, SERVER, sport, 80, c + 1 + len(request), s + 2 + len(response), 0x11), 6)
        add(0.020, False, SERVER, CLIENT,
            tcp(SERVER, CLIENT, 80, sport, s + 2 + len(response), c + 2 + len(request), 0x10), 6)

    ua = b'User-Agent: lesson-browser/1.0\r\nAccept: */*\r\n'
    conn(40001, b'GET /login HTTP/1.1\r\nHost: shop.example\r\n' + ua + b'\r\n',
         http_resp(b'200 OK', b'text/html; charset=utf-8', FORM), 0.050)
    body = b'user=learner&password=hunter2'
    conn(40002, b'POST /login HTTP/1.1\r\nHost: shop.example\r\n' + ua
         + b'Content-Type: application/x-www-form-urlencoded\r\nContent-Length: ' + str(len(body)).encode()
         + b'\r\n\r\n' + body,
         http_resp(b'302 Found', None, b'', b'Location: /account\r\nSet-Cookie: session=lesson-0001; HttpOnly\r\n'),
         1.800, 'the login form, sent in clear text')
    conn(40003, b'GET /logo.png HTTP/1.1\r\nHost: shop.example\r\n' + ua + b'\r\n',
         http_resp(b'200 OK', b'image/png', png_16()), 0.300)
    return out


# ---- writers ----------------------------------------------------------------------------------------------------------
def opt(code, val):
    return struct.pack('<HH', code, len(val)) + val + b'\0' * ((4 - len(val) % 4) % 4)


def block(t, body):
    ln = 12 + len(body)
    return struct.pack('<II', t, ln) + body + struct.pack('<I', ln)


def pcapng(fr):
    shb = block(0x0A0D0D0A, struct.pack('<IHHq', 0x1A2B3C4D, 1, 0, -1)
                + opt(1, b'noema lesson fixture: crafted traffic (tools/make_wireshark_fixtures.py)')
                + opt(4, b'noema make_wireshark_fixtures.py') + struct.pack('<HH', 0, 0))
    idb = block(1, struct.pack('<HHI', 1, 0, 262144) + opt(2, b'lesson0') + opt(9, b'\x09')
                + struct.pack('<HH', 0, 0))
    out = shb + idb
    for t, data, comment in fr:
        ns = T0 * 1_000_000_000 + round(t * 1e9)
        pad = b'\0' * ((4 - len(data) % 4) % 4)
        opts = (opt(1, comment.encode()) + struct.pack('<HH', 0, 0)) if comment else b''
        out += block(6, struct.pack('<IIIII', 0, ns >> 32, ns & 0xFFFFFFFF, len(data), len(data)) + data + pad + opts)
    return out


def pcap(fr):
    out = struct.pack('<IHHiIII', 0xA1B2C3D4, 2, 4, 0, 0, 262144, 1)
    for t, data, _c in fr:
        us = T0 * 1_000_000 + round(t * 1e6)
        out += struct.pack('<IIII', us // 1_000_000, us % 1_000_000, len(data), len(data)) + data
    return out


def digest(datas):
    return hashlib.sha256('\n'.join(sorted(hashlib.sha256(d).hexdigest() for d in datas)).encode()).hexdigest()


PROFILE = {
    'preferences': '''# Configuration file for Wireshark 4.4.19.
#
# This file is regenerated each time preferences are saved within
# Wireshark. Making manual changes should be safe, however.
# Preferences that have been commented out have not been
# changed from their default value.

####### User Interface: Columns ########

# Packet list hidden columns
# List all column indices (1-indexed) to hide in the packet list
gui.column.hide: 6

# Packet list column format
# Each pair of strings consists of a column title and its format
gui.column.format:
\t"No.", "%m",
\t"Time", "%t",
\t"Source", "%s",
\t"Destination", "%d",
\t"Protocol", "%p",
\t"Length", "%L",
\t"Host", "%Cus:http.host:0:R",
\t"Info", "%i"

####### Name Resolution ########

# Resolve Ethernet MAC addresses to host names from the preinstalled database.
nameres.mac_name: FALSE

# Resolve TCP/UDP ports into service names
#nameres.transport_name: FALSE

####### Protocols ########

# Whether subdissector can request TCP streams to be reassembled
#tcp.desegment_tcp_streams: TRUE

# Make the TCP dissector use relative sequence numbers
tcp.relative_sequence_numbers: FALSE
''',
    'dfilter_buttons': '''# This file is automatically generated, DO NOT MODIFY.
"TRUE","Logins","http.request.method == \\x22POST\\x22","HTTP form posts"
"FALSE","DNS","dns",""
''',
    'dfilters': '''"Logins" http.request.method == "POST"
"Shop" ip.addr == 198.51.100.20
''',
    'colorfilters': '''# This file was created by Wireshark. Edit with care.
@Login posts@http.request.method == "POST"@[65535,52428,0][0,0,0]
!@Bad TCP@tcp.analysis.flags && !tcp.analysis.window_update@[4626,10023,11822][63479,34695,34695]
''',
    'decode_as_entries': '''# "Decode As" entries file for Wireshark 4.4.19.
#
# This file is regenerated each time "Decode As" preferences
# are saved within Wireshark. Making manual changes should be safe,
# however.
decode_as_entry: tcp.port,8080,(none),HTTP
''',
    'recent': '''# Recent settings file for Wireshark 4.4.19.
gui.time_format: UTC
gui.time_precision: AUTO
''',
}
LESSON_PROFILE = {'preferences': 'gui.column.format: \n\t"No.", "%m",\n\t"Info", "%i"\n'}
RECENT_COMMON = '''# Recent settings file for Wireshark 4.4.19.
gui.last_used_profile: Lesson
recent.display_filter: http.request.method == "POST"
recent.display_filter: dns
recent.display_filter: http.request.method == "POST"
privs.warn_if_elevated: FALSE
'''


def outputs():
    fr = frames()
    png = png_16()
    post = [d for _t, d, c in fr if b'POST /login' in d]
    files = {
        'login.pcapng': pcapng(fr),
        'login.pcap': pcap(fr),
        'logo.png': png,
        'expected.json': (json.dumps({
            'login.pcapng': {'frames': len(fr), 'digest': digest([d for _t, d, _c in fr])},
            'post-only': {'filter': 'http.request.method == "POST"', 'frames': len(post), 'digest': digest(post)},
            'logo.png': {'sha256': hashlib.sha256(png).hexdigest(), 'bytes': len(png)},
        }, indent=2, sort_keys=True) + '\n').encode(),
        'home/.config/wireshark/recent_common': RECENT_COMMON.encode(),
    }
    for k, v in PROFILE.items():
        files['home/.config/wireshark/' + k] = v.encode()
    for k, v in LESSON_PROFILE.items():
        files['home/.config/wireshark/profiles/Lesson/' + k] = v.encode()
    files['home/captures/login.pcapng'] = files['login.pcapng']
    files['home/captures/live/login.pcapng'] = files['login.pcapng']
    return files


def main(argv):
    check = '--check' in argv
    bad = 0
    for rel, data in sorted(outputs().items()):
        p = os.path.join(OUT, rel)
        if check:
            try:
                with open(p, 'rb') as f:
                    same = f.read() == data
            except OSError:
                same = False
            if not same:
                print('differs: %s' % os.path.relpath(p, ROOT))
                bad += 1
            continue
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, 'wb') as f:
            f.write(data)
        print('wrote %s (%d bytes)' % (os.path.relpath(p, ROOT), len(data)))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
