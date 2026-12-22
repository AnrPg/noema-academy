/**
 * L3 of the learner model: what a wrong answer may mean, in the terms of the error ontology (ADR 026; design doc E §5).
 * Each wrong answer gets its candidate failure subtypes, each with where it came from and a weight:
 *
 *  tag     the error tag of the option chosen (whyTags, written with the exercise)          high
 *  (trap)  the exam trap's option was chosen: the answer points at its misconception (O5), whatever the subtype
 *  self    the learner's “what happened?” (didn't know → D01, confused → D13, …)            a self-report, lower
 *  signal  attempt v2 (fast and sure → premature_commit, overconfidence; slow with many hints → weak_encoding)   low
 *  cats    the categories of the learnable's knowledge points (crosswalk)                    prior only
 *
 * These are candidates, never conclusions: the hypotheses (LX-DIAG) weigh them with probes. The misconception map counts
 * the misconceptions the learner's answers point at.
 */
import { causePriors, expectedForCats, isFailureSubtype } from '../../../../../contracts/errors/index.ts';
import { exerciseIn, learnableIn, type ContentIndex } from '../l0/content.ts';
import type { Observation } from '../l0/observations.ts';
import type { Evidence } from '../l2/evidence.ts';

export const INTERPRETATION_VERSION = 1;

export type CandidateSource = 'tag' | 'self' | 'signal' | 'cats';
export interface Candidate {
  readonly subtype: string;
  readonly source: CandidateSource;
  readonly weight: number;
}
export interface ErrorReading {
  /** the wrong answer's id */
  readonly answer: string;
  readonly subject: string;
  readonly item: string;
  readonly learnable: string;
  readonly day: string;
  readonly candidates: readonly Candidate[];
  readonly misconception?: string;
  /** the learner's own “what happened?” */
  readonly reported?: string;
  /** cause → prior, from the strongest candidates */
  readonly causes: Readonly<Record<string, number>>;
}

export const SOURCE_WEIGHT: Readonly<Record<CandidateSource, number>> = Object.freeze({ tag: 0.9, self: 0.6, signal: 0.3, cats: 0.2 });

/** “What happened?” → the subtypes it points at. */
const REPORTED: Readonly<Record<string, readonly string[]>> = {
  didnt_know: ['weak_encoding'],
  confused: ['near_neighbor_swap'],
  not_noticed: ['skimming'],
  thought_other: ['semantic_overgeneralization'],
  interface: ['interface_barrier'],
};

const r3 = (x: number): number => Math.round(x * 1000) / 1000;

function causesOf(cands: readonly Candidate[]): Record<string, number> {
  const best = cands.reduce((m, c) => Math.max(m, c.weight), 0);
  const top = cands.filter(c => c.weight === best);
  const out: Record<string, number> = {};
  for (const c of top) for (const [d, p] of Object.entries(causePriors(c.subtype))) out[d] = (out[d] ?? 0) + p / top.length;
  return Object.fromEntries(
    Object.keys(out)
      .sort()
      .map(d => [d, r3(out[d] ?? 0)]),
  );
}

/** The reading of every wrong answer that counts (not invalid), in log order. */
export function readErrors(obs: readonly Observation[], evidence: readonly Evidence[], content?: ContentIndex): ErrorReading[] {
  const byId = new Map(obs.map(o => [o.id, o]));
  const reported = new Map<string, string>();
  const latest = new Map<string, string>();
  for (const o of obs) {
    const k = `${o.subject ?? ''}|${o.item ?? ''}`;
    if (o.kind === 'answer') latest.set(k, o.id);
    else if (o.kind === 'cause' && o.label) {
      const a = o.ref ?? latest.get(k);
      if (a) reported.set(a, o.label);
    }
  }
  const out: ErrorReading[] = [];
  for (const e of evidence) {
    // practice after the solution was shown (after_reveal) has no diagnostic weight: it stays in the trace, unread
    if (e.ok || e.condition === 'invalid' || e.condition === 'after_reveal' || e.kind !== 'answer') continue;
    const o = byId.get(e.id);
    if (!o) continue;
    const ex = exerciseIn(content, e.subject, e.item);
    const cands = new Map<string, Candidate>();
    const add = (subtype: string, source: CandidateSource): void => {
      if (!isFailureSubtype(subtype)) return;
      const w = SOURCE_WEIGHT[source];
      const had = cands.get(subtype);
      if (!had || had.weight < w) cands.set(subtype, { subtype, source, weight: w });
    };
    let misconception: string | undefined;
    const choice = typeof o.choice === 'number' ? o.choice : undefined;
    if (choice !== undefined && ex) {
      const tag = ex.whyTags?.[choice];
      if (tag?.failure) add(tag.failure, 'tag');
      if (tag?.misconception) misconception = tag.misconception;
      if (ex.trap?.option === choice && ex.trap.misconception) misconception ??= ex.trap.misconception;
    }
    const said = reported.get(e.id);
    for (const s of said ? (REPORTED[said] ?? []) : []) add(s, 'self');
    if (o.conf === 'sure' && o.ms !== undefined && o.ms < 4000) {
      add('premature_commit', 'signal');
      add('overconfidence', 'signal');
    } else if (o.conf === 'sure') add('overconfidence', 'signal');
    if ((o.hints ?? 0) >= 3 && o.ms !== undefined && o.ms > 60_000) add('weak_encoding', 'signal');
    if ((o.changes ?? 0) >= 2) add('second_guessing_error', 'signal');
    for (const s of expectedForCats(learnableIn(content, e.subject, e.learnable)?.cats ?? []).subtypes) add(s, 'cats');
    const candidates = [...cands.values()].sort((a, b) => b.weight - a.weight || (a.subtype < b.subtype ? -1 : 1));
    out.push(
      Object.freeze({
        answer: e.id,
        subject: e.subject,
        item: e.item,
        learnable: e.learnable,
        day: e.day,
        candidates,
        ...(misconception ? { misconception } : {}),
        ...(said ? { reported: said } : {}),
        causes: causesOf(candidates),
      }),
    );
  }
  return out;
}

export interface MisconceptionEntry {
  readonly misconception: string;
  readonly subject: string;
  /** answers that point at it */
  readonly n: number;
  readonly items: readonly string[];
  readonly learnables: readonly string[];
  readonly first: string;
  readonly last: string;
}

/** The learner's misconception map: every misconception their wrong answers point at, most frequent first. */
export function misconceptionMap(readings: readonly ErrorReading[]): MisconceptionEntry[] {
  const by = new Map<string, { subject: string; n: number; items: Set<string>; learnables: Set<string>; first: string; last: string }>();
  for (const r of readings) {
    if (!r.misconception) continue;
    const k = `${r.subject}|${r.misconception}`;
    const m = by.get(k) ?? { subject: r.subject, n: 0, items: new Set<string>(), learnables: new Set<string>(), first: r.day, last: r.day };
    m.n++;
    m.items.add(r.item);
    m.learnables.add(r.learnable);
    if (r.day < m.first) m.first = r.day;
    if (r.day > m.last) m.last = r.day;
    by.set(k, m);
  }
  return [...by.entries()]
    .map(([k, m]) => ({
      misconception: k.slice(k.indexOf('|') + 1),
      subject: m.subject,
      n: m.n,
      items: [...m.items].sort(),
      learnables: [...m.learnables].sort(),
      first: m.first,
      last: m.last,
    }))
    .sort((a, b) => b.n - a.n || (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : a.misconception < b.misconception ? -1 : 1));
}
