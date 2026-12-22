/** The SqlClient (src/ports/sql.ts) over the `postgres` driver: parameterised queries only, JSON values as text. */
import postgres from 'postgres';
import type { SqlClient } from '../../ports/sql.ts';

export function pgClient(
  url: string,
  options: { readonly max?: number; readonly application?: string } = {},
): SqlClient & { end(): Promise<void> } {
  const sql = postgres(url, { max: options.max ?? 5, prepare: false, connection: { application_name: options.application ?? 'noema' } });
  const over = (s: postgres.Sql | postgres.TransactionSql): SqlClient => ({
    async query<T>(text: string, params: readonly unknown[] = []) {
      const rows = await s.unsafe(text, params as never[]);
      return [...rows] as T[];
    },
    async transaction<T>(work: (tx: SqlClient) => Promise<T>): Promise<T> {
      // a transaction inside a transaction runs on the same one
      if (s !== sql) return work(over(s));
      return sql.begin(tx => work(over(tx)));
    },
  });
  return { ...over(sql), end: () => sql.end({ timeout: 5 }) };
}
