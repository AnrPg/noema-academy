/**
 * The Roadmap dialogs behind their lazy piece (roadmap-dialogs-door.ts loads it): a dialog opens once build/roadmap-dialogs.js
 * is in; only the import dialog, which parses a map at once, also waits for build/roadmap-services.js (review L2-1), so the
 * others open offline before that piece is in the runtime cache. What answers at once is here (nodeInfo, exportMap).
 */
import type { SubjectChoice } from '../features/roadmaps/domain/dialogs.ts';
import type { AttachDone, RoadmapDialogs } from '../features/roadmaps/ui/dialogs/index.ts';
import type { RoadmapsData } from '../features/roadmaps/ui/index.ts';
import type { I18n } from '../ports/i18n.ts';
import type { RoadmapDialogsPiece } from './roadmap-dialogs-door.ts';

export interface GateDeps {
  /** brings build/roadmap-dialogs.js (once; a failed load may be tried again) */
  load: () => Promise<RoadmapDialogsPiece>;
  /** brings build/roadmap-services.js, for the import dialog's synchronous parse */
  toolsReady: () => Promise<void>;
  data: RoadmapsData;
  i18n: I18n;
  page: { readonly customElements: CustomElementRegistry };
  report: (e: unknown, where: string) => void;
}

export function roadmapDialogsGate(o: GateDeps): RoadmapDialogs {
  const { load, toolsReady, data, i18n, page, report } = o;
  let api: RoadmapDialogs | null = null;
  const ready = async (): Promise<RoadmapDialogs> => {
    if (api) return api;
    const p = await load();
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
    // only the import dialog parses at once, so only it waits for build/roadmap-services.js (review L-2, L2-1): the
    // other dialogs open without it (offline, before the piece is in the runtime cache)
    importMap: acc =>
      void run(async a => {
        await toolsReady();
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
