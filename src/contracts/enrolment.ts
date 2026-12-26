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
  /** null: made by a roster source (S1-SSO, docs/adr/084), not by an invitation */
  readonly invitationId: string | null;
  readonly role: InvitableRole;
  readonly classId: string | null;
  /** epoch ms */
  readonly from: number;
  readonly until: number | null;
}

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
