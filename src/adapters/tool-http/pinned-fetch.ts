/**
 * The server's fetch for the tools of tool-task@1 (docs/adr/057 "Hosts that differ per learner"): the hosts of Databricks and
 * Foundry are the learner's (a workspace, a stack), so beyond the adapters' check of the name (hostProblem: the vendor's own
 * domains, https, no IP literal) this fetch refuses a name that resolves to an address of the cluster or of any private
 * network, and connects to the address it checked (no second lookup, so a name cannot be re-pointed between the check and
 * the call), with the name for TLS. It follows no redirect (a 3xx is handed back as it is, and the adapters refuse it), reads
 * at most MAX_ANSWER bytes, and stops with the call's signal. The pattern of the webhook sender (src/adapters/webhooks/http.ts).
 */
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isPrivateAddress } from '../../contracts/webhooks.ts';
import { MAX_ANSWER, type ToolFetch } from './rest.ts';

export interface PinnedFetchOptions {
  /** tests: name → addresses (default: the system's resolver) */
  readonly resolve?: (host: string) => Promise<readonly string[]>;
  /** tests: the request itself (default: node:https to the checked address) */
  readonly send?: (u: URL, address: string, init: Parameters<ToolFetch>[1]) => Promise<{ status: number; body: string }>;
}

const systemResolve = async (host: string): Promise<readonly string[]> =>
  (await lookup(host, { all: true, order: 'verbatim' })).map(a => a.address);

function httpsSend(u: URL, address: string, init: Parameters<ToolFetch>[1]): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: address,
        servername: u.hostname,
        port: 443,
        path: `${u.pathname}${u.search}`,
        method: init.method,
        headers: {
          ...init.headers,
          host: u.host,
          ...(init.body !== undefined ? { 'content-length': String(Buffer.byteLength(init.body)) } : {}),
        },
        ...(init.signal ? { signal: init.signal } : {}),
      },
      res => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_ANSWER + 1) {
            res.destroy();
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') + ' '.repeat(MAX_ANSWER) });
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') });
        });
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end(init.body);
  });
}

/** a ToolFetch that reaches only public addresses over https, pinned to the address it checked */
export function pinnedFetch(o: PinnedFetchOptions = {}): ToolFetch {
  const resolve = o.resolve ?? systemResolve;
  const send = o.send ?? httpsSend;
  return async (url, init) => {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443'))
      throw new Error('tools are reached over https on port 443 only');
    if (isPrivateAddress(u.hostname) || /^[\d.]+$|:/.test(u.hostname)) throw new Error('tools are reached by name, not by address');
    const addresses = await resolve(u.hostname);
    const address = addresses[0];
    if (!address) throw new Error('the tool’s name resolves to no address');
    // every address of the name must be public: a name with one private address is refused whole
    if (addresses.some(isPrivateAddress)) throw new Error('the tool’s name resolves to a private address');
    const r = await send(u, address, init);
    return { status: r.status, text: () => Promise.resolve(r.body) };
  };
}
