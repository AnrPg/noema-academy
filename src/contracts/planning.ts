/**
 * Lesson plans with their pedagogy, learning outcomes and the dimension check (plan PD2-PLAN, contexts C5 and C17,
 * docs/adr/060). Shared by the operations' schemas, the LessonPlanStore port and its adapters and the planning feature.
 *
 *  · A learning outcome is a tenant's: what a learner can do after a lesson, optionally placed on an objective taxonomy
 *    (the sub-axis `objective-taxonomy` of the catalogue's planning model, docs/adr/055) with a level per dimension the
 *    taxonomy declares. Outcomes come one by one or as a framework imported whole (once per name and version).
 *  · A lesson plan: phases with their minutes, the items each phase uses with their values along item dimensions, the
 *    outcomes it serves, and its pedagogy: catalogue terms per axis, optionally under a template whose rules lock or
 *    restrict some axes; a departure from a template's rule is a declared variant with its reason.
 *  · The dimension check: the plan's terms produce the item schema (itemSchema of the catalogue); every item is checked
 *    against it. Findings carry a stable code and an i18n key (`inst.plan.check.<code>`, i18n/inst-plan).
 *  · A plan is a draft until a person publishes it; a published plan never changes, and the class's learners read it.
 */
import type { AxisId, AxisRule, Localized, PedagogyLang, TemplateFamily } from './pedagogy.ts';

export const LESSON_PLAN_ID_PATTERN = '^lp_[A-Za-z0-9_-]{6,64}$';
export const OUTCOME_ID_PATTERN = '^lo_[A-Za-z0-9_-]{6,64}$';
export const FRAMEWORK_ID_PATTERN = '^fw_[A-Za-z0-9_-]{6,64}$';
export const OUTCOME_MAP_ID_PATTERN = '^om_[A-Za-z0-9_-]{6,64}$';
/** an outcome's code in its framework (PHYS.3.2, A2-L-3 …) */
export const OUTCOME_CODE_PATTERN = '^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$';
/** a framework's version: any short label without spaces (2024, 1.1, v3) */
export const FRAMEWORK_VERSION_PATTERN = '^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$';

export const MAX_PLAN_TITLE = 120;
export const MAX_PLAN_TEXT = 4000;
export const MAX_PLAN_MINUTES = 600;
export const MAX_PHASES = 20;
export const MAX_PHASE_ITEMS = 60;
/** an exercise's name in a plan (its title or the start of its question, as the plan gives it) */
export const MAX_ITEM_TITLE = 200;
export const MAX_PLAN_OUTCOMES = 50;
export const MAX_TERMS_PER_AXIS = 12;
export const MAX_VARIANTS = 20;
export const MAX_REASON = 1000;
export const MAX_OUTCOME_TEXT = 1000;
export const MAX_FRAMEWORK_NAME = 120;
export const MAX_FRAMEWORK_OUTCOMES = 2000;
/** values one item gives along one dimension (most dimensions take one; a few, like the forms of representation, more) */
export const MAX_ITEM_VALUES = 8;

/** An outcome's level along one dimension of its taxonomy. */
export interface OutcomeLevel {
  readonly dimension: string;
  readonly value: string;
}

/** A learning outcome of a tenant. */
export interface LearningOutcome {
  readonly id: string;
  readonly tenantId: string;
  /** the framework it was imported with (null: defined on its own) */
  readonly frameworkId: string | null;
  readonly code: string | null;
  readonly text: string;
  readonly lang: PedagogyLang | null;
  /** a subject of the learning log (phys, a pack's subject) */
  readonly subject: string | null;
  /** an objective taxonomy: a catalogue term of the sub-axis objective-taxonomy (revised-bloom-taxonomy …) */
  readonly taxonomy: string | null;
  /** a level per dimension the taxonomy declares (cognitive-process → apply), in the taxonomy's order */
  readonly levels: readonly OutcomeLevel[];
  /** the catalogue release the taxonomy was checked against */
  readonly release: string | null;
  readonly madeBy: string;
  readonly madeAt: number;
}

/** A framework of outcomes imported whole (a curriculum, a standard): once per name and version. */
export interface OutcomeFramework {
  readonly id: string;
  readonly tenantId: string;
  readonly name: string;
  readonly version: string;
  /** where it comes from, for people (a URL, a ministry's decree) */
  readonly source: string | null;
  /** sha256 of its canonical content: the same framework again changes nothing */
  readonly hash: string;
  readonly outcomes: number;
  readonly importedBy: string;
  readonly importedAt: number;
}

export const OUTCOME_MAP_KINDS = ['item', 'outcome'] as const;
export type OutcomeMapKind = (typeof OUTCOME_MAP_KINDS)[number];

/** An outcome mapped to an item that serves it, or aligned to another outcome (of another framework). */
export interface OutcomeMap {
  readonly id: string;
  readonly tenantId: string;
  readonly outcomeId: string;
  readonly kind: OutcomeMapKind;
  readonly subject: string | null;
  readonly item: string | null;
  readonly target: string | null;
  readonly madeBy: string;
  readonly madeAt: number;
}

/** An item's values along one item dimension. */
export interface DimValues {
  readonly dimension: string;
  readonly values: readonly string[];
}

/** An item a phase uses, with its values along item dimensions (each dimension once). */
export interface PlanItem {
  readonly subject: string;
  readonly item: string;
  /** the exercise's name as the plan gives it (the packs live on the devices: the server knows ids only) */
  readonly title?: string;
  readonly dims: readonly DimValues[];
}

/** the values an item gives along a dimension ([] when none) */
export const valuesOf = (item: PlanItem, dimension: string): readonly string[] =>
  item.dims.find(d => d.dimension === dimension)?.values ?? [];

export interface PlanPhase {
  readonly title: string;
  readonly minutes: number;
  /** what happens in it, for the teacher */
  readonly text: string | null;
  /** the outcomes it serves (ids of the plan's outcomes) */
  readonly outcomes: readonly string[];
  readonly items: readonly PlanItem[];
}

/** A declared departure from the template's rule on one axis, with its reason. */
export interface PedagogyVariant {
  readonly axis: AxisId;
  readonly terms: readonly string[];
  readonly reason: string;
  /** epoch ms (who declared it is in the audit log, not in the plan) */
  readonly declaredAt: number;
}

/** The plan's pedagogy: terms per axis (axes not named are open), the template it follows, its declared variants. */
export interface PlanPedagogy {
  readonly terms: Readonly<Partial<Record<AxisId, readonly string[]>>>;
  readonly template: string | null;
  readonly variants: readonly PedagogyVariant[];
}

/** a draft changes; it is published once (learners read it) or discarded (nobody publishes it, it stays as a record) */
export const PLAN_STATUSES = ['draft', 'published', 'discarded'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];
/** where an AI draft's review stands (plan.get_draft, docs/adr/061) */
export const REVIEW_STATUSES = ['awaiting_approval', 'approved', 'rejected', 'discarded'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/**
 * The ref an AI-marked plan carries and its review item names (docs/adr/061): made by the server from the plan's own id,
 * never from the call (a client's correlation id named other people's items: phase-3 review S1-02, S2-03), so a plan's
 * publishing or discarding can settle only its own item.
 */
export const draftRefOf = (planId: string): string => `plan:${planId}`;
/**
 * The operations whose review item names a lesson plan by its draft ref: an agent's drafting, making or changing a plan
 * (inst.plan_review_operations of 033_lesson_plans.sql; phase-3 review S1R2-08). Publishing or discarding the draft
 * settles its maker's items of these, a manager's rejection of one stops it.
 */
export const PLAN_REVIEW_OPERATIONS: readonly string[] = [
  'plan.draft_with_ai',
  'plan.create_lesson_plan',
  'plan.update_lesson_plan',
  'plan.set_pedagogy',
  'plan.apply_template',
  'plan.declare_variant',
  'plan.duplicate_lesson_plan',
];

export interface LessonPlan {
  readonly id: string;
  readonly tenantId: string;
  /** the class it is for (null: the teacher's own, not yet for a class) */
  readonly classId: string | null;
  /** the reteaching lesson of the class picture it works out (docs/adr/047) */
  readonly reteachId: string | null;
  readonly title: string;
  readonly subject: string | null;
  /** the catalogue release its terms are read in */
  readonly release: string;
  /** the minutes it has */
  readonly minutes: number;
  readonly outcomes: readonly string[];
  readonly phases: readonly PlanPhase[];
  readonly pedagogy: PlanPedagogy;
  readonly status: PlanStatus;
  /** what AI wrote into it: its draft ref, always draftRefOf(id), the ref its review item names (docs/adr/061); null: only people */
  readonly aiRef: string | null;
  /** a manager rejected the review item of this AI draft in the oversight queue: it is never published (docs/adr/061) */
  readonly aiRejected: boolean;
  readonly madeBy: string;
  readonly madeAt: number;
  readonly updatedAt: number;
  /** grows by one on every change */
  readonly revision: number;
  readonly publishedBy: string | null;
  readonly publishedAt: number | null;
  /**
   * when it was archived (phase-3 review S3-05): out of the default lists, the counts and the coverage, under the list's
   * "Archived" filter; nothing else about it changes, and unarchiving brings it back. Absent or null: not archived.
   */
  readonly archivedAt?: number | null;
}

/** A template as plans use it: the catalogue's, or Noema Academy's own («Αυτομελέτη noema»). */
export interface PlanTemplate {
  readonly id: string;
  readonly name: Localized;
  readonly family: TemplateFamily;
  readonly field: string;
  readonly rules: readonly AxisRule[];
  /** catalogue: from the release; noema: built from the run-time policy (docs/adr/027) */
  readonly origin: 'catalogue' | 'noema';
}

/** the id of Noema Academy's own template: the self-study policy as a template */
export const SELF_STUDY_TEMPLATE = 'noema-self-study';

export const FINDING_SEVERITIES = ['error', 'warning', 'info'] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

/** The stable codes of the plan's checks; each has the i18n key `inst.plan.check.<code>` in en, el, ru, de, fr. */
export const CHECK_CODES = [
  // the dimension check (plan.check_dimensions)
  'unknown_term',
  'dimension_conflict',
  'dimension_no_items',
  'dimension_missing',
  'dimension_value_uncovered',
  'dimension_too_few',
  'dimension_value_not_allowed',
  'dimension_unknown',
  // the lesson plan check (plan.check_lesson_plan)
  'term_wrong_axis',
  'term_myth',
  'template_locked',
  'template_restricted',
  'template_variant',
  'axis_open',
  'time_over',
  'time_under',
  'no_phases',
  'outcome_unknown',
  'outcome_unserved',
  'outcome_taxonomy_not_chosen',
  'release_old',
] as const;
export type CheckCode = (typeof CHECK_CODES)[number];

/** One finding of a check: a stable code, how bad, its i18n key and the values its message names. */
export interface Finding {
  readonly code: CheckCode;
  readonly severity: FindingSeverity;
  /** `inst.plan.check.<code>` */
  readonly key: string;
  readonly params: Readonly<Record<string, string | number>>;
  /** where in the plan (a JSON pointer: /phases/0/items/2) */
  readonly path?: string;
}

export const findingKey = (code: CheckCode): string => `inst.plan.check.${code}`;
