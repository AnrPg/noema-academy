/**
 * The entry of build/workshop.js (tools/esbuild.mjs, kind "lazy"): the code workshop's page (#/playground,
 * src/composition/workshop-screen.ts) with the code@1 parts it reuses — the editor door, the browser sandbox, the Python runner —
 * the runner of the languages our server runs (src/runtimes/code/server.ts over code.run_server), and the plugins of the workshop: the SQL view (Result · Plan · Schema, src/runtimes/code/sqlview.ts) and the Python debugger
 * (the memory picture, src/runtimes/code/debug). The page runs the piece the first time #/playground opens
 * (src/composition/shell/workshop-page.ts); it hands over self.__noemaWorkshopPiece.
 *
 * The runners live here, once per page load, not per visit: one Pyodide service (one loader frame), one Python runner and one
 * sandbox, in a hidden holder of the document's body, so "Open in workshop" → Back to exercise → "Open in workshop" does not start
 * Python again. They close a while after the learner left the page. The Python runner boots with the packages it was asked for
 * so far (their union, review X13): a project that needs fewer runs in it as it is, so going back and forth between a free project
 * and an activity's numpy project starts Python once; it is made again only for a package it lacks (then with the union, up to
 * PY_PACKAGES_MAX; past that, with the project's own).
 *
 * The store is kept for the page load too, so a project the store refused to write (the account in use on another device, the
 * device full) stays in memory after the learner left the page and is written once it can be; a tab closed meanwhile asks first
 * (beforeunload).
 */
import { mountDebugger, traceRun } from '../runtimes/code/debug/index.ts';
import { createPythonRunner } from '../runtimes/code/python.ts';
import { createSandboxRunner, type SandboxRunner } from '../runtimes/code/sandbox.ts';
import { createServerRunner } from '../runtimes/code/server.ts';
import type { CodeRunner } from '../runtimes/code/types.ts';
import { deviceOnline, deviceRunServer } from '../adapters/device/code-server.ts';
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
import type { WorkshopStore } from './workshop-screen.ts';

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
    protocol's envelope that the Python runner speaks with its frame (src/features/activities/domain/protocol.ts) */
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
/** the most packages the Python runner boots with (the runner refuses more than 12: src/runtimes/py-module/runner.ts) */
const PY_PACKAGES_MAX = 12;
/** how long the runners stay after the learner left the page (ms) */
const IDLE_MS = 5 * 60_000;

/** the runners of this page load (made when first needed) */
function pageRunners(): WorkshopRunners {
  let holder: HTMLElement | null = null,
    sandbox: SandboxRunner | null = null,
    pyService: ReturnType<typeof createPyService> | null = null,
    py: { key: string; r: PyRunner } | null = null,
    listen: ((p: Readonly<Record<string, unknown>>) => void) | null = null,
    server: CodeRunner | null = null,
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
    // the languages our server runs: code.run_server through our API (src/adapters/device/code-server.ts), one runner a page load
    server: () => (server ??= createServerRunner({ call: deviceRunServer, online: deviceOnline, now: () => Date.now() })),
    pyAvailable: () => service().available(),
    async pyMissing(packages) {
      try {
        return (await service().need([...packages])).missingBytes;
      } catch {
        return null; // no manifest yet (offline): the runner says why
      }
    },
    python(packages) {
      const have = py?.key ? py.key.split(',') : [];
      if (py && packages.every(p => have.includes(p))) return py.r; // it has them all already: no new start
      const union = [...new Set([...have, ...packages])].sort();
      const want = union.length <= PY_PACKAGES_MAX ? union : [...new Set(packages)].sort();
      const key = want.join(',');
      py?.r.close();
      const r = createPythonRunner(
        service(),
        { id: 'workshop', runtime: 'code@1', timeMs: RUN_MS, packages: want },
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
      server?.stop?.();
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
let store: WorkshopStore | null = null;
/** projects the store could not write yet: closing the tab asks first */
const leaving = (e: BeforeUnloadEvent): void => {
  if (store?.unsaved().length) e.preventDefault();
};

const piece: WorkshopPiece = Object.freeze({
  mount: ({ kv, ...deps }: WorkshopMount) => {
    if (!store) addEventListener('beforeunload', leaving);
    return mountWorkshop({
      ...deps,
      store: (store ??= workshopStore({ kv }, deps.now)),
      runners: (runners ??= pageRunners()),
      debugger: debuggerPlugin,
      sqlView: mountSqlView,
    });
  },
});
(globalThis as Record<string, unknown>)[WORKSHOP_PIECE_KEY] = piece;
