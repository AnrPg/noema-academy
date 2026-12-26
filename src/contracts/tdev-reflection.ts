/**
 * Reflection with data and the teacher's advisor (context C18; plan TD1-SIM, code Τ4, docs/adr/099), shared by the
 * operations' schemas (src/contracts/operations/catalog/tdev.ts), the TeacherReflectionStore port and its adapters and the
 * teacher-dev feature.
 *
 *  · A **reflection** is what a teacher taps after a lesson: how it went and what they will do next time, with an
 *    optional private note. It is about a lesson of a class (an attendance lesson, docs/adr/081) and/or a lesson plan
 *    (docs/adr/060), and keeps the plan's pedagogy terms and subject as they were when it was recorded. One per lesson
 *    per teacher: recording again replaces it (its revision moves on).
 *  · **Insights** link the terms of the lessons a teacher reflected on with what happened afterwards in the class
 *    (retention at about 7 days, errors and their error tags, engagement), as indications with their sample size and
 *    uncertainty — never as a cause. Worked out when asked; never stored.
 *  · An **advisor suggestion** is the teacher's advisor agent's proposal for one ISO week: one technique (a catalogue
 *    term), the pattern and its evidence size that led to it, the unit that teaches it and a scenario that practises
 *    it. Stored as a derived record (engine version, evidence ids, created at), so the outcome loop can later read
 *    whether the teacher practised or planned with the term. It never carries a score, rank or grade of the teacher.
 *  · Everything here is the teacher's own: only they read it (row-level security), no manager or head teacher; events
 *    carry ids only; the note is never in an event, an audit entry or a log.
 */
import { DIAGNOSTIC_CRITERIA } from './tdev.ts';

export const REFLECTION_ID_PATTERN = '^rf_[A-Za-z0-9_-]{6,64}$';
export const ADVICE_ID_PATTERN = '^adv_[A-Za-z0-9_-]{6,64}$';
/** an ISO week: 2027-W09 */
export const ISO_WEEK_PATTERN = '^\\d{4}-W(0[1-9]|[1-4]\\d|5[0-3])$';

/** The first tap: how the lesson went against its plan. */
export const REFLECTION_WENT = ['as_planned', 'partly', 'not_as_planned'] as const;
export type ReflectionWent = (typeof REFLECTION_WENT)[number];
/** The second tap: what the teacher will do with it next time. */
export const REFLECTION_NEXT = ['keep', 'adjust', 'change'] as const;
export type ReflectionNext = (typeof REFLECTION_NEXT)[number];
/** the longest private note, in characters */
export const MAX_REFLECTION_NOTE = 500;
/** the most terms a reflection keeps from its plan */
export const MAX_REFLECTION_TERMS = 40;

export interface Reflection {
  readonly id: string;
  readonly tenantId: string;
  /** the teacher: the only one who reads it */
  readonly personId: string;
  /** the class it was taught in (null: a plan of the teacher's own, for no class) */
  readonly classId: string | null;
  /** the class's lesson (an attendance lesson, docs/adr/081), if any */
  readonly lessonId: string | null;
  /** the lesson plan taught (docs/adr/060), if any */
  readonly planId: string | null;
  /** when it was taught (the lesson's start; or the moment the teacher named) */
  readonly taughtAt: number;
  /** the plan's subject, as shared answers name it (null: every subject of the class) */
  readonly subject: string | null;
  /** the plan's pedagogy terms when it was recorded, sorted (catalogue ids) */
  readonly terms: readonly string[];
  readonly went: ReflectionWent;
  readonly next: ReflectionNext;
  /** the teacher's private note (≤ 500 characters): theirs alone, in their export, never in an event, audit or log */
  readonly note: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
  /** 1 when first recorded; grows by one each time it is recorded again */
  readonly revision: number;
}

/* ── insights ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** What happened afterwards, measured per lesson. */
export const INSIGHT_MEASURES = ['retention_7d', 'errors', 'engagement'] as const;
export type InsightMeasure = (typeof INSIGHT_MEASURES)[number];
/** Why an indication is not shown. */
export const HELD_BACK_REASONS = ['too_few_lessons', 'too_few_learners', 'no_comparison'] as const;
export type HeldBackReason = (typeof HELD_BACK_REASONS)[number];
/** the comparison an indication makes */
export const INSIGHT_COMPARISONS = ['with_vs_without'] as const;
/** the fewest lessons each side of a comparison needs before it is shown */
export const MIN_INSIGHT_LESSONS = 2;
/** the reflections insights look at: the last 26 weeks */
export const INSIGHT_WINDOW_MS = 26 * 7 * 86_400_000;
/** the i18n key of the words every indication carries */
export const NOT_A_CAUSE_KEY = 'inst.tdev.insight.not_a_cause';

/* ── the advisor ──────────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * The patterns the training rules know (one place: src/features/teacher-dev/domain/suggestions.ts), those of phase 3
 * (docs/adr/063) and those of the design doc D §7.7 (docs/adr/099).
 */
export const TRAINING_PATTERNS = [
  'misconceptions_in_class',
  'stuck_items',
  'learners_need_help',
  ...DIAGNOSTIC_CRITERIA.map(c => `diagnostic_${c}` as const),
  'first_steps',
  'misconception_after_reteach',
  'plans_without_retrieval',
  'unused_distractors',
  'feedback_self_level',
  'predictions_off',
  'lessons_off_plan',
] as const;
export type TrainingPattern = (typeof TRAINING_PATTERNS)[number];

/** the advisor agent's id in the decision records, and its version (the engine version its records carry) */
export const ADVISOR_AGENT = 'advisor';
export const ADVISOR_VERSION = '1.0.0';
/** the advisor's outcome: did the teacher practise or plan with the suggested term within this many days? */
export const ADVISOR_OUTCOME_DAYS = 14;
/** the earlier weeks tdev.get_weekly_suggestion gives back with this week's (its `history`) */
export const ADVISOR_HISTORY = 12;
/** tdev.list_taught_lessons: how many days back it looks by default, at most, and how many lessons it answers at most */
export const TAUGHT_LESSON_DAYS = 14;
export const MAX_TAUGHT_LESSON_DAYS = 31;
export const MAX_TAUGHT_LESSONS = 60;

/** The advisor's decision, as the L2 framework records it (docs/adr/024), without the candidates' internal weights. */
export interface AdvisorDecision {
  /** the decision record's id (dr_…) */
  readonly id: string;
  readonly agent: { readonly id: string; readonly version: string };
  readonly policy: string;
  readonly rollout: 'observe_only' | 'soft_block' | 'hard_block';
  readonly power: 'inform' | 'suggest';
  readonly status: 'applied' | 'observed' | 'deferred' | 'rejected';
  readonly checks: readonly { readonly rule: string; readonly passed: boolean; readonly note?: string }[];
  readonly seed: string;
  /** the patterns it weighed, in its order (the one chosen first) */
  readonly considered: readonly TrainingPattern[];
  readonly outcome: { readonly measure: string; readonly due: string };
}

export interface AdvisorSuggestion {
  readonly id: string;
  readonly tenantId: string;
  /** the teacher: the only one who reads it */
  readonly personId: string;
  /** the ISO week it is for, in the tenant's time zone */
  readonly week: string;
  /** the week's first moment (Monday 00:00 in the zone), epoch ms */
  readonly weekStart: number;
  /** the pattern that led to it (the reason) */
  readonly pattern: TrainingPattern;
  /** the technique: a catalogue term */
  readonly term: string;
  /** the unit that teaches it: the catalogue axis the term belongs to */
  readonly axis: string;
  /** a scenario that practises it */
  readonly scenarioId: string;
  /** how much evidence: the cells, lessons, plans, predictions or runs that show the pattern, and in how many classes */
  readonly evidence: { readonly size: number; readonly classes: number };
  /** the teacher's own records it rests on (reflections, plans, predictions, runs, classes): ids only, never a learner */
  readonly evidenceIds: readonly string[];
  /** the rules' version (advisor@x.y.z) */
  readonly engineVersion: string;
  readonly decision: AdvisorDecision;
  /** the outcome loop's value once due: 1 practised or planned with the term, 0 not (null: not measured yet) */
  readonly outcome: { readonly value: 0 | 1; readonly at: number } | null;
  readonly createdAt: number;
}
