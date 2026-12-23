/**
 * The worker's webhook sender (plan P0-HOOK, docs/adr/034): one signed POST, refused before it leaves when the endpoint's
 * name resolves to an address of the cluster or of any private network (the subscription's check of the address alone
 * cannot see what a name resolves to). It follows no redirect, reads no answer beyond its status (the connection is
 * closed once the status is in), and gives up when `timeoutMs` has passed since it started, the lookup included. The connection goes to the address checked (no second lookup), with the endpoint's name for TLS.
 */
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isPrivateAddress } from '../../contracts/webhooks.ts';
import type { WebhookSender } from '../../ports/webhooks.ts';
import { webhookHeaders } from './standard.ts';

export interface HttpSenderOptions {
  readonly timeoutMs?: number;
  /** tests: name → addresses (default: the system's resolver) */
  readonly resolve?: (host: string) => Promise<readonly string[]>;
  /** tests: the POST itself (default: node:https to the checked address) */
  readonly post?: (u: URL, address: string, headers: Record<string, string>, body: string, timeoutMs: number) => Promise<number>;
  readonly userAgent?: string;
}

const systemResolve = async (host: string): Promise<readonly string[]> =>
  (await lookup(host, { all: true, order: 'verbatim' })).map(a => a.address);

function httpsPost(u: URL, address: string, headers: Record<string, string>, body: string, timeoutMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: address,
        servername: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        headers: { ...headers, host: u.host, 'content-length': String(Buffer.byteLength(body)) },
      },
      res => {
        clearTimeout(timer);
        resolve(res.statusCode ?? 0);
        // only the status counts: an answer that streams on does not keep the connection
        res.destroy();
      },
    );
    // one deadline for the whole request, whatever the endpoint trickles in the meantime
    const timer = setTimeout(() => req.destroy(new Error('timeout')), Math.max(1, timeoutMs));
    req.on('error', e => {
      clearTimeout(timer);
      reject(e);
    });
    req.end(body);
  });
}

export function httpWebhookSender(o: HttpSenderOptions = {}): WebhookSender {
  const timeoutMs = o.timeoutMs ?? 10_000;
  const resolve = o.resolve ?? systemResolve;
  const post = o.post ?? httpsPost;
  return {
    async send(w, at) {
      const started = Date.now();
      const u = new URL(w.url);
      let addresses: readonly string[];
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        addresses = await Promise.race([
          resolve(u.hostname),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              reject(new Error('timeout'));
            }, timeoutMs);
          }),
        ]);
      } catch (e) {
        return { error: e instanceof Error && e.message === 'timeout' ? 'timeout' : 'unreachable' };
      } finally {
        clearTimeout(timer);
      }
      const address = addresses[0];
      if (!address) return { error: 'unreachable' };
      if (addresses.some(isPrivateAddress)) return { error: 'private_address' };
      const ts = Math.floor(at / 1000);
      const headers = {
        ...webhookHeaders(w.secret, w.eventId, ts, w.body),
        'content-type': 'application/json',
        'user-agent': o.userAgent ?? 'Noema-Webhooks/1',
      };
      try {
        const left = timeoutMs - (Date.now() - started);
        if (left <= 0) return { error: 'timeout' };
        return { status: await post(u, address, headers, w.body, left) };
      } catch (e) {
        return { error: e instanceof Error && e.message === 'timeout' ? 'timeout' : 'unreachable' };
      }
    },
  };
}
