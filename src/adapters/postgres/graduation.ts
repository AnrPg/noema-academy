/**
 * GraduationStore over cloud/sql/institutions/064_graduation.sql (plan U1-GRAD, docs/adr/101, 102). It runs in the
 * tenancy transaction, which names the person; row-level security decides what that person reads and writes; no update
 * or delete is granted on versions, and a transcript is updated only in its revocation's columns, once. Statements are
 * parameterised.
 */
import type { RevokeReason } from '../../contracts/credentials.ts';
import type {
  GradRule,
  RuleNode,
  RuleVersion,
  Scenario,
  Transcript,
  TranscriptSnapshot,
  WhatIfChanges,
} from '../../contracts/graduation.ts';
import type { GraduationStore } from '../../ports/graduation.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Ms = number | string;
const n = (v: Ms): number => Number(v);

interface RuleRow {
  id: string;
  tenant_id: string;
  programme_id: string;
  unit_id: string | null;
  name: string;
  draft: RuleNode;
  updated_by: string;
  updated_at: Ms;
  revision: number;
}
const RULE = 'id, tenant_id, programme_id, unit_id, name, draft, updated_by, updated_at, revision';
const ruleOf = (r: RuleRow): GradRule => ({
  id: r.id,
  tenantId: r.tenant_id,
  programmeId: r.programme_id,
  unitId: r.unit_id,
  name: r.name,
  draft: r.draft,
  updatedBy: r.updated_by,
  updatedAt: n(r.updated_at),
  revision: r.revision,
});

interface VersionRow {
  tenant_id: string;
  rule_id: string;
  unit_id: string | null;
  version: number;
  intake_year: number;
  evaluator: number;
  tree: RuleNode;
  digest: string;
  note: string;
  published_by: string;
  published_at: Ms;
}
const VERSION = 'tenant_id, rule_id, unit_id, version, intake_year, evaluator, tree, digest, note, published_by, published_at';
const versionOf = (r: VersionRow): RuleVersion => ({
  tenantId: r.tenant_id,
  ruleId: r.rule_id,
  unitId: r.unit_id,
  version: r.version,
  intakeYear: r.intake_year,
  evaluator: r.evaluator,
  tree: r.tree,
  digest: r.digest,
  note: r.note,
  publishedBy: r.published_by,
  publishedAt: n(r.published_at),
});

interface ScenarioRow {
  id: string;
  tenant_id: string;
  person_id: string;
  name: string;
  changes: WhatIfChanges;
  updated_by: string;
  updated_at: Ms;
  revision: number;
}
const SCENARIO = 'id, tenant_id, person_id, name, changes, updated_by, updated_at, revision';
const scenarioOf = (r: ScenarioRow): Scenario => ({
  id: r.id,
  tenantId: r.tenant_id,
  personId: r.person_id,
  name: r.name,
  changes: r.changes,
  updatedBy: r.updated_by,
  updatedAt: n(r.updated_at),
  revision: r.revision,
});

interface TranscriptRow {
  id: string;
  tenant_id: string;
  person_id: string;
  programme_id: string;
  unit_id: string | null;
  snapshot: TranscriptSnapshot;
  digest: string;
  sig_kid: string;
  sig_value: string;
  pdf_digest: string;
  issued_by: string;
  issued_at: Ms;
  status_list: number;
  status_index: number;
  revoked_at: Ms | null;
  revoked_by: string | null;
  revoke_reason: RevokeReason | null;
  revoke_note: string;
  superseded_by: string | null;
}
const TRANSCRIPT =
  'id, tenant_id, person_id, programme_id, unit_id, snapshot, digest, sig_kid, sig_value, pdf_digest, issued_by, issued_at, ' +
  'status_list, status_index, revoked_at, revoked_by, revoke_reason, revoke_note, superseded_by';
const transcriptOf = (r: TranscriptRow): Transcript => ({
  id: r.id,
  tenantId: r.tenant_id,
  personId: r.person_id,
  programmeId: r.programme_id,
  unitId: r.unit_id,
  snapshot: r.snapshot,
  digest: r.digest,
  signature: { alg: 'EdDSA', kid: r.sig_kid, value: r.sig_value },
  pdfDigest: r.pdf_digest,
  issuedBy: r.issued_by,
  issuedAt: n(r.issued_at),
  status: { list: r.status_list, index: r.status_index },
  revoked:
    r.revoked_at !== null && r.revoke_reason !== null
      ? { at: n(r.revoked_at), by: r.revoked_by ?? '', reason: r.revoke_reason, note: r.revoke_note }
      : null,
  supersededBy: r.superseded_by,
});

export function pgGraduationStore(tx: SqlClient): GraduationStore {
  return {
    async saveRule(r, expected) {
      const taken = await tx.query('select 1 from inst.grad_rules where tenant_id = $1 and programme_id = $2 and id <> $3', [
        r.tenantId,
        r.programmeId,
        r.id,
      ]);
      if (taken.length) return 'programme_taken';
      const args = [r.id, r.tenantId, r.programmeId, r.name, JSON.stringify(r.draft), r.updatedBy, r.updatedAt, r.revision];
      const rows =
        expected === 0
          ? await tx.query(
              `insert into inst.grad_rules (id, tenant_id, programme_id, name, draft, updated_by, updated_at, revision)
                 values ($1, $2, $3, $4, ($5::text)::jsonb, $6, $7, $8) on conflict (id) do nothing returning 1`,
              args,
            )
          : await tx.query(
              `update inst.grad_rules set programme_id = $3, name = $4, draft = ($5::text)::jsonb, updated_by = $6, updated_at = $7, revision = $8
                  where id = $1 and tenant_id = $2 and revision = $9 returning 1`,
              [...args, expected],
            );
      return rows.length === 1 ? 'ok' : 'stale';
    },
    async rules(tenantId, filter = {}) {
      const rows = await tx.query<RuleRow>(
        `select ${RULE} from inst.grad_rules
          where tenant_id = $1 and ($2::text[] is null or id = any ($2)) and ($3::text[] is null or programme_id = any ($3))
          order by name, id limit 1000`,
        [tenantId, filter.ids ? [...filter.ids] : null, filter.programmeIds ? [...filter.programmeIds] : null],
      );
      return rows.map(ruleOf);
    },
    async publish(v) {
      const rows = await tx.query(
        `insert into inst.grad_rule_versions (tenant_id, rule_id, version, intake_year, evaluator, tree, digest, note, published_by, published_at)
         values ($1, $2, $3, $4, $5, ($6::text)::jsonb, $7, $8, $9, $10) on conflict do nothing returning 1`,
        [
          v.tenantId,
          v.ruleId,
          v.version,
          v.intakeYear,
          v.evaluator,
          JSON.stringify(v.tree),
          v.digest,
          v.note,
          v.publishedBy,
          v.publishedAt,
        ],
      );
      return rows.length === 1 ? 'ok' : 'taken';
    },
    async versions(tenantId, ruleIds) {
      if (!ruleIds.length) return [];
      const rows = await tx.query<VersionRow>(
        `select ${VERSION} from inst.grad_rule_versions where tenant_id = $1 and rule_id = any ($2) order by rule_id, version`,
        [tenantId, [...ruleIds]],
      );
      return rows.map(versionOf);
    },
    async saveScenario(s, expected) {
      const args = [s.id, s.tenantId, s.personId, s.name, JSON.stringify(s.changes), s.updatedBy, s.updatedAt, s.revision];
      const rows =
        expected === 0
          ? await tx.query(
              `insert into inst.what_if_scenarios (${SCENARIO}) values ($1, $2, $3, $4, ($5::text)::jsonb, $6, $7, $8) on conflict (id) do nothing returning 1`,
              args,
            )
          : await tx.query(
              `update inst.what_if_scenarios set name = $4, changes = ($5::text)::jsonb, updated_by = $6, updated_at = $7, revision = $8
                where id = $1 and tenant_id = $2 and person_id = $3 and revision = $9 returning 1`,
              [...args, expected],
            );
      return rows.length === 1;
    },
    async deleteScenario(tenantId, id, expected) {
      const rows = await tx.query('delete from inst.what_if_scenarios where id = $1 and tenant_id = $2 and revision = $3 returning 1', [
        id,
        tenantId,
        expected,
      ]);
      return rows.length === 1;
    },
    async scenarios(tenantId, personId) {
      const rows = await tx.query<ScenarioRow>(
        `select ${SCENARIO} from inst.what_if_scenarios where tenant_id = $1 and person_id = $2 order by updated_at desc, id limit 100`,
        [tenantId, personId],
      );
      return rows.map(scenarioOf);
    },
    async issue(t) {
      await tx.query(
        `insert into inst.transcripts (id, tenant_id, person_id, programme_id, snapshot, digest, sig_alg, sig_kid, sig_value, pdf_digest,
                issued_by, issued_at, status_list, status_index)
         values ($1, $2, $3, $4, ($5::text)::jsonb, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          t.id,
          t.tenantId,
          t.personId,
          t.programmeId,
          JSON.stringify(t.snapshot),
          t.digest,
          t.signature.alg,
          t.signature.kid,
          t.signature.value,
          t.pdfDigest,
          t.issuedBy,
          t.issuedAt,
          t.status.list,
          t.status.index,
        ],
      );
    },
    async revokeTranscript(tenantId, id, r, supersededBy) {
      const rows = await tx.query(
        `update inst.transcripts set revoked_at = $3, revoked_by = $4, revoke_reason = $5, revoke_note = $6, superseded_by = $7
          where tenant_id = $1 and id = $2 and revoked_at is null returning 1`,
        [tenantId, id, r.at, r.by, r.reason, r.note, supersededBy],
      );
      return rows.length === 1;
    },
    async transcripts(tenantId, filter) {
      const rows = await tx.query<TranscriptRow>(
        `select ${TRANSCRIPT} from inst.transcripts
          where tenant_id = $1 and ($2::text is null or person_id = $2) and ($3::text[] is null or id = any ($3))
            and ($4::text is null or programme_id = $4) and snapshot <> '{}'::jsonb
          order by issued_at desc, id desc limit 1000`,
        [tenantId, filter.personId ?? null, filter.ids ? [...filter.ids] : null, filter.programmeId ?? null],
      );
      return rows.map(transcriptOf);
    },
    async mineTranscripts() {
      const rows = await tx.query<TranscriptRow>(
        `select ${TRANSCRIPT} from inst.transcripts
          where person_id = inst.current_person() and snapshot <> '{}'::jsonb
          order by issued_at desc, id desc limit 1000`,
      );
      return rows.map(transcriptOf);
    },
  };
}
