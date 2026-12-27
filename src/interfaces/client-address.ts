/**
 * The address of the client of a request, as far as the API can tell (phase-4 review S1-11): the server (src/composition/
 * api-node.ts) puts the socket's peer in CLIENT_PEER_HEADER, replacing anything a client sent under that name; behind
 * NOEMA_PROXY_HOPS trusted proxies (load balancers that each append the address they saw to X-Forwarded-For) it is the
 * address the outermost of them saw. A client cannot choose it: the entries a client wrote itself are to the left of those.
 *
 * NOEMA_PROXY_HOPS unset (phase-4 review S1-R2-02): with no X-Forwarded-For the peer is the client; with one, the server is
 * behind a proxy nobody declared, and the client is taken to be the entry the nearest proxy appended (one hop, the
 * documented ingress) rather than the proxy itself, which would make every client one. The API logs that as an error
 * (`proxy_hops_unset_behind_proxy`), and a production API logs `proxy_hops_unset` at start.
 */

/** where the server puts the socket's peer address (never taken from the client) */
export const CLIENT_PEER_HEADER = 'x-noema-peer';

/** NOEMA_PROXY_HOPS: a whole number from 0 to 10; null when unset or not such a number (S1-R2-02) */
export function proxyHopsOf(value: string | undefined): number | null {
  const v = value?.trim() ?? '';
  return /^\d{1,2}$/.test(v) && Number(v) <= 10 ? Number(v) : null;
}

const forwarded = (headers: Headers): string[] =>
  (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

/** a request came through a proxy while NOEMA_PROXY_HOPS is unset (S1-R2-02: the API says so, once) */
export const behindUndeclaredProxy = (headers: Headers, hops: number | null): boolean => hops === null && forwarded(headers).length > 0;

/** the client's address: the peer with no proxy in front, else the entry the outermost trusted proxy wrote; 'unknown'.
 *  hops null (unset): one hop when the request was forwarded, else none (S1-R2-02). */
export function clientAddress(headers: Headers, hops: number | null): string {
  const peer = headers.get(CLIENT_PEER_HEADER)?.trim() || 'unknown';
  const seen = forwarded(headers);
  const n = hops ?? (seen.length ? 1 : 0);
  if (n <= 0) return peer;
  // the last proxy appended the address it saw; with `n` proxies the client is `n` entries from the right
  return seen[seen.length - n] ?? peer;
}

/**
 * The key a limiter counts a client by (S1-R2-02, S1-R2-03): an IPv4 address as it is (an IPv4-mapped IPv6 address as its
 * IPv4), an IPv6 address by its /64 (one subscriber's network: a device picks any address inside it at will), anything
 * else as it is.
 */
export function clientKey(address: string): string {
  const a = address
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(a);
  if (mapped?.[1]) return mapped[1];
  if (!a.includes(':') || !/^[0-9a-f:.]+$/.test(a)) return a;
  const [head = '', tail] = a.split('::');
  const left = head ? head.split(':') : [];
  const right = tail !== undefined && tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  if (groups.length !== 8) return a;
  return `${groups
    .slice(0, 4)
    .map(g => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}
