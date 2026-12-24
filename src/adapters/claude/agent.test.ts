/* The Claude code agent: the turn's request (container, skill, server tools, the app's tools, caching on the newest user
   turn), the answer's blocks → steps, tool calls, output files, stop and usage; the skill uploaded once and remembered;
   the refusals the pack builder works around; the transcript's messages. A fake Messages API behind fetch. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoemaError } from '../../kernel/errors.ts';
import { memoryStorage } from '../memory/storage.ts';
import { claudeAgent, stepOf, withCache } from './agent.ts';

const J = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const instant = async (): Promise<void> => {};

function fake(route: (url: string, init: RequestInit) => Response) {
  const sent: Array<{ url: string; init: RequestInit }> = [];
  const store = memoryStorage().kv;
  const agent = claudeAgent({
    apiKey: 'sk-ant-test',
    store,
    sleep: instant,
    fetch: (url, init) => {
      sent.push({ url, init });
      return Promise.resolve(route(url, init));
    },
  });
  return { agent, sent, store };
}

test('a turn: the request, then the answer’s steps, tool calls, files, stop and usage', async () => {
  const { agent, sent } = fake(() =>
    J(200, {
      stop_reason: 'tool_use',
      container: { id: 'cont_9' },
      usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 2, server_tool_use: { web_search_requests: 3 } },
      content: [
        { type: 'text', text: 'Looking\nmore' },
        { type: 'server_tool_use', name: 'web_search', input: { query: 'heart' } },
        { type: 'server_tool_use', name: 'bash_code_execution', input: { command: 'python3 make_pack.py' } },
        { type: 'bash_code_execution_tool_result', content: { content: [{ file_id: 'file_out' }] } },
        { type: 'tool_use', id: 'tu1', name: 'noema_web_image', input: { url: 'https://x/a.png' } },
      ],
    }),
  );
  const first = agent.firstMessage({
    text: 'Make it',
    files: [{ fileId: 'f1', name: 'a.pdf', type: 'application/pdf' }],
    pdfAsDocuments: false,
  });
  const r = await agent.turn({
    model: 'claude-x',
    system: 'SYS',
    skillId: 'sk1',
    containerId: null,
    tools: [{ name: 'noema_web_image', description: 'd', inputSchema: { type: 'object' } }],
    webSearch: 20,
    webFetch: null,
    transcript: [first],
  });
  assert.ok(r.ok);
  const body = JSON.parse(sent[0]?.init.body as string) as Record<string, unknown>;
  assert.deepEqual(body['container'], { skills: [{ type: 'custom', skill_id: 'sk1', version: 'latest' }] });
  assert.deepEqual(
    (body['tools'] as Array<{ name: string }>).map(t => t.name),
    ['code_execution', 'web_search', 'noema_web_image'],
  );
  assert.deepEqual(body['messages'], [
    {
      role: 'user',
      content: [
        { type: 'text', text: 'Make it' },
        { type: 'container_upload', file_id: 'f1', cache_control: { type: 'ephemeral' } },
      ],
    },
  ]);
  const t = r.value;
  assert.equal(t.stop, 'tool_call');
  assert.equal(t.containerId, 'cont_9');
  assert.deepEqual(t.outputFiles, ['file_out']);
  assert.deepEqual(t.toolCalls, [{ id: 'tu1', name: 'noema_web_image', input: { url: 'https://x/a.png' } }]);
  assert.deepEqual(t.usage, { input: 10, output: 5, cacheRead: 2, cacheWrite: 0, searches: 3 });
  assert.deepEqual(
    t.steps.map(s => s.kind),
    ['text', 'search', 'command', 'tool'],
  );
  assert.equal(t.text, 'Looking\nmore');
  assert.deepEqual(agent.pendingCalls(t.message), t.toolCalls);
});

test('caching: only the newest user turn keeps a breakpoint; steps of the blocks', () => {
  const ms = withCache([
    { role: 'user', content: [{ type: 'text', text: 'a', cache_control: { type: 'ephemeral' } }] },
    { role: 'assistant', content: [{ type: 'text', text: 'b' }] },
    { role: 'user', content: [{ type: 'text', text: 'c' }] },
  ]);
  assert.deepEqual(ms[0], { role: 'user', content: [{ type: 'text', text: 'a' }] });
  assert.deepEqual(ms[2], { role: 'user', content: [{ type: 'text', text: 'c', cache_control: { type: 'ephemeral' } }] });
  assert.deepEqual(stepOf({ type: 'server_tool_use', name: 'text_editor_code_execution', input: { command: 'view', path: '/a/b.md' } }), {
    kind: 'file',
    view: true,
    path: '/a/b.md',
  });
  assert.equal(stepOf({ type: 'text', text: '  ' }), null);
});

test('the skill: found by its name, a new version when the zip changed, remembered for this key', async () => {
  const calls: string[] = [];
  const { agent, store } = fake((url, init) => {
    calls.push((init.method ?? 'GET') + ' ' + url.replace('https://api.anthropic.com', ''));
    if (url.includes('/v1/skills?')) return J(200, { data: [{ id: 'skill_7', display_title: 'noema-pack-builder' }] });
    return J(200, { id: 'skill_7' });
  });
  const steps: string[] = [];
  const r = await agent.ensureSkill('noema-pack-builder', new Blob(['v1']), s => steps.push(s));
  assert.ok(r.ok && r.value === 'skill_7');
  assert.deepEqual(calls, ['GET /v1/skills?source=custom&limit=100', 'POST /v1/skills/skill_7/versions']);
  assert.deepEqual(steps, ['updating']);
  const kept = store.keys('noema-device:claudeSkill:');
  assert.ok(kept.ok && kept.value.length === 1);
  calls.length = 0;
  const again = await agent.ensureSkill('noema-pack-builder', new Blob(['v1']));
  assert.ok(again.ok);
  assert.deepEqual(calls, ['GET /v1/skills/skill_7']);
});

test('refusals the pack builder works around; a failure keeps its code', async () => {
  const { agent } = fake(() => J(401, { error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
  assert.deepEqual(agent.refusals(new NoemaError('ai.api', 'container_upload is not supported', { status: 400 })), ['pdf_in_container']);
  assert.deepEqual(agent.refusals(new NoemaError('ai.api', 'web_search tool is not supported', { status: 400 })), [
    'pdf_in_container',
    'web_search',
  ]);
  assert.deepEqual(agent.refusals(new NoemaError('ai.api', 'container expired', { status: 404 })), ['container_gone']);
  assert.deepEqual(agent.refusals(new NoemaError('ai.api', 'boom', { status: 500 })), []);
  const r = await agent.upload(new Blob(['x']), 'a.txt');
  assert.ok(!r.ok && r.error.code === 'ai.unauthorized');
  const tr = agent.toolResults([
    { callId: 'a', text: 'ok', image: { mediaType: 'image/jpeg', data: 'PV' } },
    { callId: 'b', text: 'no', isError: true },
  ]) as { content: unknown[] };
  assert.deepEqual(tr.content[1], { type: 'tool_result', tool_use_id: 'b', is_error: true, content: 'no' });
});
