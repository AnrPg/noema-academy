/**
 * The shapes of tenants and memberships (plan I1-TEN, docs/adr/014), shared by the operations' schemas
 * (src/contracts/operations/catalog/org.ts), the TenancyStore port and its adapters, and the org feature's domain.
 */

export const TENANT_KINDS = ['tutor', 'centre', 'school', 'university'] as const;
export type TenantKind = (typeof TENANT_KINDS)[number];

export const ROLES = ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'] as const;
export type Role = (typeof ROLES)[number];

export const MEMBERSHIP_STATUSES = ['active', 'invited', 'suspended', 'ended'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export interface Tenant {
  readonly id: string;
  readonly kind: TenantKind;
  readonly name: string;
  /** ISO 3166-1 alpha-2, for the age of consent and the law that applies (ADR 014, I1-CONS) */
  readonly country: string;
  readonly status: 'active' | 'suspended';
  /** the switch per tenant (rollback: off hides the institution's features, the data stays) */
  readonly enabled: boolean;
  readonly maxMembers: number;
  readonly structure: 'single' | 'units';
  readonly createdBy: string;
  /** epoch ms */
  readonly createdAt: number;
  readonly updatedAt: number;
  /** grows by one on every change (expected revision on update) */
  readonly revision: number;
}

export interface Membership {
  readonly tenantId: string;
  readonly personId: string;
  readonly roles: readonly Role[];
  readonly status: MembershipStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** The roles that manage a tenant (update it; later invite and enrol: E1-INV). */
export const MANAGERS: readonly Role[] = Object.freeze(['owner', 'admin']);

/** Whether a membership is in force and carries one of `roles`. */
export const holds = (m: Membership | null | undefined, roles: readonly Role[]): boolean =>
  !!m && m.status === 'active' && m.roles.some(r => roles.includes(r));
