/**
 * The pedagogy catalogue's rules (plan PD1-CAT, docs/adr/055): a release's content hash, its checks, the order of
 * versions, a read index (an axis with its terms, a term, search in every language) and the item schema the chosen terms
 * produce. Pure: no clock, no storage. The catalogue is a registry of releases; a release never changes once imported.
 */
import { sha256Hex } from '../../../kernel/bytes.ts';
import {
  ACTIVITY_KINDS,
  AXIS_FAMILIES,
  AXIS_IDS,
  AXIS_RULE_MODES,
  AXIS_SELECTIONS,
  BINDING_COVERAGE,
  COVERAGE_RULES,
  EVIDENCE_LEVELS,
  FIELD_ID_PATTERN,
  MAX_SEARCH_HITS,
  OBJECTIVE_TAXONOMY,
  PEDAGOGY_ID_PATTERN,
  PEDAGOGY_LANGS,
  RELEASE_FORMAT,
  RELEASE_VERSION_PATTERN,
  TEMPLATE_FAMILIES,
  UNRATED,
  type Axis,
  type AxisId,
  type AxisFamily,
  type AxisRuleMode,
  type CoverageRule,
  type Evidence,
  type Localized,
  type Texts,
  type PedagogyRelease,
  type ReleaseCounts,
  type Template,
  type Term,
} from '../../../contracts/pedagogy.ts';

/** JSON with the keys of every object sorted, no spaces: the same content always gives the same text. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(v => canonicalJson(v)).join(',')}]`;
  const o = value as Record<string, unknown>;
  const keys = Object.keys(o)
    .filter(k => o[k] !== undefined)
    .sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
}

/** The content hash of a release: sha256 of its canonical JSON. */
export const releaseHash = (r: PedagogyRelease): string => sha256Hex(canonicalJson(r));

export const releaseCounts = (r: PedagogyRelease): ReleaseCounts => ({
  axes: r.axes.length,
  terms: r.terms.length,
  templates: r.templates.length,
  dimensions: r.dimensions.length,
});

/** -1, 0 or 1 as version a is older than, the same as or newer than b (both x.y.z). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

const ID = new RegExp(PEDAGOGY_ID_PATTERN);
const FIELD = new RegExp(FIELD_ID_PATTERN);
const VERSION = new RegExp(RELEASE_VERSION_PATTERN);
const has = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

/** a name (`required`: English is there) or a summary (optional; at least one language when there) */
function localizedProblems(where: string, l: Texts | undefined, required: boolean): string[] {
  if (l === undefined) return required ? [`${where}: missing`] : [];
  const out: string[] = [];
  if (required && (typeof l.en !== 'string' || !l.en.trim())) out.push(`${where}: no English text`);
  if (!Object.values(l).some(v => typeof v === 'string' && v.trim() !== '')) out.push(`${where}: no text`);
  for (const k of Object.keys(l)) if (!has(PEDAGOGY_LANGS, k)) out.push(`${where}: unknown language ${k}`);
  return out;
}

/**
 * Every problem of a release; empty when it is sound: the 20 axes in order (no other axis), the objective taxonomies a
 * sub-axis of the planning model, unique ids, every reference resolved (field, axis, sub-axis, dimension, value, term),
 * every term's item dimensions well formed, templates' rules on their own axes (never on a myth), bindings on terms.
 */
export function releaseProblems(r: PedagogyRelease): string[] {
  const p: string[] = [];
  if ((r.format as string) !== RELEASE_FORMAT) p.push(`format: not ${RELEASE_FORMAT}`);
  if (!VERSION.test(r.version)) p.push(`version: ${r.version} is not x.y.z`);
  // fields
  const fields = new Set<string>();
  for (const f of r.fields) {
    if (!FIELD.test(f.id)) p.push(`field ${f.id}: bad id`);
    if (fields.has(f.id)) p.push(`field ${f.id}: twice`);
    fields.add(f.id);
    p.push(...localizedProblems(`field ${f.id} name`, f.name, true));
  }
  for (const f of r.fields) if (f.parent !== undefined && !fields.has(f.parent)) p.push(`field ${f.id}: unknown parent ${f.parent}`);
  if (!fields.has('general')) p.push('fields: no general field');
  // axes
  if (r.axes.length !== AXIS_IDS.length || r.axes.some((a, i) => a.id !== AXIS_IDS[i]))
    p.push(`axes: exactly the ${String(AXIS_IDS.length)} axes, in order`);
  const subAxes = new Map<string, AxisId>();
  r.axes.forEach((a, i) => {
    if (a.number !== i + 1) p.push(`axis ${a.id}: number ${String(a.number)}, not ${String(i + 1)}`);
    if (!has(AXIS_FAMILIES, a.family)) p.push(`axis ${a.id}: unknown family ${String(a.family)}`);
    if (!has(AXIS_SELECTIONS, a.selection)) p.push(`axis ${a.id}: unknown selection ${String(a.selection)}`);
    p.push(...localizedProblems(`axis ${a.id} name`, a.name, true), ...localizedProblems(`axis ${a.id} question`, a.question, true));
    p.push(...localizedProblems(`axis ${a.id} summary`, a.summary, false));
    for (const s of a.subAxes) {
      if (!ID.test(s.id)) p.push(`sub-axis ${s.id}: bad id`);
      if (subAxes.has(s.id)) p.push(`sub-axis ${s.id}: twice`);
      subAxes.set(s.id, a.id);
      p.push(...localizedProblems(`sub-axis ${s.id} name`, s.name, true));
    }
  });
  if (subAxes.get(OBJECTIVE_TAXONOMY) !== 'planning-model') p.push(`sub-axis ${OBJECTIVE_TAXONOMY}: must be inside planning-model`);
  // dimensions
  const dims = new Map<string, Set<string>>();
  for (const d of r.dimensions) {
    if (!ID.test(d.id)) p.push(`dimension ${d.id}: bad id`);
    if (dims.has(d.id)) p.push(`dimension ${d.id}: twice`);
    if (/difficult/.test(d.id)) p.push(`dimension ${d.id}: difficulty is measured by the engine, never declared`);
    p.push(...localizedProblems(`dimension ${d.id} name`, d.name, true));
    const vals = new Set<string>();
    if (d.values.length < 2) p.push(`dimension ${d.id}: fewer than two values`);
    for (const v of d.values) {
      if (!ID.test(v.id)) p.push(`dimension ${d.id}: bad value id ${v.id}`);
      if (vals.has(v.id)) p.push(`dimension ${d.id}: value ${v.id} twice`);
      vals.add(v.id);
      p.push(...localizedProblems(`dimension ${d.id} value ${v.id}`, v.name, true));
    }
    dims.set(d.id, vals);
  }
  // terms
  const axisById = new Map(r.axes.map(a => [a.id as string, a]));
  const terms = new Map<string, Term>();
  for (const t of r.terms) {
    const w = `term ${t.id}`;
    if (!ID.test(t.id)) p.push(`${w}: bad id`);
    if (terms.has(t.id)) p.push(`${w}: twice`);
    terms.set(t.id, t);
    if (!axisById.has(t.axis)) p.push(`${w}: unknown axis ${t.axis}`);
    if (t.subAxis !== undefined && subAxes.get(t.subAxis) !== t.axis) p.push(`${w}: sub-axis ${t.subAxis} is not on ${t.axis}`);
    if (!fields.has(t.field)) p.push(`${w}: unknown field ${t.field}`);
    if (t.evidence !== undefined && !has(EVIDENCE_LEVELS, t.evidence)) p.push(`${w}: unknown evidence ${String(t.evidence)}`);
    if (t.activityKind !== undefined && (t.axis !== 'activity-type' || !has(ACTIVITY_KINDS, t.activityKind)))
      p.push(`${w}: activity kind only on activity types`);
    p.push(...localizedProblems(`${w} name`, t.name, true), ...localizedProblems(`${w} summary`, t.summary, false));
    const used = new Set<string>();
    for (const u of t.itemDimensions) {
      const vals = dims.get(u.dimension);
      if (!vals) {
        p.push(`${w}: unknown dimension ${u.dimension}`);
        continue;
      }
      if (used.has(u.dimension)) p.push(`${w}: dimension ${u.dimension} twice`);
      used.add(u.dimension);
      if (typeof u.required !== 'boolean') p.push(`${w}: ${u.dimension} required is not a boolean`);
      if (!has(COVERAGE_RULES, u.coverage.rule)) p.push(`${w}: ${u.dimension} unknown coverage rule ${String(u.coverage.rule)}`);
      if (u.coverage.min !== undefined && (!Number.isInteger(u.coverage.min) || u.coverage.min < 1))
        p.push(`${w}: ${u.dimension} coverage min must be a whole number ≥ 1`);
      if (u.coverage.rule === 'every_item' && !u.required) p.push(`${w}: ${u.dimension} every_item coverage needs a required dimension`);
      if (u.values !== undefined) {
        if (u.values.length === 0) p.push(`${w}: ${u.dimension} allows no value`);
        for (const v of u.values) if (!vals.has(v)) p.push(`${w}: ${u.dimension} has no value ${v}`);
      }
    }
  }
  if (r.axes.some(a => a.id === 'planning-model') && !r.terms.some(t => t.subAxis === OBJECTIVE_TAXONOMY))
    p.push(`sub-axis ${OBJECTIVE_TAXONOMY}: no term`);
  // templates
  const tpl = new Set<string>();
  for (const t of r.templates) {
    const w = `template ${t.id}`;
    if (!ID.test(t.id)) p.push(`${w}: bad id`);
    if (tpl.has(t.id)) p.push(`${w}: twice`);
    tpl.add(t.id);
    if (!has(TEMPLATE_FAMILIES, t.family)) p.push(`${w}: unknown family ${String(t.family)}`);
    if (!fields.has(t.field)) p.push(`${w}: unknown field ${t.field}`);
    if (t.evidence !== undefined && !has(EVIDENCE_LEVELS, t.evidence)) p.push(`${w}: unknown evidence ${String(t.evidence)}`);
    p.push(...localizedProblems(`${w} name`, t.name, true), ...localizedProblems(`${w} summary`, t.summary, false));
    const seen = new Set<string>();
    for (const rule of t.rules) {
      const axis = axisById.get(rule.axis);
      if (!axis) p.push(`${w}: rule on unknown axis ${rule.axis}`);
      else if (axis.selection === 'never') p.push(`${w}: rule on ${rule.axis}, which is never chosen`);
      if (seen.has(rule.axis)) p.push(`${w}: two rules on ${rule.axis}`);
      seen.add(rule.axis);
      if (!has(AXIS_RULE_MODES, rule.mode)) p.push(`${w}: unknown mode ${String(rule.mode)}`);
      if (rule.terms.length === 0) p.push(`${w}: empty rule on ${rule.axis}`);
      for (const id of rule.terms) {
        const term = terms.get(id);
        if (!term) p.push(`${w}: ${rule.axis} names unknown term ${id}`);
        else if (term.axis !== rule.axis) p.push(`${w}: ${id} is on ${term.axis}, not ${rule.axis}`);
      }
    }
  }
  // bindings
  const bound = new Set<string>();
  for (const b of r.bindings) {
    if (!terms.has(b.term)) p.push(`binding: unknown term ${b.term}`);
    if (bound.has(b.term)) p.push(`binding ${b.term}: twice`);
    bound.add(b.term);
    if (!has(BINDING_COVERAGE, b.coverage)) p.push(`binding ${b.term}: unknown coverage ${String(b.coverage)}`);
    if (b.rules.length === 0) p.push(`binding ${b.term}: no rule`);
    if (terms.get(b.term)?.axis === 'myth') p.push(`binding ${b.term}: a myth is never bound`);
  }
  return p;
}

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
  named('axis question', r.axes.map(a => ({ id: a.id, name: a.question })));
  named('template', r.templates);
  named('term', r.terms);
  named('dimension', r.dimensions);
  named('dimension value', r.dimensions.flatMap(d => d.values));
  const noEn = r.terms.filter(t => !(t.summary?.en ?? '').trim()).length;
  if (noEn) w.push(`${String(noEn)} term(s) have no English summary`);
  return w;
}

/* ---------- reading a release ---------- */

/** Lower case, no accents (Greek tonos, diaeresis), ё → е, final sigma → σ, only letters and digits as words. */
export function searchKey(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/ς/g, 'σ')
      .replace(/ё/g, 'е')
      // an apostrophe joins its word ("Bloom's" → "blooms"), it does not split it
      .replace(/['’ʼ]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  );
}

export interface SearchHit {
  readonly term: Term;
  /** higher is better: 100 a whole name, 80 a whole alias, 60 a name's start, 40 a word's start, 20 inside */
  readonly score: number;
}

export interface SearchFilter {
  readonly axis?: string;
  /** only the terms of the axes of this family */
  readonly family?: AxisFamily;
  /** only the terms of this evidence, or none rated (UNRATED) */
  readonly evidence?: Evidence | typeof UNRATED;
  readonly field?: string;
  readonly limit?: number;
}

/** what a search found: the best hits up to the limit, and how many terms matched in all */
export interface SearchResult {
  readonly hits: readonly SearchHit[];
  readonly total: number;
}

/** The first sentence of a text (at most `max` characters, cut at a word with …): a term's line in a list. */
export function firstLine(text: string, max = 200): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const m = /^(.+?[.!?;])(\s|$)/u.exec(flat);
  const line = m?.[1] ?? flat;
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max / 2 ? cut.slice(0, sp) : cut).replace(/[\s,;:–-]+$/u, '') + '…';
}

/** A release, indexed for reading. Built once per release (its content never changes). */
export interface CatalogIndex {
  readonly release: PedagogyRelease;
  readonly hash: string;
  axis(id: string): Axis | undefined;
  term(id: string): Term | undefined;
  termsOn(axis: string): readonly Term[];
  /** the templates that lock or restrict a term */
  templatesUsing(termId: string): readonly { readonly template: Template; readonly axis: AxisId; readonly mode: AxisRuleMode }[];
  /**
   * terms by name or alias in any language, best first (`q`); without `q`, every term the filter lets through, in the
   * axes' order and by English name
   */
  search(q: string | undefined, filter?: SearchFilter): SearchResult;
  /** the field and the fields above it, nearest first */
  lineage(field: string): readonly string[];
}

export function indexRelease(release: PedagogyRelease, hash: string = releaseHash(release)): CatalogIndex {
  const axes = new Map(release.axes.map(a => [a.id as string, a]));
  const terms = new Map(release.terms.map(t => [t.id, t]));
  const parent = new Map(release.fields.map(f => [f.id, f.parent]));
  const keys = new Map(
    release.terms.map(t => [
      t.id,
      {
        names: Object.values(t.name)
          .filter((n): n is string => typeof n === 'string')
          .map(searchKey),
        aliases: t.aliases.map(searchKey),
      },
    ]),
  );
  const lineage = (field: string): string[] => {
    const out: string[] = [];
    for (let f: string | undefined = field; f !== undefined && !out.includes(f); f = parent.get(f)) out.push(f);
    return out;
  };
  const scoreOf = (t: Term, q: string, words: readonly string[]): number => {
    const k = keys.get(t.id);
    if (!k) return 0;
    if (k.names.includes(q)) return 100;
    if (k.aliases.includes(q)) return 80;
    if (k.names.some(n => n.startsWith(q))) return 60;
    const all = [...k.names, ...k.aliases];
    if (words.every(qw => all.some(s => s.split(' ').some(w => w.startsWith(qw))))) return 40;
    if (words.every(qw => all.some(s => s.includes(qw)))) return 20;
    return 0;
  };
  return {
    release,
    hash,
    axis: id => axes.get(id),
    term: id => terms.get(id),
    termsOn: axis => release.terms.filter(t => t.axis === axis),
    templatesUsing: termId =>
      release.templates.flatMap(template =>
        template.rules.filter(r => r.terms.includes(termId)).map(r => ({ template, axis: r.axis, mode: r.mode })),
      ),
    lineage,
    search(text, filter = {}) {
      const q = text === undefined ? '' : searchKey(text);
      if (text !== undefined && !q) return { hits: [], total: 0 };
      const words = q.split(' ');
      const limit = Math.min(filter.limit ?? 20, MAX_SEARCH_HITS);
      // a field filter shows the field's terms, those of the fields above it (general included) and below it
      const above = filter.field === undefined ? null : new Set(lineage(filter.field));
      const visible = (t: Term): boolean =>
        filter.field === undefined || above === null || above.has(t.field) || lineage(t.field).includes(filter.field);
      const evidenceOk = (t: Term): boolean =>
        filter.evidence === undefined || (filter.evidence === UNRATED ? t.evidence === undefined : t.evidence === filter.evidence);
      const hits: SearchHit[] = [];
      for (const t of release.terms) {
        if (filter.axis !== undefined && t.axis !== filter.axis) continue;
        if (filter.family !== undefined && axes.get(t.axis)?.family !== filter.family) continue;
        if (!evidenceOk(t) || !visible(t)) continue;
        const score = q ? scoreOf(t, q, words) : 0;
        if (!q || score > 0) hits.push({ term: t, score });
      }
      const order = (a: Term): number => axes.get(a.axis)?.number ?? 99;
      hits.sort(
        (a, b) =>
          b.score - a.score ||
          (q ? 0 : order(a.term) - order(b.term)) ||
          a.term.name.en.localeCompare(b.term.name.en, 'en') ||
          a.term.id.localeCompare(b.term.id),
      );
      return { hits: hits.slice(0, limit), total: hits.length };
    },
  };
}

/* ---------- the item schema the chosen terms produce ---------- */

export interface SchemaDimension {
  readonly dimension: string;
  /** the values every chosen term allows (intersection) */
  readonly values: readonly string[];
  /** required when any chosen term requires it */
  readonly required: boolean;
  /** every term's coverage rule, each checked on its own, with whether that term requires the dimension */
  readonly coverage: readonly { readonly term: string; readonly rule: CoverageRule; readonly min: number; readonly required: boolean }[];
}

export interface ItemSchema {
  readonly dimensions: readonly SchemaDimension[];
  /** dimensions the chosen terms disagree on (no value they all allow), and terms that are not in the release */
  readonly conflicts: readonly string[];
}

/** The item schema of a choice of terms: no facet is fixed in advance; each term brings what it needs from every item. */
export function itemSchema(release: PedagogyRelease, termIds: readonly string[]): ItemSchema {
  const terms = new Map(release.terms.map(t => [t.id, t]));
  const dims = new Map(release.dimensions.map(d => [d.id, d]));
  const acc = new Map<
    string,
    { values: Set<string>; required: boolean; coverage: { term: string; rule: CoverageRule; min: number; required: boolean }[] }
  >();
  const conflicts: string[] = [];
  for (const id of [...new Set(termIds)].sort()) {
    const t = terms.get(id);
    if (!t) {
      conflicts.push(`unknown term ${id}`);
      continue;
    }
    for (const u of t.itemDimensions) {
      const d = dims.get(u.dimension);
      if (!d) continue;
      const allowed = new Set(u.values ?? d.values.map(v => v.id));
      const cur = acc.get(u.dimension);
      if (!cur)
        acc.set(u.dimension, {
          values: allowed,
          required: u.required,
          coverage: [{ term: id, rule: u.coverage.rule, min: u.coverage.min ?? 1, required: u.required }],
        });
      else {
        cur.values = new Set([...cur.values].filter(v => allowed.has(v)));
        cur.required ||= u.required;
        cur.coverage.push({ term: id, rule: u.coverage.rule, min: u.coverage.min ?? 1, required: u.required });
      }
    }
  }
  const dimensions: SchemaDimension[] = [];
  for (const d of release.dimensions) {
    const a = acc.get(d.id);
    if (!a) continue;
    const values = d.values.map(v => v.id).filter(v => a.values.has(v));
    if (values.length === 0) conflicts.push(`dimension ${d.id}: the chosen terms allow no common value`);
    dimensions.push({ dimension: d.id, values, required: a.required, coverage: a.coverage });
  }
  return { dimensions, conflicts };
}
