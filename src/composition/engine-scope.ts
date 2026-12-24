/**
 * The open subject as the TypeScript code reaches it — THE one module that reads it from the page. The subject's page is
 * TypeScript (src/composition/subject-page.ts, ADR 069: its course and indexes, settings and their save, the toolkit — toast,
 * modal, ⓘ tips, the setup guides…), opened by engine/engine.js through NoemaCore.studyUi.openSubject() and held by that bridge;
 * the activity core is src/composition/activities.ts (ADR 070), on the page as ACT. Every other module asks this one:
 * `engineScope()` (the subject engine, the account pages), `engineSettings()` (the frame's Me pages), `openSubject()` (the
 * cloud's save before the page is left), `activitiesScope()` (the activities' view of it) and `studyAreaScope()` (the study
 * area of the frame, src/composition/study-area.ts).
 *
 * `engineScope()` is null until a subject is open.
 */
import type { SubjectScope } from './subject-page.ts';
import type { Course } from '../features/study/domain/course.ts';
import type { Chapter, Exercise, Media, MultimediaItem, StudyState, SubjectInfo } from '../features/study/domain/pack.ts';
import type { AiPort, TutorPort } from '../features/study/ui/parts.ts';
import type { StudyEventType } from '../features/study/ui/host.ts';
import type { Widget, WidgetApi } from '../features/study/ui/exercise/widget.ts';

/** a chapter of the open subject as the engine decorates it (its position, its parts' back links) */
export interface EngineChapter {
  id: string;
  num?: number | string;
  title: string;
  mantra?: string;
  _i?: number;
  sections: EngineSection[];
  exercises: EngineItem[];
  debug: EngineItem[];
  flashcards: { id?: string; _key?: string }[];
  [k: string]: unknown;
}
export interface EngineSection {
  id: string;
  title: string;
  full?: { blocks?: unknown } | null;
  _ch?: EngineChapter;
  _j?: number;
  _full?: { blocks?: unknown } | null | undefined;
  [k: string]: unknown;
}
export interface EngineItem {
  id: string;
  section?: string;
  _ch?: EngineChapter;
  [k: string]: unknown;
}
/** the page's copy of the account's settings (S.settings) */
export interface EngineSettings {
  apiKey?: string;
  model?: string;
  models: string[];
  chatLang?: string;
  lang?: string;
  theme?: string;
  embedOk?: Record<string, unknown>;
  [k: string]: unknown;
}
export interface EngineAccount {
  id: string;
  name: string;
  emoji?: string;
  kind: string;
  pin?: string | null;
  learner?: string;
  [k: string]: unknown;
}
export interface EngineSubject {
  id: string;
  title: string;
  language?: string;
  sourceLanguage?: string;
  features?: { math?: boolean; code?: boolean };
  [k: string]: unknown;
}
export interface EngineTutor {
  name: string;
  avatar: string;
  domain: string;
  prior?: string;
  examples: string;
  interviewer: string;
  simulation: string;
  terminology: string;
  examinerRole: string;
}
/** a setup guide (src/features/subject/ui/help.ts GUIDES[id]) */
export interface EngineGuide {
  icon: string;
  title: string;
}
/** the activity core (src/features/activities, ACT) as these modules use it */
export interface EngineActivities {
  enabled(id: string): boolean;
  runtime(id: string): Promise<unknown>;
  engines(): string[];
  hasRuntime(id: string): boolean;
}

export interface EngineScope {
  readonly COURSE: EngineChapter[];
  readonly CH: Record<string, EngineChapter>;
  readonly SEC: Record<string, EngineSection>;
  readonly EX: Record<string, EngineItem>;
  readonly PB: Record<string, EngineItem>;
  readonly ALL_EX: EngineItem[];
  readonly SUBJ: EngineSubject;
  readonly ACCOUNT: EngineAccount;
  readonly TUTOR: EngineTutor;
  readonly APP_TITLE: string;
  /** the page's settings (S.settings: written in place, then save()) */
  settings(): EngineSettings;
  save(): void;
  flushSave(): void;
  /** the page's copy follows what is stored now (after a write of a:settings elsewhere) */
  seeSettings(): void;
  applyTheme(): void;
  toast(text: string, ms?: number): void;
  touchStreak(): void;
  modal(build: (box: HTMLElement, close: () => void) => void): () => void;
  confirmBox(text: string, onYes: () => void): void;
  tip(text: string, o?: { within?: boolean }): HTMLElement;
  guideBody(id: string, o?: { compact?: boolean }): HTMLElement;
  guideBtn(id: string, label: string): HTMLElement;
  openGuide(id: string): void;
  guides(): readonly (readonly [string, EngineGuide])[];
  uiLang(): string;
  sectionText(s: unknown): string;
  chapterOutline(c: unknown): string;
  locateItem(p: unknown): unknown;
  /** the activity core, when this app runs activities */
  readonly ACT: EngineActivities | null;
}

/* i18n-ignore-start */ // names of the page, not text

/** the page as this module reads it: the bridge's open subject and the activity core's page name */
interface Page {
  NoemaCore?: { studyUi?: { subject?(): SubjectScope | null } };
  ACT?: EngineActivities;
}
const W = (): Page => globalThis as unknown as Page;

/** The open subject's page (null before a subject opens). */
export function openSubject(): SubjectScope | null {
  return W().NoemaCore?.studyUi?.subject?.() ?? null;
}

/** The activity core of the open pack (ACT, src/composition/activities.ts), or null before the study pages are in. */
export function activityCore(): EngineActivities | null {
  return W().ACT ?? null;
}

/** EngineScope over a subject's page and the activity core. */
function engineScopeOf(s: SubjectScope, act: () => EngineActivities | null): EngineScope {
  const loose = s as unknown as {
    COURSE: EngineChapter[];
    CH: Record<string, EngineChapter>;
    SEC: Record<string, EngineSection>;
    EX: Record<string, EngineItem>;
    PB: Record<string, EngineItem>;
    ALL_EX: EngineItem[];
    SUBJ: EngineSubject;
    ACCOUNT: EngineAccount;
    TUTOR: EngineTutor;
    GUIDES: Readonly<Record<string, EngineGuide | undefined>>;
  };
  return {
    COURSE: loose.COURSE,
    CH: loose.CH,
    SEC: loose.SEC,
    EX: loose.EX,
    PB: loose.PB,
    ALL_EX: loose.ALL_EX,
    SUBJ: loose.SUBJ,
    ACCOUNT: loose.ACCOUNT,
    TUTOR: loose.TUTOR,
    APP_TITLE: s.APP_TITLE,
    settings: () => s.S.settings as unknown as EngineSettings,
    save: () => {
      s.save();
    },
    flushSave: () => {
      s.flushSave();
    },
    seeSettings: () => {
      s.seeSettings();
    },
    applyTheme: () => {
      s.applyTheme();
    },
    toast: (t, ms) => {
      s.toast(t, ms);
    },
    touchStreak: () => {
      s.touchStreak();
    },
    modal: b => s.modal(b),
    confirmBox: (t, y) => {
      s.confirmBox(t, y);
    },
    tip: (t, o) => s.tip(t, o),
    guideBody: (id, o) => s.guideBody(id, o),
    guideBtn: (id, l) => s.guideBtn(id, l),
    openGuide: id => {
      s.openGuide(id);
    },
    guides: () => Object.entries(loose.GUIDES).filter((e): e is [string, EngineGuide] => !!e[1]),
    uiLang: () => s.uiLang(),
    sectionText: x => s.sectionText(x),
    chapterOutline: c => s.chapterOutline(c),
    locateItem: p => s.locateItem(p as Parameters<SubjectScope['locateItem']>[0]),
    get ACT() {
      return act();
    },
  };
}

let held: { s: SubjectScope; scope: EngineScope } | null = null;

/** The open subject's scope (null before a subject opens). */
export function engineScope(): EngineScope | null {
  const s = openSubject();
  if (!s) return null;
  if (held?.s !== s) held = { s, scope: engineScopeOf(s, activityCore) };
  return held.scope;
}

/** Only the page's settings and their save (the frame's Me pages write through it while a subject is open, so the subject's
    copy can never write an older choice back): null when no subject is open. */
export function engineSettings(): { readonly settings: EngineSettings; flushSave(): void } | null {
  const s = engineScope();
  return s
    ? {
        settings: s.settings(),
        flushSave: () => {
          s.flushSave();
        },
      }
    : null;
}

/** What the activities (src/composition/activities.ts) need of the open subject. */
export interface ActivitiesScope {
  /** the learner's settings as this page holds them (S.settings); null before a subject is open */
  settings(): Record<string, unknown> | null;
  /** writes the settings soon (save()) */
  save(): void;
  /** a picture of the pack in the language read (MEDIA[id]), or undefined */
  media(id: string): unknown;
  /** the subject's indexes of the exercises (COURSE, EX, ALL_EX): the exercises this app cannot run leave them */
  exercises(): {
    readonly chapters: readonly { exercises?: { id: string; type: string; activity?: unknown }[]; _hidden?: number }[];
    readonly byId: Record<string, unknown>;
    readonly all: unknown[];
  } | null;
}

/** ActivitiesScope over the open subject's page (`subject()` is null before a subject opens) and the pack's pictures */
export const activitiesScope = (subject: () => SubjectScope | null, media: (id: string) => unknown): ActivitiesScope => ({
  settings: () => (subject()?.S.settings as Record<string, unknown> | undefined) ?? null,
  save: () => {
    subject()?.save();
  },
  media,
  exercises: () => {
    const s = subject();
    return s
      ? {
          chapters: s.COURSE as unknown as readonly { exercises?: { id: string; type: string; activity?: unknown }[]; _hidden?: number }[],
          byId: s.EX,
          all: s.ALL_EX,
        }
      : null;
  },
});

/* i18n-ignore-end */

/** What the study area of the frame (src/composition/study-area.ts) uses of the open subject: its page (the names of
    ENGINE_SCOPE), the subject engine (src/composition/subject-engine.ts) and the activity core. */
export interface StudyAreaScope {
  readonly S: StudyState & { settings: { goal: number } };
  readonly SUBJ: SubjectInfo & { id: string; title: string; tutor?: unknown };
  readonly ACCOUNT: { id: string; name?: string; kind?: string };
  readonly LOG: { progress(subject: string): { fc?: Readonly<Record<string, unknown>> }; stats(): { xp?: number } };
  readonly COURSE: readonly Chapter[];
  readonly TUTOR: { name: string; avatar: string };
  readonly save: () => void;
  readonly flushSave: () => void;
  readonly learnt: (
    type: StudyEventType,
    item: string | null,
    data: Readonly<Record<string, unknown>>,
    more: Readonly<Record<string, unknown>>,
  ) => void;
  readonly setupBanner: () => HTMLElement | null;
  readonly modal: (build: (box: HTMLElement, close: () => void) => void) => () => void;
  readonly beep: (kind: 'ok' | 'bad' | 'win' | 'tap') => void;
  readonly confetti: (n?: number) => void;
  readonly errText: (e: unknown) => string;
  readonly toast: (text: string, ms?: number) => void;
  readonly tE: (key: string, params?: Readonly<Record<string, unknown>>) => string;
  readonly uiLang: () => string;
  /* the subject engine's */
  readonly FULL_COURSE: readonly Chapter[];
  readonly MEDIA: Readonly<Record<string, Media>>;
  readonly MULTIMEDIA: Readonly<Record<string, MultimediaItem>>;
  readonly TUTOR_UI: { close(): void; port: TutorPort; ai: AiPort };
  readonly followCourse: (c: Course) => void;
  /* the activity core's */
  readonly ACT: { runnable(ex: Exercise, ch: Chapter): boolean };
  readonly interactiveBlock: (b: Readonly<Record<string, unknown>>) => HTMLElement;
  readonly interactiveAsText: (b: Readonly<Record<string, unknown>>) => string;
  readonly simWidget: (ex: Exercise, api: WidgetApi) => Widget | null;
}
const SUBJECT_NAMES = [
  'S',
  'SUBJ',
  'ACCOUNT',
  'LOG',
  'COURSE',
  'TUTOR',
  'save',
  'flushSave',
  'learnt',
  'setupBanner',
  'modal',
  'beep',
  'confetti',
  'errText',
  'toast',
  'tE',
  'uiLang',
] as const;
const ENGINE_NAMES = ['FULL_COURSE', 'MEDIA', 'MULTIMEDIA', 'TUTOR_UI', 'followCourse'] as const;
const ACTIVITY_NAMES = ['ACT', 'interactiveBlock', 'interactiveAsText', 'simWidget'] as const;

/** The open subject as the study area reads it (throws before a subject is open: the study area draws only on an open one). */
export function studyAreaScope(): StudyAreaScope {
  const s = openSubject();
  if (!s) throw new Error('no subject is open'); // i18n-ignore (a programming error)
  const page = s as unknown as Record<string, unknown>,
    w = globalThis as unknown as Record<string, unknown>,
    engine = (w['__noemaSubjectEngine'] ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const from = (src: () => Record<string, unknown>, names: readonly string[]): void => {
    for (const n of names) Object.defineProperty(out, n, { get: () => src()[n], enumerable: true });
  };
  from(() => page, SUBJECT_NAMES);
  from(() => engine, ENGINE_NAMES);
  from(() => w, ACTIVITY_NAMES);
  return out as unknown as StudyAreaScope;
}
