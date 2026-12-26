/**
 * THE VIEWS OF AN OPEN COURSE that are Lit screens (P2 of the redesign): its own addresses (#/sort/<field>, #/parts/<code>
 * …, parsed into a CourseRoute) → the screen each one mounts in the course's page. The course's router asks here first
 * (src/adapters/lang-legacy/shell.ts render, through NoemaShell.area5's view()); a view not listed here is still drawn by the older
 * runtime. Each group of views adds its table below (one line) as it moves.
 */
import type { CourseRoute, LangScreenPorts } from '../../../ports/lang-screens/views.ts';
import { NoemaLangClaude } from './lang-claude.ts';
import { NoemaLangParts, NoemaLangSort } from './lang-drills.ts';
import { NoemaLangCmp, NoemaLangPolyRun } from './lang-poly.ts';
import { NoemaLangRead, NoemaLangWrite } from './lang-prod.ts';
import { NoemaLangListen } from './lang-listen.ts';
import { NoemaLangScript } from './lang-script.ts';
import { NoemaLangDeep } from './lang-deep.ts';
import { NoemaLangPeculiar } from './lang-peculiar.ts';
import { NoemaLangRecall, NoemaLangSettings } from './lang-vocab.ts';
import { NoemaLangConcept, NoemaLangField, NoemaLangNode, NoemaLangWordPage } from './lang-words.ts';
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

/** ✨ the course's Claude task queue, #/claude — also the home of an account course while its core is not written
    (lang-claude.ts; the home otherwise: null, the course's own). */
const claudeView: CourseView = (_r, P, doc) => {
  const el = make(doc, 'noema-lang-claude', NoemaLangClaude);
  el.port = P.claude;
  return el;
};
const CLAUDE_VIEWS: Readonly<Record<string, CourseView>> = {
  claude: claudeView,
  home: (r, P, doc) => (P.claude.waitsForCore() ? claudeView(r, P, doc) : null),
};

/** ⇄ the compare lane, 🏋️ the polyglot drills, ✍️ writing, 📖 reading (lang-poly.ts, lang-prod.ts). */
const POLYPROD_VIEWS: Readonly<Record<string, CourseView>> = {
  cmp: (r, P, doc) => {
    const el = make(doc, 'noema-lang-cmp', NoemaLangCmp);
    Object.assign(el, { port: P.polyprod, course: P.course, words: P.words, mode: r.arg ?? '', arg: r.arg2 ?? '' });
    return el;
  },
  poly: (r, P, doc) => {
    const known = !!r.arg && P.polyprod.polyTypes().includes(r.arg); // another type: the lane
    const el = known ? make(doc, 'noema-lang-polyrun', NoemaLangPolyRun) : make(doc, 'noema-lang-cmp', NoemaLangCmp);
    if (el instanceof NoemaLangPolyRun) Object.assign(el, { port: P.polyprod, course: P.course, type: r.arg ?? '', arg: r.arg2 ?? '' });
    else Object.assign(el, { port: P.polyprod, course: P.course, words: P.words, mode: '', arg: '' });
    return el;
  },
  write: (r, P, doc) => {
    const el = make(doc, 'noema-lang-write', NoemaLangWrite);
    Object.assign(el, { port: P.polyprod, course: P.course, code: P.polyprod.laneLang(r.arg), set: r.arg2 ?? '' });
    return el;
  },
  read: (r, P, doc) => {
    const el = make(doc, 'noema-lang-read', NoemaLangRead);
    Object.assign(el, { port: P.polyprod, course: P.course, speech: P.speech, code: P.polyprod.laneLang(r.arg), text: r.arg2 ?? '' });
    return el;
  },
};

/** 🔤 the script lane, #/script/<code> (lang-script.ts); 🎧 listening and speaking, #/listen/<code>[/<aspect or set>] (lang-listen.ts). */
const SCRIPT_SPEECH_VIEWS: Readonly<Record<string, CourseView>> = {
  script: (r, P, doc) => {
    const el = make(doc, 'noema-lang-script', NoemaLangScript);
    el.port = P.script;
    el.code = r.arg ?? '';
    return el;
  },
  listen: (r, P, doc) => {
    const el = make(doc, 'noema-lang-listen', NoemaLangListen);
    el.port = P.speech;
    el.code = r.arg ?? '';
    el.aspect = r.arg2 ?? '';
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
    el.claude = P.claude;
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

/** The words (group "words"): a node, a concept, a word, the field map, name them all, settings, peculiarities, depth. */
const WORD_VIEWS: Readonly<Record<string, CourseView>> = {
  /** a node that is a lesson is drawn by its own page */
  node: (r, P, doc) =>
    r.arg && P.words.node(r.arg)
      ? Object.assign(make(doc, 'noema-lang-node', NoemaLangNode), { words: P.words, port: P.course, node: r.arg })
      : (LESSON_VIEWS['lesson']?.(r, P, doc) ?? null),
  c: (r, P, doc) =>
    r.arg && P.words.concept(r.arg)
      ? Object.assign(make(doc, 'noema-lang-concept', NoemaLangConcept), { words: P.words, port: P.course, concept: r.arg })
      : null,
  w: (r, P, doc) =>
    r.arg && r.arg2 && P.words.card(r.arg, r.arg2)
      ? Object.assign(make(doc, 'noema-lang-wordpage', NoemaLangWordPage), { words: P.words, port: P.course, code: r.arg, lex: r.arg2 })
      : null,
  field: (r, P, doc) =>
    r.arg && P.words.field(r.arg, Number(r.arg2) || 0)
      ? Object.assign(make(doc, 'noema-lang-field', NoemaLangField), {
          words: P.words,
          port: P.course,
          field: r.arg,
          tier: Number(r.arg2) || 0,
        })
      : null,
  recall: (r, P, doc) =>
    r.arg && P.words.recall(r.arg)
      ? Object.assign(make(doc, 'noema-lang-recall', NoemaLangRecall), { words: P.words, port: P.course, field: r.arg })
      : null,
  settings: (_r, P, doc) =>
    P.words.settings()
      ? Object.assign(make(doc, 'noema-lang-settings', NoemaLangSettings), {
          words: P.words,
          port: P.course,
          speech: P.speech,
          claude: P.claude,
        })
      : null,
  peculiar: (r, P, doc) =>
    Object.assign(make(doc, 'noema-lang-peculiar', NoemaLangPeculiar), { words: P.words, port: P.course, code: r.arg ?? '' }),
  deep: (r, P, doc) =>
    r.arg && r.arg2 && P.words.deepWord(r.arg, r.arg2)
      ? Object.assign(make(doc, 'noema-lang-deep', NoemaLangDeep), {
          words: P.words,
          port: P.course,
          kind: 'word' as const,
          code: r.arg,
          target: r.arg2,
        })
      : null,
  deepen: (r, P, doc) =>
    r.arg && P.words.deepNode(r.arg, r.arg2)
      ? Object.assign(make(doc, 'noema-lang-deep', NoemaLangDeep), {
          words: P.words,
          port: P.course,
          kind: 'node' as const,
          code: r.arg2 ?? '',
          target: r.arg,
        })
      : null,
};

export const COURSE_VIEWS: Readonly<Record<string, CourseView>> = {
  ...DRILL_VIEWS,
  ...CLAUDE_VIEWS,
  ...POLYPROD_VIEWS,
  ...SCRIPT_SPEECH_VIEWS,
  ...WORD_VIEWS,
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
