/**
 * The decision-record store (docs/adr/024): the learning agents' records on the device (IndexedDB collection `records`),
 * later also on the server for institutions. Records are appended; an override writes the record again with the override
 * added, never anything else.
 */
import type { AsyncResult } from '../kernel/result.ts';

export interface RecordQuery {
  readonly agent?: string;
  /** only records at or after this RFC 3339 time */
  readonly since?: string;
  readonly limit?: number;
}

export interface DecisionRecordStore<R extends { readonly id: string; readonly at: string; readonly account: string }> {
  put(record: R): AsyncResult<void>;
  get(account: string, id: string): AsyncResult<R | undefined>;
  /** newest first */
  list(account: string, query?: RecordQuery): AsyncResult<readonly R[]>;
}
