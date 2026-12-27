/**
 * Announcements and conversations of a school (plan TH1-COMM, docs/adr/082), shared by the operations' schemas
 * (catalog/messaging.ts), the MessagingStore port and its adapters, and the communication feature.
 *
 *  · An announcement goes to the school, a unit of it (S1-HIER: the unit and every unit below it) or a class, and within
 *    that to its staff, its learners and/or the guardians of those learners. It is sent now or scheduled; a scheduled one
 *    can be changed or cancelled until it goes. Who received it is kept when it goes (the recipients of that moment), and
 *    each is told through the notifications of TH1-NOT (kind `comm.announcement`), which keep the person's channels and
 *    quiet hours.
 *  · A conversation is one to one between two members of a tenant (one per pair), under the rules of docs/SOCIAL.md
 *    (≤ 4000 characters a message, ≤ 30 messages a minute, anyone may answer a conversation the other started) and the
 *    institution's rules: the school's (MessagingRules) and, for a learner under 18, their guardians' (GuardianRules).
 *    The rule in force between the two is returned with the conversation (RuleInForce) so the screen can show it.
 *  · A guardian sees the conversations between staff and their ward under 18 by default (they may opt out, one by one);
 *    messages outside school hours are allowed (the recipient's quiet hours hold their e-mail and push, TH1-NOT).
 */

/**
 * The rules of docs/SOCIAL.md §4 that every conversation of the app keeps, the learners' own (Supabase, cloud/supabase.sql
 * §12) and a school's (this file): a message is at most 4000 characters, a person sends at most 30 a minute. One
 * definition: src/features/social/domain reads them from here.
 */
export const SOCIAL_LIMITS = Object.freeze({ maxBody: 4000, messagesPerMinute: 30 });

export const ANNOUNCEMENT_ID_PATTERN = '^an_[A-Za-z0-9_-]{6,64}$';
export const CONVERSATION_ID_PATTERN = '^cn_[A-Za-z0-9_-]{6,64}$';
export const MESSAGE_ID_PATTERN = '^ms_[A-Za-z0-9_-]{6,64}$';

/** where an announcement goes: the whole school, a unit (and every unit below it) or one class */
export const ANNOUNCE_SCOPES = ['school', 'unit', 'class'] as const;
export type AnnounceScope = (typeof ANNOUNCE_SCOPES)[number];
/** to whom there: the staff, the learners, the guardians of those learners */
export const ANNOUNCE_AUDIENCES = ['staff', 'learners', 'guardians'] as const;
export type AnnounceAudience = (typeof ANNOUNCE_AUDIENCES)[number];
/** scheduled → published (when it went), cancelled (before), failed (its author could no longer send it when it was due) */
export const ANNOUNCEMENT_STATUSES = ['scheduled', 'published', 'cancelled', 'failed'] as const;
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];

export const COMM_LIMITS = Object.freeze({
  maxTitle: 200,
  maxBody: SOCIAL_LIMITS.maxBody,
  messagesPerMinute: SOCIAL_LIMITS.messagesPerMinute,
  /** a scheduled announcement goes at least this far ahead, and at most a year */
  minAheadMs: 60_000,
  maxAheadMs: 366 * 24 * 3600_000,
  /** the most people one announcement reaches */
  maxRecipients: 20_000,
});

/** The worker's waits before trying a scheduled announcement again after a passing error, and the tries in all before it
 *  is marked failed (phase-4 review S1-13). */
export const ANNOUNCE_RETRY_MS: readonly number[] = Object.freeze([60_000, 300_000, 900_000, 3_600_000]);
export const ANNOUNCE_MAX_ATTEMPTS = ANNOUNCE_RETRY_MS.length + 1;
/**
 * A scheduled announcement the worker finds due this long after its time (the switch `comm` was off meanwhile, or the
 * worker stood still) is not sent with its old words: it is marked failed and its author is told (notification
 * comm.announcement_missed; phase-4 review S1-R2-14).
 */
export const ANNOUNCE_LATE_MS = 24 * 3600_000;

export interface Announcement {
  readonly id: string;
  readonly tenantId: string;
  readonly scope: AnnounceScope;
  /** the unit (scope unit; scope school in a tenant with units: its root), else null */
  readonly unitId: string | null;
  /** the class (scope class), else null */
  readonly classId: string | null;
  readonly audience: readonly AnnounceAudience[];
  readonly title: string;
  readonly body: string;
  readonly status: AnnouncementStatus;
  /** when it goes (scheduled) or went (published) */
  readonly sendAt: number;
  readonly publishedAt: number | null;
  /** how many people it reached (0 until it goes) */
  readonly recipients: number;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly cancelledAt: number | null;
  readonly revision: number;
}

/** What an announcement is addressed to (the audience is worked out when it goes). */
export interface AnnounceTarget {
  readonly tenantId: string;
  readonly scope: AnnounceScope;
  readonly unitId: string | null;
  readonly classId: string | null;
  readonly audience: readonly AnnounceAudience[];
}

/** One conversation between two members (one per pair and tenant). */
export interface Conversation {
  readonly id: string;
  readonly tenantId: string;
  /** the two people, in id order */
  readonly partyA: string;
  readonly partyB: string;
  /** the learner under 18 of a conversation between staff and them (their guardians may read it), else null */
  readonly minorId: string | null;
  /** the class it is about, if the one who started it named one */
  readonly classId: string | null;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly lastMessageAt: number;
  readonly revision: number;
}

export interface Message {
  readonly id: string;
  readonly tenantId: string;
  readonly conversationId: string;
  readonly authorId: string;
  readonly body: string;
  readonly createdAt: number;
}

/** Who on the staff may converse with a learner under 18 (when no guardian narrowed it): their teachers, or any staff. */
export const MINOR_CONTACTS = ['teachers', 'staff'] as const;
export type MinorContact = (typeof MINOR_CONTACTS)[number];

/** The school's rules for conversations (a manager sets them; a tenant that set none reads DEFAULT_MESSAGING_RULES). */
export interface MessagingRules {
  readonly tenantId: string;
  /** learners may converse with other learners of a class they share */
  readonly learnersMayMessageLearners: boolean;
  /** learners may start a conversation with staff (they may always answer one) */
  readonly learnersMayStart: boolean;
  /** who on the staff may converse with a learner under 18: their teachers (and the school's management and office) or any staff */
  readonly minorContact: MinorContact;
  readonly updatedBy: string;
  readonly updatedAt: number;
  /** 0: never set */
  readonly revision: number;
}

export const defaultMessagingRules = (tenantId: string): MessagingRules =>
  Object.freeze({
    tenantId,
    learnersMayMessageLearners: false,
    learnersMayStart: true,
    minorContact: 'teachers',
    updatedBy: '',
    updatedAt: 0,
    revision: 0,
  });

/** A guardian's narrowing of who on the staff may converse with their ward under 18: as the school says, teachers only, or nobody. */
export const GUARDIAN_CONTACTS = ['school', 'teachers', 'none'] as const;
export type GuardianContact = (typeof GUARDIAN_CONTACTS)[number];

/** One guardian's rules for one ward (absent: DEFAULT_GUARDIAN_RULES). They only ever narrow the school's. */
export interface GuardianRules {
  readonly tenantId: string;
  readonly guardianId: string;
  readonly wardId: string;
  readonly staffContact: GuardianContact;
  /** the ward may converse with other learners (when the school allows it) */
  readonly peers: boolean;
  /** the guardian sees the ward's conversations with staff (the default; owner's decision, phase 4) */
  readonly sees: boolean;
  readonly updatedAt: number;
}

export const DEFAULT_GUARDIAN_RULES: Readonly<{ staffContact: GuardianContact; peers: boolean; sees: boolean }> = Object.freeze({
  staffContact: 'school',
  peers: true,
  sees: true,
});

/** What a person is in a tenant, for the rules of conversations: staff (owner, admin, staff, teacher), a guardian, a learner. */
export const PARTY_KINDS = ['staff', 'guardian', 'learner'] as const;
export type PartyKind = (typeof PARTY_KINDS)[number];

/**
 * What the rules need to know about two people of a tenant, me and the other (MessagingStore.pairFacts: the database
 * answers it for the person asking, about a pair they are in).
 */
export interface PairFacts {
  readonly myRoles: readonly string[];
  /** the other's roles (empty: not an active member) */
  readonly otherRoles: readonly string[];
  /** I teach the other (a teacher or co-teacher of a class they are a learner in, or teacher_of), and the other way */
  readonly iTeachOther: boolean;
  readonly otherTeachesMe: boolean;
  /** the two are learners of one class */
  readonly shareClass: boolean;
  /** I am the other's guardian, and the other way */
  readonly iGuardOther: boolean;
  readonly otherGuardsMe: boolean;
  /** I teach a ward of the other (a guardian), and the other way */
  readonly iTeachOthersWard: boolean;
  readonly otherTeachesMyWard: boolean;
  /** each is a learner under 18 (marked under the age of consent, or with a guardian in the tenant) */
  readonly meMinor: boolean;
  readonly otherMinor: boolean;
  /** the rules of the guardians of the minor of the pair (both minors: of both), with each guardian's id */
  readonly guardians: readonly Pick<GuardianRules, 'guardianId' | 'wardId' | 'staffContact' | 'peers' | 'sees'>[];
}

/** Why a message may not go (params.rule of input.constraint; words inst.comm.problem.<rule>, i18n/inst-comm). */
export const COMM_RULES = [
  // conversations
  'self',
  'not_member',
  'no_relation',
  'learners_may_not_start',
  'peers_off',
  'minor_peers_off',
  'minor_teachers_only',
  'minor_no_staff',
  'rate',
  'empty',
  'observer',
  // announcements
  'scope_unit',
  'scope_class',
  'unit_unknown',
  'class_unknown',
  'no_audience',
  'no_recipients',
  'too_many_recipients',
  'send_at_past',
  'send_at_far',
  'not_scheduled',
  'erasing',
] as const;
export type CommRule = (typeof COMM_RULES)[number];

/**
 * The rule in force between the two people of a conversation, as the screen shows it on top (words inst.comm.rule.<code>):
 *  · code: staff (two of the staff), adult (staff and an adult learner), minor (staff and a learner under 18), guardian
 *    (a guardian and staff, or their ward), peers (two learners), none (nothing allows it);
 *  · contact: for a minor, who on the staff may converse with them, and `by` who set that (the school or a guardian);
 *  · guardianSees: a guardian of the minor reads the conversation (their ids in `observers`);
 *  · outsideSchoolHours: messages are allowed at any time (the recipient's quiet hours hold e-mail and push).
 */
export interface RuleInForce {
  readonly code: 'staff' | 'adult' | 'minor' | 'guardian' | 'peers' | 'none';
  readonly allowed: boolean;
  /** why not (when not allowed) */
  readonly rule?: CommRule;
  readonly contact?: MinorContact | 'none';
  readonly by?: 'school' | 'guardian';
  readonly guardianSees: boolean;
  readonly observers: readonly string[];
  readonly outsideSchoolHours: 'allowed';
}
