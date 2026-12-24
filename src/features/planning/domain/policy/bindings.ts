/**
 * A tenant's pedagogy bindings (plan LX-PED, docs/adr/064): the defaults of the catalogue (the policy «noema self-study»,
 * LX-PED0), the tenant's own draft over them, the checks of a binding (myths are never bound; the law's rules never
 * run), the coverage of every term and what publishing freezes. Pure.
 */
import type { CatalogBinding } from '../../../../contracts/pedagogy.ts';
import {
  ACTING_COVERAGE,
  FORBIDDEN_RULES,
  MAX_PRIORITY,
  RUNTIME_COVERAGE,
  type CoverageCounts,
  type PedagogyBinding,
  type SavedBinding,
  type TermStanding,
} from '../../../../contracts/pedagogy-runtime.ts';
import { SELF_STUDY_POLICY } from '../../../agents/domain/policy.ts';

/** What the run time needs to know of the catalogue: a term's axis, and an axis's selection (myths: never). */
export interface TermLookup {
  term(id: string): { readonly id: string; readonly axis: string } | undefined;
  /** required, derived or never (the myth axis) */
  selection(axis: string): string | undefined;
}

export const isMyth = (c: TermLookup, term: string): boolean => {
  const t = c.term(term);
  return t !== undefined && (t.axis === 'myth' || c.selection(t.axis) === 'never');
};

/**
 * The catalogue's bindings with the priorities of the self-study policy (a binding takes the priority of the self-study
 * term that runs its rules; one that runs none comes after them, at 50).
 */
export function defaultBindings(catalog: readonly CatalogBinding[]): PedagogyBinding[] {
  return catalog
    .map(b => {
      const own = SELF_STUDY_POLICY.bindings.filter(s => s.rules.some(r => b.rules.includes(r))).map(s => s.priority);
      return { term: b.term, rules: [...b.rules], priority: own.length ? Math.min(...own) : 50, coverage: b.coverage };
    })
    .sort(byPriority);
}

export const byPriority = (a: PedagogyBinding, b: PedagogyBinding): number =>
  a.priority - b.priority || (a.term < b.term ? -1 : a.term > b.term ? 1 : 0);

export type BindingOrigin = 'default' | 'tenant';
export interface EffectiveBinding extends PedagogyBinding {
  readonly origin: BindingOrigin;
  readonly revision?: number;
  readonly savedAt?: number;
}

/** The draft: the defaults, each replaced by the tenant's own binding of the same term, and the tenant's other terms. */
export function draftBindings(defaults: readonly PedagogyBinding[], saved: readonly SavedBinding[]): EffectiveBinding[] {
  const own = new Map(saved.map(s => [s.term, s]));
  const out: EffectiveBinding[] = defaults.filter(d => !own.has(d.term)).map(d => ({ ...d, origin: 'default' as const }));
  for (const s of saved)
    out.push({
      term: s.term,
      rules: s.rules,
      priority: s.priority,
      coverage: s.coverage,
      ...(s.pendingReason !== undefined ? { pendingReason: s.pendingReason } : {}),
      origin: 'tenant',
      revision: s.revision,
      savedAt: s.savedAt,
    });
  return out.sort(byPriority);
}

/** Why a binding cannot be saved (a reason code, input.constraint's rule), or null. */
export function bindingProblem(b: PedagogyBinding, c: TermLookup): string | null {
  const t = c.term(b.term);
  if (!t) return 'unknown_term';
  if (isMyth(c, b.term)) return 'myth';
  if (b.rules.some(r => FORBIDDEN_RULES.includes(r))) return 'law';
  if (new Set(b.rules).size !== b.rules.length) return 'duplicate_rule';
  if (!Number.isInteger(b.priority) || b.priority < 1 || b.priority > MAX_PRIORITY) return 'priority';
  if (ACTING_COVERAGE.includes(b.coverage) && b.rules.length === 0) return 'rules_required';
  if ((b.coverage === 'pending') !== (b.pendingReason !== undefined && b.pendingReason.trim() !== '')) return 'pending_reason';
  return null;
}

export function coverageCounts(bindings: readonly PedagogyBinding[]): CoverageCounts {
  const n: Record<string, number> = Object.fromEntries(RUNTIME_COVERAGE.map(c => [c, 0]));
  for (const b of bindings) n[b.coverage] = (n[b.coverage] ?? 0) + 1;
  return {
    executable: n['executable'] ?? 0,
    constraint: n['constraint'] ?? 0,
    rationale: n['rationale'] ?? 0,
    counterexample: n['counterexample'] ?? 0,
    pending: n['pending'] ?? 0,
  };
}

/** A term's standing in a set of bindings: its coverage, a myth (never), or a label (no binding: only a design label). */
export function standingOf(term: string, bindings: ReadonlyMap<string, PedagogyBinding>, c: TermLookup): TermStanding {
  if (isMyth(c, term)) return 'myth';
  return bindings.get(term)?.coverage ?? 'label';
}

/** The binding a policy keeps (no bookkeeping). */
export const frozen = (b: PedagogyBinding): PedagogyBinding => ({
  term: b.term,
  rules: [...b.rules],
  priority: b.priority,
  coverage: b.coverage,
  ...(b.pendingReason !== undefined ? { pendingReason: b.pendingReason } : {}),
});

/** Semantic versions compared (1.10.0 after 1.9.0). */
export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}
