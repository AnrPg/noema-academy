/**
 * The open course as the screens read it (formerly engine/lang/14_screens.js COURSE_PORT, its helpers, and the step label
 * and the lesson's languages of 55_lesson.js): the base of the course port over the older course runtime — a language as
 * the screens name it, the home of one language (D29), the strip of languages, the commands its pages start. The groups'
 * modules lay their own members over it (index.ts legacyLangPorts).
 */
import type { AspectPage, CourseLang, CoursePort, LaneInfo, LanesModel, LanesView, WordView } from '../../ports/lang-screens/course.ts';
import { lessonBasics, stepLabel, type Plan } from './runs.ts';
import type { LegacyLangRuntime } from './runtime.ts';

/** What the course port uses of the runtime besides runtime.ts's names (the older files of other groups, until their ports). */
export interface CourseRuntime extends LegacyLangRuntime {
  /** the grammar aspect of a function (13_aspects.js) */
  aspectOf(fn: string): string | null;
  /** the page of one aspect of a language (13_aspects.js) */
  aspectPage(code: string, aspect: string): AspectPage | null;
  /** folds a text as the search does (13_aspects.js) */
  searchFold(text: string): string;
  /** ⫴ the lanes (36_lanes.js, until its port) */
  lanesModel(): LanesModel;
  laneInfo(code: string, node: string): LaneInfo;
  laneOpen(code: string, node: string): void;
  /** "In other languages" under a word (80_poly.js, until its port) */
  polyConceptStrip(concept: string): Node | null;
  /** a foreign word as the element draws it (00_base.js) */
  wordView(code: string, text: string, o: object): WordView | null;
  /** the card of a word over the page (00_base.js) */
  wordPopup(code: string, lex: string): void;
  hasTranslit(): boolean;
  setTranslit(on: boolean): void;
}

/** What the course port takes of the page's shell (shell.ts). */
export interface CourseShellOps {
  go(hash: string): void;
  render(): void;
  syncStrip(): void;
  inScope(inner: string, code: string): string;
  runSession(plan: Plan): void;
  runLesson(nid: string, langs: readonly string[]): void;
  /** the course address of the address bar (null: the frame shows another page) */
  innerHash(): string | null;
}

const KNOWN_STATES = ['known_r', 'known_p', 'mastered'];

/** The languages the page shows: the one in the address, else all the learner studies. */
export const scopeLangs = (rt: LegacyLangRuntime): string[] => {
  const s = rt.UI.scope;
  return s && rt.UI.C?.lang[s] ? [s] : [...rt.activeLangs()];
};

/** A language as the screens name it. */
export function courseLang(rt: LegacyLangRuntime, c: string): CourseLang {
  const C = rt.UI.C,
    L = rt.UI.L;
  if (!C || !L) throw new Error('no course is open');
  const inf = rt.info(c),
    k = rt.N.known(C, L, c);
  return {
    code: c,
    flag: inf.flag,
    label: inf.label,
    name: inf.name,
    known: Object.values(k.state).filter(s => KNOWN_STATES.includes(s)).length,
    total: Object.keys(rt.LX(c).lex).length,
  };
}

/** Today's plan (§7.5) for these languages. */
export function planFor(rt: LegacyLangRuntime, langs: readonly string[]): Plan {
  const C = rt.UI.C,
    L = rt.UI.L;
  if (!C || !L) throw new Error('no course is open');
  return rt.N.planSession(C, L, { day: rt.today(), minutes: Number(L.settings['minutes']) || 20, languages: langs });
}

/** The aspects of one language the home offers: [aspect, address, how many grammar points]. A grammar aspect only when the
    language has points in it; the ones read from the word profiles always. */
export function langAspects(rt: CourseRuntime, c: string): [string, string, number][] {
  const X = rt.LX(c),
    fns = Object.keys(X.grammar).filter(f => X.grammar[f] && X.grammar[f].status !== 'absent' && rt.aspectOf(f)),
    n = (a: string): number => fns.filter(f => rt.aspectOf(f) === a).length,
    pg = (a: string): string => '#/aspects/' + c + '/' + a;
  const all: [string, string, number][] = [
    ['sounds', pg('sounds'), n('sounds')],
    ['writing', pg('writing'), 0],
    ['grammar', pg('grammar'), n('grammar')],
    ['meaning', pg('meaning'), n('meaning')],
    ['use', pg('use'), n('use')],
    ['etymology', pg('etymology'), 0],
    ['culture', pg('culture'), 0],
    ['listening', '#/listen/' + c + '/listening', 0],
    ['speaking', '#/listen/' + c + '/speaking', 0],
    ['reading', '#/read/' + c, 0],
  ];
  return all.filter(x => !['sounds', 'meaning'].includes(x[0]) || x[2] > 0);
}

/** What is not an aspect of the language but a way to practise or look at it: [view name, address]. */
export function langTools(rt: LegacyLangRuntime, c: string): [string, string][] {
  const t: [string, string][] = [
    ['parts', '#/parts/' + c],
    ['recall', '#/recall/' + c],
  ];
  if (rt.UI.C?.data.world) t.push(['peculiar', '#/peculiar/' + c]);
  return t;
}

/** The members of the course port this module answers (the groups' modules answer the rest). */
export type CourseBase = Pick<
  CoursePort,
  | 'home'
  | 'strip'
  | 'go'
  | 'pick'
  | 'continueLesson'
  | 'session'
  | 'lanes'
  | 'setLanesView'
  | 'laneInfo'
  | 'openStep'
  | 'setTranslit'
  | 'translit'
  | 'word'
  | 'aspect'
  | 'others'
  | 'setOthersOpen'
  | 'stopRun'
  | 'back'
  | 'inFrame'
  | 'hint'
  | 'setLang'
  | 'fold'
  | 'openWord'
>;

interface HintPage {
  readonly NoemaShell?: { hint?(text: string): Node };
}

/** The course port's base over the runtime and the page's shell. */
export function legacyCourse(rt: CourseRuntime, sh: CourseShellOps, win: Window = window): CourseBase {
  const B = lessonBasics(rt);
  const UI = rt.UI,
    FR = rt.FR as typeof rt.FR & { pick?: { cur: string; fn(code: string): void } | null },
    prefs = (): Record<string, unknown> => UI.prefs;
  return {
    home(c) {
      const X = rt.LX(c),
        lang = courseLang(rt, c),
        plan = planFor(rt, [c]);
      const reviews = plan.steps.filter(s => s.kind === 'review').reduce((a, s) => a + (s.items?.length ?? 0), 0);
      const learn = plan.steps.find(s => s.kind === 'learn'),
        newWords = learn ? (learn.concepts ?? []).reduce((a, x) => a + x.langs.length, 0) : 0;
      const nid = plan.steps.find(s => s.kind === 'lesson')?.node,
        n = nid ? B.node(nid) : undefined;
      const C = B.C();
      const nativeName = typeof X.language.nativeName === 'string' && X.language.nativeName !== lang.label ? X.language.nativeName : null;
      return {
        lang,
        nativeName,
        next: n && nid ? { id: nid, step: stepLabel(n), title: n.title, ladderStep: B.ladderOf(nid, [c]).next } : null,
        due: { reviews, newWords },
        lanes: C.languages.length > 1,
        path: C.order
          .filter(id => C.nodes[id]?.kind === 'lesson' && X.applies[id])
          .map(id => ({ id, step: stepLabel(B.node(id)), title: C.nodes[id]?.title ?? id, done: B.ladderOf(id, [c]).done })),
        aspects: langAspects(rt, c).map(([aspect, href, points]) => ({ aspect, href, points })),
        topics: C.data.fields.filter(f => (f.subgroups ?? []).length > 1).map(f => ({ field: f.field, title: f.title })),
        tools: langTools(rt, c).map(([name, href]) => ({ name, href })),
      };
    },
    strip: () => ({
      langs: rt.activeLangs().map(c => courseLang(rt, c)),
      current: UI.scope ?? (FR.pick ? FR.pick.cur : null),
      explainName: rt.info(B.C().explainLang).name,
    }),
    go: hash => {
      sh.go(hash);
    },
    /** a page of one language: the same page for another (the address carries it); a page of all: the language it shows */
    pick(c) {
      if (c && !UI.scope && FR.pick) {
        FR.pick.fn(c);
        sh.syncStrip();
        return;
      }
      const inner = (sh.innerHash() ?? '#/').replace(/^#\/?/, '');
      win.location.hash = '#/lang/' + encodeURIComponent(c ?? UI.id ?? '') + (inner ? '/' + (c ? sh.inScope(inner, c) : inner) : '');
    },
    continueLesson: (nid, langs) => {
      sh.runLesson(nid, [...langs]);
    },
    session: c => {
      sh.runSession(planFor(rt, [c]));
    },
    lanes: () => rt.lanesModel(),
    setLanesView(k: LanesView) {
      prefs()['lanesView'] = k || undefined;
      rt.save();
    },
    laneInfo: (c, nid) => rt.laneInfo(c, nid),
    openStep: (c, nid) => {
      rt.laneOpen(c, nid);
    },
    setTranslit: on => {
      rt.setTranslit(on);
    },
    translit: () => ({ has: !!UI.C && rt.hasTranslit(), on: prefs()['translit'] !== false }),
    word: (code, text, o) => rt.wordView(code, text, o),
    aspect: (c, a) => rt.aspectPage(c, a),
    others: cid =>
      B.C().languages.length > 1
        ? { open: !!prefs()['compare'], bridges: rt.polyConceptStrip(cid), fullHref: rt.toHash('#/cmp/c/' + cid) }
        : null,
    setOthersOpen: open => {
      prefs()['compare'] = open;
      rt.save();
    },
    stopRun: nid => {
      rt.save(true);
      sh.go('#/lesson/' + nid);
      sh.render();
    },
    back: () => {
      if (win.history.length > 1) win.history.back();
      else sh.go('#/');
    },
    inFrame: () => FR.on,
    hint: t => {
      const S = (win as Window & HintPage).NoemaShell;
      if (S?.hint) return S.hint(t);
      const s = win.document.createElement('span');
      s.className = 'tiny';
      s.textContent = ' ' + t;
      return s;
    },
    setLang: c => {
      const pick = (UI as typeof UI & { railPick?: (code: string) => void }).railPick;
      if (pick) pick(c);
      else {
        UI.lang = c;
        prefs()['lang'] = c;
        rt.save();
        sh.render();
      }
    },
    fold: x => rt.searchFold(x),
    openWord: (code, lex) => {
      if (UI.C?.lang[code]?.lex[lex]) rt.wordPopup(code, lex);
    },
  };
}
