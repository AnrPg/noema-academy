/**
 * Graduation rules, the degree audit, what-if and the transcript of records (plan U1-GRAD, docs/adr/101, 102), context
 * C10 with C9: shared by the operations' schemas, the GraduationStore port and its adapters, and the credentials feature.
 *
 *  · A graduation rule (`rl_…`) belongs to one programme of U1-PROG (docs/adr/093). It is a tree of nodes (a
 *    Specification kept as data): all of, any of, at least n of, a course passed, a course with a minimum grade, every
 *    course of a set passed, at least (or at most) so many ECTS from a set, a minimum average, admitted to a programme
 *    (a specialisation is a programme the learner is admitted to as well). The draft is edited with a revision.
 *  · Publishing freezes the draft as a numbered version for the intakes from a year on, with the evaluator it is read
 *    by (EVALUATOR_VERSION when published). A learner is bound to the version of their intake year (the year they were
 *    admitted to the programme, in the institution's time zone): a later version never changes an older learner's audit.
 *  · The evaluator answers with an explanation tree: every node met or not, what it has and needs, the courses that
 *    count and, when not met, what is missing. The final check and "what am I missing" are the same tree.
 *  · What-if evaluates the same rules over facts changed in memory (another programme, planned courses, assumed grades)
 *    and writes nothing; a learner may keep a few scenarios (`ws_…`) to compare.
 *  · A transcript (`tr_…`) is a snapshot of the learner's record (courses, ECTS, grades, the audit's verdict) with the
 *    words of its language, signed by the institution's key (the Signer port) and printed as a PDF that the same
 *    snapshot always gives byte for byte.
 */
import type { Revocation } from './credentials.ts';
import type { ScaleDef } from './gradebook.ts';

export const GRAD_ID = Object.freeze({
  rule: '^rl_[A-Za-z0-9_-]{6,64}$',
  transcript: '^tr_[A-Za-z0-9_-]{6,64}$',
  scenario: '^ws_[A-Za-z0-9_-]{6,64}$',
});
/** a node's own key in its tree (kept across versions: the compare of two versions pairs nodes by it) */
export const NODE_ID_PATTERN = '^[a-z0-9][a-z0-9_-]{0,39}$';
/** a course code's prefix in a set of courses ("CS3", "MATH") */
export const CODE_PREFIX_PATTERN = '^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,15}$';

export const GRAD_LIMITS = Object.freeze({
  maxName: 200,
  maxLabel: 120,
  maxNodes: 300,
  maxDepth: 10,
  maxChildren: 60,
  maxSetCourses: 500,
  maxPrefixes: 20,
  maxCaps: 10,
  maxEcts: 720,
  minYear: 1950,
  maxYear: 2200,
  /** transcripts issued in one call */
  maxBatch: 100,
  /** a learner's saved what-if scenarios */
  maxScenarios: 20,
  maxScenarioCourses: 60,
  maxScenarioProgrammes: 10,
  maxGrade: 40,
});

/** The evaluator a version is published with now. A version keeps the evaluator it was published with for ever. */
export const EVALUATOR_VERSION = 1;
export const EVALUATORS = [1] as const;

export const NODE_KINDS = [
  'all_of',
  'any_of',
  'at_least',
  'course_passed',
  'course_grade',
  'all_passed',
  'min_ects',
  'max_ects',
  'min_average',
  'in_programme',
] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

/**
 * A set of courses: every condition given holds (none given: every course). `programmeId` with `kind`: the programme's
 * compulsory or elective courses; `level`: the first digit of the course code's number (CS301 → 3).
 */
export interface CourseSet {
  readonly courses?: readonly string[];
  readonly programmeId?: string;
  readonly kind?: 'compulsory' | 'elective';
  readonly unitId?: string;
  readonly codePrefixes?: readonly string[];
  readonly level?: number;
}

interface NodeBase {
  /** its key in the tree: unique, kept across versions (define_rule gives one to a node that has none) */
  readonly id: string;
  /** the institution's own name for it ("Electives A"); the words of its kind otherwise */
  readonly label?: string;
}
export type RuleNode =
  | (NodeBase & { readonly kind: 'all_of' | 'any_of'; readonly children: readonly RuleNode[] })
  | (NodeBase & { readonly kind: 'at_least'; readonly n: number; readonly children: readonly RuleNode[] })
  | (NodeBase & { readonly kind: 'course_passed'; readonly courseId: string })
  /** `min` written in the scale `scale` (a built-in or the tenant's own): "5", "C" */
  | (NodeBase & { readonly kind: 'course_grade'; readonly courseId: string; readonly min: string; readonly scale: string })
  | (NodeBase & { readonly kind: 'all_passed'; readonly from: CourseSet })
  /** ECTS earned from `from` (none: every course); each cap counts at most `max` ECTS of its own set */
  | (NodeBase & {
      readonly kind: 'min_ects';
      readonly min: number;
      readonly from?: CourseSet;
      readonly caps?: readonly { readonly from: CourseSet; readonly max: number }[];
    })
  /** at most `max` ECTS earned from `from` */
  | (NodeBase & { readonly kind: 'max_ects'; readonly max: number; readonly from: CourseSet })
  /** the mean of the final grades of the completed courses of `from` with a grade, weighted by ECTS or plain */
  | (NodeBase & {
      readonly kind: 'min_average';
      readonly min: string;
      readonly scale: string;
      readonly from?: CourseSet;
      readonly weighting: 'ects' | 'plain';
    })
  | (NodeBase & { readonly kind: 'in_programme'; readonly programmeId: string });

export const isGroup = (n: RuleNode): n is Extract<RuleNode, { children: readonly RuleNode[] }> =>
  n.kind === 'all_of' || n.kind === 'any_of' || n.kind === 'at_least';

export interface GradRule {
  readonly id: string;
  readonly tenantId: string;
  readonly programmeId: string;
  /** the programme's unit, kept for the row rules (null: the institution's) */
  readonly unitId: string | null;
  readonly name: string;
  /** the draft being edited (published versions are frozen apart) */
  readonly draft: RuleNode;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

export interface RuleVersion {
  readonly tenantId: string;
  readonly ruleId: string;
  readonly unitId: string | null;
  /** 1, 2, 3 … in the order published */
  readonly version: number;
  /** the learners admitted from this year on are bound to it, until a later version's year */
  readonly intakeYear: number;
  /** the evaluator it is read by, for ever */
  readonly evaluator: number;
  readonly tree: RuleNode;
  /** sha-256 (hex) of the canonical tree: the same tree always has the same digest */
  readonly digest: string;
  readonly note: string;
  readonly publishedBy: string;
  readonly publishedAt: number;
}

/* ── the explanation tree ─────────────────────────────────────────────────────────────────────────────────────────── */

export const MEASURES = ['requirements', 'courses', 'ects', 'grade', 'programme'] as const;
export type Measure = (typeof MEASURES)[number];

/** What a node still needs. `choose`: n more of the options (each option is what that child still needs). */
export type Missing =
  | { readonly kind: 'course'; readonly node: string; readonly courseId: string }
  | {
      readonly kind: 'grade';
      readonly node: string;
      readonly courseId: string;
      readonly need: string;
      readonly have: string | null;
      readonly scale: string;
    }
  | { readonly kind: 'ects'; readonly node: string; readonly ects: number }
  | { readonly kind: 'over'; readonly node: string; readonly ects: number }
  | { readonly kind: 'average'; readonly node: string; readonly need: string; readonly have: string | null; readonly scale: string }
  | { readonly kind: 'programme'; readonly node: string; readonly programmeId: string }
  | {
      readonly kind: 'choose';
      readonly node: string;
      readonly n: number;
      readonly options: readonly { readonly node: string; readonly missing: readonly Missing[] }[];
    };

export interface Explained {
  readonly id: string;
  readonly kind: NodeKind;
  readonly label?: string;
  readonly met: boolean;
  readonly measure: Measure;
  /** what it has and needs, in its measure (ECTS, courses, child requirements, 1 for a grade or a programme met) */
  readonly have: number;
  readonly need: number;
  /** how far, in basis points (0–10 000) */
  readonly progress: number;
  /** a grade or an average as its scale writes it */
  readonly shown?: { readonly have: string | null; readonly need: string; readonly scale: string };
  /** the courses that count towards it (ids, by code) */
  readonly counted: readonly string[];
  /** empty when met */
  readonly missing: readonly Missing[];
  readonly children?: readonly Explained[];
}

/** A course as the evaluator sees it. */
export interface CourseFact {
  readonly courseId: string;
  readonly code: string;
  readonly ects: number;
  readonly unitId: string | null;
  readonly completed: boolean;
  /** the final grade of the completed course, in basis points (null: none, a pass/fail course) */
  readonly score: number | null;
  /** a what-if's: planned, or its grade assumed */
  readonly hypothetical: boolean;
}

/** Everything the evaluator reads. */
export interface GradFacts {
  /** the programmes the learner is admitted to now */
  readonly programmes: readonly string[];
  /** the learner's courses: completed, or (what-if) planned */
  readonly courses: readonly CourseFact[];
  /** the institution's course catalogue (the sets of courses are read in it) */
  readonly known: readonly { readonly courseId: string; readonly code: string; readonly ects: number; readonly unitId: string | null }[];
  /** the programmes' courses (for the sets that name a programme) */
  readonly catalogue: Readonly<Record<string, readonly { readonly courseId: string; readonly kind: 'compulsory' | 'elective' }[]>>;
  /** the scales the tree names */
  readonly scales: Readonly<Record<string, ScaleDef>>;
}

export interface Audit {
  readonly met: boolean;
  readonly progress: number;
  readonly tree: Explained;
  /** what is missing, from the root down: empty exactly when met */
  readonly missing: readonly Missing[];
}

/* ── what-if ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface AssumedGrade {
  readonly courseId: string;
  readonly grade: string;
  readonly scale: string;
}
/** A change tried: other programmes (a specialisation is one), courses planned (with a grade assumed or not), grades assumed. */
export interface WhatIfChanges {
  /** check the rules of this programme instead (default: the learner's) */
  readonly programmeId?: string;
  readonly addProgrammes?: readonly string[];
  readonly removeProgrammes?: readonly string[];
  readonly planned?: readonly { readonly courseId: string; readonly grade?: string; readonly scale?: string }[];
  readonly grades?: readonly AssumedGrade[];
}

export interface Scenario {
  readonly id: string;
  readonly tenantId: string;
  readonly personId: string;
  readonly name: string;
  readonly changes: WhatIfChanges;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/* ── the transcript ───────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * Who previews, lists and issues a learner's transcript besides the learner: the office, its staff included (the
 * owner's pending decision on the registrar, 2026-12-27; the recommended option is built until they answer: ADR 102
 * "The office's staff issue"). To revert: ['owner', 'admin'], and drop inst.record_grades' staff.
 */
export const TRANSCRIPT_OFFICE = ['owner', 'admin', 'staff'] as const;

export const TRANSCRIPT_LANGUAGES = ['en', 'el', 'ru', 'de', 'fr'] as const;
export type TranscriptLanguage = (typeof TRANSCRIPT_LANGUAGES)[number];

/** The words a transcript prints, by key (`inst.cred.transcript.<key>` in i18n/inst-cred), kept in its snapshot. */
export const TRANSCRIPT_WORDS = [
  'title',
  'learner',
  'programme',
  'intake',
  'course',
  'code',
  'term',
  'ects',
  'grade',
  'completed',
  'total_ects',
  'average',
  'requirements_met',
  'requirements_open',
  'issued',
  'signed',
  'check',
  'page',
] as const;
export type TranscriptWord = (typeof TRANSCRIPT_WORDS)[number];

export interface TranscriptLine {
  readonly courseId: string;
  readonly code: string;
  readonly title: string;
  readonly ects: number;
  readonly termId: string | null;
  /** the final grade as its class's scale writes it (null: none) */
  readonly grade: string | null;
  /** the day it was completed (YYYY-MM-DD, the institution's time) */
  readonly completedOn: string;
}

/** What a transcript says: the same snapshot always prints the same PDF. */
export interface TranscriptSnapshot {
  readonly format: 1;
  readonly tenantId: string;
  readonly institution: string;
  readonly personId: string;
  readonly learnerName: string;
  readonly programme: { readonly id: string; readonly code: string; readonly name: string; readonly ects: number };
  readonly intakeYear: number | null;
  readonly language: TranscriptLanguage;
  readonly lines: readonly TranscriptLine[];
  readonly totals: { readonly ects: number; readonly average: string | null; readonly scale: string };
  /** the audit's verdict under the learner's bound version (null: no rule or no version for their intake) */
  readonly audit: { readonly ruleId: string; readonly version: number; readonly met: boolean } | null;
  readonly issuedOn: string;
  readonly words: Readonly<Record<TranscriptWord, string>>;
  /**
   * its entry in the institution's Bitstring Status List (revocation), signed with the rest (phase-5 review S1-09);
   * null in a preview, which has no place
   */
  readonly status: { readonly statusListCredential: string; readonly statusListIndex: number } | null;
}

export interface TranscriptSignature {
  readonly alg: 'EdDSA';
  readonly kid: string;
  /** base64url of the Ed25519 signature over SIGNING_PREFIX + the snapshot's digest */
  readonly value: string;
}

export interface Transcript {
  readonly id: string;
  readonly tenantId: string;
  readonly personId: string;
  readonly programmeId: string;
  readonly unitId: string | null;
  readonly snapshot: TranscriptSnapshot;
  /** sha-256 (hex) of the canonical snapshot */
  readonly digest: string;
  readonly signature: TranscriptSignature;
  /** sha-256 (hex) of the signed PDF */
  readonly pdfDigest: string;
  readonly issuedBy: string;
  readonly issuedAt: number;
  /** its place in the institution's status lists, shared with the credentials (inst.cred_take_place) */
  readonly status: { readonly list: number; readonly index: number };
  /** its revocation, once (null: in force) */
  readonly revoked: Revocation | null;
  /** the transcript that replaces it (with the revocation's reason `replaced`), if one was named */
  readonly supersededBy: string | null;
}

/** what a transcript's signature covers: this, then the snapshot's digest (hex) */
export const SIGNING_PREFIX = 'noema-transcript-v1:';

/** Why an operation of U1-GRAD is refused (input.constraint with params.rule; words: `inst.cred.problem.<rule>`). */
export const GRAD_RULES = [
  'erasing',
  'tree_invalid',
  'node_unknown_course',
  'node_unknown_programme',
  'node_unknown_scale',
  'grade_not_in_scale',
  'programme_has_rule',
  'intake_year_bound',
  'version_unknown',
  'no_rule',
  'no_version',
  'not_admitted',
  'evaluator_unknown',
  'too_many_scenarios',
  'no_signing_key',
  'already_revoked',
  'supersede_unknown',
] as const;
export type GradRefusal = (typeof GRAD_RULES)[number];
