/**
 * L3 of the learner model, diagnosis (plan task LX-DIAG; design doc E §7): hypotheses about why a learnable keeps going
 * wrong, weighed with the evidence, with states from "investigating" to "resolved"; the discriminating probe worth asking;
 * the search for the missing prerequisite; and the rechecks that close a hypothesis.
 *
 *   gap            wrong answers spread over the options, unsure, slow, with hints              → add (teach again)
 *   misconception  the same wrong model chosen in different exercises, often sure              → replace (conflict)
 *   interference   wrong answers towards a confusable neighbour (map `with`, tags of the swap)   → discriminate
 *   prerequisite   a gap whose learnable needs another one that is not mastered (map `needs`)  → a detour there first
 *   slip           one wrong answer, fast, right again at once without the solution shown       → nothing to teach
 *
 * Odds are updated with likelihood ratios; pieces of one incident (a family of evidence) count once, at most a third
 * more. The learner sees support levels (weak, moderate, strong), never false precision. A hypothesis is a derived
 * record: the same log and versions give the same hypotheses.
 */
import { subtypeOf } from '../../../../../contracts/errors/index.ts';
import { exerciseIn, learnableIn, type ContentIndex } from '../l0/content.ts';
import type { Observation } from '../l0/observations.ts';
import type { Evidence } from '../l2/evidence.ts';
import type { LearnableState, MasteryRules } from '../l2/mastery.ts';
import type { ErrorReading } from './interpretation.ts';

export const DIAGNOSIS_VERSION = 1;

export type HypothesisKind = 'gap' | 'misconception' | 'interference' | 'prerequisite' | 'slip';
export type HypothesisState = 'investigating' | 'supported' | 'remediating' | 'rechecking' | 'resolved' | 'rejected' | 'invalidated';
export type Support = 'weak' | 'moderate' | 'strong';

export interface Hypothesis {
  /** h:<subject>|<learnable>|<kind>|<target> */
  readonly id: string;
  readonly subject: string;
  readonly learnable: string;
  readonly kind: HypothesisKind;
  /** the misconception, the neighbour, the prerequisite learnable, or the learnable itself */
  readonly target: string;
  readonly state: HypothesisState;
  readonly support: Support;
  /** internal: the posterior (3 decimals); shown to a teacher on request only */
  readonly p: number;
  /** the evidence for it and against it (log ids) */
  readonly evidence: readonly string[];
  readonly against: readonly string[];
  readonly since: string;
  readonly last: string;
  readonly relapses: number;
  /** the next recheck day, while rechecking */
  readonly recheckDue?: string;
  /** the learner disagreed (disagreement.recorded about this hypothesis) */
  readonly disputed: boolean;
}

/** The subtypes that mean a confusion with a neighbour. */
export const INTERFERENCE_SUBTYPES: ReadonlySet<string> = new Set([
  'near_neighbor_swap',
  'proactive_interference',
  'retroactive_interference',
  'many_to_one',
  'one_to_many',
  'confusable_set_saturation',
]);

const PRIOR: Readonly<Record<HypothesisKind, number>> = { gap: 0.3, misconception: 0.2, interference: 0.2, prerequisite: 0.25, slip: 0.3 };
const DAY = 86_400_000;
const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const odds = (p: number): number => p / (1 - p);
const prob = (o: number): number => o / (1 + o);
const supportOf = (p: number): Support => (p >= 0.85 ? 'strong' : p >= 0.6 ? 'moderate' : 'weak');
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export interface DiagnosisInput {
  readonly observations: readonly Observation[];
  readonly evidence: readonly Evidence[];
  readonly readings: readonly ErrorReading[];
  readonly learnables: readonly LearnableState[];
}

interface Acc {
  subject: string;
  learnable: string;
  kind: HypothesisKind;
  target: string;
  o: number;
  for: string[];
  against: string[];
  families: Set<string>;
  diagnostic: boolean;
  invalidOnly: boolean;
  /** it was supported once (closure and relapses are read from then on) */
  ever: boolean;
  since: string;
  last: string;
}

/** Every hypothesis of the learner (or of one subject), sorted by id. */
export function hypothesesOf(
  L: DiagnosisInput,
  content?: ContentIndex,
  rules: Pick<MasteryRules, 'recheckDays'> = { recheckDays: [1, 7, 21, 35] },
): Hypothesis[] {
  const reading = new Map(L.readings.map(r => [r.answer, r]));
  const obsById = new Map(L.observations.map(o => [o.id, o]));
  const state = new Map(L.learnables.map(s => [`${s.subject}|${s.learnable}`, s]));
  const disputed = new Set(
    L.observations.filter(o => o.kind === 'disagreement' && o.label === 'hypothesis' && o.ref).map(o => o.ref ?? ''),
  );
  const acc = new Map<string, Acc>();
  const get = (e: Evidence, kind: HypothesisKind, target: string): Acc => {
    const id = `h:${e.subject}|${e.learnable}|${kind}|${target}`;
    let a = acc.get(id);
    if (!a) {
      a = {
        subject: e.subject,
        learnable: e.learnable,
        kind,
        target,
        o: odds(PRIOR[kind]),
        for: [],
        against: [],
        families: new Set(),
        diagnostic: false,
        invalidOnly: true,
        ever: false,
        since: e.day,
        last: e.day,
      };
      acc.set(id, a);
    }
    return a;
  };
  const push = (a: Acc, e: Evidence, lr: number, forIt: boolean): void => {
    // the pieces of one incident: the first counts in full, the others little
    const w = a.families.has(e.family) ? 0.3 : 1;
    a.o *= lr ** w;
    if (forIt) {
      a.for.push(e.id);
      a.families.add(e.family);
      if (e.condition === 'diagnostic') a.diagnostic = true;
      if (e.condition !== 'invalid') a.invalidOnly = false;
      if (prob(a.o) >= 0.6 && (a.families.size >= 2 || a.diagnostic)) a.ever = true;
    } else a.against.push(e.id);
    a.last = e.day;
  };

  const byLearnable = new Map<string, Evidence[]>();
  for (const e of L.evidence) {
    if (e.kind !== 'answer' && e.kind !== 'tutor') continue;
    const k = `${e.subject}|${e.learnable}`;
    byLearnable.set(k, [...(byLearnable.get(k) ?? []), e]);
  }

  for (const xs of byLearnable.values()) {
    for (let i = 0; i < xs.length; i++) {
      const e = xs[i];
      if (!e || e.condition === 'after_reveal' || e.condition === 'supported') continue;
      const o = obsById.get(e.id);
      const r = reading.get(e.id);
      const ex = exerciseIn(content, e.subject, e.item);
      const sure = o?.conf === 'sure';
      if (e.condition === 'invalid') {
        // an invalid answer keeps a hypothesis that rested on it alive only as "invalidated"
        // (invalid answers are not read as errors: the misconception comes from the option's own tag)
        const m = r?.misconception ?? (typeof o?.choice === 'number' ? ex?.whyTags?.[o.choice]?.misconception : undefined);
        if (!e.ok && m) {
          const a = get(e, 'misconception', m);
          a.for.push(e.id);
        }
        continue;
      }
      if (!e.ok) {
        if (r?.misconception) push(get(e, 'misconception', r.misconception), e, sure ? 4.5 : 3, true);
        const swap = r?.candidates.find(c => c.source === 'tag' && INTERFERENCE_SUBTYPES.has(c.subtype));
        const neighbour = learnableIn(content, e.subject, e.learnable)?.with?.[0];
        if (swap) push(get(e, 'interference', neighbour ?? swap.subtype), e, sure ? 3.5 : 2.5, true);
        if (!r?.misconception && !swap) {
          // a gap: no wrong model chosen, unsure or slow or helped
          const lr = o?.conf === 'sure' ? 1.2 : o?.conf === 'guess' || r?.reported === 'didnt_know' ? 2.5 : 1.8;
          push(get(e, 'gap', e.learnable), e, lr, true);
        }
        // a slip: fast, alone, and the next answer on the same exercise right without the solution shown
        const next = xs.slice(i + 1).find(x => x.item === e.item);
        const fast = o?.ms !== undefined && o.ms < 4000;
        if (next?.ok && next.condition !== 'after_reveal' && next.condition !== 'supported' && (fast || r?.reported === 'not_noticed'))
          push(get(e, 'slip', e.item), e, 3, true);
        // a wrong answer that is not the misconception's option weighs against that misconception
        for (const a of acc.values())
          if (a.kind === 'misconception' && a.learnable === e.learnable && a.subject === e.subject && a.target !== r?.misconception) {
            const predicts = ex?.whyTags?.some(t => t?.misconception === a.target);
            if (predicts) push(a, e, 0.5, false);
          }
      } else {
        // a right answer weighs against every open hypothesis of the learnable, most when it is a model's own test
        for (const a of acc.values()) {
          if (a.learnable !== e.learnable || a.subject !== e.subject || a.kind === 'slip') continue;
          const own = a.kind === 'misconception' && ex?.whyTags?.some(t => t?.misconception === a.target);
          push(a, e, own ? 0.3 : 0.6, false);
        }
      }
    }
  }

  // prerequisites: a gap with some support whose learnable needs learnables not mastered
  for (const a of [...acc.values()]) {
    if (a.kind !== 'gap' || prob(a.o) < 0.5) continue;
    for (const need of learnableIn(content, a.subject, a.learnable)?.needs ?? []) {
      const s = state.get(`${a.subject}|${need}`);
      if (s?.labels.includes('applies')) continue;
      const id = `h:${a.subject}|${a.learnable}|prerequisite|${need}`;
      if (acc.has(id)) continue;
      acc.set(id, {
        ...a,
        kind: 'prerequisite',
        target: need,
        o: odds(PRIOR.prerequisite) * (s ? (1 - s.posterior) / Math.max(s.posterior, 0.05) : 1.5),
        for: [...a.for],
        against: [],
        families: new Set(a.families),
        diagnostic: false,
        // a candidate until the prerequisite's own answers (a probe above all) say more
        ever: false,
      });
      const pre = acc.get(id);
      if (!pre) continue;
      const wrongFamilies = new Set<string>();
      for (const e of byLearnable.get(`${a.subject}|${need}`) ?? []) {
        if (!e.counted || e.condition === 'after_reveal' || e.condition === 'supported' || e.condition === 'invalid') continue;
        if (e.ok) {
          pre.o *= 0.4;
          pre.against.push(e.id);
        } else {
          pre.o *= e.condition === 'diagnostic' ? 4 : 2.5;
          pre.for.push(e.id);
          wrongFamilies.add(e.family);
          if (e.condition === 'diagnostic') pre.diagnostic = true;
        }
        if (e.day > pre.last) pre.last = e.day;
      }
      if (prob(pre.o) >= 0.6 && (pre.diagnostic || wrongFamilies.size >= 2)) pre.ever = true;
    }
  }

  const out: Hypothesis[] = [];
  for (const [id, a] of acc) {
    const p = prob(a.o);
    const lastFor = a.for[a.for.length - 1];
    const lastForAt = lastFor ? (obsById.get(lastFor)?.at ?? 0) : 0;
    let st: HypothesisState;
    let recheckDue: string | undefined;
    let relapses = 0;
    if (a.invalidOnly) st = 'invalidated';
    else if (a.kind === 'slip') st = 'resolved';
    else if (!a.ever && p < 0.1 && a.for.length + a.against.length >= 2) st = 'rejected';
    else if (a.ever) {
      st = 'supported';
      // closure: right independent answers after the last piece for it
      const after = (byLearnable.get(`${a.subject}|${a.learnable}`) ?? []).filter(
        e => e.at > lastForAt && e.counted && (e.condition === 'independent' || e.condition === 'graded' || e.condition === 'diagnostic'),
      );
      const firstOk = after.find(e => e.ok);
      if (firstOk) {
        const later = after.filter(e => e.ok && e.at - firstOk.at >= (rules.recheckDays[1] ?? 7) * DAY);
        const fams = new Set(later.map(e => e.family));
        if (fams.size >= 2) st = 'resolved';
        else {
          st = 'rechecking';
          const passed = rules.recheckDays.filter(d => after.some(e => e.ok && e.at - firstOk.at >= d * DAY)).length;
          recheckDue = addDays(firstOk.day, rules.recheckDays[passed] ?? rules.recheckDays[rules.recheckDays.length - 1] ?? 35);
        }
      }
    } else st = 'investigating';
    // a relapse: support came back after an evidenced repair — an independent right answer between two pieces for it,
    // the new piece at least a day later (two failures a week apart with nothing between them are not a relapse)
    if (a.ever) {
      const okTimes = (byLearnable.get(`${a.subject}|${a.learnable}`) ?? [])
        .filter(e => e.ok && e.counted && (e.condition === 'independent' || e.condition === 'graded' || e.condition === 'diagnostic'))
        .map(e => e.at);
      const forTimes = a.for.map(f => obsById.get(f)?.at ?? 0).sort((x, y) => x - y);
      for (let i = 1; i < forTimes.length; i++) {
        const prev = forTimes[i - 1] ?? 0;
        const cur = forTimes[i] ?? 0;
        if (cur - prev >= DAY && okTimes.some(t => t > prev && t < cur)) relapses++;
      }
    }
    out.push(
      Object.freeze({
        id,
        subject: a.subject,
        learnable: a.learnable,
        kind: a.kind,
        target: a.target,
        state: st,
        support: supportOf(p),
        p: r3(p),
        evidence: [...a.for],
        against: [...a.against],
        since: a.since,
        last: a.last,
        relapses,
        ...(recheckDue ? { recheckDue } : {}),
        disputed: disputed.has(id),
      }),
    );
  }
  return out.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

/** The hypotheses still open (they want an intervention or a probe). */
export const openHypotheses = (hs: readonly Hypothesis[]): Hypothesis[] =>
  hs.filter(h => h.state === 'investigating' || h.state === 'supported' || h.state === 'remediating' || h.state === 'rechecking');

/** The intervention a hypothesis calls for: its remediation card family (E §7.3, §8). Two hypotheses with the same
    intervention need no probe to tell them apart. */
export function interventionOf(h: Pick<Hypothesis, 'kind' | 'target'>): string {
  switch (h.kind) {
    case 'misconception':
      return 'counterexample';
    case 'interference':
      return subtypeOf(h.target)?.card ?? 'contrastive_pair';
    case 'prerequisite':
      return `detour:${h.target}`;
    case 'slip':
      return 'none';
    case 'gap':
      return 'reteach';
  }
}

// ---------------------------------------------------------------------------------------------------- probes (Ξ6)

export interface ProbeChoice {
  readonly item: string | null;
  /** why it stopped, when no probe: the competing hypotheses share an intervention, no budget, no probe changes the decision, none fits */
  readonly reason: 'probe' | 'same_intervention' | 'budget' | 'no_change' | 'no_probes' | 'exam';
  readonly utility: number;
  readonly hypotheses: readonly string[];
}

const LONG_TYPES = new Set(['case', 'scenario', 'tree', 'inquiry', 'debate', 'free']);
const entropy = (ps: readonly number[]): number => -ps.reduce((s, p) => (p > 0 ? s + p * Math.log2(p) : s), 0);

/**
 * The discriminating probe for one learnable (U(q) = IG(q) − λ·time − ν·leak; ties by id): the exercise whose answer best
 * separates the competing hypotheses. None in an exam, when the probes of the day are used, when every hypothesis calls
 * for the same intervention, or when no exercise separates them.
 */
export function selectProbe(
  hs: readonly Hypothesis[],
  content: ContentIndex | undefined,
  o: {
    readonly subject: string;
    readonly learnable: string;
    readonly exclude?: ReadonlySet<string>;
    readonly used: number;
    readonly max: number;
    readonly exam?: boolean;
  },
): ProbeChoice {
  const open = openHypotheses(hs).filter(h => h.subject === o.subject && h.learnable === o.learnable && h.kind !== 'slip');
  const ids = open.map(h => h.id);
  if (o.exam) return { item: null, reason: 'exam', utility: 0, hypotheses: ids };
  if (!open.length) return { item: null, reason: 'no_probes', utility: 0, hypotheses: ids };
  if (open.length > 1 && new Set(open.map(interventionOf)).size === 1)
    return { item: null, reason: 'same_intervention', utility: 0, hypotheses: ids };
  if (o.used >= o.max) return { item: null, reason: 'budget', utility: 0, hypotheses: ids };
  // the competing models: each hypothesis, and "it is known" (the right answer)
  const total = open.reduce((s, h) => s + h.p, 0);
  const known = Math.max(0.05, 1 - Math.min(0.95, total / Math.max(1, open.length)));
  const models = [...open.map(h => ({ h, w: h.p })), { h: null, w: known }];
  const z = models.reduce((s, m) => s + m.w, 0);
  const prior = models.map(m => m.w / z);
  const items = learnableIn(content, o.subject, o.learnable)?.exercises ?? [];
  let best: { item: string; u: number } | null = null;
  for (const item of items) {
    if (o.exclude?.has(item)) continue;
    const ex = exerciseIn(content, o.subject, item);
    if (!ex || ex.options === undefined || ex.options < 2) continue;
    const n = ex.options;
    // P(option | model): the model's option at 0.8, the rest spread
    const like = models.map(m => {
      const pick = (opt: number | undefined): number[] =>
        Array.from({ length: n }, (_, k) => (opt === undefined ? 1 / n : k === opt ? 0.8 : 0.2 / (n - 1)));
      if (!m.h) return pick(ex.answers?.[0]);
      const target = m.h.target;
      if (m.h.kind === 'misconception') {
        const k = ex.whyTags?.findIndex(t => t?.misconception === target) ?? -1;
        return pick(k >= 0 ? k : undefined);
      }
      if (m.h.kind === 'interference') {
        const k = ex.whyTags?.findIndex(t => t?.failure !== undefined && INTERFERENCE_SUBTYPES.has(t.failure)) ?? -1;
        return pick(k >= 0 ? k : undefined);
      }
      return pick(undefined); // a gap or a missing prerequisite: any option
    });
    let expected = 0;
    for (let k = 0; k < n; k++) {
      const joint = prior.map((p, i) => p * (like[i]?.[k] ?? 0));
      const pk = joint.reduce((s, x) => s + x, 0);
      if (pk > 0) expected += pk * entropy(joint.map(x => x / pk));
    }
    const ig = entropy(prior) - expected;
    const u = ig - (LONG_TYPES.has(ex.type ?? '') ? 0.3 : 0.05);
    if (!best || u > best.u + 1e-12 || (Math.abs(u - best.u) <= 1e-12 && item < best.item)) best = { item, u };
  }
  if (!best) return { item: null, reason: 'no_probes', utility: 0, hypotheses: ids };
  if (best.u <= 0.05) return { item: null, reason: 'no_change', utility: r3(best.u), hypotheses: ids };
  return { item: best.item, reason: 'probe', utility: r3(best.u), hypotheses: ids };
}

// ---------------------------------------------------------------------------------------------------- prerequisites (Ξ7)

export interface PrerequisiteSearch {
  /** the prerequisites still in doubt, nearest first (those with a recent independent success are left out) */
  readonly chain: readonly string[];
  /** the one to probe first: where the chain splits the doubt in two */
  readonly probe: string | null;
  /** the shortest way back: from the deepest prerequisite in doubt to the learnable */
  readonly path: readonly string[];
}

/** Search backwards through `needs` (map concepts; no separate knowledge graph) for the missing prerequisite (E §7.4). */
export function prerequisiteSearch(
  subject: string,
  learnable: string,
  content: ContentIndex | undefined,
  states: readonly LearnableState[],
  now: number,
  recentDays = 21,
): PrerequisiteSearch {
  const st = new Map(states.filter(s => s.subject === subject).map(s => [s.learnable, s]));
  const depth = new Map<string, number>();
  const parent = new Map<string, string>();
  const queue: string[] = [learnable];
  depth.set(learnable, 0);
  while (queue.length) {
    const cur = queue.shift() ?? '';
    for (const n of learnableIn(content, subject, cur)?.needs ?? []) {
      if (depth.has(n)) continue;
      depth.set(n, (depth.get(cur) ?? 0) + 1);
      parent.set(n, cur);
      queue.push(n);
    }
  }
  const recent = (s: LearnableState | undefined): boolean =>
    !!s?.lastIndependent && s.labels.includes('applies') && now - Date.parse(`${s.lastIndependent}T00:00:00Z`) <= recentDays * DAY;
  const chain = [...depth.keys()]
    .filter(k => k !== learnable && !recent(st.get(k)))
    .sort((a, b) => (depth.get(a) ?? 0) - (depth.get(b) ?? 0) || (a < b ? -1 : a > b ? 1 : 0));
  if (!chain.length) return { chain, probe: null, path: [] };
  // the doubt of each: 1 − its posterior (no evidence: 0.5); the probe sits where the cumulative doubt passes half
  const doubt = chain.map(k => 1 - (st.get(k)?.posterior ?? 0.5));
  const half = doubt.reduce((s, x) => s + x, 0) / 2;
  let acc = 0,
    probe = chain[0] ?? null;
  for (let i = 0; i < chain.length; i++) {
    acc += doubt[i] ?? 0;
    if (acc >= half) {
      probe = chain[i] ?? null;
      break;
    }
  }
  const deepest = chain[chain.length - 1] ?? learnable;
  const path: string[] = [];
  for (let k: string | undefined = deepest; k !== undefined; k = parent.get(k)) path.push(k);
  return { chain, probe, path };
}
