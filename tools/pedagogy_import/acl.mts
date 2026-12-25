/**
 * The anti-corruption layer of the pedagogy catalogue (plan PD1-CAT, docs/adr/055, ADR 021): Little Kenling's ontology
 * (its axes, scopes, terms, templates and learning units, as read by read_source.mts) → a noema-academy catalogue release.
 * Pure and deterministic: the same snapshot, additions, id table and corrections always give the same release.
 *
 * Nothing of the source's shape passes: its ids become noema-academy's own (a slug of the English name, kept for good in
 * idmap.json), its relations between terms (a knowledge graph), merged ids, levels and notes are left out, its scopes
 * become fields, its rule maps become rule lists, and noema-academy's own part (noema.json: the objective-taxonomy sub-axis,
 * the added terms, the item dimensions every term needs, the bindings) is added on top.
 */
import {
  AXIS_IDS,
  RELEASE_FORMAT,
  type ActivityKind,
  type Axis,
  type AxisFamily,
  type AxisId,
  type AxisRule,
  type AxisSelection,
  type BindingCoverage,
  type CatalogBinding,
  type Dimension,
  type DimensionUse,
  type Evidence,
  type Field,
  type Localized,
  type PedagogyRelease,
  type SubAxis,
  type Template,
  type TemplateFamily,
  type Term,
  type Texts,
} from '../../src/contracts/pedagogy.ts';

/* ---------- the source's shapes (only here) ---------- */

type SrcText = { readonly el?: string; readonly en?: string; readonly ru?: string };
export interface SourceSnapshot {
  readonly axes: readonly { id: string; number: number; family: string; selection: string; name: SrcText; question: SrcText }[];
  readonly scopes: readonly { id: string; parent: string | null; name: SrcText }[];
  readonly terms: readonly {
    id: string;
    axis: string;
    name: SrcText;
    aliases: readonly string[];
    scope: string;
    subcategory: string | null;
    idea: string;
    evidence: string | null;
    relations?: readonly unknown[];
    activityKind?: string;
  }[];
  readonly templates: readonly {
    id: string;
    name: SrcText;
    aliases: readonly string[];
    family: string;
    scope: string;
    summary: string;
    people: string;
    evidence: string | null;
    rules: Readonly<Record<string, { mode: string; terms: readonly string[] } | undefined>>;
  }[];
  /** learning units by the source's term id: their summary */
  readonly units: Readonly<Record<string, { summary?: SrcText } | undefined>>;
  /** the map's axis units by axis id: their summary */
  readonly axisUnits: Readonly<Record<string, { summary?: SrcText } | undefined>>;
}

/* ---------- noema-academy's own part ---------- */

export interface NoemaAdditions {
  readonly subAxes: Readonly<Record<string, readonly SubAxis[]>>;
  readonly dimensions: readonly Dimension[];
  readonly terms: readonly Omit<Term, 'itemDimensions'>[];
  readonly itemDimensions: Readonly<Record<string, readonly DimensionUse[] | string>>;
  readonly moveToSubAxis: Readonly<Record<string, string>>;
  /** the source's id → noema-academy's id, where the English name gives a poor one */
  readonly names: Readonly<Record<string, string>>;
  /** a policy term → the noema term id it binds */
  readonly bindings: Readonly<Record<string, string>>;
}

/** A policy's bindings, as src/features/agents/domain/policy.ts has them. */
export interface PolicyBinding {
  readonly term: string;
  readonly rules: readonly string[];
  readonly coverage: BindingCoverage;
}

export interface ApprovedCorrection {
  /** what it corrects; `field` (a field of the subject tree: its name) only from corrections.json (phase-3 review S2-3-13), not a proposal's target */
  readonly target: 'axis' | 'term' | 'template' | 'dimension' | 'field';
  readonly id: string;
  /**
   * `field` moves a term or a template to another field of the subject tree; `remove` (target `field` only, from
   * corrections.json) takes a field out of the tree once no term, template or field uses it (phase-3 review R4-03)
   */
  readonly field: 'name' | 'question' | 'summary' | 'aliases' | 'axis' | 'sub_axis' | 'field' | 'evidence' | 'remove';
  readonly lang?: keyof Localized;
  /** the new value: a text, or for aliases a list */
  readonly value: string | readonly string[];
  /** the proposal it comes from (pedagogy.propose_correction's id), approved when the release is imported */
  readonly proposal?: string;
  /** the first release it belongs to (corrections.json): an older release is made without it, so it stays byte for byte */
  readonly from?: string;
  /** why (not applied) */
  readonly note?: string;
}

/** The id tables: the source's term and template ids → noema-academy's (kept between imports: idmap.json). */
export interface IdMap {
  readonly terms: Readonly<Record<string, string>>;
  readonly templates: Readonly<Record<string, string>>;
}

export interface AclOptions {
  readonly version: string;
  readonly source: string;
  readonly additions: NoemaAdditions;
  readonly policy: readonly PolicyBinding[];
  readonly idmap?: IdMap;
  readonly corrections?: readonly ApprovedCorrection[];
  /** texts in the languages the source lacks (translations.json), filled in before the corrections */
  readonly translations?: Translations;
}

/**
 * Translations the source lacks (translations.json, review S2-06): by id, the texts in languages a release would not
 * have otherwise. Only a language a text does not have is filled: the source's own wording always stays.
 */
export interface Translations {
  /** the first release version they belong to: an older release is made without them (import.mts) */
  readonly from: string;
  readonly fields?: Readonly<Record<string, Texts>>;
  readonly axes?: Readonly<Record<string, Texts>>;
  readonly questions?: Readonly<Record<string, Texts>>;
  readonly templates?: Readonly<Record<string, Texts>>;
  readonly terms?: Readonly<Record<string, Texts>>;
  readonly dimensions?: Readonly<Record<string, Texts>>;
  /** by "dimension.value" */
  readonly values?: Readonly<Record<string, Texts>>;
  /** term summaries */
  readonly summaries?: Readonly<Record<string, Texts>>;
}

export interface AclResult {
  readonly release: PedagogyRelease;
  readonly idmap: IdMap;
  /** what the ACL could not map (left out, with why) */
  readonly notes: readonly string[];
}

/* ---------- mapping ---------- */

/** an id from an English name: lower case, no accents or apostrophes, words joined by hyphens, at most 60 characters */
export function slug(text: string): string {
  const s = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length <= 60) return s || 'term';
  const cut = s.slice(0, 61);
  return cut.slice(0, cut.lastIndexOf('-') > 20 ? cut.lastIndexOf('-') : 60).replace(/-+$/, '');
}

const FAMILY: Readonly<Record<string, AxisFamily>> = {
  foundations: 'foundations',
  design: 'design',
  teacher: 'teacher',
  learner: 'learner',
};
const SELECTION: Readonly<Record<string, AxisSelection>> = { required: 'required', derived: 'derived', never: 'never' };
const EVIDENCE: Readonly<Record<string, Evidence>> = { strong: 'strong', moderate: 'moderate', weak: 'weak', refuted: 'refuted' };
const TEMPLATE_FAMILY: Readonly<Record<string, TemplateFamily>> = {
  behavioural: 'behavioural',
  'information-processing': 'information-processing',
  social: 'social',
  personal: 'personal',
  hybrid: 'hybrid',
  andragogical: 'andragogical',
  organisational: 'organisational',
  planning: 'planning',
  'language-method': 'language-method',
};

/** a name: English required (the source's English, or its Greek when it has none) */
function nameOf(t: SrcText, fallback: string): Localized {
  const en = (t.en ?? '').trim() || (t.el ?? '').trim() || fallback;
  return { en, ...(t.el?.trim() ? { el: t.el.trim() } : {}), ...(t.ru?.trim() ? { ru: t.ru.trim() } : {}) };
}
function textsOf(t: SrcText | undefined): Texts | undefined {
  if (!t) return undefined;
  const out: { -readonly [K in keyof Texts]: string } = {};
  for (const k of ['en', 'el', 'ru'] as const) {
    const v = t[k]?.trim();
    if (v) out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/** stable ids: kept ones first, then new ones by slug (sorted by the source's id, so the result does not depend on order) */
function assignIds<T extends { id: string }>(
  items: readonly T[],
  kept: Readonly<Record<string, string>>,
  names: Readonly<Record<string, string>>,
  base: (x: T) => string,
  suffix: (x: T) => string,
  reserved: ReadonlySet<string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  const taken = new Set<string>(reserved);
  const sorted = [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const x of sorted) {
    const k = kept[x.id];
    if (k !== undefined && !taken.has(k)) {
      out[x.id] = k;
      taken.add(k);
    }
  }
  for (const x of sorted) {
    if (out[x.id] !== undefined) continue;
    const named = names[x.id];
    const first = named ?? base(x);
    let id = first;
    if (taken.has(id)) id = `${first}-${suffix(x)}`;
    for (let n = 2; taken.has(id); n++) id = `${first}-${suffix(x)}-${String(n)}`;
    out[x.id] = id;
    taken.add(id);
  }
  return out;
}

/** Little Kenling's snapshot → a noema-academy release. */
export function aclRelease(src: SourceSnapshot, o: AclOptions): AclResult {
  const notes: string[] = [];
  const add = o.additions;
  // fields (the source's scopes, same tree)
  const fields: Field[] = src.scopes.map(s => ({
    id: s.id,
    ...(s.parent !== null ? { parent: s.parent } : {}),
    name: nameOf(s.name, s.id),
  }));
  const fieldIds = new Set(fields.map(f => f.id));
  const fieldOf = (scope: string): string => {
    if (fieldIds.has(scope)) return scope;
    notes.push(`scope ${scope}: not a field, mapped to general`);
    return 'general';
  };
  // axes: exactly the 20, in noema-academy's order
  const srcAxes = new Map(src.axes.map(a => [a.id, a]));
  const axes: Axis[] = AXIS_IDS.map((id, i) => {
    const a = srcAxes.get(id);
    if (!a) throw new Error(`the source has no axis ${id}`);
    const family = FAMILY[a.family];
    const selection = SELECTION[a.selection];
    if (!family || !selection) throw new Error(`axis ${id}: family ${a.family} or selection ${a.selection} has no counterpart`);
    const summary = textsOf(src.axisUnits[id]?.summary);
    return {
      id,
      number: i + 1,
      family,
      selection,
      name: nameOf(a.name, id),
      question: nameOf(a.question, id),
      ...(summary ? { summary } : {}),
      subAxes: add.subAxes[id] ?? [],
    };
  });
  for (const a of src.axes) if (!(AXIS_IDS as readonly string[]).includes(a.id)) notes.push(`axis ${a.id}: not one of the 20, left out`);
  const axisSet = new Set<string>(AXIS_IDS);

  // ids
  const added = new Set(add.terms.map(t => t.id));
  const termIds = assignIds(
    src.terms.filter(t => axisSet.has(t.axis)),
    o.idmap?.terms ?? {},
    add.names,
    t => slug(t.name.en ?? t.id),
    t => t.axis,
    added,
  );
  const templateIds = assignIds(
    src.templates,
    o.idmap?.templates ?? {},
    add.names,
    t => slug(t.name.en ?? t.id),
    t => t.family,
    new Set(),
  );

  // terms
  const dimensionsOf = (id: string): readonly DimensionUse[] => {
    const u = add.itemDimensions[id];
    return Array.isArray(u) ? (u as readonly DimensionUse[]) : [];
  };
  const terms: Term[] = [];
  for (const t of src.terms) {
    const id = termIds[t.id];
    if (id === undefined) {
      notes.push(`term ${t.id}: axis ${t.axis} is not one of the 20, left out`);
      continue;
    }
    const axis = t.axis as AxisId;
    // the unit's English summary (the release stays under the API's 1 MB body: its Greek and Russian stay with the
    // source's learning pages), or the source's one-line Greek idea when there is no unit
    const unitEn = src.units[t.id]?.summary?.en?.trim();
    const summary: Texts | undefined = unitEn ? { en: unitEn } : t.idea.trim() ? { el: t.idea.trim() } : undefined;
    const evidence = t.evidence !== null ? EVIDENCE[t.evidence] : undefined;
    const kind: ActivityKind | undefined = t.activityKind === 'task' || t.activityKind === 'exercise' ? t.activityKind : undefined;
    const subAxis = add.moveToSubAxis[id];
    const group = t.subcategory !== null && t.subcategory.trim() ? slug(t.subcategory) : undefined;
    terms.push({
      id,
      axis,
      ...(subAxis !== undefined ? { subAxis } : {}),
      name: nameOf(t.name, id),
      aliases: [...new Set(t.aliases.map(a => a.trim()).filter(Boolean))],
      field: fieldOf(t.scope),
      ...(group !== undefined ? { group } : {}),
      ...(summary ? { summary } : {}),
      ...(evidence !== undefined ? { evidence } : {}),
      ...(axis === 'activity-type' && kind !== undefined ? { activityKind: kind } : {}),
      itemDimensions: dimensionsOf(id),
    });
  }
  for (const t of add.terms) terms.push({ ...t, itemDimensions: dimensionsOf(t.id) });
  terms.sort((a, b) => AXIS_IDS.indexOf(a.axis) - AXIS_IDS.indexOf(b.axis) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const termById = new Map(terms.map(t => [t.id, t]));
  for (const k of Object.keys(add.itemDimensions))
    if (k !== '$comment' && !termById.has(k)) notes.push(`item dimensions for unknown term ${k}`);

  // templates
  const templates: Template[] = [];
  for (const t of src.templates) {
    const id = templateIds[t.id] ?? slug(t.id);
    const family = TEMPLATE_FAMILY[t.family];
    if (!family) {
      notes.push(`template ${t.id}: family ${t.family} has no counterpart, left out`);
      continue;
    }
    const rules: AxisRule[] = [];
    for (const axis of AXIS_IDS) {
      const r = t.rules[axis];
      if (!r) continue;
      if (r.mode !== 'locked' && r.mode !== 'restricted') continue;
      const mapped = r.terms.map(x => termIds[x]).filter((x): x is string => x !== undefined && termById.get(x)?.axis === axis);
      if (mapped.length !== r.terms.length) notes.push(`template ${t.id}: ${axis} lost ${String(r.terms.length - mapped.length)} term(s)`);
      if (mapped.length) rules.push({ axis, mode: r.mode, terms: mapped });
    }
    const evidence = t.evidence !== null ? EVIDENCE[t.evidence] : undefined;
    templates.push({
      id,
      name: nameOf(t.name, id),
      aliases: [...new Set(t.aliases.map(a => a.trim()).filter(Boolean))],
      family,
      field: fieldOf(t.scope),
      ...(t.summary.trim() ? { summary: { el: t.summary.trim() } } : {}),
      ...(t.people.trim() ? { people: t.people.trim() } : {}),
      ...(evidence !== undefined ? { evidence } : {}),
      rules,
    });
  }
  templates.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // bindings: the policy's terms → catalogue terms (never a myth)
  const bindings: CatalogBinding[] = [];
  for (const b of o.policy) {
    const id = add.bindings[b.term];
    if (id === undefined) {
      notes.push(`policy term ${b.term}: no catalogue term bound`);
      continue;
    }
    if (!termById.has(id)) {
      notes.push(`policy term ${b.term}: catalogue term ${id} missing`);
      continue;
    }
    bindings.push({ term: id, rules: [...b.rules], coverage: b.coverage });
  }
  bindings.sort((a, b) => (a.term < b.term ? -1 : 1));

  let release: PedagogyRelease = {
    format: RELEASE_FORMAT,
    version: o.version,
    source: o.source,
    fields,
    axes,
    dimensions: [...add.dimensions],
    terms,
    templates,
    bindings,
  };
  if (o.translations) release = translate(release, o.translations, notes);
  for (const c of o.corrections ?? []) release = applyCorrection(release, c);
  return { release, idmap: { terms: sortKeys(termIds), templates: sortKeys(templateIds) }, notes };
}

const sortKeys = (o: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** the languages of `add` that `has` lacks, added after the ones it has (the source's wording stays) */
function fill<T extends Texts>(has: T, add: Texts | undefined): T {
  if (!add) return has;
  const out: Record<string, string> = { ...has };
  for (const [k, v] of Object.entries(add)) if (out[k] === undefined && typeof v === 'string' && v.trim()) out[k] = v.trim();
  return out as T;
}

/** Translations filled into a release: by id, only the languages each text lacks; an id the release lacks is noted. */
export function translate(r: PedagogyRelease, tr: Translations, notes: string[] = []): PedagogyRelease {
  const used = (kind: string, table: Readonly<Record<string, Texts>> | undefined, ids: Iterable<string>): void => {
    const have = new Set(ids);
    for (const k of Object.keys(table ?? {})) if (!have.has(k)) notes.push(`translation of unknown ${kind} ${k}`);
  };
  used('field', tr.fields, r.fields.map(f => f.id));
  used('axis', tr.axes, r.axes.map(a => a.id));
  used('axis question', tr.questions, r.axes.map(a => a.id));
  used('template', tr.templates, r.templates.map(t => t.id));
  used('term', tr.terms, r.terms.map(t => t.id));
  used('term summary', tr.summaries, r.terms.map(t => t.id));
  used('dimension', tr.dimensions, r.dimensions.map(d => d.id));
  used('dimension value', tr.values, r.dimensions.flatMap(d => d.values.map(v => `${d.id}.${v.id}`)));
  return {
    ...r,
    fields: r.fields.map(f => ({ ...f, name: fill(f.name, tr.fields?.[f.id]) })),
    axes: r.axes.map(a => ({ ...a, name: fill(a.name, tr.axes?.[a.id]), question: fill(a.question, tr.questions?.[a.id]) })),
    templates: r.templates.map(t => ({ ...t, name: fill(t.name, tr.templates?.[t.id]) })),
    terms: r.terms.map(t => {
      const summary = tr.summaries?.[t.id];
      return { ...t, name: fill(t.name, tr.terms?.[t.id]), ...(summary ? { summary: fill(t.summary ?? {}, summary) } : {}) };
    }),
    dimensions: r.dimensions.map(d => ({
      ...d,
      name: fill(d.name, tr.dimensions?.[d.id]),
      values: d.values.map(v => ({ ...v, name: fill(v.name, tr.values?.[`${d.id}.${v.id}`]) })),
    })),
  };
}

/** An approved correction, applied to a release (the result is the next release's content). */
export function applyCorrection(r: PedagogyRelease, c: ApprovedCorrection): PedagogyRelease {
  const text = (v: string | readonly string[]): string => (typeof v === 'string' ? v : v.join(', '));
  const setText = <T extends { name: Localized; summary?: Texts }>(x: T): T => {
    const lang = c.lang ?? 'en';
    if (c.field === 'name') return { ...x, name: { ...x.name, [lang]: text(c.value) } };
    if (c.field === 'summary') return { ...x, summary: { ...x.summary, [lang]: text(c.value) } };
    throw new Error(`correction of ${c.target} ${c.id}: field ${c.field} is not applied by the importer`);
  };
  switch (c.target) {
    case 'field':
      if (c.field === 'remove') {
        const users = [
          ...r.terms.filter(t => t.field === c.id).map(t => `term ${t.id}`),
          ...r.templates.filter(t => t.field === c.id).map(t => `template ${t.id}`),
          ...r.fields.filter(f => f.parent === c.id).map(f => `field ${f.id}`),
        ];
        if (users.length) throw new Error(`correction of field ${c.id}: still used by ${users.join(', ')}; move them first`);
        if (!r.fields.some(f => f.id === c.id)) throw new Error(`correction of field ${c.id}: no such field`);
        return { ...r, fields: r.fields.filter(f => f.id !== c.id) };
      }
      if (c.field !== 'name') throw new Error(`correction of field ${c.id}: only its name is corrected, or the field removed`);
      return { ...r, fields: r.fields.map(f => (f.id !== c.id ? f : { ...f, name: { ...f.name, [c.lang ?? 'en']: text(c.value) } })) };
    case 'axis':
      return {
        ...r,
        axes: r.axes.map(a =>
          a.id !== c.id ? a : c.field === 'question' ? { ...a, question: { ...a.question, [c.lang ?? 'en']: text(c.value) } } : setText(a),
        ),
      };
    case 'dimension':
      return { ...r, dimensions: r.dimensions.map(d => (d.id !== c.id ? d : setText(d))) };
    case 'template':
      return {
        ...r,
        templates: r.templates.map(t =>
          t.id !== c.id
            ? t
            : c.field === 'aliases'
              ? { ...t, aliases: [...(c.value as readonly string[])] }
              : c.field === 'field'
                ? { ...t, field: text(c.value) }
                : setText(t),
        ),
      };
    case 'term':
      return {
        ...r,
        terms: r.terms.map(t => {
          if (t.id !== c.id) return t;
          switch (c.field) {
            case 'aliases':
              return { ...t, aliases: typeof c.value === 'string' ? [c.value] : [...c.value] };
            case 'axis':
              return { ...t, axis: text(c.value) as AxisId };
            case 'sub_axis':
              return { ...t, subAxis: text(c.value) };
            case 'field':
              return { ...t, field: text(c.value) };
            case 'evidence':
              return { ...t, evidence: text(c.value) as Evidence };
            default:
              return setText(t);
          }
        }),
      };
  }
}
