/**
 * The scenarios of teacher development (docs/adr/062, 063) as data (scenarios.json, format noema.tdev-scenarios/1): a
 * few short ones, each grounded in the pedagogy catalogue's terms and written in the five languages of the app. A
 * diagnosis keeps its misconception library in the shape a pack's chapter has (docs/adr/026): the misconceptions and
 * the exercises whose options are tagged with them; what each misconception predicts is read from the library by the
 * error-tags code of the content feature (misconceptionLibrary), and the library is checked by the same code
 * (checkErrorTags: no unknown subtype, no tag on a right option, no rival misconceptions without a discriminating
 * exercise).
 */
import {
  ENGINE_IDS,
  MAX_REHEARSAL_SCENARIOS,
  NO_MISCONCEPTION,
  PART_ID_PATTERN,
  SCENARIO_FORMAT,
  SCENARIO_ID_PATTERN,
  TDEV_LOCALES,
  type CompiledLibrary,
  type DiagnosisScenario,
  type DialogueScenario,
  type ProbeItem,
  type Scenario,
} from '../../../contracts/tdev.ts';
import { checkErrorTags, misconceptionLibrary } from '../../content/domain/error_tags.ts';
import SCENARIOS_JSON from './scenarios.json' with { type: 'json' };

export interface ScenarioFile {
  readonly format: string;
  readonly scenarios: readonly Scenario[];
}

export const SCENARIO_FILE = SCENARIOS_JSON as unknown as ScenarioFile;
export const SCENARIOS: readonly Scenario[] = SCENARIO_FILE.scenarios;
const BY_ID = new Map(SCENARIOS.map(s => [s.id, s]));

export const scenarioOf = (id: string): Scenario | undefined => BY_ID.get(id);

/** The pack-chapter shape of a diagnosis's library (English texts), as the content feature reads chapters. */
export function chapterOf(s: DiagnosisScenario): Record<string, unknown> {
  return {
    misconceptions: s.library.misconceptions.map(m => ({
      id: m.id,
      concept: m.concept,
      wrong: m.wrong.en,
      right: m.right.en,
      status: m.status,
      rivals: m.rivals,
      remediation: m.remediation,
      ...(m.source ? { source: m.source } : {}),
    })),
    exercises: s.library.exercises.map(e => ({
      id: e.id,
      type: e.type,
      q: e.q.en,
      options: e.options.map(o => o.en),
      answer: e.answer,
      whyTags: e.whyTags,
    })),
  };
}

/** What each misconception of the library predicts (and the failure subtypes its options carry), for the engine. */
export function compileLibrary(s: DiagnosisScenario): CompiledLibrary {
  const lib = misconceptionLibrary(chapterOf(s)).filter(m => !m.fromTrap);
  return {
    misconceptions: lib.map(m => ({
      id: m.id,
      predicts: Object.fromEntries([...m.predicts].sort(([a], [b]) => (a < b ? -1 : 1))),
      failures: [
        ...new Set(
          s.library.exercises.flatMap(e =>
            e.whyTags.flatMap(t => (t && t.misconception === m.id && t.failure !== undefined ? [t.failure] : [])),
          ),
        ),
      ].sort(),
    })),
  };
}

const COMPILED = new Map<string, CompiledLibrary>();
/** The compiled library of a scenario (null for a dialogue), once per process. */
export function libraryOf(s: Scenario): CompiledLibrary | null {
  if (s.engine !== 'diagnosis@1') return null;
  let c = COMPILED.get(s.id);
  if (!c) {
    c = compileLibrary(s);
    COMPILED.set(s.id, c);
  }
  return c;
}

const answerOf = (m: CompiledLibrary['misconceptions'][number] | null, it: ProbeItem): number =>
  m ? (m.predicts[it.id] ?? it.answer) : it.answer;

/** Choices of k of n (indices), in order. */
function combinations(n: number, k: number): number[][] {
  if (k === 0) return [[]];
  const out: number[][] = [];
  const rec = (start: number, acc: number[]) => {
    if (acc.length === k) {
      out.push(acc);
      return;
    }
    for (let i = start; i < n; i++) rec(i + 1, [...acc, i]);
  };
  rec(0, []);
  return out;
}

function textProblems(where: string, t: unknown, out: string[]): void {
  if (!t || typeof t !== 'object') {
    out.push(`${where}: not a text`);
    return;
  }
  for (const l of TDEV_LOCALES) {
    const v = (t as Record<string, unknown>)[l];
    if (typeof v !== 'string' || !v.trim()) out.push(`${where}: no ${l} text`);
  }
}

function dialogueProblems(s: DialogueScenario, out: string[]): void {
  const at = (x: string) => `${s.id}.${x}`;
  if (!s.criteria.length) out.push(at('criteria: none'));
  const crit = new Set(s.criteria.map(c => c.id));
  s.criteria.forEach(c => {
    textProblems(at(`criteria.${c.id}`), c.label, out);
  });
  const beats = new Set<string>();
  for (const b of s.beats) {
    if (!new RegExp(PART_ID_PATTERN).test(b.id) || beats.has(b.id)) out.push(at(`beat ${b.id}: id`));
    beats.add(b.id);
    if (!b.variants.length) out.push(at(`${b.id}: no variant`));
    b.variants.forEach(v => {
      textProblems(at(`${b.id}.${v.id}`), v.text, out);
    });
    if (b.options.length < 2) out.push(at(`${b.id}: fewer than two moves`));
    const ids = new Set<string>();
    for (const o of b.options) {
      if (!new RegExp(PART_ID_PATTERN).test(o.id) || ids.has(o.id)) out.push(at(`${b.id}.${o.id}: id`));
      ids.add(o.id);
      textProblems(at(`${b.id}.${o.id}.text`), o.text, out);
      textProblems(at(`${b.id}.${o.id}.feedback`), o.feedback, out);
      for (const [k, v] of Object.entries(o.effects))
        if (!crit.has(k) || !Number.isInteger(v) || v < -2 || v > 2) out.push(at(`${b.id}.${o.id}: effect ${k}=${String(v)}`));
    }
  }
  // every criterion must tell the moves of a beat apart somewhere, or it scores nothing
  for (const c of s.criteria)
    if (!s.beats.some(b => new Set(b.options.map(o => o.effects[c.id] ?? 0)).size > 1))
      out.push(at(`criteria.${c.id}: no beat tells its moves apart`));
  for (const b of s.beats)
    for (const o of b.options)
      if (o.next !== undefined && o.next !== null && !beats.has(o.next)) out.push(at(`${b.id}.${o.id}: next ${o.next}`));
  // no path loops back: every next points forward
  const index = new Map(s.beats.map((b, i) => [b.id, i]));
  s.beats.forEach((b, i) => {
    for (const o of b.options)
      if (typeof o.next === 'string' && (index.get(o.next) ?? -1) <= i) out.push(at(`${b.id}.${o.id}: next ${o.next} goes back`));
  });
}

function diagnosisProblems(s: DiagnosisScenario, out: string[]): void {
  const at = (x: string) => `${s.id}.${x}`;
  textProblems(at('concept'), s.concept, out);
  const report = checkErrorTags(chapterOf(s));
  for (const e of report.errors) out.push(at(`library: ${e}`));
  for (const w of report.warnings) out.push(at(`library: ${w}`));
  const items = s.library.exercises;
  for (const e of items) {
    if (!new RegExp(PART_ID_PATTERN).test(e.id)) out.push(at(`${e.id}: id`));
    textProblems(at(`${e.id}.q`), e.q, out);
    e.options.forEach((o, i) => {
      textProblems(at(`${e.id}.options[${String(i)}]`), o, out);
    });
    if (!Number.isInteger(e.answer) || e.answer < 0 || e.answer >= e.options.length) out.push(at(`${e.id}: answer`));
  }
  for (const m of s.library.misconceptions) {
    if (m.id === NO_MISCONCEPTION || !new RegExp(PART_ID_PATTERN).test(m.id)) out.push(at(`misconception ${m.id}: id`));
    textProblems(at(`${m.id}.wrong`), m.wrong, out);
    textProblems(at(`${m.id}.right`), m.right, out);
  }
  if (s.library.misconceptions.length < 2) out.push(at('library: fewer than two misconceptions (nothing to tell apart)'));
  if (!(s.held >= 1 && s.held < items.length)) out.push(at('held'));
  if (!(s.maxProbes >= 1 && s.maxProbes <= items.length - s.held)) out.push(at('maxProbes'));
  if (!(s.judge >= 1)) out.push(at('judge'));
  const lib = compileLibrary(s);
  for (const m of lib.misconceptions) if (!Object.keys(m.predicts).length) out.push(at(`${m.id}: predicts no answer`));
  // whatever the seed keeps back, the remaining bank still tells every two hypotheses apart
  const models = [...lib.misconceptions, null];
  for (const kept of combinations(items.length, s.held)) {
    const bank = items.filter((_, i) => !kept.includes(i));
    for (let a = 0; a < models.length; a++)
      for (let b = a + 1; b < models.length; b++)
        if (!bank.some(it => answerOf(models[a] ?? null, it) !== answerOf(models[b] ?? null, it)))
          out.push(
            at(
              `with ${kept.map(i => items[i]?.id ?? '').join('+')} kept back, no probe tells ${models[a]?.id ?? NO_MISCONCEPTION} from ${models[b]?.id ?? NO_MISCONCEPTION}`,
            ),
          );
  }
}

/** The problems of the scenarios ([]: sound). `terms`: the catalogue's term ids, when the caller has the release. */
export function scenarioProblems(file: ScenarioFile, terms?: ReadonlySet<string>): string[] {
  const out: string[] = [];
  if (file.format !== SCENARIO_FORMAT) out.push(`format ${file.format}`);
  const ids = new Set<string>();
  for (const s of file.scenarios) {
    if (!new RegExp(SCENARIO_ID_PATTERN).test(s.id) || ids.has(s.id)) out.push(`${s.id}: id`);
    ids.add(s.id);
    if (!(ENGINE_IDS as readonly string[]).includes(s.engine)) out.push(`${s.id}: engine ${s.engine}`);
    if (!/^\d+\.\d+\.\d+$/.test(s.version)) out.push(`${s.id}: version`);
    textProblems(`${s.id}.title`, s.title, out);
    textProblems(`${s.id}.summary`, s.summary, out);
    if (!s.terms.length) out.push(`${s.id}: names no pedagogy term`);
    if (!(s.minutes >= 1 && s.minutes <= 15)) out.push(`${s.id}: minutes (a short scenario)`);
    const used = [...s.terms, ...(s.engine === 'dialogue@1' ? s.beats.flatMap(b => b.options.flatMap(o => o.terms)) : [])];
    if (terms) for (const t of used) if (!terms.has(t)) out.push(`${s.id}: term ${t} is not in the pedagogy catalogue`);
    if (s.engine === 'dialogue@1') dialogueProblems(s, out);
    else diagnosisProblems(s, out);
  }
  return out;
}

/** The scenarios a rehearsal of a lesson with these terms chooses: those sharing most terms with it (then by id); with
 *  no terms, or none shared, one of each engine. */
export function chooseScenarios(terms: readonly string[]): string[] {
  const want = new Set(terms);
  const ranked = SCENARIOS.map(s => ({ s, n: s.terms.filter(t => want.has(t)).length }))
    .filter(x => x.n > 0)
    .sort((a, b) => b.n - a.n || (a.s.id < b.s.id ? -1 : 1))
    .map(x => x.s.id)
    .slice(0, MAX_REHEARSAL_SCENARIOS);
  if (ranked.length) return ranked;
  return ENGINE_IDS.flatMap(e => {
    const first = SCENARIOS.find(s => s.engine === e);
    return first ? [first.id] : [];
  });
}
