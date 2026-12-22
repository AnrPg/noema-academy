/**
 * L4 of the learner model: what the lower layers suggest doing next — proposals only, never a decision (the planner and
 * the governor decide, PR 3 onward, with a decision record). In this first version:
 *  · check: learnables whose labels need a check (old evidence, or only invalidated evidence);
 *  · independent: learnables right so far only with help, which need an independent try before they can count;
 *  · remediate: learnables with at least two wrong answers read the same way, with the first card of their strongest
 *    candidate (taxonomy), comparison tables, distinguish exercises and debug playbooks first (ADR 026).
 */
import { familyOf, subtypeOf } from '../../../../../contracts/errors/index.ts';
import type { LearnableState } from '../l2/mastery.ts';
import type { ErrorReading } from '../l3/interpretation.ts';

export const PLAN_VERSION = 1;

export interface Remediation {
  readonly subject: string;
  readonly learnable: string;
  readonly subtype: string;
  readonly card: string;
  /** how many wrong answers point there */
  readonly n: number;
}
export interface LearnerPlan {
  readonly check: readonly string[];
  readonly independent: readonly string[];
  readonly remediate: readonly Remediation[];
}

const key = (s: { readonly subject: string; readonly learnable: string }): string => `${s.subject}|${s.learnable}`;

export function planOf(states: readonly LearnableState[], readings: readonly ErrorReading[]): LearnerPlan {
  const check = states.filter(s => s.labels.includes('needs_check')).map(key);
  const independent = states.filter(s => s.n === 0 && s.help.ok > 0).map(key);
  const tally = new Map<string, { subject: string; learnable: string; subtype: string; n: number }>();
  for (const r of readings) {
    const top = r.candidates[0];
    if (!top || top.source === 'cats') continue;
    const k = `${r.subject}|${r.learnable}|${top.subtype}`;
    const t = tally.get(k) ?? { subject: r.subject, learnable: r.learnable, subtype: top.subtype, n: 0 };
    t.n++;
    tally.set(k, t);
  }
  const remediate: Remediation[] = [];
  for (const t of tally.values()) {
    if (t.n < 2) continue;
    const s = subtypeOf(t.subtype);
    const card = s?.card ?? (s?.family ? familyOf(s.family)?.card : undefined);
    if (!card) continue;
    remediate.push({ ...t, card });
  }
  remediate.sort((a, b) => b.n - a.n || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.subtype < b.subtype ? -1 : 1));
  return { check: check.sort(), independent: independent.sort(), remediate };
}
