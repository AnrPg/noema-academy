/**
 * MessagingStore (plan TH1-COMM, docs/adr/082): a school's announcements and their recipients, its conversations and
 * their messages, the school's messaging rules and each guardian's. It runs inside a tenancy unit of work
 * (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in src/contracts/authz.ts) and
 * cloud/sql/institutions/048_messaging.sql decide:
 *  · an announcement is read by whoever made it, the tenant's managers, whoever may announce in its unit
 *    (announcement.publish, inherited down the unit tree), its class's teachers and the people it reached; it is made and
 *    changed in one's own name by one of those who may announce there;
 *  · a conversation and its messages are read by its two people and, for a conversation between staff and a learner under
 *    18, by that learner's guardians who did not opt out (inst.person_in_conversation); only its two people write in it.
 * DueAnnouncements is the worker's: the scheduled announcements that are due, across tenants.
 * Memory: src/adapters/memory/messaging.ts; Postgres: src/adapters/postgres/messaging.ts. Contract:
 * src/ports/contract/messaging.contract.ts.
 */
import type {
  Announcement,
  AnnounceTarget,
  Conversation,
  GuardianRules,
  Message,
  MessagingRules,
  PairFacts,
} from '../contracts/messaging.ts';

export interface AnnouncementQuery {
  /** the ones that reached the person */
  readonly received?: boolean;
  /** the ones the person may manage (made, or may announce there), any status */
  readonly managed?: boolean;
  /** newest first (sendAt, id), after this cursor */
  readonly before?: { readonly at: number; readonly id: string };
  readonly limit: number;
}

/** The recipients of an announcement, by why they get it (a person in two groups is counted once, as the first). */
export interface Audience {
  readonly staff: readonly string[];
  readonly learners: readonly string[];
  readonly guardians: readonly string[];
}

export interface MessagingStore {
  /* ── announcements ───────────────────────────────────────────────────────────────────────────────────────────── */
  /** Keep a new announcement (scheduled or published). Refused (throws) when the person may not announce there. */
  addAnnouncement(a: Announcement): Promise<void>;
  /** An announcement the person may read, or null. */
  announcement(tenantId: string, id: string): Promise<Announcement | null>;
  /** The announcements the person may read, as asked, newest first. */
  announcements(tenantId: string, q: AnnouncementQuery): Promise<readonly Announcement[]>;
  /** Save a change if its revision is still `expected`; false: moved on, or not the person's to change. */
  saveAnnouncement(a: Announcement, expected: number): Promise<boolean>;
  /**
   * Who an announcement to `target` reaches now: the active members of the scope in each audience asked for (the staff
   * of the school, of the unit's subtree or of the class; its learners; the guardians of those learners). Answered only
   * for a person who may announce there (else throws); at most `max` + 1 people, so the caller sees when there are more.
   */
  audience(target: AnnounceTarget, max: number): Promise<Audience>;
  /** Record the people an announcement reached (it is the person's, and goes now). */
  addRecipients(tenantId: string, announcementId: string, personIds: readonly string[], publishedBy: string): Promise<void>;

  /* ── conversations ───────────────────────────────────────────────────────────────────────────────────────────── */
  /**
   * What the rules need to know about the person and another member of the tenant (the person is one of the pair), on
   * `today` (YYYY-MM-DD: an under-age mark ends on its day). Refused (throws) for someone who is no active member.
   */
  pairFacts(tenantId: string, otherId: string, today: string): Promise<PairFacts>;
  /** The conversation of a pair, if the person may read it. */
  conversationOf(tenantId: string, a: string, b: string): Promise<Conversation | null>;
  conversation(tenantId: string, id: string): Promise<Conversation | null>;
  /** The conversations the person may read (theirs, and those of a ward they watch), newest message first. */
  conversations(
    tenantId: string,
    q: { readonly before?: { readonly at: number; readonly id: string }; readonly limit: number },
  ): Promise<readonly Conversation[]>;
  /** Start one (the person is one of its two and its starter); false when the pair has one already. */
  addConversation(c: Conversation): Promise<boolean>;
  /** Save what changes with a message: its last message's time and its minor; false: moved on or not a party's. */
  saveConversation(c: Conversation, expected: number): Promise<boolean>;
  /** Keep a message (the person is its author and one of the conversation's two). */
  addMessage(m: Message): Promise<void>;
  /** A conversation's messages, newest first, before a cursor. */
  messages(
    tenantId: string,
    conversationId: string,
    q: { readonly before?: { readonly at: number; readonly id: string }; readonly limit: number },
  ): Promise<readonly Message[]>;
  /** How many messages the person wrote in the tenant since `since` (the rate of docs/SOCIAL.md). */
  sentSince(tenantId: string, since: number): Promise<number>;
  /** Who has written in a conversation (distinct authors). */
  authors(tenantId: string, conversationId: string): Promise<readonly string[]>;
  /** When the person last read each of these conversations (absent: never). */
  readMarks(tenantId: string, conversationIds: readonly string[]): Promise<ReadonlyMap<string, number>>;
  /** How many messages of others came after the person's mark, per conversation. */
  unread(tenantId: string, conversationIds: readonly string[]): Promise<ReadonlyMap<string, number>>;
  /** Mark a conversation read up to `at` (a mark only moves forward). */
  markRead(tenantId: string, conversationId: string, at: number): Promise<void>;

  /* ── rules ───────────────────────────────────────────────────────────────────────────────────────────────────── */
  /** The school's rules (null: never set; the defaults apply). Every member reads them. */
  rules(tenantId: string): Promise<MessagingRules | null>;
  /** Save them at revision `expected` (0: none yet); false: moved on, or the person does not manage the tenant. */
  saveRules(r: MessagingRules, expected: number): Promise<boolean>;
  /** A guardian's own rules for their wards (theirs only; empty for anyone else). */
  guardianRules(tenantId: string): Promise<readonly GuardianRules[]>;
  /** Set the person's rules for one ward of theirs (refused unless they are its guardian). */
  setGuardianRules(r: GuardianRules): Promise<void>;
}

/** A scheduled announcement that is due (the worker's). */
export interface DueAnnouncement {
  readonly tenantId: string;
  readonly id: string;
  readonly createdBy: string;
  /** the tries that met a passing error so far */
  readonly attempts: number;
}

export interface DueAnnouncements {
  /**
   * Up to `limit` scheduled announcements whose time (or, after a passing error, whose next try) has come, oldest first,
   * across tenants — only of tenants whose switch `comm` is on (one that is off keeps its announcements waiting).
   */
  due(now: number, limit: number): Promise<readonly DueAnnouncement[]>;
  /** Its author can no longer send it (they left the tenant, or lost the right), or it failed too often: marked failed. */
  failed(tenantId: string, id: string, at: number): Promise<void>;
  /** A passing error (phase-4 review S1-13): it stays scheduled, one more try counted, and is due again at `retryAt`. */
  retry(tenantId: string, id: string, at: number, retryAt: number): Promise<void>;
}
