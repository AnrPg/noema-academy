/**
 * AuditStore and OversightStore (plan X1-AUD, docs/adr/023, 024). Both run inside a tenancy unit of work
 * (src/ports/tenancy.ts), as the person named there; row-level security decides what that person reads.
 *
 *  · The audit log is append-only: `append` adds an entry at the end of its tenant's chain (the store numbers it, names the
 *    person as its actor and computes the hash; entries of one tenant are appended one at a time). Nobody updates or
 *    deletes an entry. A tenant's managers read it.
 *  · The oversight queue holds calls that wait for a person (`approve`) and results that wait to be seen (`review`).
 */
import type { AuditAnchor, AuditEntry, AuditOutcome, NewAuditEntry, OversightItem } from '../contracts/audit.ts';

export interface AuditQuery {
  readonly actorId?: string;
  readonly action?: string;
  readonly outcome?: AuditOutcome;
  /** entries after this sequence number (paging) */
  readonly afterSeq?: number;
  readonly limit: number;
}

export interface AuditStore {
  /**
   * Append an entry for the person of the unit of work, at `at` (epoch ms). Null when nothing was written: there is no
   * such tenant, or the person is not an active member and the entry is not a refusal (a refusal of an outsider is
   * kept, so attempts show).
   */
  append(entry: NewAuditEntry, at: number): Promise<AuditEntry | null>;
  /**
   * Whether the person of the unit of work did this action on this target in the tenant and it succeeded (an entry by
   * them, outcome ok), whatever their role: a person may ask about what they did themselves, nothing else of the log
   * (phase-3 review R4-09: a retried delete answers "already" only for an id the person deleted).
   */
  did(tenantId: string, action: string, target: string): Promise<boolean>;
  /** A tenant's entries in sequence order (a manager of it; [] otherwise). */
  search(tenantId: string, q: AuditQuery): Promise<readonly AuditEntry[]>;
  /** The tenant's newest anchor (a manager of it; null otherwise, or none yet). */
  latestAnchor(tenantId: string): Promise<AuditAnchor | null>;
  /** The tenant's anchors in sequence order (a manager of it; [] otherwise). */
  anchors(tenantId: string): Promise<readonly AuditAnchor[]>;
}

/**
 * The worker's side of the anchors (S1-09), outside any person's unit of work (the database refuses it inside one):
 * every tenant whose head has no anchor yet, and the anchor once signed.
 */
export interface AuditAnchorQueue {
  unanchored(limit: number): Promise<readonly { readonly tenantId: string; readonly seq: number; readonly hash: string }[]>;
  /** Keep an anchor; false when the chain has no such entry with that hash (or it is anchored already). */
  put(a: AuditAnchor): Promise<boolean>;
}

export interface OversightStore {
  enqueue(item: OversightItem): Promise<void>;
  /**
   * The caller's own item for this call, newest first: an approved one not yet used, else a pending one, else null.
   * It holds the call's fingerprint (tenant, caller, operation, input hash) until the unit of work ends, so two identical
   * calls never queue two items.
   */
  findOwn(tenantId: string, operation: string, inputHash: string): Promise<OversightItem | null>;
  /** Mark the caller's approved item used (it allows one run). False: not theirs, or not approved. */
  use(id: string): Promise<boolean>;
  /**
   * Give back an approval whose run failed (used → approved), the caller's own; false otherwise, or when the same call
   * has another open item by now (phase-2 review S1-25).
   */
  restore(id: string): Promise<boolean>;
  /** The caller's newest rejected item for this call (null: none), so a rejected call is not queued again at once. */
  lastRejected(tenantId: string, operation: string, inputHash: string): Promise<OversightItem | null>;
  /** A manager approves or rejects a pending item of this tenant (false: none they may decide). */
  decide(tenantId: string, id: string, status: 'approved' | 'rejected', at: number): Promise<boolean>;
  /** The pending items of a tenant (its managers see all of them; anyone else only their own). */
  pending(tenantId: string): Promise<readonly OversightItem[]>;
}
