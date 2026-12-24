/**
 * Who reads and changes a tenant's pedagogy at run time (plan LX-PED, docs/adr/064). Pure.
 *  · Read the bindings, the coverage and an explanation: an active member of an active tenant (once it is switched off,
 *    only a manager: the data stays, the feature hides — the plan's rollback).
 *  · Preview a plan: a teacher or a manager of the tenant, on the same terms.
 *  · Save a binding and publish a policy: the tenant's owner or admins, while it is active and switched on.
 */
import { holds, MANAGERS, type Membership, type Role, type Tenant } from '../../../../contracts/tenancy.ts';

export type PolicyRefusal = 'not_member' | 'tenant_suspended' | 'not_allowed';
const PLANNERS: readonly Role[] = ['owner', 'admin', 'teacher'];

const member = (asker: string, tenant: Tenant | null, m: Membership | null): boolean =>
  !!tenant && m?.personId === asker && m.status === 'active' && m.tenantId === tenant.id;

export function mayReadPolicy(asker: string, tenant: Tenant | null, m: Membership | null, roles?: readonly Role[]): PolicyRefusal | null {
  if (!tenant || !member(asker, tenant, m)) return 'not_member';
  if (tenant.status !== 'active') return 'tenant_suspended';
  if (!tenant.enabled && !holds(m, MANAGERS)) return 'tenant_suspended';
  return roles && !holds(m, roles) ? 'not_allowed' : null;
}

export const mayPreview = (asker: string, tenant: Tenant | null, m: Membership | null): PolicyRefusal | null =>
  mayReadPolicy(asker, tenant, m, PLANNERS);

export function mayChangePolicy(asker: string, tenant: Tenant | null, m: Membership | null): PolicyRefusal | null {
  if (!tenant || !member(asker, tenant, m)) return 'not_member';
  if (tenant.status !== 'active' || !tenant.enabled) return 'tenant_suspended';
  return holds(m, MANAGERS) ? null : 'not_allowed';
}
