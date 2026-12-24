/**
 * The engine `dialogue@1` (docs/adr/062): a short scenario of a few beats. Each beat opens with a situation in class (the
 * seed picks one of its variants) and offers teaching moves (the seed orders them, so the best is never always first).
 * A move tells what happens next and leads to the next beat. The result scores each of the scenario's criteria from the
 * moves chosen, against the best and the worst move of every beat met: 0 … 10 000. A criterion that no beat met tells
 * apart (every move of them had the same effect on it) was not measured on this path: it has no score in the result
 * and stays out of the total, so it inflates nothing.
 * Pure and deterministic: no clock and no random source but the seed; the state is folded from the seed and the actions every time.
 */
import {
  BP,
  textIn,
  type DialogueBeat,
  type DialogueOption,
  type DialogueScenario,
  type EngineRefusal,
  type Scenario,
  type SimulationEngine,
  type SimulationResult,
} from '../../contracts/tdev.ts';
import { pick, shuffled, streamOf } from './prng.ts';

interface Step {
  readonly beat: DialogueBeat;
  readonly variant: number;
  readonly order: readonly DialogueOption[];
  readonly chosen: DialogueOption | null;
}
interface Run {
  readonly steps: readonly Step[];
  readonly finished: boolean;
  readonly refusal: EngineRefusal | null;
}

const asDialogue = (s: Scenario): DialogueScenario | null => (s.engine === 'dialogue@1' ? s : null);

function stepOf(beat: DialogueBeat, seed: number): Omit<Step, 'chosen'> {
  return {
    beat,
    variant: pick(streamOf(seed, `variant:${beat.id}`), beat.variants.length),
    order: shuffled(streamOf(seed, `order:${beat.id}`), beat.options),
  };
}

/** The run so far: the beats met, the move chosen at each, and whether it is over. */
function fold(s: DialogueScenario, seed: number, actions: readonly string[]): Run {
  const byId = new Map(s.beats.map(b => [b.id, b]));
  const steps: Step[] = [];
  let at: DialogueBeat | null = s.beats[0] ?? null;
  for (const a of actions) {
    if (!at) return { steps, finished: true, refusal: { rule: 'finished' } };
    if (steps.some(x => x.beat.id === at?.id)) return { steps, finished: false, refusal: { rule: 'loop' } };
    const o = at.options.find(x => x.id === a);
    if (!o) return { steps, finished: false, refusal: { rule: 'unknown_option' } };
    steps.push({ ...stepOf(at, seed), chosen: o });
    const i = s.beats.indexOf(at);
    at = o.next === undefined ? (s.beats[i + 1] ?? null) : o.next === null ? null : (byId.get(o.next) ?? null);
  }
  if (at) steps.push({ ...stepOf(at, seed), chosen: null });
  return { steps, finished: at === null, refusal: null };
}

function score(s: DialogueScenario, steps: readonly Step[]): SimulationResult {
  const criteria: Record<string, number> = {};
  const measured: number[] = [];
  for (const c of s.criteria) {
    let got = 0,
      best = 0,
      worst = 0;
    for (const st of steps) {
      if (!st.chosen) continue;
      const e = st.beat.options.map(o => o.effects[c.id] ?? 0);
      got += st.chosen.effects[c.id] ?? 0;
      best += Math.max(...e);
      worst += Math.min(...e);
    }
    // a criterion this path never measured (every move of its beats alike for it) is left out, not reported as full
    // marks: the debrief draws no bar for it (phase-3 review round 2 S2-R2-10)
    if (best === worst) continue;
    const v = Math.round(((got - worst) / (best - worst)) * BP);
    criteria[c.id] = v;
    measured.push(v);
  }
  return { criteria, total: measured.length ? Math.round(measured.reduce((a, b) => a + b, 0) / measured.length) : BP };
}

/** what a move does to all the criteria together */
const sumOf = (s: DialogueScenario, o: DialogueOption): number => s.criteria.reduce((a, c) => a + (o.effects[c.id] ?? 0), 0);
const bestOf = (s: DialogueScenario, beat: DialogueBeat): string[] => {
  const top = Math.max(...beat.options.map(o => sumOf(s, o)));
  return beat.options.filter(o => sumOf(s, o) === top).map(o => o.id);
};
/** a move among the others of its beat: the best, one that helps, or one that does not */
const toneOf = (s: DialogueScenario, beat: DialogueBeat, o: DialogueOption): 'best' | 'good' | 'weak' =>
  bestOf(s, beat).includes(o.id) ? 'best' : sumOf(s, o) > 0 ? 'good' : 'weak';

export const dialogueEngine: SimulationEngine = {
  id: 'dialogue@1',
  check(scenario, _library, seed, actions) {
    const s = asDialogue(scenario);
    if (!s) return { rule: 'engine' };
    return fold(s, seed, actions).refusal;
  },
  view(scenario, _library, seed, actions, locale) {
    const s = asDialogue(scenario);
    if (!s) return { engine: 'dialogue@1', finished: false, step: 0 };
    const run = fold(s, seed, actions);
    const open = run.finished ? null : (run.steps[run.steps.length - 1] ?? null);
    const done = run.steps.filter(x => x.chosen);
    const last = done[done.length - 1];
    return {
      engine: 'dialogue@1',
      finished: run.finished,
      step: done.length,
      title: textIn(s.title, locale),
      beats: s.beats.length,
      situation: open
        ? { beat: open.beat.id, text: textIn((open.beat.variants[open.variant] ?? open.beat.variants[0])?.text ?? s.title, locale) }
        : null,
      options: open ? open.order.map(o => ({ id: o.id, text: textIn(o.text, locale) })) : [],
      last: last?.chosen
        ? {
            beat: last.beat.id,
            option: last.chosen.id,
            text: textIn(last.chosen.text, locale),
            feedback: textIn(last.chosen.feedback, locale),
          }
        : null,
    };
  },
  result(scenario, _library, seed, actions) {
    const s = asDialogue(scenario);
    if (!s) return { rule: 'engine' };
    const run = fold(s, seed, actions);
    if (run.refusal) return run.refusal;
    return run.finished ? score(s, run.steps) : null;
  },
  debrief(scenario, _library, seed, actions, _answer, locale) {
    const s = asDialogue(scenario);
    if (!s) return {};
    const run = fold(s, seed, actions);
    return {
      steps: run.steps
        .filter(x => x.chosen)
        .map(x => ({
          beat: x.beat.id,
          situation: textIn((x.beat.variants[x.variant] ?? x.beat.variants[0])?.text ?? s.title, locale),
          chose: x.chosen
            ? { id: x.chosen.id, text: textIn(x.chosen.text, locale), feedback: textIn(x.chosen.feedback, locale), terms: x.chosen.terms }
            : null,
          best: bestOf(s, x.beat).map(id => {
            const o = x.beat.options.find(y => y.id === id);
            return { id, text: o ? textIn(o.text, locale) : id, terms: o?.terms ?? [] };
          }),
          // every branch of the beat, in the order the run offered them: what each would have led to (the map of the run)
          options: x.order.map(o => ({
            id: o.id,
            text: textIn(o.text, locale),
            feedback: textIn(o.feedback, locale),
            terms: o.terms,
            tone: toneOf(s, x.beat, o),
          })),
        })),
      criteria: s.criteria.map(c => ({ id: c.id, label: textIn(c.label, locale) })),
    };
  },
};
