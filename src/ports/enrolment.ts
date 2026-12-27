/**
 * EnrolmentStore (plan E1-INV, docs/adr/018): invitations and enrolments. It runs inside a tenancy unit of work
 * (src/ports/tenancy.ts), as the person named there; row-level security (generated from src/contracts/authz.ts) decides
 * what that person reads and writes. Accepting runs in the database's own function (inst.accept_invitation), since the
 * person is not a member yet; an adapter without a database keeps the same rules in code.
 *
 * The lifecycle, applications and the student record (plan S1-ENR, docs/adr/077, cloud/sql/institutions/043_enrolment_life.sql)
 * are kept here too: the store holds sealed text only (FieldCipher), the application decides who reads it. A write the
 * rules refuse throws; a stale revision answers false.
 */
import type {
  Application,
  ApplicationStatus,
  Enrolment,
  EnrolmentChange,
  GuardianLink,
  Intake,
  Invitation,
  InvitationState,
  InvitableRole,
  RecordPart,
  SealedPart,
  SealedPlan,
} from '../contracts/enrolment.ts';
import type { TenantKind } from '../contracts/tenancy.ts';

export interface InvitationPreview {
  readonly tenantId: string;
  readonly tenantName: string;
  readonly tenantKind: TenantKind;
  readonly role: InvitableRole;
  readonly classId: string | null;
  readonly state: InvitationState;
  readonly expiresAt: number | null;
}

export type AcceptRefusal = 'not_found' | 'revoked' | 'expired' | 'used_up' | 'suspended' | 'full' | 'no_dpa';
export type AcceptResult =
  | {
      readonly status: 'enrolled' | 'already';
      readonly tenantId: string;
      readonly invitationId: string;
      readonly enrolmentId: string;
      readonly role: InvitableRole;
      /** the membership was made (or an ended one started again) by this acceptance */
      readonly joined: boolean;
      /** who made the invitation (told of the new member, TH1-NOT) */
      readonly invitedBy: string;
    }
  | { readonly status: AcceptRefusal };

export interface EnrolmentStore {
  /** Refused unless the person may invite to that role (a manager; a teacher for learners). A code taken: false. */
  createInvitation(i: Invitation): Promise<boolean>;
  /** An invitation the person may see (null otherwise). */
  invitation(id: string): Promise<Invitation | null>;
  /** The tenant's invitations the person may see, newest first. */
  invitations(tenantId: string): Promise<readonly Invitation[]>;
  /** Revoke one the person may change; false when none (or revoked already). */
  revoke(id: string, at: number): Promise<boolean>;
  /** What a code shows before it is accepted (null: no such code). */
  preview(code: string, now: number): Promise<InvitationPreview | null>;
  /** Accept as the person: membership and enrolment in one go, once per invitation and person. */
  accept(code: string, enrolmentId: string, at: number): Promise<AcceptResult>;
  /** An enrolment the person may see (their own; a teacher of its class; a manager), null otherwise. */
  enrolment(id: string): Promise<Enrolment | null>;
  /** The person's own enrolments in a tenant. */
  myEnrolments(tenantId: string): Promise<readonly Enrolment[]>;

  /* ── the lifecycle (S1-ENR) ────────────────────────────────────────────────────────────────────────────────────── */
  /** A person's enrolments in a tenant that the asker may see, oldest first. */
  enrolmentsOf(tenantId: string, personId: string): Promise<readonly Enrolment[]>;
  /** The classes and units a learner's running enrolments are in (any member may ask: ids only). */
  learnerPlaces(tenantId: string, personId: string): Promise<{ readonly classIds: readonly string[]; readonly unitIds: readonly string[] }>;
  /** Keep an enrolment made by the lifecycle (a change of section, a transfer inside the school). */
  startEnrolment(e: Enrolment): Promise<void>;
  /** Save its state if the stored revision is still `expected` (false: it moved on, or the asker may not change it). */
  saveEnrolment(e: Enrolment, expected: number): Promise<boolean>;
  /** Keep a line of the history. */
  addChange(c: EnrolmentChange): Promise<void>;
  /** A learner's history the asker may see, oldest first. */
  changes(tenantId: string, personId: string): Promise<readonly EnrolmentChange[]>;

  /* ── intakes, applications, the waitlist (S1-ENR) ─────────────────────────────────────────────────────────────── */
  /** Keep an intake: a new one (`expected` 0) or a change of one at revision `expected` (false: stale or not allowed). */
  saveIntake(i: Intake, expected: number): Promise<boolean>;
  intake(tenantId: string, id: string): Promise<Intake | null>;
  /** The tenant's intakes (those named, or all): every one for a member; the open ones for anyone signed in. */
  intakes(tenantId: string, ids?: readonly string[]): Promise<readonly Intake[]>;
  /**
   * The places an intake has taken: running learner enrolments in its class or unit, and offers still open at `now`. A
   * count alone takes no lock (review S2-R2-07: the office's list of intakes waits behind no offer); a path that offers
   * or takes a place locks the intake first (`lockIntakes`).
   */
  intakeTaken(tenantId: string, intakeId: string, now: number): Promise<number>;
  /**
   * Lock intakes until the unit of work ends, in the order of their ids whatever order they are given in (review S2-06,
   * S2-R2-07): a second unit of work that locks one of them waits, and then counts the offers the first made, so two
   * offers made at once never take the same last place, and two that lock several never wait for each other in a circle.
   */
  lockIntakes(tenantId: string, intakeIds: readonly string[]): Promise<void>;
  /**
   * The seats of each of these intakes in one read (phase-5 review S1-10): the places taken, as intakeTaken, and how many
   * learners wait in its registration line (applications of kind registration waitlisted or submitted; S1-08), which any
   * active member may know (a learner reads none of the others' applications); by intake id, an unknown one 0 and 0.
   */
  intakeSeats(
    tenantId: string,
    intakeIds: readonly string[],
    now: number,
  ): Promise<readonly { readonly intakeId: string; readonly taken: number; readonly waiting: number }[]>;
  /** Apply as the person (who need not be a member): 'closed' when the intake does not take applications. */
  submitApplication(a: Application): Promise<'ok' | 'closed'>;
  application(tenantId: string, id: string): Promise<Application | null>;
  /** The applications the asker may see, oldest first. */
  applications(
    tenantId: string,
    filter: {
      readonly intakeId?: string;
      /** of any of these intakes (phase-5 review S1-10: a page of sections in one read) */
      readonly intakeIds?: readonly string[];
      readonly status?: ApplicationStatus;
      readonly mine?: boolean;
    },
  ): Promise<readonly Application[]>;
  saveApplication(a: Application, expected: number): Promise<boolean>;

  /* ── the student record (S1-ENR) ──────────────────────────────────────────────────────────────────────────────── */
  /** A part of a learner's record, if the asker may read it (null: none, or not theirs to read). */
  recordPart(tenantId: string, personId: string, part: RecordPart): Promise<SealedPart | SealedPlan | null>;
  /** Keep a part: new (`expected` 0) or at revision `expected` (false: stale, or not the asker's to change). */
  saveRecordPart(part: RecordPart, p: SealedPart | SealedPlan, expected: number): Promise<boolean>;
  guardianLinks(tenantId: string, learnerId: string): Promise<readonly GuardianLink[]>;
  /** Keep a guardian link: new (`expected` 0) or at revision `expected`. */
  saveGuardianLink(l: GuardianLink, expected: number): Promise<boolean>;
}
