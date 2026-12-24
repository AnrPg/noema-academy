/**
 * The dimension check (plan PD2-PLAN, docs/adr/060; Specification): the terms a lesson chooses produce its item schema
 * (itemSchema of the catalogue, docs/adr/055), and its items are checked against it. Each term's coverage rule is checked
 * on its own: `every_item` (each item gives a value), `each_value` (each allowed value is carried by at least `min`
 * items), `any_item` (at least `min` items give one). A coverage finding is an error when that term requires the
 * dimension, a warning when it only asks for it — per term's rule, not per dimension, so a term that only asks never
 * blocks publishing because another term requires the same dimension. A value no chosen term allows is always an error. Every finding has a stable code and the i18n key `inst.plan.check.<code>`; its params
 * name the term and the dimension by id and by English name (the screens show the names in the reader's language).
 * Pure.
 */
import type { PedagogyRelease } from '../../../../contracts/pedagogy.ts';
import { findingKey, valuesOf, type CheckCode, type Finding, type FindingSeverity, type PlanItem } from '../../../../contracts/planning.ts';
import { itemSchema } from '../../../pedagogy/domain/catalog.ts';

/** an item with where it sits in the plan (a JSON pointer) */
export interface PlacedItem {
  readonly item: PlanItem;
  readonly path: string;
}

/** the most items a finding names one by one (the rest are counted) */
const NAMED = 5;

export function finding(
  code: CheckCode,
  severity: FindingSeverity,
  params: Readonly<Record<string, string | number>>,
  path?: string,
): Finding {
  return { code, severity, key: findingKey(code), params, ...(path !== undefined ? { path } : {}) };
}

/** The findings of the dimension check of `items` under the terms chosen ([] = every dimension covered). */
export function checkDimensions(release: PedagogyRelease, termIds: readonly string[], items: readonly PlacedItem[]): Finding[] {
  const schema = itemSchema(release, termIds);
  const terms = new Map(release.terms.map(t => [t.id, t]));
  const dims = new Map(release.dimensions.map(d => [d.id, d]));
  const tName = (id: string): string => terms.get(id)?.name.en ?? id;
  const dName = (id: string): string => dims.get(id)?.name.en ?? id;
  const vName = (d: string, v: string): string => dims.get(d)?.values.find(x => x.id === v)?.name.en ?? v;
  const out: Finding[] = [];

  for (const id of [...new Set(termIds)].sort()) if (!terms.has(id)) out.push(finding('unknown_term', 'error', { term: id, termName: id }));
  for (const d of schema.dimensions) {
    if (d.values.length === 0) {
      out.push(finding('dimension_conflict', 'error', { dimension: d.dimension, dimensionName: dName(d.dimension) }));
      continue;
    }
    const allowed = new Set(d.values);
    // values an item gives that the chosen terms do not allow
    for (const p of items) {
      for (const v of valuesOf(p.item, d.dimension))
        if (!allowed.has(v))
          out.push(
            finding(
              'dimension_value_not_allowed',
              'error',
              { dimension: d.dimension, dimensionName: dName(d.dimension), value: v, item: p.item.item },
              `${p.path}/dims/${d.dimension}`,
            ),
          );
    }
    const giving = items.filter(p => valuesOf(p.item, d.dimension).some(v => allowed.has(v)));
    for (const c of d.coverage) {
      const severity: FindingSeverity = c.required ? 'error' : 'warning';
      const base = { term: c.term, termName: tName(c.term), dimension: d.dimension, dimensionName: dName(d.dimension) };
      if (items.length === 0) {
        out.push(finding('dimension_no_items', severity, base));
        continue;
      }
      if (c.rule === 'every_item') {
        const lacking = items.filter(p => !giving.includes(p));
        if (lacking.length)
          out.push(
            finding(
              'dimension_missing',
              severity,
              {
                ...base,
                count: lacking.length,
                total: items.length,
                items: lacking
                  .slice(0, NAMED)
                  .map(p => p.item.item)
                  .join(', '),
              },
              lacking[0]?.path,
            ),
          );
      } else if (c.rule === 'each_value') {
        for (const v of d.values) {
          const have = items.filter(p => valuesOf(p.item, d.dimension).includes(v)).length;
          if (have < c.min)
            out.push(
              finding('dimension_value_uncovered', severity, { ...base, value: v, valueName: vName(d.dimension, v), min: c.min, have }),
            );
        }
      } else if (giving.length < c.min) {
        out.push(finding('dimension_too_few', severity, { ...base, min: c.min, have: giving.length }));
      }
    }
  }
  // dimensions an item gives that no chosen term asks for (the release may not know them at all): the tag means nothing
  // in this plan (an item tagged `solo-level` in a plan that chose only Bloom)
  const asked = new Set(schema.dimensions.map(d => d.dimension));
  for (const p of items)
    for (const k of p.item.dims.map(x => x.dimension))
      if (!asked.has(k))
        out.push(
          finding(
            'dimension_unknown',
            'warning',
            { dimension: k, dimensionName: dims.has(k) ? dName(k) : k, item: p.item.item },
            `${p.path}/dims/${k}`,
          ),
        );
  return out;
}
