/**
 * Invitations and enrolments (plan E1-INV, docs/adr/018), shared by the operations' schemas, the EnrolmentStore port and
 * its adapters, and the enrolment feature.
 *
 *  · An invitation lets people join a tenant with one role (never owner or admin: those are given by a manager), in one
 *    class when it names one (the class space comes with C4-SPACE), up to a number of uses and until a time. It is
 *    shared as a link, an 8-character code without look-alike characters, or a QR code the device draws from the link.
 *  · Accepting it makes, in one transaction, the membership (when the person has none) and the enrolment; the same
 *    person accepting the same invitation again gets the same enrolment and uses nothing more.
 *  · Its state: active, revoked by a manager, or (derived) used up or expired.
 */
import type { Role } from './tenancy.ts';
import { CATALOGUE_RULES, REGISTRATION_RULES } from './programmes.ts';

/** The code's characters: no 0/O, 1/I/L, so a code read aloud or copied by hand is not mistaken. */
export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 8;
export const INVITE_CODE_PATTERN = `^[${INVITE_ALPHABET}]{${String(INVITE_CODE_LENGTH)}}$`;

/** The roles an invitation may give. */
export const INVITABLE_ROLES = ['teacher', 'staff', 'learner', 'guardian'] as const satisfies readonly Role[];
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

/** How many people one invitation lets in at most, and the longest it lasts. */
export const MAX_INVITE_USES = 500;
export const MAX_INVITE_DAYS = 90;

export interface Invitation {
  readonly id: string;
  readonly tenantId: string;
  readonly code: string;
  readonly role: InvitableRole;
  /** the class it enrols in (null: the tenant only) */
  readonly classId: string | null;
  readonly maxUses: number;
  readonly uses: number;
  /** epoch ms; null: no end */
  readonly expiresAt: number | null;
  readonly status: 'active' | 'revoked';
  readonly createdBy: string;
  readonly createdAt: number;
  readonly revokedBy: string | null;
  readonly revokedAt: number | null;
}

export type InvitationState = 'active' | 'used_up' | 'expired' | 'revoked';

export const invitationState = (i: Invitation, now: number): InvitationState =>
  i.status === 'revoked' ? 'revoked' : i.expiresAt !== null && i.expiresAt <= now ? 'expired' : i.uses >= i.maxUses ? 'used_up' : 'active';

export interface Enrolment {
  readonly id: string;
  readonly tenantId: string;
  readonly personId: string;
  /** the invitation it came from (null: made by a change of the lifecycle, S1-ENR, or by a roster source, S1-SSO,
   * docs/adr/079) */
  readonly invitationId: string | null;
  readonly role: InvitableRole;
  readonly classId: string | null;
  /** epoch ms */
  readonly from: number;
  /** when it ended (null while it runs: active or suspended) */
  readonly until: number | null;
  /** where it stands in the lifecycle (S1-ENR, docs/adr/077) */
  readonly state: EnrolmentState;
  /** the unit of the school it counts in: its class's unit, else the unit its application named (null: none) */
  readonly unitId: string | null;
  /** the application it came from (null: none) */
  readonly applicationId: string | null;
  /** the enrolment it continues (a change of section, a transfer inside the school) */
  readonly previousId: string | null;
  /** a suspension's planned end (epoch ms; null: none or open-ended) */
  readonly suspendedUntil: number | null;
  readonly revision: number;
  readonly updatedAt: number;
}

/* ── the enrolment lifecycle (plan S1-ENR, docs/adr/077) ──────────────────────────────────────────────────────────── */

/**
 * The states of an enrolment. `active` and `suspended` run (the learner is on the class's roster); the others have ended:
 * `withdrawn`, `graduated`, `transferred` (to another part of the school or another school), `moved` (to another section,
 * by a change of section), `dropped` (a course's section left within its drop period, U1-PROG, docs/adr/099: it never
 * counts as taken) — and `archived`, the end of the road, which only an ended enrolment reaches.
 */
export const ENROLMENT_STATES = ['active', 'suspended', 'withdrawn', 'graduated', 'transferred', 'moved', 'dropped', 'archived'] as const;
export type EnrolmentState = (typeof ENROLMENT_STATES)[number];
export const RUNNING_STATES: readonly EnrolmentState[] = ['active', 'suspended'];
export const isRunning = (s: EnrolmentState): boolean => RUNNING_STATES.includes(s);

/** What may happen to an enrolment; each asks for a reason. */
export const LIFECYCLE_ACTIONS = ['suspend', 'resume', 'withdraw', 'graduate', 'transfer', 'change_section', 'archive'] as const;
export type LifecycleAction = (typeof LIFECYCLE_ACTIONS)[number];
/** a line of the history: a lifecycle action, the enrolment's start, or a section dropped (U1-PROG, docs/adr/099) */
export type HistoryAction = LifecycleAction | 'enrol' | 'drop';

/**
 * Why a change is refused, in the domain's words (input.constraint with params.rule; the words are
 * `inst.enrol.problem.<rule>` in i18n/inst-enrol, with params state and action where they say them).
 */
export const ENROL_RULES = [
  // the lifecycle
  'not_learner',
  'already_suspended',
  'not_suspended',
  'suspended_first',
  'ended',
  'archived',
  'still_running',
  'reason_missing',
  'same_class',
  'other_part',
  'class_unknown',
  'no_target',
  'until_past',
  // applications and the waitlist
  'intake_closed',
  'no_place',
  'application_closed',
  'already_waitlisted',
  'class_outside',
  'too_many_intakes',
  // the record
  'details_invalid',
  'accommodation_invalid',
  'plan_invalid',
  'guardian_unknown',
  'no_key',
  'erasing',
  // programmes, courses and registration (U1-PROG, docs/adr/099)
  ...REGISTRATION_RULES,
  ...CATALOGUE_RULES,
] as const;
export type EnrolRule = (typeof ENROL_RULES)[number];

/** A sealed value's context: what it belongs to (tenant, row, part), bound into the seal (FieldCipher), so a value moved to
 *  another row or part does not open. The reason of a change of an enrolment: `recordContext(tenant, changeId, 'reason')`. */
export const recordContext = (tenantId: string, id: string, part: string): string => `${tenantId}|${id}|${part}`;

/**
 * The reason a roster source's run gives when it ends an enrolment it made (S1-SSO, docs/adr/079), kept sealed like any
 * reason in the enrolment's history (inst.enrolment_changes, action withdraw). A code, not words: the screens show it
 * as `inst.enrol.history.reason.roster_sync` (i18n/inst-enrol).
 */
export const ROSTER_END_REASON = 'roster_sync';

export const ENROL_LIMITS = Object.freeze({
  maxReason: 500,
  maxDestination: 200,
  maxName: 120,
  maxText: 2000,
  maxNotes: 4000,
  maxList: 20,
  maxAccommodations: 20,
  maxGoals: 20,
  maxPlaces: 10_000,
  /** how long an offered place waits for its family (the invitation's days) */
  maxOfferDays: 60,
  defaultOfferDays: 14,
  maxIntakes: 500,
});

/** A line of an enrolment's history: what changed, from what to what, by whom, why (the reason sealed). */
export interface EnrolmentChange {
  readonly id: string;
  readonly tenantId: string;
  readonly enrolmentId: string;
  /** the learner */
  readonly personId: string;
  readonly action: HistoryAction;
  readonly fromState: EnrolmentState | null;
  readonly toState: EnrolmentState;
  readonly fromClassId: string | null;
  readonly toClassId: string | null;
  /** the enrolment that continues it (a change of section, a transfer inside the school) */
  readonly nextEnrolmentId: string | null;
  /** the unit the enrolment counted in when it changed */
  readonly unitId: string | null;
  /** where a learner transferred out went (another school's name) */
  readonly destination: string | null;
  /** the reason, sealed (FieldCipher) */
  readonly reasonSealed: string;
  readonly changedBy: string;
  readonly changedAt: number;
}

/* ── applications and the waitlist ─────────────────────────────────────────────────────────────────────────────────── */

/**
 * An intake: the places a class or a unit (a year group, a section) offers this round, whether families may apply to it,
 * and how long an offered place waits. Applications go to an open intake; the waitlist is per intake.
 */
export interface Intake {
  readonly id: string;
  readonly tenantId: string;
  readonly name: string;
  /** the unit it admits to (a class's unit for a class, when the class is in the tree) */
  readonly unitId: string | null;
  /** the class it admits to (null: the unit; the class is chosen when a place is offered) */
  readonly classId: string | null;
  readonly places: number;
  readonly open: boolean;
  readonly offerDays: number;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/**
 * submitted → offered | waitlisted | declined; waitlisted → offered | declined; offered → enrolled (the family accepts the
 * offer's invitation) | lapsed (it ran out) | declined (the school takes it back). enrolled, declined and lapsed are final.
 */
export const APPLICATION_STATUSES = ['submitted', 'waitlisted', 'offered', 'enrolled', 'declined', 'lapsed'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
/**
 * What an application is: a family's application for a place (`admission`), or a learner of the tenant waiting for a
 * seat of a full course section (`registration`, U1-PROG, docs/adr/099: its details are empty, its applicant the learner).
 */
export const APPLICATION_KINDS = ['admission', 'registration'] as const;
export type ApplicationKind = (typeof APPLICATION_KINDS)[number];
export const APPLICATION_DECISIONS = ['offer', 'waitlist', 'decline'] as const;
export type ApplicationDecision = (typeof APPLICATION_DECISIONS)[number];
export const isFinalApplication = (s: ApplicationStatus): boolean => s === 'enrolled' || s === 'declined' || s === 'lapsed';

export interface Application {
  readonly id: string;
  readonly tenantId: string;
  readonly intakeId: string;
  readonly kind: ApplicationKind;
  /** the person who applied (a family member, signed in; not a member of the tenant yet; a registration: the learner) */
  readonly applicantId: string;
  readonly unitId: string | null;
  readonly classId: string | null;
  readonly status: ApplicationStatus;
  /** the learner's and the family's details (ApplicationDetails), sealed */
  readonly detailsSealed: string;
  readonly submittedAt: number;
  /** when it joined the waitlist (its place in the line) */
  readonly waitlistedAt: number | null;
  readonly decidedBy: string | null;
  readonly decidedAt: number | null;
  /** the reason of the last decision, sealed */
  readonly decisionSealed: string | null;
  /** an offered place: its invitation (learner, one use), its code and when it runs out */
  readonly invitationId: string | null;
  readonly offerCode: string | null;
  readonly offerExpiresAt: number | null;
  /** once enrolled: the learner and the enrolment */
  readonly learnerId: string | null;
  readonly enrolmentId: string | null;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/** What a family writes in an application (sealed). */
export interface ApplicationDetails {
  readonly learner: { readonly name: string; readonly dateOfBirth?: string; readonly currentSchool?: string };
  readonly guardian: {
    readonly name: string;
    readonly relationship: GuardianRelationship;
    readonly phone?: string;
    readonly email?: string;
  };
  readonly notes?: string;
}

/* ── the student record ────────────────────────────────────────────────────────────────────────────────────────────── */

/** The record's parts, each with its own readers (docs/adr/077 "Who sees what"). */
export const RECORD_PARTS = ['details', 'accommodations', 'plan'] as const;
export type RecordPart = (typeof RECORD_PARTS)[number];

/** A learner's details (sealed): the office's part of the record. */
export interface StudentDetails {
  readonly legalName?: string;
  readonly preferredName?: string;
  readonly dateOfBirth?: string;
  readonly studentNumber?: string;
  readonly address?: string;
  readonly phone?: string;
  readonly email?: string;
  readonly homeLanguages?: readonly string[];
  readonly emergencyContacts?: readonly { readonly name: string; readonly phone: string; readonly relationship?: string }[];
  readonly notes?: string;
}

/** A part of the record as kept: sealed, with its revision. */
export interface SealedPart {
  readonly tenantId: string;
  readonly personId: string;
  readonly sealed: string;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}
/** The individual plan is kept with whom it is shown to: the support staff only, or the learner's teachers too. */
export const PLAN_AUDIENCES = ['support', 'teachers'] as const;
export type PlanAudience = (typeof PLAN_AUDIENCES)[number];
export interface SealedPlan extends SealedPart {
  readonly audience: PlanAudience;
}

/**
 * An accommodation, as structured data that an exam reads (S1-ASM): its kind and the amount where the kind has one,
 * where it applies, and what of the measured skill it may change (`alters`: an exam that measures one of these flags the
 * accommodation as changing what is measured, and asks a person to decide).
 */
export const ACCOMMODATION_KINDS = [
  'extra_time',
  'larger_text',
  'reader',
  'scribe',
  'separate_room',
  'rest_breaks',
  'assistive_technology',
  'alternative_format',
  'other',
] as const;
export type AccommodationKind = (typeof ACCOMMODATION_KINDS)[number];
/** What an assessment may measure that an accommodation may change. */
export const CONSTRUCTS = ['reading', 'writing', 'spelling', 'calculation', 'speaking', 'listening', 'speed'] as const;
export type Construct = (typeof CONSTRUCTS)[number];
export const ACCOMMODATION_SETTINGS = ['exams', 'classwork'] as const;
export type AccommodationSetting = (typeof ACCOMMODATION_SETTINGS)[number];
/** What each kind changes of what is measured, unless the record says otherwise. */
export const DEFAULT_ALTERS: Readonly<Record<AccommodationKind, readonly Construct[]>> = Object.freeze({
  extra_time: ['speed'],
  larger_text: [],
  reader: ['reading'],
  scribe: ['writing', 'spelling'],
  separate_room: [],
  rest_breaks: [],
  assistive_technology: [],
  alternative_format: [],
  other: [],
});

export interface Accommodation {
  readonly id: string;
  readonly kind: AccommodationKind;
  /** extra_time: how much more time, in percent (25: a quarter more) */
  readonly extraTimePercent?: number;
  /** larger_text: the text's size, in percent of the normal (150: half as big again) */
  readonly textScalePercent?: number;
  /** rest_breaks: minutes of rest per hour */
  readonly breakMinutesPerHour?: number;
  /** assistive_technology: the tool (a screen reader, a spell checker) */
  readonly tool?: string;
  /** other, alternative_format and anything the kind does not say */
  readonly description?: string;
  readonly appliesTo: readonly AccommodationSetting[];
  readonly alters: readonly Construct[];
  /** from and until (YYYY-MM-DD; absent: open) */
  readonly from?: string;
  readonly until?: string;
  /** what it rests on (a report, a decision of the school) */
  readonly basis?: string;
}

export const PLAN_KINDS = ['learning_support', 'iep', 'behaviour', 'health', 'language', 'other'] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];
/** An individual plan (sealed). */
export interface IndividualPlan {
  readonly kind: PlanKind;
  readonly needs: string;
  readonly goals: readonly { readonly text: string; readonly by?: string }[];
  readonly strategies: readonly string[];
  readonly reviewOn?: string;
  readonly contact?: string;
}

/* ── guardians ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

export const GUARDIAN_RELATIONSHIPS = ['parent', 'legal_guardian', 'carer', 'grandparent', 'sibling', 'other'] as const;
export type GuardianRelationship = (typeof GUARDIAN_RELATIONSHIPS)[number];

/** A guardian of a learner as the school keeps them: a member of the tenant (`guardianId`) or contact details only. */
export interface GuardianLink {
  readonly id: string;
  readonly tenantId: string;
  readonly learnerId: string;
  /** a member of the tenant who is this guardian (their relation guardian_of is made with the link), or null */
  readonly guardianId: string | null;
  readonly relationship: GuardianRelationship;
  /** has parental responsibility (decides for the learner) */
  readonly responsibility: boolean;
  readonly receivesReports: boolean;
  readonly emergency: boolean;
  /** whom to call first (1 first) */
  readonly priority: number;
  /** GuardianContact, sealed */
  readonly contactSealed: string;
  readonly linkedBy: string;
  readonly linkedAt: number;
  readonly revision: number;
}
export interface GuardianContact {
  readonly name: string;
  readonly phone?: string;
  readonly email?: string;
  readonly address?: string;
}

export const ENROL_ID = Object.freeze({
  intake: '^in_[A-Za-z0-9_-]{6,64}$',
  application: '^ap_[A-Za-z0-9_-]{6,64}$',
  enrolment: '^en_[A-Za-z0-9_-]{6,64}$',
  change: '^ec_[A-Za-z0-9_-]{6,64}$',
  guardian: '^gl_[A-Za-z0-9_-]{6,64}$',
  accommodation: '^ac_[A-Za-z0-9_-]{6,64}$',
});

/** A new code from random bytes (each byte picks a character; the alphabet has 31, so 248 values are kept, the rest redrawn). */
export function inviteCode(random: (n: number) => Uint8Array): string {
  let out = '';
  const limit = 256 - (256 % INVITE_ALPHABET.length);
  while (out.length < INVITE_CODE_LENGTH) {
    for (const b of random(INVITE_CODE_LENGTH * 2)) {
      if (b >= limit) continue;
      out += INVITE_ALPHABET[b % INVITE_ALPHABET.length] ?? '';
      if (out.length === INVITE_CODE_LENGTH) break;
    }
  }
  return out;
}

/** A code as typed (spaces, dashes and lower case forgiven). */
export const normaliseCode = (typed: string): string => typed.toUpperCase().replace(/[\s-]/g, '');
