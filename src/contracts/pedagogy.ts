/**
 * The pedagogy catalogue (plan PD1-CAT, context C17, docs/adr/055): the vocabulary every lesson plan, policy and item of
 * noema-academy names its pedagogy with. Shared by the operations' schemas, the PedagogyCatalogStore port and its adapters,
 * the domain (src/features/pedagogy/domain/catalog.ts) and the importer (tools/pedagogy_import).
 *
 *  · 20 axes in four families (the fifth family, instances, holds no terms: items, materials and homework point to terms).
 *    No 21st axis: a finer grouping is a sub-axis inside one axis (objective taxonomies inside the planning model).
 *  · Terms: one entity for every axis, with names, search aliases, the field of teaching it serves and its evidence.
 *  · Item dimensions: a term declares what it needs from every item (the values, whether required, the coverage rule);
 *    the chosen terms produce the item schema. No facet of an item is fixed in advance, and difficulty is never a
 *    dimension: the engine measures it.
 *  · Templates: a rule per axis (locked or restricted terms); an axis a template does not name is open.
 *  · Bindings: what a term makes the app do (rule codes of the run-time policy, docs/adr/027).
 *
 * A release is versioned and immutable: its content hash (sha256 of its canonical JSON) names its content. Nothing here
 * has a graph of relations between terms, and nothing here is a person's.
 */

import { MAX_JSON_BYTES } from '../kernel/bytes.ts';

/** The interface languages of noema-academy; English is always there, the others when the source or a person wrote them. */
export const PEDAGOGY_LANGS = ['en', 'el', 'ru', 'de', 'fr'] as const;
export type PedagogyLang = (typeof PEDAGOGY_LANGS)[number];
export interface Localized {
  readonly en: string;
  readonly el?: string;
  readonly ru?: string;
  readonly de?: string;
  readonly fr?: string;
}

/** A text in the languages someone wrote it in (at least one; English when there is one). */
export type Texts = { readonly [L in PedagogyLang]?: string };

export const RELEASE_FORMAT = 'noema.pedagogy-catalog/1';
/** semantic version of a release: 1.0.0 */
export const RELEASE_VERSION_PATTERN = '^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$';
/** ids of axes, sub-axes, terms, templates, dimensions, values and fields: lower-case words joined by hyphens (fields: by /) */
export const PEDAGOGY_ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';
export const FIELD_ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$';
export const CORRECTION_ID_PATTERN = '^pc_[A-Za-z0-9_-]{6,64}$';
export const HASH_PATTERN = '^[0-9a-f]{64}$';

export const AXIS_FAMILIES = ['foundations', 'design', 'teacher', 'learner'] as const;
export type AxisFamily = (typeof AXIS_FAMILIES)[number];

/** How a lesson uses an axis: at least one term (`required`), worked out from its other choices (`derived`), or never chosen (`never`: myths). */
export const AXIS_SELECTIONS = ['required', 'derived', 'never'] as const;
export type AxisSelection = (typeof AXIS_SELECTIONS)[number];

/** The 20 axes, in their order (owner's decision: exactly these, no 21st). */
export const AXIS_IDS = [
  'learning-theory',
  'subject-theory',
  'principle',
  'learner-factor',
  'myth',
  'approach',
  'planning-model',
  'reference-framework',
  'syllabus-type',
  'lesson-framework',
  'delivery-mode',
  'teacher-role',
  'instructional-strategy',
  'technique',
  'assessment-type',
  'activity-type',
  'interaction-pattern',
  'learner-strategy',
  'engagement-element',
  'material-type',
] as const;
export type AxisId = (typeof AXIS_IDS)[number];

/** The objective taxonomies (revised Bloom, SOLO, Webb's DOK, Fink, Marzano): a sub-axis inside the planning model. */
export const OBJECTIVE_TAXONOMY = 'objective-taxonomy';

export const EVIDENCE_LEVELS = ['strong', 'moderate', 'weak', 'refuted'] as const;
export type Evidence = (typeof EVIDENCE_LEVELS)[number];
/** a search filter's value for a term whose evidence is not rated */
export const UNRATED = 'unrated';

export const ACTIVITY_KINDS = ['task', 'exercise'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface SubAxis {
  readonly id: string;
  readonly name: Localized;
  readonly question?: Localized;
}

export interface Axis {
  readonly id: AxisId;
  /** 1–20 */
  readonly number: number;
  readonly family: AxisFamily;
  readonly selection: AxisSelection;
  readonly name: Localized;
  /** the question the axis answers, one line */
  readonly question: Localized;
  readonly summary?: Texts;
  readonly subAxes: readonly SubAxis[];
}

/**
 * How the items of a lesson (or an assignment, a bank) must cover a dimension a term needs:
 *  · every_item: every item gives a value;
 *  · each_value: every allowed value is carried by at least `min` items (default 1);
 *  · any_item: at least `min` items (default 1) give a value.
 */
export const COVERAGE_RULES = ['every_item', 'each_value', 'any_item'] as const;
export type CoverageRule = (typeof COVERAGE_RULES)[number];

/** What a term needs from every item: the dimension, the values it allows (all when absent), whether required, its coverage. */
export interface DimensionUse {
  readonly dimension: string;
  readonly required: boolean;
  readonly values?: readonly string[];
  readonly coverage: { readonly rule: CoverageRule; readonly min?: number };
}

export interface DimensionValue {
  readonly id: string;
  readonly name: Localized;
}

/** A dimension items can be described along (a level of a taxonomy, a phase of a technique …); never difficulty. */
export interface Dimension {
  readonly id: string;
  readonly name: Localized;
  readonly summary?: Texts;
  /** the values are ordered (a level), or only a set */
  readonly ordered: boolean;
  readonly values: readonly DimensionValue[];
}

export interface Term {
  readonly id: string;
  readonly axis: AxisId;
  readonly subAxis?: string;
  readonly name: Localized;
  /** extra search strings: abbreviations, other names, authors */
  readonly aliases: readonly string[];
  /** the field of teaching it serves (a field id of the release; `general` for every field) */
  readonly field: string;
  /** a grouping inside its axis (technique → correction) */
  readonly group?: string;
  readonly summary?: Texts;
  readonly evidence?: Evidence;
  /** activity types only: a task (meaning first, a real outcome) or an exercise (form first) */
  readonly activityKind?: ActivityKind;
  readonly itemDimensions: readonly DimensionUse[];
}

export const TEMPLATE_FAMILIES = [
  'behavioural',
  'information-processing',
  'social',
  'personal',
  'hybrid',
  'andragogical',
  'organisational',
  'planning',
  'language-method',
] as const;
export type TemplateFamily = (typeof TEMPLATE_FAMILIES)[number];

export const AXIS_RULE_MODES = ['locked', 'restricted'] as const;
export type AxisRuleMode = (typeof AXIS_RULE_MODES)[number];

export interface AxisRule {
  readonly axis: AxisId;
  /** locked: these terms, filled in; restricted: chosen among these */
  readonly mode: AxisRuleMode;
  readonly terms: readonly string[];
}

export interface Template {
  readonly id: string;
  readonly name: Localized;
  readonly aliases: readonly string[];
  readonly family: TemplateFamily;
  readonly field: string;
  readonly summary?: Texts;
  /** key authors or sources */
  readonly people?: string;
  readonly evidence?: Evidence;
  /** one rule per axis it names, in axis order; every other axis is open */
  readonly rules: readonly AxisRule[];
}

/** A field of teaching (general → branch → sub-branch). */
export interface Field {
  readonly id: string;
  readonly parent?: string;
  readonly name: Localized;
}

export const BINDING_COVERAGE = ['executable', 'constraint', 'rationale'] as const;
export type BindingCoverage = (typeof BINDING_COVERAGE)[number];

/** What a term makes the app do (rule codes the session and the agents read, docs/adr/027). */
export interface CatalogBinding {
  readonly term: string;
  readonly rules: readonly string[];
  readonly coverage: BindingCoverage;
}

export interface PedagogyRelease {
  readonly format: typeof RELEASE_FORMAT;
  readonly version: string;
  /** where its content came from (for people; never read by code) */
  readonly source: string;
  readonly fields: readonly Field[];
  readonly axes: readonly Axis[];
  readonly dimensions: readonly Dimension[];
  readonly terms: readonly Term[];
  readonly templates: readonly Template[];
  readonly bindings: readonly CatalogBinding[];
}

/** What the store keeps about a release besides its content. */
export interface ReleaseInfo {
  readonly version: string;
  readonly hash: string;
  readonly importedAt: number;
  readonly importedBy: string;
  readonly counts: ReleaseCounts;
}
export interface ReleaseCounts {
  readonly axes: number;
  readonly terms: number;
  readonly templates: number;
  readonly dimensions: number;
}

/** What a correction may change, per kind of entry. */
export const CORRECTION_TARGETS = ['axis', 'term', 'template', 'dimension'] as const;
export type CorrectionTarget = (typeof CORRECTION_TARGETS)[number];
export const CORRECTION_FIELDS = [
  'name',
  'question',
  'summary',
  'aliases',
  'axis',
  'sub_axis',
  'field',
  'evidence',
  'item_dimensions',
  'rules',
  'values',
  'other',
] as const;
export type CorrectionField = (typeof CORRECTION_FIELDS)[number];
/** which fields each kind of entry has */
export const CORRECTION_FIELDS_OF: Readonly<Record<CorrectionTarget, readonly CorrectionField[]>> = {
  axis: ['name', 'question', 'summary', 'other'],
  term: ['name', 'summary', 'aliases', 'axis', 'sub_axis', 'field', 'evidence', 'item_dimensions', 'other'],
  template: ['name', 'summary', 'aliases', 'evidence', 'rules', 'other'],
  dimension: ['name', 'summary', 'values', 'other'],
};
export const CORRECTION_STATUSES = ['proposed', 'approved', 'rejected'] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];

/** A proposed correction of the catalogue: it changes nothing until a person approves it into a new release. */
export interface Correction {
  readonly id: string;
  /** the release it was read in */
  readonly release: string;
  readonly target: CorrectionTarget;
  readonly targetId: string;
  readonly field: CorrectionField;
  /** the text proposed (a new name, a better summary, the axis it belongs to …) */
  readonly proposed: string;
  readonly reason: string;
  readonly lang?: PedagogyLang;
  readonly proposedBy: string;
  readonly proposedAt: number;
  readonly status: CorrectionStatus;
  /** who approved or rejected it, and when (absent while proposed) */
  readonly decidedBy?: string;
  readonly decidedAt?: number;
}

/** A decision on a proposal, as an import carries it (S2-26): approved into the release, or rejected. */
export interface CorrectionDecision {
  readonly id: string;
  readonly status: 'approved' | 'rejected';
}
/** the most decisions one import carries */
export const MAX_DECISIONS = 500;
/** the body pedagogy.import_release takes from the platform's service: the most one JSON text can be (MAX_JSON_BYTES,
    about 512 MiB), above the service's 500 MiB on the other bulk operations (docs/adr/055, src/interfaces/body.ts) */
export const MAX_RELEASE_BODY = MAX_JSON_BYTES;

/** the most open proposals one person may have */
export const MAX_OPEN_CORRECTIONS = 20;
export const MAX_CORRECTION_TEXT = 2000;
/** the most hits a search answers */
export const MAX_SEARCH_HITS = 50;
