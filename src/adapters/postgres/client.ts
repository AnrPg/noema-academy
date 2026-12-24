/**
 * The SqlClient (src/ports/sql.ts) over the `postgres` driver: parameterised queries only, JSON values as text.
 *
 * A driver error comes out as a NoemaError (./errors.ts: a race is state.stale_revision, a check input.constraint, a
 * refusal auth.forbidden). After a statement failed inside a transaction, PostgreSQL refuses every later one with 25P02
 * ("current transaction is aborted"); this client answers the first error again instead, so a handler that catches a
 * failed write and goes on (writing an audit entry, say) ends with the real cause, not with an unexpected 25P02 (S2-07).
 */
import postgres from 'postgres';
import type { SqlClient } from '../../ports/sql.ts';
import { fromPg } from './errors.ts';
import type { NoemaError } from '../../kernel/errors.ts';

export function pgClient(
  url: string,
  options: { readonly max?: number; readonly application?: string } = {},
): SqlClient & { end(): Promise<void> } {
  const sql = postgres(url, { max: options.max ?? 5, prepare: false, connection: { application_name: options.application ?? 'noema' } });
  const over = (s: postgres.Sql | postgres.TransactionSql, state: { failed: NoemaError | null } | null): SqlClient => ({
    async query<T>(text: string, params: readonly unknown[] = []) {
      if (state?.failed) throw state.failed;
      try {
        const rows = await s.unsafe(text, params as never[]);
        return [...rows] as T[];
      } catch (thrown) {
        const e = fromPg(thrown);
        if (state) state.failed = e;
        throw e;
      }
    },
    async transaction<T>(work: (tx: SqlClient) => Promise<T>): Promise<T> {
      // a transaction inside a transaction runs on the same one
      if (s !== sql) return work(over(s, state));
      try {
        return await sql.begin(async tx => {
          const state: { failed: NoemaError | null } = { failed: null };
          const out = await work(over(tx, state));
          // a failed statement was caught and the work went on: PostgreSQL would turn the commit into a rollback
          if (state.failed) throw state.failed;
          return out;
        });
      } catch (thrown) {
        throw fromPg(thrown);
      }
    },
  });
  return { ...over(sql, null), end: () => sql.end({ timeout: 5 }) };
}
