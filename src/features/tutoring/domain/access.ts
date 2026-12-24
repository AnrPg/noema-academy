/**
 * Who tutors (plan T1-TUT, docs/adr/042): a teacher or a manager of an active tenant keeps clients, notes and
 * availability. Pure.
 */
import { holds, type Membership, type Tenant } from '../../../contracts/tenancy.ts';

export type TutorRefusal = 'not_member' | 'tenant_suspended' | 'not_allowed';

export function mayTutor(asker: string, tenant: Tenant | null, m: Membership | null): TutorRefusal | null {
  if (!tenant || m?.personId !== asker || m.status !== 'active' || m.tenantId !== tenant.id) return 'not_member';
  if (tenant.status !== 'active' || !tenant.enabled) return 'tenant_suspended';
  return holds(m, ['owner', 'admin', 'teacher']) ? null : 'not_allowed';
}

/** Read (and, for the learner's side, book and cancel): an active member of an active tenant; once the tenant is
 *  switched off, only a manager (the same rule for every read of tutoring: clients, slots, ledger, reports). */
export function mayReadTutoring(asker: string, tenant: Tenant | null, m: Membership | null): boolean {
  if (!tenant || m?.personId !== asker || m.status !== 'active' || m.tenantId !== tenant.id || tenant.status !== 'active') return false;
  return tenant.enabled || holds(m, ['owner', 'admin']);
}
