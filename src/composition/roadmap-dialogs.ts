/**
 * The Roadmap dialogs' port (src/features/roadmaps/ui/dialogs/port.ts) over the app as it is today: the overlays and pages
 * of window.Noema, the Roadmaps and their editing of window.NoemaCurriculum (.Edit, .Gen), importing a map
 * (NoemaCurImport), leaving a shared one (NoemaCurShare), the AI keys (NoemaLLM, NoemaClaude), the cloud (NoemaCloud), the
 * files of the sources (NoemaSrcFiles) and the viewer (NoemaCore.viewer). Each global is read when it is used (the older
 * scripts load after build/ui.js); the lead swaps this file for the TypeScript services, never the dialogs.
 */
import type { BlankOptions, FileMatch, PackSource, PackWithSources, SubjectChoice } from '../features/roadmaps/domain/dialogs.ts';
import type { MaterialFile, Roadmap } from '../features/roadmaps/domain/model.ts';
import type { StepStatus } from '../features/roadmaps/domain/status.ts';
import type { DialogsPort, EditPort, ImportPort, ParsedMap, SourceAvailability } from '../features/roadmaps/ui/index.ts';
import type { Unsubscribe } from '../ports/common.ts';
import { accountRecordKey } from '../ports/storage.ts';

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
  NoemaCurriculum?: {
    blank(o: BlankOptions): Roadmap;
    save(acc: string, c: Roadmap): void;
    remove(acc: string, id: string): void;
    build(
      acc: string,
      c: Roadmap,
      o?: { signal?: AbortSignal; onLog?: (m: string, cur: Roadmap, extra?: { progress?: number }) => void },
    ): Promise<Roadmap>;
    onChange(f: (acc: string, c: Roadmap | null) => void): Unsubscribe;
    stepsOf(acc: string, subjectId: string): { c: Roadmap; nid: string }[];
    nodeStatus(acc: string, c: Roadmap, id: string): StepStatus | undefined;
    materialFile(acc: string, c: Roadmap, sid: string, f: MaterialFile): Promise<{ blob?: Blob; type?: string } | null>;
    Edit: EditPort;
    Gen: { kick(): void; request(c: Roadmap, id: string, o: { resume: boolean }): void; paused(): boolean; setPaused(v: boolean): void };
  };
  NoemaCurImport?: {
    parse: ImportPort['parse'];
    aiRead: ImportPort['aiRead'];
    matchFiles(parsed: ParsedMap, files: readonly File[]): FileMatch<File>[];
    unzipMaterial(f: File): Promise<File[]>;
    create: ImportPort['create'];
  };
  NoemaCurShare?: { leave(acc: string, cid: string): Promise<void> };
  NoemaLLM?: { pick(acc: string, provider: string): string | null };
  NoemaClaude?: {
    Key: { looksValid(k: string): boolean; set(acc: string, k: string, remember: boolean): void };
    models(k: string): Promise<unknown>;
  };
  NoemaCloud?: { session?: () => { user: { id: string } } | null; push?: (acc: string) => Promise<unknown> };
  NoemaSrcFiles?: {
    available(acc: string, sid: string, s: PackSource): SourceAvailability | null;
    get(acc: string, sid: string, srcId: string): Promise<{ blob?: Blob; name?: string; type?: string } | null>;
    MAX?: number;
  };
  NoemaCore?: {
    viewer?: { open(o: Record<string, unknown>): unknown };
    storage: { kv: { get(key: string): string | null } };
    errors?: { report(e: unknown, o: { where: string; severity: string }): void };
  };
}

/** 2 GB: the largest file the device stores when engine/srcfiles.js says nothing */
const MAX_FILE = 2147483648;

export function legacyDialogsPort(win: Window): DialogsPort {
  const g = (): Globals => win as unknown as Globals;
  const need = <K extends keyof Globals>(k: K, file: string): NonNullable<Globals[K]> => {
    const v = g()[k];
    if (!v) throw new Error(`${file} is not loaded`);
    return v;
  };
  const C = (): NonNullable<Globals['NoemaCurriculum']> => need('NoemaCurriculum', 'NoemaCore.roadmaps.curriculum');
  const I = (): NonNullable<Globals['NoemaCurImport']> => need('NoemaCurImport', 'NoemaCore.roadmaps.import');
  const N = (): NonNullable<Globals['Noema']> => need('Noema', 'build/ui.js');
  const call = <F extends Fn | undefined>(f: F, what: string): NonNullable<F> => {
    if (!f) throw new Error(`${what} is not loaded`);
    return f;
  };
  const report = (where: string) => (e: unknown) => {
    g().NoemaCore?.errors?.report(e, { where, severity: 'warning' });
  };
  // the curriculum's editing, read at call time
  const E = (): EditPort => C().Edit;
  const edit: EditPort = {
    possibleParents: (c, id) => E().possibleParents(c, id),
    possibleChildren: (c, id) => E().possibleChildren(c, id),
    update: (acc, cid, id, patch) => E().update(acc, cid, id, patch),
    add: (acc, cid, o) => E().add(acc, cid, o),
    remove: (acc, cid, id, o) => E().remove(acc, cid, id, o),
    plan: (acc, cid, ids, o) => E().plan(acc, cid, ids, o),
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
      need('NoemaCore', 'build/app.js').viewer?.open(o);
    },

    blank: o => C().blank(o),
    save: (acc, c) => {
      C().save(acc, c);
    },
    remove: (acc, id) => {
      C().remove(acc, id);
    },
    build: (acc, c, o) => C().build(acc, c, o),
    onSaved: f => C().onChange(f),
    stepsOf: (acc, sid) => C().stepsOf(acc, sid),
    nodeStatus: (acc, c, id) => C().nodeStatus(acc, c, id),
    materialFile: (acc, c, sid, f) => C().materialFile(acc, c, sid, f),
    edit,
    importer: {
      parse: (text, o) => I().parse(text, o),
      aiRead: (acc, text, o) => I().aiRead(acc, text, o),
      matchFiles: (p, files) => I().matchFiles(p, files),
      unzip: f => I().unzipMaterial(f),
      create: (acc, p, o) => I().create(acc, p, o),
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
    leave: (acc, cid) => need('NoemaCurShare', 'NoemaCore.roadmaps.share').leave(acc, cid),

    pick: (acc, provider) => g().NoemaLLM?.pick(acc, provider) ?? null,
    prefs(acc) {
      try {
        const v = JSON.parse(g().NoemaCore?.storage.kv.get(accountRecordKey(acc, 'settings')) ?? '{}') as unknown;
        return v && typeof v === 'object' ? v : {};
      } catch {
        return {}; // unreadable settings: the defaults
      }
    },
    claudeKey: {
      looksValid: k => !!g().NoemaClaude?.Key.looksValid(k),
      check: async k => {
        await need('NoemaClaude', 'engine/claude.js').models(k);
      },
      set: (acc, k) => {
        need('NoemaClaude', 'engine/claude.js').Key.set(acc, k, true);
      },
    },
    push(acc) {
      if (g().NoemaCloud?.session?.()) void g().NoemaCloud?.push?.(acc).catch(report('roadmaps.push'));
    },

    subjects: async acc => await call(N().subjectsFor, 'Noema.subjectsFor')(acc),
    loadSubject: async (acc, id) => (await g().Noema?.loadSubject?.(acc, id)) ?? null,
    sourceAvailable: (acc, sid, s) => g().NoemaSrcFiles?.available(acc, sid, s) ?? null,
    sourceFile: (acc, sid, srcId) => need('NoemaSrcFiles', 'engine/srcfiles.js').get(acc, sid, srcId),
    maxFileSize: () => g().NoemaSrcFiles?.MAX ?? MAX_FILE,
  };
}
