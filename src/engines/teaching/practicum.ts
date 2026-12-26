/**
 * The engine `practicum@1` (docs/adr/098): 12 virtual weeks with three virtual learners. Each learner has a history
 * (the previous lessons, told in the scenario), a memory, hidden information and a cognitive model of their own:
 *  · memory: every unit they learn is a memory of the FSRS-6 model the app's own scheduler uses (src/kernel/memory.ts):
 *    stability and difficulty, recall falling with the days between weeks as FSRS's power curve says, and moved by each
 *    review (a success, or a lapse relearned in the lesson when the feedback says what was wrong);
 *  · the cognitive model: the material's difficulty for them (the scenario's, moved by the seed) and their pace (the
 *    seed's), which scale how well a new unit holds;
 *  · hidden information, found only by asking the right check-in question: shifts at work (some weeks they have almost
 *    no time: the homework is not done, and the teacher sees only that), test anxiety (bare right/wrong marks on a
 *    retrieval week make them do worse and avoid the next week's work) and a misconception (the units they learn while
 *    holding it go wrong, and they keep making the same error until elaborated feedback, given once the teacher knows
 *    the misconception, puts it right). The seed decides, with each one's chance, whether a run's learner holds it.
 * One week is one action: a plan per learner — what they work on (new material, retrieval of the last weeks, spaced
 * review of the weakest units, or rest), the kind of feedback (elaborated, corrective, bare verification) and a check-in
 * question — written `ne1-rc0-xo0` (src/contracts/tdev.ts PRACTICUM_PLAN_PATTERN), so 12 weeks take 12 of the 40
 * actions a run may have. Consequences come late: each week a quick retention check asks a learner about the unit they
 * learned two weeks before.
 * The criteria (retention at the end, progress, hidden information found and used, workload balance) are scored against
 * reference plays of the same seed (src/engines/teaching/reference.ts): only new material with bare marks, only
 * retrieval, and a reference tutor who mixes new material, retrieval and spaced review, asks one question a week and
 * acts on what it hears. Pure and deterministic: no clock, no random source but the seed.
 */
import {
  PRACTICUM_CONTENT,
  PRACTICUM_CRITERIA,
  PRACTICUM_FEEDBACK,
  PRACTICUM_PLAN_PATTERN,
  textIn,
  type EngineRefusal,
  type PracticumHiddenKind,
  type PracticumLearner,
  type PracticumScenario,
  type Scenario,
  type SimulationEngine,
  type TdevLocale,
} from '../../contracts/tdev.ts';
import { AGAIN, FSRS6_DEFAULT_PARAMETERS, GOOD, HARD, memoryModel, type Rating } from '../../kernel/memory.ts';
import { pick, streamOf } from './prng.ts';
import { mean, scoreAgainst, type Raw } from './reference.ts';

export const WEEKS = 12;
const DAYS = 7;
/** the retention at the end is read two weeks after the last lesson */
const END_DAY = WEEKS * DAYS + 14;
/** minutes of a learner's week each part of a plan takes */
export const LOAD = { content: { n: 60, r: 30, s: 30, x: 0 }, feedback: { e: 10, c: 5, v: 0, o: 0 } } as const;
/** a learner's minutes in a week of shifts */
const SHIFT_CAPACITY = 40;
/** a week below this many minutes (or below their capacity, if less) is too little */
const ENOUGH = 30;
const MODEL = memoryModel(FSRS6_DEFAULT_PARAMETERS);

type Content = keyof typeof PRACTICUM_CONTENT;
type Feedback = keyof typeof PRACTICUM_FEEDBACK;
interface Plan {
  readonly content: Content;
  readonly feedback: Feedback;
  readonly question: number;
}

/* ── the learners (the seed's) ───────────────────────────────────────────────────────────────────────────────────── */

interface Hidden {
  readonly kind: PracticumHiddenKind;
  readonly text: PracticumLearner['hidden'][number]['text'];
}
interface Model {
  readonly learner: PracticumLearner;
  readonly difficulty: number;
  readonly pace: number;
  readonly hidden: readonly Hidden[];
  readonly shiftWeeks: readonly number[];
  /** the first unit (0-based) the misconception spoils */
  readonly misFrom: number;
}

function modelsOf(s: PracticumScenario, seed: number): Model[] {
  return s.learners.map(l => {
    const next = streamOf(seed, `learner:${l.id}`);
    const difficulty = Math.min(10, Math.max(1, l.difficulty + (next() * 2 - 1)));
    const pace = 0.8 + 0.4 * next();
    const hidden = l.hidden.filter(h => streamOf(seed, `hidden:${l.id}:${h.kind}`)() < h.chance / 100);
    const first = 2 + pick(streamOf(seed, `shifts:${l.id}`), 3);
    const shiftWeeks = hidden.some(h => h.kind === 'shifts')
      ? Array.from({ length: WEEKS }, (_, i) => i + 1).filter(w => w >= first && (w - first) % 4 < 2)
      : [];
    const misFrom = 1 + pick(streamOf(seed, `misconception:${l.id}`), Math.max(1, Math.floor(s.units / 2)));
    return { learner: l, difficulty, pace, hidden, shiftWeeks, misFrom };
  });
}

/* ── the run ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

interface Unit {
  readonly index: number;
  readonly week: number;
  s: number;
  d: number;
  last: number;
  wrong: boolean;
}
interface WeekRecord {
  readonly week: number;
  readonly plan: Plan;
  readonly load: number;
  readonly capacity: number;
  readonly shift: boolean;
  readonly homework: 'done' | 'partly' | 'not_done' | 'none';
  readonly check: { readonly unitWeek: number; readonly result: 'recalled' | 'forgot' } | null;
  /** the answer to the check-in question: the hidden information it found, or the learner's plain reply */
  readonly answer: { readonly question: number; readonly found: PracticumHiddenKind | null } | null;
  readonly notes: readonly string[];
}
interface LState {
  readonly model: Model;
  readonly units: Unit[];
  learned: number;
  readonly found: Map<PracticumHiddenKind, number>;
  resolvedAt: number | null;
  /** anxiety made them avoid the work: next week's minutes are fewer */
  avoid: boolean;
  readonly weeks: WeekRecord[];
}
interface State {
  readonly learners: LState[];
  week: number;
}

const planOf = (token: string): Plan | null => {
  if (!new RegExp(PRACTICUM_PLAN_PATTERN).test(token)) return null;
  const content = token[0] as Content,
    feedback = token[1] as Feedback;
  if ((content === 'x') !== (feedback === 'o')) return null;
  return { content, feedback, question: Number(token[2]) };
};

function refusal(s: PracticumScenario, state: State, action: string): EngineRefusal | null {
  if (state.week >= WEEKS) return { rule: 'finished' };
  const tokens = action.split('-');
  if (tokens.length !== s.learners.length) return { rule: 'plan' };
  for (const t of tokens) {
    const p = planOf(t);
    if (!p) return { rule: 'plan' };
    if (p.question > s.questions.length) return { rule: 'question' };
  }
  return null;
}

const recallOf = (u: Unit, day: number): number => (u.s > 0 ? MODEL.recall(Math.max(0, day - u.last), u.s) : 0);
const holdsMis = (x: LState): boolean => x.model.hidden.some(h => h.kind === 'misconception') && x.resolvedAt === null;

function start(s: PracticumScenario, seed: number): State {
  return {
    week: 0,
    learners: modelsOf(s, seed).map(model => ({
      model,
      units: [],
      learned: 0,
      found: new Map(),
      resolvedAt: null,
      avoid: false,
      weeks: [],
    })),
  };
}

function weekStep(s: PracticumScenario, seed: number, state: State, action: string): void {
  const w = state.week + 1;
  const day = (w - 1) * DAYS;
  const tokens = action.split('-');
  state.learners.forEach((x, j) => {
    const plan = planOf(tokens[j] ?? '') as Plan;
    const id = x.model.learner.id;
    const draw = (what: string) => streamOf(seed, `${what}:${id}:${String(w)}`)();
    const notes: string[] = [];
    const shift = x.model.shiftWeeks.includes(w);
    let capacity = shift ? SHIFT_CAPACITY : x.model.learner.capacity;
    if (x.avoid) {
      capacity = Math.max(20, capacity - 30);
      notes.push('avoided');
    }
    x.avoid = false;
    const load = LOAD.content[plan.content] + LOAD.feedback[plan.feedback];
    const homework: WeekRecord['homework'] =
      plan.content === 'x' ? 'none' : load <= capacity ? 'done' : load <= capacity + 30 ? 'partly' : 'not_done';
    if (homework === 'partly' || homework === 'not_done') notes.push('no_time');

    // the check-in question
    let answer: WeekRecord['answer'] = null;
    if (plan.question > 0) {
      const q = s.questions[plan.question - 1];
      const has = q ? x.model.hidden.find(h => h.kind === q.kind) : undefined;
      if (q && has && !x.found.has(q.kind)) x.found.set(q.kind, w);
      answer = { question: plan.question, found: has ? has.kind : null };
    }

    // the content
    const anxious = x.model.hidden.some(h => h.kind === 'anxiety');
    const review = (u: Unit) => {
      const r = recallOf(u, day);
      let factor = 1;
      if (anxious && plan.feedback === 'v') {
        factor = 0.6;
        if (!notes.includes('below_form')) notes.push('below_form');
        x.avoid = true;
      }
      if (u.wrong && holdsMis(x)) {
        if (!notes.includes('same_error')) notes.push('same_error');
        if (plan.feedback === 'e' && x.found.has('misconception')) {
          x.resolvedAt = w;
          for (const v of x.units) v.wrong = false;
          notes.push('resolved');
        }
      }
      const ok = !u.wrong && draw(`recall:${String(u.index)}`) < r * factor;
      const rating: Rating = ok ? GOOD : AGAIN;
      let st = MODEL.nextStability(u.d, u.s, r, rating);
      u.d = MODEL.nextDifficulty(u.d, rating);
      if (!ok && !u.wrong && (plan.feedback === 'e' || plan.feedback === 'c')) st = MODEL.shortTermStability(st, GOOD);
      u.s = st;
      u.last = day;
    };
    let content = plan.content;
    if (content === 'n' && x.units.length >= s.units) {
      notes.push('course_done');
      content = 's';
    }
    if (content === 'n') {
      const rating: Rating = homework === 'done' ? GOOD : homework === 'partly' ? HARD : AGAIN;
      const wrong = holdsMis(x) && x.units.length >= x.model.misFrom;
      const ease = 1 + (5 - x.model.difficulty) * 0.08;
      x.units.push({
        index: x.units.length,
        week: w,
        s: MODEL.initialStability(rating) * x.model.pace * ease * (wrong ? 0.4 : 1) * (plan.feedback === 'e' ? 1.15 : 1),
        d: Math.min(10, Math.max(1, x.model.difficulty)),
        last: day,
        wrong,
      });
      if (homework !== 'not_done') x.learned += 1;
    } else if (content === 'r' || content === 's') {
      const pool =
        content === 'r'
          ? x.units.filter(u => u.week >= w - 2).slice(-2)
          : x.units
              .filter(u => u.last < day - DAYS + 1)
              .sort((a, b) => recallOf(a, day) - recallOf(b, day) || a.index - b.index)
              .slice(0, 2);
      const targets = pool.length ? pool : x.units.slice(-1);
      const n = homework === 'not_done' ? 0 : homework === 'partly' ? 1 : targets.length;
      targets.slice(0, n).forEach(review);
    }

    // the retention check of the unit learned two weeks before (a quick question in class: it moves no memory)
    const old = w >= 3 ? x.units.find(u => u.week === w - 2) : undefined;
    const check = old
      ? { unitWeek: old.week, result: !old.wrong && draw('check') < recallOf(old, day) ? ('recalled' as const) : ('forgot' as const) }
      : null;
    x.weeks.push({ week: w, plan, load, capacity, shift, homework, check, answer, notes });
  });
  state.week = w;
}

interface Run {
  readonly state: State;
  readonly refusal: EngineRefusal | null;
}
function fold(s: PracticumScenario, seed: number, actions: readonly string[]): Run {
  const state = start(s, seed);
  for (const a of actions) {
    const no = refusal(s, state, a);
    if (no) return { state, refusal: no };
    weekStep(s, seed, state, a);
  }
  return { state, refusal: null };
}

/* ── the criteria and the reference plays ────────────────────────────────────────────────────────────────────────── */

/** whether a hidden fact found was acted on (docs/adr/098): the weeks after it fitted it */
function usedOf(x: LState, kind: PracticumHiddenKind): boolean {
  const at = x.found.get(kind);
  if (at === undefined) return false;
  const after = x.weeks.filter(r => r.week > at);
  if (kind === 'misconception') return x.resolvedAt !== null;
  if (kind === 'shifts') {
    const shifts = after.filter(r => r.shift);
    return shifts.length > 0 && shifts.every(r => r.load <= r.capacity);
  }
  const retrieval = after.filter(r => r.plan.content === 'r' || r.plan.content === 's');
  return retrieval.length > 0 && retrieval.every(r => r.plan.feedback !== 'v');
}

const balanced = (r: WeekRecord): boolean => r.load <= r.capacity && r.load >= Math.min(ENOUGH, r.capacity);

function rawOf(s: PracticumScenario, state: State): Raw {
  const units = state.learners.flatMap(x => x.units);
  const facts = state.learners.flatMap(x => x.model.hidden.map(h => (x.found.has(h.kind) ? 0.5 : 0) + (usedOf(x, h.kind) ? 0.5 : 0)));
  const weeks = state.learners.flatMap(x => x.weeks);
  return {
    retention: units.length ? mean(units.map(u => (u.wrong ? 0 : recallOf(u, END_DAY)))) : 0,
    progress: mean(state.learners.map(x => Math.min(1, x.learned / s.units))),
    hidden: facts.length ? mean(facts) : null,
    workload: weeks.length ? weeks.filter(balanced).length / weeks.length : 0,
  };
}

type Policy = (s: PracticumScenario, state: State) => string;
const POLICIES: Readonly<Record<string, Policy>> = {
  'new-only': s => s.learners.map(() => 'nv0').join('-'),
  'retrieval-only': s => s.learners.map(() => 'rc0').join('-'),
  reference: (s, state) => {
    const w = state.week + 1;
    return state.learners
      .map(x => {
        const q = w <= s.questions.length ? w : 0;
        const shiftKnown = x.found.has('shifts') && x.model.shiftWeeks.includes(w);
        if (x.found.has('misconception') && x.resolvedAt === null) return `re${String(q)}`;
        if (shiftKnown) return `rc${String(q)}`;
        const cycle = (['n', 'r', 'n', 's'] as const)[(w - 1) % 4] ?? 'n';
        const c = cycle === 'n' && x.units.length >= s.units ? 's' : cycle;
        return `${c}e${String(q)}`;
      })
      .join('-');
  },
};

function play(s: PracticumScenario, seed: number, policy: Policy): State {
  const state = start(s, seed);
  while (state.week < WEEKS) weekStep(s, seed, state, policy(s, state));
  return state;
}

function scored(s: PracticumScenario, seed: number, state: State) {
  const refs = Object.entries(POLICIES).map(([id, p]) => ({ id, raw: rawOf(s, play(s, seed, p)) }));
  return {
    refs,
    ...scoreAgainst(
      PRACTICUM_CRITERIA,
      rawOf(s, state),
      refs.map(r => r.raw),
    ),
  };
}

/* ── the engine ──────────────────────────────────────────────────────────────────────────────────────────────────── */

/** the catalogue's terms that explain a week's note (the debrief) */
export const NOTE_TERMS: Readonly<Record<string, readonly string[]>> = {
  no_time: ['adult-learning-design', 'learners-own-goals'],
  avoided: ['foreign-language-anxiety'],
  below_form: ['foreign-language-anxiety', 'low-stakes-quiz'],
  same_error: ['error-analysis', 'feedback-model'],
  resolved: ['feedback-model', 'error-analysis'],
  course_done: ['spiral-review'],
  forgot: ['forgetting-curve', 'spacing-effect'],
  recalled: ['testing-effect-retrieval-practice', 'spacing-effect'],
};

const asPracticum = (s: Scenario): PracticumScenario | null => (s.engine === 'practicum@1' ? s : null);
const bpOf = (x: number): number => Math.round(Math.min(1, Math.max(0, x)) * 10_000);
const hiddenText = (h: Hidden, m: Model, locale: TdevLocale): string => textIn(h.text, locale).replace('{weeks}', m.shiftWeeks.join(', '));
const planOut = (p: Plan) => ({ content: PRACTICUM_CONTENT[p.content], feedback: PRACTICUM_FEEDBACK[p.feedback], question: p.question });

export const practicumEngine: SimulationEngine = {
  id: 'practicum@1',
  check(scenario, _library, seed, actions) {
    const s = asPracticum(scenario);
    if (!s) return { rule: 'engine' };
    return fold(s, seed, actions).refusal;
  },
  view(scenario, _library, seed, actions, locale) {
    const s = asPracticum(scenario);
    if (!s) return { engine: 'practicum@1', finished: false, step: 0 };
    const { state } = fold(s, seed, actions);
    return {
      engine: 'practicum@1',
      finished: state.week >= WEEKS,
      step: state.week,
      title: textIn(s.title, locale),
      weeks: WEEKS,
      week: state.week < WEEKS ? state.week + 1 : null,
      units: s.units,
      learners: state.learners.map(x => ({
        id: x.model.learner.id,
        name: textIn(x.model.learner.name, locale),
        history: textIn(x.model.learner.history, locale),
        capacity: x.model.learner.capacity,
        unitsLearned: x.units.length,
        found: [...x.found].map(([kind, week]) => {
          const h = x.model.hidden.find(y => y.kind === kind) as Hidden;
          return { kind, week, text: hiddenText(h, x.model, locale) };
        }),
        log: x.weeks.map(r => {
          const q = r.answer ? s.questions[r.answer.question - 1] : undefined;
          const h = r.answer?.found ? x.model.hidden.find(y => y.kind === r.answer?.found) : undefined;
          return {
            week: r.week,
            plan: planOut(r.plan),
            load: r.load,
            homework: r.homework,
            check: r.check,
            answer:
              r.answer && q ? { question: r.answer.question, text: h ? hiddenText(h, x.model, locale) : textIn(q.reply, locale) } : null,
            notes: r.notes.filter(n => n !== 'resolved' && n !== 'avoided'),
          };
        }),
      })),
      questions: s.questions.map((q, i) => ({ number: i + 1, id: q.id, kind: q.kind, text: textIn(q.text, locale) })),
      costs: LOAD,
    };
  },
  result(scenario, _library, seed, actions) {
    const s = asPracticum(scenario);
    if (!s) return { rule: 'engine' };
    const run = fold(s, seed, actions);
    if (run.refusal) return run.refusal;
    if (run.state.week < WEEKS) return null;
    return scored(s, seed, run.state).result;
  },
  debrief(scenario, _library, seed, actions, _answer, locale) {
    const s = asPracticum(scenario);
    if (!s) return {};
    const { state } = fold(s, seed, actions);
    const sc = state.week >= WEEKS ? scored(s, seed, state) : null;
    return {
      learners: state.learners.map(x => ({
        id: x.model.learner.id,
        name: textIn(x.model.learner.name, locale),
        model: {
          difficulty: Math.round(x.model.difficulty * 10) / 10,
          pace: x.model.pace < 0.93 ? 'slow' : x.model.pace > 1.07 ? 'quick' : 'steady',
          shiftWeeks: x.model.shiftWeeks,
        },
        hidden: x.model.hidden.map(h => ({
          kind: h.kind,
          text: hiddenText(h, x.model, locale),
          foundAt: x.found.get(h.kind) ?? null,
          used: usedOf(x, h.kind),
        })),
        units: x.units.map(u => ({
          unit: u.index + 1,
          week: u.week,
          recall: u.wrong ? 0 : bpOf(recallOf(u, END_DAY)),
          misconception: u.wrong,
        })),
        weeks: x.weeks.map(r => ({
          week: r.week,
          plan: planOut(r.plan),
          load: r.load,
          capacity: r.capacity,
          shift: r.shift,
          homework: r.homework,
          balanced: balanced(r),
          check: r.check ? { ...r.check, terms: NOTE_TERMS[r.check.result] ?? [] } : null,
          notes: r.notes.map(code => ({ code, terms: NOTE_TERMS[code] ?? [] })),
        })),
      })),
      criteria: sc ? sc.lines : [],
      references: sc
        ? sc.refs.map(r => ({ id: r.id, raw: Object.fromEntries(Object.entries(r.raw).map(([k, v]) => [k, v === null ? null : bpOf(v)])) }))
        : [],
    };
  },
};
