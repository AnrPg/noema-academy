/**
 * The addresses the server's fetch for tools never connects to (review T16): IANA's special-purpose registries for IPv4 and
 * IPv6 (RFC 6890 and its updates), checked as CIDR ranges on the parsed bytes, so no spelling of an address slips through
 * (::ffff:7f00:1, ::127.0.0.1, 2002:7f00:1::, 64:ff9b::a9fe:a9fe…). Any address of a tool's name in one of these ranges
 * refuses the name; a text that is not an address is refused too (fail closed).
 */

/** an IPv4 or IPv6 address as its bytes (4 or 16), or null when it is not one */
export function addressBytes(ip: string): Uint8Array | null {
  const a = ip
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  if (v4) {
    const b = v4.slice(1, 5).map(Number);
    return b.every(x => x <= 255) ? Uint8Array.from(b) : null;
  }
  if (!a.includes(':') || a.includes('%')) return null;
  // a dotted IPv4 at the end (::ffff:1.2.3.4, ::1.2.3.4, 64:ff9b::1.2.3.4) becomes two groups
  let text = a;
  const tail = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(text);
  if (tail) {
    const b = addressBytes(tail[1] ?? '');
    if (!b) return null;
    const g = (i: number): string => (((b[i] ?? 0) << 8) | (b[i + 1] ?? 0)).toString(16);
    text = text.slice(0, -(tail[1] ?? '').length) + `${g(0)}:${g(2)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const part = (h: string): string[] | null => {
    if (!h) return [];
    const gs = h.split(':');
    return gs.every(x => /^[0-9a-f]{1,4}$/.test(x)) ? gs : null;
  };
  const head = part(halves[0] ?? '');
  const rest = halves.length === 2 ? part(halves[1] ?? '') : [];
  if (!head || !rest) return null;
  const missing = 8 - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...rest];
  const out = new Uint8Array(16);
  groups.forEach((x, i) => {
    const v = parseInt(x, 16);
    out[2 * i] = v >> 8;
    out[2 * i + 1] = v & 0xff;
  });
  return out;
}

const cidr = (spec: string): { bytes: Uint8Array; bits: number } => {
  const [ip, bits] = spec.split('/');
  const bytes = addressBytes(ip ?? '');
  if (!bytes) throw new Error(`bad range ${spec}`);
  return { bytes, bits: Number(bits) };
};

/** IANA IPv4 Special-Purpose Address Registry, plus multicast and the reserved 240/4 */
const V4 = [
  '0.0.0.0/8', // "this network"
  '10.0.0.0/8', // private
  '100.64.0.0/10', // shared address space (CGNAT)
  '127.0.0.0/8', // loopback
  '169.254.0.0/16', // link-local (cloud metadata)
  '172.16.0.0/12', // private
  '192.0.0.0/24', // IETF protocol assignments
  '192.0.2.0/24', // documentation (TEST-NET-1)
  '192.31.196.0/24', // AS112-v4
  '192.52.193.0/24', // AMT
  '192.88.99.0/24', // deprecated 6to4 relay anycast
  '192.168.0.0/16', // private
  '192.175.48.0/24', // direct delegation AS112
  '198.18.0.0/15', // benchmarking
  '198.51.100.0/24', // documentation (TEST-NET-2)
  '203.0.113.0/24', // documentation (TEST-NET-3)
  '224.0.0.0/4', // multicast
  '240.0.0.0/4', // reserved, and the limited broadcast
].map(cidr);

/** IANA IPv6 Special-Purpose Address Registry, plus link-, site-local and multicast */
const V6 = [
  '::/128', // unspecified
  '::1/128', // loopback
  '::ffff:0:0/96', // IPv4-mapped
  '::/96', // IPv4-compatible (deprecated)
  '64:ff9b::/96', // NAT64
  '64:ff9b:1::/48', // local-use NAT64
  '100::/64', // discard-only
  '2001::/23', // IETF protocol assignments: Teredo 2001::/32, benchmarking, ORCHID…
  '2001:db8::/32', // documentation
  '2002::/16', // 6to4 (embeds an IPv4 address)
  '3fff::/20', // documentation
  '5f00::/16', // SRv6 SIDs
  'fc00::/7', // unique local
  'fe80::/10', // link-local
  'fec0::/10', // site-local (deprecated)
  'ff00::/8', // multicast
].map(cidr);

const inRange = (b: Uint8Array, r: { bytes: Uint8Array; bits: number }): boolean => {
  for (let bit = 0; bit < r.bits; bit++) {
    const i = bit >> 3,
      m = 0x80 >> (bit & 7);
    if (((b[i] ?? 0) & m) !== ((r.bytes[i] ?? 0) & m)) return false;
  }
  return true;
};

/** true when the server must not connect to this address (or the text is not an address at all) */
export function isSpecialAddress(ip: string): boolean {
  const b = addressBytes(ip);
  if (!b) return true;
  return (b.length === 4 ? V4 : V6).some(r => inRange(b, r));
}
