/**
 * AccessStore (plan I1-AUTHZ, docs/adr/015): relations between people of a tenant, service principals and their grants.
 * It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security
 * (generated from src/contracts/authz.ts) decides which rows that person reads and writes, and an adapter without a database
 * keeps the same rules in code.
 */
import type { Relation } from '../contracts/authz.ts';

export interface RelationTuple {
  readonly tenantId: string;
  readonly subjectId: string;
  readonly relation: Relation;
  readonly objectId: string;
  readonly createdBy: string;
  /** epoch ms */
  readonly createdAt: number;
}

export interface ServicePrincipal {
  readonly id: string;
  readonly tenantId: string;
  readonly name: string;
  /** the person who answers for it (a manager of the tenant) */
  readonly sponsorId: string;
  readonly status: 'active' | 'disabled';
  readonly createdAt: number;
  /** epoch ms; null: no end */
  readonly expiresAt: number | null;
  readonly updatedAt: number;
  readonly revision: number;
}

export interface Grant {
  readonly id: string;
  readonly tenantId: string;
  readonly principalId: string;
  /** the actions of authorize() it allows */
  readonly actions: readonly string[];
  readonly issuedBy: string;
  readonly createdAt: number;
  readonly expiresAt: number | null;
  readonly revokedAt: number | null;
}

export interface AccessStore {
  /** The tenant's relations the person may see (their own, and all of them for a manager). */
  relations(tenantId: string): Promise<readonly RelationTuple[]>;
  /** Add a relation (a manager; refused otherwise). */
  addRelation(r: RelationTuple): Promise<void>;
  /** Remove one (false: there was none the person may remove). */
  removeRelation(tenantId: string, subjectId: string, relation: Relation, objectId: string): Promise<boolean>;
  createServicePrincipal(sp: ServicePrincipal): Promise<void>;
  /** null: none, or not one the person may see */
  getServicePrincipal(id: string): Promise<ServicePrincipal | null>;
  /** Save a change if the stored revision is `expected` (false: stale, or not the person's to change). */
  saveServicePrincipal(sp: ServicePrincipal, expected: number): Promise<boolean>;
  issueGrant(g: Grant): Promise<void>;
  grantsOf(principalId: string): Promise<readonly Grant[]>;
}
