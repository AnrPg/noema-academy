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
