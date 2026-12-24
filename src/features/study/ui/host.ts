/**
 * THE STUDY SCREENS' PORT: everything the screens of the open subject need from outside their area — the subject the
 * loader opened and the learner's progress in it, the frame (crumbs, ⋮, sheets, toasts), the character's reactions, and
 * the features of the other areas that live on these screens (a Roadmap's step, interactive activities, 文A language
 * help, the subject's sharing and export, the search's rounds, ⚑ problem reports). One adapter implements it per app:
 * today the older engine's (src/composition/subject-engine.ts), once the shell owns loading a pack the new root's.
 * The screens never reach a global: what is not here, they do not use.
 */
import type { Course } from '../domain/course.ts';
import type { Chapter, Exercise, Media, MultimediaItem, StudyState, SubjectInfo } from '../domain/pack.ts';
import type { SourceInfo, SourceRegistry } from '../domain/course.ts';
import type { Widget, WidgetApi } from './exercise/widget.ts';

/** The learning events the study pages record (the log's types: src/features/study/domain/events/types.ts). */
export type StudyEventType =
  | 'answer.given'
  | 'xp.earned'
  | 'section.opened'
  | 'section.read'
  | 'chapter.opened'
  | 'chapter.finished'
  | 'subject.finished'
  | 'subject.reset'
  | 'boss.won'
  | 'drill.scored'
  | 'card.reviewed'
  | 'card.imported'
  | 'playbook.reviewed'
  | 'exercise.flagged'
  | 'exercise.unflagged'
  | 'source.seen';

/** One entry of a ⋮ menu or a Practice ▾ list ('-': a line). */
export type MenuEntry =
  | '-'
  | {
      readonly label: string;
      readonly sub?: string;
      /** a line icon's name (src/ui/kit/icons.ts) or an emoji */
      readonly icon?: string;
      readonly href?: string;
      readonly run?: () => void;
      readonly danger?: boolean;
      readonly badge?: string | null;
      /** the badge's tone (1 accent · 3 to do · 4 due) */
      readonly tone?: number;
    };

/** one entry of a ⋮ menu (not a line) */
export type MenuItem = Exclude<MenuEntry, '-'>;

/** The frame's top bar for a screen (docs/UI_MAP.md "The frame"). */
export interface Chrome {
  /** the crumbs after the subject's own (the subject's are the frame's) */
  readonly crumbs: readonly (readonly [label: string, href?: string])[];
  readonly back?: string;
  readonly menu?: () => readonly (MenuEntry | null)[];
  /** reading mode: the top bar hides while the learner scrolls down on a phone */
  readonly reading?: boolean;
  /** a page under the subject's own (the subject's crumb then leads to #/subject) */
  readonly sub?: boolean;
  /** the character's small face in the corner (pages where one reads or practises) */
  readonly corner?: boolean;
}

export interface FramePort {
  /** the page's <main> */
  main(): HTMLElement;
  /** the account's setup reminders over the subject's page (area 1), or null */
  setupBanner(): HTMLElement | null;
  chrome(c: Chrome): void;
  /** a ▾ button with a list (Practice ▾): the frame's menu button */
  menuButton(items: readonly (MenuEntry | null)[], o: { readonly label: string; readonly cls?: string }): HTMLElement;
  /** a sheet from the bottom (phones) or the side; → close */
  sheet(title: string, build: (body: HTMLElement, close: () => void) => void, o?: { readonly cls?: string }): () => void;
  /** a small dialog of the page (the older screens' modal); → close */
  modal(build: (box: HTMLElement, close: () => void) => void): () => void;
  toast(text: string, ms?: number): void;
  confirm(text: string): Promise<boolean>;
  navigate(href: string): void;
  /** the page's own small items next to ⋮ (the focus sprint's clock) */
  setActs(nodes: readonly HTMLElement[]): void;
  /** remember where the learner reads (Today › Continue) */
  noteRecent(r: Readonly<Record<string, string | number | null>>): void;
  /** the subject's language and 文A tags after its title (other areas' marks) */
  subjectTags(): readonly Node[];
  /** the character on screen now: its face (safe SVG markup), its name, its name's plural form flag */
  character(): { readonly face: string; readonly name: string; readonly avatar: string; readonly plural: boolean };
  /** the frame's own words (i18n/shell: 'sh.<key>' with the character's name in it) */
  L(key: string, params?: Readonly<Record<string, string | number>>): string;
}

export interface FeedbackPort {
  beep(kind: 'ok' | 'bad' | 'win' | 'tap'): void;
  confetti(n?: number): void;
  /** a big reaction of the character (rare: src/features/shell/domain/reactions.ts decides): goal, level, chapter, boss, bosswin, node, perfect, gym, timer, timerwin */
  big(kind: string): void;
  /** the small reaction to an answer */
  answered(ok: boolean, o: { readonly hard: boolean }): void;
  /** the last seconds of a timed round */
  tick(secondsLeft: number): void;
  /** the floating "+n XP" at an element */
  xpFloat(n: number, at: Element | null): void;
  /** the frame reacts with its own character (no confetti then) */
  readonly reacts: boolean;
}

/** The subject as a step of a Roadmap (area 3), when it is one. */
export interface StationInfo {
  readonly title: string;
  readonly mastered: boolean;
  /** the share of sections read and exercises solved that mastering needs */
  readonly pass: number;
}
export interface RoadmapPort {
  station(): StationInfo | null;
  openMap(): void;
  /** every step this subject teaches is still locked: the titles of the steps to master first (null: open) */
  lock(): { readonly missing: readonly string[] } | null;
  /** after the last chapter: the next step of the Roadmap ({ title, href }) */
  nextStep(): { readonly title: string; readonly href: string } | null;
  /** the level ladder over this subject (the Roadmap's, else the pack's own) and the level the learner reached on it */
  ladder(): readonly { readonly id: string; readonly order: number; readonly name: string }[];
  reachedLevel(): string | null;
}

/** Interactive activities (area 5): their blocks in the theory, their text for the tutor, whether they run here. */
export interface ActivitiesPort {
  block(b: Readonly<Record<string, unknown>>, sectionId: string): HTMLElement;
  asText(b: Readonly<Record<string, unknown>>): string;
  /** can this app run the exercise (a type or runtime it knows)? */
  runnable(ex: Exercise, chapter: Chapter): boolean;
  /** an activity exercise's answer area (the sim type) in the card's contract; null: not an activity's type */
  exercise(ex: Exercise, api: WidgetApi): Widget | null;
}

/** 文A language help (docs/BRIDGE.md): the words of a section in the learner's language. */
export interface BridgePort {
  section(o: { readonly sid: string; readonly body: HTMLElement; readonly head: HTMLElement }): void;
  menuItem(): MenuEntry | null;
}

/** What other areas add to the subject's ⋮ (Roadmap, edit, share, export, the activity author, the engines). */
export interface SubjectActionsPort {
  menu(): readonly (MenuEntry | null)[];
  /** the knowledge map, the reported exercises (⋮ entries of the subject and the chapter) */
}

/** A round made from search results (area 4, NoemaCore.community.search). */
export interface SearchRoundPort {
  step(): {
    readonly kind: 'ex' | 'cards';
    readonly ids?: readonly string[];
    readonly keys?: readonly string[];
    readonly title: string;
    readonly back: string;
  } | null;
  after(): { readonly label: string; run(): void } | null;
  /** the results page (when the round's step is not of this subject) */
  readonly page: string;
}

/** The files of the subject's sources on this device or in the cloud (NoemaCore.sourceFiles, src/features/source-files). */
export interface SourceFilesPort {
  /** can the source be opened: a stored file, or a web address (url) */
  available(s: SourceInfo): { readonly url?: string; readonly stored: boolean } | null;
  /** the files attached, by source id */
  index(): Readonly<Record<string, { readonly name: string; readonly size: number; readonly cloud: boolean }>>;
  webUrl(s: SourceInfo): string | null;
  get(id: string): Promise<{ readonly blob: Blob; readonly name: string; readonly type: string } | null>;
  put(id: string, file: File): Promise<void>;
  remove(id: string): Promise<void>;
  /** a book's page as the page of its split file */
  filePage(s: SourceInfo, page: number): number;
}

/** What the file viewer opens (NoemaCore.viewer.open, src/features/viewer). */
export type FileToOpen =
  | { readonly url: string; readonly title: string; readonly subtitle: string; readonly page: number | null; readonly start: number | null }
  | {
      readonly blob: Blob;
      readonly name: string;
      readonly type: string;
      readonly title: string;
      readonly subtitle: string;
      readonly page: number | null;
      readonly start: null;
    };

/** 🔖 The account's bookmarks (a:bookmarks, synced; src/features/bookmarks): their stored text, and a change from another device. */
export interface BookmarksPort {
  read(): string | null;
  write(value: string): void;
  onChange(fn: () => void): () => void;
}
/** 🎬 The media the learner added to this subject (a:usermedia:<subject>, synced) and their files (with the subject's files). */
export interface LearnerMediaPort {
  read(): string | null;
  write(value: string): void;
  onChange(fn: () => void): () => void;
  putFile(key: string, file: File): Promise<void>;
  getFile(key: string): Promise<Blob | null>;
  removeFile(key: string): Promise<void>;
}

/** The kinds of hint, one level at a time (H1–H5; src/features/study/domain/learner/l4/feedback.ts HINT_LEVELS). */
export type HintForm = 'notice' | 'element' | 'principle' | 'worked_example' | 'solution';
/** The learner's own answer to "what happened?" after a wrong answer (learn.answer_what_happened). */
export type ErrorCause = 'didnt_know' | 'confused' | 'not_noticed' | 'thought_other' | 'interface' | 'other';
export const ERROR_CAUSES: readonly ErrorCause[] = ['didnt_know', 'confused', 'not_noticed', 'thought_other', 'interface', 'other'];
/** An open pattern of mistakes the diagnosis sees in this subject (learn.list_hypotheses): on which learnable, of what kind. */
export interface MistakePattern {
  readonly id: string;
  readonly kind: 'gap' | 'misconception' | 'interference' | 'prerequisite' | 'slip';
  readonly learnable: string;
  /** the neighbour (interference), the prerequisite, the misconception, or the learnable itself */
  readonly target: string;
  readonly support: 'weak' | 'moderate' | 'strong';
}
/** 🧭 The learning loop of this subject (NoemaCore.learner.study(subject)): hints in the round, "what happened?" after a
    mistake, and the Mistakes gym by pattern. Every call may fail (the log is not open, the piece did not load): the pages
    then go on without it. */
export interface LearningLoopPort {
  /** the next hint after `current` (0: none yet), or why there is none now */
  hint(
    item: string,
    current: number,
    thinkingMs: number,
  ): Promise<{ readonly level: number; readonly form: HintForm } | { readonly refused: 'think_first' | 'exam' | 'no_more' }>;
  whatHappened(item: string, cause: ErrorCause): Promise<void>;
  patterns(): Promise<readonly MistakePattern[]>;
}

export interface StudyHost {
  readonly subject: SubjectInfo;
  readonly account: { readonly id: string; readonly name: string; readonly kind: string };
  readonly chapters: readonly Chapter[];
  readonly media: Readonly<Record<string, Media>>;
  /** the pack's videos, audio and animations (pack.multimedia, docs/MULTIMEDIA.md), in the language the content is shown in */
  readonly multimedia?: Readonly<Record<string, MultimediaItem>>;
  /** 🔖 the account's bookmarks (none: no 🔖 on the pages) */
  readonly bookmarks?: BookmarksPort;
  /** 🎬 the media the learner adds (none: no "Add a video or media") */
  readonly learnerMedia?: LearnerMediaPort;
  readonly sources: SourceRegistry | null;
  /** the pack's glossary and ontology (pack.glossary, pack.ontology; docs/GLOSSARY.md) and the glossary of the translation read;
      a pack without them gets a glossary derived from its knowledge maps */
  readonly lexicon?: { readonly glossary?: unknown; readonly ontology?: unknown; readonly translated?: unknown };
  /** the learner's progress in this subject: the fold of the learning log, live (an event recorded folds in at once) */
  readonly state: StudyState;
  /** records one learning event of this subject in the account's log (src/features/study/domain/events); `more.subject`
      records it under another subject of the account (the app's glossary memory, SHARED_CARDS) */
  learn(
    type: StudyEventType,
    item: string | null,
    data?: Readonly<Record<string, unknown>>,
    more?: { readonly day?: string; readonly subject?: string },
  ): void;
  /** the memories of the cards shared across packs (the fold of the account's SHARED_CARDS subject: {gs:<entry id>: memory});
      absent: an app without them keeps every card's memory in its pack */
  sharedCards?(): Readonly<Record<string, unknown>>;
  /** 🧭 the learning loop (none: no hints in the round, no "what happened?", the gym without patterns) */
  readonly loop?: LearningLoopPort;
  save(): void;
  flush(): void;
  /** XP for the subject and the account (the day's goal and the XP level follow) → what it crossed */
  addXP(n: number): { readonly goal: boolean; readonly level: boolean };
  /** the day's XP goal (a:settings.goal) */
  readonly goal: number;
  /** the course changed (the source filter): the engine's other readers follow */
  courseChanged(course: Course): void;
  /** the learner's backup point before a reset (the account's restore points) */
  restorePoint(label: string): Promise<void>;
  readonly frame: FramePort;
  readonly feedback: FeedbackPort;
  readonly roadmap: RoadmapPort;
  readonly activities: ActivitiesPort;
  readonly bridge: BridgePort;
  readonly subjectActions: SubjectActionsPort;
  readonly search: SearchRoundPort;
  readonly sourceFiles: SourceFilesPort;
  /** opens a file in the viewer */
  openFile(f: FileToOpen): void;
  /** fits the FSRS parameters again when enough new reviews came (the read models' Worker); null: no fit due */
  refitFsrs(last: { readonly n?: number } | null): Promise<{ readonly parameters: readonly number[]; readonly n: number } | null>;
  /** the stable ids of a section's blocks (the catalogue's) */
  blockIds(blocks: readonly unknown[]): readonly string[];
  /** a trap's stable id (the catalogue's) */
  trapId(p: unknown): string;
}
