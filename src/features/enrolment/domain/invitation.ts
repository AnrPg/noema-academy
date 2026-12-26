/**
 * Who may invite, and to what (plan E1-INV). Row-level security keeps the same rules (src/contracts/authz.ts,
 * invitations): a manager invites to any role an invitation may give, a teacher and the office (staff) invite learners —
 * an offered place is a learner's invitation (S1-ENR, docs/adr/077); the tenant must be active and switched on.
 */
import type { InvitableRole } from '../../../contracts/enrolment.ts';
import { holds, MANAGERS, type Membership, type Tenant } from '../../../contracts/tenancy.ts';

export type InviteRefusal = 'not_member' | 'tenant_suspended' | 'not_allowed';

export function mayInvite(asker: string, role: InvitableRole, tenant: Tenant | null, m: Membership | null): InviteRefusal | null {
  if (!tenant || m?.personId !== asker || m.status !== 'active' || m.tenantId !== tenant.id) return 'not_member';
  if (tenant.status !== 'active' || !tenant.enabled) return 'tenant_suspended';
  if (holds(m, MANAGERS)) return null;
  return role === 'learner' && holds(m, ['teacher', 'staff']) ? null : 'not_allowed';
}

/**
 * Whether the asker invites into a class without teaching it: a manager, and the office (staff) for a learner — as the
 * database lets them (src/contracts/authz.ts, invitations: the class is not asked); everyone else teaches the class.
 */
export const invitesAnyClass = (role: InvitableRole, m: Membership | null): boolean =>
  holds(m, MANAGERS) || (role === 'learner' && holds(m, ['staff']));
