/**
 * Who may do what in a class (plan C4-SPACE). Row-level security keeps the same rules (src/contracts/authz.ts, rule
 * inClass): a manager or a teacher of the tenant makes a class; a class's teachers and the tenant's managers post and
 * attach Roadmaps; its members read. The tenant must be active and switched on for any change.
 */
import { holds, MANAGERS, type Membership, type Tenant } from '../../../contracts/tenancy.ts';
import type { ClassStanding } from '../../../ports/classroom.ts';

export type ClassRefusal = 'not_member' | 'tenant_suspended' | 'not_allowed';

const member = (asker: string, tenant: Tenant | null, m: Membership | null): m is Membership =>
  !!tenant && m?.personId === asker && m.status === 'active' && m.tenantId === tenant.id;

export function mayCreateSpace(asker: string, tenant: Tenant | null, m: Membership | null): ClassRefusal | null {
  if (!member(asker, tenant, m) || !tenant) return 'not_member';
  if (tenant.status !== 'active' || !tenant.enabled) return 'tenant_suspended';
  return holds(m, MANAGERS) || holds(m, ['teacher']) ? null : 'not_allowed';
}

/** Read a tenant's classes: a member; once the tenant is switched off, only its managers (as authorize() decides). */
export function mayReadClasses(asker: string, tenant: Tenant | null, m: Membership | null): ClassRefusal | null {
  if (!member(asker, tenant, m) || !tenant) return 'not_member';
  return tenant.enabled || holds(m, MANAGERS) ? null : 'tenant_suspended';
}

/** Post in a class's stream, attach a Roadmap to it, invite people into it. */
export function mayRunClass(asker: string, tenant: Tenant | null, m: Membership | null, s: ClassStanding): ClassRefusal | null {
  if (!member(asker, tenant, m) || !tenant) return 'not_member';
  if (tenant.status !== 'active' || !tenant.enabled) return 'tenant_suspended';
  return holds(m, MANAGERS) || s.teacher ? null : 'not_allowed';
}
