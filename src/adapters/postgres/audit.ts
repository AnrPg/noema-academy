/**
 * AuditStore and OversightStore over cloud/sql/institutions/004_audit.sql (plan X1-AUD). They run in the tenancy
 * transaction, which names the person; entries are appended only through inst.audit_append, which chains them.
 * Statements are parameterised.
 */
import type { AuditAnchor, AuditEntry, OversightItem } from '../../contracts/audit.ts';
import type { AuditAnchorQueue, AuditStore, OversightStore } from '../../ports/audit.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface EntryRow {
  tenant_id: string;
  seq: number | string;
  at_ms: number | string;
  actor_id: string;
  actor_kind: AuditEntry['actorKind'];
  action: string;
  target: string | null;
  outcome: AuditEntry['outcome'];
  reasons: string[];
  correlation_id: string | null;
  prev_hash: string;
  hash: string;
}
const entryOf = (r: EntryRow): AuditEntry => ({
  tenantId: r.tenant_id,
  seq: Number(r.seq),
  at: Number(r.at_ms),
  actorId: r.actor_id,
  actorKind: r.actor_kind,
  action: r.action,
  target: r.target,
  outcome: r.outcome,
  reasons: r.reasons,
  correlationId: r.correlation_id,
  prevHash: r.prev_hash,
  hash: r.hash,
});

interface ItemRow {
  id: string;
  tenant_id: string;
  kind: OversightItem['kind'];
  operation: string;
  input_hash: string;
  requested_by: string;
  status: OversightItem['status'];
  decided_by: string | null;
  created_at: unknown;
  decided_at: unknown;
  result_ref: string | null;
  decider: string;
  copy: Record<string, unknown> | null;
}
const ms = (t: unknown): number => (t instanceof Date ? t.getTime() : typeof t === 'string' ? Date.parse(t) : Number(t));
const itemOf = (r: ItemRow): OversightItem => ({
  id: r.id,
  tenantId: r.tenant_id,
  kind: r.kind,
  operation: r.operation,
  inputHash: r.input_hash,
  requestedBy: r.requested_by,
  status: r.status,
  decidedBy: r.decided_by,
  createdAt: ms(r.created_at),
  decidedAt: r.decided_at === null || r.decided_at === undefined ? null : ms(r.decided_at),
  resultRef: r.result_ref,
  ...(r.decider === 'requester' ? { decider: 'requester' as const } : {}),
  ...(r.copy ? { copy: r.copy } : {}),
});
const ITEM_COLUMNS =
  'id, tenant_id, kind, operation, input_hash, requested_by, status, decided_by, created_at, decided_at, result_ref, decider, copy';

export function pgAuditStore(tx: SqlClient): AuditStore {
  return {
    async append(e, at) {
      const rows = await tx.query<EntryRow>('select * from inst.audit_append($1, $2, $3, $4, $5, $6, $7)', [
        e.tenantId,
        e.action,
        e.target,
        e.outcome,
        [...e.reasons],
        e.correlationId,
        at,
      ]);
      return rows[0] ? entryOf(rows[0]) : null;
    },
    async did(tenantId, action, target) {
      const rows = await tx.query<{ did: boolean }>('select inst.audit_did($1, $2, $3) as did', [tenantId, action, target]);
      return rows[0]?.did === true;
    },
    async search(tenantId, q) {
      const rows = await tx.query<EntryRow>(
        `select * from inst.audit_log
          where tenant_id = $1 and ($2::text is null or actor_id = $2) and ($3::text is null or action = $3)
            and ($4::text is null or outcome = $4) and seq > $5
          order by seq limit $6`,
        [tenantId, q.actorId ?? null, q.action ?? null, q.outcome ?? null, q.afterSeq ?? 0, q.limit],
      );
      return rows.map(entryOf);
    },
    async latestAnchor(tenantId) {
      const rows = await tx.query<AnchorRow>('select * from inst.audit_anchor_latest($1)', [tenantId]);
      return rows[0] ? anchorOf(rows[0]) : null;
    },
    async anchors(tenantId) {
      const rows = await tx.query<AnchorRow>('select * from inst.audit_anchor_list($1)', [tenantId]);
      return rows.map(anchorOf);
    },
  };
}

interface AnchorRow {
  tenant_id: string;
  seq: number | string;
  hash: string;
  at_ms: number | string;
  mac: string;
}
const anchorOf = (r: AnchorRow): AuditAnchor => ({
  tenantId: r.tenant_id,
  seq: Number(r.seq),
  hash: r.hash,
  at: Number(r.at_ms),
  mac: r.mac,
});

/** The worker's side of the anchors (S1-09), over the worker's own connection (no person: the functions refuse one). */
export function pgAuditAnchors(sql: SqlClient): AuditAnchorQueue {
  return {
    async unanchored(limit) {
      const rows = await sql.query<{ tenant_id: string; seq: number | string; hash: string }>('select * from inst.audit_unanchored($1)', [
        limit,
      ]);
      return rows.map(r => ({ tenantId: r.tenant_id, seq: Number(r.seq), hash: r.hash }));
    },
    async put(a) {
      const rows = await sql.query<{ ok: boolean }>('select inst.audit_anchor_put($1, $2, $3, $4, $5) as ok', [
        a.tenantId,
        a.seq,
        a.hash,
        a.at,
        a.mac,
      ]);
      return rows[0]?.ok === true;
    },
  };
}

export function pgOversightStore(tx: SqlClient): OversightStore {
  return {
    async enqueue(i) {
      await tx.query(
        `insert into inst.oversight_items (${ITEM_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, ($13::text)::jsonb)`,
        [
          i.id,
          i.tenantId,
          i.kind,
          i.operation,
          i.inputHash,
          i.requestedBy,
          i.status,
          i.decidedBy,
          new Date(i.createdAt).toISOString(),
          i.decidedAt === null ? null : new Date(i.decidedAt).toISOString(),
          i.resultRef,
          i.decider ?? 'manager',
          i.copy ? JSON.stringify(i.copy) : null,
        ],
      );
    },
    async findOwn(tenantId, operation, inputHash) {
      // identical calls wait for each other here, so only the first queues an item (the unique index backs it up)
      await tx.query(
        `select pg_advisory_xact_lock(hashtextextended('inst.oversight:' || $1 || ':' || inst.current_person() || ':' || $2 || ':' || $3, 0))`,
        [tenantId, operation, inputHash],
      );
      const rows = await tx.query<ItemRow>(
        `select ${ITEM_COLUMNS} from inst.oversight_items
          where tenant_id = $1 and operation = $2 and input_hash = $3 and requested_by = inst.current_person()
            and status in ('approved', 'pending')
          order by (status = 'approved') desc, created_at desc limit 1`,
        [tenantId, operation, inputHash],
      );
      return rows[0] ? itemOf(rows[0]) : null;
    },
    async use(id) {
      const rows = await tx.query<{ used: boolean }>('select inst.oversight_use($1) as used', [id]);
      return rows[0]?.used === true;
    },
    async restore(id) {
      const rows = await tx.query<{ ok: boolean }>('select inst.oversight_restore($1) as ok', [id]);
      return rows[0]?.ok === true;
    },
    async lastRejected(tenantId, operation, inputHash) {
      const rows = await tx.query<ItemRow>(
        `select ${ITEM_COLUMNS} from inst.oversight_items
          where tenant_id = $1 and operation = $2 and input_hash = $3 and requested_by = inst.current_person() and status = 'rejected'
          order by decided_at desc nulls last limit 1`,
        [tenantId, operation, inputHash],
      );
      return rows[0] ? itemOf(rows[0]) : null;
    },
    async decide(tenantId, id, status, at) {
      const rows = await tx.query(
        `update inst.oversight_items set status = $3, decided_by = inst.current_person(), decided_at = $4
          where id = $2 and tenant_id = $1 and status = 'pending' returning id`,
        [tenantId, id, status, new Date(at).toISOString()],
      );
      return rows.length === 1;
    },
    async pending(tenantId) {
      const rows = await tx.query<ItemRow>(
        `select ${ITEM_COLUMNS} from inst.oversight_items where tenant_id = $1 and status = 'pending' order by created_at, id`,
        [tenantId],
      );
      return rows.map(itemOf);
    },
  };
}
