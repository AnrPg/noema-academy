/** `query`, `command` and `job`: a descriptor with the defaults of its kind (CQS: ADR 011), so each catalogue entry states
    only what is its own. */
import type { Audience, ContextId, OperationDescriptor, OperationExample } from './descriptor.ts';
import type { ErrorCode } from '../../kernel/errors.ts';
import type { JsonSchema } from './descriptor.ts';

interface Common {
  readonly name: string;
  readonly context: ContextId;
  readonly summary: string;
  readonly description?: string;
  readonly version?: string;
  readonly audiences?: readonly Audience[];
  readonly scope?: string;
  /**
   * callers who are nobody yet may call it (audience `public`): it needs no scope, and answers only what a stranger may
   * know (which sign-in an address uses, a class's sign-in page, a child's sign-in: S1-SSO, docs/adr/079)
   */
  readonly anonymous?: boolean;
  readonly relation?: string;
  readonly purpose?: string;
  readonly input: JsonSchema;
  readonly output: JsonSchema;
  readonly errors?: readonly ErrorCode[];
  readonly examples: readonly OperationExample[];
  readonly nextActions?: readonly string[];
  readonly timeoutMs?: number;
  readonly costClass?: 'low' | 'medium' | 'high';
  readonly risk?: OperationDescriptor['risk'];
  readonly runs?: OperationDescriptor['runs'];
  readonly mcp?: boolean;
  readonly pagination?: 'cursor';
  /** a query only: its input is a secret (OperationDescriptor.sensitiveInput) */
  readonly sensitiveInput?: boolean;
}
interface Change extends Common {
  readonly emits: readonly string[];
  readonly idempotent?: boolean;
  readonly expectedRevision?: boolean;
  /**
   * the command's own body limit (capabilities.maxBodyBytes): a service-only command's larger one (docs/adr/055), or, on
   * one that people call, its largest valid input with a margin (docs/adr/029, phase-3 review R4-01)
   */
  readonly maxBodyBytes?: number;
  /** its input carries bulk data: the large body limits apply to it (capabilities.bulkBody, docs/adr/029) */
  readonly bulkBody?: boolean;
}

const area = (name: string): string => name.split('.')[0] ?? name;

function base(c: Common, kind: OperationDescriptor['kind'], read: boolean): Omit<OperationDescriptor, 'emits' | 'capabilities'> {
  return {
    name: c.name,
    version: c.version ?? '1.0.0',
    context: c.context,
    kind,
    summary: c.summary,
    ...(c.description ? { description: c.description } : {}),
    audiences: c.audiences ?? ['learner', 'agent'],
    authorization: {
      scopes: { match: 'all', required: c.anonymous ? [] : [c.scope ?? `${area(c.name)}:${read ? 'read' : 'write'}`] },
      ...(c.relation ? { relation: c.relation } : { relation: 'self' }),
      ...(c.purpose ? { purpose: c.purpose } : {}),
    },
    input: c.input,
    output: c.output,
    errors: ['input.invalid', 'auth.forbidden', ...(c.errors ?? [])],
    ...(c.pagination ? { pagination: c.pagination } : {}),
    ...(c.sensitiveInput && kind === 'query' ? { sensitiveInput: true } : {}),
    ...(c.risk ? { risk: c.risk } : {}),
    ...(c.nextActions ? { nextActions: c.nextActions } : {}),
    examples: c.examples,
    transports: { http: true, mcp: c.mcp ?? false, cli: true },
    runs: c.runs ?? 'device',
  };
}

export const query = (c: Common): OperationDescriptor =>
  Object.freeze({
    ...base(c, 'query', true),
    emits: [],
    capabilities: {
      idempotent: true,
      sideEffects: false,
      dryRun: false,
      async: false,
      timeoutMs: c.timeoutMs ?? 5000,
      costClass: c.costClass ?? 'low',
      consistency: 'strong' as const,
    },
  });

export const command = (c: Change): OperationDescriptor =>
  Object.freeze({
    ...base(c, 'command', false),
    emits: c.emits,
    capabilities: {
      idempotent: c.idempotent ?? true,
      sideEffects: true,
      dryRun: false,
      async: false,
      timeoutMs: c.timeoutMs ?? 5000,
      costClass: c.costClass ?? 'low',
      consistency: 'strong' as const,
      ...(c.maxBodyBytes !== undefined ? { maxBodyBytes: c.maxBodyBytes } : {}),
      ...(c.bulkBody ? { bulkBody: true } : {}),
    },
    ...(c.expectedRevision ? { concurrency: { expectedRevision: true } } : {}),
  });

export const job = (c: Change): OperationDescriptor =>
  Object.freeze({
    ...base(c, 'job', false),
    emits: c.emits,
    capabilities: {
      idempotent: c.idempotent ?? true,
      sideEffects: true,
      dryRun: false,
      async: true,
      timeoutMs: c.timeoutMs ?? 120_000,
      costClass: c.costClass ?? 'medium',
      consistency: 'eventual' as const,
    },
  });
