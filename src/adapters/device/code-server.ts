/**
 * code.run_server on the learner's device (docs/adr/072, docs/INTERACTIVE_CODE.md "The server runner: the screens"): the call
 * code@1 (RuntimeHost.runServer, wired in src/composition/runtimes.ts) and the code workshop (src/composition/workshop-piece.ts)
 * make for a server language, through our API's operations transport (src/adapters/http-ops/transport.ts) at the page's
 * NOEMA_CONFIG.apiUrl, signed with the account's session (NoemaCore.cloud.token). One transport per address, made at the first
 * run. No retries: a refusal (too many runs, the runner not reachable) is the learner's to read, and a retried run would count
 * twice against their 30 runs in 10 minutes. No API address (the one-file app, a page without a cloud): the call fails as no
 * connection would, and the screens say the language needs one.
 */
import { httpOpsTransport, type HttpOpsTransport } from '../http-ops/transport.ts';

/** the shape of code@1's ServerCall (src/runtimes/code/types.ts; an adapter does not import a runtime): the input → the answer,
    or a throw */
type ServerCall = (input: Readonly<Record<string, unknown>>) => Promise<unknown>;

interface PageWindow {
  NOEMA_CONFIG?: { apiUrl?: unknown };
  NoemaCore?: { cloud?: { token?(): Promise<string | null> }; i18nRuntime?: { locale?: string } };
}
const G = (): PageWindow => globalThis as unknown as PageWindow;
export const RUN_SERVER_OP = 'code.run_server';

let made: { url: string; t: HttpOpsTransport } | null = null;
function transport(): HttpOpsTransport | null {
  const url = G().NOEMA_CONFIG?.apiUrl;
  if (typeof url !== 'string' || !url) return null;
  if (made?.url !== url)
    made = {
      url,
      t: httpOpsTransport({
        baseUrl: url,
        fetch: req => fetch(req),
        token: () => G().NoemaCore?.cloud?.token?.() ?? Promise.resolve(null),
        // the one operation this door calls is a command (src/contracts/operations/catalog/code.ts)
        kindOf: op => (op === RUN_SERVER_OP ? 'command' : undefined),
        newKey: () => crypto.randomUUID(),
        locale: () => G().NoemaCore?.i18nRuntime?.locale ?? 'en',
        retries: 0,
      }),
    };
  return made.t;
}

/** the device's code.run_server: no API address here (read at each run: config.js may come later) is no connection */
export const deviceRunServer: ServerCall = input => {
  const t = transport();
  return t ? t.call(RUN_SERVER_OP, input) : Promise.reject(Object.assign(new Error('no API'), { code: 'dependency.unavailable' }));
};

/** what the device knows of its connection (navigator.onLine; true where it cannot tell) */
export const deviceOnline = (): boolean => typeof navigator === 'undefined' || navigator.onLine;
