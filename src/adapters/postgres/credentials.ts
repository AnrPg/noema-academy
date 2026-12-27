/**
 * CredentialStore over cloud/sql/institutions/066_credentials.sql (plan C1-CRED, docs/adr/104, 105). It runs in the
 * tenancy transaction, which names the person; row-level security decides what that person reads and writes. A
 * credential is updated only in its revocation's columns, and only while it is not revoked; the public answers go
 * through 066's security-definer functions. Statements are parameterised.
 */
import {
  CRED_LIMITS as CL,
  type Achievement,
  type Award,
  type AwardState,
  type CertificateWord,
  type Credential,
  type CredentialFormat,
  type CredentialKind,
  type CredentialLanguage,
  type CriterionResult,
  type Criterion,
  type MicroCredential,
  type MicroSource,
  type OfferState,
  type PublicFacts,
  type RedeemedOffer,
  type RevokeReason,
  type WalletConfiguration,
  type WalletOffer,
  type AwardMode,
} from '../../contracts/credentials.ts';
import type { CredentialStore, IssuerFacts, MicroSweepDue, OfferTaken, PeekedOffer } from '../../ports/credentials.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Ms = number | string;
const n = (v: Ms): number => Number(v);
const nn = (v: Ms | null): number | null => (v === null ? null : Number(v));
const js = (v: unknown): string => JSON.stringify(v);

interface MicroRow {
  id: string;
  tenant_id: string;
  unit_id: string | null;
  name: string;
  description: string;
  source: MicroSource;
  criteria: Criterion[];
  award_mode: AwardMode;
  ects: string | number | null;
  eqf_level: number | null;
  language: CredentialLanguage;
  formats: CredentialFormat[];
  status: 'active' | 'retired';
  updated_by: string;
  updated_at: Ms;
  revision: number;
}
const MICRO =
  'id, tenant_id, unit_id, name, description, source, criteria, award_mode, ects, eqf_level, language, formats, status, updated_by, updated_at, revision';
const microOf = (r: MicroRow): MicroCredential => ({
  id: r.id,
  tenantId: r.tenant_id,
  unitId: r.unit_id,
  name: r.name,
  description: r.description,
  source: r.source,
  criteria: r.criteria,
  awardMode: r.award_mode,
  ects: r.ects === null ? null : Number(r.ects),
  eqfLevel: r.eqf_level,
  language: r.language,
  formats: r.formats,
  status: r.status,
  updatedBy: r.updated_by,
  updatedAt: n(r.updated_at),
  revision: r.revision,
});

interface CredentialRow {
  id: string;
  tenant_id: string;
  unit_id: string | null;
  person_id: string;
  holder_name: string;
  kind: CredentialKind;
  achievement: Achievement;
  language: CredentialLanguage;
  formats: CredentialFormat[];
  status_list: number;
  status_index: number;
  valid_from: Ms;
  valid_until: Ms | null;
  vc: Record<string, unknown>;
  jwt: string;
  edc: Record<string, unknown> | null;
  words: Record<CertificateWord, string> | null;
  pdf_digest: string | null;
  kid: string;
  award_id: string | null;
  issued_by: string;
  issued_at: Ms;
  revoked_at: Ms | null;
  revoked_by: string | null;
  revoke_reason: RevokeReason | null;
  revoke_note: string;
}
const CREDENTIAL =
  'id, tenant_id, unit_id, person_id, holder_name, kind, achievement, language, formats, status_list, status_index, valid_from, ' +
  'valid_until, vc, jwt, edc, words, pdf_digest, kid, award_id, issued_by, issued_at, revoked_at, revoked_by, revoke_reason, revoke_note';
const credentialOf = (r: CredentialRow): Credential => ({
  id: r.id,
  tenantId: r.tenant_id,
  unitId: r.unit_id,
  personId: r.person_id,
  holderName: r.holder_name,
  kind: r.kind,
  achievement: r.achievement,
  language: r.language,
  formats: r.formats,
  statusList: r.status_list,
  statusIndex: r.status_index,
  validFrom: n(r.valid_from),
  validUntil: nn(r.valid_until),
  vc: r.vc,
  jwt: r.jwt,
  edc: r.edc,
  words: r.words,
  pdfDigest: r.pdf_digest,
  kid: r.kid,
  awardId: r.award_id,
  issuedBy: r.issued_by,
  issuedAt: n(r.issued_at),
  revoked:
    r.revoked_at === null || r.revoke_reason === null
      ? null
      : { at: n(r.revoked_at), by: r.revoked_by ?? '', reason: r.revoke_reason, note: r.revoke_note },
});

interface AwardRow {
  id: string;
  tenant_id: string;
  micro_id: string;
  unit_id: string | null;
  person_id: string;
  state: AwardState;
  made_by: 'person' | 'auto';
  results: CriterionResult[];
  credential_id: string | null;
  note: string;
  created_by: string;
  created_at: Ms;
  decided_by: string | null;
  decided_at: Ms | null;
  revision: number;
}
const AWARD =
  'id, tenant_id, micro_id, unit_id, person_id, state, made_by, results, credential_id, note, created_by, created_at, decided_by, decided_at, revision';
const awardOf = (r: AwardRow): Award => ({
  id: r.id,
  tenantId: r.tenant_id,
  microId: r.micro_id,
  unitId: r.unit_id,
  personId: r.person_id,
  state: r.state,
  by: r.made_by,
  results: r.results,
  credentialId: r.credential_id,
  note: r.note,
  createdBy: r.created_by,
  createdAt: n(r.created_at),
  decidedBy: r.decided_by,
  decidedAt: nn(r.decided_at),
  revision: r.revision,
});

interface OfferRow {
  id: string;
  tenant_id: string;
  credential_id: string;
  person_id: string;
  code_hash: string;
  tx_code_hash: string | null;
  configurations: WalletConfiguration[];
  created_by: string;
  created_at: Ms;
  expires_at: Ms;
  state: OfferState;
  token_at: Ms | null;
  issued_at: Ms | null;
  holder: string | null;
  attempts: number;
}
const OFFER =
  'id, tenant_id, credential_id, person_id, code_hash, tx_code_hash, configurations, created_by, created_at, expires_at, state, token_at, issued_at, holder, attempts';
const offerOf = (r: OfferRow): WalletOffer => ({
  id: r.id,
  tenantId: r.tenant_id,
  credentialId: r.credential_id,
  personId: r.person_id,
  codeHash: r.code_hash,
  txCodeHash: r.tx_code_hash,
  configurations: r.configurations,
  createdBy: r.created_by,
  createdAt: n(r.created_at),
  expiresAt: n(r.expires_at),
  state: r.state,
  tokenAt: nn(r.token_at),
  issuedAt: nn(r.issued_at),
  holder: r.holder,
  attempts: r.attempts,
});

const numberFields = (p: Record<string, unknown>): PublicFacts => {
  const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
  return {
    ...(p as unknown as PublicFacts),
    issuedAt: Number(p['issuedAt']),
    validFrom: Number(p['validFrom']),
    validUntil: num(p['validUntil']),
    revokedAt: num(p['revokedAt']),
  };
};

export function pgCredentialStore(tx: SqlClient): CredentialStore {
  return {
    async saveMicro(m, expected) {
      const p = [
        m.id,
        m.tenantId,
        m.unitId,
        m.name,
        m.description,
        js(m.source),
        js(m.criteria),
        m.awardMode,
        m.ects,
        m.eqfLevel,
        m.language,
        [...m.formats],
        m.status,
        m.updatedBy,
        m.updatedAt,
        m.revision,
      ];
      const rows =
        expected === 0
          ? await tx.query(
              `insert into inst.micro_credentials (${MICRO})
                 values ($1, $2, $3, $4, $5, ($6::text)::jsonb, ($7::text)::jsonb, $8, $9, $10, $11, $12, $13, $14, $15, $16)
                 on conflict (id) do nothing returning 1`,
              p,
            )
          : await tx.query(
              `update inst.micro_credentials set unit_id = $3, name = $4, description = $5, source = ($6::text)::jsonb,
                      criteria = ($7::text)::jsonb, award_mode = $8, ects = $9, eqf_level = $10, language = $11, formats = $12,
                      status = $13, updated_by = $14, updated_at = $15, revision = $16
                where id = $1 and tenant_id = $2 and revision = $17 returning 1`,
              [...p, expected],
            );
      return rows.length === 1;
    },
    async micros(tenantId, filter = {}) {
      const rows = await tx.query<MicroRow>(
        `select ${MICRO} from inst.micro_credentials where tenant_id = $1 and ($2::text[] is null or id = any ($2)) order by name, id`,
        [tenantId, filter.ids ? [...filter.ids] : null],
      );
      return rows.map(microOf);
    },
    async issue(c) {
      await tx.query(
        `insert into inst.credentials (id, tenant_id, unit_id, person_id, holder_name, kind, micro_id, course_id, programme_id,
                achievement, language, formats, status_list, status_index, valid_from, valid_until, vc, jwt, edc, words, pdf_digest,
                kid, award_id, issued_by, issued_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, ($10::text)::jsonb, $11, $12, $13, $14, $15, $16, ($17::text)::jsonb, $18,
                   ($19::text)::jsonb, ($20::text)::jsonb, $21, $22, $23, $24, $25)`,
        [
          c.id,
          c.tenantId,
          c.unitId,
          c.personId,
          c.holderName,
          c.kind,
          c.achievement.microId,
          c.achievement.courseId,
          c.achievement.programmeId,
          js(c.achievement),
          c.language,
          [...c.formats],
          c.statusList,
          c.statusIndex,
          c.validFrom,
          c.validUntil,
          js(c.vc),
          c.jwt,
          c.edc === null ? null : js(c.edc),
          c.words === null ? null : js(c.words),
          c.pdfDigest,
          c.kid,
          c.awardId,
          c.issuedBy,
          c.issuedAt,
        ],
      );
    },
    async takePlace(tenantId) {
      const rows = await tx.query<{ p: { list: number; index: number } }>('select inst.cred_take_place($1, $2) as p', [
        tenantId,
        CL.statusListSize,
      ]);
      const p = rows[0]?.p;
      if (!p) throw new Error('cred_take_place: no answer');
      return { list: p.list, index: p.index };
    },
    async learnerClasses(tenantId, personIds) {
      if (!personIds.length) return new Map();
      const rows = await tx.query<{ c: Record<string, string[]> }>('select inst.cred_learner_classes($1, $2) as c', [
        tenantId,
        [...new Set(personIds)],
      ]);
      return new Map(Object.entries(rows[0]?.c ?? {}));
    },
    async credentials(tenantId, filter) {
      const rows = await tx.query<CredentialRow>(
        `select ${CREDENTIAL} from inst.credentials
          where tenant_id = $1 and ($2::text is null or person_id = $2) and ($3::text[] is null or id = any ($3))
            and ($4::text is null or micro_id = $4)
          order by issued_at desc, id desc limit $5`,
        [tenantId, filter.personId ?? null, filter.ids ? [...filter.ids] : null, filter.microId ?? null, filter.limit ?? 1000],
      );
      return rows.map(credentialOf);
    },
    async mine() {
      const rows = await tx.query<CredentialRow>(
        `select ${CREDENTIAL} from inst.credentials where person_id = inst.current_person() order by issued_at desc, id desc`,
      );
      return rows.map(credentialOf);
    },
    async revoke(tenantId, id, r) {
      const rows = await tx.query(
        `update inst.credentials set revoked_at = $3, revoked_by = $4, revoke_reason = $5, revoke_note = $6
          where tenant_id = $1 and id = $2 and revoked_at is null returning 1`,
        [tenantId, id, r.at, r.by, r.reason, r.note],
      );
      return rows.length === 1;
    },
    async saveAward(a, expected) {
      const p = [
        a.id,
        a.tenantId,
        a.microId,
        a.personId,
        a.state,
        a.by,
        js(a.results),
        a.credentialId,
        a.note,
        a.createdBy,
        a.createdAt,
        a.decidedBy,
        a.decidedAt,
        a.revision,
      ];
      if (expected === 0) {
        const rows = await tx.query(
          `insert into inst.credential_awards (id, tenant_id, micro_id, person_id, state, made_by, results, credential_id, note,
                  created_by, created_at, decided_by, decided_at, revision)
             values ($1, $2, $3, $4, $5, $6, ($7::text)::jsonb, $8, $9, $10, $11, $12, $13, $14) on conflict do nothing returning 1`,
          p,
        );
        return rows.length === 1;
      }
      if (a.state !== 'declined') {
        const open = await tx.query(
          `select 1 from inst.credential_awards
            where tenant_id = $1 and micro_id = $2 and person_id = $3 and id <> $4 and state in ('held', 'issued')`,
          [a.tenantId, a.microId, a.personId, a.id],
        );
        if (open.length) return false;
      }
      const rows = await tx.query(
        `update inst.credential_awards set state = $5, made_by = $6, results = ($7::text)::jsonb, credential_id = $8, note = $9,
                decided_by = $10, decided_at = $11, revision = $12
          where id = $1 and tenant_id = $2 and micro_id = $3 and person_id = $4 and revision = $13 returning 1`,
        [...p.slice(0, 9), a.decidedBy, a.decidedAt, a.revision, expected],
      );
      return rows.length === 1;
    },
    async microCounts(tenantId, microIds) {
      const rows = await tx.query<{ micro_id: string; issued: Ms; held: Ms }>(
        `select m.id as micro_id,
                (select count(*) from inst.credentials c where c.tenant_id = m.tenant_id and c.micro_id = m.id) as issued,
                (select count(*) from inst.credential_awards a where a.tenant_id = m.tenant_id and a.micro_id = m.id and a.state = 'held') as held
           from inst.micro_credentials m where m.tenant_id = $1 and m.id = any ($2) order by m.id`,
        [tenantId, [...microIds]],
      );
      return rows.map(r => ({ microId: r.micro_id, issued: n(r.issued), held: n(r.held) }));
    },
    async awards(tenantId, filter) {
      const rows = await tx.query<AwardRow>(
        `select ${AWARD} from inst.credential_awards
          where tenant_id = $1 and ($2::text is null or micro_id = $2) and ($3::text is null or person_id = $3)
            and ($4::text[] is null or id = any ($4))
          order by created_at desc, id desc`,
        [tenantId, filter.microId ?? null, filter.personId ?? null, filter.ids ? [...filter.ids] : null],
      );
      return rows.map(awardOf);
    },
    async addOffer(o) {
      await tx.query(
        `insert into inst.credential_offers (${OFFER})
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          o.id,
          o.tenantId,
          o.credentialId,
          o.personId,
          o.codeHash,
          o.txCodeHash,
          [...o.configurations],
          o.createdBy,
          o.createdAt,
          o.expiresAt,
          o.state,
          o.tokenAt,
          o.issuedAt,
          o.holder,
          o.attempts,
        ],
      );
    },
    async offers(tenantId, filter) {
      const rows = await tx.query<OfferRow>(
        `select ${OFFER} from inst.credential_offers
          where tenant_id = $1 and ($2::text is null or credential_id = $2) and ($3::text[] is null or id = any ($3))
          order by created_at desc, id desc`,
        [tenantId, filter.credentialId ?? null, filter.ids ? [...filter.ids] : null],
      );
      return rows.map(offerOf);
    },

    async publicFacts(id) {
      const rows = await tx.query<{ p: Record<string, unknown> | null }>('select inst.cred_public($1) as p', [id]);
      const p = rows[0]?.p ?? null;
      return p ? numberFields(p) : null;
    },
    async issuer(tenantId) {
      const rows = await tx.query<{ p: IssuerFacts | null }>('select inst.cred_issuer($1) as p', [tenantId]);
      return rows[0]?.p ?? null;
    },
    async revokedIndexes(tenantId, list) {
      const rows = await tx.query<{ r: number[] | null }>('select inst.cred_revoked($1, $2) as r', [tenantId, list]);
      return rows[0]?.r ?? null;
    },
    async peekOffer(codeHash, now) {
      const rows = await tx.query<{ r: (Omit<PeekedOffer, 'expiresAt'> & { expiresAt: Ms }) | null }>(
        'select inst.cred_offer_peek($1, $2) as r',
        [codeHash, now],
      );
      const r = rows[0]?.r ?? null;
      return r ? { ...r, expiresAt: n(r.expiresAt) } : null;
    },
    async takeOffer(tenantId, codeHash, txCodeHash, now, maxAttempts) {
      const rows = await tx.query<{ r: OfferTaken }>('select inst.cred_offer_take($1, $2, $3, $4, $5) as r', [
        tenantId,
        codeHash,
        txCodeHash,
        now,
        maxAttempts,
      ]);
      return rows[0]?.r ?? { ok: false, reason: 'invalid' };
    },
    async redeemOffer(offerId, holder, now, tokenTtlMs) {
      const rows = await tx.query<{ r: RedeemedOffer | null }>('select inst.cred_offer_redeem($1, $2, $3, $4) as r', [
        offerId,
        holder,
        now,
        tokenTtlMs,
      ]);
      return rows[0]?.r ?? null;
    },
  };
}

/** The worker's micro-credentials awarded automatically (inst.cred_sweep_claim, inst.cred_sweep_micros; S1-05). */
export function pgMicroSweepDue(db: SqlClient): MicroSweepDue {
  type Row = { tenant_id: string; micro_id: string; updated_by: string };
  const of = (r: Row) => ({ tenantId: r.tenant_id, microId: r.micro_id, updatedBy: r.updated_by });
  return {
    async claim(now, every, limit) {
      return (
        await db.query<Row>('select tenant_id, micro_id, updated_by from inst.cred_sweep_claim($1, $2, $3)', [now, every, limit])
      ).map(of);
    },
    async micros(tenantId) {
      return (await db.query<Row>('select tenant_id, micro_id, updated_by from inst.cred_sweep_micros($1)', [tenantId])).map(of);
    },
  };
}
