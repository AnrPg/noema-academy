/**
 * The decision-record store (docs/adr/024): the learning agents' records on the device (IndexedDB collection `records`),
 * later also on the server for institutions. Records are inserted once; an override changes the kept record atomically,
 * adding the override and nothing else.
 */
import type { AsyncResult } from '../kernel/result.ts';

export interface RecordQuery {
  readonly agent?: string;
  /** only records at or after this RFC 3339 time */
  readonly since?: string;
  readonly limit?: number;
}

export interface DecisionRecordStore<R extends { readonly id: string; readonly at: string; readonly account: string }> {
  /** Keep the record unless one with its id is already kept; either way, the kept one (a retry never overwrites). */
  insert(record: R): AsyncResult<R>;
  /** Change a kept record atomically (read and write in one transaction); undefined when there is none. */
  update(account: string, id: string, change: (r: R) => R): AsyncResult<R | undefined>;
  get(account: string, id: string): AsyncResult<R | undefined>;
  /** newest first */
  list(account: string, query?: RecordQuery): AsyncResult<readonly R[]>;
}
