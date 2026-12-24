/**
 * Warnings of a pedagogy catalogue release (docs/adr/055, review S2-06): kept apart from catalog.ts, which the learner's
 * bundle carries, because only the importer and the gates read them.
 */
import { PEDAGOGY_LANGS, type Localized, type PedagogyRelease } from '../../../contracts/pedagogy.ts';

/**
 * What a sound release still lacks for its readers (review S2-06): a term with no English summary, and a name (field,
 * axis, question, template, term, dimension, value) missing one of the catalogue's languages. Warnings, not problems:
 * an older release that has them stays importable; the importer prints them so a new release fills them in.
 */
export function releaseWarnings(r: PedagogyRelease): string[] {
  const w: string[] = [];
  const missing = (l: Localized): string[] => PEDAGOGY_LANGS.filter(k => !(l[k] ?? '').trim());
  const named = (kind: string, xs: readonly { id: string; name: Localized }[]): void => {
    const by = new Map<string, number>();
    for (const x of xs) for (const k of missing(x.name)) by.set(k, (by.get(k) ?? 0) + 1);
    for (const [k, n] of [...by].sort(([a], [b]) => (a < b ? -1 : 1))) w.push(`${String(n)} ${kind} name(s) have no ${k}`);
  };
  named('field', r.fields);
  named('axis', r.axes);
  named(
    'axis question',
    r.axes.map(a => ({ id: a.id, name: a.question })),
  );
  named('template', r.templates);
  named('term', r.terms);
  named('dimension', r.dimensions);
  named(
    'dimension value',
    r.dimensions.flatMap(d => d.values),
  );
  const noEn = r.terms.filter(t => !(t.summary?.en ?? '').trim()).length;
  if (noEn) w.push(`${String(noEn)} term(s) have no English summary`);
  return w;
}
