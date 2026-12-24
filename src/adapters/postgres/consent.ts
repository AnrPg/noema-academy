/**
 * ConsentStore over cloud/sql/institutions/005_consent.sql (plan I1-CONS). It runs in the tenancy transaction, which
 * names the person; row-level security decides what that person reads and writes. Statements are parameterised.
 */
import type { Consent, DpaSignature, GuardianRequest, UnderAge } from '../../contracts/consent.ts';
import type { ConsentStore } from '../../ports/consent.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface ConsentRow {
  id: string;
  tenant_id: string;
  subject_id: string;
  purpose: Consent['purpose'];
  text_version: string;
  basis: Consent['basis'];
  given_by: string;
  status: Consent['status'];
  given_at: number | string;
  withdrawn_by: string | null;
  withdrawn_at: number | string | null;
}
const consentOf = (r: ConsentRow): Consent => ({
  id: r.id,
  tenantId: r.tenant_id,
  subjectId: r.subject_id,
  purpose: r.purpose,
  textVersion: r.text_version,
  basis: r.basis,
  givenBy: r.given_by,
  status: r.status,
  givenAt: Number(r.given_at),
  withdrawnBy: r.withdrawn_by,
  withdrawnAt: r.withdrawn_at === null ? null : Number(r.withdrawn_at),
});
const CONSENT_COLUMNS = 'id, tenant_id, subject_id, purpose, text_version, basis, given_by, status, given_at, withdrawn_by, withdrawn_at';

interface UnderAgeRow {
  tenant_id: string;
  person_id: string;
  adult_on: string | null;
  marked_by: string;
  marked_at: number | string;
}
const underAgeOf = (r: UnderAgeRow): UnderAge => ({
  tenantId: r.tenant_id,
  personId: r.person_id,
  adultOn: r.adult_on,
  markedBy: r.marked_by,
  markedAt: Number(r.marked_at),
});

interface RequestRow {
  id: string;
  tenant_id: string;
  subject_id: string;
  guardian_id: string;
  purposes: GuardianRequest['purposes'];
  requested_by: string;
  requested_at: number | string;
}
const requestOf = (r: RequestRow): GuardianRequest => ({
  id: r.id,
  tenantId: r.tenant_id,
  subjectId: r.subject_id,
  guardianId: r.guardian_id,
  purposes: r.purposes,
  requestedBy: r.requested_by,
  requestedAt: Number(r.requested_at),
});

interface DpaRow {
  tenant_id: string;
  text_version: string;
  signed_by: string;
  signer_name: string;
  signer_role: string;
  signed_at: number | string;
  text_sha256: string | null;
}
const dpaOf = (r: DpaRow): DpaSignature => ({
  tenantId: r.tenant_id,
  textVersion: r.text_version,
  signedBy: r.signed_by,
  signerName: r.signer_name,
  signerRole: r.signer_role,
  signedAt: Number(r.signed_at),
  ...(r.text_sha256 ? { textSha256: r.text_sha256 } : {}),
});

export function pgConsentStore(tx: SqlClient): ConsentStore {
  return {
    async record(c) {
      await tx.query(`insert into inst.consents (${CONSENT_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`, [
        c.id,
        c.tenantId,
        c.subjectId,
        c.purpose,
        c.textVersion,
        c.basis,
        c.givenBy,
        c.status,
        c.givenAt,
        c.withdrawnBy,
        c.withdrawnAt,
      ]);
    },
    async withdraw(tenantId, subjectId, purpose, at) {
      const rows = await tx.query<ConsentRow>(
        `update inst.consents set status = 'withdrawn', withdrawn_by = inst.current_person(), withdrawn_at = $4
          where tenant_id = $1 and subject_id = $2 and purpose = $3 and status = 'given' returning ${CONSENT_COLUMNS}`,
        [tenantId, subjectId, purpose, at],
      );
      return rows.map(consentOf);
    },
    async list(tenantId, subjectId) {
      const rows = await tx.query<ConsentRow>(
        `select ${CONSENT_COLUMNS} from inst.consents where tenant_id = $1 and subject_id = $2 order by given_at, id`,
        [tenantId, subjectId],
      );
      return rows.map(consentOf);
    },
    async allows(tenantId, subjectId, purpose) {
      const rows = await tx.query<{ ok: boolean }>('select inst.consent_in_force($1, $2, $3) as ok', [tenantId, subjectId, purpose]);
      return rows[0]?.ok === true;
    },
    async markUnderAge(u) {
      await tx.query(
        `insert into inst.under_age (tenant_id, person_id, adult_on, marked_by, marked_at) values ($1, $2, $3, $4, $5)
           on conflict (tenant_id, person_id) do update set adult_on = excluded.adult_on, marked_by = excluded.marked_by,
             marked_at = excluded.marked_at`,
        [u.tenantId, u.personId, u.adultOn, u.markedBy, u.markedAt],
      );
    },
    async underAge(tenantId, personId) {
      const rows = await tx.query<UnderAgeRow>(
        `select tenant_id, person_id, to_char(adult_on, 'YYYY-MM-DD') as adult_on, marked_by, marked_at
           from inst.under_age where tenant_id = $1 and person_id = $2`,
        [tenantId, personId],
      );
      return rows[0] ? underAgeOf(rows[0]) : null;
    },
    async request(r) {
      await tx.query(
        `insert into inst.guardian_requests (id, tenant_id, subject_id, guardian_id, purposes, requested_by, requested_at)
           values ($1, $2, $3, $4, $5, $6, $7)`,
        [r.id, r.tenantId, r.subjectId, r.guardianId, [...r.purposes], r.requestedBy, r.requestedAt],
      );
    },
    async requests(tenantId, subjectId) {
      const rows = await tx.query<RequestRow>(
        `select id, tenant_id, subject_id, guardian_id, purposes, requested_by, requested_at from inst.guardian_requests
          where tenant_id = $1 and subject_id = $2 order by requested_at, id`,
        [tenantId, subjectId],
      );
      return rows.map(requestOf);
    },
    async signDpa(s) {
      const rows = await tx.query(
        `insert into inst.dpa_signatures (tenant_id, text_version, signed_by, signer_name, signer_role, signed_at, text_sha256)
           values ($1, $2, $3, $4, $5, $6, $7) on conflict (tenant_id, text_version) do nothing returning 1`,
        [s.tenantId, s.textVersion, s.signedBy, s.signerName, s.signerRole, s.signedAt, s.textSha256 ?? null],
      );
      return rows.length === 1;
    },
    async dpa(tenantId) {
      const rows = await tx.query<DpaRow>(
        `select tenant_id, text_version, signed_by, signer_name, signer_role, signed_at, text_sha256 from inst.dpa_signatures
          where tenant_id = $1 order by signed_at desc, text_version desc limit 1`,
        [tenantId],
      );
      return rows[0] ? dpaOf(rows[0]) : null;
    },
  };
}
