/**
 * A school's learning record store (plan S1-LRS, docs/adr/094).
 *
 *  · LrsStore runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security
 *    (TABLE_POLICIES in src/contracts/authz.ts) and cloud/sql/institutions/058_lrs_wellbeing.sql decide: the tenant's
 *    managers keep the configuration and read the record; the sealed credentials and the pseudonym key are written, never
 *    read back (column grants).
 *  · LrsQueue is the worker's: it turns a learning event into statements for a school whose LRS is active and wants their
 *    kind (the learners an erasure is under way for, or without consent when the school asks for it, are left out), claims
 *    what is due with what sending needs, and records what became of each try. Its functions refuse inside a person's unit
 *    of work.
 *  · LrsSender posts statements to an LRS (src/adapters/lrs/http.ts: a public https name only, pinned to its address).
 * Memory: src/adapters/memory/lrs.ts; Postgres: src/adapters/postgres/lrs.ts. Contract: src/ports/contract/lrs.contract.ts.
 */
import type { CloudEvent } from '../contracts/events/cloudevents.ts';
import type {
  LrsBatch,
  LrsConfig,
  LrsCounts,
  LrsExportSource,
  LrsSecrets,
  LrsStatement,
  LrsStatementStatus,
  XapiStatement,
  XapiVersion,
} from '../contracts/lrs.ts';

export interface LrsStore {
  /** The school's LRS (null: none, or not the person's to read). */
  config(tenantId: string): Promise<LrsConfig | null>;
  /**
   * Keep the configuration at revision `expected` (0: a new one, which needs both secrets). `secrets` replaces the sealed
   * credentials or pseudonym key that are not null. False: moved on, or not allowed.
   */
  saveConfig(c: LrsConfig, secrets: LrsSecrets, expected: number): Promise<boolean>;
  /** Remove the configuration; its statements still waiting are cancelled (the record stays). The rows cancelled, or null: none. */
  removeConfig(tenantId: string, at: number): Promise<number | null>;
  /** The record, newest first (filtered by status). */
  statements(tenantId: string, o: { readonly status?: LrsStatementStatus; readonly limit: number }): Promise<readonly LrsStatement[]>;
  /** The counts of the record since `since`. */
  counts(tenantId: string, since: number): Promise<LrsCounts>;
  /** Put failed (and cancelled, with `cancelled`) statements back in the queue, due at `at`: how many. */
  retry(tenantId: string, at: number, o: { readonly cancelled: boolean; readonly limit: number }): Promise<number>;
  /**
   * What an xAPI export of a class over [from, to) holds (integ.export_xapi, S1-REP's exports): the statements its learning
   * facts give as the queue would make them — the kinds the school chose, no learner an erasure is under way for and, on the
   * basis of consent, only learners whose consent to learning_data is given — with the school's actor, homePage and sealed
   * pseudonym key (never the credentials). At most `limit` facts, the first in time. Null: no LRS, or not a manager's.
   */
  exportSource(tenantId: string, classId: string, from: number, to: number, limit: number): Promise<LrsExportSource | null>;
}

export interface LrsQueue {
  /** The statements an event gives (none when it is no learning event, the school has no active LRS or wants not this kind). */
  enqueue(e: CloudEvent, now: number): Promise<number>;
  /** Claim what is due (and what a stopped worker left claimed for 10 minutes), at most `limit`, grouped by school. */
  claim(now: number, limit: number): Promise<readonly LrsBatch[]>;
  /**
   * What became of a try: sent, failed for good, or pending again at `retry`. `attempt` names the claim (a late word of a
   * stopped worker changes nothing). The school's configuration keeps the last success or failure.
   */
  finish(
    tenantId: string,
    ids: readonly { readonly id: string; readonly attempt: number }[],
    status: 'sent' | 'failed' | 'pending',
    at: number,
    retry: number | null,
    http: number | null,
    error: string | null,
  ): Promise<void>;
}

export type LrsAnswer = { readonly status: number } | { readonly error: 'timeout' | 'unreachable' | 'private_address' };

export interface LrsSender {
  /** POST the statements to `<endpoint>/statements` with HTTP Basic and the version header. */
  send(endpoint: string, version: XapiVersion, key: string, secret: string, statements: readonly XapiStatement[]): Promise<LrsAnswer>;
}
