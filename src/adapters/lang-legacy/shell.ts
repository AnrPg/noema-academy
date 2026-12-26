/**
 * THE PAGE SHELL OF AN OPEN LANGUAGE COURSE over the older course runtime (formerly engine/lang/10_shell.js, 14_screens.js,
 * 50_session.js and the runs' doors of 55_lesson.js): opening a course inside the app's frame (start: a course always opens
 * there, docs/LANGUAGES.md §8), the learner's languages (D21) and the explanation locale with its facade (D19), the course's
 * router (its own addresses #/c/…, #/fn/…, mapped into the frame's #/lang/<course>/…), the page it draws each view into, the
 * frame's ⋮ and crumbs, the hosts of the Lit screens and the doors into the runs.
 *
 * The page's screens reach it as `screens` (CourseScreens: the composition root, src/composition/lang-activities-root.ts);
 * the adapter's other modules read its names as `rt.<name>` (runtime.ts) through the course runtime (base.ts).
 */
import type { CoursePort } from '../../ports/lang-screens/course.ts';
import type { CourseRoute, LangScreenPorts, ViewAct } from '../../ports/lang-screens/views.ts';
import { courseLang, legacyCourse, planFor, scopeLangs, type CourseBase, type CourseRuntime } from './course.ts';
import { watchExerciseAsk } from './exercise-ask.ts';
import { lessonBasics, stepLabel, type Plan } from './runs.ts';
import type { LangCore, LegacyCourse, LegacyLearner, LegacyUiState } from './runtime.ts';

/** A locale facade of the course (docs/language-packs.md §2.2, §3): its status and coverage, where its file is. */
interface FacadeStatus {
  readonly status?: string | undefined;
  readonly coverage?: unknown;
  readonly path?: string | undefined;
}
/** A facade as it is loaded (NOEMA_LANGEXPL[course][locale]). */
type Facade = FacadeStatus & { readonly locale?: string; readonly [key: string]: unknown };

/** The course's state as the shell keeps it (UI of base.ts). */
export interface ShellUiState extends LegacyUiState {
  /** the course's content as it was opened */
  data: { readonly course: { readonly masterLang?: string; readonly explainLang?: string; readonly [key: string]: unknown } } | null;
  /** the facade of the explanation locale (D19), null: the master */
  facade: Facade | null;
  /** the word profiles of the course (before the facade) */
  profMap: unknown;
  profiles: boolean;
  day: number;
}

/** The frame's state as the shell keeps it (FR of base.ts). */
export interface ShellFrame {
  base: string;
  /** the element the open course is drawn into (null until a course opens) */
  host: HTMLElement | null;
  onRoute: ((r: RouteInfo & { acts: ViewAct[] }) => void) | null;
  viewActs: ViewAct[];
  /** the strip's pick of a page of all languages */
  pick: { cur: string; fn(code: string): void } | null;
  routeInfo: RouteInfo | null;
}
interface RouteInfo {
  readonly view: string;
  readonly label: string | null;
  readonly home: boolean;
}

export interface ShellCore extends LangCore {
  course(data: unknown, o: { languages: readonly string[] }): LegacyCourse;
  applyFacade(data: unknown, facade: Facade): unknown;
  facadeUsable(f: FacadeStatus | undefined, o: object): boolean;
  explanationLocale(o: object): string;
  setExplainLocale(loc: string): void;
  addProfiles(C: LegacyCourse, map: unknown): number;
  facadeProfiles(map: unknown, facade: Facade): unknown;
  toKV(C: LegacyCourse, L: LegacyLearner): Record<string, unknown>;
  fromKV(C: LegacyCourse, kv: unknown): LegacyLearner;
  nodeStates(C: LegacyCourse, L: LegacyLearner, code: string): Readonly<Record<string, string>>;
  conceptState(C: LegacyCourse, L: LegacyLearner, code: string, cid: string): string;
}

/** What the shell uses of the runtime besides runtime.ts's names (base.ts). */
export interface ShellRuntime extends CourseRuntime {
  readonly UI: ShellUiState;
  readonly FR: LegacyLangRuntimeFrame;
  readonly N: ShellCore;
  loadLearner(): LegacyLearner;
  /** D21: the languages studied of this course's (none: none of them is in it) */
  studyChoice(data?: unknown): { readonly langs: readonly string[]; readonly none?: boolean };
  innerHash(full?: string): string | null;
}
type LegacyLangRuntimeFrame = ShellFrame;

/** How a course is opened (src/composition/shell/languages.ts). */
export interface StartOptions {
  readonly acc: string;
  readonly id: string;
  readonly data: ShellUiState['data'];
  /** the element inside the frame the course is drawn into */
  readonly host: HTMLElement;
  readonly onRoute?: ShellFrame['onRoute'];
  readonly base?: string | null;
  /** #/lang/<code>: the page is about one language */
  readonly scope?: string | null;
}

/** What a part of a page is told of the page: the profile, a course is open. */
export interface ScreenCtx {
  readonly account: { readonly id: string | null };
  readonly course: true;
}

/** What the page's screens do for the course (the composition root hands them: src/composition/lang-activities-root.ts). */
export interface CourseScreens {
  /** the view of a course address as a Lit screen into host (src/ui/screens/languages/course-views.ts) */
  view(r: CourseRoute, host: HTMLElement): boolean;
  /** a part of a page into host (the strip of languages, the study chooser …; throws: it could not be drawn) */
  part(name: string, host: HTMLElement, ctx: ScreenCtx, options?: object): void;
  /** keeps the course drawn into host plain while it redraws (null: watches nothing) */
  framePlain(host: HTMLElement | null): void;
}

interface ShellPage {
  readonly NoemaCore?: {
    readonly errors: { report(e: unknown, o: { where: string; severity: string }): void };
  };
  readonly NoemaI18n?: {
    readonly locale: string;
    readonly catalogs: Readonly<Record<string, unknown>>;
    match(tag: string): string | null;
    load(locale: string): Promise<unknown>;
  };
  readonly NOEMA_CONFIG?: { readonly i18nPreview?: boolean; readonly i18nDrafts?: boolean };
  readonly NOEMA_REGISTRY?: {
    readonly languages?: readonly { readonly id: string; readonly expl?: Readonly<Record<string, FacadeStatus>> }[];
  };
  readonly NOEMA_LANGEXPL?: Readonly<Record<string, Readonly<Record<string, Facade>> | undefined>>;
}

/** Views that take the language as their first argument (#/listen/he), and the ones that take it as their second (#/fn/<fid>/he, #/w/he/<word>). */
const LANG_ARG1 = ['script', 'listen', 'read', 'write', 'grammar', 'parts', 'peculiar', 'aspects', 'w'], // (#/recall/<field>: a field, not a language)
  LANG_ARG2 = ['fn'];
/** The views whose name is a crumb of their own (lang.view.<name>). */
const VIEW_NAMES = [
  'lanes',
  'settings',
  'claude',
  'grammar',
  'write',
  'read',
  'script',
  'listen',
  'cmp',
  'poly',
  'sort',
  'parts',
  'peculiar',
  'recall',
  'deep',
  'deepen',
  'aspects',
];

/** A course address parsed: #/fn/past/he → { name: 'fn', arg: 'past', arg2: 'he' }; on a page of one language the language in
    it is that one (one source of truth). */
export function parseRoute(inner: string | null, scope: string | null): CourseRoute {
  const p = (inner ?? '#/')
    .slice(2)
    .split('/')
    .map(x => {
      try {
        return decodeURIComponent(x);
      } catch {
        return x; // a malformed escape: the text as it is
      }
    });
  let arg = p[1] || null,
    arg2 = p[2] || null;
  const name = p[0] || 'home';
  if (scope) {
    if (LANG_ARG1.includes(name)) arg = scope;
    else if (LANG_ARG2.includes(name)) arg2 = scope;
  }
  return { name, arg, arg2 };
}

/** The address of the same page for another language: the codes of the course's languages in it become the new one. */
export const inScopeOf = (inner: string, c: string, isLang: (x: string) => boolean): string =>
  inner
    .split('/')
    .map(x => (isLang(x) ? c : x))
    .join('/');

/** The shell's names the adapter's modules call (base.ts doors, runtime.ts). */
export interface LegacyShell {
  start(o: StartOptions): void;
  render(): void;
  go(hash: string): void;
  /** is the course on screen? (inside the frame the learner may be on another tab) */
  shown(): boolean;
  route(): CourseRoute;
  restudy(): void;
  buildCourse(data: unknown): LegacyCourse;
  facadeProfMap(map: unknown): unknown;
  applyExplanationLocale(): string;
  explanationLocales(): string[];
  addProfiles(map: unknown): number;
  frameMenu(acts: readonly ViewAct[]): void;
  /** the strip of languages follows the language a page of all languages shows; a pick of the strip shows another */
  stripPick(current: string, onPick: (code: string) => void): void;
  viewLabel(r: CourseRoute): string | null;
  screenPart(v: HTMLElement, name: string, cls: string, options?: object): HTMLElement;
  coursePort(): CoursePort;
  langPorts(): LangScreenPorts;
  runSession(plan: Plan, o?: { readonly only?: string | null }): void;
  runLesson(nid: string, langs: readonly string[], o?: { readonly checkOnly?: boolean; readonly step?: string | null }): void;
  courseLang: (c: string) => ReturnType<typeof courseLang>;
  planFor(langs: readonly string[]): Plan;
  scopeLangs(): string[];
  stepLabel: typeof stepLabel;
  lessonLangs(nid: string): string[];
  /** the course port's base (index.ts lays the groups' members over it) */
  readonly course: CourseBase;
}

const made = new WeakMap<object, LegacyShell>();

/** The shell over the runtime of a page (made once per runtime: it reads its state live); `ports` are the course's ports,
    `screens` what the page's screens do for it. */
export function legacyShell(rt: ShellRuntime, win: Window, ports: () => LangScreenPorts, screens: CourseScreens): LegacyShell {
  const have = made.get(rt);
  if (have) return have;
  const W = win as Window & ShellPage,
    doc = win.document,
    UI = rt.UI,
    FR = rt.FR,
    N = rt.N;
  const C = (): LegacyCourse => {
    if (!UI.C) throw new Error('no course is open');
    return UI.C;
  };
  const B = lessonBasics(rt);
  const report = (where: string) => (e: unknown) => {
    W.NoemaCore?.errors.report(e, { where, severity: 'warning' });
  };
  const inSession = (): boolean => !!doc.querySelector('.lx-session');
  const el = (tag: string, cls: string, attrs: Record<string, string> = {}): HTMLElement => {
    const e = doc.createElement(tag);
    e.className = cls;
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };

  /* ---------- D19: the explanation locale and its facade (docs/language-packs.md §2.2, §3) ---------- */
  const master = (): string => UI.data?.course.masterLang ?? UI.data?.course.explainLang ?? 'en';
  /** The locale facades of the open course: {locale: {status, coverage, path?}} — from the registry (built course.expl.<locale>.js) and those loaded. */
  function facadeStatuses(): Record<string, FacadeStatus> {
    const meta = (W.NOEMA_REGISTRY?.languages ?? []).find(m => m.id === UI.id),
      out: Record<string, FacadeStatus> = {};
    for (const [loc, f] of Object.entries(meta?.expl ?? {})) out[loc] = f;
    for (const [loc, f] of Object.entries(W.NOEMA_LANGEXPL?.[UI.id ?? ''] ?? {}))
      out[loc] = { ...(out[loc] ?? {}), status: f.status, coverage: f.coverage };
    return out;
  }
  const previewHost = (): boolean => !!W.NOEMA_CONFIG?.i18nPreview || /^(deploy-preview-\d+|[\w-]+--)/.test(win.location.hostname);
  const facadeOpts = (): { preview: boolean; drafts: boolean } => ({ preview: previewHost(), drafts: W.NOEMA_CONFIG?.i18nDrafts === true });
  /** The locales the explanations can be shown in: the master and every usable facade. */
  function explanationLocales(): string[] {
    const m = master(),
      F = facadeStatuses();
    return [m, ...Object.keys(F).filter(l => l !== m && N.facadeUsable(F[l], facadeOpts()))];
  }
  /** The course as the learner sees it: the master, or the master through the facade of the explanation locale; only the
      languages the learner studies (D21). */
  const buildCourse = (data: unknown): LegacyCourse =>
    N.course(UI.facade ? N.applyFacade(data, UI.facade) : data, { languages: rt.studyChoice(data).langs });
  /** The word profiles (course.profiles.js) through the facade. */
  const facadeProfMap = (map: unknown): unknown => (UI.facade && map ? N.facadeProfiles(map, UI.facade) : map);
  const facadeLoading = new Map<string, Promise<void>>();
  const firstLang = (): string | null => {
    const p = UI.prefs['lang'];
    return typeof p === 'string' && C().lang[p] ? p : (rt.activeLangs()[0] ?? null);
  };
  /** D21: the learner chose other languages (here, on the Languages tab, on another device): the course again with only those,
      the learner state read again from the stored keys — the progress of a language chosen again is all there. */
  function restudy(): void {
    if (!UI.C) return;
    rt.save(true);
    UI.C = buildCourse(UI.data);
    if (UI.profMap) N.addProfiles(UI.C, facadeProfMap(UI.profMap));
    UI.L = rt.loadLearner();
    rt.save();
    if (!UI.lang || !UI.C.lang[UI.lang]) UI.lang = firstLang();
    if (!inSession()) render();
  }
  /** Resolves the explanation locale (native ▸ UI locale ▸ master; the learner's choice first) and shows the course through its
      facade: at once when the facade is loaded, else after its file (course.expl.<locale>.js). → the locale */
  function applyExplanationLocale(): string {
    const m = master();
    const loc = N.explanationLocale({
      native: rt.nativeL(),
      uiLocale: W.NoemaI18n?.locale ?? 'en',
      override: UI.L?.settings['speaker'],
      facades: facadeStatuses(),
      master: m,
      ...facadeOpts(),
    });
    const id = UI.id ?? '',
      loaded = (l: string): Facade | undefined => W.NOEMA_LANGEXPL?.[id]?.[l];
    const swap = (fac: Facade | null): void => {
      const kv = UI.L ? N.toKV(C(), UI.L) : null;
      UI.facade = fac ? { ...fac, locale: fac.locale ?? loc } : null;
      UI.C = buildCourse(UI.data);
      if (kv && UI.L) {
        const st = UI.L.settings;
        UI.L = Object.assign(N.fromKV(UI.C, kv), { settings: st }); // every setting kept as it is (fromKV keeps only the known ones)
      }
      if (UI.profMap) N.addProfiles(UI.C, facadeProfMap(UI.profMap));
    };
    const want = loc === m ? null : loc;
    if ((UI.facade?.locale ?? null) !== want) {
      const ready = want ? loaded(want) : undefined;
      if (!want) swap(null);
      else if (ready) swap(ready);
      else {
        const path = facadeStatuses()[want]?.path,
          key = id + '|' + want;
        if (path && !facadeLoading.has(key))
          facadeLoading.set(
            key,
            new Promise<void>(res => {
              const sc = doc.createElement('script');
              sc.src = path;
              sc.onload = sc.onerror = () => {
                res();
              };
              doc.head.append(sc);
            }).then(() => {
              facadeLoading.delete(key);
              if (UI.id === id && loaded(want)) {
                applyExplanationLocale();
                if (UI.C && !inSession()) render();
              }
            }),
          );
        N.setExplainLocale(C().explainLang);
        return C().explainLang; // until it is in: the master
      }
    }
    N.setExplainLocale(C().explainLang);
    // the explanations this code writes (lang.expl.*, lc.expl.*) follow the explanation language: its catalog, when it is a UI locale
    const I = W.NoemaI18n,
      xl = I?.match(C().explainLang);
    if (I && xl && xl !== 'en' && !I.catalogs[xl])
      I.load(xl)
        .then(() => {
          if (UI.C && UI.id === id && !inSession()) render();
        })
        .catch(report('lang.shell.catalog'));
    if (UI.view) doc.documentElement.lang = C().explainLang;
    return C().explainLang;
  }

  /* ---------- the router (the frame's: it calls render() on every address of the course) ---------- */
  const shown = (): boolean => !!FR.host?.isConnected && innerHash() != null;
  const innerHash = (): string | null => rt.innerHash(win.location.hash); // null: the frame shows another page
  function go(hash: string): void {
    const full = rt.toHash(hash);
    if (win.location.hash === full) render();
    else win.location.hash = full;
  }
  const route = (): CourseRoute => parseRoute(innerHash(), UI.scope);
  const inScope = (inner: string, c: string): string => inScopeOf(inner, c, x => !!C().lang[x]);
  /** the screens' strip of languages: the part screenPart puts in the sub-bar's .lx-strip */
  const STRIP = '.lx-top > .lx-strip > *';
  /** The strip of languages follows what the page picks (a page of all languages that shows one at a time). */
  const syncStrip = (): void => {
    doc.querySelector<HTMLElement & { requestUpdate?(): void }>(STRIP)?.requestUpdate?.();
  };
  /** The sub-bar: the strip of your languages (lang-strip.ts; the frame has the title, ⚙️ and the other courses), hidden
      with one language studied. */
  function subbar(): void {
    const t = FR.host?.querySelector<HTMLElement>('.lx-top');
    if (!t) return;
    const have = t.querySelector<HTMLElement & { requestUpdate?(): void }>(':scope > .lx-strip > *');
    if (have) have.requestUpdate?.();
    else if (!t.querySelector('.lx-strip')) screenPart(t, 'lang-strip', 'lx-strip');
    t.hidden = rt.activeLangs().length < 2;
  }
  /** Where the learner is, in words: the last crumb of the frame. */
  function viewLabel(r: CourseRoute): string | null {
    const named = (k: string): string => (VIEW_NAMES.includes(k) ? rt.LT('lang.view.' + k) : k);
    try {
      const c = C();
      if (r.name === 'home') return null;
      if (r.name === 'c') return (r.arg && c.concepts[r.arg]?.gloss) || r.arg;
      if (r.name === 'w') return (r.arg && r.arg2 && c.lang[r.arg]?.lex[r.arg2]?.lemma) || r.arg2;
      if (r.name === 'node' || r.name === 'lesson') {
        const n = r.arg ? B.node(r.arg) : undefined;
        return n ? (n.kind === 'lesson' ? stepLabel(n) + ' ' : '') + n.title : r.arg;
      }
      if (r.name === 'fn') return (r.arg && c.functions[r.arg]?.title) || r.arg;
      if (r.name === 'field') return c.data.fields.find(f => f.field === r.arg)?.title ?? r.arg;
      if (r.name === 'deepen') return rt.LT('lang.view.deepenOf', { title: (r.arg && c.nodes[r.arg]?.title) || r.arg });
      return (r.arg && c.lang[r.arg] ? rt.info(r.arg).flag + ' ' : '') + named(r.name);
    } catch (e) {
      report('lang.shell.label')(e);
      return named(r.name);
    }
  }
  function render(): void {
    if (!UI.C || !shown()) return;
    FR.pick = null;
    if (UI.scope) UI.lang = UI.scope; // one picker, one source of truth
    const r = route();
    UI.view = r.name;
    if (!inSession() && rt.studyChoice().langs.join() !== C().languages.join()) {
      restudy(); // D21: the choice changed elsewhere
      return;
    }
    if (!inSession()) applyExplanationLocale(); // D19: the native language may have changed (Me › Language and appearance, another device)
    doc.documentElement.lang = C().explainLang;
    subbar();
    const m = FR.host?.querySelector('.lx-main');
    if (!m) throw new Error('the course page has no main area (.lx-main)');
    m.replaceChildren();
    win.scrollTo(0, 0);
    const v = el('div', 'view lx-view');
    m.append(v);
    FR.viewActs = []; // the actions the view hands the frame's ⋮ (frameMenu, as it draws)
    screens.view(r, v); // every view is a Lit screen (course-views.ts); an address with nothing to show draws the home
    FR.routeInfo = { view: r.name, label: viewLabel(r), home: r.name === 'home' && !r.arg };
    tellFrame();
  }
  /** Tells the frame where the learner is and what its ⋮ holds. */
  function tellFrame(): void {
    if (!FR.routeInfo) return;
    try {
      FR.onRoute?.({ ...FR.routeInfo, acts: [...FR.viewActs] });
    } catch (e) {
      report('lang.frame')(e);
    }
  }
  /** A Lit view's actions for the frame's ⋮ (it draws after render() told the frame): they replace the view's own and the frame is told again. */
  function frameMenu(acts: readonly ViewAct[]): void {
    FR.viewActs = [...acts];
    tellFrame();
  }
  /** The strip of languages follows the language a page of all languages shows; a pick of the strip shows another. */
  function stripPick(current: string, onPick: (code: string) => void): void {
    if (UI.scope || C().languages.length < 2) return;
    FR.pick = { cur: current, fn: onPick };
    syncStrip();
  }

  /* ---------- the hosts of the new screens (src/ui/screens/languages, languages-activities.ts) ---------- */
  const ctx = (): ScreenCtx => ({ account: { id: UI.acc }, course: true });
  const langPorts = (): LangScreenPorts => ports();
  const coursePort = (): CoursePort => ports().course;
  /** A host for a part of a page (the strip of languages, the chooser of languages …: languages-activities.ts). */
  function screenPart(v: HTMLElement, name: string, cls: string, options?: object): HTMLElement {
    const host = el('div', cls);
    v.append(host);
    try {
      screens.part(name, host, ctx(), options);
    } catch (e) {
      report('lang.screens')(e);
      const p = el('p', 'lx-note');
      p.textContent = rt.LT('lang.screen.failed');
      host.replaceChildren(p);
    }
    return host;
  }

  /* ---------- the runs (runs.ts, lang-run.ts) ---------- */
  /** Today's session (§7.5) or a node's batch (only). */
  const runSession = (plan: Plan, o: { readonly only?: string | null } = {}): void => {
    ports().runs.session(plan, o);
  };
  /** The next step of a lesson's ladder for these languages. */
  const runLesson = (
    nid: string,
    langs: readonly string[],
    o: { readonly checkOnly?: boolean; readonly step?: string | null } = {},
  ): void => {
    ports().runs.lesson(nid, [...langs], o);
  };
  /** The word profiles arrive after the start: a word card on screen is drawn again with them. */
  function addProfiles(map: unknown): number {
    UI.profMap = map;
    const n = N.addProfiles(C(), facadeProfMap(map));
    UI.profiles = true;
    if (n && ['c', 'w', 'node', 'field'].includes(UI.view) && !inSession()) render();
    return n;
  }

  /* ---------- opening a course ---------- */
  let wired = false,
    unwatchAsk: (() => void) | null = null;
  /** Opens a course into host, an element inside the frame: its addresses live under #/lang/<course>/… (base), onRoute
      tells the frame where the learner is. */
  function start({ acc, id, data, host, onRoute = null, base = null, scope = null }: StartOptions): void {
    if (UI.C && UI.acc) rt.save(true); // another course was open in this page (the frame opens one after the other)
    UI.acc = acc;
    UI.id = id;
    UI.data = data;
    UI.facade = null;
    UI.profMap = null;
    UI.L = null;
    UI.C = buildCourse(data);
    UI.L = rt.loadLearner();
    UI.day = rt.today();
    UI.profiles = false;
    ports().claude.activateAdded(); // a language a package added (docs/LANGUAGES.md §10.2) is active once
    if (rt.studyChoice().langs.join() !== UI.C.languages.join()) {
      rt.save(true); // D21: … and studied
      UI.C = buildCourse(data);
      UI.L = rt.loadLearner();
    }
    applyExplanationLocale(); // D19: the explanations in the learner's native language (its facade), when one is on
    UI.lang = firstLang();
    UI.scope = scope && C().lang[scope] ? scope : null;
    if (UI.scope) UI.lang = UI.scope; // #/lang/<code>: the page is about one language
    FR.host = host;
    FR.onRoute = onRoute;
    FR.base = base || '#/lang/' + encodeURIComponent(id);
    doc.title = `${rt.courseTitle()} · Noema Academy`; // i18n-ignore (the course title and the app name)
    doc.documentElement.lang = C().explainLang;
    doc.body.classList.add('lx');
    doc.body.classList.toggle('lx-nohelp', UI.prefs['translit'] === false);
    // the frame's top bar and tabs stay; the course has its sub-bar (the strip of languages) and its main area
    host.replaceChildren(el('nav', 'lx-top lx-subbar', { 'aria-label': rt.LT('lang.shell.yourLanguages') }), el('div', 'lx-main'));
    screens.framePlain(host);
    unwatchAsk?.();
    unwatchAsk = watchExerciseAsk(host, rt, ports().polyprod); // "Ask <character>" on every exercise of a run
    if (!wired) {
      wired = true;
      doc.addEventListener('visibilitychange', () => {
        if (doc.visibilityState === 'hidden' && UI.C) rt.save(true);
      });
      win.addEventListener('hashchange', () => {
        if (innerHash() === null) leave();
      });
    }
    render();
  }
  /** The frame shows another page (or another course): the course's watchers (plain words, "Ask <character>") stop until
      a course opens again (start); nothing watches a page that is gone. */
  function leave(): void {
    screens.framePlain(null);
    unwatchAsk?.();
    unwatchAsk = null;
  }

  const shell: LegacyShell = {
    start,
    render,
    go,
    shown,
    route,
    restudy,
    buildCourse,
    facadeProfMap,
    applyExplanationLocale,
    explanationLocales,
    addProfiles,
    frameMenu,
    stripPick,
    viewLabel,
    screenPart,
    coursePort,
    langPorts,
    runSession,
    runLesson,
    courseLang: c => courseLang(rt, c),
    planFor: langs => planFor(rt, langs),
    scopeLangs: () => scopeLangs(rt),
    stepLabel,
    lessonLangs: nid => B.lessonLangs(nid),
    course: legacyCourse(rt, { go, render, syncStrip, inScope, runSession, runLesson, innerHash }, win),
  };
  made.set(rt, shell);
  return shell;
}
