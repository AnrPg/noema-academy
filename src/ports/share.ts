/**
 * ShareStore (plan E1-SHARE, docs/adr/018): share contracts per enrolment and the events they let through. It runs inside
 * a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (generated from
 * src/contracts/authz.ts) decides what that person reads and writes: the learner, their guardian, the teachers of the
 * enrolment's class and the tenant's managers read the same rows.
 */
import type { ShareContract, SharedEvent, ShareStatus } from '../contracts/share.ts';

export interface ShareTotals {
  readonly type: string;
  readonly count: number;
  /** epoch ms of the last one received */
  readonly lastAt: number;
}

export interface ShareStore {
  /** Propose: refused unless the person teaches the enrolment's class or manages the tenant. */
  propose(c: ShareContract): Promise<void>;
  /** A contract the person may see (null otherwise); `lock`: hold it until the unit of work ends (an ingest against
   *  a change of status). */
  contract(id: string, lock?: boolean): Promise<ShareContract | null>;
  /** The contracts of an enrolment the person may see, newest first. */
  contracts(tenantId: string, enrolmentId: string): Promise<readonly ShareContract[]>;
  /** The person's own contracts in a tenant, newest first. */
  mine(tenantId: string): Promise<readonly ShareContract[]>;
  /** Move a contract from `from` to `to` (false: it was not in `from`, or the person may not). */
  setStatus(id: string, from: ShareStatus, to: ShareStatus, at: number): Promise<boolean>;
  /** Keep the events (each once per contract; a daily total replaces the older total of its row when they differ); the
   *  number newly kept or replaced. Refused unless each event carries its contract's enrolment, class and detail. */
  /*  A daily total replaces its row only when its stamp is not older than the row's (phase-2 review S2-18): the device's
   *  outbox may deliver out of order. An event id sent twice in one batch counts once (onceEach in
   *  src/contracts/share.ts). */
  receive(events: readonly SharedEvent[]): Promise<number>;
  /** The events of a contract the person may see, in time order (stamp, then event id), after `after`. */
  events(
    contractId: string,
    after: { readonly hlc: string; readonly eventId: string } | null,
    limit: number,
  ): Promise<readonly SharedEvent[]>;
  /** What the contract's readers see, per type: how many and the last. */
  totals(contractId: string): Promise<readonly ShareTotals[]>;
  /** The totals of several contracts in one read (phase-2 review S2-16): each contract the person may see that has
   *  events, by its id (a contract without events, or one the person may not see, is not in the map). */
  totalsOf(contractIds: readonly string[]): Promise<ReadonlyMap<string, readonly ShareTotals[]>>;
  /** May the person write in the tenant now: not while their erasure is open (it holds the erasure off; call first). */
  writable(tenantId: string): Promise<boolean>;
}
