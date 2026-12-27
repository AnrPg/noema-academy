/**
 * The address of the client of a request, as far as the API can tell (phase-4 review S1-11): the server (src/composition/
 * api-node.ts) puts the socket's peer in CLIENT_PEER_HEADER, replacing anything a client sent under that name; behind
 * NOEMA_PROXY_HOPS trusted proxies (load balancers that each append the address they saw to X-Forwarded-For) it is the
 * address the outermost of them saw. A client cannot choose it: the entries a client wrote itself are to the left of those.
 */

/** where the server puts the socket's peer address (never taken from the client) */
export const CLIENT_PEER_HEADER = 'x-noema-peer';

/** NOEMA_PROXY_HOPS: a whole number from 0 to 10, default 0 (the socket's peer is the client) */
export function proxyHopsOf(value: string | undefined): number {
  const v = value?.trim() ?? '';
  return /^\d{1,2}$/.test(v) && Number(v) <= 10 ? Number(v) : 0;
}

/** the client's address: the peer with no proxy in front, else the entry the outermost trusted proxy wrote; 'unknown' */
export function clientAddress(headers: Headers, hops: number): string {
  const peer = headers.get(CLIENT_PEER_HEADER)?.trim() || 'unknown';
  if (hops <= 0) return peer;
  const seen = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  // the last proxy appended the address it saw; with `hops` proxies the client is `hops` entries from the right
  return seen[seen.length - hops] ?? peer;
}
