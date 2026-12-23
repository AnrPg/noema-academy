/**
 * Who may do what with a share contract (plan E1-SHARE). Row-level security keeps the same rules (src/contracts/authz.ts,
 * share_contracts and shared_events): a teacher of the enrolment's class or a manager proposes; the learner accepts or
 * declines; the learner, a teacher of the class or a manager ends it. Changes need the tenant active and switched on;
 * reads, once it is switched off, only its managers (as authorize() decides).
 */
import { holds, MANAGERS, type Membership, type Tenant } from '../../../contracts/tenancy.ts';
import type { ShareContract } from '../../../contracts/share.ts';
import type { ClassStanding } from '../../../ports/classroom.ts';

export type ShareRefusal = 'not_member' | 'tenant_suspended' | 'not_allowed';

const member = (asker: string, tenant: Tenant | null, m: Membership | null): m is Membership =>
  !!tenant && m?.personId === asker && m.status === 'active' && m.tenantId === tenant.id;
const running = (t: Tenant): boolean => t.status === 'active' && t.enabled;

/** `standing`: where the person stands in the enrolment's class (null: the enrolment names no class). */
export function mayProposeShare(
  asker: string,
  tenant: Tenant | null,
  m: Membership | null,
  standing: ClassStanding | null,
): ShareRefusal | null {
  if (!member(asker, tenant, m) || !tenant) return 'not_member';
  if (!running(tenant)) return 'tenant_suspended';
  return holds(m, MANAGERS) || standing?.teacher === true ? null : 'not_allowed';
}

export function mayEndShare(
  asker: string,
  tenant: Tenant | null,
  m: Membership | null,
  c: ShareContract,
  standing: ClassStanding | null,
): ShareRefusal | null {
  // the learner may always stop sharing, even once the tenant is switched off
  if (c.personId === asker) return null;
  if (!member(asker, tenant, m) || !tenant) return 'not_member';
  if (!running(tenant)) return 'tenant_suspended';
  return holds(m, MANAGERS) || standing?.teacher === true ? null : 'not_allowed';
}

export function mayReadShares(asker: string, tenant: Tenant | null, m: Membership | null): ShareRefusal | null {
  if (!member(asker, tenant, m) || !tenant) return 'not_member';
  return tenant.enabled || holds(m, MANAGERS) ? null : 'tenant_suspended';
}
