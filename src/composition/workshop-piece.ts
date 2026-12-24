/**
 * The entry of build/workshop.js (tools/esbuild.mjs, kind "lazy"): the code workshop's page (#/playground,
 * src/composition/workshop-screen.ts) with the code@1 parts it reuses — the editor door, the browser sandbox, the Python runner —
 * and the plugins of the workshop: the SQL view (Result · Plan · Schema, src/runtimes/code/sqlview.ts) and the Python debugger
 * (the memory picture, src/runtimes/code/debug). The page runs the piece the first time #/playground opens
 * (src/composition/shell/workshop-page.ts); it hands over self.__noemaWorkshopPiece.
 *
 * The runners live here, once per page load, not per visit: one Pyodide service (one loader frame), one Python runner (made again
 * only when a project needs other packages) and one sandbox, in a hidden holder of the document's body, so "Open in workshop" →
 * Back to exercise → "Open in workshop" does not start Python again. They close a while after the learner left the page.
 */
import { mountDebugger, traceRun } from '../runtimes/code/debug/index.ts';
import { createPythonRunner } from '../runtimes/code/python.ts';
import { createSandboxRunner, type SandboxRunner } from '../runtimes/code/sandbox.ts';
import { mountSqlView } from '../runtimes/code/sqlview.ts';
import { createPyService } from '../runtimes/py-module/runner.ts';
import {
  mountWorkshop,
  type PyRunner,
  type WorkshopDebugger,
  type WorkshopDeps,
  type WorkshopRunners,
  type WorkshopScreen,
} from './workshop-screen.ts';
import { workshopStore, type WorkshopKv } from './workshop-store.ts';

/** what the page hands the piece: the account's store, and the rest of the screen's needs but its plugins */
export type WorkshopMount = Omit<WorkshopDeps, 'debugger' | 'sqlView' | 'store' | 'runners'> & { readonly kv: WorkshopKv };
/** what build/workshop.js hands over */
export interface WorkshopPiece {
  mount(deps: WorkshopMount): WorkshopScreen;
}
export const WORKSHOP_PIECE_KEY = '__noemaWorkshopPiece';

/** the Python debugger (src/runtimes/code/debug): the trace of a run and the memory picture */
const debuggerPlugin: WorkshopDebugger = { traceRun, mountDebugger };

interface PageWindow {
  NOEMA_ENGINE_BASE?: string;
  NOEMA_CONFIG?: Record<string, unknown>;
}
const W = (): PageWindow => globalThis as unknown as PageWindow;
/** what the runners need of the app: the engine's files (sql.js), the deployment's settings (py), the console, and the activity
    protocol's envelope that the Python runner speaks with its frame (engine/src/32_activities.js ACTP.out) */
const host = {
  asset: (p: string) => (W().NOEMA_ENGINE_BASE ?? 'engine/') + p.replace(/^\/+/, ''),
  warn: (...w: readonly unknown[]) => {
    console.warn(...w);
  },
  config: (k: string) => W().NOEMA_CONFIG?.[k],
  message: (type: string, payload?: Readonly<Record<string, unknown>>, extra?: Readonly<Record<string, unknown>>) => ({
    p: 'noema.activity',
    v: 1,
    type,
    payload: payload ?? {},
    ...(extra ?? {}),
  }),
} as const;

const RUN_MS = 10_000;
/** how long the runners stay after the learner left the page (ms) */
const IDLE_MS = 5 * 60_000;

/** the runners of this page load (made when first needed) */
function pageRunners(): WorkshopRunners {
  let holder: HTMLElement | null = null,
    sandbox: SandboxRunner | null = null,
    pyService: ReturnType<typeof createPyService> | null = null,
    py: { key: string; r: PyRunner } | null = null,
    listen: ((p: Readonly<Record<string, unknown>>) => void) | null = null,
    idle: ReturnType<typeof setTimeout> | undefined;
  const box = (): HTMLElement => {
    if (holder?.isConnected) return holder;
    holder = document.createElement('div');
    holder.className = 'code-runner';
    holder.setAttribute('aria-hidden', 'true');
    document.body.append(holder);
    return holder;
  };
  const service = (): ReturnType<typeof createPyService> => (pyService ??= createPyService(host));
  const sb = (): SandboxRunner => (sandbox ??= createSandboxRunner(host, box()));
  const close = (): void => {
    sandbox?.close();
    sandbox = null;
    py?.r.close();
    py = null;
  };
  return {
    sandbox: sb,
    pyAvailable: () => service().available(),
    async pyMissing(packages) {
      try {
        return (await service().need([...packages])).missingBytes;
      } catch {
        return null; // no manifest yet (offline): the runner says why
      }
    },
    python(packages) {
      const key = [...packages].sort().join(',');
      if (py?.key === key) return py.r;
      py?.r.close();
      const r = createPythonRunner(
        service(),
        { id: 'workshop', runtime: 'code@1', timeMs: RUN_MS, packages: [...packages] },
        box(),
        p => listen?.(p),
        {
          match: (p, s, ms) => sb().matchRegex(p, s, ms),
          close: () => undefined,
        },
      );
      py = { key, r };
      return r;
    },
    onPyStatus(f) {
      listen = f;
    },
    stop() {
      sandbox?.stop();
      py?.r.stop();
    },
    hold() {
      clearTimeout(idle);
    },
    release() {
      clearTimeout(idle);
      idle = setTimeout(close, IDLE_MS);
    },
  };
}
let runners: WorkshopRunners | null = null;

const piece: WorkshopPiece = Object.freeze({
  mount: ({ kv, ...deps }: WorkshopMount) =>
    mountWorkshop({
      ...deps,
      store: workshopStore({ kv }, deps.now),
      runners: (runners ??= pageRunners()),
      debugger: debuggerPlugin,
      sqlView: mountSqlView,
    }),
});
(globalThis as Record<string, unknown>)[WORKSHOP_PIECE_KEY] = piece;
