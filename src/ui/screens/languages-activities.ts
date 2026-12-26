/**
 * THE ROUTES OF AREA 5 — languages and activities (the one file that lists them): the addresses, the screen each one
 * mounts in the frame's <main>, and what the frame shows around it (crumbs, back, the tab). The root that owns the router
 * (src/composition/ui-root.ts, or the older shell through NoemaCore.screens while it still runs) matches an address with
 * AREA5_ROUTES and calls mountArea5() with the ports of the screens.
 *
 *   #/lang                       the Languages tab (languages/languages-page.ts, D21)
 *   #/lang/<code>                the home of one language (languages/lang-home.ts, D29)
 *
 * Parts that are not pages (mountArea5Part):
 *   lang-strip      the strip of the learner's languages on every language page (languages/lang-strip.ts)
 *   lang-topbar     the top bar of a course that takes the whole page, shell: false (languages/lang-topbar.ts)
 *   study-chooser   "Which languages do you want to study?" (languages/study-chooser.ts); options { course, none, onDone }
 *   lang-courses    the courses as rows (Choose another course); options { onPick }
 *   lang-today      Today's card of a course (languages/lang-today.ts); options { course }
 *   lang-lanes      ⫴ the parallel lanes of the open course (languages/lang-lanes.ts)
 *   lang-lesson     the head of a lesson's page: the ladder, Continue, Deepen, Aa· (languages/lang-lesson-head.ts); options { node }
 *   lang-new-course ✨ a new language course through Claude, its own overlay (languages/lang-claude.ts); options { onCreated, onClose }
 *
 * Elements the course's views make themselves (document.createElement, .port = the course):
 *   noema-lang-word      a foreign word or run: its reading, its words opening their cards (languages/lang-word.ts)
 *   noema-lang-translit  the Aa· switch of a running lesson (languages/lang-word.ts)
 *   noema-lang-frame-home  the home of a combined course: one big card, the next lessons, the map (languages/lang-frame-home.ts)
 *   noema-lang-aspect    the page of one study area of a language, #/aspects/<code>/<aspect> (languages/lang-aspect.ts)
 *   noema-lang-sort      🧩 sorting a field's words into its groups, #/sort/<field> (languages/lang-drills.ts)
 *   noema-lang-parts     🔁 the principal parts of the words met, #/parts/<code> (languages/lang-drills.ts)
 *   noema-lang-peculiar  the peculiarities of a language, #/peculiar/<code> (languages/lang-peculiar.ts)
 *   noema-lang-node, noema-lang-concept, noema-lang-wordpage, noema-lang-field   #/node, #/c, #/w, #/field (languages/lang-words.ts)
 *   noema-lang-wordcard  the card of a word (a page's, or over the page); noema-lang-params, noema-lang-paramline,
 *                        noema-lang-tile its parts (languages/lang-card.ts)
 *   noema-lang-notes, noema-lang-md, noema-lang-runs   a place's comparison notes, a Markdown text, a mixed text's runs, for the
 *                        older views and the grammar's adapter (languages/lang-card.ts)
 *   noema-lang-recall, noema-lang-settings, noema-lang-native   #/recall, #/settings, the native language (languages/lang-vocab.ts);
 *                        noema-lang-native-ask the home's question for it
 *   noema-lang-deep      🏋️ #/deep/<lang>/<lex> and #/deepen/<node>/<lang>; noema-lang-deep-item one depth item (languages/lang-deep.ts)
 *   noema-lang-others    “In other languages” under a word; noema-lang-compare its table, #/cmp/c/<id> too (languages/lang-others.ts)
 *   noema-lang-cmp       ⇄ the compare lane, #/cmp[/fn|frame|c/<id>]; noema-lang-polystrip a concept's bridges; noema-lang-polyrun
 *                        the polyglot drills, #/poly/<type> (languages/lang-poly.ts)
 *   noema-lang-write     ✍️ #/write/<code>[/<set>]; noema-lang-read 📖 #/read/<code>[/<text>]; noema-lang-prodrun a run of their
 *                        items; noema-lang-tutor 🎓 the language tutor's drawer, noema-lang-tutorrow its intents as buttons
 *                        (languages/lang-prod.ts)
 *   noema-lang-polyhome  today's languages and the polyglot drills on the course's home; noema-lang-prodlanes ✍️ 📖 🎓,
 *                        noema-lang-speechlanes 🎧, noema-lang-scriptbtns 🔤 the home's ways to the lanes (languages/lang-homeparts.ts)
 *   noema-lang-lesson    a lesson's page, #/lesson/<id>; noema-lang-run its run, noema-lang-result its end (languages/lang-lesson.ts)
 *   noema-lang-claude    ✨ the course's Claude task queue, #/claude (languages/lang-claude.ts; .port = the Claude port)
 *   noema-lang-refill    ⇄ Claude's comparison and ✨ the refill card under a grammar page (languages/lang-claude.ts)
 *   noema-lang-added     the languages a package added, in the course settings (languages/lang-claude.ts)
 *   noema-lang-script    🔤 the script lane, #/script/<code>; noema-lang-script-run a drill of it, noema-lang-glyph-intro a new
 *                        letter, noema-lang-mark-levels ⚙️ the vowel marks (languages/lang-script.ts)
 *   noema-lang-script-ex the script exercises (languages/lang-script-ex.ts); noema-lang-typein an answer field in any script
 *                        (languages/lang-typein.ts)
 *   noema-lang-listen    🎧 listening and speaking, #/listen/<code>; noema-lang-speech-settings ⚙️ › 🎧, noema-lang-read-aloud
 *                        the reader's whole text, noema-lang-speakers the 🔊 of the page (languages/lang-listen.ts)
 *   noema-lang-speech-ex the speech exercises (languages/lang-speech-ex.ts)
 *   noema-lang-ex        an exercise of the course: its model, the answer reported (languages/lang-ex.ts)
 *   noema-lang-lesson    a lesson's page, #/lesson/<id>; noema-lang-result the end of its run (languages/lang-lesson.ts)
 *   noema-lang-session   a run: today's session, a lesson's step, grammar practice (languages/lang-run.ts)
 *   noema-lang-gram, -typology, -fn, -grammar, -glane   a grammar card, the four types, #/fn, #/grammar, the home's
 *                        📐 lane (languages/lang-gram.ts)
 */
import { defineRoutes, type RouteMatch } from '../router/routes.ts';
import type { CoursePort } from './languages/course-port.ts';
import { NoemaLangHome } from './languages/lang-home.ts';
import { NoemaLangLanes } from './languages/lang-lanes.ts';
import { NoemaLangLessonHead } from './languages/lang-lesson-head.ts';
import { NoemaLangStrip } from './languages/lang-strip.ts';
import { NoemaLangTopbar } from './languages/lang-topbar.ts';
import type { CourseShellPort } from '../../ports/lang-screens/shell.ts';
import { NoemaLangToday } from './languages/lang-today.ts';
import { NoemaLangCourses, NoemaLanguagesPage } from './languages/languages-page.ts';
import type { LanguagesPort } from './languages/languages-port.ts';
import { NoemaStudyChooser } from './languages/study-chooser.ts';
import { NoemaLangTranslit, NoemaLangWord } from './languages/lang-word.ts';
import { NoemaLangAspect } from './languages/lang-aspect.ts';
import { NoemaLangParts, NoemaLangSort } from './languages/lang-drills.ts';
import { NoemaLangPeculiar } from './languages/lang-peculiar.ts';
import { NoemaLangLesson, NoemaLangResult } from './languages/lang-lesson.ts';
import { NoemaLangCompare, NoemaLangOthers } from './languages/lang-others.ts';
import { NoemaLangAdded, NoemaLangClaude, NoemaLangNewCourse, NoemaLangRefill } from './languages/lang-claude.ts';
import type { NewCoursePort } from '../../ports/lang-screens/claude.ts';
import { NoemaLangCmp, NoemaLangFnStrip, NoemaLangPolyRun, NoemaLangPolystrip, NoemaLangPolyWords } from './languages/lang-poly.ts';
import { NoemaLangPolyEx } from './languages/lang-polyex.ts';
import { NoemaLangProdRun, NoemaLangRead, NoemaLangTutor, NoemaLangTutorRow, NoemaLangWrite } from './languages/lang-prod.ts';
import { NoemaLangPolyHome, NoemaLangProdLanes, NoemaLangScriptBtns, NoemaLangSpeechLanes } from './languages/lang-homeparts.ts';
import { NoemaLangGlyphIntro, NoemaLangMarkLevels, NoemaLangScript, NoemaLangScriptRun } from './languages/lang-script.ts';
import { NoemaLangScriptEx } from './languages/lang-script-ex.ts';
import { NoemaLangTypein } from './languages/lang-typein.ts';
import { NoemaLangListen, NoemaLangReadAloud, NoemaLangSpeakers, NoemaLangSpeechSettings } from './languages/lang-listen.ts';
import { NoemaLangSpeechEx } from './languages/lang-speech-ex.ts';
import {
  NoemaLangMd,
  NoemaLangNotes,
  NoemaLangParamLine,
  NoemaLangParams,
  NoemaLangRuns,
  NoemaLangTile,
  NoemaLangWordCard,
} from './languages/lang-card.ts';
import { NoemaLangDeep, NoemaLangDeepItem } from './languages/lang-deep.ts';
import { NoemaLangNative, NoemaLangNativeAsk, NoemaLangRecall, NoemaLangSettings } from './languages/lang-vocab.ts';
import { NoemaLangConcept, NoemaLangField, NoemaLangNode, NoemaLangWordPage } from './languages/lang-words.ts';
import { NoemaLangEx } from './languages/lang-ex.ts';
import { NoemaLangFn, NoemaLangGlane, NoemaLangGram, NoemaLangGrammar, NoemaLangTypology } from './languages/lang-gram.ts';
import { NoemaLangFrameHome } from './languages/lang-frame-home.ts';
import { NoemaLangSession } from './languages/lang-run.ts';

export const AREA5_ROUTES = defineRoutes({
  languages: '/lang',
  language: '/lang/:code',
});
export type Area5Routes = typeof AREA5_ROUTES.table;
export type Area5Match = RouteMatch<Area5Routes>;

/** The ports of area 5's screens; the root makes the one a screen needs when it mounts it. */
export interface Area5Ports {
  /** the open language course (null when none is open: a course page then has nothing to show) */
  course(): CoursePort | null;
  /** the language courses of this device, before any is loaded */
  languages(): LanguagesPort;
  /** ✨ a new language course (the course runtime is loaded, no course needs to be open); a root without it has no dialog */
  newCourse?(): NewCoursePort;
  /** the page around the open course's views (the top bar of the whole page); null when no course is open */
  shell?(): CourseShellPort | null;
}

export const AREA5_PARTS = [
  'lang-strip',
  'lang-topbar',
  'study-chooser',
  'lang-courses',
  'lang-today',
  'lang-lanes',
  'lang-lesson',
  'lang-new-course',
] as const;
export type Area5Part = (typeof AREA5_PARTS)[number];
export const isArea5Part = (s: string): s is Area5Part => (AREA5_PARTS as readonly string[]).includes(s);

/** The options of a part (see the list above). */
export interface PartOptions {
  readonly course?: string | null;
  readonly none?: boolean;
  readonly onDone?: (codes: readonly string[]) => void;
  readonly onPick?: (courseId: string) => void;
  readonly node?: string;
  /** lang-new-course: the course is made */
  readonly onCreated?: (r: { readonly id: string; readonly title: string; readonly languages: readonly string[] }) => void;
  /** lang-new-course: the dialog closed */
  readonly onClose?: () => void;
}

/** What the frame shows around a screen: the crumbs after the frame's own, the back address, the tab that is on. */
export interface Area5Chrome {
  readonly crumbs: readonly { readonly label: string; readonly href?: string }[];
  readonly back?: string;
  readonly tab?: string;
}

export interface Area5Mounted {
  readonly element: HTMLElement;
  readonly chrome: Area5Chrome;
}

/** Every element of area 5 and its tag. */
export const AREA5_ELEMENTS = {
  'noema-languages-page': NoemaLanguagesPage,
  'noema-lang-courses': NoemaLangCourses,
  'noema-study-chooser': NoemaStudyChooser,
  'noema-lang-today': NoemaLangToday,
  'noema-lang-home': NoemaLangHome,
  'noema-lang-frame-home': NoemaLangFrameHome,
  'noema-lang-strip': NoemaLangStrip,
  'noema-lang-topbar': NoemaLangTopbar,
  'noema-lang-lanes': NoemaLangLanes,
  'noema-lang-lesson-head': NoemaLangLessonHead,
  'noema-lang-word': NoemaLangWord,
  'noema-lang-translit': NoemaLangTranslit,
  'noema-lang-aspect': NoemaLangAspect,
  'noema-lang-sort': NoemaLangSort,
  'noema-lang-parts': NoemaLangParts,
  'noema-lang-peculiar': NoemaLangPeculiar,
  'noema-lang-lesson': NoemaLangLesson,
  'noema-lang-result': NoemaLangResult,
  'noema-lang-compare': NoemaLangCompare,
  'noema-lang-others': NoemaLangOthers,
  'noema-lang-claude': NoemaLangClaude,
  'noema-lang-refill': NoemaLangRefill,
  'noema-lang-added': NoemaLangAdded,
  'noema-lang-new-course': NoemaLangNewCourse,
  'noema-lang-cmp': NoemaLangCmp,
  'noema-lang-polystrip': NoemaLangPolystrip,
  'noema-lang-polyrun': NoemaLangPolyRun,
  'noema-lang-polywords': NoemaLangPolyWords,
  'noema-lang-fnstrip': NoemaLangFnStrip,
  'noema-lang-polyex': NoemaLangPolyEx,
  'noema-lang-write': NoemaLangWrite,
  'noema-lang-read': NoemaLangRead,
  'noema-lang-prodrun': NoemaLangProdRun,
  'noema-lang-tutor': NoemaLangTutor,
  'noema-lang-tutorrow': NoemaLangTutorRow,
  'noema-lang-polyhome': NoemaLangPolyHome,
  'noema-lang-prodlanes': NoemaLangProdLanes,
  'noema-lang-speechlanes': NoemaLangSpeechLanes,
  'noema-lang-scriptbtns': NoemaLangScriptBtns,
  'noema-lang-script': NoemaLangScript,
  'noema-lang-script-run': NoemaLangScriptRun,
  'noema-lang-glyph-intro': NoemaLangGlyphIntro,
  'noema-lang-mark-levels': NoemaLangMarkLevels,
  'noema-lang-script-ex': NoemaLangScriptEx,
  'noema-lang-typein': NoemaLangTypein,
  'noema-lang-listen': NoemaLangListen,
  'noema-lang-speech-settings': NoemaLangSpeechSettings,
  'noema-lang-read-aloud': NoemaLangReadAloud,
  'noema-lang-speakers': NoemaLangSpeakers,
  'noema-lang-speech-ex': NoemaLangSpeechEx,
  'noema-lang-node': NoemaLangNode,
  'noema-lang-concept': NoemaLangConcept,
  'noema-lang-wordpage': NoemaLangWordPage,
  'noema-lang-field': NoemaLangField,
  'noema-lang-wordcard': NoemaLangWordCard,
  'noema-lang-params': NoemaLangParams,
  'noema-lang-paramline': NoemaLangParamLine,
  'noema-lang-tile': NoemaLangTile,
  'noema-lang-notes': NoemaLangNotes,
  'noema-lang-md': NoemaLangMd,
  'noema-lang-runs': NoemaLangRuns,
  'noema-lang-recall': NoemaLangRecall,
  'noema-lang-settings': NoemaLangSettings,
  'noema-lang-native': NoemaLangNative,
  'noema-lang-native-ask': NoemaLangNativeAsk,
  'noema-lang-deep': NoemaLangDeep,
  'noema-lang-deep-item': NoemaLangDeepItem,
  'noema-lang-ex': NoemaLangEx,
  'noema-lang-gram': NoemaLangGram,
  'noema-lang-typology': NoemaLangTypology,
  'noema-lang-fn': NoemaLangFn,
  'noema-lang-grammar': NoemaLangGrammar,
  'noema-lang-glane': NoemaLangGlane,
  'noema-lang-session': NoemaLangSession,
} as const;

declare global {
  interface HTMLElementTagNameMap {
    'noema-languages-page': NoemaLanguagesPage;
    'noema-lang-courses': NoemaLangCourses;
    'noema-study-chooser': NoemaStudyChooser;
    'noema-lang-today': NoemaLangToday;
    'noema-lang-home': NoemaLangHome;
    'noema-lang-frame-home': NoemaLangFrameHome;
    'noema-lang-strip': NoemaLangStrip;
    'noema-lang-topbar': NoemaLangTopbar;
    'noema-lang-lanes': NoemaLangLanes;
    'noema-lang-lesson-head': NoemaLangLessonHead;
    'noema-lang-word': NoemaLangWord;
    'noema-lang-translit': NoemaLangTranslit;
    'noema-lang-aspect': NoemaLangAspect;
    'noema-lang-sort': NoemaLangSort;
    'noema-lang-parts': NoemaLangParts;
    'noema-lang-peculiar': NoemaLangPeculiar;
    'noema-lang-lesson': NoemaLangLesson;
    'noema-lang-result': NoemaLangResult;
    'noema-lang-compare': NoemaLangCompare;
    'noema-lang-others': NoemaLangOthers;
    'noema-lang-claude': NoemaLangClaude;
    'noema-lang-refill': NoemaLangRefill;
    'noema-lang-added': NoemaLangAdded;
    'noema-lang-new-course': NoemaLangNewCourse;
    'noema-lang-cmp': NoemaLangCmp;
    'noema-lang-polystrip': NoemaLangPolystrip;
    'noema-lang-polyrun': NoemaLangPolyRun;
    'noema-lang-polywords': NoemaLangPolyWords;
    'noema-lang-fnstrip': NoemaLangFnStrip;
    'noema-lang-polyex': NoemaLangPolyEx;
    'noema-lang-write': NoemaLangWrite;
    'noema-lang-read': NoemaLangRead;
    'noema-lang-prodrun': NoemaLangProdRun;
    'noema-lang-tutor': NoemaLangTutor;
    'noema-lang-tutorrow': NoemaLangTutorRow;
    'noema-lang-polyhome': NoemaLangPolyHome;
    'noema-lang-prodlanes': NoemaLangProdLanes;
    'noema-lang-speechlanes': NoemaLangSpeechLanes;
    'noema-lang-scriptbtns': NoemaLangScriptBtns;
    'noema-lang-script': NoemaLangScript;
    'noema-lang-script-run': NoemaLangScriptRun;
    'noema-lang-glyph-intro': NoemaLangGlyphIntro;
    'noema-lang-mark-levels': NoemaLangMarkLevels;
    'noema-lang-script-ex': NoemaLangScriptEx;
    'noema-lang-typein': NoemaLangTypein;
    'noema-lang-listen': NoemaLangListen;
    'noema-lang-speech-settings': NoemaLangSpeechSettings;
    'noema-lang-read-aloud': NoemaLangReadAloud;
    'noema-lang-speakers': NoemaLangSpeakers;
    'noema-lang-speech-ex': NoemaLangSpeechEx;
    'noema-lang-node': NoemaLangNode;
    'noema-lang-concept': NoemaLangConcept;
    'noema-lang-wordpage': NoemaLangWordPage;
    'noema-lang-field': NoemaLangField;
    'noema-lang-wordcard': NoemaLangWordCard;
    'noema-lang-params': NoemaLangParams;
    'noema-lang-paramline': NoemaLangParamLine;
    'noema-lang-tile': NoemaLangTile;
    'noema-lang-notes': NoemaLangNotes;
    'noema-lang-md': NoemaLangMd;
    'noema-lang-runs': NoemaLangRuns;
    'noema-lang-recall': NoemaLangRecall;
    'noema-lang-settings': NoemaLangSettings;
    'noema-lang-native': NoemaLangNative;
    'noema-lang-native-ask': NoemaLangNativeAsk;
    'noema-lang-deep': NoemaLangDeep;
    'noema-lang-deep-item': NoemaLangDeepItem;
    'noema-lang-ex': NoemaLangEx;
    'noema-lang-gram': NoemaLangGram;
    'noema-lang-typology': NoemaLangTypology;
    'noema-lang-fn': NoemaLangFn;
    'noema-lang-grammar': NoemaLangGrammar;
    'noema-lang-glane': NoemaLangGlane;
    'noema-lang-session': NoemaLangSession;
  }
}

type Tag = keyof typeof AREA5_ELEMENTS;
function make<K extends Tag>(doc: Document, tag: K): InstanceType<(typeof AREA5_ELEMENTS)[K]> {
  const el = doc.createElement(tag);
  if (!(el instanceof AREA5_ELEMENTS[tag])) throw new Error(`${tag} is not defined (defineArea5)`);
  return el as InstanceType<(typeof AREA5_ELEMENTS)[K]>;
}

/** Puts the screen of an address into `host` (its children replaced). */
export function mountArea5(m: Area5Match, host: HTMLElement, ports: Area5Ports, t: (key: string) => string): Area5Mounted {
  const doc = host.ownerDocument;
  const put = (el: HTMLElement, chrome: Area5Chrome): Area5Mounted => {
    host.replaceChildren(el);
    return { element: el, chrome };
  };
  switch (m.name) {
    case 'languages': {
      const el = make(doc, 'noema-languages-page');
      el.port = ports.languages();
      return put(el, { crumbs: [{ label: t('sh.languages') }], tab: 'lang' });
    }
    case 'language': {
      const el = make(doc, 'noema-lang-home');
      el.port = ports.course();
      el.code = m.params.code;
      return put(el, { crumbs: [], tab: 'lang' });
    }
  }
}

/** Puts a part of a page into `host` (its children replaced). */
export function mountArea5Part(part: Area5Part, host: HTMLElement, ports: Area5Ports, o: PartOptions = {}): HTMLElement {
  const doc = host.ownerDocument;
  let el: HTMLElement;
  switch (part) {
    case 'lang-strip': {
      const s = make(doc, 'noema-lang-strip');
      s.port = ports.course();
      el = s;
      break;
    }
    case 'lang-topbar': {
      const s = make(doc, 'noema-lang-topbar');
      s.port = ports.shell?.() ?? null;
      el = s;
      break;
    }
    case 'study-chooser': {
      const s = make(doc, 'noema-study-chooser');
      s.port = ports.languages();
      s.course = o.course ?? '';
      s.none = !!o.none;
      if (o.onDone) s.onDone = o.onDone;
      el = s;
      break;
    }
    case 'lang-courses': {
      const s = make(doc, 'noema-lang-courses');
      const P = ports.languages();
      s.port = P;
      s.rows = P.courses();
      if (o.onPick) s.onPick = o.onPick;
      el = s;
      break;
    }
    case 'lang-lanes': {
      const s = make(doc, 'noema-lang-lanes');
      s.port = ports.course();
      el = s;
      break;
    }
    case 'lang-lesson': {
      const s = make(doc, 'noema-lang-lesson-head');
      s.port = ports.course();
      s.node = o.node ?? '';
      el = s;
      break;
    }
    case 'lang-today': {
      const s = make(doc, 'noema-lang-today');
      s.port = ports.languages();
      s.course = o.course ?? '';
      el = s;
      break;
    }
    case 'lang-new-course': {
      if (!ports.newCourse) throw new Error('this page has no new-course dialog');
      const s = make(doc, 'noema-lang-new-course');
      s.port = ports.newCourse();
      if (o.onCreated) s.onCreated = o.onCreated;
      if (o.onClose) s.onClose = o.onClose;
      el = s;
      break;
    }
  }
  host.replaceChildren(el);
  return el;
}

/** Defines area 5's elements (again: nothing happens). */
export function defineArea5(registry: CustomElementRegistry = customElements): void {
  for (const [tag, ctor] of Object.entries(AREA5_ELEMENTS)) if (!registry.get(tag)) registry.define(tag, ctor);
}
