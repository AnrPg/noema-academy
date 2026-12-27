/**
 * Early warnings, progress reports for families, normalisation and the portfolio (plan S1-GRD, docs/adr/091), contexts
 * C9, C16 and C19: shared by the operations' schemas (catalog/grades.ts), the GradesStore and PortfolioStore ports and
 * their adapters, and the gradebook and portfolio features. They extend the gradebook of G1-BOOK (docs/adr/045).
 *
 *  · The school's grade rules (`grade.set_rules`): the thresholds of the early warnings and who may normalise, for the
 *    whole school or a unit of its tree (S1-HIER); the nearest unit up the tree that has its own rules wins.
 *  · Early warnings are suggestions to staff, never shown to a learner or a family: explainable signals (attendance from
 *    S1-CLS, missing and late work from the assignments, the grade trend from the gradebook) against the school's
 *    thresholds, worked out when asked, never stored. A person reviews one and decides; the review keeps the signals
 *    they saw. No emotion is inferred, and no camera or voice is used.
 *  · A progress report is one learner's for one period of a class: the facts (grades, outcomes, attendance, work) taken
 *    from the gradebook and the class when it is made, and the teacher's comment. Draft, in review, approved, sent: AI
 *    may draft the comment only as a draft a person edits and approves; a person sends it, to the learner and the
 *    guardians who receive reports (S1-ENR's guardian links).
 *  · A normalisation run adjusts the standing grade entries of one assessment of one or more classes — z or T score,
 *    percentile, a curve, or IRT over item-level responses — into adjusted values kept apart: the raw grade never
 *    changes. Every run is recorded and can be reverted; at most one active run adjusts an entry.
 *  · A learner's portfolio: pieces of work and evidence the learner chooses, each shown to whom they choose; the staff
 *    who may see the learner comment on the pieces shown to them.
 *  · Aggregates come from groups of at least MIN_GROUP learners, and nothing ranks teachers by their learners' results.
 */
import { FULL } from './gradebook.ts';

export const RUN_ID_PATTERN = '^nr_[A-Za-z0-9_-]{6,64}$';
export const REPORT_ID_PATTERN = '^pr_[A-Za-z0-9_-]{6,64}$';
export const REVIEW_ID_PATTERN = '^wr_[A-Za-z0-9_-]{6,64}$';
export const PIECE_ID_PATTERN = '^pf_[A-Za-z0-9_-]{6,64}$';
export const COMMENT_ID_PATTERN = '^pc_[A-Za-z0-9_-]{6,64}$';
export const ITEM_KEY_PATTERN = '^[A-Za-z0-9_.:-]{1,120}$';

/** the smallest group an aggregate is worked out for (the owner's decision: 5) */
export const MIN_GROUP = 5;

export const GRADES_LIMITS = Object.freeze({
  maxComment: 4000,
  maxNote: 1000,
  maxPeriodLabel: 80,
  /** the longest period of a report */
  maxPeriodDays: 400,
  /** learners per class a call works on */
  maxLearners: 500,
  /** reports one publish sends */
  maxPublish: 500,
  /** classes one normalisation run spans */
  maxRunClasses: 20,
  /** classes a digest of warnings reads */
  maxDigestClasses: 200,
  /** portfolio */
  maxPieces: 500,
  maxTitle: 200,
  maxPieceNote: 2000,
  maxUrl: 2000,
  maxCommentBody: 2000,
  maxOutcomes: 20,
  /** item responses one IRT run reads */
  maxResponses: 200_000,
  /** fewer calibrated items than this: an IRT run warns small_sample (review S2-13) */
  fewIrtItems: 10,
});

/* ── the school's grade rules ────────────────────────────────────────────────────────────────────────────────────── */

/** The thresholds of the early warnings: a null switches that signal off. */
export interface WarningThresholds {
  /** the days looked back on */
  readonly windowDays: number;
  /** attendance (present or late, of the lessons not excused) below this, in basis points */
  readonly attendanceRate: number | null;
  /** at least this many unexcused absences */
  readonly absences: number | null;
  /** at least this many late arrivals */
  readonly lateArrivals: number | null;
  /** at least this many pieces of work missing (past due, no longer taken) */
  readonly missingWork: number | null;
  /** at least this many pieces of work late (handed in late, or overdue and still taken) */
  readonly lateWork: number | null;
  /** the mean of the recent half of the window this many basis points below the earlier half's */
  readonly gradeDrop: number | null;
  /** a warning needs at least this many signals */
  readonly minSignals: number;
}

export const DEFAULT_THRESHOLDS: WarningThresholds = Object.freeze({
  windowDays: 28,
  attendanceRate: 8_500,
  absences: 3,
  lateArrivals: null,
  missingWork: 2,
  lateWork: 3,
  gradeDrop: 1_500,
  minSignals: 1,
});

export const THRESHOLD_LIMITS = Object.freeze({
  minWindowDays: 7,
  maxWindowDays: 120,
  maxCount: 50,
  maxSignals: 6,
});

/**
 * Who may run a normalisation: the managers only; or also whoever has a role allowing `learner.assess` in the unit of
 * every class of the run or above (heads of department); or also a teacher of every class of the run.
 */
export const NORMALISERS = ['managers', 'assessors', 'teachers'] as const;
export type Normalisers = (typeof NORMALISERS)[number];
export const DEFAULT_NORMALISERS: Normalisers = 'assessors';

export interface GradeRules {
  readonly tenantId: string;
  /** null: the whole school's */
  readonly unitId: string | null;
  readonly warnings: WarningThresholds;
  readonly normalisers: Normalisers;
  readonly setBy: string;
  readonly setAt: number;
  readonly revision: number;
}

/* ── early warnings ──────────────────────────────────────────────────────────────────────────────────────────────── */

export const SIGNAL_KINDS = ['attendance_rate', 'absences', 'late_arrivals', 'missing_work', 'late_work', 'grade_drop'] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];

/**
 * A signal, as the learning agents give their reasons (ADR 019, src/features/agents): a code, the words' key
 * (inst.grades.signal.<kind> in i18n/inst-grades) and their params, and the records it rests on.
 */
export interface Signal {
  readonly kind: SignalKind;
  readonly key: string;
  /** what was measured and the threshold it crossed (counts, basis points, days) */
  readonly params: Readonly<Record<string, number>>;
  /** the lessons, assignments or grade entries it rests on */
  readonly refs: readonly string[];
}

/** What a person decides about a warning. */
export const WARNING_DECISIONS = ['act', 'seen', 'not_a_concern'] as const;
export type WarningDecision = (typeof WARNING_DECISIONS)[number];
/** What a person who acts will do (they do it themselves: nothing is sent or changed by the decision). */
export const WARNING_ACTIONS = ['talk_with_learner', 'contact_family', 'refer_support', 'adjust_teaching', 'other'] as const;
export type WarningAction = (typeof WARNING_ACTIONS)[number];

/** A person's review of a warning: the signals they saw, what they decided. Never changed. */
export interface WarningReview {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly learnerId: string;
  readonly signals: readonly Signal[];
  readonly decision: WarningDecision;
  readonly action: WarningAction | null;
  readonly note: string;
  readonly reviewedBy: string;
  readonly reviewedAt: number;
}

/* ── progress reports ────────────────────────────────────────────────────────────────────────────────────────────── */

export const REPORT_STATUSES = ['draft', 'in_review', 'approved', 'sent'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
/** What a person does with a report: hand it for review, approve it, send it back to draft. */
export const REPORT_STEPS = ['submit', 'approve', 'return'] as const;
export type ReportStep = (typeof REPORT_STEPS)[number];

/** The facts of a report, taken from the gradebook and the class for its period. */
export interface ReportFacts {
  /** the scale the grades are read in */
  readonly scale: string;
  /** the weighted mean of the period's grades, basis points and in the scale (null: no grades) */
  readonly final: number | null;
  readonly finalLabel: string | null;
  readonly passes: boolean | null;
  readonly categories: readonly { readonly key: string; readonly name: string; readonly entries: number; readonly mean: number | null }[];
  readonly outcomes: { readonly reached: number; readonly total: number };
  readonly attendance: {
    readonly lessons: number;
    readonly present: number;
    readonly late: number;
    readonly absent: number;
    readonly excused: number;
    readonly rate: number | null;
  };
  readonly work: {
    readonly due: number;
    readonly handedIn: number;
    readonly late: number;
    readonly missing: number;
    readonly excused: number;
  };
}

export interface ProgressReport {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly learnerId: string;
  readonly periodLabel: string;
  readonly periodFrom: number;
  readonly periodTo: number;
  readonly facts: ReportFacts;
  readonly comment: string;
  /** the comment was drafted by an AI (the mark stays when a person edits it) */
  readonly aiDrafted: boolean;
  readonly status: ReportStatus;
  /** the guardians it went to (set when it is sent) */
  readonly recipients: readonly string[];
  readonly createdBy: string;
  readonly createdAt: number;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly approvedBy: string | null;
  readonly approvedAt: number | null;
  readonly sentBy: string | null;
  readonly sentAt: number | null;
  readonly revision: number;
}

/* ── normalisation ───────────────────────────────────────────────────────────────────────────────────────────────── */

export const NORM_METHODS = ['z', 't', 'percentile', 'curve', 'irt'] as const;
export type NormMethod = (typeof NORM_METHODS)[number];
export const CURVES = ['add', 'top', 'root'] as const;
export type Curve = (typeof CURVES)[number];
export const IRT_MODELS = ['rasch', '2pl'] as const;
export type IrtModel = (typeof IRT_MODELS)[number];

/**
 * A method's parameters. z and T: the adjusted grade is mean + z × spread (basis points; 5 000 and 1 000 unless set, so
 * a T score of 60 is 6 000). curve: add points (never above full marks), scale the best up to `top`, or the root curve
 * (√ of the fraction). IRT: the model (Rasch's partial credit model by JML, or 2PL by marginal maximum likelihood with
 * EM) over the item responses of an exam; the adjusted grade is the expected fraction of the exam's items.
 */
export interface NormParams {
  readonly mean?: number;
  readonly spread?: number;
  readonly curve?: Curve;
  readonly points?: number;
  readonly top?: number;
  readonly model?: IrtModel;
  readonly examId?: string;
}

/** Which grade entries a run adjusts: the standing entries of one category of these classes, of one assignment or
 *  dated in [from, to). Each learner has one. */
export interface RunScope {
  readonly classIds: readonly string[];
  readonly category: string;
  readonly assignmentId: string | null;
  readonly from: number | null;
  readonly to: number | null;
}

/** An adjusted value of an entry: the raw score is the entry's, copied. */
export interface NormalisedMark {
  readonly runId: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly entryId: string;
  readonly learnerId: string;
  readonly raw: number;
  readonly adjusted: number;
  /** the method's own number: z, T, the percentile rank, the ability θ */
  readonly value: number;
  readonly status: 'active' | 'reverted';
  readonly appliedBy: string;
}

export interface IrtItemStat {
  readonly item: string;
  readonly max: number;
  readonly responses: number;
  /** difficulty (Rasch: the mean of the item's thresholds; 2PL: b) */
  readonly difficulty: number;
  /** 2PL only */
  readonly discrimination?: number;
  /** Rasch only: the thresholds of a partial-credit item */
  readonly thresholds?: readonly number[];
  /** Rasch only: mean squares of the residuals, information-weighted and unweighted (about 1 when the item fits) */
  readonly infit?: number;
  readonly outfit?: number;
}

/** What a run worked out, for whoever reads it: the group's statistics, IRT's estimation and its warnings. */
export interface RunSummary {
  /** n, mean, sd: every grade in the scope, raw */
  readonly n: number;
  readonly mean: number;
  readonly sd: number;
  /** adjustedN, adjustedMean, adjustedSd: the grades the method adjusted (IRT leaves learners it did not measure raw) */
  readonly adjustedN: number;
  readonly adjustedMean: number;
  readonly adjustedSd: number;
  /** how many adjusted grades were held at 0 or full marks (z and T scores with a wide spread; warning `clipped`) */
  readonly clipped: number;
  readonly irt?: {
    readonly model: IrtModel;
    readonly iterations: number;
    readonly converged: boolean;
    readonly logLikelihood: number;
    readonly items: readonly IrtItemStat[];
    /** items left out: every answer in one category (no information) */
    readonly excludedItems: readonly string[];
    /** learners with an entry and no response to the exam's items: not adjusted */
    readonly skipped: readonly string[];
  };
  readonly warnings: readonly string[];
}

export const RUN_STATUSES = ['active', 'reverted'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export interface NormalisationRun {
  readonly id: string;
  readonly tenantId: string;
  readonly scope: RunScope;
  readonly method: NormMethod;
  readonly params: NormParams;
  readonly summary: RunSummary;
  readonly status: RunStatus;
  readonly appliedBy: string;
  readonly appliedAt: number;
  readonly revertedBy: string | null;
  readonly revertedAt: number | null;
  readonly revertReason: string;
}

/**
 * A learner's answer to an item, as IRT reads it: the category reached, 0 to `max` (a right answer of a one-point
 * item is 1). Where they come from is the ItemResponseSource port (src/ports/item-responses.ts).
 */
export interface ItemResponse {
  readonly learnerId: string;
  readonly item: string;
  readonly score: number;
  readonly max: number;
}

/* ── the portfolio ───────────────────────────────────────────────────────────────────────────────────────────────── */

export const PIECE_KINDS = ['work', 'exam', 'project', 'evidence'] as const;
export type PieceKind = (typeof PIECE_KINDS)[number];
/** Who reads a piece: the learner only; the staff who may see the learner too; their guardians too. */
export const PIECE_VISIBILITIES = ['self', 'school', 'family'] as const;
export type PieceVisibility = (typeof PIECE_VISIBILITIES)[number];

export interface PortfolioPiece {
  readonly id: string;
  readonly tenantId: string;
  readonly learnerId: string;
  readonly kind: PieceKind;
  /** the class it was done in (null: none) */
  readonly classId: string | null;
  /** an assignment (work) or an exam of the learner's (null: a project or evidence of their own) */
  readonly refId: string | null;
  readonly title: string;
  /** the learner's own words on it */
  readonly note: string;
  readonly url: string | null;
  readonly outcomes: readonly string[];
  readonly takenAt: number;
  readonly visibility: PieceVisibility;
  readonly starred: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly revision: number;
}

export interface PortfolioComment {
  readonly id: string;
  readonly tenantId: string;
  readonly pieceId: string;
  readonly learnerId: string;
  readonly authorId: string;
  readonly body: string;
  readonly createdAt: number;
}

/* ── refusals ────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Why a call is refused (input.constraint, params.rule): each has its words, inst.grades.problem.<rule>. */
export const GRADES_RULES = [
  'erasing',
  'unit_unknown',
  'thresholds',
  // warnings
  'no_warning',
  'warning_changed',
  'action_needed',
  // reports
  'period',
  'no_gradebook',
  'not_learner',
  'report_sent',
  'report_step',
  'comment_missing',
  'not_approved',
  // normalisation
  'scope',
  'group_too_small',
  'one_entry_each',
  'already_normalised',
  'no_spread',
  'curve_lowers',
  'params',
  'irt_no_responses',
  'irt_items',
  'irt_no_convergence',
  'irt_dichotomous',
  'run_reverted',
  'irt_exam_scope',
  'reason_missing',
  // the portfolio
  'piece_ref',
  'piece_hidden',
  'url',
] as const;
export type GradesRule = (typeof GRADES_RULES)[number];

/** clamp a value to a grade in basis points */
export const toBasisPoints = (x: number): number => Math.max(0, Math.min(FULL, Math.round(x)));
