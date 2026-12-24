#!/usr/bin/env node
/* The generators of the operation registry (tools/gen, docs/adr/011): deterministic (two runs, the same bytes), the golden
   files of tests/fixtures/gen/ (OpenAPI and the MCP tool list) and docs/api/ (and the generated policies in cloud/sql/) unchanged, OpenAPI well formed (3.2.0, unique
   operationIds, a GET per query and a POST per command or job, every $ref resolves, a problem response per error code),
   the MCP list sorted with valid names and annotations, and the SDK type-checks.
   Run: node --experimental-strip-types --no-warnings tests/gen_golden.mjs [--update]  (npm run test:gen) */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { all, asyncapi, openapi, mcpTools, registry } from '../tools/gen/lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GOLD = path.join(ROOT, 'tests', 'fixtures', 'gen');
let failed = 0;
const ok = (cond, what) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`);
  if (!cond) failed++;
};

const a = all(),
  b = all();
ok(JSON.stringify(a) === JSON.stringify(b), 'two generations give the same bytes');

const golden = { 'openapi.json': a['dist/openapi.json'], 'mcp-tools.json': a['dist/mcp-tools.json'] };
if (process.argv.includes('--update')) {
  fs.mkdirSync(GOLD, { recursive: true });
  for (const [f, t] of Object.entries(golden)) fs.writeFileSync(path.join(GOLD, f), t);
  console.log('golden files written');
}
for (const [f, t] of Object.entries(golden)) ok(fs.existsSync(path.join(GOLD, f)) && fs.readFileSync(path.join(GOLD, f), 'utf8') === t, `golden ${f} unchanged (after a deliberate change: --update)`);
for (const [f, t] of Object.entries(a)) if (f.startsWith('docs/api/') || f.startsWith('cloud/sql/')) ok(fs.readFileSync(path.join(ROOT, f), 'utf8') === t, `${f} in step (npm run gen)`);

const aa = asyncapi();
ok(aa.asyncapi === '3.0.0' && Object.keys(aa.channels).length > 0, 'AsyncAPI 3.0.0 with a channel per event');
ok(Object.values(aa.channels).every(c => /^noema\.[a-z]+\.[A-Za-z][A-Za-z0-9_.]*\.v[1-9][0-9]*$/.test(c.address)), 'every channel address is a CloudEvents type');
ok(Object.values(aa.operations).every(o => aa.channels[o.channel.$ref.split('/').pop()]), 'every operation names a channel');

const reg = registry();
const spec = openapi(reg);
ok(spec.openapi === '3.2.0', 'OpenAPI 3.2.0');
const ids = [];
for (const [p, item] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(item)) {
    ids.push(op.operationId);
    const d = reg.describe(op.operationId);
    ok(d.ok && (method === 'get') === (d.value.kind === 'query' && !d.value.sensitiveInput), `${p}: ${method} fits ${op.operationId}`);
    if (d.ok) for (const code of d.value.errors) ok(Object.values(op.responses).some(r => r.description.split(', ').includes(code)), `${op.operationId}: a response for ${code}`);
  }
}
ok(new Set(ids).size === ids.length && ids.length === reg.list().filter(d => d.transports.http).length, `${ids.length} unique operationIds`);
const refs = JSON.stringify(spec).match(/"\$ref":"[^"]+"/g) ?? [];
ok(refs.every(r => spec.components.schemas[r.split('/').pop().replace('"', '')]), 'every $ref resolves');

const tools = mcpTools(reg);
ok(tools.map(t => t.name).join() === [...tools.map(t => t.name)].sort().join(), 'MCP tools/list sorted');
ok(tools.every(t => /^noema_[a-z0-9_]+$/.test(t.name) && t.inputSchema.type === 'object' && t.outputSchema.type === 'object' && typeof t.annotations.readOnlyHint === 'boolean'), 'MCP names, schemas and annotations');

// every MCP outputSchema and HTTP success schema is the envelope: an operation's own example, enveloped, passes it
{
  const { default: Ajv2020 } = await import('ajv/dist/2020.js');
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  const at = '2026-12-22T00:00:00.000Z';
  for (const t of tools) {
    const d = reg.describe(t.title);
    const check = ajv.compile(t.outputSchema);
    const good = (d.ok ? d.value.examples : []).filter(x => x.output !== undefined).every(x =>
      check({ data: x.output, receipt: { operation: t.title, version: '1.0.0', correlationId: 'c', at, events: [], replayed: false }, reasons: [], nextActions: [], warnings: [], provenance: {} }),
    );
    ok(good && !check(d.ok ? (d.value.examples.find(x => x.output !== undefined)?.output ?? {}) : {}), `${t.name}: outputSchema is the envelope of its data`);
  }
  for (const [p, item] of Object.entries(spec.paths))
    for (const op of Object.values(item)) {
      const s = Object.entries(op.responses).find(([c]) => c.startsWith('2'))?.[1].content['application/json'].schema;
      ok(s && s.properties.data === reg.describe(op.operationId).value?.output, `${p}: the success response carries the operation's data schema`);
    }
}

const tmp = fs.mkdtempSync(path.join(ROOT, 'node_modules', '.gen-'));
fs.writeFileSync(path.join(tmp, 'sdk.ts'), a['dist/sdk/noema-ops.ts']);
try {
  execFileSync(process.execPath, [path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit', '--ignoreConfig', '--strict', '--target', 'es2022', '--module', 'esnext', path.join(tmp, 'sdk.ts')], { stdio: 'pipe' });
  ok(true, 'the SDK type-checks (tsc --strict)');
} catch (e) {
  ok(false, 'the SDK type-checks: ' + String(e.stdout));
}
fs.rmSync(tmp, { recursive: true, force: true });

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log('gen_golden: all passed');
