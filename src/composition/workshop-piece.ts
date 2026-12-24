/**
 * The entry of build/workshop.js (tools/esbuild.mjs, kind "lazy"): the code workshop's page (#/playground,
 * src/composition/workshop-screen.ts) with the code@1 parts it reuses — the editor door, the browser sandbox, the Python runner —
 * and the plugins of the workshop: the SQL view (Result · Plan · Schema, src/runtimes/code/sqlview.ts) and the Python debugger
 * (the memory picture, src/runtimes/code/debug). The page runs the piece the first time #/playground opens
 * (src/composition/shell/workshop-page.ts); it hands over self.__noemaWorkshopPiece.
 */
import { mountDebugger, traceRun } from '../runtimes/code/debug/index.ts';
import { mountSqlView } from '../runtimes/code/sqlview.ts';
import { mountWorkshop, type WorkshopDebugger, type WorkshopDeps, type WorkshopScreen } from './workshop-screen.ts';
import { workshopStore, type WorkshopKv } from './workshop-store.ts';

/** what the page hands the piece: the account's store, and the rest of the screen's needs but its plugins */
export type WorkshopMount = Omit<WorkshopDeps, 'debugger' | 'sqlView' | 'store' | 'host'> & { readonly kv: WorkshopKv };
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
const host: WorkshopDeps['host'] = {
  asset: p => (W().NOEMA_ENGINE_BASE ?? 'engine/') + p.replace(/^\/+/, ''),
  warn: (...w: readonly unknown[]) => {
    console.warn(...w);
  },
  config: k => W().NOEMA_CONFIG?.[k],
  message: (type, payload, extra) => ({ p: 'noema.activity', v: 1, type, payload: payload ?? {}, ...(extra ?? {}) }),
};

const piece: WorkshopPiece = Object.freeze({
  mount: ({ kv, ...deps }: WorkshopMount) =>
    mountWorkshop({ ...deps, host, store: workshopStore({ kv }, deps.now), debugger: debuggerPlugin, sqlView: mountSqlView }),
});
(globalThis as Record<string, unknown>)[WORKSHOP_PIECE_KEY] = piece;
