/**
 * THE VIEWS OF AN OPEN COURSE that are Lit screens (P2 of the redesign): its own addresses (#/sort/<field>, #/parts/<code>
 * …, parsed into a CourseRoute) → the screen each one mounts in the course's page. The course's router asks here first
 * (engine/lang/10_shell.js render, through NoemaShell.area5's view()); a view not listed here is still drawn by the older
 * runtime. Each group of views adds its table below (one line) as it moves.
 */
import type { CourseRoute, LangScreenPorts } from '../../../ports/lang-screens/views.ts';
import { NoemaLangParts, NoemaLangSort } from './lang-drills.ts';
import { NoemaLangFn, NoemaLangGrammar } from './lang-gram.ts';
import { NoemaLangLesson } from './lang-lesson.ts';
import { NoemaLangSession } from './lang-run.ts';

/** Makes a view's screen, or null when the address has nothing to show there (the course's home then). */
export type CourseView = (r: CourseRoute, ports: LangScreenPorts, doc: Document) => HTMLElement | null;

const make = <T extends HTMLElement>(doc: Document, tag: string, ctor: new () => T): T => {
  const el = doc.createElement(tag);
  if (!(el instanceof ctor)) throw new Error(`${tag} is not defined (defineArea5)`);
  return el;
};

/** 🧩 sorting a field's words, 🔁 the principal parts (lang-drills.ts). */
const DRILL_VIEWS: Readonly<Record<string, CourseView>> = {
  sort: (r, P, doc) => {
    if (!r.arg || !P.course.sortDrill(r.arg)) return null;
    const el = make(doc, 'noema-lang-sort', NoemaLangSort);
    el.port = P.course;
    el.field = r.arg;
    return el;
  },
  parts: (r, P, doc) => {
    const el = make(doc, 'noema-lang-parts', NoemaLangParts);
    el.port = P.course;
    el.code = r.arg ?? '';
    return el;
  },
};

/** #/fn/<id>/<code> a function's page, #/grammar/<code> the 📐 lane, #/lesson/<id> a lesson's page, and the run on screen
    (a session, a lesson's step, practice: no address of its own, the course shows it as the view "run") — lang-gram.ts,
    lang-lesson.ts, lang-run.ts. */
const LESSON_VIEWS: Readonly<Record<string, CourseView>> = {
  fn: (r, P, doc) => {
    if (!r.arg || !P.grammar.fnPage(r.arg, r.arg2)) return null;
    const el = make(doc, 'noema-lang-fn', NoemaLangFn);
    el.port = P.grammar;
    el.fn = r.arg;
    el.code = r.arg2 ?? '';
    return el;
  },
  grammar: (r, P, doc) => {
    const el = make(doc, 'noema-lang-grammar', NoemaLangGrammar);
    el.port = P.grammar;
    el.code = r.arg ?? '';
    return el;
  },
  lesson: (r, P, doc) => {
    if (!r.arg || !P.course.lessonPage(r.arg)) return null;
    const el = make(doc, 'noema-lang-lesson', NoemaLangLesson);
    el.port = P.course;
    el.gram = P.grammar;
    el.node = r.arg;
    return el;
  },
  run: (_r, P, doc) => {
    if (!P.runs.current()) return null;
    const el = make(doc, 'noema-lang-session', NoemaLangSession);
    Object.assign(el, { ex: P.exercises, gram: P.grammar, course: P.course, runs: P.runs });
    return el;
  },
};

export const COURSE_VIEWS: Readonly<Record<string, CourseView>> = {
  ...DRILL_VIEWS,
  ...LESSON_VIEWS,
};

/** Puts the screen of a course view into `host`; false when the view is not a Lit screen yet, or has nothing to show. */
export function mountCourseView(r: CourseRoute, host: HTMLElement, ports: LangScreenPorts): boolean {
  const view = Object.hasOwn(COURSE_VIEWS, r.name) ? COURSE_VIEWS[r.name] : undefined;
  const el = view?.(r, ports, host.ownerDocument);
  if (!el) return false;
  host.append(el);
  return true;
}
