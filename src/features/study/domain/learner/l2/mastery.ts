/**
 * L2: the state of each learnable, from its evidence (design doc D §3, mastery criteria; settings
 * learning.mastery.autonomous_threshold, learning.mastery.min_families, learning.mastery.min_days,
 * learning.recheck.days). Mastery comes only from independent evidence (independent, graded, diagnostic; a repeat counts
 * half): the posterior is a Beta(1, 1) mean over the counted pieces. Help is tracked apart, as autonomy. Labels once
 * reached keep their date: nothing is "lost" in a way that reads as a penalty; an old label reads "needs a check".
 */
import type { Evidence } from './evidence.ts';

export const MASTERY_VERSION = 1;

export interface MasteryRules {
  /** posterior for "applies on their own" (teacher range 0.75–0.95, default 0.85) */
  readonly threshold: number;
  /** independent successes in at least this many families … */
  readonly minFamilies: number;
  /** … on at least this many days */
  readonly minDays: number;
  /** the retention horizons in days; the last one is when a label needs a check */
  readonly recheckDays: readonly number[];
}

export const DEFAULT_MASTERY_RULES: MasteryRules = Object.freeze({
  threshold: 0.85,
  minFamilies: 2,
  minDays: 2,
  recheckDays: Object.freeze([1, 7, 21, 35]),
});

export type MasteryLabel = 'seen' | 'recognises' | 'recalls' | 'applies_with_help' | 'applies' | 'retains' | 'needs_check';

export interface LearnableState {
  readonly learnable: string;
  readonly subject: string;
  /** mean of Beta(1 + right, 1 + wrong) over the counted independent evidence (weights w) */
  readonly posterior: number;
  /** counted independent pieces (sum of weights) */
  readonly n: number;
  /** of the supported pieces, the share right, and the lowest hint level that still led to a right answer */
  readonly help: { readonly n: number; readonly ok: number; readonly lowest: number | null };
  readonly invalid: number;
  /** label → the day it was first reached */
  readonly reached: Readonly<Partial<Record<MasteryLabel, string>>>;
  /** the labels in force now (sorted in the order of MasteryLabel) */
  readonly labels: readonly MasteryLabel[];
  readonly lastIndependent: string | null;
}

const ORDER: readonly MasteryLabel[] = ['seen', 'recognises', 'recalls', 'applies_with_help', 'applies', 'retains', 'needs_check'];
const STRICT = new Set(['independent', 'graded', 'diagnostic', 'repeat']);
const DAY = 86_400_000;
const r3 = (x: number): number => Math.round(x * 1000) / 1000;

/** The state of every learnable, sorted by subject then learnable. `asOf` (epoch ms): the moment "needs a check" is judged
    at — the latest evidence when not given, so a rebuild is deterministic. */
export function masteryOf(evidence: readonly Evidence[], rules: MasteryRules = DEFAULT_MASTERY_RULES, asOf?: number): LearnableState[] {
  const by = new Map<string, Evidence[]>();
  for (const e of evidence) {
    const k = `${e.subject}|${e.learnable}`;
    const xs = by.get(k);
    if (xs) xs.push(e);
    else by.set(k, [e]);
  }
  const now = asOf ?? evidence.reduce((m, e) => Math.max(m, e.at), 0);
  const horizon = (rules.recheckDays[rules.recheckDays.length - 1] ?? 35) * DAY;
  const firstRetain = rules.recheckDays.find(d => d >= 7) ?? 7;
  const out: LearnableState[] = [];
  for (const [k, xs] of [...by.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const subject = k.slice(0, k.indexOf('|')),
      learnable = k.slice(k.indexOf('|') + 1);
    let right = 0,
      wrong = 0;
    const reached: Partial<Record<MasteryLabel, string>> = {};
    const mark = (l: MasteryLabel, day: string): void => {
      if (reached[l] === undefined) reached[l] = day;
    };
    const okFamilies = new Set<string>(),
      okDays = new Set<string>();
    let firstOkAt: number | null = null,
      lastIndependent: Evidence | null = null;
    let helpN = 0,
      helpOk = 0,
      lowest: number | null = null,
      invalid = 0;
    for (const e of xs) {
      if (e.condition === 'invalid') {
        invalid++;
        continue;
      }
      mark('seen', e.day);
      if (e.condition === 'supported') {
        helpN++;
        if (e.ok) {
          helpOk++;
          lowest = lowest === null ? e.help : Math.min(lowest, e.help);
          if (e.help <= 3) mark('applies_with_help', e.day);
        }
        continue;
      }
      if (!e.counted || !STRICT.has(e.condition)) continue;
      if (e.ok) right += e.w;
      else wrong += e.w;
      lastIndependent = e;
      const post = (1 + right) / (2 + right + wrong);
      if (e.ok) {
        okFamilies.add(e.family);
        okDays.add(e.day);
        if (e.kind === 'card') mark('recalls', e.day);
        if (post >= 0.7) mark('recognises', e.day);
        if (firstOkAt === null) firstOkAt = e.at;
        else if (e.at - firstOkAt >= firstRetain * DAY) mark('retains', e.day);
        if (post >= rules.threshold && okFamilies.size >= rules.minFamilies && okDays.size >= rules.minDays) mark('applies', e.day);
      }
    }
    const posterior = (1 + right) / (2 + right + wrong);
    const labels = new Set<MasteryLabel>(Object.keys(reached) as MasteryLabel[]);
    if (lastIndependent && now - lastIndependent.at > horizon && (labels.has('applies') || labels.has('retains')))
      labels.add('needs_check');
    // its evidence is invalid (⚑, the app in the way), alone or beside practice only: it is checked again
    if (invalid > 0 && right + wrong === 0) labels.add('needs_check');
    out.push(
      Object.freeze({
        learnable,
        subject,
        posterior: r3(posterior),
        n: r3(right + wrong),
        help: { n: helpN, ok: helpOk, lowest },
        invalid,
        reached,
        labels: ORDER.filter(l => labels.has(l)),
        lastIndependent: lastIndependent?.day ?? null,
      }),
    );
  }
  return out;
}
