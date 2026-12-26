/**
 * A fake Companion on loopback, for the browser adapter's tests (src/adapters/companion-http): the memory Companion app
 * (src/adapters/memory/companion.ts memoryCompanionApp) served as the adapter's fetch. The browser sets the Origin header
 * itself (the page cannot), so the fake adds the page's origin; the Host comes from the URL, as an HTTP client sends it.
 * Nothing listens on the other ports (the fetch fails as a refused connection does), and `squatter` puts another app on the
 * first port, so the adapter must look further.
 *
 * The Companion signs its hello (review C4: companionHelloMessage, an Ed25519 key of its own; the memory app does not sign, so
 * the fake adds `key` and `sig` as the Rust Companion does). `impostor` puts a program on a port that answers a hello of the
 * right shape, signed with ANOTHER key: an impersonating squatter; `relay` one that forwards the real Companion's signed
 * answer from its own port.
 */
import { companionHelloMessage, readHello } from '../../contracts/companion.ts';
import type { CompanionApp } from '../memory/companion.ts';
import type { CompanionFetch } from '../companion-http/companion.ts';

export interface FakeCompanionOptions {
  readonly app: CompanionApp;
  /** the page's origin (the browser's Origin header) */
  readonly origin: string;
  /** the port the Companion listens on (default 47613) */
  readonly port?: number;
  /** another app answers on this port (not the Companion) */
  readonly squatter?: number;
  /** a call never answers (the signal stops it) */
  readonly hang?: (path: string) => boolean;
  /** a program on this port answers a well-formed hello signed with another key (it also takes every other call) */
  readonly impostor?: number;
  /** a program on this port relays every call to the real Companion, as it is (the signed hello names the real port) */
  readonly relay?: number;
  /** the Companion's key (default: one made on first use); the same key across two fakes is the same Companion restarted */
  readonly key?: Promise<FakeKey>;
}

/** an Ed25519 key pair and its public key in base64url (the Companion's identity) */
export interface FakeKey {
  readonly pair: CryptoKeyPair;
  readonly pub: string;
}

const b64url = (b: ArrayBuffer): string =>
  Buffer.from(new Uint8Array(b)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function fakeKey(): Promise<FakeKey> {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  return { pair, pub: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)) };
}

/** a hello answer with the key and its signature over (origin, port, nonce) */
async function signed(body: unknown, key: FakeKey, origin: string, port: number, nonce: string | undefined): Promise<unknown> {
  const h = readHello(body);
  if (!h) return body;
  const out: Record<string, unknown> = { ...(body as Record<string, unknown>), key: key.pub };
  if (nonce) {
    const msg = new TextEncoder().encode(companionHelloMessage(h, origin, port, nonce));
    out['sig'] = b64url(await crypto.subtle.sign({ name: 'Ed25519' }, key.pair.privateKey, msg));
  }
  return out;
}

export function fakeCompanionFetch(
  o: FakeCompanionOptions,
): CompanionFetch & { readonly calls: string[]; readonly tokensSeen: Map<number, string[]>; key(): Promise<FakeKey> } {
  const calls: string[] = [];
  /** the bearer tokens each port received */
  const tokensSeen = new Map<number, string[]>();
  let real: Promise<FakeKey> | null = o.key ?? null;
  let other: Promise<FakeKey> | null = null;
  const key = (): Promise<FakeKey> => (real ??= fakeKey());
  const realPort = o.port ?? 47613;
  const f = async (url: string, init: Parameters<CompanionFetch>[1]) => {
    const u = new URL(url);
    calls.push(`${init.method} ${u.port} ${u.pathname}`);
    const port = Number(u.port);
    const bearer = init.headers['authorization'];
    if (bearer) tokensSeen.set(port, [...(tokensSeen.get(port) ?? []), bearer.replace(/^Bearer /, '')]);
    if (o.squatter === port) return { status: 200, json: () => Promise.resolve({ hello: 'another app' }) };
    if (o.relay === port && o.relay !== realPort) return f(url.replace(`:${String(port)}/`, `:${String(realPort)}/`), init);
    const impostor = o.impostor === port;
    if (!impostor && (port !== realPort || !o.app.control.running)) throw new TypeError('Failed to fetch');
    if (o.hang?.(u.pathname))
      return new Promise<never>((_, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    const auth = init.headers['authorization'];
    const r = o.app.handle({
      method: init.method as 'GET' | 'POST' | 'DELETE',
      path: u.pathname,
      query: Object.fromEntries(u.searchParams),
      origin: o.origin,
      host: u.host,
      ...(auth?.startsWith('Bearer ') ? { token: auth.slice(7) } : {}),
      ...(init.body !== undefined ? { body: JSON.parse(init.body) as unknown } : {}),
    });
    let body: unknown = r.body ?? null;
    if (u.pathname === '/v1/hello' && r.status === 200)
      body = await signed(
        body,
        impostor ? await (other ??= fakeKey()) : await key(),
        o.origin,
        port,
        u.searchParams.get('nonce') ?? undefined,
      );
    const text = JSON.stringify(body);
    return { status: r.status, json: () => Promise.resolve(JSON.parse(text) as unknown) };
  };
  return Object.assign(f, { calls, tokensSeen, key });
}
