/** The SqlClient (src/ports/sql.ts) over the `postgres` driver: parameterised queries only, JSON values as text. */
import postgres from 'postgres';
import type { SqlClient } from '../../ports/sql.ts';

export function pgClient(
  url: string,
  options: { readonly max?: number; readonly application?: string } = {},
): SqlClient & { end(): Promise<void> } {
  const sql = postgres(url, { max: options.max ?? 5, prepare: false, connection: { application_name: options.application ?? 'noema' } });
  return {
    async query<T>(text: string, params: readonly unknown[] = []) {
      const rows = await sql.unsafe(text, params as never[]);
      return [...rows] as T[];
    },
    end: () => sql.end({ timeout: 5 }),
  };
}
