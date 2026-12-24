/* The learner's own AI: the keys of this device, one JSON answer repaired by the model, a forced tool call that the model
   refuses (remembered per model), Gemini's JSON mode, research with its sources. A scripted AI stands for the vendors. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { AI, AiProviderId, ChatRequest, ChatResponse } from '../../../ports/ai.ts';
import type { KeyValueStore } from '../../../ports/storage.ts';
import { createAiService, type AiSettings } from './ai-service.ts';

/** A key-value store in a Map (the Storage port's KeyValueStore). */
function mapKv(): KeyValueStore {
  const m = new Map<string, string>();
  return {
    get: k => ok(m.get(k) ?? null),
    set: (k, v) => {
      m.set(k, v);
      return ok(undefined);
    },
    delete: k => {
      m.delete(k);
      return ok(undefined);
    },
    keys: (p = '') => ok([...m.keys()].filter(k => k.startsWith(p))),
  };
}
const USAGE = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 };
type Step = (r: ChatRequest) => ReturnType<AI['chat']>;
const answer = (provider: AiProviderId, o: Partial<ChatResponse>): ReturnType<AI['chat']> =>
  Promise.resolve(ok({ provider, model: 'm', content: [], text: '', toolCalls: [], stop: 'end', usage: USAGE, ...o }));

function setup(steps: Step[], settings: AiSettings = {}) {
  const device = mapKv(),
    session = mapKv(),
    seen: Array<{ provider: AiProviderId; key: string; r: ChatRequest }> = [];
  const svc = createAiService({
    device,
    session,
    settings: () => settings,
    chosenClaudeModel: () => '',
    fallbackGeminiKey: () => '',
    ai: (provider, key) => ({
      provider,
      chat: r => {
        seen.push({ provider, key, r });
        const s = steps.shift();
        if (!s) throw new Error('no more answers');
        return s(r);
      },
      models: () =>
        Promise.resolve(
          ok([
            { id: 'claude-opus-x', name: 'Opus' },
            { id: 'claude-sonnet-x', name: 'Sonnet' },
          ]),
        ),
    }),
  });
  return { svc, device, session, seen };
}
const KEY = 'sk-ant-api03-' + 'k'.repeat(40);
const SCHEMA = { type: 'object', required: ['n'], properties: { n: { type: 'integer', minimum: 1 } } };

test('the Claude key: for this tab, or remembered on this device; forgotten from both', () => {
  const { svc, device, session } = setup([]);
  svc.claudeKey.set('a1', ' ' + KEY + ' ', false);
  assert.equal(svc.claudeKey.get('a1'), KEY);
  assert.ok(!svc.claudeKey.remembered('a1'));
  svc.claudeKey.set('a1', KEY, true);
  assert.ok(svc.claudeKey.remembered('a1'));
  assert.deepEqual(session.get('noema-device:anthropicKey:a1'), ok(null));
  assert.deepEqual(svc.available('a1'), { claude: true, gemini: false });
  device.set('noema-device:geminiKey:a1', 'g');
  assert.equal(svc.pick('a1', 'gemini'), 'gemini');
  svc.claudeKey.forget('a1');
  assert.equal(svc.claudeKey.get('a1'), '');
  assert.equal(svc.pick('a1'), 'gemini');
});

test('no key at all → ai.no_key.any', async () => {
  const { svc } = setup([]);
  const r = await svc.json({ acc: 'a1', system: 's', prompt: 'p', schema: SCHEMA });
  assert.ok(!r.ok && r.error.code === 'ai.no_key.any');
});

test('Claude: a forced tool call, the newest Sonnet, the problems sent back until the answer is right', async () => {
  const { svc, seen } = setup([
    () => answer('claude', { toolCalls: [{ id: 't1', name: 'submit', input: { n: 0 } }], stop: 'tool_call' }),
    () => answer('claude', { toolCalls: [{ id: 't2', name: 'submit', input: { n: 3 } }], stop: 'tool_call' }),
  ]);
  svc.claudeKey.set('a1', KEY, true);
  const problems: string[][] = [];
  const r = await svc.json({ acc: 'a1', system: 'S', prompt: 'P', schema: SCHEMA, onRepair: e => problems.push([...e]) });
  assert.ok(r.ok);
  assert.deepEqual(r.value.data, { n: 3 });
  assert.equal(r.value.usage.input, 20);
  const first = seen[0];
  assert.ok(first);
  assert.equal(first.r.model, 'claude-sonnet-x');
  assert.deepEqual(first.r.toolChoice, { tool: 'submit' });
  assert.deepEqual(problems, [['$.n: ≥ 1']]);
  const last = seen[1]?.r.messages.at(-1)?.content[0];
  assert.ok(
    last?.type === 'text' &&
      /Your answer has these problems:\n- \$\.n: ≥ 1\nFix ALL of them and call the tool "submit" again/.test(last.text),
  );
});

test('a model that refuses a forced tool call is asked with tool choice auto, one without tools with the schema in the prompt; remembered', async () => {
  const unsupported = (feature: string): ReturnType<AI['chat']> =>
    Promise.resolve(err(new NoemaError('ai.unsupported', 'x', { params: { feature }, status: 400 })));
  const { svc, seen, device } = setup([
    () => unsupported('tool_choice'),
    () => unsupported('tools'),
    () => answer('claude', { text: 'Sure: {"n": 2}' }),
  ]);
  svc.claudeKey.set('a1', KEY, true);
  const r = await svc.json({ acc: 'a1', model: 'claude-x', system: 'S', prompt: 'P', schema: SCHEMA });
  assert.ok(r.ok && (r.value.data as { n: number }).n === 2);
  assert.equal(seen[1]?.r.toolChoice, 'auto');
  assert.ok(!seen[2]?.r.tools && /Answer with exactly one JSON object/.test(seen[2]?.r.system ?? ''));
  const mode = device.get('noema-device:claude-json-mode:claude-x');
  assert.ok(mode.ok && mode.value === 'text');
});

test('the answer still wrong after the repairs → ai.invalid with the problems; a cut answer is said so (Gemini, JSON mode)', async () => {
  const s = setup([() => answer('gemini', { text: '{"n": 0}' }), () => answer('gemini', { text: '{"n": ', stop: 'max_tokens' })], {
    apiKey: 'g-key',
  });
  const r = await s.svc.json({ acc: 'a1', system: 'S', prompt: 'P', schema: SCHEMA, repairs: 1 });
  assert.ok(!r.ok && r.error.code === 'ai.invalid');
  assert.equal(r.error.params['provider'], 'Gemini');
  assert.match(String(r.error.params['problems']), /cut off/);
  const g = s.seen[0]?.r;
  assert.ok(g?.json && g.temperature === 0.6 && g.model === 'gemini-flash-latest' && s.seen[0]?.key === 'g-key');
  const first = g.messages[0]?.content[0];
  assert.ok(first?.type === 'text' && /Return exactly one JSON object/.test(first.text));
});

test('research: Gemini with a web search, its sources', async () => {
  const s = setup(
    [r => answer('gemini', { text: 'brief', sources: [{ title: 'T', url: 'https://x' }], ...(r.webSearch ? {} : { text: 'no search' }) })],
    {
      apiKey: 'g',
    },
  );
  const r = await s.svc.research('a1', { system: 'S', prompt: 'P' });
  assert.ok(r.ok && r.value.text === 'brief' && r.value.sources[0]?.url === 'https://x');
});
