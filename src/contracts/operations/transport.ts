/**
 * How an operation appears on each transport (docs/adr/011, 029): its HTTP path and method, its MCP tool name and
 * definition, and the result envelope schema both answer with. One source for the generators (tools/gen/lib.mjs) and the
 * servers (src/interfaces/http, src/interfaces/mcp), so the published contract and the running server cannot drift.
 */
import type { JsonSchema, OperationDescriptor } from './descriptor.ts';

const kebab = (s: string): string => s.replace(/_/g, '-');
const [areaOf, verbOf] = [(n: string): string => n.split('.')[0] ?? '', (n: string): string => n.split('.')[1] ?? ''];

/** "learn.get_progress" → "/v1/learn/get-progress" */
export const httpPath = (d: Pick<OperationDescriptor, 'name'>): string => `/v1/${areaOf(d.name)}/${kebab(verbOf(d.name))}`;
/** a query is read with GET (its input in ?input=<JSON>), a command or a job is sent with POST */
/** GET for a query (POST when its input is a secret: sensitiveInput), POST for a command or a job */
export const httpMethod = (d: Pick<OperationDescriptor, 'kind' | 'sensitiveInput'>): 'GET' | 'POST' =>
  d.kind === 'query' && !d.sensitiveInput ? 'GET' : 'POST';
/** the input travels in the URL (?input=), never for a secret */
export const inputInUrl = (d: Pick<OperationDescriptor, 'kind' | 'sensitiveInput'>): boolean => httpMethod(d) === 'GET';
/** "learn.get_progress" → "noema_learn_get_progress" */
export const mcpName = (d: Pick<OperationDescriptor, 'name'>): string => 'noema_' + d.name.replace('.', '_');

/** The result envelope (src/contracts/result) with an operation's own data schema in `data`: what HTTP answers and what
    MCP returns as structuredContent. */
export const envelope = (data: JsonSchema): JsonSchema => ({
  type: 'object',
  required: ['data', 'receipt', 'reasons', 'nextActions', 'warnings', 'provenance'],
  properties: {
    data,
    receipt: {
      type: 'object',
      required: ['operation', 'version', 'correlationId', 'at', 'events', 'replayed'],
      properties: {
        operation: { type: 'string' },
        version: { type: 'string' },
        idempotencyKey: { type: 'string' },
        correlationId: { type: 'string' },
        at: { type: 'string' },
        events: { type: 'array', items: { type: 'string' } },
        replayed: { type: 'boolean' },
        reduced: { type: 'boolean' },
      },
    },
    reasons: { type: 'array' },
    nextActions: { type: 'array', items: { type: 'string' } },
    warnings: { type: 'array' },
    provenance: { type: 'object' },
  },
});

export interface McpToolDefinition {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  readonly outputSchema: JsonSchema;
  readonly annotations: {
    readonly readOnlyHint: boolean;
    readonly destructiveHint: boolean;
    readonly idempotentHint: boolean;
    readonly openWorldHint: boolean;
  };
}

/** The MCP tool of an operation. */
export const mcpTool = (d: OperationDescriptor): McpToolDefinition => ({
  name: mcpName(d),
  title: d.name,
  description: d.summary,
  inputSchema: d.input,
  outputSchema: envelope(d.output),
  annotations: {
    readOnlyHint: d.kind === 'query',
    destructiveHint: false,
    idempotentHint: d.capabilities.idempotent,
    openWorldHint: false,
  },
});
