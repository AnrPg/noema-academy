/* noema-academy — generators from the operation registry (docs/adr/011): OpenAPI 3.2, MCP tool definitions, a TypeScript SDK
   and Markdown docs. Deterministic: the same registry gives the same bytes (keys in a fixed order, operations by name).
   The registry is TypeScript, so these run with type stripping: npm run gen (node --experimental-strip-types tools/gen/all.mjs). */
import { defaultRegistry, envelope, httpMethod, httpPath, inputInUrl, mcpName, mcpTool } from '../../src/contracts/operations/index.ts';
import { failureOf } from '../../src/kernel/failure.ts';
import { EVENT_CATALOG } from '../../src/contracts/events/index.ts';
import { renderRls } from '../../src/contracts/authz.ts';

export const registry = () => defaultRegistry();
const AREA_TITLE = { ops: 'Operation registry', jobs: 'Jobs', platform: 'Platform', agents: 'Agents', learn: 'Learning', library: 'Content library', org: 'Organisations', iam: 'Identity and access' };
// one source with the servers (src/contracts/operations/transport.ts), so the published contract and the running API agree
export { envelope, httpPath, mcpName };
const json = x => JSON.stringify(x, null, 2) + '\n';

export function openapi(reg = registry()) {
  const paths = {};
  for (const d of reg.list()) {
    if (!d.transports.http) continue;
    const responses = {
      [d.kind === 'job' ? '202' : '200']: {
        description: d.kind === 'job' ? 'Accepted: a job handle (read it with jobs.get)' : 'The operation result',
        content: { 'application/json': { schema: envelope(d.output) } },
      },
    };
    for (const code of [...new Set(d.errors)].sort()) {
      const st = String(failureOf(code).status);
      responses[st] ??= { description: '', content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } } };
      responses[st].description = responses[st].description ? `${responses[st].description}, ${code}` : code;
    }
    const op = {
      operationId: d.name,
      summary: d.summary,
      tags: [d.name.split('.')[0]],
      'x-noema-kind': d.kind,
      'x-noema-context': d.context,
      'x-noema-version': d.version,
      'x-noema-emits': d.emits,
      ...(d.risk ? { 'x-noema-risk': d.risk } : {}),
      security: [{ oauth2: [...d.authorization.scopes.required] }],
    };
    if (inputInUrl(d)) op.parameters = [{ name: 'input', in: 'query', required: true, content: { 'application/json': { schema: d.input } } }];
    else if (d.kind === 'query') op.requestBody = { required: true, content: { 'application/json': { schema: d.input } } };
    else {
      op.parameters = [{ name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string' } }];
      op.requestBody = { required: true, content: { 'application/json': { schema: d.input } } };
    }
    op.responses = responses;
    paths[httpPath(d)] = { [httpMethod(d).toLowerCase()]: op };
  }
  const scopes = [...new Set(reg.list().flatMap(d => d.authorization.scopes.required))].sort();
  return {
    openapi: '3.2.0',
    info: { title: 'noema-academy API', version: '1.0.0', description: 'Generated from the operation registry (src/contracts/operations). Do not edit.' },
    servers: [{ url: 'https://api.noema-academy.com' }],
    paths,
    components: {
      securitySchemes: {
        oauth2: {
          type: 'oauth2',
          flows: { authorizationCode: { authorizationUrl: 'https://api.noema-academy.com/oauth/authorize', tokenUrl: 'https://api.noema-academy.com/oauth/token', scopes: Object.fromEntries(scopes.map(s => [s, s])) } },
        },
      },
      schemas: {
        OperationResult: envelope({}),
        Problem: {
          type: 'object',
          required: ['type', 'title', 'status', 'code', 'failureClass', 'retryable'],
          properties: {
            type: { type: 'string' },
            title: { type: 'string' },
            status: { type: 'integer' },
            detail: { type: 'string' },
            code: { type: 'string' },
            params: { type: 'object' },
            failureClass: { type: 'string' },
            retryable: { type: 'boolean' },
            retryAfterMs: { type: 'integer' },
            correlationId: { type: 'string' },
          },
        },
      },
    },
  };
}

export function mcpTools(reg = registry()) {
  return reg
    .list()
    .filter(d => d.transports.mcp)
    .map(mcpTool)
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

const tsType = s => {
  if (!s || typeof s !== 'object') return 'unknown';
  if (Array.isArray(s.enum)) return s.enum.map(v => JSON.stringify(v)).join(' | ');
  switch (s.type) {
    case 'string':
      return 'string';
    case 'integer':
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'array':
      return `Array<${tsType(s.items)}>`;
    case 'object': {
      if (!s.properties) return '{ readonly [k: string]: unknown }';
      const req = new Set(s.required ?? []);
      return '{ ' + Object.keys(s.properties).map(k => `readonly ${/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k)}${req.has(k) ? '' : '?'}: ${tsType(s.properties[k])};`).join(' ') + ' }';
    }
    default:
      return 'unknown';
  }
};
export const pascal = n => n.replace(/(^|[._])([a-z])/g, (_, __, c) => c.toUpperCase());
export const camel = n => n.replace(/[._]([a-z])/g, (_, c) => c.toUpperCase());

export function sdkTs(reg = registry()) {
  const L = [
    '/* noema-academy SDK — generated from the operation registry (tools/gen/sdk-ts.mjs). Do not edit. */',
    '',
    'export interface Transport {',
    '  call<T>(operation: string, input: unknown, options?: { readonly idempotencyKey?: string }): Promise<T>;',
    '}',
    '',
  ];
  for (const d of reg.list()) L.push(`export type ${pascal(d.name)}Input = ${tsType(d.input)};`, `export type ${pascal(d.name)}Output = ${tsType(d.output)};`);
  L.push('', 'export function createClient(t: Transport) {', '  return {');
  for (const d of reg.list()) {
    const opts = d.kind === 'query' ? '' : ', options?: { readonly idempotencyKey?: string }';
    L.push(`    /** ${d.summary.replace(/\*\//g, '* /')} (${d.kind}) */`, `    ${camel(d.name)}: (input: ${pascal(d.name)}Input${opts}) => t.call<${pascal(d.name)}Output>(${JSON.stringify(d.name)}, input${d.kind === 'query' ? '' : ', options'}),`);
  }
  L.push('  };', '}', '');
  return L.join('\n');
}

export function docs(reg = registry()) {
  const byArea = new Map();
  for (const d of reg.list()) {
    const a = d.name.split('.')[0];
    if (!byArea.has(a)) byArea.set(a, []);
    byArea.get(a).push(d);
  }
  const files = {};
  const index = ['# noema-academy operations', '', 'Generated from the operation registry (`src/contracts/operations/`) by `tools/gen/docs.mjs`. Do not edit; run `npm run gen`.', '', '| Area | Operations |', '|---|---|'];
  for (const [a, ops] of [...byArea.entries()].sort()) {
    index.push(`| [${AREA_TITLE[a] ?? a}](${a}.md) | ${ops.length} |`);
    const out = [`# ${AREA_TITLE[a] ?? a}`, '', 'Generated from the operation registry. Do not edit.', ''];
    for (const d of ops) {
      const code = x => '`' + x + '`';
      out.push(
        `## ${code(d.name)}`,
        '',
        d.summary,
        '',
        '| | |',
        '|---|---|',
        `| Kind | ${d.kind} |`,
        `| Context | ${d.context} |`,
        `| Version | ${d.version} |`,
        `| HTTP | ${code(`${httpMethod(d)} ${httpPath(d)}`)} |`,
        `| MCP | ${d.transports.mcp ? code(mcpName(d)) : '—'} |`,
        `| Scopes | ${d.authorization.scopes.required.map(code).join(', ')} |`,
        `| Emits | ${d.emits.length ? d.emits.map(code).join(', ') : '—'} |`,
        `| Errors | ${[...new Set(d.errors)].sort().map(code).join(', ')} |`,
        `| Runs | ${d.runs} |`,
        '',
        'Input:',
        '',
        '```json',
        JSON.stringify(d.input, null, 2),
        '```',
        '',
        'Output:',
        '',
        '```json',
        JSON.stringify(d.output, null, 2),
        '```',
        '',
      );
      for (const ex of d.examples) out.push(`Example (${ex.audience}): ${ex.title}`, '', '```json', JSON.stringify(ex.input), '```', '');
    }
    files[`${a}.md`] = out.join('\n');
  }
  files['README.md'] = index.join('\n') + '\n';
  return files;
}

/** Every generated file: path → text. dist/ is built (never committed); docs/api/ is committed and checked. */
/** AsyncAPI 3.0 of the server's events (docs/adr/013): one channel per event type, each message a CloudEvents 1.0
    envelope whose `data` is the event's own schema from src/contracts/events/catalog.json. */
export function asyncapi(events = EVENT_CATALOG) {
  const envelope = {
    type: 'object',
    required: ['specversion', 'id', 'source', 'type', 'time', 'datacontenttype', 'data'],
    properties: {
      specversion: { const: '1.0' },
      id: { type: 'string' },
      source: { type: 'string' },
      type: { type: 'string' },
      subject: { type: 'string' },
      time: { type: 'string', format: 'date-time' },
      datacontenttype: { const: 'application/json' },
      tenantid: { type: 'string' },
      correlationid: { type: 'string' },
      traceparent: { type: 'string' },
    },
  };
  const channels = {};
  const operations = {};
  const messages = {};
  for (const e of [...events].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    messages[e.name] = {
      name: e.name,
      title: e.name,
      contentType: 'application/cloudevents+json',
      'x-context': e.context,
      'x-privacy': e.privacy,
      'x-emitted-by': [...e.from],
      payload: { allOf: [envelope, { type: 'object', properties: { type: { const: e.type }, data: e.schema } }] },
    };
    channels[e.name] = { address: e.type, messages: { [e.name]: { $ref: `#/components/messages/${e.name}` } } };
    operations[`receive${e.name}`] = { action: 'receive', channel: { $ref: `#/channels/${e.name}` } };
  }
  return {
    asyncapi: '3.0.0',
    info: { title: 'noema-academy events', version: '1.0.0', description: 'The events of noema-api and noema-worker (docs/adr/013): CloudEvents 1.0 envelopes.' },
    defaultContentType: 'application/cloudevents+json',
    channels,
    operations,
    components: { messages },
  };
}

export function all() {
  const reg = registry();
  const out = { 'dist/openapi.json': json(openapi(reg)), 'dist/mcp-tools.json': json(mcpTools(reg)), 'dist/sdk/noema-ops.ts': sdkTs(reg), 'dist/asyncapi.json': json(asyncapi()) };
  for (const [f, t] of Object.entries(docs(reg))) out['docs/api/' + f] = t;
  // the row-level security of the institutions' tables, from the same rules as authorize() (docs/adr/015)
  out['cloud/sql/institutions/090_policies.sql'] = renderRls();
  return out;
}
