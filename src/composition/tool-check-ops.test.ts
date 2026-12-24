/// <reference types="node" />
/** learn.check_tool_task on the server's bus: the key only in the call's context, never kept with the receipt; one event; an
    institution's audit log; LocalStack refused here; a replayed key does not observe again. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { holdsNoSecret } from '../contracts/tool-task.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { fakeTool } from '../adapters/memory/tool.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { handleTenancyOperations } from '../features/org/application/tenancy.ts';
import { handleAuditOperations } from '../features/compliance/application/audit.ts';
import { handleToolTaskOperations } from '../features/tool-tasks/application/check.ts';
import { createToolRegistry } from './tool-tasks.ts';

const T0 = Date.UTC(2026, 11, 24, 9);
const SECRET = 'learner-secret-key-0123456789';

function setup() {
  let n = 0;
  const outbox = memoryOutbox(() => T0);
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => T0 }, newId: () => `op${String(++n)}` });
  const store = memoryTenancy(outbox);
  const tool = fakeTool({ now: () => T0, secret: SECRET });
  tool.act(() => [{ name: 'cube', value: { bevel: 0.1 } }]);
  const deps = { transact: store.transact, now: () => T0, newId: () => `id${String(++n).padStart(6, '0')}` };
  handleTenancyOperations(bus, deps);
  handleAuditOperations(bus, { transact: store.transact, now: () => T0 });
  handleToolTaskOperations(bus, {
    ...deps,
    tools: createToolRegistry({ fetch: () => Promise.reject(new Error('none')), now: () => T0 }, [tool]),
  });
  return { bus, outbox, tool };
}
const me = (extra: Partial<CallContext> = {}): CallContext => ({
  principal: { id: 'maria', kind: 'learner', scopes: ['learn:*', 'org:write', 'audit:read'] },
  ...extra,
});
const input = {
  activityId: 'blender-bevel',
  tool: 'fake@1',
  environment: 'real',
  assertions: [
    { id: 'cube', path: 'items[name=cube]', op: 'exists' },
    { id: 'bevel', path: 'items[name=cube].value.bevel', op: 'range', min: 0.09, max: 0.11 },
  ],
  hintsUsed: 1,
};
const KEY = { kind: 'token' as const, secret: SECRET };

test('a check in the learner’s own account: graded, one event with ids and counts, the key nowhere', async () => {
  const { bus, outbox, tool } = setup();
  const r = await bus.call<{ score: number; passed: boolean; detail: string }>(
    'learn.check_tool_task',
    input,
    me({ toolCredential: KEY, idempotencyKey: 'k1' }),
  );
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  assert.equal(r.value.data.passed, true);
  assert.equal(r.value.data.score, 0.85);
  assert.equal(r.value.data.detail, '+cube +bevel');
  assert.match(String(r.value.provenance['snapshot']), /^[0-9a-f]{64}$/);
  const rows = outbox.rows();
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.ok(row);
  assert.equal(row.event.type, 'noema.learn.ToolTaskChecked.v1');
  assert.deepEqual(row.event.data, {
    activityId: 'blender-bevel',
    tool: 'fake@1',
    environment: 'real',
    passed: true,
    score: 0.85,
    held: 2,
    total: 2,
  });
  assert.ok(holdsNoSecret(JSON.stringify([r.value, rows]), [SECRET]));
  // the same key again: the first receipt, no second observation and no second event
  const calls = tool.calls();
  const again = await bus.call('learn.check_tool_task', input, me({ toolCredential: KEY, idempotencyKey: 'k1' }));
  assert.ok(again.ok && again.value.receipt.replayed);
  assert.equal(tool.calls(), calls);
  assert.equal(outbox.rows().length, 1);
});

test('refused: no key, a wrong key, LocalStack (the device checks it), an unknown tool, a bad assertion', async () => {
  const { bus, outbox } = setup();
  const code = async (inp: unknown, ctx: CallContext): Promise<string> => {
    const r = await bus.call('learn.check_tool_task', inp, ctx);
    return r.ok ? 'ok' : r.error.code;
  };
  assert.equal(await code(input, me()), 'tool.credential_missing');
  assert.equal(await code(input, me({ toolCredential: { kind: 'token', secret: 'wrong' } })), 'tool.denied');
  assert.equal(
    await code({ ...input, environment: 'localstack' }, me({ toolCredential: KEY })),
    'input.invalid',
    'the schema takes real or free-account only',
  );
  assert.equal(await code({ ...input, tool: 'nope@1' }, me({ toolCredential: KEY })), 'plugin.unknown');
  assert.equal(
    await code({ ...input, assertions: [{ id: 'x', path: 'other.thing', op: 'exists' }] }, me({ toolCredential: KEY })),
    'input.invalid',
  );
  assert.equal(outbox.rows().length, 0);
});

test('an institution’s task: the check is in the tenant’s audit log, a failed one with its reason code only', async () => {
  const { bus } = setup();
  const t = await bus.call<{ id: string }>('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, me());
  assert.ok(t.ok);
  const tenantId = t.value.data.id;
  const good = await bus.call('learn.check_tool_task', { ...input, tenantId }, me({ toolCredential: KEY }));
  assert.ok(good.ok);
  const bad = await bus.call('learn.check_tool_task', { ...input, tenantId }, me({ toolCredential: { kind: 'token', secret: 'wrong' } }));
  assert.ok(!bad.ok && bad.error.code === 'tool.denied');
  const log = await bus.call<{ entries: { action: string; outcome: string; reasons: string[]; target?: string }[] }>(
    'audit.search',
    { tenantId, action: 'learn.check_tool_task' },
    me(),
  );
  assert.ok(log.ok, log.ok ? '' : log.error.message);
  assert.deepEqual(
    log.value.data.entries.map(e => [e.outcome, e.reasons, e.target]),
    [
      ['ok', ['passed'], 'blender-bevel'],
      ['failed', ['tool.denied'], 'blender-bevel'],
    ],
  );
  assert.ok(holdsNoSecret(JSON.stringify(log.value), [SECRET, 'wrong']));
});
