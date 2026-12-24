/**
 * The Web port over the platform's fetch (browser, Netlify function, Node). `fetchFn` is read at each request, so a
 * composition root can hand over the fetch a test scripts (src/composition/images.ts).
 */
import type { Web, WebGetOptions, WebResponse } from '../../ports/web.ts';

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export function fetchWeb(fetchFn: () => FetchFn): Web {
  return {
    async get(url: string, o: WebGetOptions = {}): Promise<WebResponse> {
      const init: RequestInit = {
        ...(o.headers ? { headers: { ...o.headers } } : {}),
        ...(o.redirect ? { redirect: o.redirect } : {}),
        ...(o.timeoutMs !== undefined && typeof AbortSignal.timeout === 'function' ? { signal: AbortSignal.timeout(o.timeoutMs) } : {}),
      };
      const r = await fetchFn()(url, init);
      return {
        status: r.status,
        ok: r.ok,
        header: name => r.headers.get(name),
        text: () => r.text(),
        json: () => r.json() as Promise<unknown>,
        bytes: async () => new Uint8Array(await r.arrayBuffer()),
      };
    },
  };
}
