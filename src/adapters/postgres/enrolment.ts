/**
 * EnrolmentStore over cloud/sql/institutions/007_enrolment.sql (plan E1-INV). It runs in the tenancy transaction, which
 * names the person; row-level security decides what that person reads and writes, and acceptance runs in
 * inst.accept_invitation. Statements are parameterised.
 */
import type { Enrolment, Invitation } from '../../contracts/enrolment.ts';
import type { AcceptResult, EnrolmentStore, InvitationPreview } from '../../ports/enrolment.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface InvitationRow {
  id: string;
  tenant_id: string;
  code: string;
  role: Invitation['role'];
  class_id: string | null;
  max_uses: number;
  uses: number;
  expires_at: number | string | null;
  status: Invitation['status'];
  created_by: string;
  created_at: number | string;
  revoked_by: string | null;
  revoked_at: number | string | null;
}
const num = (v: number | string | null): number | null => (v === null ? null : Number(v));
const invitationOf = (r: InvitationRow): Invitation => ({
  id: r.id,
  tenantId: r.tenant_id,
  code: r.code,
  role: r.role,
  classId: r.class_id,
  maxUses: r.max_uses,
  uses: r.uses,
  expiresAt: num(r.expires_at),
  status: r.status,
  createdBy: r.created_by,
  createdAt: Number(r.created_at),
  revokedBy: r.revoked_by,
  revokedAt: num(r.revoked_at),
});
const COLUMNS = 'id, tenant_id, code, role, class_id, max_uses, uses, expires_at, status, created_by, created_at, revoked_by, revoked_at';

interface EnrolmentRow {
  id: string;
  tenant_id: string;
  person_id: string;
  invitation_id: string;
  role: Enrolment['role'];
  class_id: string | null;
  from_ms: number | string;
  until_ms: number | string | null;
}
const enrolmentOf = (r: EnrolmentRow): Enrolment => ({
  id: r.id,
  tenantId: r.tenant_id,
  personId: r.person_id,
  invitationId: r.invitation_id,
  role: r.role,
  classId: r.class_id,
  from: Number(r.from_ms),
  until: num(r.until_ms),
});

export function pgEnrolmentStore(tx: SqlClient): EnrolmentStore {
  return {
    async createInvitation(i) {
      const rows = await tx.query<{ id: string }>(
        `insert into inst.invitations (id, tenant_id, code, role, class_id, max_uses, expires_at, status, created_by, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9) on conflict (code) do nothing returning id`,
        [i.id, i.tenantId, i.code, i.role, i.classId, i.maxUses, i.expiresAt, i.createdBy, i.createdAt],
      );
      return rows.length === 1;
    },
    async invitation(id) {
      const rows = await tx.query<InvitationRow>(`select ${COLUMNS} from inst.invitations where id = $1`, [id]);
      return rows[0] ? invitationOf(rows[0]) : null;
    },
    async invitations(tenantId) {
      const rows = await tx.query<InvitationRow>(
        `select ${COLUMNS} from inst.invitations where tenant_id = $1 order by created_at desc, id desc limit 500`,
        [tenantId],
      );
      return rows.map(invitationOf);
    },
    async revoke(id, at) {
      const rows = await tx.query<{ id: string }>(
        `update inst.invitations set status = 'revoked', revoked_by = inst.current_person(), revoked_at = $2
          where id = $1 and status = 'active' returning id`,
        [id, at],
      );
      return rows.length === 1;
    },
    async preview(code, now) {
      const rows = await tx.query<{ p: unknown }>('select inst.invitation_preview($1, $2) as p', [code, now]);
      const p = rows[0]?.p as (Omit<InvitationPreview, 'expiresAt'> & { expiresAt: number | string | null }) | null | undefined;
      return p ? { ...p, expiresAt: num(p.expiresAt) } : null;
    },
    async accept(code, enrolmentId, at) {
      const rows = await tx.query<{ r: unknown }>('select inst.accept_invitation($1, $2, $3) as r', [code, enrolmentId, at]);
      return (rows[0]?.r ?? { status: 'not_found' }) as AcceptResult;
    },
    async enrolment(id) {
      const rows = await tx.query<EnrolmentRow>(
        'select id, tenant_id, person_id, invitation_id, role, class_id, from_ms, until_ms from inst.enrolments where id = $1',
        [id],
      );
      return rows[0] ? enrolmentOf(rows[0]) : null;
    },
    async myEnrolments(tenantId) {
      const rows = await tx.query<EnrolmentRow>(
        `select id, tenant_id, person_id, invitation_id, role, class_id, from_ms, until_ms from inst.enrolments
          where tenant_id = $1 and person_id = inst.current_person() order by from_ms, id`,
        [tenantId],
      );
      return rows.map(enrolmentOf);
    },
  };
}
