/** SqlClient port: one parameterised query ($1, $2 …) against the server's Postgres. The composition root wires a driver
    (the `postgres` package in src/composition/noema-worker.ts); adapters in src/adapters/postgres speak only this. */
export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<T[]>;
  /** Run `work` in one transaction on one connection: committed if it resolves, rolled back if it throws. */
  transaction<T>(work: (tx: SqlClient) => Promise<T>): Promise<T>;
}
