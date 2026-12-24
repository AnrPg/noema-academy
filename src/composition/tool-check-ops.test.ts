/// <reference types="node" />
/** learn.check_tool_task on the server's bus: the key only in the call's context, never kept with the receipt; one event; an
    institution's audit log, only from the published checks (T3); LocalStack refused here; a replayed key does not observe
    again; a link test records nothing (T19); a rate per person (T29); only the parts the assertions name are observed (T7). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { holdsNoSecret } from '../contracts/tool-task.ts';
import { NoemaError } from '../kernel/errors.ts';
import { err } from '../kernel/result.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { fakeTool } from '../adapters/memory/tool.ts';
import { memoryToolTasks } from '../adapters/storage/public-tool-tasks.ts';
import { memoryRateLimiter } from '../adapters/memory/rate-limiter.ts';
import type { ToolTaskSource } from '../ports/tool.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { handleTenancyOperations } from '../features/org/application/tenancy.ts';
import { handleAuditOperations } from '../features/compliance/application/audit.ts';
import { handleToolTaskOperations, type ToolCheckDeps } from '../features/tool-tasks/application/check.ts';
import { createToolRegistry } from './tool-tasks.ts';

const T0 = Date.UTC(2026, 11, 24, 9);
const SECRET = 'learner-secret-key-0123456789';

const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';
/** the blender pack as published: its task asks for a bevel of 0.1 (the device may claim something easier) */
const PACKS = {
  [`${PUBLISHER}/blender`]: {
    id: 'blender',
    activities: {
      format: 'noema.activities/v1',
      items: [
        {
          id: 'blender-bevel',
          runtime: 'tool-task@1',
          tool: 'fake@1',
          steps: [{ id: 's', text: 't', hints: ['h1', 'h2'], checks: ['bevel'] }],
          checks: [{ id: 'bevel', path: 'items[name=cube].value.bevel', op: 'range', min: 0.09, max: 0.11 }],
        },
      ],
    },
  },
};

function setup(extra: Partial<Pick<ToolCheckDeps, 'limiter' | 'concurrent'>> & { published?: ToolTaskSource | null; bevel?: number } = {}) {
  let n = 0;
  const outbox = memoryOutbox(() => T0);
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => T0 }, newId: () => `op${String(++n)}` });
  const store = memoryTenancy(outbox);
  const tool = fakeTool({ now: () => T0, secret: SECRET });
  tool.act(() => [{ name: 'cube', value: { bevel: extra.bevel ?? 0.1 } }]);
  const deps = { transact: store.transact, now: () => T0, newId: () => `id${String(++n).padStart(6, '0')}` };
  handleTenancyOperations(bus, deps);
  handleAuditOperations(bus, { transact: store.transact, now: () => T0 });
  const published = extra.published === undefined ? memoryToolTasks(PACKS) : extra.published;
  handleToolTaskOperations(bus, {
    ...deps,
    tools: createToolRegistry({ fetch: () => Promise.reject(new Error('none')), now: () => T0 }, [tool]),
    ...(published ? { published } : {}),
    ...(extra.limiter ? { limiter: extra.limiter } : {}),
    ...(extra.concurrent ? { concurrent: extra.concurrent } : {}),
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
    assertionsFrom: 'device',
  });
  assert.deepEqual(tool.lastParts(), ['items'], 'only the parts the assertions name are observed');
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

test('an institution’s task is graded with its published checks only: the audit log never holds a device grade (T3)', async () => {
  const { bus, outbox } = setup();
  const t = await bus.call<{ id: string }>('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, me());
  assert.ok(t.ok);
  const tenantId = t.value.data.id;
  const code = async (inp: unknown, key = KEY): Promise<string> => {
    const r = await bus.call('learn.check_tool_task', inp, me({ toolCredential: key }));
    return r.ok ? 'ok' : `${r.error.code} ${String(r.error.params.rule ?? '')}`.trim();
  };
  // the forged check of the review: one "exists" from the device, no hints, with a tenant: refused, never "passed"
  const forged = { ...input, tenantId, assertions: [{ id: 'x', path: 'items', op: 'exists' }], hintsUsed: 0 };
  assert.equal(await code(forged), 'input.constraint tool.published');
  assert.equal(await code({ ...forged, publisher: PUBLISHER, subject: 'not-published' }), 'input.constraint tool.published');
  const events = outbox.rows().length;
  const good = await bus.call<{ assertionsFrom: string; detail: string; score: number }>(
    'learn.check_tool_task',
    { ...forged, publisher: PUBLISHER, subject: 'blender', hintsUsed: 9 },
    me({ toolCredential: KEY }),
  );
  assert.ok(good.ok, good.ok ? '' : good.error.message);
  assert.deepEqual([good.value.data.assertionsFrom, good.value.data.detail], ['published', '+bevel']);
  assert.equal(good.value.data.score, 0.7225, 'hintsUsed clamped to the 2 hints the task has (0.85²)');
  assert.equal(outbox.rows().length, events + 1);
  assert.equal(await code({ ...forged, publisher: PUBLISHER, subject: 'blender' }, { kind: 'token', secret: 'wrong' }), 'tool.denied');
  const log = await bus.call<{ entries: { action: string; outcome: string; reasons: string[]; target?: string }[] }>(
    'audit.search',
    { tenantId, action: 'learn.check_tool_task' },
    me(),
  );
  assert.ok(log.ok, log.ok ? '' : log.error.message);
  assert.deepEqual(
    log.value.data.entries.map(e => [e.outcome, e.reasons, e.target]),
    [
      ['failed', ['tool.unpublished'], 'blender-bevel'],
      ['failed', ['tool.unpublished'], 'blender-bevel'],
      ['ok', ['passed'], 'blender-bevel'],
      ['failed', ['tool.denied'], 'blender-bevel'],
    ],
  );
  assert.ok(holdsNoSecret(JSON.stringify(log.value), [SECRET, 'wrong']));
  // a deployment that cannot read published packs cannot grade an institution's task at all
  const blind = setup({ published: null });
  const r = await blind.bus.call(
    'learn.check_tool_task',
    { ...forged, publisher: PUBLISHER, subject: 'blender' },
    me({ toolCredential: KEY }),
  );
  assert.ok(!r.ok && r.error.code === 'input.constraint');
});

test('a task that names its pack is graded with the pack’s checks; a store that fails refuses, never falls back (T2, T3)', async () => {
  const { bus } = setup({ bevel: 0.5 });
  // the device claims an easier check: the published one decides
  const easy = { ...input, assertions: [{ id: 'cube', path: 'items[name=cube]', op: 'exists' }], hintsUsed: 0 };
  const pub = await bus.call<{ passed: boolean; detail: string; assertionsFrom: string }>(
    'learn.check_tool_task',
    { ...easy, publisher: PUBLISHER, subject: 'blender' },
    me({ toolCredential: KEY }),
  );
  assert.ok(pub.ok, pub.ok ? '' : pub.error.message);
  assert.deepEqual([pub.value.data.passed, pub.value.data.detail, pub.value.data.assertionsFrom], [false, '-bevel', 'published']);
  assert.equal(pub.value.provenance['assertions'], 'published');
  assert.match(String(pub.value.provenance['pack']), /^[0-9a-f]{64}$/);
  // a pack that names itself but is not published: refused (the device's list is not graded in its place)
  const named = await bus.call(
    'learn.check_tool_task',
    { ...easy, publisher: PUBLISHER, subject: 'my-own-pack' },
    me({ toolCredential: KEY }),
  );
  assert.ok(!named.ok && named.error.code === 'input.constraint');
  // a learner's own local pack (no publisher): the device's list, marked so in the answer and in the event
  const local = await bus.call<{ passed: boolean; assertionsFrom: string }>('learn.check_tool_task', easy, me({ toolCredential: KEY }));
  assert.ok(local.ok);
  assert.deepEqual([local.value.data.passed, local.value.data.assertionsFrom], [true, 'device']);
  assert.equal(local.value.provenance['assertions'], 'device');
  const other = await bus.call(
    'learn.check_tool_task',
    { ...easy, tool: 'aws@1', publisher: PUBLISHER, subject: 'blender' },
    me({ toolCredential: KEY }),
  );
  assert.ok(!other.ok && other.error.code === 'input.constraint', 'the published task names another tool');
  const half = await bus.call('learn.check_tool_task', { ...easy, publisher: PUBLISHER }, me({ toolCredential: KEY }));
  assert.ok(!half.ok && half.error.code === 'input.invalid', 'publisher without subject');
  const failing: ToolTaskSource = {
    find: () => Promise.resolve(err(new NoemaError('dependency.unavailable', 'down', { retryable: true }))),
  };
  const down = setup({ published: failing });
  const d = await down.bus.call(
    'learn.check_tool_task',
    { ...easy, publisher: PUBLISHER, subject: 'blender' },
    me({ toolCredential: KEY }),
  );
  assert.ok(!d.ok && d.error.code === 'dependency.unavailable');
});

test('a link test (probe): one assertion, no event, no audit entry; never with a pack or an institution (T19)', async () => {
  const { bus, outbox } = setup();
  const probe = {
    activityId: 'link-test',
    tool: 'fake@1',
    environment: 'real',
    assertions: [{ id: 'linked', path: 'items', op: 'exists' }],
    hintsUsed: 0,
    probe: true,
  };
  const r = await bus.call<{ passed: boolean; probe: boolean }>('learn.check_tool_task', probe, me({ toolCredential: KEY }));
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  assert.deepEqual([r.value.data.passed, r.value.data.probe, r.value.receipt.events], [true, true, []]);
  assert.equal(outbox.rows().length, 0, 'no event for the analytics');
  const bad = await bus.call('learn.check_tool_task', { ...probe, tenantId: 'tn_abcdefgh' }, me({ toolCredential: KEY }));
  assert.ok(!bad.ok && bad.error.code === 'input.invalid');
  const wrong = await bus.call('learn.check_tool_task', probe, me({ toolCredential: { kind: 'token', secret: 'wrong' } }));
  assert.ok(!wrong.ok && wrong.error.code === 'tool.denied');
});

test('a rate of its own per person (T29): over it, rate.limited with when to retry', async () => {
  const { bus } = setup({ limiter: memoryRateLimiter({ name: 'tool_checks', limit: 2, windowSec: 60 }, () => T0) });
  const codes: string[] = [];
  for (let k = 0; k < 3; k++) {
    const r = await bus.call('learn.check_tool_task', input, me({ toolCredential: KEY }));
    codes.push(r.ok ? 'ok' : r.error.code);
  }
  assert.deepEqual(codes, ['ok', 'ok', 'rate.limited']);
  const other = await bus.call('learn.check_tool_task', input, {
    principal: { id: 'nikos', kind: 'learner', scopes: ['learn:*'] },
    toolCredential: KEY,
  });
  assert.ok(other.ok, 'another person has a rate of their own');
});

test('a tool whose hosts differ per learner: the host must be the vendor’s, queries read-only, the scope its own', async () => {
  const { bus } = setup();
  const code = async (inp: unknown): Promise<string> => {
    const r = await bus.call('learn.check_tool_task', inp, me({ toolCredential: { kind: 'token', secret: 'dapi-x' } }));
    return r.ok ? 'ok' : `${r.error.code} ${String(r.error.params.rule ?? '')}`.trim();
  };
  const dbx = {
    ...input,
    tool: 'databricks@1',
    environment: 'free-account',
    assertions: [{ id: 'w', path: 'warehouses[*]', op: 'count', min: 1 }],
  };
  assert.equal(await code(dbx), 'input.invalid tool.host');
  assert.equal(await code({ ...dbx, host: 'metadata.google.internal' }), 'input.invalid tool.host');
  assert.equal(await code({ ...dbx, host: 'dbc-1.cloud.databricks.com.evil.io' }), 'input.invalid tool.host');
  assert.equal(
    await code({ ...dbx, host: 'dbc-1.cloud.databricks.com', queries: [{ id: 'q', sql: 'DELETE FROM t' }] }),
    'input.invalid tool.sql',
  );
  assert.equal(await code({ ...dbx, host: 'dbc-1.cloud.databricks.com', scope: 'ri.x' }), 'input.invalid');
  assert.equal(
    await code({ ...dbx, host: 'dbc-1.cloud.databricks.com', assertions: [{ id: 'w', path: 'warehouses[*].colour', op: 'exists' }] }),
    'input.invalid',
    'a path the snapshot does not have',
  );
  // a valid call reaches the network (refused here: no network in this test)
  assert.equal(await code({ ...dbx, host: 'dbc-1.cloud.databricks.com' }), 'tool.unreachable');
});
