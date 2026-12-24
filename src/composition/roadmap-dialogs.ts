/**
 * The Roadmap dialogs' port (src/features/roadmaps/ui/dialogs/port.ts) over the app as it is today: the overlays and pages
 * of window.Noema, the Roadmaps and their editing (NoemaCore.roadmaps.curriculum: .Edit, .Gen), importing a map
 * (NoemaCore.roadmaps.import), leaving a shared one (NoemaCore.roadmaps.share), the AI keys (NoemaCore.ai.llm, NoemaClaude), the cloud (NoemaCloud), the
 * files of the sources (NoemaCore.sourceFiles) and the viewer (NoemaCore.viewer). Each global is read when it is used (the older
 * scripts load after build/ui.js); the lead swaps this file for the TypeScript services, never the dialogs.
 */
import type { PackSource, PackWithSources, SubjectChoice } from '../features/roadmaps/domain/dialogs.ts';
import type { DialogsPort, EditPort, SourceAvailability } from '../features/roadmaps/ui/index.ts';
import { accountRecordKey } from '../ports/storage.ts';
import { NoemaError } from '../kernel/errors.ts';
import { asBuilding } from '../features/roadmaps/domain/building.ts';
import { parsedBack, parsedView } from './roadmaps-ui-views.ts';
import { roadmapBuilder, roadmapImport, roadmapShare, type RoadmapBuilder, type RoadmapImport } from './roadmaps-logic.ts';

type Fn = (...a: never[]) => unknown;
/** What the dialogs use of the older globals (engine/*.js). */
interface Globals {
  Noema?: {
    overlay?: (build: (box: HTMLElement, close: () => void) => void, o?: { closable?: boolean }) => () => void;
    curricula?: () => void;
    curriculumMap?: (cid: string, step: null, o: { app: boolean }) => void;
    claudeSetupView?: (acc: string, o: { open: string }) => HTMLElement;
    toast?: (m: string, ms?: number) => void;
    subjectsFor?: (acc: string) => Promise<SubjectChoice[]>;
    loadSubject?: (acc: string, id: string) => Promise<PackWithSources | null>;
  };
  NoemaCore?: {
    cloud?: { session?: () => { user: { id: string } } | null; push?: (acc: string) => Promise<unknown> };
    sourceFiles?: {
      available(acc: string, sid: string, s: PackSource): SourceAvailability | null;
      get(acc: string, sid: string, srcId: string): Promise<{ blob?: Blob; name?: string; type?: string } | null>;
      MAX?: number;
    };
    ai?: {
      llm?: { pick(acc: string, provider: string): string | null };
      claude?: {
        Key: { looksValid(k: string): boolean; set(acc: string, k: string, remember: boolean): void };
        models(k: string): Promise<unknown>;
      };
    };
    viewer?: { open(o: Record<string, unknown>): unknown };
    storage: { kv: { get(key: string): string | null } };
    errors?: { report(e: unknown, o: { where: string; severity: string }): void };
  };
}

/** 2 GB: the largest file the device stores when NoemaCore.sourceFiles says nothing */
const MAX_FILE = 2147483648;

export function legacyDialogsPort(win: Window): DialogsPort {
  const g = (): Globals => win as unknown as Globals;
  const need = <T>(v: T | undefined, name: string): T => {
    if (!v) throw new Error(`${name} is not loaded`);
    return v;
  };
  const there = <T>(v: T | undefined, name: string): T => {
    if (v === undefined) throw new NoemaError('dependency.unavailable', `${name} is not ready`);
    return v;
  };
  const C = (): RoadmapBuilder => there(roadmapBuilder(win), 'NoemaCore.roadmaps.curriculum');
  const I = (): RoadmapImport => there(roadmapImport(win), 'NoemaCore.roadmaps.import');
  const N = (): NonNullable<Globals['Noema']> => need(g().Noema, 'build/ui.js');
  const call = <F extends Fn | undefined>(f: F, what: string): NonNullable<F> => {
    if (!f) throw new Error(`${what} is not loaded`);
    return f;
  };
  const report = (where: string) => (e: unknown) => {
    g().NoemaCore?.errors?.report(e, { where, severity: 'warning' });
  };
  /** a refusal of the editing (a Roadmap that is gone) → the error the dialog shows */
  const granted = <T extends object>(r: T | { error: string; code?: string }): T => {
    if ('error' in r) throw NoemaError.fromInfo({ code: r.code, message: r.error }, 'state.not_found');
    return r;
  };
  // the curriculum's editing, read at call time
  const E = (): RoadmapBuilder['Edit'] => C().Edit;
  const edit: EditPort = {
    possibleParents: (c, id) => E().possibleParents(c, id),
    possibleChildren: (c, id) => E().possibleChildren(c, id),
    update: (acc, cid, id, patch) => E().update(acc, cid, id, patch),
    add: (acc, cid, o) => E().add(acc, cid, o),
    remove: (acc, cid, id, o) => E().remove(acc, cid, id, o),
    plan: async (acc, cid, ids, o) => granted(await C().Edit.plan(acc, cid, ids, o)),
    replanAll: (acc, cid, o) => E().replanAll(acc, cid, o),
    assign: (acc, cid, nid, sid, o) => E().assign(acc, cid, nid, sid, o),
    detach: (acc, cid, nid) => E().detach(acc, cid, nid),
    addMaterial: (acc, cid, id, items) => E().addMaterial(acc, cid, id, items),
    removeMaterial: (acc, cid, id, srcId) => E().removeMaterial(acc, cid, id, srcId),
    setMaterialRange: (acc, cid, id, srcId, range) => E().setMaterialRange(acc, cid, id, srcId, range),
  };
  return {
    overlay: (build, o) => call(N().overlay, 'Noema.overlay')(build, o),
    openLibrary: () => {
      call(N().curricula, 'Noema.curricula')();
    },
    openMap: (cid, { app = false } = {}) => {
      call(N().curriculumMap, 'Noema.curriculumMap')(cid, null, { app });
    },
    claudeSetup: acc => g().Noema?.claudeSetupView?.(acc, { open: 'C' }) ?? null,
    toast: (text, ms) => {
      g().Noema?.toast?.(text, ms);
    },
    confirm: text => win.confirm(text),
    async wakeLock() {
      const nav = win.navigator;
      const lock = 'wakeLock' in nav ? await nav.wakeLock.request('screen').catch(() => null) : null; // none, or refused (a hidden page, a battery saver): the planning runs anyway
      return lock
        ? () => {
            void lock.release().catch(report('roadmaps.wakeLock'));
          }
        : null;
    },
    download(blob, name) {
      const a = win.document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      win.document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
      }, 15000);
    },
    view: o => {
      need(g().NoemaCore, 'build/app.js').viewer?.open(o);
    },

    blank: o => C().blank(o),
    save: (acc, c) => {
      C().save(acc, c);
    },
    remove: (acc, id) => {
      C().remove(acc, id);
    },
    build: (acc, c, o) => C().build(acc, asBuilding(c), o),
    onSaved: f =>
      C().onChange((acc, c) => {
        if (acc !== null) f(acc, c); // the guest's Roadmaps (no account) are not in the dialogs
      }),
    stepsOf: (acc, sid) => C().stepsOf(acc, sid),
    nodeStatus: (acc, c, id) => C().nodeStatus(acc, c, id),
    materialFile: (acc, c, sid, f) => C().materialFile(acc, c, sid, f),
    edit,
    importer: {
      parse: (text, o) => parsedView(I().parse(text, { ...o, mode: o.mode === 'sequence' ? 'sequence' : 'parallel' })),
      aiRead: async (acc, text, o) => parsedView(await I().aiRead(acc, text, o)),
      matchFiles: (p, files) => I().matchFiles(parsedBack(p), files),
      unzip: async f => (await I().unzipMaterial(f)).map(b => (b instanceof File ? b : new File([b], b.name, { type: b.type }))),
      create: async (acc, p, o) => {
        const c = await I().create(acc, parsedBack(p), o);
        if (!c) throw new NoemaError('state.not_found', 'the imported Roadmap was not saved'); // i18n-ignore (never: create saves it first)
        return c;
      },
    },
    kick: () => {
      C().Gen.kick();
    },
    request: (c, id, o) => {
      C().Gen.request(c, id, o);
    },
    paused: () => C().Gen.paused(),
    setPaused: on => {
      C().Gen.setPaused(on);
    },
    leave: async (acc, cid) => {
      await there(roadmapShare(win), 'NoemaCore.roadmaps.share').leave(acc, cid);
    },

    pick: (acc, provider) => g().NoemaCore?.ai?.llm?.pick(acc, provider) ?? null,
    prefs(acc) {
      try {
        const v = JSON.parse(g().NoemaCore?.storage.kv.get(accountRecordKey(acc, 'settings')) ?? '{}') as unknown;
        return v && typeof v === 'object' ? v : {};
      } catch {
        return {}; // unreadable settings: the defaults
      }
    },
    claudeKey: {
      looksValid: k => !!g().NoemaCore?.ai?.claude?.Key.looksValid(k),
      check: async k => {
        await need(g().NoemaCore?.ai?.claude, 'NoemaCore.ai.claude').models(k);
      },
      set: (acc, k) => {
        need(g().NoemaCore?.ai?.claude, 'NoemaCore.ai.claude').Key.set(acc, k, true);
      },
    },
    push(acc) {
      if (g().NoemaCore?.cloud?.session?.()) void g().NoemaCore?.cloud?.push?.(acc).catch(report('roadmaps.push'));
    },

    subjects: async acc => await call(N().subjectsFor, 'Noema.subjectsFor')(acc),
    loadSubject: async (acc, id) => (await g().Noema?.loadSubject?.(acc, id)) ?? null,
    sourceAvailable: (acc, sid, s) => g().NoemaCore?.sourceFiles?.available(acc, sid, s) ?? null,
    sourceFile: (acc, sid, srcId) => need(g().NoemaCore?.sourceFiles, 'NoemaCore.sourceFiles').get(acc, sid, srcId),
    maxFileSize: () => g().NoemaCore?.sourceFiles?.MAX ?? MAX_FILE,
  };
}
