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
import { memoryToolTasks } from '../adapters/memory/tool-tasks.ts';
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
    version: '2.0.0',
    activities: {
      format: 'noema.activities/v1',
      items: [
        {
          id: 'blender-bevel',
          runtime: 'tool-task@1',
          tool: 'fake@1',
          environments: ['localstack', 'real'],
          steps: [{ id: 's', text: 't', hints: ['h1', 'h2'], checks: ['bevel'] }],
          checks: [{ id: 'bevel', path: 'items[name=cube].value.bevel', op: 'range', min: 0.09, max: 0.11 }],
        },
      ],
    },
  },
};

function setup(
  extra: Partial<Pick<ToolCheckDeps, 'limiter' | 'concurrent' | 'now'>> & { published?: ToolTaskSource | null; bevel?: number } = {},
) {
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
    ...(extra.now ? { now: extra.now } : {}),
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

type Answer = {
  passed: boolean;
  results: { id: string; ok: boolean; found: number; got?: string }[];
  pack?: { sha256: string; version?: string; differs: boolean };
};

test('T28: a replayed check answers ok and found per assertion, never got; the first answer keeps got', async () => {
  const { bus, tool } = setup();
  const first = await bus.call<Answer>('learn.check_tool_task', input, me({ toolCredential: KEY, idempotencyKey: 'r1' }));
  assert.ok(first.ok, first.ok ? '' : first.error.message);
  assert.ok(
    first.value.data.results.some(r => r.got !== undefined),
    'the first answer shows what is there now',
  );
  const calls = tool.calls();
  const again = await bus.call<Answer>('learn.check_tool_task', input, me({ toolCredential: KEY, idempotencyKey: 'r1' }));
  assert.ok(again.ok);
  assert.equal(again.value.receipt.replayed, true);
  assert.equal(again.value.receipt.reduced, true);
  assert.equal(tool.calls(), calls, 'no second observation');
  assert.deepEqual(
    again.value.data.results,
    first.value.data.results.map(r => {
      const c = { ...r };
      delete c.got;
      return c;
    }),
  );
  assert.equal(again.value.data.passed, first.value.data.passed);
  assert.ok(!JSON.stringify(again.value).includes('"got"'));
});

test('U5: a check refused for its published pack says why (params.reason) and is never retryable; a store down for now is', async () => {
  const easy = { ...input, assertions: [{ id: 'cube', path: 'items[name=cube]', op: 'exists' }], hintsUsed: 0 };
  const named = { ...easy, publisher: PUBLISHER, subject: 'blender' };
  const reasonOf = (r: { ok: boolean; error?: NoemaError }): [string, unknown, unknown, boolean] =>
    r.ok || !r.error ? ['ok', null, null, false] : [r.error.code, r.error.params.rule, r.error.params.reason, r.error.retryable];
  const { bus } = setup();
  assert.deepEqual(
    reasonOf(await bus.call('learn.check_tool_task', { ...easy, publisher: PUBLISHER, subject: 'my-own' }, me({ toolCredential: KEY }))),
    ['input.constraint', 'tool.published', 'no-task', false],
  );
  assert.deepEqual(reasonOf(await bus.call('learn.check_tool_task', { ...named, tool: 'aws@1' }, me({ toolCredential: KEY }))), [
    'input.constraint',
    'tool.published',
    'other-tool',
    false,
  ]);
  const none = setup({ published: null });
  assert.deepEqual(reasonOf(await none.bus.call('learn.check_tool_task', named, me({ toolCredential: KEY }))), [
    'input.constraint',
    'tool.published',
    'no-source',
    false,
  ]);
  const big: ToolTaskSource = {
    find: () => Promise.resolve(err(new NoemaError('dependency.unavailable', 'the published pack is larger than 8 MB'))),
  };
  assert.deepEqual(reasonOf(await setup({ published: big }).bus.call('learn.check_tool_task', named, me({ toolCredential: KEY }))), [
    'input.constraint',
    'tool.published',
    'unreadable',
    false,
  ]);
  const down: ToolTaskSource = { find: () => Promise.resolve(err(new NoemaError('dependency.unavailable', 'down', { retryable: true }))) };
  assert.deepEqual(reasonOf(await setup({ published: down }).bus.call('learn.check_tool_task', named, me({ toolCredential: KEY }))), [
    'dependency.unavailable',
    undefined,
    undefined,
    true,
  ]);
});

test('U6: a published grade names its pack, and says when the device’s copy of the course differs from it', async () => {
  const { bus } = setup();
  const same = {
    ...input,
    publisher: PUBLISHER,
    subject: 'blender',
    // the device's copy: the same checks (a translated label changes nothing) and the same version
    assertions: [{ id: 'bevel', label: 'Фаска', path: 'items[name=cube].value.bevel', op: 'range', min: 0.09, max: 0.11 }],
    packVersion: '2.0.0',
  };
  const a = await bus.call<Answer>('learn.check_tool_task', same, me({ toolCredential: KEY }));
  assert.ok(a.ok, a.ok ? '' : a.error.message);
  const pack = a.value.data.pack;
  assert.ok(pack);
  assert.deepEqual([pack.differs, pack.version], [false, '2.0.0']);
  assert.match(pack.sha256, /^[0-9a-f]{64}$/);
  const old = await bus.call<Answer>('learn.check_tool_task', { ...same, packVersion: '1.0.0' }, me({ toolCredential: KEY }));
  assert.ok(old.ok && old.value.data.pack?.differs === true, 'an older copy of the course');
  const unversioned = { ...same } as Partial<typeof same>;
  delete unversioned.packVersion;
  const renamed = await bus.call<Answer>(
    'learn.check_tool_task',
    { ...unversioned, assertions: [{ id: 'bevel-old', path: 'items[name=cube].value.bevel', op: 'range', min: 0.05, max: 0.2 }] },
    me({ toolCredential: KEY }),
  );
  assert.ok(renamed.ok && renamed.value.data.pack?.differs === true, 'other checks than the published ones');
  const local = await bus.call<Answer>('learn.check_tool_task', input, me({ toolCredential: KEY }));
  assert.ok(local.ok && local.value.data.pack === undefined, 'a local pack names none');
});

test('U2/U14: the patterns of one whole check share one budget: 10 worst-case patterns over 200 long values stay fast; 11 are refused', async () => {
  const { bus, tool } = setup({ now: () => performance.now() });
  tool.act(() => Array.from({ length: 200 }, (_, i) => ({ name: `${'a'.repeat(1000)}-${String(i)}`, value: 1 })));
  const worst = '[\\s\\S]{0,100}'.repeat(9) + '!';
  const matches = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `m${String(i)}`, path: 'items[*].name', op: 'matches', pattern: worst }));
  const t0 = performance.now();
  const r = await bus.call<Answer>('learn.check_tool_task', { ...input, assertions: matches(10) }, me({ toolCredential: KEY }));
  const ms = performance.now() - t0;
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  assert.equal(r.value.data.passed, false);
  // the bound itself is the shared step budget (src/contracts/tool-pattern.test.ts counts it); the wall clock only with NOEMA_PERF=1
  assert.ok(process.env.NOEMA_PERF !== '1' || ms < 100, `one check: ${ms.toFixed(1)} ms`);
  const over = await bus.call('learn.check_tool_task', { ...input, assertions: matches(11) }, me({ toolCredential: KEY }));
  assert.ok(!over.ok && over.error.code === 'input.invalid' && /at most 10 checks with op matches/.test(over.error.message));
});

test('U18: a credential with every field at its largest passes the API server’s header limit (Node’s default would refuse it)', async () => {
  const { createServer } = await import('node:http');
  const { MAX_HEADER_BYTES } = await import('./api-node.ts');
  const { TOOL_CREDENTIAL_LIM: L, decodeToolCredential, encodeToolCredential } = await import('../contracts/tool-task.ts');
  const fill = (n: number): string => 'k'.repeat(n);
  const tenant = `${'t'.repeat(60)}.${'u'.repeat(60)}.${'v'.repeat(60)}.${'w'.repeat(60)}.example`.slice(0, L.tenant);
  const header = encodeToolCredential({ kind: 'entra-client', id: fill(L.id), secret: fill(L.secret), session: fill(L.session), tenant });
  assert.ok(header.length <= L.header);
  const send = async (maxHeaderSize?: number): Promise<number> => {
    const got: string[] = [];
    const server = createServer(maxHeaderSize ? { maxHeaderSize } : {}, (req, res) => {
      got.push(String(req.headers['noema-tool-credential'] ?? ''));
      res.end('ok');
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    try {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      const r = await fetch(`http://127.0.0.1:${String(port)}/v1/ops/learn.check_tool_task`, {
        method: 'POST',
        // a Supabase JWT of 2 KB beside it (one with custom claims; built here, not token-shaped)
        headers: { 'noema-tool-credential': header, authorization: `Bearer ${fill(2048)}`, 'content-type': 'application/json' },
        body: '{}',
      });
      await r.text();
      if (r.status === 200) assert.ok(decodeToolCredential(got[0] ?? ''), 'the header arrives whole');
      return r.status;
    } finally {
      server.closeAllConnections();
      await new Promise<void>(done => {
        server.close(() => {
          done();
        });
      });
    }
  };
  assert.equal(await send(MAX_HEADER_BYTES), 200);
  assert.equal(await send(), 431, 'Node’s default (16 KB) is too small for it');
});

test('phase 5: a published Blender task is observed with ITS probe targets, never the device’s, within the probes’ own time', async () => {
  const { memoryWorkspaceRunner } = await import('../adapters/memory/workspace-runner.ts');
  const { blenderTool } = await import('../adapters/blender/tool.ts');
  const { ownerKey } = await import('../contracts/workspaces.ts');
  const runner = memoryWorkspaceRunner({
    now: () => T0,
    imageProbe: (_i, t) => ({ blender: { main: t?.targets[0] ?? null, files: [] } }),
  });
  const opened = await runner.open({ owner: ownerKey('maria'), activity: 'mug', image: 'blender' });
  assert.ok(opened.ok);
  const packs = {
    [`${PUBLISHER}/three-d`]: {
      id: 'three-d',
      activities: {
        format: 'noema.activities/v1',
        items: [
          {
            id: 'mug',
            runtime: 'tool-task@1',
            tool: 'blender@1',
            environments: ['workspace'],
            steps: [{ id: 's', text: 't', hints: [], checks: ['main'] }],
            checks: [{ id: 'main', path: 'blender.main', op: 'equals', value: 'mug.blend' }],
            workspace: { image: 'blender', probe: { targets: ['mug.blend'] } },
          },
        ],
      },
    },
  };
  let n = 0;
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => T0 }, newId: () => `op${String(++n)}` });
  const store = memoryTenancy(memoryOutbox(() => T0));
  const asked: number[] = [];
  handleToolTaskOperations(bus, {
    transact: store.transact,
    now: () => T0,
    newId: () => `id${String(++n).padStart(6, '0')}`,
    tools: createToolRegistry({ fetch: () => Promise.reject(new Error('none')), now: () => T0 }, [blenderTool({ runner, now: () => T0 })]),
    published: memoryToolTasks(packs),
    deadlineMs: 20_000,
    workspaceDeadline: ms => {
      asked.push(ms);
      return new AbortController().signal;
    },
  });
  const r = await bus.call<{ passed: boolean }>(
    'learn.check_tool_task',
    {
      activityId: 'mug',
      tool: 'blender@1',
      environment: 'workspace',
      scope: opened.value.id,
      publisher: PUBLISHER,
      subject: 'three-d',
      // the device claims an easier check: the pack's is graded
      assertions: [{ id: 'main', path: 'blender.main', op: 'exists' }],
      hintsUsed: 0,
    },
    me(),
  );
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  assert.equal(r.value.data.passed, true);
  assert.deepEqual(runner.probes, [{ targets: ['mug.blend'] }], 'the published targets only');
  assert.deepEqual(asked, [40_000], 'Blender’s probe 30 s + 10 s');
});

test('phase 5 review: the check asks only for its parts, hashes its checked files first, and answers which save it read (Q2 A)', async () => {
  const { memoryWorkspaceRunner } = await import('../adapters/memory/workspace-runner.ts');
  const { blenderTool } = await import('../adapters/blender/tool.ts');
  const { wiresharkTool } = await import('../adapters/wireshark/tool.ts');
  const { ownerKey } = await import('../contracts/workspaces.ts');
  let saved: 'yes' | 'no' | 'broken' = 'yes';
  let exported = false;
  const runner = memoryWorkspaceRunner({
    now: () => T0,
    imageProbe: (image, t) =>
      image === 'blender'
        ? {
            blender: {
              main: t?.targets[0] ?? null,
              files: [
                saved === 'yes'
                  ? { path: 'mug.blend', ok: true, savedAt: '2026-12-24T09:58:00Z', objects: [] }
                  : { path: 'mug.blend', ok: false, error: saved === 'no' ? 'missing' : 'unreadable', savedAt: null },
              ],
            },
          }
        : {
            wireshark: {},
            captures: (t?.targets ?? []).map(p =>
              p === 'exports/logins.pcapng' && !exported
                ? { path: p, ok: false, error: 'missing' }
                : { path: p, ok: true, savedAt: p === 'exports/logins.pcapng' ? 1766570700 : 1766570400.5, frames: 3 },
            ),
          },
  });
  const me0 = ownerKey('maria');
  const blend = await runner.open({ owner: me0, activity: 'mug', image: 'blender' });
  assert.ok(blend.ok);
  const item = (id: string, tool: string, image: string, checks: unknown[], targets: string[], blobs?: Record<string, unknown>) => ({
    id,
    runtime: 'tool-task@1',
    tool,
    environments: ['workspace'],
    steps: [{ id: 's', text: 't', hints: [], checks: [(checks[0] as { id: string }).id] }],
    checks,
    workspace: { image, probe: { targets }, ...(blobs ? { blobs } : {}) },
  });
  const packs = {
    [`${PUBLISHER}/three-d`]: {
      id: 'three-d',
      activities: {
        format: 'noema.activities/v1',
        items: [
          item(
            'mug',
            'blender@1',
            'blender',
            [{ id: 'main', path: 'blender.files[path=mug.blend].ok', op: 'equals', value: true }],
            ['mug.blend'],
          ),
          item(
            'render',
            'blender@1',
            'blender',
            [{ id: 'png', path: 'files[path=renders/mug.png].sha256', op: 'equals', value: 'a'.repeat(64) }],
            ['mug.blend'],
          ),
          item(
            'dns',
            'wireshark@1',
            'wireshark',
            [{ id: 'cap', path: 'captures[path=dns.pcapng].frames', op: 'equals', value: 3 }],
            ['dns.pcapng'],
          ),
          // the shipped example's shape (review 2 Q1): the starting capture is a blob, the learner's export is not
          item(
            'login',
            'wireshark@1',
            'wireshark',
            [{ id: 'exp', path: 'captures[path=exports/logins.pcapng].frames', op: 'equals', value: 3 }],
            ['captures/login.pcapng', 'exports/logins.pcapng'],
            { 'captures/login.pcapng': { sha256: 'b'.repeat(64), bytes: 1000 } },
          ),
        ],
      },
    },
  };
  let n = 0;
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: () => T0 }, newId: () => `op${String(++n)}` });
  const store = memoryTenancy(memoryOutbox(() => T0));
  handleToolTaskOperations(bus, {
    transact: store.transact,
    now: () => T0,
    newId: () => `id${String(++n).padStart(6, '0')}`,
    tools: createToolRegistry({ fetch: () => Promise.reject(new Error('none')), now: () => T0 }, [
      blenderTool({ runner, now: () => T0 }),
      wiresharkTool({ runner, now: () => T0 }),
    ]),
    published: memoryToolTasks(packs),
    deadlineMs: 20_000,
    workspaceDeadline: () => new AbortController().signal,
  });
  const check = (activityId: string, tool: string, scope: string) =>
    bus.call<{ passed: boolean; saved?: unknown }>(
      'learn.check_tool_task',
      {
        activityId,
        tool,
        environment: 'workspace',
        scope,
        publisher: PUBLISHER,
        subject: 'three-d',
        assertions: [{ id: 'x', path: 'files', op: 'exists' }],
        hintsUsed: 0,
      },
      me(),
    );
  const r = await check('mug', 'blender@1', blend.value.id);
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  assert.deepEqual(r.value.data.saved, { file: 'mug.blend', at: '2026-12-24T09:58:00Z' }, 'Checked mug.blend as saved at …');
  assert.deepEqual(runner.probeOptions.at(-1), { parts: ['blender'], hashFirst: ['mug.blend'] });
  saved = 'no';
  const none = await check('mug', 'blender@1', blend.value.id);
  assert.ok(none.ok);
  assert.deepEqual(none.value.data.saved, { file: 'mug.blend', problem: 'missing' }, 'not saved yet: said, not a bare ✗');
  saved = 'broken';
  const broken = await check('mug', 'blender@1', blend.value.id);
  assert.ok(broken.ok && (broken.value.data.saved as { problem?: string }).problem === 'unreadable');
  // a check of files.* alone (review P4): the runner is asked for files only, and its files hashed first (P11)
  const files = await check('render', 'blender@1', blend.value.id);
  assert.ok(files.ok);
  assert.deepEqual(runner.probeOptions.at(-1), { parts: ['files'], hashFirst: ['renders/mug.png', 'mug.blend'] });
  assert.equal(files.value.data.saved, undefined, 'no image probe: no saved line');
  const shark = await runner.open({ owner: me0, activity: 'dns', image: 'wireshark' });
  assert.ok(shark.ok);
  const w = await check('dns', 'wireshark@1', shark.value.id);
  assert.ok(w.ok, w.ok ? '' : w.error.message);
  assert.deepEqual(w.value.data.saved, { file: 'dns.pcapng', at: '2025-12-24T10:00:00.500Z' }, 'a capture’s savedAt (seconds) as ISO');
  // review 2 Q1: the line names the export the learner makes, never the starting capture: missing before it, then its time
  const login = await runner.open({ owner: me0, activity: 'login', image: 'wireshark' });
  assert.ok(login.ok);
  const l1 = await check('login', 'wireshark@1', login.value.id);
  assert.ok(l1.ok, l1.ok ? '' : l1.error.message);
  assert.deepEqual(l1.value.data.saved, { file: 'exports/logins.pcapng', problem: 'missing' }, 'We found no saved exports/…');
  exported = true;
  const l2 = await check('login', 'wireshark@1', login.value.id);
  assert.ok(l2.ok);
  assert.deepEqual(l2.value.data.saved, { file: 'exports/logins.pcapng', at: '2025-12-24T10:05:00.000Z' });
});
