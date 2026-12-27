/**
 * The audit log and the oversight queue of the server (plan X1-AUD, docs/adr/023, 024), shared by the operations'
 * schemas, the AuditStore port and its adapters, and the compliance feature's domain.
 *
 * The log is append-only and chained per tenant: each entry carries the hash of the one before it, and its own hash covers
 * every field (canonical form below), so changing, removing or inserting an entry breaks the chain at that point.
 */

import { utf8Length } from '../kernel/bytes.ts';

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
  /** a person acting themselves, an agent acting for them (docs/adr/024), or a service */
  readonly actorKind: 'person' | 'agent' | 'service';
  /** the previous entry's hash (GENESIS for the first) */
  readonly prevHash: string;
  /** sha256 hex of the canonical form */
  readonly hash: string;
}

export const GENESIS = '0'.repeat(64);

/**
 * An anchor of a tenant's chain (phase-2 review S1-09): its head at a moment, signed by the worker with a key the database
 * never sees (NOEMA_AUDIT_ANCHOR_KEY). Whoever rewrites the chain in the database, its owner too, cannot sign the new
 * head, so audit.verify_chain finds the anchored entry changed.
 */
export interface AuditAnchor {
  readonly tenantId: string;
  readonly seq: number;
  readonly hash: string;
  /** epoch ms */
  readonly at: number;
  /** HMAC-SHA-256 of anchorText under the key, hex */
  readonly mac: string;
}
/** the text an anchor's MAC covers */
export const anchorText = (a: Omit<AuditAnchor, 'mac'>): string =>
  `noema.audit.anchor/v1\n${a.tenantId}\n${String(a.seq)}\n${a.hash}\n${String(a.at)}`;

/**
 * The canonical text an entry's hash covers, unambiguous: every field in this order as `<UTF-8 byte length>:<text>`, a
 * missing one as `-`, and the reasons as `<count>[` + each reason so + `]` (so ["a,b"] and ["a", "b"], or null and "",
 * never give the same text). The SQL function inst.audit_canonical (cloud/sql/institutions/004_audit.sql) builds the same.
 */
export function canonicalEntry(e: Omit<AuditEntry, 'hash'>): string {
  const f = (v: string | null): string => (v === null ? '-' : `${String(utf8Length(v))}:${v}`);
  return [
    f(e.prevHash),
    f(e.tenantId),
    f(String(e.seq)),
    f(String(e.at)),
    f(e.actorId),
    f(e.actorKind),
    f(e.action),
    f(e.target),
    f(e.outcome),
    `${String(e.reasons.length)}[${e.reasons.map(f).join('')}]`,
    f(e.correlationId),
  ].join('');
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
  /** review: what the person is to look at before it reaches a learner (the run's correlation id and its events) */
  readonly resultRef: string | null;
  readonly decidedBy: string | null;
  /** epoch ms */
  readonly createdAt: number;
  readonly decidedAt: number | null;
  /**
   * Who decides it besides the tenant's managers (absent: nobody else): `requester`, the person the agent acted for — an
   * operation whose descriptor names what its approver reads (`risk.approverReads`: a message), review S2-R2-05.
   */
  readonly decider?: 'requester';
  /**
   * approve: the call's input as its approver reads it (the descriptor's `approverReads` fields: whom a message goes to,
   * and its text), kept only while the item is pending — erased once it is decided (or its requester's data is erased).
   * Read by those who read the item: the requester and the managers.
   */
  readonly copy?: Readonly<Record<string, unknown>> | null;
}
