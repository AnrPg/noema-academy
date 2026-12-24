/**
 * ✨ Through Claude over the older course runtime (docs/LANGUAGES.md §7.4, §8, §10.1, §10.2): the models of the queue page,
 * the refill card, the added languages and the ✨ dialog (ClaudePort, NewCoursePort) from the open course (UI.C, UI.L) and
 * the languages feature's course jobs (NoemaCore.languages.claude, src/features/languages/application/course-jobs.ts),
 * and the runtime's side of a merge (the open course rebuilt) and of the added languages (activated once, forgotten).
 *
 * The refill card goes under a grammar page and the added languages into the course settings: views another group still
 * draws with the older runtime (45_grammar.js VIEWS.fn, 30_vocab.js VIEWS.settings). Until they are Lit screens, their
 * view functions are wrapped here to put <noema-lang-refill> / <noema-lang-added> in them; their Lit screens put the same
 * elements in themselves.
 */
import type { CourseJobs, LangCourseData, LangRecord, LangTask, NewCourseOptions } from '../../ports/lang-courses.ts';
import type {
  ClaudeAddedLang,
  ClaudeLang,
  ClaudePort,
  ClaudeQueueModel,
  ClaudeRefillModel,
  NewCoursePort,
} from '../../ports/lang-screens/claude.ts';
import type { CourseRoute, ViewAct } from '../../ports/lang-screens/views.ts';
import type { LangCore, LegacyCourse, LegacyLangRuntime, LegacyLearner, LegacyUiState } from './runtime.ts';

/** A view function of the older runtime (VIEWS[name]). */
export type LegacyView = (v: HTMLElement, r: CourseRoute) => void;

/** The course data the old runtime holds (UI.C.data) as far as these views read it. */
interface ClaudeCourseData {
  readonly course: {
    readonly account?: boolean;
    readonly added?: Readonly<Record<string, { readonly name?: string; readonly built?: string }>>;
  };
  readonly nodes: readonly unknown[];
  readonly compare?: Readonly<
    Record<string, { readonly rows: readonly { readonly aspect: string; readonly cells: Readonly<Record<string, string>> }[] }>
  >;
}

/*
 * What this module uses of the runtime besides runtime.ts's names. Typed as interfaces of their own (not by augmenting
 * LegacyLangRuntime / LangCore, which would make every other group's fake runtime in its tests miss them); the runtime
 * object (engine/lang/99zz_rt.js) has them.
 */
export interface ClaudeUiState extends LegacyUiState {
  /** the course's content as it was opened (packages and refills laid over it) */
  data?: unknown;
  /** the word profiles of the course (before the facade) */
  profMap?: unknown;
}
export interface ClaudeCore extends LangCore {
  addProfiles(C: LegacyCourse, prof: unknown): void;
  toKV(C: LegacyCourse, L: LegacyLearner): unknown;
  fromKV(C: LegacyCourse, kv: unknown): LegacyLearner;
  langNeeds(
    rec: LangRecord,
    data: unknown,
  ): {
    readonly core: boolean;
    readonly nodes: readonly { readonly lang: string; readonly node: string }[];
    readonly functions: readonly { readonly lang: string; readonly fn: string }[];
    readonly compare: readonly string[];
  };
  langWork(rec: LangRecord): {
    readonly queued: readonly LangTask[];
    readonly claimed: readonly LangTask[];
    readonly done: number;
    readonly refused: number;
  };
  langQueue(rec: LangRecord, kind: string, request: unknown): LangTask;
  langQueueNight(rec: LangRecord, data: unknown, o: { readonly langs: readonly string[] }): number;
  langOpenTasks(rec: LangRecord): LangTask[];
  readonly LANGJOBS: { readonly KIND: Readonly<Record<'core' | 'node' | 'function' | 'compare' | 'refill', string>> };
  feasibility(
    C: LegacyCourse,
    L: LegacyLearner,
    code: string,
    fn: string,
  ): { readonly state: 'ready' | 'thin' | 'locked' | 'absent'; readonly sentences: number; readonly unlockBy: readonly string[] };
}
export interface ClaudeRuntime extends LegacyLangRuntime {
  readonly UI: ClaudeUiState;
  readonly N: ClaudeCore;
  readonly VIEWS: Record<string, LegacyView>;
  buildCourse(data: unknown): LegacyCourse;
  facadeProfMap(prof: unknown): unknown;
  courseTitle(): string;
  /** D21: the languages the learner chose for the whole app (null: not answered) */
  studyAnswer(): string[] | null;
  putStudy(codes: readonly string[]): void;
  /** a foreign run with its words linked (45_grammar.js, until its port) */
  wordsIn(code: string, text: string): (string | Node)[];
}

/** What the adapter uses of the page besides the runtime. */
export interface ClaudePage {
  /** the course jobs (NoemaCore.languages.claude) */
  jobs(): CourseJobs;
  toast(message: string, ms: number): void;
  /** an error's words for the learner */
  errText(e: unknown): string;
  confirm(message: string): boolean;
  /** opens the app again (after a language was removed) */
  reload(): void;
  /** the page's own sheets: the queue page is open (a remote change redraws it) */
  onRemote(f: (detail: { readonly acc?: string; readonly keys?: readonly string[] }) => void): void;
  /** a session is under way (a merge does not draw the page over it) */
  inSession(): boolean;
}

interface PageGlobals {
  NoemaCore?: { languages?: { claude?: CourseJobs } };
  Noema?: { toast?(m: string, ms?: number): void };
  NoemaI18n?: { err(e: unknown): string };
}

/** The page's own: NoemaCore.languages.claude, Noema.toast, confirm, a reload. */
export function claudePageOf(win: Window): ClaudePage {
  const g = win as Window & PageGlobals;
  return {
    jobs: () => {
      const j = g.NoemaCore?.languages?.claude;
      if (!j) throw new Error('this build has no NoemaCore.languages.claude');
      return j;
    },
    toast: (m, ms) => {
      g.Noema?.toast?.(m, ms);
    },
    errText: e => g.NoemaI18n?.err(e) ?? (e instanceof Error ? e.message : String(e)),
    confirm: m => win.confirm(m),
    reload: () => {
      win.setTimeout(() => {
        win.location.reload();
      }, 300);
    },
    onRemote: f => {
      win.addEventListener('noema:remote', e => {
        f((e as CustomEvent<{ acc?: string; keys?: string[] } | null>).detail ?? {});
      });
    },
    inSession: () => !!win.document.querySelector('.lx-session'),
  };
}

const LANGS = ['ar', 'he', 'zh', 'de', 'es', 'fr', 'it', 'pt', 'ru', 'tr', 'ja', 'ko', 'el', 'en', 'hi', 'fa', 'nl', 'pl', 'sw', 'vi'];
const EXPLAIN: readonly (readonly [string, string])[] = [
  ['en', 'English'],
  ['el', 'Ελληνικά'],
  ['de', 'Deutsch'],
  ['fr', 'Français'],
  ['es', 'Español'],
  ['it', 'Italiano'],
  ['ru', 'Русский'],
  ['tr', 'Türkçe'],
]; // i18n-ignore (endonyms)
const dirOf = (d: unknown): string => (typeof d === 'string' ? d : 'ltr');
const KINDS: Readonly<Record<string, string>> = {
  'lang.core': 'core',
  'lang.node': 'node',
  'lang.function': 'function',
  'lang.compare': 'compare',
  'lang.refill': 'refill',
};

/** The text Claude in Cowork gets for a course of the shared library (no account course is made). */
export function coworkBrief(o: NewCourseOptions): string {
  return `Create a new language course for the shared library of noema-lite: “${o.title}” — languages ${o.languages.join(', ')}, explanations in ${o.explainLang}, depth ${Object.entries(
    o.depth,
  )
    .map(([k, v]) => `${k} ${v}`)
    .join(
      ', ',
    )}, known languages ${o.knownLanguages.join(', ') || '—'}.\nRead docs/LANGUAGE_RULES.md first (binding), then docs/LANGUAGES.md §4, §10 and §11. A language without a catalogue starts with its typological profile and its catalogue of phenomena (library/languages/_phenomena/<code>.json) and its wordFeatures. Place every node on the common order of all the courses (D13). Write it in library/languages/<id>/, ground every form (tools/lang_refcheck.py), and leave python3 tools/validate_lang.py <dir> --strict, tools/lang_phenomena.py and python3 tools/build.py clean.`;
}

/** The ✨ dialog's port (no course needs to be open). */
export function legacyNewCourse(rt: LegacyLangRuntime, acc: string, page: Pick<ClaudePage, 'jobs' | 'errText'>): NewCoursePort {
  const lang = (c: string): ClaudeLang => {
    const i = rt.info(c);
    return { code: c, flag: i.flag, label: i.label };
  };
  return {
    langs: () => LANGS.map(lang),
    lang,
    langName: c => rt.info(c).name,
    explain: () => EXPLAIN,
    hasKey: () => page.jobs().hasKey(acc),
    async create(o, onLog) {
      const J = page.jobs(),
        { record } = await J.create(acc, o);
      if (o.provider === 'claude')
        try {
          onLog('✨ ' + rt.LT('lang.claude.writingCore'));
          await J.runTask(acc, record.id, 'core', { onLog });
        } catch (e) {
          onLog('⚠️ ' + rt.LT('lang.claude.staysQueued', { err: page.errText(e) })); // the core stays queued
        }
      return { id: record.id, title: record.title ?? record.id, languages: record.languages ?? o.languages, message: J.message(record) };
    },
    coworkBrief,
  };
}

export function legacyClaude(rt0: LegacyLangRuntime, page: ClaudePage): ClaudePort {
  const rt = rt0 as ClaudeRuntime;
  const UI = rt.UI,
    N = rt.N;
  const C = (): LegacyCourse => {
    if (!UI.C) throw new Error('no course is open');
    return UI.C;
  };
  const L = (): LegacyLearner => {
    if (!UI.L) throw new Error('no course is open');
    return UI.L;
  };
  const acc = (): string => UI.acc ?? '';
  const id = (): string => UI.id ?? '';
  const data = (): ClaudeCourseData => C().data as unknown as ClaudeCourseData;
  const J = (): CourseJobs => page.jobs();
  const rec = (): LangRecord | null => J().getRec(acc(), id());
  const lang = (c: string): ClaudeLang => {
    const i = rt.info(c);
    return { code: c, flag: i.flag, label: i.label };
  };
  /** what an account course still needs, among the languages studied (D21) */
  const needs = (r: LangRecord) => {
    const n0 = N.langNeeds(r, data()),
      c = C();
    return {
      core: n0.core,
      nodes: n0.nodes.filter(x => c.lang[x.lang]),
      functions: n0.functions.filter(x => c.lang[x.lang]),
      compare: c.languages.length > 1 ? n0.compare.filter(fn => c.languages.filter(x => c.lang[x]?.grammar[fn]).length >= 2) : [],
    };
  };
  const withRec = (f: (r: LangRecord) => void): void => {
    const r = rec();
    if (!r) return;
    f(r);
    J().putRec(acc(), r);
    rt.render();
  };
  const refillCode = (fn: string, code: string | null): string => (code && C().lang[code] ? code : (UI.lang ?? ''));

  /** the open course again, from content a merge changed (its packages laid over it again) */
  const refresh = (a: string, cid: string, d: LangCourseData): void => {
    if (UI.acc !== a || UI.id !== cid || !UI.C || !UI.L) return;
    UI.data = J().withLoadedPackages(a, cid, d);
    UI.C = rt.buildCourse(UI.data);
    const prof = (globalThis as { NOEMA_LANGPROFILES?: Record<string, unknown> }).NOEMA_LANGPROFILES?.[cid];
    if (prof) {
      UI.profMap = prof;
      N.addProfiles(UI.C, rt.facadeProfMap(prof)); // D19: through the facade of the explanation locale
    }
    UI.L = N.fromKV(UI.C, N.toKV(UI.C, UI.L));
    if (!page.inSession()) rt.render();
  };

  const port: ClaudePort = {
    waitsForCore: () => !!UI.C && !!data().course.account && !data().nodes.length,
    queue(): ClaudeQueueModel {
      const r = rec(),
        account = !!data().course.account,
        nd = r && account ? needs(r) : null,
        w = r ? N.langWork(r) : null;
      return {
        courseId: id(),
        account,
        work: w ? { queued: w.queued.length, claimed: w.claimed.length, done: w.done, refused: w.refused } : null,
        needs: nd && !nd.core ? { nodes: nd.nodes.length, functions: nd.functions.length, compare: nd.compare.length } : null,
        coreMissing: !!nd?.core,
        hasKey: J().hasKey(acc()),
        signedIn: J().signedIn(acc()),
        open: r ? N.langOpenTasks(r).map(t => ({ id: t.id, kind: KINDS[t.kind] ?? t.kind, night: !!t.night, claimed: !!t.claimedAt })) : [],
        past: (r?.tasks ?? [])
          .filter(t => t.status !== 'queued')
          .slice(-12)
          .reverse()
          .map(t => ({ id: t.id, status: t.status, error: t.error ?? null, errorInfo: t.errorInfo ?? null })),
        log: (r?.log ?? []).slice(-15).reverse(),
      };
    },
    queueNext() {
      withRec(r => {
        const per: Record<string, { lang: string; node: string }> = {};
        for (const x of needs(r).nodes) per[x.lang] ??= x;
        for (const x of Object.values(per)) N.langQueue(r, N.LANGJOBS.KIND.node, x);
      });
    },
    queueNight() {
      let n = 0;
      withRec(r => {
        n = N.langQueueNight(r, data(), { langs: C().languages });
      });
      return n;
    },
    queueCompare() {
      withRec(r => {
        for (const fn of needs(r).compare) N.langQueue(r, N.LANGJOBS.KIND.compare, { fn });
      });
    },
    async runAll(onLog, signal) {
      try {
        await J().runQueue(acc(), id(), { onLog, signal });
      } finally {
        rt.render();
      }
    },
    runTask: (t, onLog) => J().runTask(acc(), id(), t, { onLog }),
    copyTask: t => J().copyTask(acc(), id(), t),
    paste: (t, text) => J().paste(acc(), id(), t, text),
    fetch: () => J().poll(acc()),
    message() {
      const r = rec(),
        n = r ? N.langWork(r).queued.length : 0;
      return r ? J().message(r, Math.min(5, n)) : '';
    },
    courseFile: () => ({ name: `course-${id()}.json`, json: JSON.stringify(C().data) }),

    refill(fn, code): ClaudeRefillModel | null {
      const c = C(),
        x = refillCode(fn, code),
        f0 = c.functions[fn];
      if (!f0 || !c.lang[x]?.grammar[fn] || f0['category'] === 'overview') return null;
      if (data().course.added?.[x]) return null; // a language added by a package: no refills for it yet (§10.2)
      const cmp = data().compare?.[fn];
      const compare =
        cmp && c.languages.length > 1 // D21: the languages the learner studies, two at least
          ? {
              title: f0.title,
              langs: c.languages.map(l => ({ ...lang(l), dir: dirOf(c.lang[l]?.language['dir']) })),
              rows: cmp.rows,
            }
          : null;
      const f = N.feasibility(c, L(), x, fn),
        r = rec(),
        open = r?.tasks?.find(t => t.kind === N.LANGJOBS.KIND.refill && t.fn === fn && t.lang === x && t.status === 'queued');
      return {
        compare,
        card: {
          state: f.state,
          sentences: f.sentences,
          lockedBy: f.unlockBy.slice(0, 2).map(n => c.nodes[n]?.title ?? n),
          queued: open?.id ?? null,
        },
      };
    },
    cellWords: (code, text) => rt.wordsIn(code, text),
    askMore(fn, code) {
      const t = J().queueRefill(acc(), C() as unknown as { id: string }, L(), refillCode(fn, code), fn);
      return t.id;
    },

    added(): ClaudeAddedLang[] {
      const a = data().course.added ?? {};
      return Object.entries(a).map(([c, x]) => ({
        ...lang(c),
        name: x.name || rt.info(c).label,
        built: x.built ? x.built.slice(0, 10) : null,
      }));
    },
    async removeAdded(code) {
      const a = data().course.added?.[code];
      if (!a) return;
      const name = a.name || rt.info(code).name;
      if (
        !page.confirm(rt.LT('lang.claude.removeAsk', { lang: name, title: rt.courseTitle() }) + '\n\n' + rt.LT('lang.claude.removeAskSub'))
      )
        return;
      const ac = acc(),
        cid = id();
      await J().removePackage(ac, cid, code, () => {
        if (UI.acc !== ac || UI.id !== cid || !UI.L) return; // the learner's choice of languages forgets it; adding it again makes it active again
        UI.prefs['addedSeen'] = ((UI.prefs['addedSeen'] as string[] | undefined) ?? []).filter(c => c !== code);
        UI.L.settings['languages'] = ((UI.L.settings['languages'] as string[] | undefined) ?? []).filter(c => c !== code);
        if (UI.prefs['lang'] === code) delete UI.prefs['lang'];
        rt.save(true);
      });
      page.toast(rt.LT('lang.claude.removed', { lang: name }), 2500);
      page.reload();
    },
    activateAdded() {
      const c = UI.C,
        l = UI.L;
      if (!c || !l) return;
      const added = Object.keys((c.data as unknown as ClaudeCourseData).course.added ?? {});
      if (!added.length) return;
      const seen = (UI.prefs['addedSeen'] as string[] | undefined) ?? [],
        fresh = added.filter(x => !seen.includes(x));
      if (!fresh.length) return;
      l.settings['languages'] = [...new Set([...((l.settings['languages'] as string[] | undefined) ?? c.languages), ...fresh])];
      const st = rt.studyAnswer();
      if (st) rt.putStudy([...st, ...fresh]); // D21: the learner asked for it — it is one of the languages they study
      UI.prefs['addedSeen'] = [...seen, ...fresh];
      rt.save();
    },

    redraw: () => {
      rt.render();
    },
    go: h => {
      rt.go(h);
    },
    menu(acts: readonly ViewAct[]) {
      const have = new Set(acts.map(a => a.label)); // another part of the page may have handed its own: they stay
      rt.frameMenu([...rt.FR.viewActs.filter(a => !have.has(a.label)), ...acts]);
    },
    toast: m => {
      page.toast(m, 3000);
    },
  };

  J().onMerged(refresh);
  page.onRemote(d => {
    if (UI.C && d.acc === UI.acc && (d.keys ?? []).some(k => k.includes(':a:langcourse:' + (UI.id ?? ''))) && UI.view === 'claude')
      rt.render();
  });
  installViewHooks(rt, port);
  return port;
}

/** The refill card under a grammar page, the added languages in the settings: in the older views until they are Lit screens. */
function installViewHooks(rt: ClaudeRuntime, port: ClaudePort): void {
  const V = rt.VIEWS,
    fn0 = V['fn'],
    settings0 = V['settings'];
  const el = (v: HTMLElement, tag: string, props: Record<string, unknown>): HTMLElement => {
    const e = v.ownerDocument.createElement(tag);
    Object.assign(e, { port, ...props });
    return e;
  };
  if (fn0)
    V['fn'] = (v, r) => {
      fn0(v, r);
      if (r.arg && port.refill(r.arg, r.arg2)) v.append(el(v, 'noema-lang-refill', { fn: r.arg, code: r.arg2 ?? '' }));
    };
  if (settings0)
    V['settings'] = (v, r) => {
      settings0(v, r);
      if (!port.added().length) return;
      // after the view is tidied for the frame (its sections become panels): the added languages are a panel of their own
      queueMicrotask(() => {
        if (!v.isConnected) return;
        const e = el(v, 'noema-lang-added', {}),
          tail = [...v.children].reverse().find(x => x.tagName === 'P');
        const at = tail ?? v.querySelector(':scope > .lx-moved');
        if (at) at.before(e);
        else v.append(e);
      });
    };
}
