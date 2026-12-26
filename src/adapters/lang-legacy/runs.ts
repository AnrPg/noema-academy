/**
 * The runs of the course (src/ports/lang-screens/runs.ts) over the older course runtime: today's session (formerly
 * engine/lang/50_session.js runSession), a lesson's step of its ladder (55_lesson.js runLesson / runQueue), a block of
 * grammar practice (70_grammar2.js runPractice, practiseFn, practiseMixed, the session's grammar step) and the next lesson
 * offered at the end (99_qa.js qaNextLessonButton). Every answer goes through the same langcore calls as before
 * (introduce, review, practiceFunction, deepRecord, recordStep, recordCheck) and is saved at once.
 */
import type { RunResult } from '../../ports/lang-screens/course.ts';
import type { ExModel, ExercisePort } from '../../ports/lang-screens/exercises.ts';
import type { LangRun, RunAction, RunStep, RunSummary, RunsPort } from '../../ports/lang-screens/runs.ts';
import type { LegacyItem } from './exercises.ts';
import { toast } from './parts.ts';
import type { LegacyCourse, LegacyFeasibility, LegacyLangRuntime, LegacyLearner, LegacyNode } from './runtime.ts';

/** A step of a plan (langcore planSession). */
interface PlanStep {
  readonly kind: string;
  readonly node?: string;
  readonly lang?: string;
  readonly fn?: string;
  readonly langs?: readonly string[];
  readonly items?: readonly { readonly lang: string; readonly lex: string; readonly track?: string; readonly pair?: unknown }[];
  readonly concepts?: readonly { readonly concept: string; readonly langs: readonly { readonly lang: string; readonly lex: string }[] }[];
}
export interface Plan {
  readonly day?: number | null;
  readonly steps: readonly PlanStep[];
}
/** What is on screen in a run (UI.current: the tests and the tutor read it). */
export interface RunItem {
  readonly kind: string;
  readonly lang?: string;
  readonly lex?: string | null;
  readonly it?: LegacyItem | null;
  readonly review?: boolean;
  readonly pair?: unknown;
  readonly retry?: boolean;
  readonly check?: boolean;
  readonly intro?: unknown;
}
type Known = { readonly state: Readonly<Record<string, string>>; readonly R?: unknown };

declare module './runtime.ts' {
  interface LegacyLangRuntime {
    innerHash(): string | null;
    /** the languages a page shows (14_screens.js) */
    scopeLangs(): readonly string[];
    /** the session's letters and characters in the first weeks (base.ts: the home counts them too) */
    scriptSessionSteps(): RunItem[];
  }
  interface LangCore {
    /** the session's deepening items (§7.5): words already known, one item each */
    deepenPlan(
      C: LegacyCourse,
      L: LegacyLearner,
      o: { day: number; languages: readonly string[]; n: number },
    ): readonly { readonly lang: string; readonly lex: string; readonly item: LegacyItem }[];
    introduce(C: LegacyCourse, L: LegacyLearner, code: string, lex: string, day: number): void;
    nodeStates(C: LegacyCourse, L: LegacyLearner, code: string): Readonly<Record<string, string>>;
    lessonSteps(C: LegacyCourse, L: LegacyLearner, code: string, nid: string): { readonly steps: readonly { readonly done: boolean }[] };
    readonly LESSON_STEPS: readonly string[];
    lessonFunctions(C: LegacyCourse, code: string, nid: string): readonly string[];
    exercises(C: LegacyCourse, L: LegacyLearner, code: string, fn: string, o: object): LegacyItem[];
    lessonCheck(C: LegacyCourse, L: LegacyLearner, code: string, nid: string, o: object): LegacyItem[];
    recordCheck(C: LegacyCourse, L: LegacyLearner, code: string, nid: string, score: number, day: number): void;
    recordStep(C: LegacyCourse, L: LegacyLearner, code: string, nid: string, step: string, day: number): void;
    readonly PASS: number;
    nextLessons(
      C: LegacyCourse,
      L: LegacyLearner,
      langs: readonly string[],
      K: Record<string, Known>,
    ): readonly { readonly node: string; readonly langs: readonly string[] }[];
    grammarLane(C: LegacyCourse, L: LegacyLearner, code: string): readonly LaneEntry[];
    practiceBlock(C: LegacyCourse, L: LegacyLearner, code: string, fns: readonly string[], o: object): LegacyItem[];
    sessionGrammar(C: LegacyCourse, L: LegacyLearner, o: object): { readonly items: readonly LegacyItem[] } | null;
    functionState(C: LegacyCourse, L: LegacyLearner, code: string, fn: string): string;
  }
}

/** A function in the grammar lane of a language (langcore grammarLane). */
export interface LaneEntry {
  readonly fn: string;
  readonly title: string;
  readonly state: string;
  readonly lesson?: string;
  readonly feasibility: Feasibility;
}
export type Feasibility = LegacyFeasibility;

const FN_SIGN: Readonly<Record<string, string>> = { new: '○', practicing: '◑', solid: '●', mastered: '★' };

/** S03 / C12: the step label of a lesson of the foundations (S) or of the core (C). */
export const stepLabel = (n: { readonly step?: unknown; readonly stage?: unknown } | undefined): string => {
  const step = typeof n?.step === 'number' ? n.step : null;
  if (step == null) return '';
  return n?.stage === 'core' ? 'C' + String(step - 18).padStart(2, '0') : 'S' + String(step).padStart(2, '0');
};

export interface Ladder {
  readonly steps: readonly { readonly id: string; readonly done: boolean; readonly open: boolean }[];
  readonly next: string | null;
  readonly done: boolean;
}

/** The common helpers of lessons (ladder, languages, the words to introduce), over the runtime. */
export function lessonBasics(rt: LegacyLangRuntime) {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const L = (): LegacyLearner => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  const node = (nid: string): (LegacyNode & { concepts: readonly string[]; step?: number; stage?: string }) | undefined =>
    C().nodes[nid] as (LegacyNode & { concepts: readonly string[] }) | undefined;
  /** D22: the lesson's ladder over the languages learned together: a step is done when it is done in every language. */
  const ladderOf = (nid: string, langs: readonly string[]): Ladder => {
    const per = langs.map(c => rt.N.lessonSteps(C(), L(), c, nid));
    let open = true;
    const steps = rt.N.LESSON_STEPS.map((id, i) => {
      const done = per.every(p => !!p.steps[i]?.done),
        st = { id, done, open };
      open = open && done;
      return st;
    });
    const next = steps.find(x => !x.done)?.id ?? null;
    return { steps, next, done: !next };
  };
  const lessonLangs = (nid: string): string[] => rt.scopeLangs().filter(c => rt.LX(c).applies[nid]);
  const byNode = (c: string, nid: string): readonly string[] =>
    (rt.LX(c)['byNode'] as Readonly<Record<string, readonly string[]>> | undefined)?.[nid] ?? [];
  /** Words of a lesson in one language that are still to be introduced. */
  const toIntroduce = (c: string, nid: string, k: Known): string[] => byNode(c, nid).filter(id => k.state[id] === 'ready');
  const stepTitle = (id: string): string => rt.LT('lang.step.' + id);
  return { C, L, node, ladderOf, lessonLangs, byNode, toIntroduce, stepTitle };
}

export interface RunsOf {
  readonly port: RunsPort;
  /** "▶ Next lesson" when another lesson waits (in today's languages, those just run first) */
  nextLesson(nid: string | null, ran: readonly string[]): RunAction | null;
}

/** The page's view "run" (NoemaShell.area5, src/composition/area5.ts): the run drawn as a course view into a host. */
interface RunPage {
  readonly NoemaShell?: {
    readonly area5?: { now(): { view(r: { name: string; arg: null; arg2: null }, host: HTMLElement): boolean } | null };
  };
}
/** The run on screen (formerly 50_session.js showRun): the course's main area shows the view "run" (lang-run.ts); without
    a run to show, the course's home. */
export function showRunOn(win: Window, rt: Pick<LegacyLangRuntime, 'go'>): void {
  const m = win.document.querySelector<HTMLElement>('.lx-main');
  if (!m) throw new Error('the course page has no main area (.lx-main)');
  m.replaceChildren();
  win.scrollTo(0, 0);
  if (!(win as Window & RunPage).NoemaShell?.area5?.now()?.view({ name: 'run', arg: null, arg2: null }, m)) rt.go('#/');
}

/** What the session takes of the page and of the script and speech groups (script.ts, speech.ts; their ports are made
    after the runs, so these are asked when a session runs). */
export interface RunsExtras {
  /** puts the run on screen (showRunOn on the page) */
  show(): void;
  /** the listening and speaking step of the day (§7.5 step 6) */
  speechSteps(day: number): readonly RunItem[];
  /** a step of the session's letters: a new letter's introduction or a script exercise (§5.5) */
  scriptStep(a: RunItem, done: (ok: boolean) => void): Node;
  /** a depth kind with its sign and name (null: not a depth kind) */
  deepLabel(kind: string): string | null;
}

export function legacyRuns(rt: LegacyLangRuntime, ex: ExercisePort, extras: RunsExtras): RunsOf {
  const B = lessonBasics(rt),
    { C, L } = B;
  const arrow = (): string => (document.dir === 'rtl' ? '←' : '→');
  let current: LangRun | null = null;
  const start = (run: LangRun): void => {
    rt.metNew.clear(); // the 🆕 words of this run, listed at the end (D20)
    current = run;
    extras.show();
  };
  const fnTitle = (fid: string | undefined): string => (fid ? (C().functions[fid]?.title ?? fid) : '');
  const fnState = (s: string): string => (FN_SIGN[s] ? FN_SIGN[s] + ' ' + rt.LT('lang.fn.' + s) : s);
  const itemModel = (it: LegacyItem): ExModel => ex.exercise({ kind: 'item', it });
  /** The daily session (§7.5): 1–3 deepening items for words already known, at the end (not in “learn / review this node”). */
  const sessionDeep = (): RunItem[] => {
    const minutes = (L().settings['minutes'] as number | undefined) || 20,
      n = minutes >= 20 ? 3 : minutes >= 10 ? 2 : 1;
    return rt.N.deepenPlan(C(), L(), { day: rt.today(), languages: rt.activeLangs(), n }).map(d => ({
      kind: 'deep',
      lang: d.lang,
      lex: d.lex,
      it: d.item,
    }));
  };

  const nextLesson = (nid: string | null, ran: readonly string[]): RunAction | null => {
    const langs = rt.todayLangs(),
      K = Object.fromEntries(langs.map(c => [c, rt.N.known(C(), L(), c)])),
      mine = (s: { langs: readonly string[] }): number => (s.langs.some(c => ran.includes(c)) ? 0 : 1);
    const st = [...rt.N.nextLessons(C(), L(), langs, K)].filter(s => s.node !== nid).sort((a, b) => mine(a) - mine(b))[0]; // the languages just learned first
    if (!st) return null;
    const n = B.node(st.node);
    return {
      label: '▶ ' + rt.LT('lang.qa.nextLesson', { lesson: `${stepLabel(n)} ${n?.title ?? ''}` }),
      primary: true,
      cls: 'lx-nextlesson',
      run: () => {
        lesson(st.node, st.langs);
      },
    };
  };

  /* ---------- the session: reviews, then new ideas learned in every language one after the other (§7.5) ---------- */
  const hasPic = (c: string, lid: string): boolean => {
    const cid = (rt.LX(c).lex[lid]?.['senses'] as string[] | undefined)?.[0],
      con = cid ? (C().concepts[cid] as { media?: string } | undefined) : undefined;
    return !!(con?.media && (C().data['media'] as Record<string, unknown> | undefined)?.[con.media]);
  };
  /** A batch of one node only (“Learn / review this node”). */
  const nodePlan = (nid: string, langs: readonly string[]): Plan => {
    const plan = rt.N.planSession(C(), L(), { day: rt.today(), minutes: 15, languages: langs });
    const reviews = plan.steps
      .filter(s => s.kind === 'review')
      .flatMap(s => s.items ?? [])
      .filter(it => rt.LX(it.lang).lex[it.lex]?.['node'] === nid);
    const k = Object.fromEntries(langs.map(c => [c, rt.N.known(C(), L(), c)]));
    const batch = (L().settings['batch'] as number | undefined) || 12;
    const concepts: { concept: string; langs: { lang: string; lex: string }[] }[] = [];
    for (const cid of B.node(nid)?.concepts ?? []) {
      const e = langs.flatMap(c =>
        (rt.LX(c).byConcept[cid] ?? [])
          .filter(id => k[c]?.state[id] === 'ready')
          .slice(0, 1)
          .map(id => ({ lang: c, lex: id })),
      );
      if (e.length && concepts.length < batch) concepts.push({ concept: cid, langs: e });
    }
    for (const c of langs)
      for (const id of B.byNode(c, nid))
        if (
          !((rt.LX(c).lex[id]?.['senses'] as string[] | undefined) ?? []).length &&
          k[c]?.state[id] === 'ready' &&
          concepts.length < batch
        )
          concepts.push({ concept: id, langs: [{ lang: c, lex: id }] });
    return {
      steps: [
        ...(reviews.length ? [{ kind: 'review', items: reviews }] : []),
        ...(concepts.length ? [{ kind: 'learn', node: nid, concepts }] : []),
      ],
    };
  };
  const grammarItems = (plan0: object): RunItem[] => {
    const plan = plan0 as Plan;
    const learn = plan.steps.find(s => s.kind === 'learn'),
      gram = plan.steps.find(s => s.kind === 'grammar');
    try {
      if (learn) {
        const words: Record<string, string[]> = {};
        for (const cn of learn.concepts ?? []) for (const e of cn.langs) (words[e.lang] ??= []).push(e.lex);
        const r = rt.N.sessionGrammar(C(), L(), { langs: Object.keys(words), words, max: 5, limit: 12 });
        if (r) return r.items.map(it => ({ kind: 'item', it, lang: it.lang }));
      }
      if (gram?.lang && gram.fn)
        return rt.N.exercises(C(), L(), gram.lang, gram.fn, { auto: true, max: 5 }).map(it => ({ kind: 'item', it, lang: it.lang }));
    } catch (e) {
      NoemaCoreReport(e, 'lang.session.grammar');
    }
    return [];
  };
  const session = (plan0: object, o: { readonly only?: string | null } = {}): void => {
    const only = o.only ?? null;
    let plan = plan0 as Plan;
    if (only) plan = nodePlan(only, [rt.UI.lang ?? '']);
    const queue: RunItem[] = [];
    for (const s of plan.steps) {
      if (s.kind === 'review')
        for (const it of s.items ?? [])
          queue.push({
            kind: it.track === 'r' ? (hasPic(it.lang, it.lex) && Math.random() < 0.5 ? 'pic' : 'rec') : 'prod',
            lang: it.lang,
            lex: it.lex,
            review: true,
            pair: it.pair,
          });
      if (s.kind === 'poly') for (const it of (s.items ?? []) as unknown as LegacyItem[]) queue.push({ kind: 'poly', it, lang: it.lang }); // P6: one polyglot item (§7.5)
      if (s.kind === 'learn')
        for (const cn of s.concepts ?? []) {
          for (const e of cn.langs) queue.push({ kind: 'intro', ...e });
          for (const e of cn.langs) queue.push({ kind: 'rec', ...e });
          for (const e of cn.langs) queue.push({ kind: 'prod', ...e });
        }
    }
    if (!only && plan.day != null) {
      // the daily plan (planSession) — not a node's batch or a plan made for one drill
      queue.push(...extras.speechSteps(plan.day)); // P9: listening and speaking (§7.5 step 6)
      queue.push(...rt.scriptSessionSteps()); // a few letters / characters in the first weeks (P4, §5.5)
      queue.push(...sessionDeep()); // P5v: 1–3 deepening items for words already known (§7.5)
      queue.push(...grammarItems(plan)); // §7.5 step 3 (P5): one function with the words just learned
    }
    if (!queue.length) {
      rt.go('#/');
      return;
    }
    const total = queue.length,
      stats = { right: 0, wrong: 0, introduced: 0 },
      retried = new Set<string>();
    const before = Object.fromEntries(rt.activeLangs().map(c => [c, rt.N.nodeStates(C(), L(), c)]));
    let i = 0,
      a: RunItem | null = null;
    const run: LangRun = {
      kind: 'session',
      node: null,
      title: '',
      progress: () => Math.round((i / (total + retried.size)) * 100),
      next(): RunStep {
        a = queue.shift() ?? null;
        if (!a) return finish();
        i++;
        rt.UI.current = a;
        const inf = rt.info(a.lang ?? ''),
          it = a.it ?? null;
        const which =
          (a.kind === 'poly' ? '🌐 ' + rt.LT('lang.sess.across') : `${inf.flag} ${inf.label}`) +
          (a.review ? ' · ' + rt.LT('lang.sess.review') : '') +
          (a.pair ? ' · ⇄ ' + rt.LT('lang.sess.relative') : '') +
          (a.kind === 'deep' ? ' · ' + (extras.deepLabel(it?.kind ?? '') ?? '🏋️') : '') +
          (a.retry ? ' · ' + rt.LT('lang.sess.onceMore') : '');
        const cur = a;
        const model: ExModel =
          cur.kind === 'script'
            ? {
                task: 'legacy',
                kind: it?.kind ?? 'script',
                lang: cur.lang ?? '',
                cls: '',
                lines: [],
                make: done => extras.scriptStep(cur, done),
              }
            : it && ['item', 'deep', 'poly'].includes(cur.kind)
              ? itemModel(it)
              : ex.exercise({ kind: cur.kind as 'intro' | 'rec' | 'pic' | 'prod', lang: cur.lang ?? '', lex: cur.lex ?? '' });
        return {
          t: 'ex',
          which,
          model,
          data: cur.kind === 'poly' ? { poly: '1' } : cur.kind === 'deep' || cur.kind === 'script' ? { kind: cur.kind } : {},
        };
      },
      answer(ok: boolean): 'next' | 'wait' {
        const x = a;
        if (!x) return 'next';
        const day = rt.today(),
          lang = x.lang ?? '',
          it = x.it ?? null;
        if (x.kind === 'intro') {
          rt.N.introduce(C(), L(), lang, x.lex ?? '', day);
          stats.introduced++;
          rt.save();
          return 'next';
        }
        if (x.kind === 'script' && x.intro) return 'next'; // a new letter: recorded by its card (P4)
        if (x.kind === 'item') {
          if (it?.fn) rt.N.practiceFunction(C(), L(), it.lang, it.fn, ok ? 1 : 0, 1, day);
        } else if (x.kind === 'deep' && it) rt.N.deepRecord(C(), L(), lang, it, ok, day, it.perLex);
        else if (x.kind !== 'script' && x.kind !== 'poly' && x.kind !== 'deep')
          rt.N.review(C(), L(), lang, x.lex ?? '', x.kind === 'prod' ? 'p' : 'r', ok ? 'good' : 'again', day);
        rt.save();
        if (ok) stats.right++;
        else stats.wrong++;
        const key = x.kind + lang + (x.lex || JSON.stringify([it?.sentence, it?.prompt, it?.kind]));
        if (!ok && x.kind !== 'poly' && !retried.has(key)) {
          retried.add(key);
          queue.splice(Math.min(3, queue.length), 0, { ...x, retry: true }); // once more, a little later
        }
        return 'wait';
      },
      stop() {
        rt.save(true);
        rt.go('#/');
        rt.render();
      },
    };
    const finish = (): RunStep => {
      rt.save(true);
      const opened: string[] = [];
      for (const c of rt.activeLangs()) {
        const now = rt.N.nodeStates(C(), L(), c);
        for (const nid of C().order)
          if (before[c]?.[nid] !== now[nid] && ['open', 'known', 'mastered'].includes(now[nid] ?? ''))
            opened.push(`${rt.info(c).flag} ${B.node(nid)?.title ?? nid}: ${rt.STATE_LABEL[now[nid] ?? ''] ?? ''}`);
      }
      const nl = nextLesson(null, rt.activeLangs());
      const summary: RunSummary = {
        cls: 'lx-result',
        title: '🎉 ' + rt.LT('lang.sess.done'),
        text: rt.LT('lang.sess.stats', { nNew: stats.introduced, right: stats.right, wrong: stats.wrong }),
        rows: opened.map(text => ({ text })),
        newWords: rt.newWordsList(),
        actions: [
          ...(nl ? [nl] : []),
          {
            label: rt.LT('lang.sess.backToMap'),
            primary: true,
            run: () => {
              rt.go('#/');
            },
          },
        ],
      };
      return { t: 'end', lesson: null, summary };
    };
    start(run);
  };

  /* ---------- a lesson: words, their practice, the theory, drills and the check (§6.7, D9–D11, D22) ---------- */
  type LessonItem = RunItem & {
    readonly read?: { fn: string | null; langs: readonly string[] };
    readonly mark?: string;
    readonly expand?: 'drills' | 'check';
  };
  const lesson = (
    nid: string,
    langs0: readonly string[],
    o: { readonly checkOnly?: boolean; readonly step?: string | null } = {},
  ): void => {
    const langs = [...langs0],
      n = B.node(nid);
    if (!n) return;
    const batch = (L().settings['batch'] as number | undefined) || 12,
      queue: LessonItem[] = [];
    const K = Object.fromEntries(langs.map(c => [c, rt.N.known(C(), L(), c)]));
    const lad = B.ladderOf(nid, langs);
    const want = o.step;
    const step = o.checkOnly ? 'tp' : want && lad.steps.find(x => x.id === want)?.open ? want : (lad.next ?? 'tp'); // D22: only the step that is open
    const items = (c: string, id: string) =>
      (L()['langs'] as Record<string, { items?: Record<string, { r?: unknown; p?: unknown }> }> | undefined)?.[c]?.items?.[id];
    if (step === 'wl') {
      // words, in a lesson form: a batch of ideas, each in every language one after the other (the "Got it" introduces them)
      const ideas: { lang: string; lex: string }[][] = [];
      for (const cid of n.concepts) {
        const e = langs.flatMap(c =>
          (rt.LX(c).byConcept[cid] ?? [])
            .filter(id => K[c]?.state[id] === 'ready' && rt.LX(c).lex[id]?.['node'] === nid)
            .slice(0, 1)
            .map(id => ({ lang: c, lex: id })),
        );
        if (e.length) ideas.push(e);
      }
      for (const c of langs)
        for (const id of B.toIntroduce(c, nid, K[c] ?? { state: {} }))
          if (
            !((rt.LX(c).lex[id]?.['senses'] as string[] | undefined) ?? []).length &&
            !ideas.some(e => e.some(x => x.lang === c && x.lex === id))
          )
            ideas.push([{ lang: c, lex: id }]);
      for (const e of ideas.slice(0, batch)) for (const x of e) queue.push({ kind: 'intro', ...x });
    } else if (step === 'wp') {
      // practice of the words just met: recognising, then producing
      const todo = langs
        .flatMap(c =>
          B.byNode(c, nid)
            .filter(id => K[c]?.state[id] !== 'ready' && !(items(c, id)?.r && items(c, id)?.p))
            .map(id => ({ lang: c, lex: id })),
        )
        .slice(0, batch * 2);
      for (const x of todo) queue.push({ kind: 'rec', ...x });
      for (const x of todo) queue.push({ kind: 'prod', ...x });
    } else if (step === 'tr') {
      // theory: read the grammar of the lesson (and the typology overview), then it counts as read
      const fns = rt.uniq(langs.flatMap(c => rt.N.lessonFunctions(C(), c, nid)));
      if (fns.includes('fn.overview') && C().data['typology']) queue.push({ kind: 'screen', read: { fn: null, langs } });
      for (const f of fns)
        queue.push({ kind: 'screen', read: { fn: f, langs: langs.filter(c => rt.N.lessonFunctions(C(), c, nid).includes(f)) } });
      queue.push({ kind: 'mark', mark: 'tr' });
    } else queue.push({ kind: 'drills', expand: 'drills' }, { kind: 'check', expand: 'check' }); // theory practice: drills and sentences of the lesson's grammar (made when reached), then the check
    if (!queue.length) queue.push({ kind: 'mark', mark: step });
    const stats = { right: 0, wrong: 0, introduced: 0 },
      results: Record<string, { c: number; n: number; empty?: boolean }> = {},
      retried = new Set<string>();
    let total = queue.length,
      i = 0,
      a: LessonItem | null = null;
    const day = rt.today();
    const run: LangRun = {
      kind: 'lesson',
      node: nid,
      title: `${stepLabel(n)} ${n.title} · ${B.stepTitle(step)}`,
      progress: () => (i / Math.max(total, 1)) * 100,
      next(): RunStep {
        for (;;) {
          a = queue.shift() ?? null;
          if (!a) return finish();
          i++;
          if (a.read) return { t: 'read', fn: a.read.fn, langs: a.read.langs };
          if (a.mark) {
            if (a.mark === 'tr') for (const c of langs) rt.N.recordStep(C(), L(), c, nid, 'tr', day);
            rt.save(true);
            continue;
          }
          if (a.expand === 'drills') {
            // expand into exercises now that the words are known
            const more: LessonItem[] = [];
            for (const c of langs) {
              const k = rt.N.known(C(), L(), c);
              for (const f of rt.N.lessonFunctions(C(), c, nid))
                if (f !== 'fn.overview') for (const it of rt.N.exercises(C(), L(), c, f, { k, max: 4 })) more.push({ kind: 'item', it });
            }
            queue.unshift(...more);
            total += more.length;
            continue;
          }
          if (a.expand === 'check') {
            const more: LessonItem[] = [];
            for (const c of langs) {
              const k = rt.N.known(C(), L(), c);
              if (B.toIntroduce(c, nid, k).length) continue;
              const its = rt.N.lessonCheck(C(), L(), c, nid, { k });
              if (!its.length) results[c] = { c: 1, n: 1, empty: true }; // nothing to ask in this language (no word, the grammar absent): the lesson is read, that is all
              for (const it of its) more.push({ kind: 'item', it, check: true });
            }
            if (!more.length) return finish();
            queue.unshift(...rt.shuffle(more));
            total += more.length;
            return {
              t: 'note',
              title: '✔ ' + rt.LT('lang.lesson.theCheck'),
              text: rt.LT('lang.lesson.checkIntro', {
                n: more.length,
                flags: rt
                  .uniq(more.map(x => x.it?.lang ?? ''))
                  .map(c => rt.info(c).flag)
                  .join(' '),
              }),
              button: rt.LT('lang.lesson.start') + ' ' + arrow(),
            };
          }
          rt.UI.current = a; // what is on screen (tests, the tutor)
          const lang = a.lang ?? a.it?.lang ?? '',
            inf = rt.info(lang);
          const model =
            a.kind === 'item' && a.it ? itemModel(a.it) : ex.exercise({ kind: a.kind as 'intro' | 'rec' | 'prod', lang, lex: a.lex ?? '' });
          return {
            t: 'ex',
            which:
              `${inf.flag} ${inf.label}` +
              (a.check ? ' · ' + rt.LT('lang.lesson.checkTag') : '') +
              (a.retry ? ' · ' + rt.LT('lang.sess.onceMore') : ''),
            model,
            data: a.check ? { check: '1' } : {},
          };
        }
      },
      answer(ok: boolean): 'next' | 'wait' {
        const x = a;
        if (!x) return 'next';
        if (x.kind === 'intro') {
          rt.N.introduce(C(), L(), x.lang ?? '', x.lex ?? '', day);
          stats.introduced++;
          rt.save();
          return 'next';
        }
        if (x.kind === 'item' && x.it) {
          const it = x.it;
          if (x.check) {
            const R = (results[it.lang] ??= { c: 0, n: 0 });
            R.n++;
            if (ok) R.c++;
          } else if (it.fn) rt.N.practiceFunction(C(), L(), it.lang, it.fn, ok ? 1 : 0, 1, day);
          if (it.lex && it.kind === 'word') rt.N.review(C(), L(), it.lang, it.lex, 'r', ok ? 'good' : 'again', day);
          else if (it['deep']) rt.N.deepRecord(C(), L(), it.lang, it, ok, day, it.perLex); // a depth item listed as a generator (P5v)
        } else rt.N.review(C(), L(), x.lang ?? '', x.lex ?? '', x.kind === 'rec' ? 'r' : 'p', ok ? 'good' : 'again', day);
        rt.save();
        if (ok) stats.right++;
        else stats.wrong++;
        const key = JSON.stringify([x.kind, x.lang, x.lex, x.it?.prompt]);
        if (!ok && !x.check && !retried.has(key)) {
          retried.add(key);
          queue.splice(Math.min(3, queue.length), 0, { ...x, retry: true });
          total++;
        }
        return 'wait';
      },
      stop() {
        rt.save(true);
        rt.go('#/lesson/' + nid);
        rt.render();
      },
    };
    const finish = (): RunStep => {
      for (const [c, R] of Object.entries(results)) rt.N.recordCheck(C(), L(), c, nid, R.n ? R.c / R.n : 0, day);
      rt.save(true);
      const st = Object.fromEntries(langs.map(c => [c, rt.N.nodeStates(C(), L(), c)[nid]])),
        nextL = nextLesson(nid, langs),
        more = step !== 'tp' ? B.ladderOf(nid, langs).next : null;
      const checks = (L()['langs'] as Record<string, { checks?: Record<string, { best?: number }> }> | undefined) ?? {};
      const rows = Object.entries(results).map(([c, R]) => ({
        code: c,
        flag: rt.info(c).flag,
        label: rt.info(c).label,
        text:
          rt.LT('lang.lesson.score', { c: R.c, n: R.n, pct: Math.round((R.c / R.n) * 100) }) +
          ' — ' +
          (!['passed', 'known', 'mastered'].includes(st[c] ?? '')
            ? rt.LT('lang.lesson.notYet')
            : R.c / R.n >= rt.N.PASS
              ? '✔ ' + rt.LT('lang.state.passed')
              : '✔ ' + rt.LT('lang.lesson.passedBefore', { best: Math.round((checks[c]?.checks?.[nid]?.best ?? 1) * 100) })),
      }));
      const actions: RunAction[] = [];
      if (more)
        actions.push({
          label: '▶ ' + rt.LT('lang.step.continue', { step: B.stepTitle(more) }),
          primary: true,
          cls: 'lx-continue',
          step: more,
          run: () => {
            lesson(nid, langs);
          },
        });
      else if (nextL) actions.push(nextL);
      actions.push(
        {
          label: rt.LT('lang.lesson.back'),
          primary: !more && !nextL,
          run: () => {
            rt.go('#/lesson/' + nid);
          },
        },
        {
          label: rt.LT('lang.home.map'),
          primary: false,
          run: () => {
            rt.go('#/');
          },
        },
      );
      const result: RunResult = {
        checked: Object.keys(results).length > 0,
        introduced: stats.introduced,
        right: stats.right,
        wrong: stats.wrong,
        rows,
        moreWaiting: langs.some(c => B.toIntroduce(c, nid, rt.N.known(C(), L(), c)).length > 0),
        newWords: rt.newWordsList(),
        actions,
      };
      return { t: 'end', lesson: result, summary: null };
    };
    start(run);
  };

  /* ---------- practice blocks: items of one or more functions, every answer recorded (practiceFunction) ---------- */
  const practice = (
    items0: readonly object[],
    o: { readonly title: string; readonly back?: string; readonly again?: (() => void) | null },
  ): void => {
    const back = o.back ?? '#/',
      again = o.again ?? null;
    const queue: { it: LegacyItem; retry?: boolean }[] = (items0 as LegacyItem[]).map(it => ({ it })),
      byFn: Record<string, { c: number; n: number; lang: string; fn: string }> = {},
      retried = new Set<string>();
    let total = queue.length,
      i = 0,
      a: { it: LegacyItem; retry?: boolean } | null = null;
    const day = rt.today();
    const run: LangRun = {
      kind: 'practice',
      node: null,
      title: o.title,
      progress: () => (i / Math.max(total, 1)) * 100,
      next(): RunStep {
        a = queue.shift() ?? null;
        if (!a) return finish();
        i++;
        rt.UI.current = { kind: 'item', it: a.it };
        const inf = rt.info(a.it.lang);
        return {
          t: 'ex',
          which: `${inf.flag} ${inf.name} · ${fnTitle(a.it.fn)}` + (a.retry ? ' · ' + rt.LT('lang.sess.onceMore') : ''),
          model: itemModel(a.it),
          data: {},
        };
      },
      answer(ok: boolean): 'next' | 'wait' {
        const x = a;
        if (!x) return 'next';
        const it = x.it;
        if (it.fn) {
          rt.N.practiceFunction(C(), L(), it.lang, it.fn, ok ? 1 : 0, 1, day);
          const R = (byFn[it.lang + '|' + it.fn] ??= { c: 0, n: 0, lang: it.lang, fn: it.fn });
          R.n++;
          if (ok) R.c++;
        }
        rt.save();
        const key = JSON.stringify([it.kind, it.lex, it.sentence, it.prompt]);
        if (!ok && !x.retry && !retried.has(key)) {
          retried.add(key);
          queue.splice(Math.min(3, queue.length), 0, { it, retry: true });
          total++;
        }
        return 'wait';
      },
      stop() {
        rt.save(true);
        rt.go(back);
      },
    };
    const finish = (): RunStep => {
      rt.save(true);
      rt.UI.current = null;
      const summary: RunSummary = {
        cls: 'lx-result lx-practicedone',
        title: '📐 ' + rt.LT('lang.glane.done'),
        text: null,
        rows: Object.values(byFn).map(R => ({
          fn: R.fn,
          lang: R.lang,
          text: `${rt.info(R.lang).flag} ${fnTitle(R.fn)}: ${rt.LNUM(R.c)}/${rt.LNUM(R.n)} — ${fnState(rt.N.functionState(C(), L(), R.lang, R.fn))}`,
        })),
        newWords: rt.newWordsList(),
        actions: [
          ...(again ? [{ label: '↻ ' + rt.LT('lang.drill.again'), primary: true, run: again }] : []),
          {
            label: rt.LT('lang.card.back'),
            primary: false,
            run: () => {
              rt.go(back);
            },
          },
        ],
      };
      return { t: 'end', lesson: null, summary };
    };
    start(run);
  };
  const practiseFn = (c: string, fid: string): void => {
    const items = rt.N.exercises(C(), L(), c, fid, { auto: true, max: 10 });
    if (!items.length) {
      toast(document, rt.LT('lang.glane.nothing'));
      return;
    }
    practice(items, {
      title: `${rt.info(c).flag} ${fnTitle(fid)}`,
      back: rt.innerHash() || '#/',
      again: () => {
        practiseFn(c, fid);
      },
    });
  };
  const practiseMixed = (c: string): void => {
    const fids = rt.N.grammarLane(C(), L(), c)
      .filter(x => x.state !== 'mastered' && ['ready', 'thin'].includes(x.feasibility.state))
      .map(x => x.fn);
    const items = rt.N.practiceBlock(C(), L(), c, rt.shuffle(fids).slice(0, 6), { max: 12 });
    if (!items.length) {
      toast(document, rt.LT('lang.glane.nothing'));
      return;
    }
    practice(items, {
      title: `${rt.info(c).flag} 📐 ` + rt.LT('lang.glane.mixedTitle'),
      back: rt.innerHash() || '#/',
      again: () => {
        practiseMixed(c);
      },
    });
  };

  return {
    port: {
      current: () => current,
      session,
      lesson,
      practice,
      practiseFn,
      practiseMixed,
      grammarItems,
    },
    nextLesson,
  };
}

/** Reports an error the run can go on without (NoemaCore.errors, else the console). */
function NoemaCoreReport(e: unknown, where: string): void {
  const core = (globalThis as { NoemaCore?: { errors?: { report(e: unknown, o: object): void } } }).NoemaCore;
  if (core?.errors) core.errors.report(e, { where, severity: 'warning' });
  else console.warn(where, e);
}
