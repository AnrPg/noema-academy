/**
 * THE PAGE SHELL OF AN OPEN LANGUAGE COURSE over the older course runtime (formerly engine/lang/10_shell.js, 14_screens.js,
 * 50_session.js and the runs' doors of 55_lesson.js): opening a course (start), the learner's languages (D21) and the
 * explanation locale with its facade (D19), the course's router (its own addresses #/c/…, #/fn/…, mapped into the frame's
 * #/lang/<course>/…), the page it draws each view into, the frame's ⋮ and crumbs, the hosts of the Lit screens, the classic
 * home and top bar (src/ports/lang-screens/shell.ts) and the doors into the runs.
 *
 * The older files that are left call these by name through thin doors at the end of engine/lang/00_base.js (until they go);
 * the adapter's other modules read them as `rt.<name>` (runtime.ts), the same doors.
 */
import type { CoursePort, RailModel } from '../../ports/lang-screens/course.ts';
import type { CourseHomeModel, CourseShellPort, HomeLang, TopbarModel } from '../../ports/lang-screens/shell.ts';
import type { CourseRoute, LangScreenPorts, ViewAct } from '../../ports/lang-screens/views.ts';
import { courseLang, legacyCourse, planFor, scopeLangs, type CourseBase, type CourseRuntime } from './course.ts';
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

/** The course's state as the shell keeps it (UI of 00_base.js). */
export interface ShellUiState extends LegacyUiState {
  /** the course's content as it was opened */
  data: { readonly course: { readonly masterLang?: string; readonly explainLang?: string; readonly [key: string]: unknown } } | null;
  /** the facade of the explanation locale (D19), null: the master */
  facade: Facade | null;
  /** the word profiles of the course (before the facade) */
  profMap: unknown;
  profiles: boolean;
  day: number;
  /** the rail's pick of a page outside the frame */
  railPick?: ((code: string) => void) | undefined;
}

/** The frame's state as the shell keeps it (FR of 00_base.js). */
export interface ShellFrame {
  on: boolean;
  base: string;
  host: HTMLElement | null;
  onRoute: ((r: RouteInfo & { acts: ViewAct[] }) => void) | null;
  viewActs: ViewAct[];
  /** the strip's pick of a page of all languages */
  pick: { cur: string; fn(code: string): void } | null;
  routeInfo: RouteInfo | null;
  tidied: ViewAct[];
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
  toKV(C: LegacyCourse, L: LegacyLearner): unknown;
  fromKV(C: LegacyCourse, kv: unknown): LegacyLearner;
  nodeStates(C: LegacyCourse, L: LegacyLearner, code: string): Readonly<Record<string, string>>;
  conceptState(C: LegacyCourse, L: LegacyLearner, code: string, cid: string): string;
}

/** What the shell uses of the runtime besides runtime.ts's names (00_base.js; the older files of other groups, until their ports). */
export interface ShellRuntime extends CourseRuntime {
  readonly UI: ShellUiState;
  readonly FR: LegacyLangRuntimeFrame;
  readonly N: ShellCore;
  loadLearner(): LegacyLearner;
  /** D21: the languages studied of this course's (none: none of them is in it) */
  studyChoice(data?: unknown): { readonly langs: readonly string[]; readonly none?: boolean };
  innerHash(full?: string): string;
  /** the frame keeps the course plain while it redraws (99z_frame.js, until its port) */
  frameWatch(host: HTMLElement | null): void;
  /** tidies a view in the frame's style → the actions for its ⋮ (99z_frame.js, until its port) */
  frameTidy(v: HTMLElement, r: CourseRoute): ViewAct[];
  /** D21: "Which languages do you want to study?" (20_cards.js, until its port) */
  studyAsk(none?: boolean): HTMLElement | null;
  /** D19: "Your native language?" (20_cards.js, until its port) */
  nativeAsk(): HTMLElement | null;
  /** P6: today's languages and the polyglot drills on the home (80_poly.js, until its port) */
  polyHome(): HTMLElement;
  /** the script drills on the home (90_script.js, until its port) */
  scriptHomeButtons(): HTMLElement[];
  /** P5: the 📐 grammar lane on the home (70_grammar2.js, until its port) */
  grammarLaneHome(): HTMLElement;
}
type LegacyLangRuntimeFrame = ShellFrame;

/** How a course is opened (src/composition/shell/languages.ts). */
export interface StartOptions {
  readonly acc: string;
  readonly id: string;
  readonly data: ShellUiState['data'];
  /** an element inside the frame: the course is drawn there (else the course takes the whole page) */
  readonly host?: HTMLElement | null;
  readonly onRoute?: ShellFrame['onRoute'];
  readonly base?: string | null;
  /** #/lang/<code>: the page is about one language */
  readonly scope?: string | null;
}

/** The page's screens (NoemaShell.area5, src/composition/area5.ts) as the shell uses them. */
interface Area5 {
  now(): {
    view(r: CourseRoute, host: HTMLElement): boolean;
    courseHome(host: HTMLElement): boolean;
  } | null;
  mount(hash: string, host: HTMLElement, ctx: object): Promise<unknown>;
  part(name: string, host: HTMLElement, ctx: object, options?: object): Promise<unknown>;
}
interface ShellPage {
  readonly NoemaShell?: { readonly area5?: Area5 };
  readonly NoemaCore?: {
    readonly errors: { report(e: unknown, o: { where: string; severity: string }): void };
    readonly storage: { readonly kv: { get(k: string): string | null; set(k: string, v: string): void } };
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
  readonly NoemaLangUI?: { readonly claude?: { activateAdded?(): void } };
  readonly Noema?: { openSubjectPicker?(): void };
}

/** Views that take the language as their first argument (#/listen/he), and the ones that take it as their second (#/fn/<fid>/he, #/w/he/<word>). */
const LANG_ARG1 = ['script', 'listen', 'read', 'write', 'grammar', 'parts', 'peculiar', 'recall', 'aspects', 'w'],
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

/** The shell's names the older files and the adapter's modules call (engine/lang/00_base.js doors, runtime.ts). */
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
  railModel(cid: string | null, current: string, onPick: (code: string) => void): RailModel | null;
  viewLabel(r: CourseRoute): string | null;
  /** VIEWS.home: the course's home (of one language: lang-home.ts; of all: the classic home) */
  home(v: HTMLElement, r: CourseRoute): void;
  screenHost(v: HTMLElement, hash?: string, cls?: string): HTMLElement;
  screenEl(tag: string, props?: Record<string, unknown>): HTMLElement;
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
  /** the classic page's port (the home of all languages, the top bar) */
  readonly page: CourseShellPort;
  /** the course port's base (index.ts lays the groups' members over it) */
  readonly course: CourseBase;
}

const made = new WeakMap<object, LegacyShell>();

/** The shell over the runtime of a page (made once per runtime: it reads its state live); `ports` are the course's ports. */
export function legacyShell(rt: ShellRuntime, win: Window, ports: () => LangScreenPorts): LegacyShell {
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
  const L = (): LegacyLearner => {
    if (!UI.L) throw new Error('no course is open');
    return UI.L;
  };
  const B = lessonBasics(rt);
  const report = (where: string) => (e: unknown) => {
    W.NoemaCore?.errors.report(e, { where, severity: 'warning' });
  };
  const area5 = (): Area5 => {
    const a = W.NoemaShell?.area5;
    if (!a) throw new Error('this page has no NoemaShell.area5');
    return a;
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

  /* ---------- the router ---------- */
  const shown = (): boolean => !FR.on || (!!FR.host?.isConnected && innerHash() != null);
  const innerHash = (): string | null => rt.innerHash(win.location.hash); // null: the frame shows another page
  function go(hash: string): void {
    const full = rt.toHash(hash);
    if (win.location.hash === full) render();
    else win.location.hash = full;
  }
  const route = (): CourseRoute => parseRoute(innerHash(), UI.scope);
  const inScope = (inner: string, c: string): string => inScopeOf(inner, c, x => !!C().lang[x]);
  /** The strip of languages follows what the page picks (a page of all languages that shows one at a time). */
  const syncStrip = (): void => {
    (doc.querySelector('noema-lang-strip') as (HTMLElement & { requestUpdate?(): void }) | null)?.requestUpdate?.();
  };
  /** The top bar: inside the frame the strip of your languages (lang-strip.ts; the frame has the title, ⚙️ and the other courses);
      the whole page: the course's own bar (lang-topbar.ts). */
  function topbar(): void {
    const t = doc.querySelector<HTMLElement>('.lx-top');
    if (!t) return;
    const [cls, tag] = FR.on ? ['lx-strip', 'noema-lang-strip'] : ['lx-topbar', 'noema-lang-topbar'];
    const have = t.querySelector<HTMLElement & { requestUpdate?(): void }>(tag);
    if (have) have.requestUpdate?.();
    else if (!t.querySelector('.' + cls)) screenPart(t, FR.on ? 'lang-strip' : 'lang-topbar', cls);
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
    if (FR.on) doc.documentElement.lang = C().explainLang;
    topbar();
    const m = doc.querySelector('.lx-main');
    if (!m) throw new Error('the course page has no main area (.lx-main)');
    m.replaceChildren();
    win.scrollTo(0, 0);
    const v = el('div', 'view lx-view');
    m.append(v);
    FR.viewActs = []; // actions a view hands the frame's ⋮ itself (a screen's buttons are drawn later than frameTidy looks)
    const views = rt.VIEWS;
    if (!area5().now()?.view(r, v)) (views[r.name] ?? views['home'] ?? home)(v, r); // a view ported to Lit (course-views.ts) first
    if (!FR.on) return;
    if (r.name === 'home') frameSummary(v);
    let acts: ViewAct[] = [];
    try {
      acts = [...rt.frameTidy(v, r), ...FR.viewActs]; // main's calm style: one primary action, the rest in ⋮ (99z_frame.js)
    } catch (e) {
      report('lang.frame')(e);
    }
    FR.tidied = acts.slice(0, acts.length - FR.viewActs.length);
    FR.routeInfo = { view: r.name, label: viewLabel(r), home: r.name === 'home' && !r.arg };
    try {
      FR.onRoute?.({ ...FR.routeInfo, acts });
    } catch (e) {
      report('lang.frame')(e);
    }
  }
  /** A Lit view's actions for the frame's ⋮ (it draws after render() asked the frame): they replace the view's own and the frame is told again. */
  function frameMenu(acts: readonly ViewAct[]): void {
    FR.viewActs = [...acts];
    if (!FR.on || !FR.routeInfo) return;
    try {
      FR.onRoute?.({ ...FR.routeInfo, acts: [...FR.tidied, ...FR.viewActs] });
    } catch (e) {
      report('lang.frame')(e);
    }
  }
  /** What the frame's Languages tab and Today card show without loading the course: the next lesson (device-local, docs/LANGUAGES.md §8). */
  function frameSummary(v: HTMLElement): void {
    const kvs = W.NoemaCore?.storage.kv;
    if (!kvs) return;
    const nid = v.querySelector<HTMLElement>('.lx-lessonbtn')?.dataset['node'],
      n = nid ? B.node(nid) : undefined;
    const k = `noema1:${UI.acc ?? ''}:meta:langsum`;
    let all: Record<string, unknown> = {};
    try {
      all = (JSON.parse(kvs.get(k) ?? '{}') as Record<string, unknown> | null) ?? {};
    } catch (e) {
      report('lang.shell.summary')(e); // a damaged summary: written again
    }
    all[UI.id ?? ''] = {
      at: Date.now(),
      title: rt.courseTitle(),
      next: n && nid ? { node: nid, step: stepLabel(n), title: n.title } : null,
      lang: UI.lang,
    };
    kvs.set(k, JSON.stringify(all));
  }
  /** The flags of a page's languages for the screens (lang-drills.ts rail): null in the frame (the strip picks) or with one language. */
  function railModel(cid: string | null, current: string, onPick: (code: string) => void): RailModel | null {
    if (C().languages.length < 2) return null;
    if (FR.on) {
      if (!UI.scope) {
        FR.pick = { cur: current, fn: onPick };
        syncStrip();
      }
      return null;
    }
    UI.railPick = onPick;
    return {
      label: rt.LT('lang.shell.languages'),
      langs: C().languages.map(c => {
        const st = cid ? N.conceptState(C(), L(), c, cid) : null;
        return {
          code: c,
          flag: rt.info(c).flag,
          title: `${rt.info(c).label} — ${(st && rt.STATE_LABEL[st]) || ''}`,
          on: c === current,
          state: st,
        };
      }),
    };
  }

  /* ---------- the hosts of the new screens (src/ui/screens/languages, languages-activities.ts) ---------- */
  /** The address the new screens know a course page by: #/lang/<code or course>/<the course's own address>. */
  function screenHash(): string {
    const inner = (innerHash() ?? '#/').replace(/^#\/?/, '');
    return '#/lang/' + encodeURIComponent(UI.scope ?? UI.id ?? '') + (inner ? '/' + inner : '');
  }
  const screenFailed = (host: HTMLElement) => (e: unknown) => {
    report('lang.screens')(e);
    const p = el('p', 'lx-note');
    p.textContent = rt.LT('lang.screen.failed');
    host.replaceChildren(p);
  };
  const ctx = (): object => ({ account: { id: UI.acc }, course: true });
  /** A host for a new screen inside a view; NoemaShell.area5 mounts the screen of the address into it. */
  function screenHost(v: HTMLElement, hash = screenHash(), cls = 'lx-screen'): HTMLElement {
    const host = el('div', cls);
    v.append(host);
    area5().mount(hash, host, ctx()).catch(screenFailed(host));
    return host;
  }
  const langPorts = (): LangScreenPorts => ports();
  const coursePort = (): CoursePort => ports().course;
  /** A screen element the course's view makes itself: the course's port and its properties. */
  function screenEl(tag: string, props: Record<string, unknown> = {}): HTMLElement {
    const e = doc.createElement(tag);
    Object.assign(e, { port: coursePort(), ...props });
    return e;
  }
  /** A host for a part of a page (the strip of languages, the chooser of languages …: languages-activities.ts). */
  function screenPart(v: HTMLElement, name: string, cls: string, options?: object): HTMLElement {
    const host = el('div', cls);
    v.append(host);
    area5().part(name, host, ctx(), options).catch(screenFailed(host));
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

  /* ---------- the home ---------- */
  /** The course's home: of one language, its own (lang-home.ts); of all, the classic home (lang-course-home.ts) that the
      frame tidies. */
  function home(v: HTMLElement): void {
    if (UI.scope) screenHost(v);
    else area5().now()?.courseHome(v);
  }
  const homeLang = (c: string): HomeLang => ({ code: c, flag: rt.info(c).flag, label: rt.info(c).label });
  let lastPlan: Plan | null = null;
  const page: CourseShellPort = {
    courseHome(): CourseHomeModel | null {
      if (UI.scope) return null;
      const c = C(),
        title = rt.courseTitle(),
        langs = c.languages.map(homeLang),
        explainName = rt.info(c.explainLang).name;
      const none = rt.studyChoice().none ? rt.studyAsk(true) : null;
      const base = { title, langs, explainName, lang: UI.lang ?? '', lanes: c.languages.length > 1 };
      if (none)
        return {
          ...base,
          ask: none,
          none: true,
          due: { reviews: 0, newWords: 0, script: 0 },
          newFrom: null,
          nativeAsk: null,
          poly: null,
          lessons: [],
          coreLesson: false,
          scriptButtons: [],
          sortFields: [],
          libraries: null,
          grammarLane: null,
          nodes: [],
        };
      const plan = N.planSession(c, L(), { day: rt.today(), minutes: Number(L().settings['minutes']) || 20, languages: rt.todayLangs() }); // today's languages (P6, §9.6)
      lastPlan = plan;
      const reviews = plan.steps.filter(s => s.kind === 'review').reduce((a, s) => a + (s.items?.length ?? 0), 0);
      const learn = plan.steps.find(s => s.kind === 'learn'),
        lessons = plan.steps.filter(s => s.kind === 'lesson');
      const newWords = learn ? (learn.concepts ?? []).reduce((a, x) => a + x.langs.length, 0) : 0;
      const ask = rt.studyAsk(); // D21: until the learner answers
      const nativeAsk = rt.nativeAsk(),
        poly = rt.polyHome(); // in this order, as the older home made them
      const st = Object.fromEntries(c.languages.map(x => [x, N.nodeStates(c, L(), x)]));
      const nodes = c.order
        .filter(nid => c.nodes[nid]?.kind !== 'lesson' || rt.activeLangs().some(x => rt.LX(x).applies[nid]))
        .map(nid => {
          const n = B.node(nid) as NonNullable<ReturnType<typeof B.node>> & { prereqs?: readonly string[] };
          const pre = n.prereqs ?? [];
          return {
            id: nid,
            lesson: n.kind === 'lesson',
            step: stepLabel(n),
            title: n.title,
            ideas: n.concepts.length,
            after: pre.length ? rt.LLIST(pre.map(p => (c.nodes[p]?.title ?? p).split(' — ')[0] ?? '')) : null,
            states: c.languages.map(x => {
              const s = st[x]?.[nid] ?? '';
              return { ...homeLang(x), state: s, stateLabel: rt.STATE_LABEL[s] ?? s };
            }),
          };
        });
      return {
        ...base,
        ask,
        none: false,
        due: { reviews, newWords, script: rt.scriptSessionSteps().length }, // letters / characters in the first weeks (P4)
        newFrom: learn?.node ? (c.nodes[learn.node]?.title ?? null) : null,
        nativeAsk,
        poly,
        lessons: lessons.map(s => {
          const nid = s.node ?? '',
            ls = s.langs ?? [];
          return {
            id: nid,
            step: stepLabel(B.node(nid)),
            title: c.nodes[nid]?.title ?? nid,
            langs: ls.map(homeLang),
            ladderStep: B.ladderOf(nid, ls).next,
          };
        }),
        coreLesson: lessons.some(s => (s.node ? c.nodes[s.node]?.['stage'] : null) === 'core'),
        scriptButtons: rt.scriptHomeButtons(),
        sortFields: c.data.fields.filter(f => (f.subgroups ?? []).length > 1).map(f => ({ field: f.field, title: f.title })),
        libraries: c.data.world ? rt.activeLangs().map(homeLang) : null,
        grammarLane: rt.grammarLaneHome(),
        nodes,
      };
    },
    homeSession: () => {
      runSession(lastPlan ?? planFor(rt, rt.todayLangs()));
    },
    topbar(): TopbarModel {
      return {
        title: rt.courseTitle(),
        explainName: rt.info(C().explainLang).name,
        chips: rt.activeLangs().map(c => {
          const l = courseLang(rt, c);
          return { code: c, flag: l.flag, name: l.name, known: l.known, total: l.total, on: c === UI.lang };
        }),
      };
    },
    pickLang: c => {
      UI.lang = c;
      UI.prefs['lang'] = c;
      rt.save();
      render();
    },
    openSubjects: () => {
      W.Noema?.openSubjectPicker?.();
    },
    go,
    continueLesson: (nid, langs) => {
      runLesson(nid, langs);
    },
  };

  /* ---------- opening a course ---------- */
  let wired = false;
  /** Opens a course. host: an element inside the frame (the course is drawn there, its addresses live under
      #/lang/<course>/…, onRoute tells the frame where the learner is); without it the course takes the whole page. */
  function start({ acc, id, data, host = null, onRoute = null, base = null, scope = null }: StartOptions): void {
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
    W.NoemaLangUI?.claude?.activateAdded?.(); // a language a package added (docs/LANGUAGES.md §10.2) is active once
    if (rt.studyChoice().langs.join() !== UI.C.languages.join()) {
      rt.save(true); // D21: … and studied
      UI.C = buildCourse(data);
      UI.L = rt.loadLearner();
    }
    applyExplanationLocale(); // D19: the explanations in the learner's native language (its facade), when one is on
    UI.lang = firstLang();
    UI.scope = scope && C().lang[scope] ? scope : null;
    if (UI.scope) UI.lang = UI.scope; // #/lang/<code>: the page is about one language
    FR.on = !!host;
    FR.host = host;
    FR.onRoute = onRoute;
    FR.base = host ? base || '#/lang/' + encodeURIComponent(id) : '';
    doc.title = `${rt.courseTitle()} · Noema Academy`; // i18n-ignore (the course title and the app name)
    doc.documentElement.lang = C().explainLang;
    doc.body.classList.add('lx');
    doc.body.classList.toggle('lx-nohelp', UI.prefs['translit'] === false);
    if (host) {
      // inside the frame: its top bar and tabs stay
      host.replaceChildren(el('nav', 'lx-top lx-subbar', { 'aria-label': rt.LT('lang.shell.yourLanguages') }), el('div', 'lx-main'));
      rt.frameWatch(host);
    } else doc.body.append(el('header', 'topbar lx-top'), el('main', 'lx-main'));
    if (!wired) {
      wired = true;
      win.addEventListener('hashchange', () => {
        if (!FR.on) render(); // inside the frame its router calls render()
      });
      doc.addEventListener('visibilitychange', () => {
        if (doc.visibilityState === 'hidden' && UI.C) rt.save(true);
      });
    }
    render();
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
    railModel,
    viewLabel,
    home,
    screenHost,
    screenEl,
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
    page,
    course: legacyCourse(rt, { go, render, syncStrip, inScope, runSession, runLesson, innerHash }, win),
  };
  made.set(rt, shell);
  return shell;
}
