/**
 * The coverage of a locale facade (docs/language-packs.md §3.1): per tier, how many addresses the master has and how many
 * the facade translates. ONE shape for both sides: tools/lang_facade.py (facade-course.ts coverage) writes it into
 * facades/<locale>/facade.json and the build carries it to course.expl.<locale>.js; the runtime (lang-native.ts
 * facadeUsable) reads it to decide whether a facade may be offered.
 */

/** {total, done, stale, missing} of one tier */
export interface Coverage {
  total: number;
  done: number;
  stale: number;
  missing: number;
}
/** {tier: Coverage}, tiers "1" … "3" */
export type CoverageByTier = Record<string, Coverage>;

/** Is Tier 1 complete? No address missing (stale ones are still shown until refreshed); no coverage = trusted. Older
 *  manifests may say `tier1: true` or a fraction. */
export function tier1Complete(cov: Readonly<Record<string, unknown>> | null | undefined): boolean {
  const t = cov ? (cov['1'] ?? cov.tier1) : undefined;
  if (t == null || t === true) return true;
  if (typeof t === 'number') return t >= 1;
  if (typeof t !== 'object') return false;
  const c = t as Partial<Coverage>;
  return !((c.missing ?? 0) > 0) && (c.done || 0) + (c.stale || 0) >= (c.total || 0);
}
