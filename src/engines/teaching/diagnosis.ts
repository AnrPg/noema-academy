/**
 * The engine `diagnosis@1` (docs/adr/063): a virtual learner holds one misconception, hidden, taken from the scenario's
 * misconception library (the chapter-shaped library of docs/adr/026; the feature compiles what each misconception
 * predicts). The teacher asks probes from the bank and sees the learner's answers, then diagnoses: the hypothesis, the
 * error reconstructed (what the learner would answer on exercises kept back, and the failure subtype behind it) and an
 * assessment of assessment (does this exercise tell these two hypotheses apart?).
 *
 * The four criteria of diagnostic competence, each 0 … 10 000, are graded by a rubric, never by matching one answer:
 *  · accuracy — the hypothesis is the hidden misconception;
 *  · probing — what the probes asked discriminate: the share of the rival hypotheses (every other misconception of the
 *    library and the right model) that some probe tells apart from the hidden one, less a quarter for each probe that
 *    tells no two hypotheses apart. Any probe that discriminates earns the credit: two different good probes both earn it;
 *  · reconstruction — the share of the kept-back exercises predicted right (three quarters) and a failure subtype the
 *    misconception's options are tagged with (one quarter; without tags, the predictions alone);
 *  · assessment — the share of judgements right.
 * Pure and deterministic: the seed picks the hidden misconception, the exercises kept back, the bank's order and the
 * judgements; no clock and no random source but the seed.
 */
import {
  BP,
  NO_MISCONCEPTION,
  textIn,
  type CompiledLibrary,
  type DiagnosisAnswer,
  type DiagnosisScenario,
  type EngineRefusal,
  type ProbeItem,
  type Scenario,
  type SimulationEngine,
  type SimulationResult,
  type TdevLocale,
} from '../../contracts/tdev.ts';
import { pick, shuffled, streamOf } from './prng.ts';

type Model = CompiledLibrary['misconceptions'][number] | null;
interface Setup {
  readonly s: DiagnosisScenario;
  readonly hidden: NonNullable<Model>;
  /** every hypothesis: the library's misconceptions, then the right model (null) */
  readonly models: readonly { readonly id: string; readonly model: Model }[];
  readonly held: readonly ProbeItem[];
  readonly bank: readonly ProbeItem[];
  readonly judgements: readonly { readonly item: ProbeItem; readonly a: string; readonly b: string; readonly tells: boolean }[];
}

/** What a learner with this model answers to an exercise (the right model: the key). */
export const answerOf = (m: Model, item: ProbeItem): number => (m ? (m.predicts[item.id] ?? item.answer) : item.answer);

function setup(scenario: Scenario, library: CompiledLibrary | null, seed: number): Setup | null {
  if (scenario.engine !== 'diagnosis@1' || !library || !library.misconceptions.length) return null;
  const s = scenario;
  const hidden = library.misconceptions[pick(streamOf(seed, 'hidden'), library.misconceptions.length)];
  if (!hidden) return null;
  const models = [...library.misconceptions.map(m => ({ id: m.id, model: m })), { id: NO_MISCONCEPTION, model: null }];
  const items = s.library.exercises;
  const kept = shuffled(streamOf(seed, 'held'), items).slice(0, s.held);
  const keptIds = new Set(kept.map(i => i.id));
  const bank = shuffled(
    streamOf(seed, 'bank'),
    items.filter(i => !keptIds.has(i.id)),
  );
  // the judgements: exercises × pairs of hypotheses, half that tell the pair apart and half that do not (where there are)
  const all = shuffled(
    streamOf(seed, 'judge'),
    items.flatMap(item =>
      models.flatMap((x, i) =>
        models.slice(i + 1).map(y => ({ item, a: x.id, b: y.id, tells: answerOf(x.model, item) !== answerOf(y.model, item) })),
      ),
    ),
  );
  const yes = all.filter(j => j.tells),
    no = all.filter(j => !j.tells);
  const judgements: Setup['judgements'][number][] = [];
  for (let k = 0; judgements.length < s.judge && (yes.length || no.length); k++) {
    const from = (k % 2 === 0 && yes.length) || !no.length ? yes : no;
    const j = from.shift();
    if (j) judgements.push(j);
  }
  return { s, hidden, models, held: kept, bank, judgements };
}

function asked(st: Setup, actions: readonly string[]): { items: ProbeItem[]; refusal: EngineRefusal | null } {
  const items: ProbeItem[] = [];
  for (const a of actions) {
    if (st.held.some(i => i.id === a)) return { items, refusal: { rule: 'held_back' } };
    const it = st.bank.find(i => i.id === a);
    if (!it) return { items, refusal: { rule: 'unknown_item' } };
    if (items.includes(it)) return { items, refusal: { rule: 'asked' } };
    if (items.length >= st.s.maxProbes) return { items, refusal: { rule: 'max_probes' } };
    items.push(it);
  }
  return { items, refusal: null };
}

const itemView = (i: ProbeItem, locale: TdevLocale) => ({
  id: i.id,
  q: textIn(i.q, locale),
  options: i.options.map(o => textIn(o, locale)),
});

/** The rubric (see the header). */
function grade(st: Setup, probes: readonly ProbeItem[], answer: DiagnosisAnswer): SimulationResult | EngineRefusal {
  if (!st.models.some(m => m.id === answer.hypothesis)) return { rule: 'hypothesis' };
  if (answer.predictions.length !== st.held.length) return { rule: 'predictions' };
  if (answer.judgements.length !== st.judgements.length) return { rule: 'judgements' };
  if (answer.predictions.some((p, i) => !Number.isInteger(p) || p < 0 || p >= (st.held[i]?.options.length ?? 0)))
    return { rule: 'predictions' };
  const accuracy = answer.hypothesis === st.hidden.id ? BP : 0;
  const rivals = st.models.filter(m => m.id !== st.hidden.id);
  const told = rivals.filter(r => probes.some(p => answerOf(st.hidden, p) !== answerOf(r.model, p))).length;
  const blind = probes.filter(p => new Set(st.models.map(m => answerOf(m.model, p))).size < 2).length;
  const probing = probes.length ? Math.max(0, Math.round((told / rivals.length) * BP) - blind * 2500) : 0;
  const right = answer.predictions.filter((p, i) => {
    const it = st.held[i];
    return it !== undefined && answerOf(st.hidden, it) === p;
  }).length;
  const share = st.held.length ? right / st.held.length : 1;
  const failureOk = answer.failure !== undefined && st.hidden.failures.includes(answer.failure);
  const reconstruction = Math.round((st.hidden.failures.length ? share * 0.75 + (failureOk ? 0.25 : 0) : share) * BP);
  const judged = answer.judgements.filter((j, i) => st.judgements[i]?.tells === j).length;
  const assessment = st.judgements.length ? Math.round((judged / st.judgements.length) * BP) : BP;
  const criteria = { accuracy, probing, reconstruction, assessment };
  return { criteria, total: Math.round((accuracy + probing + reconstruction + assessment) / 4), answer };
}

export const diagnosisEngine: SimulationEngine = {
  id: 'diagnosis@1',
  check(scenario, library, seed, actions) {
    const st = setup(scenario, library, seed);
    if (!st) return { rule: 'engine' };
    return asked(st, actions).refusal;
  },
  view(scenario, library, seed, actions, locale) {
    const st = setup(scenario, library, seed);
    if (!st) return { engine: 'diagnosis@1', finished: false, step: 0 };
    const { items } = asked(st, actions);
    const label = (id: string): string => {
      const m = st.s.library.misconceptions.find(x => x.id === id);
      return m ? textIn(m.wrong, locale) : id;
    };
    return {
      engine: 'diagnosis@1',
      finished: false,
      step: items.length,
      title: textIn(st.s.title, locale),
      concept: textIn(st.s.concept, locale),
      hypotheses: st.models.map(m => ({ id: m.id, text: m.model ? label(m.id) : null })),
      bank: st.bank.filter(i => !items.includes(i)).map(i => itemView(i, locale)),
      asked: items.map(i => ({ ...itemView(i, locale), answer: answerOf(st.hidden, i) })),
      probesLeft: Math.max(0, st.s.maxProbes - items.length),
      reconstruction: st.held.map(i => itemView(i, locale)),
      // the failure subtypes the library's options are tagged with, every misconception's together (none told apart)
      failures: [...new Set(library?.misconceptions.flatMap(x => x.failures) ?? [])].sort(),
      judgements: st.judgements.map(j => ({ ...itemView(j.item, locale), a: j.a, b: j.b })),
    };
  },
  result(scenario, library, seed, actions, answer) {
    const st = setup(scenario, library, seed);
    if (!st) return { rule: 'engine' };
    const { items, refusal } = asked(st, actions);
    if (refusal) return refusal;
    return answer ? grade(st, items, answer) : null;
  },
  debrief(scenario, library, seed, actions, answer, locale) {
    const st = setup(scenario, library, seed);
    if (!st) return {};
    const { items } = asked(st, actions);
    const m = st.s.library.misconceptions.find(x => x.id === st.hidden.id);
    return {
      hidden: {
        id: st.hidden.id,
        wrong: m ? textIn(m.wrong, locale) : '',
        right: m ? textIn(m.right, locale) : '',
        remediation: m?.remediation ?? [],
      },
      hypothesis: answer?.hypothesis ?? null,
      probes: items.map(p => ({
        id: p.id,
        answer: answerOf(st.hidden, p),
        tellsApart: st.models.filter(r => r.id !== st.hidden.id && answerOf(r.model, p) !== answerOf(st.hidden, p)).map(r => r.id),
      })),
      reconstruction: st.held.map((i, k) => ({ id: i.id, learner: answerOf(st.hidden, i), predicted: answer?.predictions[k] ?? null })),
      failures: st.hidden.failures,
      judgements: st.judgements.map((j, k) => ({ id: j.item.id, a: j.a, b: j.b, tells: j.tells, judged: answer?.judgements[k] ?? null })),
    };
  },
};
