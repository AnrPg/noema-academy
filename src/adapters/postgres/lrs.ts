/**
 * LrsStore and LrsQueue over cloud/sql/institutions/060_lrs_wellbeing.sql (plan S1-LRS, docs/adr/097). The store runs in
 * the tenancy transaction (row-level security names the person; the sealed credentials and pseudonym key are written,
 * never selected: the API's role may not read those columns). The queue is the worker's: the security-definer functions
 * inst.lrs_enqueue, lrs_claim and lrs_finish (which refuse inside a person's unit of work). Statements are parameterised;
 * JSON travels as text cast to jsonb.
 */
import type {
  LrsActor,
  LrsBasis,
  LrsBatch,
  LrsConfig,
  LrsExportFact,
  LrsKind,
  LrsObject,
  LrsStatement,
  LrsStatementStatus,
  LrsStatus,
  XapiVersion,
} from '../../contracts/lrs.ts';
import type { LrsQueue, LrsStore } from '../../ports/lrs.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));

interface ConfigRow {
  tenant_id: string;
  endpoint: string;
  version: XapiVersion;
  actor: LrsActor;
  home_page: string;
  kinds: LrsKind[];
  basis: LrsBasis;
  status: LrsStatus;
  key_hint: string;
  created_by: string;
  created_at: Num;
  updated_by: string;
  updated_at: Num;
  revision: Num;
  last_sent_at: Num | null;
  last_error: string | null;
  last_error_at: Num | null;
}
const CONFIG =
  'tenant_id, endpoint, version, actor, home_page, kinds, basis, status, key_hint, created_by, created_at, updated_by, updated_at, revision, last_sent_at, last_error, last_error_at';
const configOf = (r: ConfigRow): LrsConfig =>
  Object.freeze({
    tenantId: r.tenant_id,
    endpoint: r.endpoint,
    version: r.version,
    actor: r.actor,
    homePage: r.home_page,
    kinds: Object.freeze([...r.kinds]),
    basis: r.basis,
    status: r.status,
    keyHint: r.key_hint,
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
    lastSentAt: num(r.last_sent_at),
    lastError: r.last_error,
    lastErrorAt: num(r.last_error_at),
  });

interface StatementRow {
  id: string;
  tenant_id: string;
  event_id: string;
  learner_id: string;
  class_id: string | null;
  kind: LrsKind;
  object: LrsObject;
  object_id: string;
  score: Num | null;
  occurred_at: Num;
  status: LrsStatementStatus;
  attempts: Num;
  due_at: Num;
  sent_at: Num | null;
  last_status: Num | null;
  last_error: string | null;
  created_at: Num;
}
const STATEMENT =
  'id, tenant_id, event_id, learner_id, class_id, kind, object, object_id, score, occurred_at, status, attempts, due_at, sent_at, last_status, last_error, created_at';
const statementOfRow = (r: StatementRow): LrsStatement =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    eventId: r.event_id,
    learnerId: r.learner_id,
    classId: r.class_id,
    kind: r.kind,
    object: r.object,
    objectId: r.object_id,
    score: num(r.score),
    occurredAt: Number(r.occurred_at),
    status: r.status,
    attempts: Number(r.attempts),
    dueAt: Number(r.due_at),
    sentAt: num(r.sent_at),
    lastStatus: num(r.last_status),
    lastError: r.last_error,
    createdAt: Number(r.created_at),
  });

export function pgLrsStore(tx: SqlClient): LrsStore {
  return {
    async config(tenantId) {
      const rows = await tx.query<ConfigRow>(`select ${CONFIG} from inst.lrs_configs where tenant_id = $1`, [tenantId]);
      return rows[0] ? configOf(rows[0]) : null;
    },
    async saveConfig(c, secrets, expected) {
      if (expected === 0) {
        if (secrets.credentials === null || secrets.pseudonymKey === null) throw new Error('a new LRS needs both secrets');
        const rows = await tx.query<{ n: Num }>(
          `with made as (
             insert into inst.lrs_configs (tenant_id, endpoint, version, actor, home_page, kinds, basis, status, key_hint, credentials,
                                           pseudonym_key, created_by, created_at, updated_by, updated_at, revision)
             values ($1, $2, $3, $4, $5, $6::text[], $7, $8, $9, $10, $11, $12, $13, $14, $15, 1)
             on conflict (tenant_id) do nothing returning 1)
           select count(*) as n from made`,
          [
            c.tenantId,
            c.endpoint,
            c.version,
            c.actor,
            c.homePage,
            [...c.kinds],
            c.basis,
            c.status,
            c.keyHint,
            secrets.credentials,
            secrets.pseudonymKey,
            c.createdBy,
            c.createdAt,
            c.updatedBy,
            c.updatedAt,
          ],
        );
        return Number(rows[0]?.n ?? 0) === 1;
      }
      // a secret not given stays as it is (the API's role may write the columns, never read them)
      const sets = [
        'endpoint = $3',
        'version = $4',
        'actor = $5',
        'home_page = $6',
        'kinds = $7::text[]',
        'basis = $8',
        'status = $9',
        'key_hint = $10',
        'updated_by = $11',
        'updated_at = $12',
        'last_error = $13',
        'last_error_at = $14',
        'revision = revision + 1',
      ];
      const params: unknown[] = [
        c.tenantId,
        expected,
        c.endpoint,
        c.version,
        c.actor,
        c.homePage,
        [...c.kinds],
        c.basis,
        c.status,
        c.keyHint,
        c.updatedBy,
        c.updatedAt,
        c.lastError,
        c.lastErrorAt,
      ];
      if (secrets.credentials !== null) {
        params.push(secrets.credentials);
        sets.push(`credentials = $${String(params.length)}`);
      }
      if (secrets.pseudonymKey !== null) {
        params.push(secrets.pseudonymKey);
        sets.push(`pseudonym_key = $${String(params.length)}`);
      }
      const rows = await tx.query<{ n: Num }>(
        `with changed as (update inst.lrs_configs set ${sets.join(', ')} where tenant_id = $1 and revision = $2 returning 1)
         select count(*) as n from changed`,
        params,
      );
      return Number(rows[0]?.n ?? 0) === 1;
    },
    async removeConfig(tenantId) {
      const gone = await tx.query<{ n: Num }>(
        'with gone as (delete from inst.lrs_configs where tenant_id = $1 returning 1) select count(*) as n from gone',
        [tenantId],
      );
      if (Number(gone[0]?.n ?? 0) !== 1) return null;
      const rows = await tx.query<{ n: Num }>(
        `with cancelled as (update inst.lrs_statements set status = 'cancelled', claimed_at = null
                             where tenant_id = $1 and status in ('pending', 'sending') returning 1)
         select count(*) as n from cancelled`,
        [tenantId],
      );
      return Number(rows[0]?.n ?? 0);
    },
    async statements(tenantId, o) {
      const rows = await tx.query<StatementRow>(
        `select ${STATEMENT} from inst.lrs_statements where tenant_id = $1 and ($2::text is null or status = $2)
          order by created_at desc, id limit $3`,
        [tenantId, o.status ?? null, o.limit],
      );
      return rows.map(statementOfRow);
    },
    async counts(tenantId, since) {
      const rows = await tx.query<{ pending: Num; sent: Num; failed: Num; cancelled: Num }>(
        `select count(*) filter (where status in ('pending', 'sending')) as pending,
                count(*) filter (where status = 'sent' and created_at >= $2) as sent,
                count(*) filter (where status = 'failed' and created_at >= $2) as failed,
                count(*) filter (where status = 'cancelled' and created_at >= $2) as cancelled
           from inst.lrs_statements where tenant_id = $1`,
        [tenantId, since],
      );
      const r = rows[0];
      return {
        pending: Number(r?.pending ?? 0),
        sent: Number(r?.sent ?? 0),
        failed: Number(r?.failed ?? 0),
        cancelled: Number(r?.cancelled ?? 0),
      };
    },
    async retry(tenantId, at, o) {
      const rows = await tx.query<{ n: Num }>(
        `with picked as (
           select id from inst.lrs_statements
            where tenant_id = $1 and (status = 'failed' or ($3 and status = 'cancelled'))
            order by created_at limit $4),
         again as (
           update inst.lrs_statements s set status = 'pending', attempts = 0, due_at = $2, claimed_at = null, last_error = null
             from picked where s.tenant_id = $1 and s.id = picked.id returning 1)
         select count(*) as n from again`,
        [tenantId, at, o.cancelled, o.limit],
      );
      return Number(rows[0]?.n ?? 0);
    },
    async exportSource(tenantId, classId, from, to, limit) {
      // inst.lrs_export: a manager's; the sealed pseudonym key comes back, the credentials never
      const rows = await tx.query<{ actor: LrsActor; home_page: string; pseudonym_key: string; facts: LrsExportFact[] }>(
        'select actor, home_page, pseudonym_key, facts from inst.lrs_export($1, $2, $3, $4, $5)',
        [tenantId, classId, from, to, limit],
      );
      const r = rows[0];
      if (!r) return null;
      return {
        actor: r.actor,
        homePage: r.home_page,
        pseudonymKey: r.pseudonym_key,
        // jsonb numbers come back as numbers
        facts: r.facts,
      };
    },
  };
}

interface ClaimRow {
  tenant_id: string;
  endpoint: string;
  version: XapiVersion;
  actor: LrsActor;
  home_page: string;
  credentials: string;
  pseudonym_key: string;
  statements: (Omit<LrsStatement, never> & { rosterId: string | null })[];
}

export function pgLrsQueue(sql: SqlClient): LrsQueue {
  return {
    async enqueue(e, now) {
      const rows = await sql.query<{ n: Num }>('select inst.lrs_enqueue(($1::text)::jsonb, $2) as n', [JSON.stringify(e), now]);
      return Number(rows[0]?.n ?? 0);
    },
    async claim(now, limit) {
      const rows = await sql.query<ClaimRow>('select * from inst.lrs_claim($1, $2)', [now, limit]);
      return rows.map((r): LrsBatch => ({
        tenantId: r.tenant_id,
        endpoint: r.endpoint,
        version: r.version,
        actor: r.actor,
        homePage: r.home_page,
        credentials: r.credentials,
        pseudonymKey: r.pseudonym_key,
        statements: r.statements,
      }));
    },
    async finish(tenantId, ids, status, at, retry, http, error) {
      await sql.query('select inst.lrs_finish($1, ($2::text)::jsonb, $3, $4, $5, $6, $7)', [
        tenantId,
        JSON.stringify(ids.map(i => ({ id: i.id, attempt: i.attempt }))),
        status,
        at,
        retry,
        http,
        error,
      ]);
    },
  };
}
