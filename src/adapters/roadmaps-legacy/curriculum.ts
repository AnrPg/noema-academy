/**
 * The Roadmap builder's ports (src/features/roadmaps/application/curriculum-ports.ts) over the older engine scripts of
 * today: the account's keys (Noema.kv writes, so they sync; NoemaCore.storage reads), the words (NoemaI18n, else the
 * English catalog, else the key), the AI (NoemaCore.ai.llm), the Claude skill jobs (NoemaClaude), the stored files (NoemaCore.sourceFiles),
 * the viewer, the learning log's fold and the error journal (NoemaCore), the library (Noema), the cloud (NoemaCloud), the
 * in-browser pack generator (NoemaCore.packgen), a shared Roadmap's claims (NoemaCurShare) and the page's visibility.
 *
 * Every global is read at call time, from `page()`: the window in the app, the connector's scope for the app files it
 * runs, a vm's window in the node suites. Nothing is touched when this module is imported. A later phase replaces this
 * adapter (the scripts become ports of their own); the feature never changes for it.
 */
import { NoemaError, type Severity } from '../../kernel/errors.ts';
import { accountRecordKey } from '../../ports/storage.ts';
import { asText } from '../../kernel/text.ts';

type Fn = (...a: never[]) => unknown;
type Rec = Record<string, unknown>;
/** A subject's card as the Roadmap builder reads it (structurally its SubjectMeta, curriculum-ports.ts). */
export interface SubjectMeta {
  id: string;
  kind?: string;
  title?: string;
  description?: string;
  version?: string | null;
  [k: string]: unknown;
}
/** What the AI used (NoemaCore.ai.llm's counts). */
interface Usage {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
}

/** The globals this adapter reads (each optional: the connector and the node suites have only some). */
export interface CurriculumGlobals {
  Noema?: {
    kv?: { set(k: string, v: string): unknown; del(k: string): unknown };
    importPack?(acc: string | null, pack: unknown, meta: object): Promise<unknown>;
    loadSubject?(acc: string | null, id: string): Promise<unknown>;
    getPackById?(acc: string | null, id: string): Promise<unknown>;
    subjectsFor?(acc: string | null): Promise<readonly ({ id: string } & Rec)[]>;
    deleteSubject?(o: object): Promise<unknown>;
    unlinkFromStep?(acc: string, id: string, step?: { roadmap: string; node: string | null }): void;
    notice?(text: string): unknown;
    toast?(text: string, ms?: number): unknown;
  };
  NoemaCore?: {
    i18nRuntime?: { t(k: string, p?: Rec): string; err(e: unknown): string };
    sourceFiles?: {
      get(acc: string | null, subj: string, id: string): Promise<{ blob?: Blob; type?: string } | null>;
      put(acc: string | null, subj: string, id: string, file: Blob, meta: object): Promise<unknown>;
      remove(acc: string | null, subj: string, id: string): Promise<unknown>;
      removeAll(acc: string | null, subj: string): Promise<unknown>;
      sha256(file: Blob): Promise<string | null>;
      packaged(pack: unknown): readonly ({ file: string; sha256?: string } & Rec)[];
      attachPackaged(acc: string | null, pack: unknown, get: (path: string) => Blob | null, o: object): Promise<unknown>;
      attachActivityFiles?(acc: string | null, pack: unknown, get: (path: string) => Blob | null): Promise<unknown>;
      link(acc: string | null, subj: string, srcId: string, ref: object, meta: object): unknown;
    };
    cloud?: { session?(): unknown; push(acc: string | null): Promise<unknown> };
    ai?: {
      llm?: {
        pick(acc: string | null, pref?: string): string | null;
        json(o: object): Promise<{ data: unknown; usage?: unknown }>;
        replyLang?(acc: string | null): { code: string; name: string; address?: string } | null;
        sameLang(a: string, b: string | undefined): boolean;
      };
      claude?: {
        Key: { get(acc: string | null): string };
        models(key: string): Promise<readonly { id: string }[]>;
        defaultModel(list: readonly { id: string }[]): string;
        jobs(acc: string | null): Promise<unknown[]>;
        create(o: object): Promise<unknown>;
        run(job: unknown, key: string, o: object): Promise<unknown>;
        answer(job: unknown, key: string, text: string, o: object): Promise<unknown>;
        deleteJob(id: string): Promise<unknown>;
        saveJob(job: unknown): unknown;
        cost(usage: unknown, model: string | undefined): unknown;
      };
    };
    packgen?: { generate(o: object): Promise<unknown> };
    storage?: {
      kv: {
        get(k: string): string | null;
        set(k: string, v: string): unknown;
        delete(k: string): unknown;
        keys(prefix: string): readonly string[];
      };
    };
    i18n?: { locale(): string; chain(t?: string): readonly string[] };
    viewer?: { extract(blob: Blob, name: string, o: object): Promise<Rec> };
    learning?: { progressOf?(acc: string | null, subject: string): unknown };
    errors?: { report(e: unknown, o: { where: string; severity: Severity }): unknown };
  };
  NOEMA_I18N?: { en?: { m?: Readonly<Record<string, string>> } };
  IntlMessageFormat?: unknown;
  NoemaCurShare?: {
    taken(c: unknown, nid: string): unknown;
    isMember(c: unknown): unknown;
    claim?(acc: string | null, c: unknown, nid: string): Promise<unknown>;
    ensureNodeFiles?(acc: string | null, c: unknown, nid: string): Promise<unknown>;
    renew?(acc: string | null, c: unknown, nid: string): unknown;
    release?(acc: string | null, c: unknown, nid: string): unknown;
    contribute?(acc: string | null, cid: string, nid: string): Promise<unknown>;
    start?(acc: string | null): unknown;
  };
  document?: {
    visibilityState?: string;
    addEventListener?(type: string, f: () => void): void;
    removeEventListener?(type: string, f: () => void): void;
  };
}

/** A skill job of NoemaClaude (engine/claude.js keeps more fields; the feature reads these). */
export interface LegacyJob {
  id: string;
  budget: number;
  [k: string]: unknown;
}

const missing = (name: string): NoemaError => new NoemaError('dependency.unavailable', `${name} is not loaded`);

/** A card of the library as the picker reads it: its words are text, whatever the card holds (a newer connector's, a mistake). */
export function subjectMeta(r: { id: unknown } & Rec): SubjectMeta {
  const text = (k: string): Partial<Record<string, string>> => (r[k] === undefined || r[k] === null ? {} : { [k]: asText(r[k]) });
  return {
    ...r,
    id: asText(r.id),
    ...text('kind'),
    ...text('title'),
    ...text('description'),
    version: typeof r['version'] === 'string' ? r['version'] : null,
  };
}
/** A skill job as NoemaClaude keeps it: an object with its id (the same object, which the store keeps by identity). */
function asJob(x: unknown): LegacyJob {
  if (!x || typeof x !== 'object' || typeof (x as { id?: unknown }).id !== 'string')
    throw new NoemaError('invariant.failed', 'NoemaClaude answered with something that is not a job');
  return x as LegacyJob;
}

/** An ICU message of the English catalog with its parameters, without the i18n runtime (the connector, node). */
function formatEnglish(g: CurriculumGlobals, k: string, p: object | undefined, report: (e: unknown) => void): string {
  const m = g.NOEMA_I18N?.en?.m?.[k];
  if (m == null) return k;
  const F = g.IntlMessageFormat as { IntlMessageFormat?: unknown; default?: unknown } | Fn | undefined;
  const M = (F && typeof F === 'object' ? (F.IntlMessageFormat ?? F.default) : F) as
    (new (m: string, l: string, f: undefined, o: object) => { format(p: object): unknown }) | undefined;
  if (!M) return m;
  try {
    return String(new M(m, 'en', undefined, { ignoreTag: true }).format(p ?? {}));
  } catch (e) {
    report(e);
    return m;
  }
}

/** A shared Roadmap's claims as the builder calls them (NoemaCore.roadmaps.share). */
export type ShareClaims = NonNullable<CurriculumGlobals['NoemaCurShare']>;

/** The ports of the Roadmap builder over the page's globals (read at each call). share: the sharing service, from the
    composition root's container (the app); without it (the node suites, the connector) the page's NoemaCurShare. */
export function legacyCurriculumPorts(page: () => CurriculumGlobals, o: { share?: () => ShareClaims | undefined } = {}) {
  const report = (where: string, e: unknown, severity: Severity = 'error'): void => {
    const E = page().NoemaCore?.errors;
    if (E) E.report(e, { where, severity });
    else console.warn('[' + where + ']', e);
  };
  const store = () => {
    const s = page().NoemaCore?.storage?.kv;
    if (!s) throw missing('NoemaCore.storage');
    return s;
  };
  const llm = () =>
    page().NoemaCore?.ai?.llm ??
    (() => {
      throw missing('NoemaCore.ai.llm');
    })();
  const claude = () =>
    page().NoemaCore?.ai?.claude ??
    (() => {
      throw missing('NoemaCore.ai.claude');
    })();
  const files = () =>
    page().NoemaCore?.sourceFiles ??
    (() => {
      throw missing('NoemaCore.sourceFiles');
    })();
  const noema = () =>
    page().Noema ??
    (() => {
      throw missing('Noema');
    })();
  const shareOf = (): ShareClaims | undefined => (o.share ? o.share() : page().NoemaCurShare);

  return {
    kv: {
      accountKey: accountRecordKey,
      get: (k: string): string | null => {
        try {
          return store().get(k);
        } catch (e) {
          report('roadmaps.kv', e, 'warning');
          return null;
        }
      },
      set: (k: string, v: string): void => {
        const N = page().Noema?.kv;
        if (N) N.set(k, v);
        else store().set(k, v);
      },
      delete: (k: string): void => {
        const N = page().Noema?.kv;
        if (N) N.del(k);
        else store().delete(k);
      },
      keys: (prefix: string): readonly string[] => store().keys(prefix),
    },
    /* this device's keys go straight to its store: Noema.kv would time them for the sync as an account's */
    device: {
      get: (k: string): string | null => {
        try {
          return store().get(k);
        } catch (e) {
          report('roadmaps.device', e, 'warning');
          return null;
        }
      },
      set: (k: string, v: string): void => {
        store().set(k, v);
      },
    },
    words: {
      t: (k: string, p?: Readonly<Rec>): string => {
        const I = page().NoemaCore?.i18nRuntime;
        return I
          ? I.t(k, p)
          : formatEnglish(page(), k, p, e => {
              report('roadmaps.words', e, 'warning');
            });
      },
      err: (e: unknown): string => {
        const I = page().NoemaCore?.i18nRuntime;
        return I ? I.err(e) : e instanceof Error ? e.message : String(e);
      },
    },
    reporter: { report },
    locale: (): { ui: string; chain: readonly string[] } | null => {
      const I = page().NoemaCore?.i18n;
      return I ? { ui: I.locale(), chain: I.chain() } : null;
    },
    onVisible: (f: () => void): (() => void) => {
      const d = page().document,
        h = (): void => {
          if (d?.visibilityState === 'visible') f();
        };
      d?.addEventListener?.('visibilitychange', h);
      return () => {
        d?.removeEventListener?.('visibilitychange', h);
      };
    },
    llm: {
      pick: (acc: string | null, provider: string | undefined): string | null => page().NoemaCore?.ai?.llm?.pick(acc, provider) ?? null,
      async json<T>(req: { validate?: (d: T) => string[] }): Promise<{ data: T; usage?: Usage | undefined }> {
        const r = await llm().json(req);
        return { data: r.data as T, usage: r.usage as Usage | undefined };
      },
      replyLang: (acc: string | null) => page().NoemaCore?.ai?.llm?.replyLang?.(acc) ?? null,
      sameLang: (a: string, b: string | undefined): boolean => llm().sameLang(a, b),
    },
    claude: {
      available: (): boolean => !!page().NoemaCore?.ai?.claude,
      key: (acc: string | null): string => claude().Key.get(acc),
      models: (key: string) => claude().models(key),
      defaultModel: (ms: readonly { id: string }[]): string => claude().defaultModel(ms),
      jobs: async (acc: string | null): Promise<LegacyJob[]> => (await claude().jobs(acc)).map(asJob),
      create: async (o: object & { files: readonly { blob: Blob; name: string; type: string }[] }): Promise<LegacyJob> =>
        asJob(await claude().create({ ...o, files: o.files.map(f => new File([f.blob], f.name, { type: f.type })) })),
      run: async (job: LegacyJob, key: string, o: object): Promise<LegacyJob> => asJob(await claude().run(job, key, o)),
      answer: async (job: LegacyJob, key: string, text: string, o: object): Promise<LegacyJob> =>
        asJob(await claude().answer(job, key, text, o)),
      deleteJob: (id: string) => claude().deleteJob(id),
      saveJob: (job: unknown) => claude().saveJob(job),
      cost: (usage: unknown, model: string | undefined) => claude().cost(usage, model),
    },
    files: {
      available: (): boolean => !!page().NoemaCore?.sourceFiles,
      get: (acc: string | null, s: string, id: string) => files().get(acc, s, id),
      put: (acc: string | null, s: string, id: string, file: Blob, meta: object) => files().put(acc, s, id, file, meta),
      remove: (acc: string | null, s: string, id: string) => files().remove(acc, s, id),
      removeAll: (acc: string | null, s: string) => files().removeAll(acc, s),
      sha256: (file: Blob) => files().sha256(file),
      packaged: (pack: unknown) => files().packaged(pack),
      attachPackaged: (acc: string | null, pack: unknown, get: (path: string) => Blob | null, o: object) =>
        files().attachPackaged(acc, pack, get, o),
      attachActivityFiles: async (acc: string | null, pack: unknown, get: (path: string) => Blob | null): Promise<unknown> =>
        files().attachActivityFiles?.(acc, pack, get),
      link: (acc: string | null, packId: string, srcId: string, ref: object, meta: object): void => {
        files().link(acc, packId, srcId, ref, meta);
      },
    },
    viewer: {
      available: (): boolean => !!page().NoemaCore?.viewer,
      extract: async (blob: Blob, name: string, o: object): Promise<Rec> => {
        const V = page().NoemaCore?.viewer;
        if (!V) throw missing('NoemaCore.viewer');
        return V.extract(blob, name, o);
      },
    },
    library: {
      available: (): boolean => !!page().Noema,
      importPack: (acc: string | null, pack: unknown, meta: object) => {
        const N = noema();
        if (!N.importPack) throw missing('Noema.importPack');
        return N.importPack(acc, pack, meta);
      },
      loadSubject: async (acc: string | null, id: string): Promise<unknown> => {
        const N = noema(); // 📦 an attached subject may be a library one
        return N.loadSubject ? N.loadSubject(acc, id) : N.getPackById ? N.getPackById(acc, id) : null;
      },
      subjectsFor: async (acc: string | null): Promise<SubjectMeta[]> => ((await page().Noema?.subjectsFor?.(acc)) ?? []).map(subjectMeta),
      deleteSubject: (o: object): Promise<unknown> => noema().deleteSubject?.(o) ?? Promise.resolve(null),
      unlinkFromStep: (acc: string | null, id: string, step?: { roadmap: string; node: string | null }): void => {
        if (!acc) return;
        const N = page().Noema;
        // without build/ui.js's library (a node suite, a page whose ui.js failed) the card keeps naming the step: said (L2-11)
        if (N?.unlinkFromStep) N.unlinkFromStep(acc, id, step);
        else report('roadmaps.unlink', missing('Noema.unlinkFromStep'), 'warning');
      },
      notice: (text: string): void => {
        const N = page().Noema;
        if (N?.notice) N.notice(text);
        else N?.toast?.(text);
      },
      toast: (text: string, ms?: number): void => {
        page().Noema?.toast?.(text, ms);
      },
      progressOf: (acc: string | null, subjectId: string) => page().NoemaCore?.learning?.progressOf?.(acc, subjectId) ?? null,
    },
    cloud: {
      push: (acc: string | null): void => {
        const C = page().NoemaCore?.cloud;
        if (C?.session?.())
          C.push(acc).catch((e: unknown) => {
            report('roadmaps.cloud.push', e, 'info');
          });
      },
    },
    packGen: {
      generate: (o: object): Promise<unknown> => {
        const G = page().NoemaCore?.packgen;
        if (!G) throw missing('NoemaCore.packgen');
        return G.generate(o);
      },
    },
    share: {
      available: (): boolean => !!shareOf(),
      taken: (c: unknown, nid: string): boolean => !!shareOf()?.taken(c, nid),
      isMember: (c: unknown): boolean => !!shareOf()?.isMember(c),
      claim: async (acc: string | null, c: unknown, nid: string): Promise<boolean> => !!(await shareOf()?.claim?.(acc, c, nid)),
      ensureNodeFiles: async (acc: string | null, c: unknown, nid: string): Promise<unknown> => shareOf()?.ensureNodeFiles?.(acc, c, nid),
      renew: (acc: string | null, c: unknown, nid: string): void => {
        shareOf()?.renew?.(acc, c, nid);
      },
      release: (acc: string | null, c: unknown, nid: string): void => {
        shareOf()?.release?.(acc, c, nid);
      },
      contribute: async (acc: string | null, cid: string, nid: string): Promise<unknown> => shareOf()?.contribute?.(acc, cid, nid),
      start: (acc: string | null): void => {
        shareOf()?.start?.(acc);
      },
    },
  };
}
