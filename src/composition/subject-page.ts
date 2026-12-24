/**
 * The open subject's page (src/features/subject) composed over the page's globals: the loaded pack (window.COURSE,
 * Noema.subject, Noema.account), the shell's key-value store and Gemini key (window.Noema), the catalogs' runtime
 * (window.NoemaI18n), the character (window.NoemaThemes) and the cloud's results inbox (window.NoemaCloud). It runs in the
 * lazy piece build/study.js, which the page loads before it opens a subject; engine/engine.js asks for it first thing
 * (`NoemaCore.studyUi.openSubject()`, src/composition/study-ui.ts, which hands it the subject engine's hooks) and reads every name of ENGINE_SCOPE by name
 * (tools/build.py writes that line at the head of engine.js from the list below).
 *
 * What a TypeScript module needs of the open subject it asks src/composition/engine-scope.ts for (the one module that reads
 * `NoemaCore.studyUi.subject()` → the SubjectScope below, null while no subject is open), e.g. `openSubject()?.flushSave()`.
 */
import { dayOf } from '../kernel/day.ts';
import type { Clock } from '../ports/clock.ts';
import type { ErrorReporter } from '../ports/error-reporter.ts';
import type { Lifecycle } from '../ports/lifecycle.ts';
import type { Notifier } from '../ports/notifier.ts';
import type { Chapter } from '../features/study/domain/pack.ts';
import { fmt } from '../features/study/ui/text.ts';
import { appTitle, indexCourse, tutorOf, type CourseIndex, type TutorInfo } from '../features/subject/domain/course.ts';
import { setupStatus, type SetupStatus } from '../features/subject/domain/guides.ts';
import { capsWithInbox } from '../features/subject/domain/inbox.ts';
import { locateItem, type Place } from '../features/subject/domain/locate.ts';
import { readSettings } from '../features/subject/domain/settings.ts';
import { createInbox } from '../features/subject/application/inbox.ts';
import { createPageState, type PageProgress } from '../features/subject/application/page-state.ts';
import type { EventDraft, SubjectLog, ToneKind } from '../features/subject/application/ports.ts';
import { $, $$, h } from '../features/subject/ui/dom.ts';
import { createFeedback } from '../features/subject/ui/feedback.ts';
import { createHelp, type Help } from '../features/subject/ui/help.ts';
import { mathTypesetter } from '../adapters/browser/math-typeset.ts';
import { browserTones } from '../adapters/browser/tones.ts';

/** Every name engine/src (and the study area's adapter engine/app/study.js) still reads from the open subject's page, in
    the order engine.js declares them. tools/build.py reads this list; subject-page.test.ts checks the scope has them all. */
export const ENGINE_SCOPE = [
  't',
  'tE',
  'uiLang',
  'errText',
  'nf',
  'COURSE',
  'SUBJ',
  'ACCOUNT',
  'TUTOR',
  'APP_TITLE',
  'CH',
  'SEC',
  'EX',
  'PB',
  'ALL_EX',
  '$',
  '$$',
  'h',
  'fmt',
  'LOG',
  'S',
  'learnt',
  'save',
  'flushSave',
  'seeSettings',
  'touchStreak',
  'toast',
  'modal',
  'confirmBox',
  'beep',
  'confetti',
  'applyTheme',
  'sectionText',
  'chapterOutline',
  'locateItem',
  'tip',
  'GUIDES',
  'guideBody',
  'openGuide',
  'guideBtn',
  'setupStatus',
  'setupBanner',
  'checkInbox',
] as const;

/** What the rest of engine/src provides the page (engine.js hands these closures over: they read its names when called). */
export interface EngineHooks {
  /** draws the page again (the frame's router) */
  readonly route: () => void;
  /** the chapters before the source filter */
  readonly fullCourse: () => readonly unknown[];
  /** the study area mounted on the page (null before boot) */
  readonly study: () => { sectionText(s: unknown): string; chapterOutline(c: unknown): string } | null;
  readonly accountSettings: () => Readonly<Record<string, unknown>>;
  readonly putAccountSettings: (patch: Readonly<Record<string, unknown>>) => void;
  readonly openAccountMenu: (tab: string) => void;
}

/** the ports the bridge hands over (the app's container) */
export interface SubjectPorts {
  readonly errors: ErrorReporter;
  readonly clock: Clock;
  readonly lifecycle: Lifecycle;
  readonly notifier: Notifier;
}

type Vars = Readonly<Record<string, unknown>> | null | undefined;
type Rec = Readonly<Record<string, unknown>>;

/** the open subject's page: what engine.js declares by name, and the page's own start */
export interface SubjectScope extends CourseIndex {
  readonly t: (key: string, vars?: Vars) => string;
  readonly tE: (key: string, vars?: Vars) => string;
  readonly uiLang: () => string;
  readonly errText: (e: unknown) => string;
  readonly nf: (n: number) => string;
  readonly COURSE: Chapter[];
  readonly SUBJ: SubjectInfo;
  readonly ACCOUNT: { readonly id: string; readonly kind?: string; readonly name?: string };
  readonly TUTOR: TutorInfo;
  readonly APP_TITLE: string;
  readonly $: typeof $;
  readonly $$: typeof $$;
  readonly h: typeof h;
  readonly fmt: typeof fmt;
  readonly LOG: SubjectLog;
  readonly S: PageProgress;
  readonly learnt: (type: string, item?: string | null, data?: Rec, more?: Partial<EventDraft>) => unknown;
  readonly save: () => void;
  readonly flushSave: () => void;
  readonly seeSettings: () => void;
  readonly touchStreak: () => void;
  readonly toast: (msg: string, ms?: number) => void;
  readonly modal: (build: (box: HTMLElement, close: () => void) => void) => () => void;
  readonly confirmBox: (text: string, onYes: () => void) => void;
  readonly beep: (kind: ToneKind) => void;
  readonly confetti: (n?: number) => void;
  readonly applyTheme: () => void;
  readonly sectionText: (s: unknown) => string;
  readonly chapterOutline: (c: unknown) => string;
  readonly locateItem: (place?: Place) => Record<string, unknown>;
  readonly tip: Help['tip'];
  readonly GUIDES: Help['GUIDES'];
  readonly guideBody: Help['guideBody'];
  readonly openGuide: Help['openGuide'];
  readonly guideBtn: Help['guideBtn'];
  readonly setupStatus: () => SetupStatus;
  readonly setupBanner: Help['setupBanner'];
  readonly checkInbox: () => Promise<number>;
  /** the rest of the engine is in: the math of a subject with features.math is typeset from now on */
  readonly started: () => void;
}

/** subject.json of the open pack, as the page reads it */
export interface SubjectInfo {
  readonly id: string;
  readonly title: string;
  readonly appTitle?: string;
  readonly language?: string;
  readonly sourceLanguage?: string;
  readonly tutor?: object | null;
  readonly features?: { readonly math?: boolean };
  readonly [k: string]: unknown;
}

/* ---- the page's globals, as far as they are read (the shell's window.Noema, engine/i18n.js, engine/cloud.js) ---- */
interface NoemaGlobal {
  readonly subject: SubjectInfo;
  readonly account: { readonly id: string; readonly kind?: string; readonly name?: string };
  readonly pack?: { readonly chapters?: readonly unknown[] };
  readonly local: { readonly geminiKey?: string };
  readonly config: { readonly siteUrl?: string };
  readonly kv: { get(key: string): string | null; set(key: string, value: string): unknown; accountKey(name: string): string };
  readonly geminiKey: { get(acc: string): string; set(acc: string, key: unknown): void; migrate(acc: string): void };
  readonly stats: { touchStreak(): void };
  jget<T>(key: string, fallback: T): T;
  readonly plain?: { text(s: string): string; watch(el: Element): void };
  readonly notice?: (text: string) => void;
}
interface I18nGlobal {
  t(key: string, vars: Vars, pref: unknown): string;
  lang(pref: unknown): string;
  err?: (e: unknown) => string;
  readonly fmt?: { number(n: number, o?: Intl.NumberFormatOptions): string };
}
interface CloudGlobal {
  session?: () => unknown;
  kvRows?: (prefix: string) => Promise<readonly { key: string; value: string }[]>;
  kvDelete(key: string): Promise<unknown>;
  push(acc: string): Promise<unknown>;
}
interface PageGlobals {
  readonly Noema: NoemaGlobal;
  readonly NoemaCore: { readonly learning: SubjectLog };
  readonly COURSE: Chapter[];
  readonly DEFAULT_GEMINI_KEY?: string;
  readonly NoemaI18n?: I18nGlobal;
  readonly NoemaThemes?: { tutor(): { readonly n: string; readonly emoji: string } };
  readonly NoemaShell?: { readonly mounted?: boolean };
  readonly NoemaCloud?: CloudGlobal;
}
const page = (): PageGlobals => globalThis as unknown as PageGlobals;

/** Opens the page of the subject the loader has put on the page (window.COURSE, Noema.subject). */
export function openSubjectPage(hooks: EngineHooks, ports: SubjectPorts): SubjectScope {
  const g = page(),
    N = g.Noema,
    { errors, clock } = ports;
  const COURSE = g.COURSE,
    SUBJ = N.subject,
    ACCOUNT = N.account,
    LOG = g.NoemaCore.learning;

  /* the words: the catalogs (i18n/<component>/<locale>.arb, engine/i18n.js) in S.settings.lang, else the device's */
  const I = (): I18nGlobal | undefined => g.NoemaI18n;
  const lang = (): unknown => state.S.settings.lang;
  const t = (key: string, vars?: Vars): string => I()?.t(key, vars, lang()) ?? key;
  const errText = (e: unknown): string => {
    const err = I()?.err;
    if (err) return err(e);
    const m: unknown = (e as { message?: unknown } | null)?.message ?? e ?? '';
    return typeof m === 'string' ? m : String(m);
  };
  const nf = (n: number): string => I()?.fmt?.number(n) ?? String(n);

  /* the course and the tutor: in the frame the tutor is the character on screen now (its name in the menus' language),
     read on every use, so a try or a change shows at once everywhere (buttons, the drawer, the prompts) */
  const index = indexCourse(COURSE);
  const TUTOR = tutorOf(SUBJ);
  const themes = g.NoemaThemes;
  if (g.NoemaShell?.mounted && themes) {
    Object.defineProperty(TUTOR, 'name', { get: () => themes.tutor().n, enumerable: true });
    Object.defineProperty(TUTOR, 'avatar', { get: () => themes.tutor().emoji, enumerable: true });
  }

  /* the state: the learning log's fold and the page's copy of the settings */
  const settingsKey = N.kv.accountKey('settings');
  N.geminiKey.migrate(ACCOUNT.id); // the Gemini key lives on this device only (never in a:settings → never synced)
  const state = createPageState({
    subject: SUBJ.id,
    log: LOG,
    settingsKey: {
      get: () => N.kv.get(settingsKey),
      set: v => {
        N.kv.set(settingsKey, v);
      },
    },
    deviceKey: {
      get: () => N.geminiKey.get(ACCOUNT.id),
      set: v => {
        N.geminiKey.set(ACCOUNT.id, v);
      },
    },
    defaultKey: N.local.geminiKey || g.DEFAULT_GEMINI_KEY || '',
    course: COURSE,
    errors,
    clock,
    lifecycle: ports.lifecycle,
    redraw: hooks.route,
  });
  const { S } = state;

  /* feedback and help */
  const toast = (msg: string, ms = 2200): void => {
    ports.notifier.toast(N.plain ? N.plain.text(msg) : msg, { ms });
  };
  const fb = createFeedback({ t, watch: box => N.plain?.watch(box) });
  const tones = browserTones(() => !!S.settings.sound, errors);
  const status = (): SetupStatus =>
    setupStatus({
      apiKey: S.settings.apiKey,
      cloud: ACCOUNT.kind === 'cloud',
      lastFolderBackup: N.jget(`noema1:${ACCOUNT.id}:meta:lastFolderBackup`, 0),
      lastDownloadBackup: N.jget(`noema1:${ACCOUNT.id}:meta:lastDownloadBackup`, 0),
      dismissedSetup: hooks.accountSettings().dismissedSetup,
      now: clock.now(),
    });
  const help = createHelp({
    t,
    modal: fb.modal,
    site: N.config.siteUrl || '',
    account: ACCOUNT.id,
    status,
    sessions: () => N.jget(`noema1:${ACCOUNT.id}:meta:sessions`, 0),
    putAccountSettings: hooks.putAccountSettings,
    openAccountMenu: hooks.openAccountMenu,
    redraw: hooks.route,
    now: () => clock.now(),
  });
  help.closeTipsOnClick();

  /* the results inbox: the open subject's rows, once the whole engine has loaded and after every pull of the cloud */
  const cardKnown = (key: string): boolean =>
    hooks.fullCourse().some(c => ((c as { flashcards?: readonly { _key?: string }[] }).flashcards ?? []).some(f => f._key === key));
  const CL = (): CloudGlobal | undefined => g.NoemaCloud;
  const inbox = createInbox({
    subject: SUBJ.id,
    account: ACCOUNT.id,
    log: LOG,
    clock,
    errors,
    dayOf: ms => dayOf(ms),
    has: { section: id => !!index.SEC[id], chapter: id => !!index.CH[id], exercise: id => !!index.EX[id], card: cardKnown },
    store: {
      ready: () => {
        const c = CL();
        return ACCOUNT.kind === 'cloud' && !!c?.session?.() && !!c.kvRows;
      },
      rows: prefix => CL()?.kvRows?.(prefix) ?? Promise.resolve([]),
      remove: async key => {
        await CL()?.kvDelete(key);
      },
      push: async () => {
        await CL()?.push(ACCOUNT.id);
      },
    },
    applied: n => {
      const text = '📥 ' + t('engine.inbox.applied', { n });
      if (N.notice) N.notice(text);
      else toast(text);
    },
  });
  const checkInbox = (): Promise<number> => inbox.check();
  // the cloud brought this account's data (another device): the inbox is read again
  addEventListener('noema:pulled', e => {
    if ((e as CustomEvent<{ acc?: string } | null>).detail?.acc === ACCOUNT.id) void checkInbox();
  });
  clock.setTimeout(() => void checkInbox(), 0); // once the whole engine has loaded
  {
    // tell sibling apps (Meletee, a:caps) that results can be appended here; each feature merges only its own flag
    const k = N.kv.accountKey('caps'),
      r = readSettings(N.kv.get(k));
    if (!r.ok) errors.report(r.error, { where: 'engine.inbox.caps', severity: 'debug' });
    const next = capsWithInbox(r.ok ? r.value : {});
    if (next) N.kv.set(k, JSON.stringify(next));
  }

  const math = mathTypesetter(errors);
  const scope: SubjectScope = {
    t,
    tE: t,
    uiLang: () => I()?.lang(lang()) ?? 'en',
    errText,
    nf,
    COURSE,
    SUBJ,
    ACCOUNT,
    TUTOR,
    APP_TITLE: appTitle(SUBJ),
    ...index,
    $,
    $$,
    h,
    fmt,
    LOG,
    S,
    learnt: state.learnt,
    save: state.save,
    flushSave: state.flushSave,
    seeSettings: state.seeSettings,
    touchStreak: () => {
      N.stats.touchStreak();
    },
    toast,
    modal: fb.modal,
    confirmBox: fb.confirmBox,
    beep: kind => {
      tones.play(kind);
    },
    confetti: fb.confetti,
    applyTheme: () => {
      fb.applyTheme(S.settings.theme);
    },
    sectionText: s => hooks.study()?.sectionText(s) ?? '',
    chapterOutline: c => hooks.study()?.chapterOutline(c) ?? '',
    locateItem: (place = {}) =>
      locateItem(place, { ...index, fullCourse: hooks.fullCourse(), ownChapters: N.pack?.chapters ?? [], subject: SUBJ }),
    tip: help.tip,
    GUIDES: help.GUIDES,
    guideBody: help.guideBody,
    openGuide: help.openGuide,
    guideBtn: help.guideBtn,
    setupStatus: status,
    setupBanner: help.setupBanner,
    checkInbox,
    started: () => {
      if (SUBJ.features?.math && math.available()) math.watch(document.body);
    },
  };
  return scope;
}
