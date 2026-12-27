/**
 * Retention, erasure and export on the server (plan M2-RET, docs/adr/023; GDPR art. 5(1)(e), 15, 17, 20), shared by the
 * operations' schemas, the RetentionStore port and its adapters, and the compliance feature.
 *
 *  · Each category of server data has a retention period: a default, and a range a tenant's managers may set it in
 *    (the minimum is what the law asks to keep, e.g. AI Act art. 19/26 logs for six months). The sweep deletes what is
 *    older.
 *  · Erasure is a saga over every context that holds data about a person in a tenant (ERASURE_CONTEXTS): each step
 *    deletes, or anonymises what must stay as an aggregate or as proof, and records what it did; the request ends with a
 *    receipt. What the law requires to keep (the audit log) stays, its ids no longer linked to anyone once the person's
 *    account is gone.
 *  · Export gives the person what the server holds about them in a tenant, as one JSON document (a job).
 */

export interface RetentionCategory {
  readonly id: string;
  /** days kept by default */
  readonly defaultDays: number;
  /** the range a tenant may set */
  readonly minDays: number;
  readonly maxDays: number;
  /** why the minimum (English; docs and the API) */
  readonly basis: string;
}

export const RETENTION_CATEGORIES: readonly RetentionCategory[] = Object.freeze([
  {
    id: 'audit_log',
    defaultDays: 3650,
    minDays: 183,
    maxDays: 3650,
    basis: 'Logs of a high-risk AI system are kept at least six months (AI Act art. 19, 26(6)); accountability (GDPR art. 5(2)).',
  },
  {
    id: 'oversight_items',
    defaultDays: 730,
    minDays: 183,
    maxDays: 3650,
    basis: 'Human oversight decisions are evidence of art. 14 oversight, kept with the logs.',
  },
  {
    id: 'withdrawn_consents',
    defaultDays: 1825,
    minDays: 365,
    maxDays: 3650,
    basis: 'Proof that consent was given and withdrawn (GDPR art. 7(1)), for the limitation period of claims.',
  },
  {
    id: 'guardian_requests',
    defaultDays: 365,
    minDays: 30,
    maxDays: 1825,
    basis: 'A request to a guardian is needed only until it is answered.',
  },
  {
    id: 'erasure_receipts',
    defaultDays: 3650,
    minDays: 1825,
    maxDays: 3650,
    basis: 'Proof that an erasure was done (GDPR art. 5(2), 17); the receipt holds ids and counts, no personal data.',
  },
  {
    id: 'shared_learning',
    defaultDays: 365,
    minDays: 30,
    maxDays: 1825,
    basis: 'Learning events a share contract let through are kept for a school year after the contract ends (GDPR art. 5(1)(e)).',
  },
  {
    id: 'notifications',
    defaultDays: 180,
    minDays: 30,
    maxDays: 730,
    basis: 'A notification only points to something elsewhere; it is kept while it may still be looked up (GDPR art. 5(1)(e)).',
  },
  {
    id: 'webhook_deliveries',
    defaultDays: 30,
    minDays: 7,
    maxDays: 90,
    basis: 'What was sent to a webhook is kept only while it may be sent again or looked into (GDPR art. 5(1)(e)).',
  },
  {
    id: 'submissions',
    defaultDays: 730,
    minDays: 180,
    maxDays: 3650,
    basis:
      'Handed-in work and its files are kept while a grade may be questioned or a school must show it (GDPR art. 5(1)(e); the tenant sets its own period within the law of its country).',
  },
  {
    id: 'grades',
    defaultDays: 3650,
    minDays: 365,
    maxDays: 18250,
    basis:
      'Grades are kept, counted from the day a grade was taken, as long as a school must show a learner’s record; schools often must keep them for many years (GDPR art. 5(1)(e), 6(1)(c); the tenant sets its period within the law of its country).',
  },
  {
    id: 'class_posts',
    defaultDays: 730,
    minDays: 30,
    maxDays: 3650,
    basis: 'A class’s posts are kept while the class may still read them back (GDPR art. 5(1)(e)).',
  },
  {
    id: 'tutor_ledger',
    defaultDays: 2190,
    minDays: 1825,
    maxDays: 7300,
    basis:
      'An erased client’s charges, payments, refunds and packages are kept, anonymised, as tax law requires (in Greece at least five years from the end of the tax year), counted from the newest entry (GDPR art. 17(3)(b)).',
  },
  {
    id: 'oral_checks',
    defaultDays: 365,
    minDays: 30,
    maxDays: 1825,
    basis:
      'A short talk about a piece of work, with the teacher’s notes and judgement, is kept, counted from the day it was closed, while the grade of that work may be questioned (GDPR art. 5(1)(c), 5(1)(e)).',
  },
  {
    id: 'wellbeing_alerts',
    defaultDays: 90,
    minDays: 14,
    maxDays: 365,
    basis:
      'A wellbeing alert about a learner, with its reviews and notes, is kept only while the counsellor may still act on it, counted from its last change (GDPR art. 5(1)(c), 5(1)(e); a minor’s data, kept short).',
  },
  {
    id: 'lrs_statements',
    defaultDays: 30,
    minDays: 7,
    maxDays: 365,
    basis:
      'The record of what was sent to the school’s learning record store is kept while it may be sent again or looked into (GDPR art. 5(1)(e)).',
  },
  // phase 4's personal data (phase-4 review S1-08)
  {
    id: 'applications',
    defaultDays: 365,
    minDays: 90,
    maxDays: 1825,
    basis:
      'An application declined or lapsed, with the family’s details, is kept for one admission cycle after the decision, while it may be questioned or applied for again (GDPR art. 5(1)(e)).',
  },
  {
    id: 'roster_runs',
    defaultDays: 90,
    minDays: 30,
    maxDays: 365,
    basis:
      'A roster import’s run and its changes, and what a source said about a person it removed, are kept while the import may be looked into; a preview keeps the roster only for the week it may be applied (GDPR art. 5(1)(c), 5(1)(e)).',
  },
  {
    id: 'messages',
    defaultDays: 730,
    minDays: 180,
    maxDays: 3650,
    basis:
      'Messages of a conversation and the school’s announcements are kept, from their sending, for about two school years, while they may be read back or a complaint about them looked into (GDPR art. 5(1)(e)).',
  },
  {
    id: 'attendance',
    defaultDays: 1825,
    minDays: 365,
    maxDays: 18250,
    basis:
      'Attendance marks and excuses are kept, from the lesson or the excuse’s last day, as long as a school must show them; schools often must keep the register for years (GDPR art. 5(1)(e), 6(1)(c); the tenant sets its period within the law of its country).',
  },
  {
    id: 'live_answers',
    defaultDays: 365,
    minDays: 30,
    maxDays: 1825,
    basis:
      'A learner’s answers in a live lesson are kept, from their answering, for the school year they help to teach (GDPR art. 5(1)(e)).',
  },
  {
    id: 'office_bookings',
    defaultDays: 365,
    minDays: 30,
    maxDays: 1825,
    basis:
      'An office-hours booking, with its note and the reason it was cancelled, is kept, from its end, while it may be looked back on (GDPR art. 5(1)(e)).',
  },
  {
    id: 'wallet_offers',
    defaultDays: 30,
    minDays: 1,
    maxDays: 365,
    basis:
      'An offer of a credential to a wallet, with the wallet’s key, is kept, counted from its redemption or else its end, only while a failed transfer may be looked into; the credential itself stays (GDPR art. 5(1)(c), 5(1)(e)).',
  },
  {
    id: 'lti_scores',
    defaultDays: 365,
    minDays: 30,
    maxDays: 1825,
    basis:
      'A grade sent to a learning platform, and what the platform answered, is kept, counted from when it was sent or failed, while a teacher may check it arrived; the grade itself stays in the gradebook (GDPR art. 5(1)(e)).',
  },
]);
export type RetentionCategoryId = (typeof RETENTION_CATEGORIES)[number]['id'];
export const retentionCategory = (id: string): RetentionCategory | undefined => RETENTION_CATEGORIES.find(c => c.id === id);

/** A tenant's own period for a category (none: the default). */
export interface RetentionPolicy {
  readonly tenantId: string;
  readonly category: string;
  readonly days: number;
  readonly setBy: string;
  readonly setAt: number;
}

/**
 * The contexts an erasure goes through, in order. Each later package that keeps personal data on the server adds its own
 * before `identity`, which comes last: its step ends the membership, so it commits with the receipt, the audit entry and
 * ErasureCompleted (written while the person who asked is still a member).
 */
export const ERASURE_CONTEXTS = [
  // C1: consents (kept anonymised as proof), under-age marks, guardian requests
  'consent',
  // C21: oversight items the person asked for (kept anonymised)
  'oversight',
  // the platform: the person's jobs in the tenant
  'platform',
  // C21: the audit log, kept as the law requires (nothing deleted; recorded as retained)
  'audit',
  // C3, C4: the person's enrolments (gone); the invitations they made and what they made in classes (kept, anonymised)
  'enrolment',
  // C1: memberships, the active tenant, relations (and what the person did as a manager, anonymised)
  'identity',
] as const;
export type ErasureContext = (typeof ERASURE_CONTEXTS)[number];

export type ErasureStatus = 'requested' | 'running' | 'done' | 'failed';

export interface ErasureRequest {
  readonly id: string;
  readonly tenantId: string;
  /** the person whose data goes */
  readonly subjectId: string;
  readonly requestedBy: string;
  readonly status: ErasureStatus;
  readonly createdAt: number;
  readonly finishedAt: number | null;
}

/** What one context did: rows deleted or anonymised per table, and what it kept and why. */
export interface ErasureStep {
  readonly requestId: string;
  readonly context: ErasureContext;
  readonly erased: Readonly<Record<string, number>>;
  readonly anonymised: Readonly<Record<string, number>>;
  readonly retained: readonly string[];
  readonly at: number;
}

/** What an erased person's id becomes where a row must stay (an aggregate or a proof): the same for every row of one
    request, linked to nobody. */
export const erasedId = (requestId: string): string => `erased:${requestId}`;

/** The format of an export document (v2: every context's part, phase-2 review S1-12). */
export const EXPORT_FORMAT = 'noema.export/v2';

/**
 * The parts of an export (GDPR art. 15, 20) besides the membership, relations and consents: what each context holds
 * about the subject (inst.export_parts in cloud/sql/institutions/028_iam.sql; tests/erasure_columns.py checks that every
 * table the erasure step names is a part here or explained). What would tell the subject about someone else is left out:
 * an anonymous reviewer, the other learners named by an assignment or a reteach group, a device's push keys.
 */
export const EXPORT_PARTS = [
  // C11 notifications
  'notify_prefs',
  'push_devices',
  'notifications',
  // C10 enrolment and sharing
  'enrolments',
  'share_contracts',
  'shared_events',
  // C12 classroom
  'class_posts',
  // C13–C17 assignments (those that name the subject), submissions, feedback, groups, peer review
  'assignments',
  'assignment_variants',
  'assignment_extensions',
  'assignment_groups',
  'submissions',
  'submission_parts',
  'submission_versions',
  'submission_grades',
  'submission_comments',
  'peer_reviews_written',
  'peer_reviews_received',
  // C19–C21 tutoring
  'tutor_clients',
  'tutor_client_notes',
  'tutor_bookings',
  'tutor_packages',
  'tutor_ledger',
  'tutor_reports',
  // C22 gradebook, C24 class insight
  'grade_entries',
  'class_reteach',
  // C18 teacher development: the person's own rehearsals and runs
  'tdev_rehearsals',
  'tdev_simulations',
  // C18/C10 the teacher's progress and community (TD1-SIM, docs/adr/100): their study entries, progress records (with their
  // history) and head, badges, the observations they asked for or made, the practice groups they started (erasure
  // anonymises their creator) and their memberships of practice groups
  'tdev_studies',
  'tdev_progress',
  'tdev_progress_heads',
  'tdev_badges',
  'tdev_observations',
  'tdev_practice_groups',
  'tdev_group_members',
  // C5 a teacher's predictions (LX-PED)
  'class_predictions',
  // C1, C2 a school's structure (S1-HIER): the roles given to the person in units, their places in classes' staff, the
  // rooms they reserved
  'unit_roles',
  'class_staff',
  'reservations',
  // C3 enrolment and the student record (S1-ENR, docs/adr/077): the history of the person's enrolments, the applications
  // they made or that enrolled them, the parts of their record (sealed) and their guardians
  'enrolment_changes',
  'applications',
  'student_records',
  'accommodations',
  'individual_plans',
  'guardian_links',
  // C1/C20 sign-in and rosters (S1-SSO): the person's sign-in cards (never the code or the QR secret) and what the
  // school's sources said about them
  'child_credentials',
  'external_ids',
  // C4 a class at work (S1-CLS): the person's groups, live answers, attendance marks and excuses
  'class_groups',
  'live_answers',
  'attendance_records',
  'absence_excuses',
  // C11 a school's conversations and announcements (TH1-COMM): the conversations the person is in, the messages they
  // wrote, the announcements that reached them, their rules as a guardian or a guardian's for them
  'conversations',
  'conversation_messages',
  'announcement_recipients',
  'guardian_messaging_rules',
  // C13 homework load and authenticity (S1-ASG, docs/adr/086): the oral checks of the person's work, with the
  // teacher's notes and judgement
  'oral_checks',
  // C8 a school's exams (S1-ASM): the learner's sittings (without the sealed accommodations: the record's part holds them)
  // and the marks of their oral and practical sheets
  'exam_sittings',
  'exam_marks',
  // C8 marking (S1-MARK, docs/adr/089): the learner's scripts (their code, results and whether released), their answers
  // and marks (with the marker's id), and the appeals they or their guardian filed
  'exam_scripts',
  'exam_responses',
  'exam_scores',
  'exam_appeals',
  // C11/C12 office hours and the public profile (S1-OFF): the person's office hours, the bookings they hold, come to or
  // made, and their profile's settings (its parts as others read them are in it)
  'office_hours',
  'office_bookings',
  'staff_profiles',
  // C8/C15 the diagnosis after an exam's score is final (LX-EXAM): the learner's diagnoses, drafts and approved ones
  'exam_diagnoses',
  // C9/C19 progress reports, normalisation and the portfolio (S1-GRD): the learner's reports, their adjusted marks, their
  // portfolio and the comments on it or written by the person (the reviews of early warnings are the staff's suggestions,
  // never shown to the learner: docs/adr/091)
  'progress_reports',
  'normalised_marks',
  'portfolio_pieces',
  'portfolio_comments',
  // C20 LTI 1.3 Advantage (U1-LTI, docs/adr/092): the person's accounts on learning platforms (their ids there)
  'lti_accounts',
  // C3 programmes (U1-PROG, docs/adr/093): the person's places in programmes (their sections are their enrolments)
  'programme_members',
  // C10 graduation (U1-GRAD, docs/adr/101, 102): the person's what-if scenarios and the transcripts issued to them
  'what_if_scenarios',
  'transcripts',
  // C10 credentials (C1-CRED, docs/adr/104): the credentials issued to the person (each as its signed OpenBadgeCredential)
  // and the awards of micro-credentials weighed for them, with the evidence
  'credentials',
  'credential_awards',
  // C19 the anonymous course evaluation and exports (S1-REP): which evaluations the person answered (never what: the
  // answers name no one, docs/adr/095), and the receipts of the exports they made
  'evaluation_ledger',
  'report_exports',
  // C18 reflection and the advisor (TD1-SIM, docs/adr/099): the teacher's reflections with their notes and their
  // advisor's suggestions
  'tdev_reflections',
  'tdev_advisor_suggestions',
] as const;
export type ExportPart = (typeof EXPORT_PARTS)[number];
