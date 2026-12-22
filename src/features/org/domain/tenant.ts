/**
 * Tenants and memberships (plan I1-TEN, docs/adr/014): an institution — a private tutor, a learning centre, a school or a
 * university — is a tenant; a person belongs to it through a membership with roles. Each kind of tenant starts from its own
 * defaults (an Abstract Factory per kind), so a tutor is set up in one step and a school gets the limits of a school.
 * Pure: no clock, no ids, no storage — the application service passes them in.
 */

import { ROLES, type Membership, type Role, type Tenant, type TenantKind } from '../../../contracts/tenancy.ts';

export { holds, MANAGERS, ROLES, TENANT_KINDS } from '../../../contracts/tenancy.ts';
export type { Membership, MembershipStatus, Role, Tenant, TenantKind } from '../../../contracts/tenancy.ts';

/** What a kind of tenant starts with. */
export interface TenantDefaults {
  /** the most memberships it may hold (owner included) */
  readonly maxMembers: number;
  /** a tutor's practice has one level; a centre, school or university has units (O1-ORG) */
  readonly structure: 'single' | 'units';
  /** whether a person may create it themselves (Δ11: self-serve only for a tutor), or only the platform's service */
  readonly selfServe: boolean;
  /** the roles a membership may carry in it */
  readonly roles: readonly Role[];
}

const ALL_ROLES: readonly Role[] = ROLES;

/** The defaults of each kind (Δ11: a self-serve tutor's practice holds at most 30 people). */
const TUTOR_ROLES: readonly Role[] = ['owner', 'admin', 'teacher', 'learner', 'guardian'];
export const TENANT_DEFAULTS: { readonly [K in TenantKind]: TenantDefaults } = Object.freeze({
  tutor: Object.freeze({ maxMembers: 30, structure: 'single', selfServe: true, roles: TUTOR_ROLES }),
  centre: Object.freeze({ maxMembers: 500, structure: 'units', selfServe: false, roles: ALL_ROLES }),
  school: Object.freeze({ maxMembers: 3000, structure: 'units', selfServe: false, roles: ALL_ROLES }),
  university: Object.freeze({ maxMembers: 50000, structure: 'units', selfServe: false, roles: ALL_ROLES }),
});

export interface NewTenant {
  readonly id: string;
  readonly kind: TenantKind;
  readonly name: string;
  readonly country: string;
  readonly createdBy: string;
  readonly now: number;
}

/** A new tenant of its kind, with its kind's defaults, and the creator's owner membership. */
export function createTenant(n: NewTenant): { readonly tenant: Tenant; readonly owner: Membership } {
  const d = TENANT_DEFAULTS[n.kind];
  const tenant: Tenant = Object.freeze({
    id: n.id,
    kind: n.kind,
    name: n.name.trim(),
    country: n.country.toUpperCase(),
    status: 'active',
    enabled: true,
    maxMembers: d.maxMembers,
    structure: d.structure,
    createdBy: n.createdBy,
    createdAt: n.now,
    updatedAt: n.now,
    revision: 1,
  });
  const owner: Membership = Object.freeze({
    tenantId: n.id,
    personId: n.createdBy,
    roles: Object.freeze(['owner', 'admin'] as Role[]),
    status: 'active',
    createdAt: n.now,
    updatedAt: n.now,
  });
  return { tenant, owner };
}

/** What an update may change (the kind and the creator never change). */
export interface TenantPatch {
  readonly name?: string;
  readonly country?: string;
  readonly enabled?: boolean;
  readonly status?: Tenant['status'];
}

export function applyPatch(t: Tenant, p: TenantPatch, now: number): Tenant {
  return Object.freeze({
    ...t,
    ...(p.name !== undefined ? { name: p.name.trim() } : {}),
    ...(p.country !== undefined ? { country: p.country.toUpperCase() } : {}),
    ...(p.enabled !== undefined ? { enabled: p.enabled } : {}),
    ...(p.status !== undefined ? { status: p.status } : {}),
    updatedAt: now,
    revision: t.revision + 1,
  });
}
