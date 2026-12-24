/// <reference types="node" />
/** The tools of tool-task@1: the adapters agree with the catalogue, and the gateway runs a check where the catalogue says. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ok } from '../kernel/result.ts';
import { TOOL_CATALOG } from '../contracts/tool-task.ts';
import { fakeTool } from '../adapters/memory/tool.ts';
import type { ToolCheckRequest } from '../ports/tool.ts';
import { TOOL_ADAPTERS, createToolGateway, createToolRegistry } from './tool-tasks.ts';

const deps = { fetch: () => Promise.reject(new Error('no network in this test')), now: () => 0 };

test('every tool of the catalogue has an adapter, and each describes itself as the catalogue does', () => {
  assert.deepEqual(Object.keys(TOOL_ADAPTERS).sort(), Object.keys(TOOL_CATALOG).sort());
  const reg = createToolRegistry(deps);
  for (const id of Object.keys(TOOL_CATALOG)) assert.deepEqual(reg.get(id)?.describe(), TOOL_CATALOG[id]);
  assert.equal(reg.get('nope@1'), null);
});

const req = (environment: 'localstack' | 'real'): ToolCheckRequest => ({
  activityId: 'a1',
  tool: 'fake@1',
  environment,
  assertions: [{ id: 'cube', path: 'items[name=cube]', op: 'exists' }],
  hintsUsed: 1,
});

test('the gateway: LocalStack is observed on the device; a real account goes through our API with a saved credential', async () => {
  const fake = fakeTool();
  fake.act(() => [{ name: 'cube', value: 1 }]);
  const asked: ToolCheckRequest[] = [];
  let saved = false;
  const g = createToolGateway({
    registry: createToolRegistry(deps, [fake]),
    remote: r => {
      asked.push(r);
      return Promise.resolve(ok({ score: 1, passed: true, detail: '+cube', results: [] }));
    },
    hasCredential: () => saved,
  });
  assert.ok(g.available('fake@1', 'localstack'));
  const local = await g.check(req('localstack'));
  assert.ok(local.ok && local.value.passed && local.value.score === 0.85);
  assert.equal(asked.length, 0);
  assert.equal(g.available('fake@1', 'real'), false);
  const none = await g.check(req('real'));
  assert.ok(!none.ok && none.error.code === 'tool.credential_missing');
  saved = true;
  assert.ok(g.available('fake@1', 'real'));
  const remote = await g.check(req('real'));
  assert.ok(remote.ok && remote.value.passed);
  assert.equal(asked.length, 1);
  // Noema creates nothing in a learner's real account by itself, and removes nothing there
  const p = await g.prepare('a1', 'fake@1', 'real', { items: [{ name: 'x' }] });
  assert.ok(p.ok && p.value.created.length === 0);
  const unknown = await g.check({ ...req('localstack'), tool: 'nope@1' });
  assert.ok(!unknown.ok && unknown.error.code === 'plugin.unknown');
});

test('the gateway without our API: a real account is not available, LocalStack still is', async () => {
  const g = createToolGateway({ registry: createToolRegistry(deps, [fakeTool()]), remote: null, hasCredential: () => true });
  assert.equal(g.available('fake@1', 'real'), false);
  assert.ok(g.available('fake@1', 'localstack'));
  const r = await g.check(req('real'));
  assert.ok(!r.ok && r.error.code === 'dependency.unavailable');
  const p = await g.prepare('a1', 'fake@1', 'localstack', { items: [{ name: 'cube', value: 2 }] });
  assert.ok(p.ok);
  const x = await g.reset('fake@1', 'localstack', p.value);
  assert.ok(x.ok && x.value.removed.length === 1);
});
