/**
 * A fake Companion on loopback, for the browser adapter's tests (src/adapters/companion-http): the memory Companion app
 * (src/adapters/memory/companion.ts memoryCompanionApp) served as the adapter's fetch. The browser sets the Origin header
 * itself (the page cannot), so the fake adds the page's origin; the Host comes from the URL, as an HTTP client sends it.
 * Nothing listens on the other ports (the fetch fails as a refused connection does), and `squatter` puts another app on the
 * first port, so the adapter must look further.
 */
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
}

export function fakeCompanionFetch(o: FakeCompanionOptions): CompanionFetch & { readonly calls: string[] } {
  const calls: string[] = [];
  const f = async (url: string, init: Parameters<CompanionFetch>[1]) => {
    const u = new URL(url);
    calls.push(`${init.method} ${u.port} ${u.pathname}`);
    const port = Number(u.port);
    if (o.squatter === port) return { status: 200, json: () => Promise.resolve({ hello: 'another app' }) };
    if (port !== (o.port ?? 47613) || !o.app.control.running) throw new TypeError('Failed to fetch');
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
    const text = JSON.stringify(r.body ?? null);
    return { status: r.status, json: () => Promise.resolve(JSON.parse(text) as unknown) };
  };
  return Object.assign(f, { calls });
}
