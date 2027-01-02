import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cut, LIST_BUDGET, listed, sentences } from './listing.ts';
import { createRouter } from './router.ts';
import type { ConnectorEnv } from './env.ts';
import type { Tool, ToolContext } from './tool.ts';
import { TOOLS } from './tools/index.ts';
import type { JsonSchema } from './validate.ts';

// Codex's limits for a plugin's MCP tools (openai/codex issue 44308): 8,000 bytes a tool, 64,000 for all plugins together
const CODEX_TOOL_BYTES = 8_000;
const bytes = (x: unknown): number => new TextEncoder().encode(JSON.stringify(x)).length;

test('the compact list stays well under Codex’s budget, every tool listed, none over its per-tool cap', () => {
  const list = TOOLS.map(t => listed(t).definition);
  assert.equal(list.length, TOOLS.length);
  const total = list.reduce((n, d) => n + bytes(d), 0);
  assert.ok(total <= LIST_BUDGET, `compact tools/list is ${total} bytes (budget ${LIST_BUDGET})`);
  for (const d of list) assert.ok(bytes(d) < CODEX_TOOL_BYTES, `${d.name}: ${bytes(d)} bytes`);
  for (const n of ['noema_start_upload', 'noema_save_roadmap_translation', 'noema_finish_upload', 'noema_pipeline'])
    assert.ok(
      list.some(d => d.name === n),
      n,
    );
});

test('nothing is lost: every sentence a compact definition leaves out is in the text its answers carry', () => {
  const descs = (s: JsonSchema, out: string[] = []): string[] => {
    if (s.description) out.push(s.description);
    for (const v of Object.values(s.properties ?? {})) descs(v, out);
    if (s.items) descs(s.items, out);
    return out;
  };
  for (const t of TOOLS) {
    const l = listed(t),
      shown = [l.definition.description, ...descs(l.definition.inputSchema)].join(' ') + ' ' + l.more;
    for (const text of [t.definition.description, ...descs(t.definition.inputSchema)])
      for (const s of sentences(text)) assert.ok(shown.includes(s), `${t.definition.name}: lost “${s.slice(0, 80)}”`);
    assert.equal(l.definition.name, t.definition.name);
    assert.deepEqual(Object.keys(l.definition.inputSchema.properties ?? {}), Object.keys(t.definition.inputSchema.properties ?? {}));
    assert.deepEqual(l.definition.inputSchema.required, t.definition.inputSchema.required);
  }
});

test('cut keeps whole opening sentences; e.g. does not end a sentence', () => {
  assert.deepEqual(sentences('One thing, e.g. this. Two (e.g. "x"). Three.'), ['One thing, e.g. this.', 'Two (e.g. "x").', 'Three.']);
  assert.deepEqual(cut('Short one. Then a much longer second sentence.', 20), ['Short one.', 'Then a much longer second sentence.']);
  assert.deepEqual(cut('A first sentence that is too long.', 10, true), ['', 'A first sentence that is too long.']);
});

test('/mcp keeps the full texts; /mcp/compact lists the compact ones and adds the rest to each answer', async () => {
  const tool: Tool = {
    definition: {
      name: 'noema_demo',
      description:
        'Does the demo. ' +
        'It has a long explanation that the compact list leaves out and that goes on well past the cut of the listing. '
          .repeat(3)
          .replace(/\. It/g, ', and it'),
      inputSchema: {
        type: 'object',
        properties: { x: { type: 'string', description: 'A long argument description that goes on and on.' } },
      },
    },
    handler: () => Promise.resolve({ content: [{ type: 'text', text: '{"ok":true}' }] }),
  };
  const env = { config: { siteUrl: 'https://site.test', supabaseUrl: 'https://sb.test' } } as unknown as ConnectorEnv;
  const r = createRouter(env, [tool], () => ({}) as ToolContext);
  const ctx = () => ({}) as ToolContext;
  const full = (await r.dispatch({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, ctx)) as { result: { tools: Tool['definition'][] } };
  assert.equal(full.result.tools[0]?.description, tool.definition.description);
  const small = (await r.dispatch({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, ctx, true)) as {
    result: { tools: Tool['definition'][] };
  };
  assert.equal(small.result.tools[0]?.description, 'Does the demo. (More in its answer.)');
  assert.equal(JSON.stringify(small.result.tools[0].inputSchema.properties ?? {}), '{"x":{"type":"string"}}');
  const call = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'noema_demo', arguments: {} } };
  const a = (await r.dispatch(call, ctx, true)) as { result: { content: { text: string }[] } };
  assert.equal(a.result.content[0]?.text, '{"ok":true}', 'a JSON answer stays parseable');
  assert.match(
    a.result.content[1]?.text ?? '',
    /^About this tool: It has a long explanation[\s\S]*Arguments — x: A long argument description/,
  );
  const b = (await r.dispatch(call, ctx)) as { result: { content: unknown[] } };
  assert.equal(b.result.content.length, 1, '/mcp answers as before');
  // the compact endpoint signs in like /mcp, with its own protected resource
  const un = await r.handler(new Request('https://site.test/mcp/compact', { method: 'POST', body: '{}' }));
  assert.equal(un.status, 401);
  assert.match(un.headers.get('www-authenticate') ?? '', /oauth-protected-resource\/mcp\/compact"/);
  const prm = (await (await r.handler(new Request('https://site.test/.well-known/oauth-protected-resource/mcp/compact'))).json()) as {
    resource: string;
  };
  assert.equal(prm.resource, 'https://site.test/mcp/compact');
  const prm0 = (await (await r.handler(new Request('https://site.test/.well-known/oauth-protected-resource/mcp'))).json()) as {
    resource: string;
  };
  assert.equal(prm0.resource, 'https://site.test/mcp');
});
