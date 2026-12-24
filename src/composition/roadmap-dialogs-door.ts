/**
 * NoemaShell.roadmaps (build/ui.js; window.NoemaCurMap while the older screens call it by that name): the Roadmap dialogs
 * of src/features/roadmaps/ui/dialogs — a new Roadmap and its planning, subjects on steps, a step's editor and sources,
 * importing a map, the settings. What answers at once is here (nodeInfo, exportMap); the dialogs are the lazy piece
 * build/roadmap-dialogs.js (src/composition/roadmap-dialogs-piece.ts, on build/ui.js's Lit and kit), run the first time
 * one opens.
 */
import type { SubjectChoice } from '../features/roadmaps/domain/dialogs.ts';
import type { AttachDone, RoadmapDialogs } from '../features/roadmaps/ui/dialogs/index.ts';
import type { RoadmapsData } from '../features/roadmaps/ui/index.ts';
import type { I18n } from '../ports/i18n.ts';
import { pieceLoader } from './pieces.ts';
import { roadmapToolsReady } from './roadmaps-logic.ts';
import { UI_SHARED, UI_SHARED_KEY } from './ui-shared.ts';

/** Where build/roadmap-dialogs.js leaves its module (src/composition/roadmap-dialogs-piece.ts). */
export const ROADMAP_DIALOGS_PIECE_KEY = '__noemaRoadmapDialogsPiece';

export interface RoadmapDialogsPiece {
  define(registry: CustomElementRegistry): void;
  dialogs(data: RoadmapsData, i18n: I18n): RoadmapDialogs;
}

export function roadmapDialogsDoor(
  data: RoadmapsData,
  i18n: I18n,
  page: { readonly customElements: CustomElementRegistry },
  script: string | undefined,
  report: (e: unknown, where: string) => void,
): RoadmapDialogs {
  (globalThis as Record<string, unknown>)[UI_SHARED_KEY] ??= UI_SHARED;
  const load = pieceLoader<RoadmapDialogsPiece>(script, 'roadmap-dialogs', ROADMAP_DIALOGS_PIECE_KEY);
  let api: RoadmapDialogs | null = null;
  const ready = async (): Promise<RoadmapDialogs> => {
    if (api) return api;
    const [p] = await Promise.all([load(), roadmapToolsReady(globalThis)]); // the import dialog parses at once (L-2)
    p.define(page.customElements);
    return (api = p.dialogs(data, i18n));
  };
  /** a dialog opens once the piece is in (a failed load is reported and said) */
  const run = async (f: (a: RoadmapDialogs) => unknown): Promise<void> => {
    try {
      await f(await ready());
    } catch (e) {
      report(e, 'roadmaps.dialogs');
      data.dialogs.toast('⚠️ ' + i18n.err(e), 6000);
    }
  };
  const api0: RoadmapDialogs = {
    create: acc =>
      void run(a => {
        a.create(acc);
      }),
    importMap: acc =>
      void run(a => {
        a.importMap(acc);
      }),
    progress: (acc, c, o) =>
      void run(a => {
        a.progress(acc, c, o);
      }),
    planNow: (acc, cid) =>
      void run(a => {
        a.planNow(acc, cid);
      }),
    nodeInfo: (acc, ref) => {
      const c = ref?.id ? data.roadmap(acc, ref.id) : null,
        n = c && ref?.node ? c.nodes[ref.node] : undefined;
      return c && n && ref?.node ? { c, n, st: data.dialogs.nodeStatus(acc, c, ref.node) } : null;
    },
    editStep: (acc, cid, id, o) =>
      void run(a => {
        a.editStep(acc, cid, id, o);
      }),
    attachDialog: (
      acc,
      o?: { cid?: string | null; nid?: string | null; subject?: SubjectChoice | null; onDone?: (d: AttachDone) => void },
    ) => run(a => a.attachDialog(acc, o)),
    attachMany: (acc, cid, o) => run(a => a.attachMany(acc, cid, o)),
    replanNow: (acc, cid, nid) => run(a => a.replanNow(acc, cid, nid)),
    stepSources: (acc, cid, id) =>
      void run(a => {
        a.stepSources(acc, cid, id);
      }),
    setupClaude: acc =>
      void run(a => {
        a.setupClaude(acc);
      }),
    settings: (acc, cid, o) =>
      void run(a => {
        a.settings(acc, cid, o);
      }),
    exportMap: (acc, cid) => {
      data.dialogs.download(
        new Blob([JSON.stringify(data.roadmap(acc, cid), null, 1)], { type: 'application/json' }),
        `curriculum-${cid}.json`,
      );
    },
  };
  return Object.freeze(api0);
}
