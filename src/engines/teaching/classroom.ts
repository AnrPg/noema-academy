/**
 * The engine `classroom@1` (docs/adr/092): a virtual class of 20–25 learners at tables of four. The seed picks the
 * class's size and each learner's hidden traits — prior knowledge, pace, attention, shyness, a misconception of the
 * scenario's library or none, a need (reading support, focus) and whether they chat with the neighbour they sit with.
 * A lesson is played in segments (6–10); at each the teacher picks one move of the scenario's menu, some aimed at a
 * learner (`cold-call--s07`) or a table (`proximity--t3`). The engine knows what each kind of move does:
 *  · learning grows for the learners on task, by the move, the learner's pace and how the task fits them (too hard
 *    without support, or done early with nothing more to do);
 *  · off-task behaviour builds up and spreads: a learner drifts more easily when their chatting neighbour or their
 *    tablemates are off task and when the room is loud; the noise follows the learners off task and the moves;
 *  · a misconception is invisible until a check makes it visible (mini-whiteboards, a cold call): only a visible one can
 *    be taught again on purpose; one never surfaced shows at the exit ticket, at the end, too late (a delayed effect);
 *  · participation counts who took a visible part (answered, showed an answer, spoke in a pair or a group with roles).
 * A management move (proximity, a quiet signal, a public reprimand, a reset routine) is made while the class goes on
 * with the activity it had.
 *
 * The view shows the room as a teacher sees it — on or off task, hands up, answers on the whiteboards when a check was
 * done, the noise — and never a hidden trait; the debrief reveals them and explains each segment's effects with the
 * pedagogy catalogue's terms. The criteria (learning, time on task, fairness of participation, climate) are scored
 * against reference plays of the same seed (src/engines/teaching/reference.ts): a lecture (whole-class explanation every
 * segment), free group work every segment, and a reference teacher who reads the room as the view shows it.
 * Pure and deterministic: every draw comes from a stream of the seed named by its segment and seat; no clock.
 */
import {
  CLASSROOM_CRITERIA,
  CLASSROOM_TARGETS,
  TARGET_SEPARATOR,
  textIn,
  type ClassroomMove,
  type ClassroomMoveKind,
  type ClassroomScenario,
  type EngineRefusal,
  type Scenario,
  type SimulationEngine,
  type TdevLocale,
} from '../../contracts/tdev.ts';
import { pick, streamOf } from './prng.ts';
import { evenness, mean, scoreAgainst, type Raw } from './reference.ts';

/* ── the class (the seed's) ──────────────────────────────────────────────────────────────────────────────────────── */

interface Learner {
  readonly seat: string;
  readonly table: string;
  /** the seat they share a pair with (think–pair–share) */
  readonly pair: string | null;
  readonly prior: number;
  readonly pace: number;
  readonly attention: number;
  readonly shy: boolean;
  readonly misconception: string | null;
  readonly need: { readonly id: string; readonly kind: 'reading' | 'focus' } | null;
  /** the neighbour they chat with (a chatty pair), or none */
  readonly buddy: string | null;
}
interface Room {
  readonly learners: readonly Learner[];
  readonly tables: readonly { readonly id: string; readonly seats: readonly string[] }[];
}

const seatId = (i: number): string => `s${String(i + 1).padStart(2, '0')}`;
const TABLE = 4;

function roomOf(s: ClassroomScenario, seed: number): Room {
  const size = s.size.min + pick(streamOf(seed, 'size'), s.size.max - s.size.min + 1);
  const shareOf = <T extends { readonly share: number }>(list: readonly T[], u: number): T | null => {
    let acc = 0;
    for (const x of list) {
      acc += x.share / 100;
      if (u < acc) return x;
    }
    return null;
  };
  const chatty = new Set<string>();
  for (let i = 0; i + 1 < size; i += 2)
    if (Math.floor(i / TABLE) === Math.floor((i + 1) / TABLE) && streamOf(seed, `pair:${seatId(i)}`)() < s.chatty / 100) {
      chatty.add(seatId(i));
      chatty.add(seatId(i + 1));
    }
  const learners: Learner[] = [];
  for (let i = 0; i < size; i++) {
    const seat = seatId(i);
    const next = streamOf(seed, `learner:${seat}`);
    const prior = s.spread === 'mixed' ? 0.08 + 0.72 * next() : 0.35 + 0.2 * next();
    const pace = 0.7 + 0.6 * next();
    const attention = 0.55 + 0.4 * next();
    const shy = next() < 0.25;
    const mis = shareOf(s.misconceptions, next());
    const need = shareOf(s.needs, next());
    const partner = i % 2 === 0 ? i + 1 : i - 1;
    const pair = partner < size && Math.floor(partner / TABLE) === Math.floor(i / TABLE) ? seatId(partner) : null;
    learners.push({
      seat,
      table: `t${String(Math.floor(i / TABLE) + 1)}`,
      pair,
      prior,
      pace,
      attention,
      shy,
      misconception: mis ? mis.id : null,
      need: need ? { id: need.id, kind: need.kind } : null,
      buddy: pair && chatty.has(seat) ? pair : null,
    });
  }
  const tables = [...new Set(learners.map(l => l.table))].map(id => ({ id, seats: learners.filter(l => l.table === id).map(l => l.seat) }));
  return { learners, tables };
}

/* ── the run (folded from the actions) ───────────────────────────────────────────────────────────────────────────── */

type Answer = { readonly kind: 'right' | 'wrong' | 'unsure' | 'blank'; readonly misconception?: string };
interface LState {
  k: number;
  on: boolean;
  surfacedAt: number | null;
  fixedAt: number | null;
  turns: number;
  shy: boolean;
  hand: boolean;
  /** the answer the teacher saw in the last segment (a check or a cold call), or none */
  answer: Answer | null;
  doneEarly: boolean;
}
export interface Effect {
  readonly code: string;
  readonly n: number;
}
interface SegmentRecord {
  readonly index: number;
  readonly move: ClassroomMove;
  readonly target: string | null;
  readonly onTask: number;
  readonly noise: number;
  readonly climate: number;
  readonly effects: readonly Effect[];
}
interface State {
  readonly room: Room;
  readonly st: Map<string, LState>;
  noise: number;
  climate: number;
  fatigue: number;
  /** the learning activity the class is at (a management move keeps it going) */
  activity: ClassroomMoveKind | null;
  /** the segment of the last whole-class check (mini-whiteboards), or null */
  checkedAt: number | null;
  /** the segment of the last whole-class reteaching, or null */
  reteachAt: number | null;
  readonly records: SegmentRecord[];
}

const MANAGEMENT: ReadonlySet<ClassroomMoveKind> = new Set(['proximity', 'nonverbal', 'reprimand', 'reset']);
const GAIN: Readonly<Record<ClassroomMoveKind, number>> = {
  explain: 0.1,
  'think-pair-share': 0.09,
  'cold-call': 0.03,
  whiteboards: 0.05,
  groups: 0.08,
  'group-roles': 0.1,
  tiered: 0.12,
  individual: 0.08,
  extension: 0.08,
  reteach: 0.06,
  proximity: 0,
  nonverbal: 0,
  reprimand: 0,
  reset: 0,
};
const NOISE: Readonly<Record<ClassroomMoveKind, number>> = {
  explain: -3,
  'think-pair-share': 8,
  'cold-call': -2,
  whiteboards: 3,
  groups: 15,
  'group-roles': 7,
  tiered: 1,
  individual: -3,
  extension: -3,
  reteach: -2,
  proximity: 0,
  nonverbal: 0,
  reprimand: 0,
  reset: 0,
};
const TEACHER_LED: ReadonlySet<ClassroomMoveKind> = new Set(['explain', 'reteach', 'cold-call']);
/** the effects a teacher sees as they happen (the others show in the debrief only) */
const VISIBLE: ReadonlySet<string> = new Set([
  'disturbance',
  'back_on_task',
  'answers_shown',
  'drifted',
  'noise_up',
  'noise_down',
  'done_early',
  'too_noisy_to_work',
  'same_voices',
]);
/** the catalogue's terms that explain an effect (the debrief) */
export const EFFECT_TERMS: Readonly<Record<string, readonly string[]>> = {
  surfaced: ['assessment-for-learning'],
  answers_shown: ['assessment-for-learning'],
  fixed: ['error-analysis', 'feedback-model'],
  spread: ['collaborative-cooperative-learning'],
  done_early: ['optimal-challenge', 'differentiated-instruction'],
  too_hard: ['scaffolding', 'zone-of-proximal-development'],
  levels_unknown: ['differentiated-instruction', 'diagnostic-test'],
  same_voices: ['teacher-fronted-whole-class', 'wait-time'],
  fatigue: ['limited-attentional-capacity', 'brain-break'],
  too_noisy_to_work: ['group-work'],
  climate_down: ['error-friendly-climate'],
  hidden_until_exit: ['exit-ticket', 'assessment-for-learning'],
};

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

function start(s: ClassroomScenario, seed: number): State {
  const room = roomOf(s, seed);
  const st = new Map<string, LState>();
  for (const l of room.learners)
    st.set(l.seat, {
      k: l.prior,
      on: streamOf(seed, `start:${l.seat}`)() < l.attention + 0.25,
      surfacedAt: null,
      fixedAt: null,
      turns: 0,
      shy: l.shy,
      hand: false,
      answer: null,
      doneEarly: false,
    });
  return { room, st, noise: 20, climate: 60, fatigue: 0, activity: null, checkedAt: null, reteachAt: null, records: [] };
}

const parse = (a: string): { move: string; target: string | null } => {
  const i = a.indexOf(TARGET_SEPARATOR);
  return i < 0 ? { move: a, target: null } : { move: a.slice(0, i), target: a.slice(i + TARGET_SEPARATOR.length) };
};

/** whether an action may be taken now (null) or why not */
function refusal(s: ClassroomScenario, state: State, action: string): EngineRefusal | null {
  if (state.records.length >= s.segments.length) return { rule: 'finished' };
  const { move, target } = parse(action);
  const m = s.moves.find(x => x.id === move);
  if (!m) return { rule: 'unknown_option' };
  const wants = CLASSROOM_TARGETS[m.kind];
  if (wants === 'none') return target === null ? null : { rule: 'target' };
  if (target === null) return { rule: 'target' };
  if (wants === 'learner' && !state.st.has(target)) return { rule: 'target' };
  if (wants === 'table' && !state.room.tables.some(t => t.id === target)) return { rule: 'target' };
  return null;
}

const holds = (l: Learner, x: LState): boolean => l.misconception !== null && x.fixedAt === null;
const answerOf = (l: Learner, x: LState): Answer =>
  !x.on
    ? { kind: 'blank' }
    : holds(l, x) && l.misconception
      ? { kind: 'wrong', misconception: l.misconception }
      : x.k >= 0.55
        ? { kind: 'right' }
        : { kind: 'unsure' };

/** one segment: the move, its effects, the drift and the noise */
function step(s: ClassroomScenario, seed: number, state: State, action: string): void {
  const i = state.records.length;
  const seg = s.segments[i];
  const { move, target } = parse(action);
  const m = s.moves.find(x => x.id === move);
  if (!seg || !m) return;
  const draw = (what: string, seat: string): number => streamOf(seed, `${what}:${String(i)}:${seat}`)();
  const effects = new Map<string, number>();
  const tell = (code: string, n = 1) => {
    if (n > 0) effects.set(code, (effects.get(code) ?? 0) + n);
  };
  const L = state.room.learners;
  const S = (l: Learner): LState => state.st.get(l.seat) as LState;
  for (const l of L) {
    S(l).answer = null;
    S(l).doneEarly = false;
  }
  const noiseBefore = state.noise;
  if (seg.disturbance > 0) {
    state.noise = clamp(state.noise + seg.disturbance, 0, 100);
    tell('disturbance');
  }

  // a management move first; the class goes on with its activity meanwhile
  const protect = new Map<string, number>();
  let scale = 1;
  let act: ClassroomMoveKind = m.kind;
  if (MANAGEMENT.has(m.kind)) {
    act = state.activity ?? 'individual';
    scale = 0.8;
    if (m.kind === 'proximity') {
      const seats = L.filter(l => l.table === target);
      const back = seats.filter(l => !S(l).on).length;
      for (const l of seats) {
        S(l).on = true;
        protect.set(l.seat, 0.3);
      }
      state.noise = clamp(state.noise - 4 * back, 0, 100);
      tell('back_on_task', back);
    } else if (m.kind === 'nonverbal' || m.kind === 'reprimand') {
      const l = L.find(x => x.seat === target);
      if (l) {
        if (!S(l).on) tell('back_on_task');
        S(l).on = true;
        protect.set(l.seat, m.kind === 'nonverbal' ? 0.3 : 0.5);
        if (m.kind === 'reprimand') {
          S(l).shy = true;
          state.climate -= 6;
          state.noise = clamp(state.noise - 5, 0, 100);
          tell('climate_down');
        }
      }
    } else {
      // a reset routine: everyone stops, looks, starts again; half the segment's time goes on it
      tell('back_on_task', L.filter(l => !S(l).on).length);
      for (const l of L) S(l).on = true;
      state.noise = 10;
      state.fatigue = 0;
      scale = 0.5;
      if (noiseBefore > 50) state.climate += 2;
      else if (noiseBefore < 30) {
        state.climate -= 2;
        tell('wasted_reset');
      }
    }
  } else state.activity = m.kind;
  if (m.kind === 'reteach') state.reteachAt = i;

  const levelsKnown = state.checkedAt !== null && i - state.checkedAt <= 2;
  if (act === 'tiered' && !levelsKnown) tell('levels_unknown');
  const tooLoud = (act === 'groups' || act === 'group-roles') && state.noise > 60;
  if (tooLoud) tell('too_noisy_to_work');
  const demand = seg.demand * 0.25;

  // learning, for the learners on task
  for (const l of L) {
    const x = S(l);
    if (!x.on) continue;
    let g = GAIN[act] * l.pace * scale;
    if (act === 'tiered') g *= levelsKnown ? 1 : 0.65;
    if (tooLoud) g *= 0.5;
    const selfPaced = act === 'individual' || act === 'groups' || act === 'think-pair-share' || act === 'extension';
    if (l.need?.kind === 'reading' && seg.reading && act !== 'tiered' && !TEACHER_LED.has(act) && act !== 'whiteboards') {
      g *= 0.35;
      tell('too_hard');
    } else if (x.k < demand - 0.3 && act !== 'tiered') {
      g *= 0.5;
      tell('too_hard');
    }
    if (selfPaced && x.k > demand + 0.35) {
      if (act === 'extension') g = 0.06 * l.pace * scale;
      else {
        g *= 0.3;
        x.doneEarly = true;
        tell('done_early');
      }
    }
    x.k = clamp(x.k + 1.5 * g * (1 - x.k), 0, 1);
  }
  if (act === 'cold-call' && !MANAGEMENT.has(m.kind)) {
    const l = L.find(y => y.seat === target);
    if (l) {
      const x = S(l);
      if (!x.on) tell('back_on_task');
      x.on = true;
      x.k = clamp(x.k + 0.05 * (1 - x.k), 0, 1);
    }
  }

  // participation and checks (only when the move itself is the activity: a management move adds none)
  const own = !MANAGEMENT.has(m.kind);
  const surface = (l: Learner) => {
    const x = S(l);
    if (holds(l, x) && x.surfacedAt === null) {
      x.surfacedAt = i;
      tell('surfaced');
    }
  };
  const volunteer = () => {
    const hands = L.filter(l => S(l).on && S(l).hand);
    const best = [...hands].sort((a, b) => S(b).k - S(a).k || (a.seat < b.seat ? -1 : 1))[0];
    if (best) {
      S(best).turns += 1;
      tell('same_voices');
    }
  };
  if (own) {
    if (act === 'think-pair-share' || act === 'group-roles' || act === 'whiteboards') for (const l of L) if (S(l).on) S(l).turns += 1;
    if (act === 'explain' || act === 'reteach') volunteer();
    if (act === 'groups')
      for (const t of state.room.tables) {
        const top = L.filter(l => l.table === t.id && S(l).on).sort((a, b) => S(b).k - S(a).k || (a.seat < b.seat ? -1 : 1))[0];
        if (top) S(top).turns += 1;
      }
    if (act === 'groups') tell('same_voices');
    if (act === 'whiteboards') {
      state.checkedAt = i;
      let wrong = 0;
      for (const l of L) {
        const x = S(l);
        x.answer = answerOf(l, x);
        if (x.answer.kind === 'wrong') wrong += 1;
        if (x.on) surface(l);
      }
      tell('answers_shown', Math.max(wrong, 1));
    }
    if (act === 'cold-call') {
      const l = L.find(y => y.seat === target);
      if (l) {
        const x = S(l);
        x.turns += 1;
        x.answer = answerOf(l, x);
        surface(l);
        tell('answers_shown');
        if (x.answer.kind === 'unsure') {
          state.climate -= state.climate < 60 ? 3 : 1;
          tell('climate_down');
        }
      }
    }
    if (act === 'think-pair-share' || act === 'group-roles' || act === 'whiteboards') state.climate += 1;
  }

  // misconceptions put right (a hidden one rarely: nobody knows what to put right)
  let fixed = 0;
  for (const l of L) {
    const x = S(l);
    if (!holds(l, x) || !x.on) continue;
    let p = 0;
    if (act === 'reteach') p = x.surfacedAt !== null ? 0.8 : 0.15;
    else if (act === 'explain') p = 0.1;
    else if (act === 'think-pair-share' && l.pair) {
      const pl = L.find(y => y.seat === l.pair);
      if (pl && !holds(pl, S(pl)) && S(pl).k >= 0.6) p = 0.25;
    } else if (act === 'group-roles' || act === 'groups') {
      if (L.some(y => y.table === l.table && y !== l && !holds(y, S(y)) && S(y).k >= 0.65)) p = act === 'group-roles' ? 0.3 : 0.15;
    } else if (act === 'tiered' && levelsKnown && x.surfacedAt !== null) p = 0.5;
    if (p > 0 && draw('fix', l.seat) < p * scale) {
      x.fixedAt = i;
      fixed += 1;
    }
  }
  tell('fixed', fixed);

  // attention: back on task, then drift (from the same picture of who was off)
  if (TEACHER_LED.has(act) && own) state.fatigue += 1;
  else state.fatigue = Math.max(0, state.fatigue - 1);
  if (state.fatigue >= 3 && (act === 'explain' || act === 'reteach')) tell('fatigue');
  const DRIFT: Readonly<Record<ClassroomMoveKind, number>> = {
    explain: 1 + 0.25 * state.fatigue,
    'think-pair-share': 0.8,
    'cold-call': 0.7,
    whiteboards: 0.6,
    groups: 1.3,
    'group-roles': 0.85,
    tiered: 0.7,
    individual: 1,
    extension: 0.9,
    reteach: 1 + 0.25 * state.fatigue,
    proximity: 1,
    nonverbal: 1,
    reprimand: 1,
    reset: 0.6,
  };
  const off = new Set(L.filter(l => !S(l).on).map(l => l.seat));
  let drifted = 0,
    spread = 0,
    back = 0;
  for (const l of L) {
    const x = S(l);
    if (off.has(l.seat)) {
      const p = l.attention * 0.4 * (state.noise < 50 ? 1 : 0.6) + (act === 'whiteboards' ? 0.3 : 0);
      if (draw('back', l.seat) < p) {
        x.on = true;
        back += 1;
      }
      continue;
    }
    if (!x.on) continue;
    const buddyOff = l.buddy !== null && off.has(l.buddy);
    const mates = L.filter(y => y.table === l.table && y !== l && off.has(y.seat)).length;
    let p = (1 - l.attention) * 0.3 * DRIFT[act] * (1 + state.noise / 80);
    p += (buddyOff ? 0.25 : 0) + 0.04 * mates;
    if (x.doneEarly) p += 0.3;
    if (l.need?.kind === 'focus') p += 0.08;
    if (act === 'think-pair-share' && l.buddy !== null) p += 0.15;
    if (act === 'groups' && l.buddy !== null) p += 0.1;
    p *= protect.get(l.seat) ?? 1;
    if (draw('drift', l.seat) < p) {
      x.on = false;
      drifted += 1;
      if (buddyOff || mates > 0) spread += 1;
    }
  }
  tell('drifted', drifted);
  tell('spread', spread);
  tell('back_on_task', back);

  const offNow = L.filter(l => !S(l).on).length;
  const before = state.noise;
  state.noise = Math.round(clamp(state.noise * 0.7 + (own ? NOISE[act] : 0) + 2 * offNow, 0, 100));
  if (state.noise >= before + 5) tell('noise_up');
  if (state.noise <= before - 5) tell('noise_down');
  if (state.noise > 60) state.climate -= 3;
  else if (state.noise < 30) state.climate += 1;
  state.climate = clamp(state.climate, 0, 100);

  // hands up: those who think they know (a misconception feels like knowing), unless shy
  for (const l of L) {
    const x = S(l);
    x.hand = x.on && !x.shy && (x.k >= 0.55 || holds(l, x)) && draw('hand', l.seat) < 0.8;
  }
  state.records.push({
    index: i,
    move: m,
    target,
    onTask: L.filter(l => S(l).on).length / L.length,
    noise: state.noise,
    climate: state.climate,
    effects: [...effects].map(([code, n]) => ({ code, n })),
  });
}

interface Run {
  readonly state: State;
  readonly refusal: EngineRefusal | null;
}
function fold(s: ClassroomScenario, seed: number, actions: readonly string[]): Run {
  const state = start(s, seed);
  for (const a of actions) {
    const no = refusal(s, state, a);
    if (no) return { state, refusal: no };
    step(s, seed, state, a);
  }
  return { state, refusal: null };
}

/* ── the criteria and the reference plays ────────────────────────────────────────────────────────────────────────── */

const exitRight = (l: Learner, x: LState): boolean => x.k >= 0.6 && !holds(l, x);

function rawOf(state: State): Raw {
  const L = state.room.learners;
  const xs = L.map(l => state.st.get(l.seat) as LState);
  const turns = xs.map(x => x.turns);
  return {
    learning: mean(L.map((l, j) => (holds(l, xs[j] as LState) ? 0 : (xs[j] as LState).k))),
    time_on_task: mean(state.records.map(r => r.onTask)),
    participation: turns.some(t => t > 0) ? 0.5 * (turns.filter(t => t > 0).length / turns.length) + 0.5 * evenness(turns) : 0,
    climate: mean(state.records.map(r => r.climate)) / 100,
  };
}

type Policy = (s: ClassroomScenario, state: State) => string;
const firstOf = (s: ClassroomScenario, kind: ClassroomMoveKind): ClassroomMove | undefined => s.moves.find(m => m.kind === kind);
const untargeted = (s: ClassroomScenario): ClassroomMove =>
  s.moves.find(m => CLASSROOM_TARGETS[m.kind] === 'none') ?? (s.moves[0] as ClassroomMove);

/** the reference plays: a lecture, free group work, and a teacher who reads the room as the view shows it */
const POLICIES: Readonly<Record<string, Policy>> = {
  lecture: s => (firstOf(s, 'explain') ?? untargeted(s)).id,
  groups: s => (firstOf(s, 'groups') ?? firstOf(s, 'group-roles') ?? untargeted(s)).id,
  reference: (s, state) => {
    const i = state.records.length;
    const L = state.room.learners;
    const S = (l: Learner) => state.st.get(l.seat) as LState;
    const has = (k: ClassroomMoveKind) => firstOf(s, k);
    const go = (k: ClassroomMoveKind, target?: string): string | null => {
      const m = has(k);
      return m ? (target ? `${m.id}${TARGET_SEPARATOR}${target}` : m.id) : null;
    };
    const offSeats = L.filter(l => !S(l).on);
    const byTable = state.room.tables.map(t => ({ t: t.id, n: offSeats.filter(l => l.table === t.id).length })).sort((a, b) => b.n - a.n);
    // wrong answers it has seen since it last taught them again (whether one was put right shows only at the next check)
    const seen = L.filter(l => {
      const at = S(l).surfacedAt;
      return at !== null && (state.reteachAt === null || at > state.reteachAt);
    }).length;
    const quiet = [...L].sort((a, b) => S(a).turns - S(b).turns || (a.seat < b.seat ? -1 : 1))[0];
    const checked = state.checkedAt !== null && i - state.checkedAt <= 2;
    // it manages the room only when the room needs it (a loud room, a fifth of the class off task), and teaches otherwise
    const manage = offSeats.length / L.length > 0.2;
    return (
      (state.noise >= 60 ? go('reset') : null) ??
      (manage && (byTable[0]?.n ?? 0) >= 2 ? go('proximity', byTable[0]?.t) : null) ??
      (manage && offSeats[0] ? go('nonverbal', offSeats[0].seat) : null) ??
      (i === 0 ? go('explain') : null) ??
      (seen >= 2 ? go('reteach') : null) ??
      (!checked ? go('whiteboards') : null) ??
      (checked && state.activity !== 'tiered' ? go('tiered') : null) ??
      (i % 2 === 0 && quiet ? go('cold-call', quiet.seat) : null) ??
      (state.noise < 40 ? go('group-roles') : null) ??
      go('think-pair-share') ??
      go('extension') ??
      untargeted(s).id
    );
  },
};

function play(s: ClassroomScenario, seed: number, policy: Policy): State {
  const state = start(s, seed);
  while (state.records.length < s.segments.length) {
    const a = policy(s, state);
    if (refusal(s, state, a)) step(s, seed, state, untargeted(s).id);
    else step(s, seed, state, a);
  }
  return state;
}

function scored(s: ClassroomScenario, seed: number, state: State) {
  const refs = Object.entries(POLICIES).map(([id, p]) => ({ id, raw: rawOf(play(s, seed, p)) }));
  return {
    refs,
    ...scoreAgainst(
      CLASSROOM_CRITERIA,
      rawOf(state),
      refs.map(r => r.raw),
    ),
  };
}

/* ── the engine ──────────────────────────────────────────────────────────────────────────────────────────────────── */

const asClassroom = (s: Scenario): ClassroomScenario | null => (s.engine === 'classroom@1' ? s : null);
const bpOf = (x: number): number => Math.round(clamp(x, 0, 1) * 10_000);
const band = (n: number): 'calm' | 'busy' | 'loud' => (n < 30 ? 'calm' : n < 60 ? 'busy' : 'loud');
const answerText = (s: ClassroomScenario, a: Answer, locale: TdevLocale): string | null =>
  a.kind === 'right'
    ? textIn(s.right, locale)
    : a.kind === 'wrong'
      ? (() => {
          const m = s.misconceptions.find(x => x.id === a.misconception);
          return m ? textIn(m.answer, locale) : null;
        })()
      : null;

export const classroomEngine: SimulationEngine = {
  id: 'classroom@1',
  check(scenario, _library, seed, actions) {
    const s = asClassroom(scenario);
    if (!s) return { rule: 'engine' };
    return fold(s, seed, actions).refusal;
  },
  view(scenario, _library, seed, actions, locale) {
    const s = asClassroom(scenario);
    if (!s) return { engine: 'classroom@1', finished: false, step: 0 };
    const { state } = fold(s, seed, actions);
    const i = state.records.length;
    const seg = s.segments[i];
    const last = state.records[i - 1];
    return {
      engine: 'classroom@1',
      finished: i >= s.segments.length,
      step: i,
      title: textIn(s.title, locale),
      segments: s.segments.length,
      segment: seg ? { index: i, id: seg.id, text: textIn(seg.text, locale), demand: seg.demand, reading: seg.reading } : null,
      noise: { level: state.noise, band: band(state.noise) },
      room: {
        tables: state.room.tables,
        seats: state.room.learners.map(l => {
          const x = state.st.get(l.seat) as LState;
          return {
            id: l.seat,
            table: l.table,
            onTask: x.on,
            hand: x.hand,
            talking: !x.on && l.buddy !== null && !(state.st.get(l.buddy) as LState).on,
            answer: x.answer ? { kind: x.answer.kind, text: answerText(s, x.answer, locale) } : null,
          };
        }),
      },
      moves: s.moves.map(m => ({ id: m.id, kind: m.kind, text: textIn(m.text, locale), target: CLASSROOM_TARGETS[m.kind] })),
      last: last
        ? {
            segment: last.index,
            move: last.move.id,
            target: last.target,
            text: textIn(last.move.text, locale),
            effects: last.effects.filter(e => VISIBLE.has(e.code)),
          }
        : null,
    };
  },
  result(scenario, _library, seed, actions) {
    const s = asClassroom(scenario);
    if (!s) return { rule: 'engine' };
    const run = fold(s, seed, actions);
    if (run.refusal) return run.refusal;
    if (run.state.records.length < s.segments.length) return null;
    return scored(s, seed, run.state).result;
  },
  debrief(scenario, _library, seed, actions, _answer, locale) {
    const s = asClassroom(scenario);
    if (!s) return {};
    const { state } = fold(s, seed, actions);
    const L = state.room.learners;
    const S = (l: Learner) => state.st.get(l.seat) as LState;
    const finished = state.records.length >= s.segments.length;
    const sc = finished ? scored(s, seed, state) : null;
    const hidden = L.filter(l => holds(l, S(l)) && S(l).surfacedAt === null).length;
    return {
      learners: L.map(l => {
        const x = S(l);
        const mis = s.misconceptions.find(m => m.id === l.misconception);
        const need = s.needs.find(n => n.id === l.need?.id);
        return {
          seat: l.seat,
          table: l.table,
          prior: bpOf(l.prior),
          knowledge: bpOf(x.k),
          pace: l.pace < 0.9 ? 'slow' : l.pace > 1.1 ? 'quick' : 'steady',
          attention: l.attention < 0.7 ? 'low' : l.attention > 0.82 ? 'high' : 'mid',
          shy: l.shy,
          misconception: mis ? { id: mis.id, text: textIn(mis.text, locale) } : null,
          need: need ? { id: need.id, kind: need.kind, text: textIn(need.text, locale) } : null,
          buddy: l.buddy,
          turns: x.turns,
          surfacedAt: x.surfacedAt,
          fixedAt: x.fixedAt,
          exit: exitRight(l, x) ? 'right' : 'wrong',
        };
      }),
      segments: state.records.map(r => {
        const seg = s.segments[r.index];
        return {
          index: r.index,
          text: seg ? textIn(seg.text, locale) : '',
          move: {
            id: r.move.id,
            kind: r.move.kind,
            text: textIn(r.move.text, locale),
            why: textIn(r.move.why, locale),
            terms: r.move.terms,
          },
          target: r.target,
          onTask: bpOf(r.onTask),
          noise: r.noise,
          climate: r.climate,
          effects: r.effects.map(e => ({ ...e, terms: EFFECT_TERMS[e.code] ?? [] })),
        };
      }),
      exitTicket: {
        right: L.filter(l => exitRight(l, S(l))).length,
        wrong: L.filter(l => !exitRight(l, S(l))).length,
        hiddenUntilExit: hidden,
        terms: hidden ? EFFECT_TERMS['hidden_until_exit'] : [],
      },
      criteria: sc ? sc.lines : [],
      references: sc
        ? sc.refs.map(r => ({ id: r.id, raw: Object.fromEntries(Object.entries(r.raw).map(([k, v]) => [k, v === null ? null : bpOf(v)])) }))
        : [],
    };
  },
};
