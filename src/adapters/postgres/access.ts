/**
 * AccessStore over cloud/sql/institutions/003_authz.sql (plan I1-AUTHZ): relations, service principals and grants. It runs
 * in the tenancy transaction (src/adapters/postgres/tenancy.ts), which names the person; the generated policies
 * (090_policies.sql) decide which rows that person reads and writes. Statements are parameterised.
 */
import type { Relation } from '../../contracts/authz.ts';
import type { AccessStore, Grant, RelationTuple, ServicePrincipal } from '../../ports/access.ts';
import type { SqlClient } from '../../ports/sql.ts';

const ms = (t: unknown): number => (t instanceof Date ? t.getTime() : typeof t === 'string' ? Date.parse(t) : Number(t));
const msOrNull = (t: unknown): number | null => (t === null || t === undefined ? null : ms(t));
const iso = (t: number): string => new Date(t).toISOString();
const isoOrNull = (t: number | null): string | null => (t === null ? null : iso(t));

interface RelationRow {
  tenant_id: string;
  subject_id: string;
  relation: Relation;
  object_id: string;
  created_by: string;
  created_at: unknown;
}
interface PrincipalRow {
  id: string;
  tenant_id: string;
  name: string;
  sponsor_id: string;
  status: ServicePrincipal['status'];
  created_at: unknown;
  expires_at: unknown;
  updated_at: unknown;
  revision: number | string;
}
interface GrantRow {
  id: string;
  tenant_id: string;
  principal_id: string;
  actions: string[];
  issued_by: string;
  created_at: unknown;
  expires_at: unknown;
  revoked_at: unknown;
}

const relationOf = (r: RelationRow): RelationTuple => ({
  tenantId: r.tenant_id,
  subjectId: r.subject_id,
  relation: r.relation,
  objectId: r.object_id,
  createdBy: r.created_by,
  createdAt: ms(r.created_at),
});
const principalOf = (r: PrincipalRow): ServicePrincipal => ({
  id: r.id,
  tenantId: r.tenant_id,
  name: r.name,
  sponsorId: r.sponsor_id,
  status: r.status,
  createdAt: ms(r.created_at),
  expiresAt: msOrNull(r.expires_at),
  updatedAt: ms(r.updated_at),
  revision: Number(r.revision),
});
const grantOf = (r: GrantRow): Grant => ({
  id: r.id,
  tenantId: r.tenant_id,
  principalId: r.principal_id,
  actions: r.actions,
  issuedBy: r.issued_by,
  createdAt: ms(r.created_at),
  expiresAt: msOrNull(r.expires_at),
  revokedAt: msOrNull(r.revoked_at),
});

const PRINCIPAL_COLUMNS = 'id, tenant_id, name, sponsor_id, status, created_at, expires_at, updated_at, revision';
const GRANT_COLUMNS = 'id, tenant_id, principal_id, actions, issued_by, created_at, expires_at, revoked_at';

export function pgAccessStore(tx: SqlClient): AccessStore {
  return {
    async relations(tenantId) {
      const rows = await tx.query<RelationRow>(
        `select tenant_id, subject_id, relation, object_id, created_by, created_at from inst.relations
          where tenant_id = $1 order by subject_id, relation, object_id`,
        [tenantId],
      );
      return rows.map(relationOf);
    },
    async relationPage(tenantId, o) {
      // the primary key (tenant, subject, relation, object) orders and pages them (R2-S1-14)
      const rows = await tx.query<RelationRow>(
        `select tenant_id, subject_id, relation, object_id, created_by, created_at from inst.relations
          where tenant_id = $1 and ($2::text is null or subject_id = $2 or object_id = $2)
            and ($3::text is null or (subject_id, relation, object_id) > ($3, $4, $5))
          order by subject_id, relation, object_id limit $6`,
        [tenantId, o.personId ?? null, o.after?.subjectId ?? null, o.after?.relation ?? null, o.after?.objectId ?? null, o.limit],
      );
      return rows.map(relationOf);
    },
    async addRelation(r) {
      // a keyed insert: an existing relation is left as it is (R2-S1-14)
      const rows = await tx.query(
        `insert into inst.relations (tenant_id, subject_id, relation, object_id, created_by, created_at) values ($1, $2, $3, $4, $5, $6)
         on conflict (tenant_id, subject_id, relation, object_id) do nothing returning 1`,
        [r.tenantId, r.subjectId, r.relation, r.objectId, r.createdBy, iso(r.createdAt)],
      );
      if (rows.length === 1) return { added: true, relation: r };
      const kept = await tx.query<RelationRow>(
        `select tenant_id, subject_id, relation, object_id, created_by, created_at from inst.relations
          where tenant_id = $1 and subject_id = $2 and relation = $3 and object_id = $4`,
        [r.tenantId, r.subjectId, r.relation, r.objectId],
      );
      return { added: false, relation: kept[0] ? relationOf(kept[0]) : r };
    },
    async removeRelation(tenantId, subjectId, relation, objectId) {
      const rows = await tx.query(
        'delete from inst.relations where tenant_id = $1 and subject_id = $2 and relation = $3 and object_id = $4 returning 1',
        [tenantId, subjectId, relation, objectId],
      );
      return rows.length === 1;
    },
    async createServicePrincipal(p) {
      await tx.query(`insert into inst.service_principals (${PRINCIPAL_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [
        p.id,
        p.tenantId,
        p.name,
        p.sponsorId,
        p.status,
        iso(p.createdAt),
        isoOrNull(p.expiresAt),
        iso(p.updatedAt),
        p.revision,
      ]);
    },
    async getServicePrincipal(id) {
      const rows = await tx.query<PrincipalRow>(`select ${PRINCIPAL_COLUMNS} from inst.service_principals where id = $1`, [id]);
      return rows[0] ? principalOf(rows[0]) : null;
    },
    async saveServicePrincipal(p, expected) {
      const rows = await tx.query(
        `update inst.service_principals set name = $2, status = $3, expires_at = $4, updated_at = $5, revision = $6
          where id = $1 and revision = $7 returning id`,
        [p.id, p.name, p.status, isoOrNull(p.expiresAt), iso(p.updatedAt), p.revision, expected],
      );
      return rows.length === 1;
    },
    async issueGrant(g) {
      await tx.query(`insert into inst.grants (${GRANT_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8)`, [
        g.id,
        g.tenantId,
        g.principalId,
        [...g.actions],
        g.issuedBy,
        iso(g.createdAt),
        isoOrNull(g.expiresAt),
        isoOrNull(g.revokedAt),
      ]);
    },
    async grantsOf(principalId) {
      const rows = await tx.query<GrantRow>(`select ${GRANT_COLUMNS} from inst.grants where principal_id = $1 order by created_at, id`, [
        principalId,
      ]);
      return rows.map(grantOf);
    },
    async revokeGrant(id, at) {
      const rows = await tx.query<GrantRow>(
        `update inst.grants set revoked_at = $2 where id = $1 and revoked_at is null returning ${GRANT_COLUMNS}`,
        [id, iso(at)],
      );
      return rows[0] ? grantOf(rows[0]) : null;
    },
  };
}
