/**
 * EnrolmentStore (plan E1-INV, docs/adr/018): invitations and enrolments. It runs inside a tenancy unit of work
 * (src/ports/tenancy.ts), as the person named there; row-level security (generated from src/contracts/authz.ts) decides
 * what that person reads and writes. Accepting runs in the database's own function (inst.accept_invitation), since the
 * person is not a member yet; an adapter without a database keeps the same rules in code.
 */
import type { Enrolment, Invitation, InvitationState, InvitableRole } from '../contracts/enrolment.ts';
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
}
