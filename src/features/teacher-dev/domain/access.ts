/**
 * Who trains (docs/adr/061): an active owner, admin or teacher of the tenant, for themselves only. The tenant's switch
 * (setting `tdev.enabled`) off hides teacher development from everyone, its data kept; a suspended or switched-off tenant
 * still lets a trainer read their own runs back, but not start or change one. Only a manager sets the switch.
 */
import { holds, MANAGERS, type Membership, type Role, type Tenant } from '../../../contracts/tenancy.ts';

export const TRAINERS: readonly Role[] = Object.freeze(['owner', 'admin', 'teacher']);
export type TrainingRefusal = 'not_member' | 'not_allowed' | 'switched_off' | 'tenant_suspended';

export function mayTrain(asker: string, tenant: Tenant | null, m: Membership | null, on: boolean, write: boolean): TrainingRefusal | null {
  if (!tenant || m?.personId !== asker || m.status !== 'active' || m.tenantId !== tenant.id) return 'not_member';
  if (!holds(m, TRAINERS)) return 'not_allowed';
  if (!on) return 'switched_off';
  if (write && (tenant.status !== 'active' || !tenant.enabled)) return 'tenant_suspended';
  return null;
}

export function maySwitch(asker: string, tenant: Tenant | null, m: Membership | null): TrainingRefusal | null {
  if (!tenant || m?.personId !== asker || m.status !== 'active' || m.tenantId !== tenant.id) return 'not_member';
  return holds(m, MANAGERS) ? null : 'not_allowed';
}
