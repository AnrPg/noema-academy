/**
 * Objective taxonomies (plan PD2-PLAN, docs/adr/060): the catalogue's sub-axis `objective-taxonomy` inside the planning
 * model (revised Bloom, SOLO, Webb's DOK, Fink, Marzano; docs/adr/055). A learning outcome placed on a taxonomy names a
 * level along each dimension the taxonomy's term declares (revised Bloom: a cognitive process and a kind of knowledge).
 * Pure: the release is passed in.
 */
import { OBJECTIVE_TAXONOMY, type PedagogyRelease, type Term } from '../../../contracts/pedagogy.ts';

/** The objective taxonomies of a release, in its order. */
export const objectiveTaxonomies = (release: PedagogyRelease): readonly Term[] =>
  release.terms.filter(t => t.axis === 'planning-model' && t.subAxis === OBJECTIVE_TAXONOMY);

export type LevelProblem =
  | { readonly rule: 'taxonomy_unknown'; readonly taxonomy: string }
  | { readonly rule: 'level_dimension'; readonly dimension: string }
  | { readonly rule: 'level_value'; readonly dimension: string; readonly value: string }
  | { readonly rule: 'level_missing'; readonly dimension: string }
  | { readonly rule: 'level_twice'; readonly dimension: string }
  | { readonly rule: 'levels_without_taxonomy' };

/**
 * What is wrong with an outcome's place on a taxonomy ([] = sound): the taxonomy is a term of the sub-axis, every
 * level is along a dimension the term declares and a value it allows, and every dimension it requires has a level.
 */
export function levelProblems(
  release: PedagogyRelease,
  taxonomy: string | null,
  levels: readonly { readonly dimension: string; readonly value: string }[],
): LevelProblem[] {
  const keys = levels.map(l => l.dimension);
  if (taxonomy === null) return keys.length ? [{ rule: 'levels_without_taxonomy' }] : [];
  const term = objectiveTaxonomies(release).find(t => t.id === taxonomy);
  if (!term) return [{ rule: 'taxonomy_unknown', taxonomy }];
  const dims = new Map(release.dimensions.map(d => [d.id, d]));
  const out: LevelProblem[] = [];
  for (const k of [...new Set(keys)]) if (keys.indexOf(k) !== keys.lastIndexOf(k)) out.push({ rule: 'level_twice', dimension: k });
  for (const k of [...new Set(keys)]) {
    const use = term.itemDimensions.find(u => u.dimension === k);
    const dim = dims.get(k);
    if (!use || !dim) {
      out.push({ rule: 'level_dimension', dimension: k });
      continue;
    }
    const allowed = use.values ?? dim.values.map(v => v.id);
    const value = levels.find(l => l.dimension === k)?.value ?? '';
    if (!allowed.includes(value)) out.push({ rule: 'level_value', dimension: k, value });
  }
  for (const u of term.itemDimensions)
    if (u.required && !keys.includes(u.dimension)) out.push({ rule: 'level_missing', dimension: u.dimension });
  return out;
}
