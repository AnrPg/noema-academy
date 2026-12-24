/**
 * The envelope of every operation's answer (docs/adr/012, the architecture §8.3): the same shape in the app, the connector
 * (MCP structuredContent) and the HTTP API.
 *
 *   data        — the operation's output (its descriptor's output schema)
 *   receipt     — which operation and version ran, the idempotency key, the correlation id, when, and the events it emitted
 *   reasons     — why this answer, each with references to the events (ids) or records behind it
 *   nextActions — the operations that usually come next
 *   warnings    — what the caller should know but did not stop the operation
 *   provenance  — the versions of the engines, policies and content that produced it
 */
export interface Reason {
  /** a stable code ("mastery.independent_evidence") */
  readonly code: string;
  /** the i18n key of its words for people, when it is shown to one */
  readonly key?: string;
  readonly params?: { readonly [k: string]: string | number | boolean };
  /** what it rests on: event ids, record ids */
  readonly refs?: readonly string[];
}

export interface Warning {
  readonly code: string;
  readonly params?: { readonly [k: string]: string | number | boolean };
}

export interface Receipt {
  readonly operation: string;
  readonly version: string;
  readonly idempotencyKey?: string;
  readonly correlationId: string;
  /** RFC 3339 */
  readonly at: string;
  /** the ids of the events it emitted (a command, a job: at least one) */
  readonly events: readonly string[];
  /** a repeated call with the same key: this receipt is the first call's */
  readonly replayed: boolean;
  /** a replay whose data is the reduced copy the operation keeps (nothing read from someone's account: learn.check_tool_task's
      results without `got`, docs/adr/057 "The token rule") */
  readonly reduced?: boolean;
}

export interface OperationResult<T = unknown> {
  readonly data: T;
  readonly receipt: Receipt;
  readonly reasons: readonly Reason[];
  readonly nextActions: readonly string[];
  readonly warnings: readonly Warning[];
  readonly provenance: { readonly [component: string]: string };
}
