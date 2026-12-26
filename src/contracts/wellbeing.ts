/**
 * Wellbeing alerts (plan S1-LRS, docs/adr/097; proposal code Μ5), context C16 with C11: shared by the operations' schemas
 * (catalog/wellbeing.ts), the WellbeingStore port and its adapters, and the feature
 * (src/features/agents/{domain,application}/wellbeing).
 *
 *  · Two roles, and only they, see an alert: the school counsellor (unit role `counsellor`: wellbeing.review and
 *    wellbeing.counsel) and the wellbeing alert reviewer (unit role `wellbeing_reviewer`: wellbeing.review only), each for
 *    the learners enrolled at or below the unit the role is given in. No manager, teacher, learner, family or agent reads one.
 *  · A signal is an explainable pattern that is not sensitive in itself: a sudden drop of handed-in work, a drop of
 *    attendance, work handed in late at night again and again — each with what was measured, the school's threshold and the
 *    records it rests on. No emotion is inferred, no camera, microphone or voice is used, and no message, answer or text the
 *    learner wrote is read: only the times of hand-ins and the marks of attendance.
 *  · An alert is a suggestion. Made by a scan (a person's, or an agent's for them: then marked `agent`), it is a draft until
 *    a person reviews it, and it never leaves the two roles: a person acknowledges it, dismisses it, adds a note, hands it
 *    to a counsellor, and only a counsellor, after a review, invites the learner, their family or their teachers to talk —
 *    an invitation that carries no signal and no note.
 *  · Kept short: the retention category `wellbeing_alerts` (90 days from the last change by default) takes an alert and its
 *    reviews.
 */

/** the signals a scan looks for, in this order */
export const WELLBEING_SIGNALS = ['activity_drop', 'attendance_drop', 'late_nights'] as const;
export type WellbeingSignalKind = (typeof WELLBEING_SIGNALS)[number];

/** an alert's state: new (a draft no person reviewed), acknowledged, escalated to a counsellor, contacted, dismissed */
export const ALERT_STATUSES = ['new', 'acknowledged', 'escalated', 'contacted', 'dismissed'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];
/** the states in which an alert is still open (a scan updates it rather than raising another) */
export const OPEN_STATUSES: readonly AlertStatus[] = ['new', 'acknowledged', 'escalated', 'contacted'];

/** who raised it: a person's scan, or an agent's for them (L2-AGT): either way a draft until a person reviews it */
export const ALERT_ORIGINS = ['scan', 'agent'] as const;
export type AlertOrigin = (typeof ALERT_ORIGINS)[number];

/** what a person decides when they review: acknowledge (seen, watch), dismiss (not a concern), note (a note only) */
export const REVIEW_DECISIONS = ['acknowledge', 'dismiss', 'note'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

/** where a person routes an alert: to a counsellor (escalate), or — a counsellor, after a review — an invitation to talk */
export const ROUTE_TARGETS = ['counsellor', 'learner', 'guardians', 'teachers'] as const;
export type RouteTarget = (typeof ROUTE_TARGETS)[number];

/** what a record of the alert's history says happened */
export const ALERT_ACTIONS = ['acknowledge', 'dismiss', 'note', 'escalate', 'contact'] as const;
export type AlertAction = (typeof ALERT_ACTIONS)[number];

export const ALERT_ID_PATTERN = '^wa_[A-Za-z0-9_-]{6,64}$';

/** The school's thresholds (null switches a signal off). */
export interface WellbeingThresholds {
  /** the days looked back on; each signal compares the earlier half with the recent half */
  readonly windowDays: number;
  /** handed-in work fell by at least this share (basis points) from the earlier half to the recent one … */
  readonly activityDrop: number | null;
  /** … when the earlier half had at least this many hand-ins */
  readonly minActivity: number;
  /** attendance fell by at least this many basis points (of the lessons not excused) between the halves … */
  readonly attendanceDrop: number | null;
  /** … when each half had at least this many lessons */
  readonly minLessons: number;
  /** at least this many hand-ins in the window at night (school time) */
  readonly lateNights: number | null;
  /** the night, in minutes after midnight of the school's time zone: from, to (crossing midnight) */
  readonly nightFrom: number;
  readonly nightTo: number;
  /** how many signals make an alert */
  readonly minSignals: number;
}

export const DEFAULT_WELLBEING: WellbeingThresholds = Object.freeze({
  windowDays: 28,
  activityDrop: 6000,
  minActivity: 4,
  attendanceDrop: 2500,
  minLessons: 4,
  lateNights: 4,
  nightFrom: 23 * 60,
  nightTo: 5 * 60,
  minSignals: 1,
});

export const WELLBEING_LIMITS = Object.freeze({
  minWindowDays: 14,
  maxWindowDays: 90,
  maxCount: 100,
  maxNote: 2000,
  /** learners one scan looks at */
  maxScan: 5000,
  maxList: 200,
  /** refs a signal names */
  maxRefs: 50,
});

export interface WellbeingRules {
  readonly tenantId: string;
  /** the school's root unit the rules were set in (its counsellor sets them) */
  readonly unitId: string | null;
  readonly thresholds: WellbeingThresholds;
  readonly setBy: string;
  readonly setAt: number;
  readonly revision: number;
}

/** One signal: its words' key, what was measured against the threshold, and the records it rests on. */
export interface WellbeingSignal {
  readonly kind: WellbeingSignalKind;
  /** inst.wellbeing.signal.<kind> */
  readonly key: string;
  readonly params: Readonly<Record<string, number>>;
  /** the submissions or lessons it rests on */
  readonly refs: readonly string[];
}

export interface WellbeingAlert {
  readonly id: string;
  readonly tenantId: string;
  readonly learnerId: string;
  readonly signals: readonly WellbeingSignal[];
  readonly origin: AlertOrigin;
  readonly raisedBy: string;
  readonly raisedAt: number;
  readonly status: AlertStatus;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/** One step of an alert's history: a person's review, note, escalation or invitation. */
export interface AlertReview {
  readonly id: string;
  readonly tenantId: string;
  readonly alertId: string;
  readonly learnerId: string;
  readonly action: AlertAction;
  readonly routedTo: RouteTarget | null;
  /** how many people an escalation or an invitation reached */
  readonly recipients: number;
  readonly note: string;
  readonly reviewedBy: string;
  readonly reviewedAt: number;
}

/** What a scan reads of a learner, nothing more: the times of their hand-ins and the marks of their lessons. */
export interface WellbeingFacts {
  readonly learnerId: string;
  readonly handIns: readonly { readonly at: number; readonly ref: string }[];
  readonly lessons: readonly { readonly at: number; readonly status: 'present' | 'late' | 'absent' | 'excused'; readonly ref: string }[];
}

/**
 * Why a wellbeing call is refused (input.constraint, params.rule): each has its words in i18n/inst-wellbeing
 * (inst.wellbeing.problem.<rule>).
 */
export const WELLBEING_RULES = [
  'thresholds',
  'not_root',
  'review_first',
  'closed',
  'counsellor_only',
  'no_recipients',
  'note_needed',
  'erasing',
] as const;
export type WellbeingRule = (typeof WELLBEING_RULES)[number];
