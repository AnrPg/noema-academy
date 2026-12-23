/**
 * The audit log and the oversight queue of the server (plan X1-AUD, docs/adr/023, 024), shared by the operations'
 * schemas, the AuditStore port and its adapters, and the compliance feature's domain.
 *
 * The log is append-only and chained per tenant: each entry carries the hash of the one before it, and its own hash covers
 * every field (canonical form below), so changing, removing or inserting an entry breaks the chain at that point.
 */

export type AuditOutcome = 'ok' | 'failed' | 'denied' | 'queued';
export const AUDIT_OUTCOMES: readonly AuditOutcome[] = ['ok', 'failed', 'denied', 'queued'];

/** What the caller writes; the store adds the sequence number, the time, the actor and the chain. */
export interface NewAuditEntry {
  readonly tenantId: string;
  /** the operation (org.update_tenant) or the authorize() action (tenant.update) */
  readonly action: string;
  /** the id the action was about (a tenant, a service principal, a person), or null */
  readonly target: string | null;
  readonly outcome: AuditOutcome;
  /** reason codes (authorize() reasons, an error code): ids and codes only, never names or free text */
  readonly reasons: readonly string[];
  readonly correlationId: string | null;
}

export interface AuditEntry extends NewAuditEntry {
  /** 1, 2, 3 … per tenant, without gaps */
  readonly seq: number;
  /** epoch ms */
  readonly at: number;
  readonly actorId: string;
  readonly actorKind: 'person' | 'service';
  /** the previous entry's hash (GENESIS for the first) */
  readonly prevHash: string;
  /** sha256 hex of the canonical form */
  readonly hash: string;
}

export const GENESIS = '0'.repeat(64);

/**
 * The canonical text an entry's hash covers: the fields joined with U+001F (unit separator), in this order. The SQL
 * function inst.audit_append (cloud/sql/institutions/004_audit.sql) builds the same text.
 */
export function canonicalEntry(e: Omit<AuditEntry, 'hash'>): string {
  return [
    e.prevHash,
    e.tenantId,
    String(e.seq),
    String(e.at),
    e.actorId,
    e.actorKind,
    e.action,
    e.target ?? '',
    e.outcome,
    e.reasons.join(','),
    e.correlationId ?? '',
  ].join('\u001f');
}

/** An item waiting for a person (oversight `approve`: before it runs; `review`: before its result reaches a learner). */
export interface OversightItem {
  readonly id: string;
  readonly tenantId: string;
  readonly kind: 'approve' | 'review';
  readonly operation: string;
  /** sha256 of the input's canonical JSON: the approved call is the same call */
  readonly inputHash: string;
  readonly requestedBy: string;
  readonly status: 'pending' | 'approved' | 'rejected' | 'used';
  readonly decidedBy: string | null;
  /** epoch ms */
  readonly createdAt: number;
  readonly decidedAt: number | null;
}
