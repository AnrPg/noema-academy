/**
 * The open subject's course as the page looks things up in it: the indexes by id (chapters, sections, exercises, drills),
 * the back links each item carries to its chapter (`_ch`) and its place (`_i`, `_j`), the tutor's defaults and the title of
 * the app for this subject. Pure: the chapters are the pack's (or its translation's) objects, and the back links are written
 * onto them once, as the screens of engine/src read them.
 */
import type { Chapter, Drill, Exercise, Flashcard, Section } from '../../study/domain/pack.ts';

/** a chapter with its place in the course */
export type IndexedChapter = Chapter & { _i: number };
/** a section with its chapter and its place in it */
export type IndexedSection = Section & { _ch: IndexedChapter; _j: number };
export type IndexedExercise = Exercise & { _ch: IndexedChapter };
export type IndexedDrill = Drill & { _ch: IndexedChapter };

export interface CourseIndex {
  /** chapters by id */
  readonly CH: Record<string, IndexedChapter>;
  /** sections by id */
  readonly SEC: Record<string, IndexedSection>;
  /** exercises by id (an exercise the app cannot run leaves it: src/composition/activities.ts dropUnrunnable) */
  readonly EX: Record<string, IndexedExercise>;
  /** troubleshooting drills by id */
  readonly PB: Record<string, IndexedDrill>;
  /** every exercise in course order (the same pruning as EX) */
  readonly ALL_EX: IndexedExercise[];
}

type Writable = Record<string, unknown>;
/** writes the back links onto an item of the pack (the screens read them as fields of the item) */
const link = <T extends object>(item: T, fields: Writable): T => Object.assign(item, fields);

/** Indexes the course and writes the back links: `_i` on each chapter, `_ch`/`_j` on each section, `_ch` on each
    exercise and drill. */
export function indexCourse(course: readonly Chapter[]): CourseIndex {
  const CH: Record<string, IndexedChapter> = {},
    SEC: Record<string, IndexedSection> = {},
    EX: Record<string, IndexedExercise> = {},
    PB: Record<string, IndexedDrill> = {};
  course.forEach((chapter, i) => {
    const c = link(chapter, { _i: i }) as IndexedChapter;
    CH[c.id] = c;
    c.sections.forEach((s, j) => {
      SEC[s.id] = link(s, { _ch: c, _j: j }) as IndexedSection;
    });
    c.exercises.forEach(e => {
      EX[e.id] = link(e, { _ch: c }) as IndexedExercise;
    });
    c.debug.forEach(d => {
      PB[d.id] = link(d, { _ch: c }) as IndexedDrill;
    });
  });
  const ALL_EX = course.flatMap(c => c.exercises as readonly IndexedExercise[]);
  return { CH, SEC, EX, PB, ALL_EX };
}

/** The subject's tutor as subject.json describes it; the defaults are words for the AI's prompts, not for the learner. */
export interface TutorInfo {
  name: string;
  avatar: string;
  domain: string;
  prior: string;
  examples: string;
  interviewer: string;
  simulation: string;
  terminology: string;
  examinerRole: string;
  readonly [k: string]: unknown;
}

/* i18n-ignore-start */ // the tutor's defaults are words for the AI's prompts (src/features/tutor/domain/prompts.ts), not for the learner
export function tutorOf(subject: { readonly title: string; readonly tutor?: object | null }): TutorInfo {
  return Object.assign(
    {
      name: 'Brick',
      avatar: '🦉',
      domain: subject.title,
      prior: '',
      examples: 'Concrete, everyday examples from the subject.',
      interviewer: `an examiner for ${subject.title}`,
      simulation: 'a realistic problem, misconception or anomaly from the subject',
      terminology: 'the canonical terminology of the field',
      examinerRole: `${subject.title} examiner`,
    },
    subject.tutor ?? {},
  );
}
/** The app's title while this subject is open. */
export const appTitle = (subject: { readonly title: string; readonly appTitle?: string }): string =>
  subject.appTitle || `${subject.title} Quest`;
/* i18n-ignore-end */

/** A card's progress kept under its position (chNN#k, before cards had ids) that moves to the card's id. */
export interface CardMove {
  readonly id: string;
  readonly from: string;
  readonly state: Readonly<Record<string, unknown>>;
}
/** Flashcards have ids now (chNN-fNNN); their progress used to be keyed by position (chNN#k), which shifted when a card was
    inserted. Each positional entry of a card that has an id moves to the id (recorded as card.imported: the log keeps the
    one reviewed last when both exist). */
export function positionalCardMoves(
  course: readonly { readonly id: string; readonly flashcards: readonly Flashcard[] }[],
  cards: Readonly<Record<string, unknown>>,
): CardMove[] {
  const out: CardMove[] = [];
  for (const c of course)
    c.flashcards.forEach((f, k) => {
      const from = c.id + '#' + String(k),
        r = cards[from];
      if (f.id && r && typeof r === 'object') out.push({ id: f.id, from, state: { ...(r as Readonly<Record<string, unknown>>) } });
    });
  return out;
}
