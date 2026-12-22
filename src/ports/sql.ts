/** SqlClient port: one parameterised query ($1, $2 …) against the server's Postgres. The composition root wires a driver
    (the `postgres` package in src/composition/noema-worker.ts); adapters in src/adapters/postgres speak only this. */
export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<T[]>;
}
