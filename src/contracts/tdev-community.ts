/**
 * The teacher's progress and community (context C18 with C10; plan TD1-SIM, code Τ5, docs/adr/100), shared by the
 * operations' schemas (src/contracts/operations/catalog/tdev.ts), the CommunityStore port and its adapters and the
 * teacher-dev feature.
 *
 *  · A **training unit** is a term of the pedagogy catalogue (docs/adr/055: the catalogue's learning units are its
 *    terms). A teacher learns a unit (studies it), practises it (simulations whose scenario names the term, each
 *    scenario and seed counted once), applies it (their own published lesson plans name it) and reviews it (spaced
 *    review at 1, 3, 7, 16 and 35 days after learning it).
 *  · **Progress is derived records**: each record says which engine version computed it, when, through which moment and
 *    from which source rows (runs, plans, study entries). The raw rows stay the source of truth; a record is written again
 *    when the engine version changes or its sources changed, and the older one stays as its history. No score of the
 *    teacher, no ranking: counts, dates and ids.
 *  · **Peer observation**: a teacher asks a colleague (or a mentor) to observe a lesson with the common rubric; the
 *    observer answers per criterion a descriptive level, its descriptor and what they saw. Only the two read it.
 *  · **Practice groups** per subject, open to the tenant's teaching staff; a pool of observers. Nothing of a member's
 *    training is visible to the group.
 *  · **Training badges**: one per unit whose criteria are met, its body shaped as an Open Badges 3.0
 *    AchievementCredential, unsigned (signing and offering it are C1-CRED's, phase 5).
 */
import type { Text } from './tdev.ts';

export const STUDY_ID_PATTERN = '^tst_[A-Za-z0-9_-]{6,64}$';
export const PROGRESS_RECORD_ID_PATTERN = '^tpr_[A-Za-z0-9_-]{6,64}$';
export const BADGE_ID_PATTERN = '^tbg_[A-Za-z0-9_-]{6,64}$';
export const OBSERVATION_ID_PATTERN = '^tob_[A-Za-z0-9_-]{6,64}$';
export const PRACTICE_GROUP_ID_PATTERN = '^tpg_[A-Za-z0-9_-]{6,64}$';

/** The engine that folds the sources into progress records; a new version recomputes every record (docs/adr/100). */
export const PROGRESS_ENGINE = 'tdev-progress@1';
/** The days after learning a unit when it is due for review (each next one kept at its gap from the last done). */
export const REVIEW_DAYS = [1, 3, 7, 16, 35] as const;
export const DAY_MS = 86_400_000;
/** The badge's criteria, versioned: learned, practised in at least BADGE_MIN_RUNS counted runs, the first review done. */
export const BADGE_CRITERIA = 'tdev-badge@1';
export const BADGE_MIN_RUNS = 2;

export const STUDY_KINDS = ['learned', 'reviewed'] as const;
export type StudyKind = (typeof STUDY_KINDS)[number];

/** The overall record (the phase-3 progress: runs completed, minutes, per scenario) has the unit ''. */
export const OVERALL = '';

/** One study of a unit: learning it, or reviewing it. Raw data: the progress records are folded from it. */
export interface StudyEntry {
  readonly id: string;
  readonly tenantId: string;
  readonly personId: string;
  /** a term of the pedagogy catalogue */
  readonly unit: string;
  readonly kind: StudyKind;
  readonly at: number;
}

/** A step of a unit's spaced review. */
export interface ReviewStep {
  /** 1 … 5 */
  readonly step: number;
  /** the days after learning it stands for (1, 3, 7, 16, 35) */
  readonly day: number;
  /** when it is due (the start of a UTC day); null while an earlier step is open */
  readonly dueAt: number | null;
  /** the review that did it */
  readonly doneAt: number | null;
  readonly studyId: string | null;
}

/** What a unit's record holds: counts, dates and ids, never a score. */
export interface UnitState {
  readonly learnedAt: number | null;
  /** counted runs (each scenario and seed once) of scenarios that name the unit */
  readonly practised: number;
  /** the teacher's own published lesson plans that name it */
  readonly applied: number;
  /** reviews done on schedule (steps done) */
  readonly reviewed: number;
  readonly steps: readonly ReviewStep[];
  /** the next step's due time (null: not learned yet, or every step done) */
  readonly nextReviewAt: number | null;
  /** the badge's criteria (BADGE_CRITERIA) are met */
  readonly badgeReady: boolean;
}

/** The phase-3 progress, now the overall record's state (docs/adr/062). */
export interface OverallState {
  readonly completed: number;
  readonly minutes: number;
  readonly terms: readonly string[];
  readonly scenarios: readonly {
    readonly scenarioId: string;
    readonly runs: number;
    readonly completed: number;
    readonly best: number | null;
    readonly last: number | null;
    readonly lastAt: number | null;
  }[];
}

/** The source rows a record was folded from (ids; for the overall record only how many runs, up to `through`). */
export interface RecordSources {
  readonly runs: readonly string[];
  readonly plans: readonly string[];
  readonly studies: readonly string[];
  /** the overall record: how many runs it folded */
  readonly runCount?: number;
}

export interface ProgressRecord {
  readonly id: string;
  readonly tenantId: string;
  readonly personId: string;
  /** a catalogue term, or OVERALL */
  readonly unit: string;
  /** the engine version that computed it (PROGRESS_ENGINE) */
  readonly engine: string;
  readonly computedAt: number;
  /** the latest moment of its sources (0: none) */
  readonly through: number;
  readonly state: UnitState | OverallState;
  readonly sources: RecordSources;
}

/** How many source rows there are and the latest change of each: unchanged, the records are current. */
export interface SourceStamp {
  readonly runs: readonly [number, number];
  readonly studies: readonly [number, number];
  /** null: lesson planning is switched off, plans not read */
  readonly plans: readonly [number, number] | null;
}

/** Where a person's records stand: one row per person, the engine and the stamp of the last fold. */
export interface ProgressHead {
  readonly tenantId: string;
  readonly personId: string;
  readonly engine: string;
  readonly stamp: SourceStamp;
  readonly refreshedAt: number;
}

/* ── badges ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface TeacherBadge {
  readonly id: string;
  readonly tenantId: string;
  readonly personId: string;
  readonly unit: string;
  /** BADGE_CRITERIA at the time */
  readonly criteria: string;
  readonly issuedAt: number;
  /** the record whose state met the criteria */
  readonly recordId: string;
  /** the unsigned Open Badges 3.0 AchievementCredential (C1-CRED signs and offers it) */
  readonly credential: Readonly<Record<string, unknown>>;
}

/* ── peer observation ────────────────────────────────────────────────────────────────────────────────────────────── */

export const OBSERVATION_KINDS = ['peer', 'mentor'] as const;
export type ObservationKind = (typeof OBSERVATION_KINDS)[number];
export const OBSERVATION_STATUSES = ['requested', 'declined', 'submitted'] as const;
export type ObservationStatus = (typeof OBSERVATION_STATUSES)[number];
export const RUBRIC_FORMAT = 'noema.tdev-rubric/1';
export const RUBRIC_LEVELS = 4;
export const MAX_EVIDENCE = 1000;
export const MAX_COMMENT = 2000;
export const MAX_FOCUS = 6;
/** the longest class or plan title an observation copies */
export const MAX_OBSERVED_TITLE = 200;
/** how far from now an observed lesson may start (days) */
export const OBSERVED_LESSON_DAYS = 400;
/** the most colleagues tdev.find_colleagues answers */
export const MAX_FOUND_COLLEAGUES = 20;

export interface RubricCriterion {
  readonly id: string;
  readonly label: Text;
  /** what it looks at */
  readonly summary: Text;
  /** the catalogue terms it stands for */
  readonly terms: readonly string[];
  /** the four descriptive levels, in order */
  readonly levels: readonly Text[];
}
export interface Rubric {
  readonly id: string;
  /** semver; an observation keeps the version it was asked with */
  readonly version: string;
  readonly title: Text;
  /** the names of the four levels, in order */
  readonly levels: readonly Text[];
  readonly criteria: readonly RubricCriterion[];
}

/** What the observer saw on one criterion: a level (1 … 4) and the evidence. */
export interface CriterionNote {
  readonly criterion: string;
  readonly level: number;
  readonly evidence: string;
}

export interface Observation {
  readonly id: string;
  readonly tenantId: string;
  /** the teacher observed, who asked */
  readonly personId: string;
  readonly observerId: string;
  readonly kind: ObservationKind;
  /**
   * the lesson observed: a class the person teaches and when the lesson starts (a meeting of its timetable, docs/adr/080,
   * or any time the teacher names); both or neither
   */
  readonly classId: string | null;
  readonly lessonAt: number | null;
  /** the class's title, copied when asked (the observer may not read the class) */
  readonly classTitle: string | null;
  /** a lesson plan (docs/adr/060) */
  readonly planId: string | null;
  /** the plan's title, copied when asked (the observer may not read the plan) */
  readonly planTitle: string | null;
  /** the rubric's criteria to look at (all of them when the request named none) */
  readonly focus: readonly string[];
  readonly rubric: string;
  readonly rubricVersion: string;
  readonly status: ObservationStatus;
  readonly notes: readonly CriterionNote[];
  readonly comment: string | null;
  readonly requestedAt: number;
  readonly answeredAt: number | null;
  readonly revision: number;
}

/* ── practice groups ─────────────────────────────────────────────────────────────────────────────────────────────── */

export const MAX_SUBJECT = 80;

export interface PracticeGroup {
  readonly id: string;
  readonly tenantId: string;
  /** the subject as the first member wrote it */
  readonly subject: string;
  /** the subject folded (case, accents, spaces): one group per subject */
  readonly subjectKey: string;
  readonly createdBy: string;
  readonly createdAt: number;
}
export interface GroupMember {
  readonly tenantId: string;
  readonly groupId: string;
  readonly personId: string;
  readonly joinedAt: number;
}

/** A member of the tenant's teaching staff (owner, admin, teacher), as a colleague sees them. */
export interface Colleague {
  readonly personId: string;
  readonly displayName: string | null;
  readonly roles: readonly string[];
}
