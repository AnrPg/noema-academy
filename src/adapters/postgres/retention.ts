/**
 * RetentionStore over cloud/sql/institutions/006_retention.sql (plan M2-RET). It runs in the tenancy transaction, which
 * names the person; row-level security decides what that person reads and writes, and the saga's steps run in the
 * database's own functions. Statements are parameterised.
 */
import {
  EXPORT_PARTS,
  type ErasureContext,
  type ErasureRequest,
  type ErasureStep,
  type ExportPart,
  type RetentionPolicy,
} from '../../contracts/retention.ts';
import type { RetentionStore, StepResult, SubjectRecord } from '../../ports/retention.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface PolicyRow {
  tenant_id: string;
  category: string;
  days: number;
  set_by: string;
  set_at: number | string;
}
const policyOf = (r: PolicyRow): RetentionPolicy => ({
  tenantId: r.tenant_id,
  category: r.category,
  days: r.days,
  setBy: r.set_by,
  setAt: Number(r.set_at),
});

interface ErasureRow {
  id: string;
  tenant_id: string;
  subject_id: string;
  requested_by: string;
  status: ErasureRequest['status'];
  created_at: number | string;
  finished_at: number | string | null;
}
const erasureOf = (r: ErasureRow): ErasureRequest => ({
  id: r.id,
  tenantId: r.tenant_id,
  subjectId: r.subject_id,
  requestedBy: r.requested_by,
  status: r.status,
  createdAt: Number(r.created_at),
  finishedAt: r.finished_at === null ? null : Number(r.finished_at),
});

interface StepRow {
  request_id: string;
  context: ErasureContext;
  erased: Record<string, number>;
  anonymised: Record<string, number>;
  retained: string[];
  at_ms: number | string;
}
const stepOf = (r: StepRow): ErasureStep => ({
  requestId: r.request_id,
  context: r.context,
  erased: r.erased,
  anonymised: r.anonymised,
  retained: r.retained,
  at: Number(r.at_ms),
});

const numbers = (o: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries((o ?? {}) as Record<string, unknown>).map(([k, v]) => [k, Number(v)]));

export function pgRetentionStore(tx: SqlClient): RetentionStore {
  return {
    async policies(tenantId) {
      const rows = await tx.query<PolicyRow>(
        'select tenant_id, category, days, set_by, set_at from inst.retention_policies where tenant_id = $1 order by category',
        [tenantId],
      );
      return rows.map(policyOf);
    },
    async setPolicy(p) {
      await tx.query(
        `insert into inst.retention_policies (tenant_id, category, days, set_by, set_at) values ($1, $2, $3, $4, $5)
         on conflict (tenant_id, category) do update set days = excluded.days, set_by = excluded.set_by, set_at = excluded.set_at`,
        [p.tenantId, p.category, p.days, p.setBy, p.setAt],
      );
    },
    async requestErasure(r) {
      const owner = await tx.query<{ owner: boolean }>('select inst.is_active_owner($1, $2) as owner', [r.tenantId, r.subjectId]);
      if (owner[0]?.owner) return false;
      await tx.query(
        `insert into inst.erasure_requests (id, tenant_id, subject_id, requested_by, status, created_at)
         values ($1, $2, $3, $4, 'requested', $5)`,
        [r.id, r.tenantId, r.subjectId, r.requestedBy, r.createdAt],
      );
      return true;
    },
    async erasure(id) {
      const rows = await tx.query<ErasureRow>(
        `select id, tenant_id, subject_id, requested_by, status, created_at, finished_at
           from inst.erasure_requests where id = $1`,
        [id],
      );
      return rows[0] ? erasureOf(rows[0]) : null;
    },
    async steps(id) {
      const rows = await tx.query<StepRow>(
        `select request_id, context, erased, anonymised, retained, at_ms from inst.erasure_steps
          where request_id = $1 order by at_ms, context`,
        [id],
      );
      return rows.map(stepOf);
    },
    async eraseStep(id, context, at) {
      const rows = await tx.query<{ r: unknown }>('select inst.erase_step($1, $2, $3) as r', [id, context, at]);
      const r = rows[0]?.r as { erased?: unknown; anonymised?: unknown; retained?: unknown } | null | undefined;
      if (!r) return null;
      const out: StepResult = {
        erased: numbers(r.erased),
        anonymised: numbers(r.anonymised),
        retained: Array.isArray(r.retained) ? r.retained.map(String) : [],
      };
      return out;
    },
    async completionEntry(id, correlationId, at) {
      const rows = await tx.query<{ ok: boolean }>('select inst.erasure_audit($1, $2, $3) as ok', [id, correlationId, at]);
      return rows[0]?.ok === true;
    },
    async finishErasure(id, at) {
      const rows = await tx.query<{ ok: boolean }>('select inst.erasure_finish($1, $2) as ok', [id, at]);
      return rows[0]?.ok === true;
    },
    async exportParts(tenantId, subjectId) {
      const rows = await tx.query<{ r: unknown }>('select inst.export_parts($1, $2) as r', [tenantId, subjectId]);
      const r = rows[0]?.r as Record<string, unknown> | null | undefined;
      if (!r) return null;
      const camel = (k: string): string => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
      const out = {} as Record<ExportPart, Record<string, unknown>[]>;
      for (const part of EXPORT_PARTS) {
        const list = Array.isArray(r[part]) ? (r[part] as Record<string, unknown>[]) : [];
        out[part] = list.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), v])));
      }
      return out;
    },
    async subjectRecord(tenantId, subjectId) {
      const rows = await tx.query<{ r: unknown }>('select inst.export_subject($1, $2) as r', [tenantId, subjectId]);
      const r = rows[0]?.r as
        | { membership: { roles: string[]; status: string; since: number | string } | null; relations: SubjectRecord['relations'] }
        | null
        | undefined;
      if (!r) return null;
      return {
        membership: r.membership ? { roles: r.membership.roles, status: r.membership.status, since: Number(r.membership.since) } : null,
        relations: r.relations,
      };
    },
    async sweep(now, limit, categories) {
      // each category's rows through its index, only the categories still to do (031_platform_r2.sql, R2-S1-05)
      const rows = await tx.query<{ r: unknown }>('select inst.retention_sweep_batch($1, $2, $3::text[]) as r', [
        now,
        limit ?? null,
        categories ? [...categories] : null,
      ]);
      return numbers(rows[0]?.r);
    },
  };
}
