/**
 * THE COURSE RUNTIME OF THE PAGE (formerly engine/lang/00_base.js and the bridge 99zz_rt.js, built into engine/langui.js;
 * docs/TECH_DEBT.md TD-12): the state of the open course (UI, the frame's FR), the base helpers every group of the legacy
 * adapter reads as `rt.<name>` (the catalog's messages, the languages' names and flags, the tiny DOM helper, the words:
 * base-words.ts, the learner: base-learner.ts), and the doors into the page shell (shell.ts: router, start, home) and the
 * course's ports, which the page reaches through NoemaShell.area5 as before. LegacyLangRuntime (runtime.ts) stays the one
 * typed seam: this module builds the object behind it.
 *
 * The page's public surface is window.NoemaLangUI (the frame opens a course with start; the shell, the tests and the
 * Languages tab read titleOf, render, go, UI, FR, save, foldRemote, addProfiles, poly, prod …): langUiGlobal sets it.
 */
import type { CoursePort } from '../../ports/lang-screens/course.ts';
import type { CourseRoute, LangScreenPorts, ViewAct } from '../../ports/lang-screens/views.ts';
import { learnerTools, type LangProgress } from './base-learner.ts';
import { wordTools } from './base-words.ts';
import type { ClaudeRuntime } from './claude.ts';
import type { PolyRuntime } from './polyprod-text.ts';
import type { Plan } from './runs.ts';
import type { LegacyLangData, LegacyLangInfo } from './runtime.ts';
import type { LegacyShell, ShellFrame, ShellRuntime, ShellUiState } from './shell.ts';
import type { SpeechRuntime } from './speech.ts';

/** The whole runtime as the adapter's modules read it (each through its own interface). */
export type PageRuntime = ShellRuntime & ClaudeRuntime & PolyRuntime & SpeechRuntime & BaseNames;
/** The runtime's own names that only its parts read (base-words.ts, base-learner.ts) and the page's public surface. */
export interface BaseNames {
  /** the open course's port (shell.ts) */
  coursePort(): CoursePort;
  /** an element of the words with the ports of the open course */
  wordsEl(tag: string, props?: Record<string, unknown>): HTMLElement;
  foldRemote(courses: readonly string[]): void;
  openLangTutor(ctx?: Record<string, unknown>): void;
}

/** The i18n runtime of the page (src/composition/browser.ts: NoemaI18n) as the runtime uses it. */
interface I18n {
  readonly locale: string;
  readonly dir?: string;
  t(k: string, p?: Record<string, unknown>, locale?: string): string;
  match(tag: string): string | null;
  has(k: string): boolean;
  readonly fmt: {
    list(items: readonly string[]): string;
    number(n: number): string;
    langName(code: string): string;
    upper(s: string): string;
  };
}
/** The page's screens (src/composition/area5.ts) as the runtime's doors use them. */
interface Area5Now {
  langShell(): LegacyShell;
  langPorts(): LangScreenPorts;
  framePlain(host: HTMLElement): void;
}
/** The page as the runtime uses it. */
export type BaseWin = Window & {
  readonly NoemaLang?: unknown;
  readonly NoemaI18n?: I18n;
  readonly NoemaShell?: { readonly area5?: { now(): Area5Now | null } };
  readonly NoemaCore: {
    readonly errors: { report(e: unknown, o: { where: string; severity: string }): void };
    readonly storage: {
      readonly kv: { get(k: string): string | null; set(k: string, v: string): void; keys(prefix: string): readonly string[] };
    };
    readonly languages: {
      readonly progress?: LangProgress;
      readonly translit: {
        shown(C: unknown, L: unknown, prefs: unknown, code: string, text: string, lex: string | null, force?: string | null): string;
        needs(C: unknown, L: unknown, code: string): boolean;
      };
      offered(acc: string | null): readonly { readonly code: string }[];
      setStudy(acc: string | null, codes: readonly string[]): void;
    };
  };
  readonly Noema?: { readonly kv?: { set(k: string, v: string): void } };
  readonly NoemaThemes?: { putSettings?(patch: Record<string, unknown>, acc: string | null): void };
  readonly NoemaCloud?: { mergeValue?(key: string, mine: string, theirs: string, both: boolean): { readonly value: string } };
};

/** The page's public course runtime (window.NoemaLangUI). */
export interface LangUiGlobal {
  titleOf(id: string): string | null;
  start(o: Parameters<LegacyShell['start']>[0]): void;
  render(): void;
  go(hash: string): void;
  toHash(inner: string): string;
  innerHash(full?: string): string | null;
  readonly FR: ShellFrame;
  readonly UI: ShellUiState;
  addProfiles(map: unknown): number;
  save(now?: boolean): void;
  foldRemote(courses: readonly string[]): void;
  /** the script part of today's session (the tests read it) */
  scriptSessionSteps(): unknown[];
  readonly poly: {
    runSession(plan: Plan, o?: { readonly only?: string | null }): void;
    todayLangs(): readonly string[];
    cmpLangs(): readonly string[];
  };
  readonly prod: {
    runProd(items: readonly unknown[], o: { title: string; back?: string; lang?: string }): void;
    openLangTutor(ctx?: Record<string, unknown>): void;
    closeLangTutor(): void;
    sendTutor(text: string): unknown;
  };
}

/** The languages' flags and fonts (their names come from Intl in the UI language: uiLangName). */
const LANG_INFO: Readonly<Record<string, { readonly flag: string; readonly font?: string }>> = {
  ar: { flag: '🇸🇦', font: "'Noto Naskh Arabic'" }, // i18n-ignore
  he: { flag: '🇮🇱', font: "'Noto Sans Hebrew'" }, // i18n-ignore
  zh: { flag: '🇨🇳', font: "'Noto Sans SC'" }, // i18n-ignore
  de: { flag: '🇩🇪' },
  el: { flag: '🇬🇷' },
  en: { flag: '🇬🇧' },
  ru: { flag: '🇷🇺' },
  tr: { flag: '🇹🇷' },
  hi: { flag: '🇮🇳' },
  fr: { flag: '🇫🇷' },
  es: { flag: '🇪🇸' },
  it: { flag: '🇮🇹' },
  ja: { flag: '🇯🇵' },
  pt: { flag: '🇵🇹' },
  ko: { flag: '🇰🇷' },
  fa: { flag: '🇮🇷' },
  nl: { flag: '🇳🇱' },
  pl: { flag: '🇵🇱' },
  sw: { flag: '🇹🇿' },
  vi: { flag: '🇻🇳' },
  uk: { flag: '🇺🇦' },
  fi: { flag: '🇫🇮' },
  hu: { flag: '🇭🇺' },
};
/** The emoji of a concept by its subgroup (when it has no picture). */
const SUB_EMOJI: Readonly<Record<string, string>> = {
  root: '🥕',
  bulb: '🧅',
  stem: '🌿',
  leafy: '🥬',
  brassica: '🥦',
  fruitveg: '🍅',
  cucurbit: '🎃',
  legume: '🫛',
  flower: '🌸',
  sea: '🌊',
  pron: '👤',
  verb: '🏃',
  func: '🔤',
};
/** The state of a word or a step: its sign (STATE_LABEL adds its name in the UI language, read at draw time). */
export const STATE_SIGN: Readonly<Record<string, string>> = {
  locked: '🔒',
  ready: '○',
  seen: '◔',
  learning: '◑',
  known_r: '◕',
  known_p: '●',
  mastered: '★',
  absent: '—',
  unprepared: '⏳',
  open: '○',
  known: '●',
  skipped: '⤼',
  passed: '✔',
};
/** The aspect of a grammar function by its category. */
const ASPECT_OF_CAT: Readonly<Record<string, string>> = {
  phonology: 'sounds',
  morphology: 'grammar',
  morphosyntax: 'grammar',
  syntax: 'grammar',
  semantics: 'meaning',
  lexicon: 'meaning',
  pragmatics: 'use',
};

/** A value as the text of an attribute or a text node (what the DOM makes of it). */
const asText = (x: unknown): string =>
  typeof x === 'string' ? x : typeof x === 'number' || typeof x === 'boolean' ? String(x) : JSON.stringify(x);

/** A shuffled copy. */
export function shuffle<T>(a: readonly T[]): T[] {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1)),
      x = b[i] as T;
    b[i] = b[j] as T;
    b[j] = x;
  }
  return b;
}
export const uniq = <T>(a: readonly T[]): T[] => [...new Set(a)];

/** A course address (#/c/<id>) as the address bar holds it: #/lang/<course>/c/<id> inside the frame, unchanged without it. */
export function toHashIn(FR: Pick<ShellFrame, 'on' | 'base'>, inner: string): string {
  if (!FR.on) return inner || '#/';
  const rest = (inner || '#/').replace(/^#\/?/, '');
  return FR.base + (rest ? '/' + rest : '');
}
/** The course address of the address bar (#/c/<id>), or null when the frame shows something else. */
export function innerHashIn(FR: Pick<ShellFrame, 'on' | 'base'>, full: string): string | null {
  if (!FR.on) return full || '#/';
  if (full === FR.base || full === FR.base + '/') return '#/';
  return full.startsWith(FR.base + '/') ? '#/' + full.slice(FR.base.length + 1) : null;
}

/** The course runtime over a page (made once per page by legacyRuntime: it holds the open course's state). */
export function courseRuntime(win: BaseWin): PageRuntime {
  const doc = win.document;
  const I = (): I18n | undefined => win.NoemaI18n;
  const UI = {
    acc: null,
    id: null,
    C: null,
    L: null,
    lang: null,
    scope: null,
    view: 'home',
    arg: null,
    prefs: {},
    day: 0,
    data: null,
    facade: null,
    profMap: null,
    profiles: false,
  } as ShellUiState & ClaudeRuntime['UI'];
  /* inside the frame (docs/LANGUAGES.md §8, docs/NEW_FRAME_AND_LANGUAGES.md): the course is drawn into a host element and its
     addresses live under #/lang/<course>/… — every view keeps writing the course's own addresses (#/c/…, #/fn/…), mapped both ways */
  const FR: ShellFrame = { on: false, base: '', host: null, onRoute: null, viewActs: [], pick: null, routeInfo: null, tidied: [] };
  const toHash = (inner: string): string => toHashIn(FR, inner);
  const innerHash = (full: string = win.location.hash): string | null => innerHashIn(FR, full);

  /** tiny DOM helper: links inside the course keep working in the frame */
  function h(tag: string, attrs?: Record<string, unknown> | null, ...kids: unknown[]): HTMLElement {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs ?? {})) {
      if (v == null || v === false) continue;
      if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
      else if (k === 'html') e.innerHTML = asText(v);
      else if (k === 'href' && typeof v === 'string' && v.startsWith('#/')) e.setAttribute(k, toHash(v));
      else e.setAttribute(k, v === true ? '' : asText(v));
    }
    const NodeC = (win as unknown as { Node: typeof Node }).Node;
    for (const k of kids.flat(9)) if (k != null && k !== false) e.append(k instanceof NodeC ? k : doc.createTextNode(asText(k)));
    return e;
  }

  /* the three languages (docs/i18n.md §1): the UI language (menus, buttons, labels, messages: the catalog i18n/lang/, keys lang.*) ·
     the course's speaker language (UI.C.explainLang: the few explanations this code writes itself are lang.expl.* and follow it
     when it is a UI locale) · the learned languages (never translated) */
  const LT = (k: string, p?: Record<string, unknown>): string => I()?.t(k, p) ?? k;
  const LE = (k: string, p?: Record<string, unknown>): string => {
    const i = I();
    if (!i) return k;
    const xl = UI.C?.explainLang;
    return xl && i.match(xl) ? i.t(k, p, xl) : i.t(k, p);
  };
  /** A list in the UI locale (“a, b, c” in English, as the course always wrote it; “a, b и c” in Russian …). */
  const LLIST = (items: readonly string[]): string => {
    const i = I();
    return i && i.locale !== 'en' ? i.fmt.list(items.map(String)) : items.join(', ');
  };
  /** A language's name for a lang.expl.* message: in the language that message is shown in (the explanation language when it is a UI locale). */
  const explName = (code: string): string => {
    try {
      const i = I(),
        xl = UI.C?.explainLang;
      const loc = i && xl && i.match(xl) ? xl : (i?.locale ?? 'en');
      return new Intl.DisplayNames([loc, 'en'], { type: 'language' }).of(code) || code;
    } catch {
      return code; // a code Intl cannot name: itself
    }
  };
  /** A number in the UI locale's digits. */
  const LNUM = (n: number): string => I()?.fmt.number(n) ?? String(n);
  const LANG_DN = ((): Intl.DisplayNames | null => {
    try {
      return new Intl.DisplayNames(['en'], { type: 'language' });
    } catch {
      return null; // no Intl names: the codes
    }
  })();
  const langDisplay = (code: string): string => {
    try {
      return LANG_DN?.of(code) || code;
    } catch {
      return code;
    }
  };
  const uiLangName = (code: string): string => I()?.fmt.langName(code) ?? langDisplay(code);
  /** A name as a label of its own (“Arabe”, not “arabe”). */
  const capFirst = (s: string): string => {
    const a = Array.from(s || '');
    if (!a.length) return '';
    const first = a[0] ?? '';
    return (I()?.fmt.upper(first) ?? first.toUpperCase()) + a.slice(1).join('');
  };
  /** A language: its flag, its name in the UI language (name: inside a sentence) and as a label of its own. */
  function info(code: string): LegacyLangInfo & { readonly font?: string } {
    const flags = (UI.C?.data['course'] as { flags?: Readonly<Record<string, string>> } | undefined)?.flags ?? {},
      own = flags[code];
    const name = uiLangName(code);
    return {
      flag: '🏳️',
      ...(LANG_INFO[code] ?? {}),
      name,
      get label() {
        return capFirst(name);
      },
      ...(own ? { flag: own } : {}),
    };
  }
  const LX = (code: string): LegacyLangData => {
    const x = UI.C?.lang[code];
    if (!x) throw new Error('the course has no language ' + code);
    return x;
  };
  const STATE_LABEL = new Proxy(
    {},
    {
      get: (_o, s) => (s === 'na' ? '—' : typeof s === 'string' && STATE_SIGN[s] ? STATE_SIGN[s] + ' ' + LT('lang.state.' + s) : undefined),
    },
  );
  const profileOf = (code: string): { readonly code: string; readonly name?: string } | null =>
    ((UI.C?.data.world as { languages?: readonly { code: string; name?: string }[] } | undefined)?.languages ?? []).find(
      l => l.code === code,
    ) ?? null;
  /** A learner's language by name: a group (type:… / family:… / branch:…), else the course profile's (English) name in an
      English UI, else the UI language's name. */
  function langName(code: string): string {
    for (const g of ['type:', 'family:', 'branch:'])
      if (code.startsWith(g)) return LT('lang.base.langGroup', { group: code.slice(g.length) });
    const ui = info(code).name,
      i = I();
    return ((!i || i.locale === 'en' || ui === code) && profileOf(code)?.name) || ui || code; // Intl without a name: the profile's
  }

  /* ---------- the doors: the page shell (shell.ts) and the course's ports, through the page's screens (NoemaShell.area5) ---------- */
  const area5 = (): Area5Now => {
    const a = win.NoemaShell?.area5?.now();
    if (!a) throw new Error('the screens of the course are not loaded (NoemaShell.area5)');
    return a;
  };
  const SH = (): LegacyShell => area5().langShell();
  const ports = (): LangScreenPorts => area5().langPorts();
  /** An element of the words with the ports of the open course (the words' and the course's). */
  function wordsEl(tag: string, props: Record<string, unknown> = {}): HTMLElement {
    const P = ports(),
      e = doc.createElement(tag);
    Object.assign(e, { words: P.words, port: P.course, ...props });
    return e;
  }
  /** A part of the home (src/ui/screens/languages/lang-homeparts.ts, lang-gram.ts): drawn as it joins the page. */
  const homePart = (tag: string, props: Record<string, unknown> = {}): HTMLElement =>
    Object.assign(doc.createElement(tag), { course: ports().course, ...props });
  /** The ports of the polyglot and production screens (polyprod.ts), null before a course opened. */
  const polyPort = (): LangScreenPorts['polyprod'] | null => win.NoemaShell?.area5?.now()?.langPorts().polyprod ?? null;
  function polyEl(tag: string, props: Record<string, unknown> = {}): HTMLElement {
    const e = doc.createElement(tag);
    Object.assign(e, { port: polyPort(), course: ports().course, ...props });
    return e;
  }
  /** A run of production items in place of the page (the 🎧 lane's sets, speech.ts; the tests). */
  function runProd(items: readonly unknown[], { title, back = '#/', lang }: { title: string; back?: string; lang?: string }): void {
    const m = doc.querySelector('.lx-main');
    if (!m) throw new Error('the course page has no main area (.lx-main)');
    const v = m.querySelector(':scope > .lx-view') ?? m.appendChild(h('div', { class: 'view lx-view' }));
    const el = polyEl('noema-lang-prodrun', { model: { title, back, lang: lang || '', items } }) as HTMLElement & { drawNow?(): void };
    v.className = 'view lx-view';
    v.replaceChildren(el);
    el.drawNow?.();
  }
  /** Opens the tutor's drawer (src/ui/screens/languages/lang-prod.ts NoemaLangTutor, one on the page). */
  function openLangTutor(ctx: Record<string, unknown> = {}): void {
    const P = polyPort();
    if (!P) return;
    let el = doc.querySelector('noema-lang-tutor');
    if (!el) {
      el = doc.createElement('noema-lang-tutor');
      doc.body.append(el);
    }
    Object.assign(el, { port: P, course: ports().course });
    P.openTutor(ctx);
  }

  let built: PageRuntime | null = null;
  /** the whole runtime (its parts are laid over `self` below) */
  const R = (): PageRuntime => {
    if (!built) throw new Error('the course runtime is being built');
    return built;
  };
  const self = {
    get N(): PageRuntime['N'] {
      const n = win.NoemaLang;
      if (!n) throw new Error('the language runtime is not loaded (NoemaCore.languages.runtime)');
      return n as PageRuntime['N'];
    },
    UI,
    FR,
    toHash,
    innerHash,
    h,
    LT,
    LE,
    LLIST,
    LNUM,
    explName,
    shuffle,
    uniq,
    langDisplay,
    uiLangName,
    capFirst,
    info,
    LX,
    SUB_EMOJI,
    STATE_LABEL,
    profileOf,
    langName,
    wordsEl,
    /* the shell's names (shell.ts), each a door */
    VIEWS: {
      home: (v: HTMLElement, r: CourseRoute) => {
        SH().home(v, r);
      },
    } as Record<string, ((v: HTMLElement, r: CourseRoute) => void) | undefined>,
    go: (hash: string) => {
      SH().go(hash);
    },
    render: () => {
      SH().render();
    },
    restudy: () => {
      SH().restudy();
    },
    applyExplanationLocale: () => SH().applyExplanationLocale(),
    buildCourse: (data: unknown) => SH().buildCourse(data),
    explanationLocales: () => SH().explanationLocales(),
    facadeProfMap: (map: unknown) => SH().facadeProfMap(map),
    frameMenu: (acts: readonly ViewAct[]) => {
      SH().frameMenu(acts);
    },
    railModel: (cid: string | null, current: string, onPick: (code: string) => void) => SH().railModel(cid, current, onPick),
    courseLang: (c: string) => SH().courseLang(c),
    planFor: (langs: readonly string[]) => SH().planFor(langs),
    scopeLangs: () => SH().scopeLangs(),
    screenPart: (v: HTMLElement, name: string, cls: string, options?: object) => SH().screenPart(v, name, cls, options),
    coursePort: () => SH().coursePort(),
    runSession: (plan: unknown, o?: { readonly only?: string | null }) => {
      SH().runSession(plan as Plan, o);
    },
    /* the aspects and the lanes: the course's port answers them itself (aspects.ts, lanes.ts) */
    aspectOf: (fid: string): string | null => ASPECT_OF_CAT[(UI.C?.functions[fid]?.['category'] as string | undefined) ?? ''] ?? null,
    searchFold: (x: string) => ports().course.fold(x),
    aspectPage: (c: string, a: string) => ports().course.aspect(c, a),
    lanesModel: () => ports().course.lanes(),
    laneInfo: (c: string, nid: string) => ports().course.laneInfo(c, nid),
    laneOpen: (c: string, nid: string) => {
      ports().course.openStep(c, nid);
    },
    /** render() asks the frame to tidy a view: every view is a Lit screen that draws the frame's look itself and hands its ⋮
        through frameMenu; what is left is the strip of languages, hidden with one language studied. → no actions of its own */
    frameTidy: (): ViewAct[] => {
      const sub = FR.host?.querySelector<HTMLElement>('.lx-subbar');
      if (sub) sub.hidden = R().activeLangs().length < 2;
      return [];
    },
    /** start(): the course drawn into the frame keeps its chrome plain (frame-plain.ts). */
    frameWatch: (host: HTMLElement | null) => {
      if (host) area5().framePlain(host);
    },
    /* the course's home */
    /** D19: asked once in a language course while the native language is not known (until then: no comparisons, general texts only). */
    nativeAsk: (): HTMLElement | null => (ports().words.askNative() ? wordsEl('noema-lang-native-ask') : null),
    /** D21: “Which languages do you want to study?” (every language the app offers, one, several or all). On the home until the
        learner answers; none: the learner chose languages this course does not have — it asks for its own and shows nothing else. */
    studyAsk: (none = false): HTMLElement | null => {
      if (!none && (R().studyAnswer() || R().offeredLangs().length < 2)) return null;
      const box = h('div', { class: 'lx-card lx-study-ask', 'data-ask': 'study' });
      R().screenPart(box, 'study-chooser', 'lx-studypart', {
        course: UI.id,
        none,
        onDone: () => {
          R().restudy();
        },
      });
      return box;
    },
    /** The home's polyglot part: today's languages, the compare lane and the polyglot drills. */
    polyHome: () => homePart('noema-lang-polyhome', { port: ports().polyprod }),
    /** The 🔤 buttons among the home's drills, one per language. */
    scriptHomeButtons: () => [homePart('noema-lang-scriptbtns', { port: ports().script })],
    /** The lanes after the home's drills, before its map: 📐 grammar, ✍️ 📖 🎓 writing, reading and the tutor, 🎧 listening. */
    grammarLaneHome: (): HTMLElement => {
      const P = ports(),
        f = doc.createDocumentFragment(),
        g = doc.createElement('noema-lang-glane');
      Object.assign(g, { port: P.grammar });
      f.append(g, homePart('noema-lang-prodlanes', { port: P.polyprod }), homePart('noema-lang-speechlanes'));
      return f as unknown as HTMLElement;
    },
    /** The bridges among the words of one concept (under the flag card's ⇄ table) and the way to the compare lane. */
    polyConceptStrip: (cid: string) => polyEl('noema-lang-polystrip', { concept: cid }),
    runProd,
    openLangTutor,
  };
  const words = wordTools(self as unknown as PageRuntime, win),
    learner = learnerTools(self as unknown as PageRuntime, win);
  const { listen, ...learnerNames } = learner;
  built = Object.assign(self, words, learnerNames);
  listen();
  return built;
}

const made = new WeakMap<Window, PageRuntime>();
/** The course runtime of a page (made once: the open course's state lives in it). */
export function legacyRuntime(win: Window): PageRuntime {
  let rt = made.get(win);
  if (!rt) made.set(win, (rt = courseRuntime(win as BaseWin)));
  return rt;
}

/** The page's public course runtime (window.NoemaLangUI) over the runtime of the page, set once. */
export function langUiGlobal(win: Window): LangUiGlobal {
  const W = win as Window & { NoemaLangUI?: LangUiGlobal };
  if (W.NoemaLangUI) return W.NoemaLangUI;
  const rt = legacyRuntime(win),
    shell = (): LegacyShell => (win as BaseWin).NoemaShell?.area5?.now()?.langShell() ?? fail();
  const fail = (): never => {
    throw new Error('the screens of the course are not loaded (NoemaShell.area5)');
  };
  const polyPort = (): LangScreenPorts['polyprod'] | null => (win as BaseWin).NoemaShell?.area5?.now()?.langPorts().polyprod ?? null;
  const ports = (): LangScreenPorts => (win as BaseWin).NoemaShell?.area5?.now()?.langPorts() ?? fail();
  const g: LangUiGlobal = {
    titleOf: id => (rt.UI.id === id && rt.UI.C ? rt.courseTitle() : null),
    start: o => {
      shell().start(o);
    },
    render: () => {
      rt.render();
    },
    go: hash => {
      rt.go(hash);
    },
    toHash: inner => rt.toHash(inner),
    innerHash: full => rt.innerHash(full),
    FR: rt.FR,
    UI: rt.UI,
    addProfiles: map => shell().addProfiles(map),
    save: now => {
      rt.save(now);
    },
    foldRemote: courses => {
      rt.foldRemote(courses);
    },
    scriptSessionSteps: () => rt.scriptSessionSteps(),
    poly: {
      runSession: (plan, o = {}) => {
        ports().runs.session(plan, o);
      },
      todayLangs: () => rt.todayLangs(),
      cmpLangs: () => polyPort()?.comparedLangs() ?? rt.activeLangs(),
    },
    prod: {
      runProd: (items, o) => {
        rt.runProd(items, { title: o.title, back: o.back ?? '#/', lang: o.lang ?? '' });
      },
      openLangTutor: ctx => {
        rt.openLangTutor(ctx);
      },
      closeLangTutor: () => {
        polyPort()?.closeTutor();
      },
      sendTutor: text => polyPort()?.sendTutor(text),
    },
  };
  W.NoemaLangUI = g;
  return g;
}
