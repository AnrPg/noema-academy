/**
 * The OperationDescriptor (docs/adr/011, the architecture §8.1): every capability of noema-academy declared ONCE, as data.
 * The app's screens, the connector (MCP), the HTTP API (phase 2), jobs and the learning agents call the same operations;
 * the generators (tools/gen/) turn the registry into OpenAPI 3.2, MCP tool definitions, a TypeScript SDK and docs/api/.
 *
 * Rules the registry enforces (checkDescriptor): a stable dotted snake_case name whose first part is its area; semver;
 * input and output are JSON Schema 2020-12 objects in the subset src/contracts/operations/schema-check.ts understands;
 * CQS: a query emits no event and has no side effects, a command or a job emits at least one event (ADR 013); a job is
 * async; every error code is a NoemaError code; human oversight `review`/`approve` only on commands and jobs.
 */
import type { ErrorCode } from '../../kernel/errors.ts';
import { isErrorCode } from '../../kernel/errors.ts';

export type OperationKind = 'query' | 'command' | 'job';
export type Audience = 'learner' | 'guardian' | 'teacher' | 'admin' | 'agent' | 'service' | 'public';
export const AUDIENCES: readonly Audience[] = ['learner', 'guardian', 'teacher', 'admin', 'agent', 'service', 'public'];
/** The bounded contexts of the architecture §6 (C1 Identity & Access … C22 Platform). */
export type ContextId = `C${number}`;
export type Oversight = 'none' | 'review' | 'approve';
export type CostClass = 'low' | 'medium' | 'high';
/** A JSON Schema 2020-12 object (the subset of schema-check.ts). */
export type JsonSchema = { readonly [k: string]: unknown };

export interface OperationExample {
  readonly title: string;
  readonly audience: Audience;
  readonly input: unknown;
  /** the output on success, or the error code on failure */
  readonly output?: unknown;
  readonly error?: ErrorCode;
}

export interface OperationDescriptor {
  /** "area.verb_object", stable for ever (e.g. "learn.get_evidence") */
  readonly name: string;
  /** semver of the contract */
  readonly version: string;
  readonly context: ContextId;
  readonly kind: OperationKind;
  /** one line for people and agents (English: connector and API texts are not UI texts, docs/i18n.md §3) */
  readonly summary: string;
  readonly description?: string;
  readonly audiences: readonly Audience[];
  readonly authorization: {
    readonly scopes: { readonly match: 'all' | 'any'; readonly required: readonly string[]; readonly denied?: readonly string[] };
    /** e.g. "self", "teacher_of(section)" */
    readonly relation?: string;
    readonly purpose?: string;
    readonly consent?: string;
  };
  readonly input: JsonSchema;
  readonly output: JsonSchema;
  readonly errors: readonly ErrorCode[];
  readonly capabilities: {
    readonly idempotent: boolean;
    readonly sideEffects: boolean;
    readonly dryRun: boolean;
    readonly async: boolean;
    readonly timeoutMs: number;
    readonly costClass: CostClass;
    readonly consistency: 'strong' | 'eventual';
    readonly maxBatch?: number;
    /**
     * the operation's own body limit: a service-only operation whose input may be larger than the API's 1 MiB body (a
     * catalogue release, ADR 055), or an operation people call, limited to its largest valid input with a margin rather
     * than a person's 250 MiB (docs/adr/029, phase-3 review R4-01)
     */
    readonly maxBodyBytes?: number;
    /**
     * its input carries bulk data (a hand-in, a batch of events, an import), so a signed-in caller may send more than the
     * API's small body (docs/adr/029 "Body limits", src/interfaces/body.ts BULK_BODY_OPERATIONS)
     */
    readonly bulkBody?: boolean;
  };
  readonly concurrency?: { readonly expectedRevision: boolean };
  readonly pagination?: 'cursor';
  /**
   * A query whose input is a secret (an invitation code): sent as POST with the input in the body, so it never lands in a
   * URL (access logs, history, Referer), and never cached (phase-2 review S1-21)
   */
  readonly sensitiveInput?: boolean;
  readonly risk?: {
    readonly aiActHighRisk: boolean;
    readonly humanOversight: Oversight;
    /**
     * `approve` only: the input's fields kept with the waiting item for whoever approves it to read (a message's
     * recipients and text), erased once it is decided; the person the agent acts for may then approve it too (docs/adr/024,
     * phase-4 review S2-R2-05)
     */
    readonly approverReads?: readonly string[];
  };
  /** the events it may emit (names of src/contracts/events/catalog.json) */
  readonly emits: readonly string[];
  readonly nextActions?: readonly string[];
  readonly examples: readonly OperationExample[];
  readonly deprecation?: { readonly since: string; readonly sunset: string; readonly replacement: string };
  /** which channels expose it; the device's UI always may */
  readonly transports: { readonly http?: boolean; readonly mcp?: boolean; readonly cli?: boolean };
  /** where it runs in phase 1: on the device (in the app), on the server, or both */
  readonly runs: 'device' | 'server' | 'both';
}

export interface DescriptorProblem {
  readonly name: string;
  readonly problem: string;
}

export const OPERATION_NAME_RE = /^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$/;
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SCOPE_RE = /^[a-z][a-z0-9]*:(read|write|[a-z_]+)$/;
const EVENT_RE = /^[A-Z][A-Za-z0-9]+$/;

/** The problems of one descriptor ([] = valid). `events` (optional) is the set of known event names. */
export function checkDescriptor(d: OperationDescriptor, events?: ReadonlySet<string>): DescriptorProblem[] {
  const out: DescriptorProblem[] = [];
  const p = (problem: string): void => {
    out.push({ name: d.name, problem });
  };
  if (!OPERATION_NAME_RE.test(d.name)) p('name');
  if (!SEMVER_RE.test(d.version)) p('version');
  if (!/^C([1-9]|1\d|2[0-2])$/.test(d.context)) p('context');
  if (!['query', 'command', 'job'].includes(d.kind)) p('kind');
  if (!d.summary.trim()) p('summary');
  if (!d.audiences.length || d.audiences.some(a => !AUDIENCES.includes(a))) p('audiences');
  const area = d.name.split('.')[0] ?? '';
  for (const s of d.authorization.scopes.required) if (!SCOPE_RE.test(s)) p('scope ' + s);
  if (!d.authorization.scopes.required.some(s => s.startsWith(area + ':')) && d.authorization.scopes.required.length) p('scope area');
  if (d.input['type'] !== 'object') p('input must be an object schema');
  if (d.output['type'] !== 'object') p('output must be an object schema');
  for (const e of d.errors) if (!isErrorCode(e)) p('error ' + String(e));
  for (const e of d.emits) {
    if (!EVENT_RE.test(e)) p('event name ' + e);
    else if (events && !events.has(e)) p('unknown event ' + e);
  }
  if (new Set(d.emits).size !== d.emits.length) p('duplicate event');
  // CQS (ADR 011, 013)
  if (d.kind === 'query') {
    if (d.emits.length) p('a query emits no event');
    if (d.capabilities.sideEffects) p('a query has no side effects');
    if (!d.capabilities.idempotent) p('a query is idempotent');
    if (d.risk && d.risk.humanOversight !== 'none') p('a query needs no oversight');
  } else {
    if (!d.emits.length) p(`a ${d.kind} emits at least one event`);
    if (!d.capabilities.sideEffects) p(`a ${d.kind} has side effects`);
  }
  if (d.risk?.approverReads) {
    if (d.risk.humanOversight !== 'approve') p('approverReads is for an approve operation');
    const fields = (d.input['properties'] ?? {}) as Record<string, unknown>;
    for (const f of d.risk.approverReads) if (!(f in fields)) p('approverReads names no input field ' + f);
  }
  if (d.kind === 'job' && !d.capabilities.async) p('a job is async');
  if (d.capabilities.timeoutMs <= 0 || d.capabilities.timeoutMs > 600_000) p('timeoutMs');
  for (const n of d.nextActions ?? []) if (!OPERATION_NAME_RE.test(n)) p('next action ' + n);
  if (!d.examples.length) p('at least one example');
  return out;
}
