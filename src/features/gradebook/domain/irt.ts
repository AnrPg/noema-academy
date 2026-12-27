/**
 * Item response theory for normalisation (plan S1-GRD, docs/adr/091): two models, each estimated by a deterministic
 * algorithm with a convergence check, over the item-level responses of an exam (ItemResponse: the category a learner
 * reached on an item, 0 to its max). Pure: the same responses, in any order, give the same numbers.
 *
 *  · `rasch`: Rasch's partial credit model (a one-point item is the dichotomous Rasch model), estimated by joint maximum
 *    likelihood (JML, as Wright and Masters; Newton–Raphson steps, each at most one logit, alternating items and
 *    persons, the thresholds centred on 0). Categories nobody reached are collapsed (the item is rescored over the
 *    categories it has); an item whose answers all fall in one category carries no information and is left out; learners
 *    with the lowest or highest score on their items are left out of the calibration and measured afterwards at 0.3
 *    points from the extreme (the usual adjustment). Item fit: infit and outfit mean squares. JML is not consistent for
 *    a fixed number of items: it stretches the scale by about L/(L−1) for L items, which matters on short school exams
 *    (review S2-13). So at convergence every threshold is multiplied by Wright's correction (L−1)/L (Wright and Douglas
 *    1977; Winsteps' STBIAS), and every learner is measured again against the corrected items.
 *  · `2pl`: the two-parameter logistic model for right/wrong items, estimated by marginal maximum likelihood with the EM
 *    algorithm (Bock and Aitkin) over 41 fixed quadrature points of a standard normal ability, with a lognormal(0, 0.5)
 *    prior on the discrimination (Fisher scoring in log a and the intercept); abilities are expected a posteriori (EAP).
 *  · The adjusted grade is the expected fraction of the exam's (calibrated) items at the learner's ability — the test
 *    characteristic curve — so learners who answered different variants are put on one scale.
 *
 * Every loop stops at a tolerance or at a cap; `converged` says which.
 */
import type { IrtItemStat, IrtModel, ItemResponse } from '../../../contracts/grades.ts';

export interface IrtPerson {
  readonly theta: number;
  /** the standard error of θ (Rasch: from the information; 2PL: the posterior's spread) */
  readonly se: number;
  /** the expected fraction of the calibrated items' points at θ (0–1) */
  readonly expected: number;
  /** Rasch: their score was the lowest or the highest possible, so θ rests on the 0.3 adjustment */
  readonly extreme: boolean;
}

export interface IrtResult {
  readonly model: IrtModel;
  readonly converged: boolean;
  readonly iterations: number;
  readonly logLikelihood: number;
  readonly items: readonly IrtItemStat[];
  readonly excludedItems: readonly string[];
  /** by learner; a learner whose items were all left out is absent */
  readonly persons: ReadonlyMap<string, IrtPerson>;
}

export type IrtProblem = 'irt_no_responses' | 'irt_items' | 'irt_dichotomous' | 'params';

export interface IrtOptions {
  readonly maxIterations?: number;
  readonly tolerance?: number;
  /**
   * Rasch: Wright's (L−1)/L correction of JML's bias (on by default; off only to test the raw JML solution, whose score
   * equations hold exactly).
   */
  readonly biasCorrection?: boolean;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

interface Prepared {
  readonly persons: readonly string[];
  readonly items: readonly string[];
  readonly max: readonly number[];
  /** per person: [item index, score] in item order */
  readonly answers: readonly (readonly (readonly [number, number])[])[];
}

/** Check and index the responses: one per learner and item (the last given wins), whole scores 0..max. */
function prepare(rs: readonly ItemResponse[]): Prepared | IrtProblem {
  if (!rs.length) return 'irt_no_responses';
  const maxOf = new Map<string, number>();
  const cell = new Map<string, ItemResponse>();
  for (const r of rs) {
    if (!Number.isInteger(r.max) || r.max < 1 || !Number.isInteger(r.score) || r.score < 0 || r.score > r.max) return 'params';
    maxOf.set(r.item, Math.max(maxOf.get(r.item) ?? 0, r.max));
    cell.set(`${r.learnerId}\u0000${r.item}`, r);
  }
  const items = [...maxOf.keys()].sort(byText);
  const persons = [...new Set([...cell.values()].map(r => r.learnerId))].sort(byText);
  const ii = new Map(items.map((x, i) => [x, i]));
  const pi = new Map(persons.map((x, i) => [x, i]));
  const answers: [number, number][][] = persons.map(() => []);
  for (const r of cell.values()) answers[pi.get(r.learnerId) as number]?.push([ii.get(r.item) as number, r.score]);
  for (const a of answers) a.sort((x, y) => x[0] - y[0]);
  return { persons, items, max: items.map(x => maxOf.get(x) as number), answers };
}

/* ── Rasch: the partial credit model by JML ──────────────────────────────────────────────────────────────────────── */

/** the category probabilities of a partial-credit item with thresholds δ at θ */
function pcm(theta: number, delta: readonly number[]): number[] {
  const s = [0];
  for (let h = 0; h < delta.length; h++) s.push((s[h] as number) + theta - (delta[h] as number));
  const top = Math.max(...s);
  const e = s.map(x => Math.exp(x - top));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map(x => x / sum);
}
const meanOf = (p: readonly number[]): number => p.reduce((a, q, h) => a + h * q, 0);
const varOf = (p: readonly number[]): number => {
  const m = meanOf(p);
  return p.reduce((a, q, h) => a + (h - m) * (h - m) * q, 0);
};

/** θ such that the expected score over the items equals r (0 < r < the most), by guarded Newton steps */
function solveTheta(r: number, items: readonly (readonly number[])[], start: number): { theta: number; info: number } {
  let theta = clamp(start, -10, 10);
  for (let k = 0; k < 200; k++) {
    let e = 0,
      v = 0;
    for (const d of items) {
      const p = pcm(theta, d);
      e += meanOf(p);
      v += varOf(p);
    }
    const step = clamp((r - e) / Math.max(v, 1e-9), -1, 1);
    theta = clamp(theta + step, -10, 10);
    if (Math.abs(step) < 1e-10) return { theta, info: v };
  }
  let v = 0;
  for (const d of items) v += varOf(pcm(theta, d));
  return { theta, info: v };
}

export function rasch(rs: readonly ItemResponse[], opts: IrtOptions = {}): IrtResult | IrtProblem {
  const prep = prepare(rs);
  if (typeof prep === 'string') return prep;
  const maxIter = opts.maxIterations ?? 2000;
  const tol = opts.tolerance ?? 1e-7;
  const { persons, items, max, answers } = prep;
  const I = items.length;
  // rescore each item over the categories it has: raw score → category 0..k
  const seen: Set<number>[] = items.map(() => new Set());
  for (const a of answers) for (const [i, x] of a) seen[i]?.add(x);
  const raw: number[][] = seen.map(s => [...s].sort((x, y) => x - y));
  const cat = raw.map(r => new Map(r.map((x, k) => [x, k])));
  const k = raw.map(r => r.length - 1);
  const X: (readonly [number, number])[][] = answers.map(a => a.map(([i, x]) => [i, cat[i]?.get(x) as number] as const));
  /** per item: [person, category] */
  const byItem: [number, number][][] = items.map(() => []);
  X.forEach((a, p) => {
    for (const [i, x] of a) byItem[i]?.push([p, x]);
  });

  // left out: items with one category; learners at an extreme; again until nothing changes
  const itemOn = k.map(x => x > 0);
  const personOn = persons.map(() => true);
  for (let changed = true; changed;) {
    changed = false;
    for (let p = 0; p < persons.length; p++) {
      if (!personOn[p]) continue;
      let r = 0,
        most = 0;
      for (const [i, x] of X[p] as [number, number][])
        if (itemOn[i]) {
          r += x;
          most += k[i] as number;
        }
      if (most === 0 || r === 0 || r === most) {
        personOn[p] = false;
        changed = true;
      }
    }
    for (let i = 0; i < I; i++) {
      if (!itemOn[i]) continue;
      // every threshold needs answers on both sides of it among the learners calibrated
      const atLeast = new Array<number>((k[i] as number) + 1).fill(0);
      let n = 0;
      for (const [p, x] of byItem[i] as [number, number][])
        if (personOn[p]) {
          n += 1;
          atLeast[x] = (atLeast[x] as number) + 1;
        }
      for (let h = (k[i] as number) - 1; h >= 0; h--) atLeast[h] = (atLeast[h] as number) + (atLeast[h + 1] as number);
      let bad = n === 0;
      for (let h = 1; h <= (k[i] as number) && !bad; h++) if (atLeast[h] === 0 || atLeast[h] === n) bad = true;
      if (bad) {
        itemOn[i] = false;
        changed = true;
      }
    }
  }
  const active = items.map((_, i) => i).filter(i => itemOn[i]);
  if (active.length < 2) return 'irt_items';
  const cal = persons.map((_, p) => p).filter(p => personOn[p]);
  if (cal.length < 2) return 'irt_items';

  // observed counts at or above each threshold, over the calibrated learners
  const obs: number[][] = k.map(x => new Array<number>(x + 1).fill(0));
  const n: number[] = k.map(() => 0);
  for (const p of cal)
    for (const [i, x] of X[p] as [number, number][])
      if (itemOn[i]) {
        n[i] = (n[i] as number) + 1;
        for (let h = 1; h <= x; h++) (obs[i] as number[])[h] = ((obs[i] as number[])[h] as number) + 1;
      }
  // starting values
  const delta: number[][] = k.map((kk, i) => {
    const counts = new Array<number>(kk + 1).fill(0);
    for (const [p, x] of byItem[i] as [number, number][]) if (personOn[p]) counts[x] = (counts[x] as number) + 1;
    return Array.from({ length: kk }, (_, h) => Math.log(((counts[h] as number) + 0.5) / ((counts[h + 1] as number) + 0.5)));
  });
  const theta: number[] = persons.map(() => 0);
  const scoreOf = (p: number): { r: number; most: number } => {
    let r = 0,
      most = 0;
    for (const [i, x] of X[p] as [number, number][])
      if (itemOn[i]) {
        r += x;
        most += k[i] as number;
      }
    return { r, most };
  };
  for (const p of cal) {
    const { r, most } = scoreOf(p);
    theta[p] = Math.log((r + 0.5) / (most - r + 0.5));
  }

  let iterations = 0;
  let converged = false;
  for (; iterations < maxIter;) {
    iterations++;
    let change = 0;
    // items: each threshold towards its observed count
    for (const i of active) {
      const kk = k[i] as number;
      const exp = new Array<number>(kk + 1).fill(0);
      const inf = new Array<number>(kk + 1).fill(0);
      for (const [p] of byItem[i] as [number, number][]) {
        if (!personOn[p]) continue;
        const pr = pcm(theta[p] as number, delta[i] as number[]);
        let ge = 0;
        for (let h = kk; h >= 1; h--) {
          ge += pr[h] as number;
          exp[h] = (exp[h] as number) + ge;
          inf[h] = (inf[h] as number) + ge * (1 - ge);
        }
      }
      for (let h = 1; h <= kk; h++) {
        const step = clamp(((exp[h] as number) - ((obs[i] as number[])[h] as number)) / Math.max(inf[h] as number, 1e-9), -1, 1);
        (delta[i] as number[])[h - 1] = ((delta[i] as number[])[h - 1] as number) + step;
        change = Math.max(change, Math.abs(step));
      }
    }
    // centre the thresholds on 0 (the scale's origin)
    let sum = 0,
      count = 0;
    for (const i of active)
      for (const d of delta[i] as number[]) {
        sum += d;
        count++;
      }
    const shift = sum / count;
    for (const i of active) delta[i] = (delta[i] as number[]).map(d => d - shift);
    // persons: each θ towards its score
    for (const p of cal) {
      const { r } = scoreOf(p);
      let e = 0,
        v = 0;
      for (const [i] of X[p] as [number, number][]) {
        if (!itemOn[i]) continue;
        const pr = pcm(theta[p] as number, delta[i] as number[]);
        e += meanOf(pr);
        v += varOf(pr);
      }
      const step = clamp((r - e) / Math.max(v, 1e-9), -1, 1);
      theta[p] = (theta[p] as number) + step;
      change = Math.max(change, Math.abs(step));
    }
    if (change < tol) {
      converged = true;
      break;
    }
  }
  // Wright's (L−1)/L correction of JML's bias: the thresholds shrink towards their centre (0), the learners follow
  if (opts.biasCorrection !== false) {
    const f = (active.length - 1) / active.length;
    for (const i of active) delta[i] = (delta[i] as number[]).map(d => d * f);
    for (const p of cal) {
      const ds = (X[p] as [number, number][]).filter(([i]) => itemOn[i]).map(([i]) => delta[i] as number[]);
      theta[p] = solveTheta(scoreOf(p).r, ds, theta[p] as number).theta;
    }
  }

  // every learner measured against the calibrated items (an extreme score 0.3 points in from its end)
  const out = new Map<string, IrtPerson>();
  const totalMax = active.reduce((a, i) => a + (max[i] as number), 0);
  const expectedAt = (t: number): number =>
    active.reduce((a, i) => a + pcm(t, delta[i] as number[]).reduce((s, q, h) => s + q * ((raw[i] as number[])[h] as number), 0), 0) /
    totalMax;
  for (let p = 0; p < persons.length; p++) {
    const mine = (X[p] as [number, number][]).filter(([i]) => itemOn[i]);
    if (!mine.length) continue;
    const ds = mine.map(([i]) => delta[i] as number[]);
    const { r, most } = scoreOf(p);
    const extreme = r === 0 || r === most;
    const target = r === 0 ? 0.3 : r === most ? most - 0.3 : r;
    const { theta: t, info } = personOn[p] && !extreme ? { theta: theta[p] as number, info: 0 } : solveTheta(target, ds, 0);
    const information = personOn[p] && !extreme ? ds.reduce((a, d) => a + varOf(pcm(t, d)), 0) : info;
    out.set(persons[p] as string, { theta: t, se: 1 / Math.sqrt(Math.max(information, 1e-9)), expected: expectedAt(t), extreme });
  }

  // the likelihood and each item's fit, over the calibrated learners
  let ll = 0;
  const stats: IrtItemStat[] = [];
  const fit = new Map<number, { z2: number; w: number; y2: number; m: number }>();
  for (const p of cal)
    for (const [i, x] of X[p] as [number, number][]) {
      if (!itemOn[i]) continue;
      const pr = pcm(theta[p] as number, delta[i] as number[]);
      ll += Math.log(Math.max(pr[x] as number, 1e-300));
      const e = meanOf(pr);
      const w = Math.max(varOf(pr), 1e-12);
      const f = fit.get(i) ?? { z2: 0, w: 0, y2: 0, m: 0 };
      fit.set(i, { z2: f.z2 + ((x - e) * (x - e)) / w, w: f.w + w, y2: f.y2 + (x - e) * (x - e), m: f.m + 1 });
    }
  for (const i of active) {
    const f = fit.get(i) ?? { z2: 0, w: 1, y2: 0, m: 1 };
    const ds = delta[i] as number[];
    stats.push({
      item: items[i] as string,
      max: max[i] as number,
      responses: n[i] as number,
      difficulty: ds.reduce((a, b) => a + b, 0) / ds.length,
      ...(ds.length > 1 ? { thresholds: [...ds] } : {}),
      infit: f.y2 / f.w,
      outfit: f.z2 / f.m,
    });
  }
  return {
    model: 'rasch',
    converged,
    iterations,
    logLikelihood: ll,
    items: stats,
    excludedItems: items.filter((_, i) => !itemOn[i]),
    persons: out,
  };
}

/* ── 2PL by marginal maximum likelihood (EM) ─────────────────────────────────────────────────────────────────────── */

const NODES = 41;
const QUAD: readonly number[] = Array.from({ length: NODES }, (_, q) => -4 + (8 * q) / (NODES - 1));
const PRIOR: readonly number[] = (() => {
  const w = QUAD.map(x => Math.exp((-x * x) / 2));
  const s = w.reduce((a, b) => a + b, 0);
  return w.map(x => x / s);
})();
/** the spread of the lognormal prior on the discrimination */
const LOG_A_SD = 0.5;
const sigmoid = (z: number): number => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

export function twoPl(rs: readonly ItemResponse[], opts: IrtOptions = {}): IrtResult | IrtProblem {
  const prep = prepare(rs);
  if (typeof prep === 'string') return prep;
  if (prep.max.some(m => m !== 1)) return 'irt_dichotomous';
  const maxIter = opts.maxIterations ?? 2000;
  const tol = opts.tolerance ?? 1e-5;
  const { persons, items, answers } = prep;
  const I = items.length;
  // an item all right or all wrong carries no information
  const right = new Array<number>(I).fill(0);
  const n = new Array<number>(I).fill(0);
  for (const a of answers)
    for (const [i, x] of a) {
      n[i] = (n[i] as number) + 1;
      right[i] = (right[i] as number) + x;
    }
  const itemOn = items.map((_, i) => (right[i] as number) > 0 && (right[i] as number) < (n[i] as number));
  const active = items.map((_, i) => i).filter(i => itemOn[i]);
  if (active.length < 2) return 'irt_items';
  const X = answers.map(a => a.filter(([i]) => itemOn[i]));
  const who = persons.map((_, p) => p).filter(p => (X[p] as unknown[]).length > 0);

  const logA = items.map(() => 0);
  const c = items.map((_, i) => {
    const pr = ((right[i] as number) + 0.5) / ((n[i] as number) + 1);
    return Math.log(pr / (1 - pr)) * 1.7;
  });
  let iterations = 0;
  let converged = false;
  let ll = -Infinity;
  const posterior: number[][] = persons.map(() => new Array<number>(NODES).fill(0));
  const eStep = (): number => {
    let total = 0;
    for (const p of who) {
      const lq = QUAD.map((q, j) => {
        let s = Math.log(PRIOR[j] as number);
        for (const [i, x] of X[p] as [number, number][]) {
          const pr = sigmoid(Math.exp(logA[i] as number) * q + (c[i] as number));
          s += Math.log(Math.max(x ? pr : 1 - pr, 1e-300));
        }
        return s;
      });
      const top = Math.max(...lq);
      const e = lq.map(v => Math.exp(v - top));
      const sum = e.reduce((a, b) => a + b, 0);
      total += top + Math.log(sum);
      posterior[p] = e.map(v => v / sum);
    }
    return total;
  };
  for (; iterations < maxIter;) {
    iterations++;
    const next = eStep();
    // expected counts per item and node
    const nq = items.map(() => new Array<number>(NODES).fill(0));
    const rq = items.map(() => new Array<number>(NODES).fill(0));
    for (const p of who)
      for (const [i, x] of X[p] as [number, number][]) {
        const w = posterior[p] as number[];
        for (let j = 0; j < NODES; j++) {
          (nq[i] as number[])[j] = ((nq[i] as number[])[j] as number) + (w[j] as number);
          if (x) (rq[i] as number[])[j] = ((rq[i] as number[])[j] as number) + (w[j] as number);
        }
      }
    // M-step: each item's log a and intercept by Fisher scoring
    let change = 0;
    for (const i of active) {
      for (let s = 0; s < 25; s++) {
        const a = Math.exp(logA[i] as number);
        let gA = -(logA[i] as number) / (LOG_A_SD * LOG_A_SD),
          gC = 0,
          iAA = 1 / (LOG_A_SD * LOG_A_SD),
          iAC = 0,
          iCC = 1e-9;
        for (let j = 0; j < NODES; j++) {
          const q = QUAD[j] as number;
          const nn = (nq[i] as number[])[j] as number;
          const rr = (rq[i] as number[])[j] as number;
          const pr = sigmoid(a * q + (c[i] as number));
          const res = rr - nn * pr;
          const w = nn * pr * (1 - pr);
          gA += res * a * q;
          gC += res;
          iAA += w * a * q * a * q;
          iAC += w * a * q;
          iCC += w;
        }
        const det = iAA * iCC - iAC * iAC;
        if (!(det > 1e-12)) break;
        const dA = clamp((iCC * gA - iAC * gC) / det, -1, 1);
        const dC = clamp((iAA * gC - iAC * gA) / det, -1, 1);
        logA[i] = clamp((logA[i] as number) + dA, Math.log(0.05), Math.log(6));
        c[i] = clamp((c[i] as number) + dC, -20, 20);
        change = Math.max(change, Math.abs(dA), Math.abs(dC));
        if (Math.abs(dA) < 1e-9 && Math.abs(dC) < 1e-9) break;
      }
    }
    const llChange = Math.abs(next - ll);
    ll = next;
    if (change < tol && llChange < 1e-6) {
      converged = true;
      break;
    }
  }
  ll = eStep();
  const out = new Map<string, IrtPerson>();
  const expectedAt = (t: number): number =>
    active.reduce((s, i) => s + sigmoid(Math.exp(logA[i] as number) * t + (c[i] as number)), 0) / active.length;
  for (const p of who) {
    const w = posterior[p] as number[];
    const theta = QUAD.reduce((s, q, j) => s + q * (w[j] as number), 0);
    const se = Math.sqrt(QUAD.reduce((s, q, j) => s + (q - theta) * (q - theta) * (w[j] as number), 0));
    out.set(persons[p] as string, { theta, se, expected: expectedAt(theta), extreme: false });
  }
  return {
    model: '2pl',
    converged,
    iterations,
    logLikelihood: ll,
    items: active.map(i => {
      const a = Math.exp(logA[i] as number);
      return { item: items[i] as string, max: 1, responses: n[i] as number, difficulty: -(c[i] as number) / a, discrimination: a };
    }),
    excludedItems: items.filter((_, i) => !itemOn[i]),
    persons: out,
  };
}

/** The model named, over the responses. */
export const estimate = (model: IrtModel, rs: readonly ItemResponse[], opts?: IrtOptions): IrtResult | IrtProblem =>
  model === 'rasch' ? rasch(rs, opts) : twoPl(rs, opts);
