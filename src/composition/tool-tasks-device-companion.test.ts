/// <reference types="node" />
/** The device's gateway for the learner's own computer (docs/adr/083, 084): available only when the Companion is paired and
    has the program (from the last reading, read again behind a stale one); a local pack graded here from the Companion's
    line (assertionsFrom device, observedOn learner-device); a published task online sent to our API with the line and the
    server's nonce; offline, graded here; nothing prepared or removed on the computer. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NoemaError } from '../kernel/errors.ts';
import { memoryDeviceSecrets } from '../adapters/memory/device-secrets.ts';
import { memoryToolPlaces } from '../adapters/memory/tool-places.ts';
import { memoryCompanion, memoryCompanionApp } from '../adapters/memory/companion.ts';
import type { Assertion } from '../contracts/tool-task.ts';
import { createDeviceTools, type RemoteCall } from './tool-tasks-device.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BRACKET = JSON.parse(readFileSync(`${ROOT}/tests/fixtures/fusion/first-bracket.json`, 'utf8')) as Record<string, unknown>;
const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';
const SERVER_NONCE = '5f3a9c0e1b2d4f6a8c0e2b4d6f8a0c1e';
const CHECKS: Assertion[] = [{ id: 'thickness', path: 'fusion.parameters[name=thickness].value', op: 'equals', value: 5 }];

async function setup(
  o: { published?: boolean; nonce?: (input: Readonly<Record<string, unknown>>) => Promise<unknown>; pair?: boolean } = {},
) {
  let t = Date.UTC(2026, 11, 26, 14);
  const now = (): number => t;
  const nonces: string[] = [];
  const app = memoryCompanionApp({
    now,
    programs: [{ id: 'fusion', found: true, version: '2.0.21508', bridge: 'connected' }],
    probe: r => {
      nonces.push(r.nonce);
      return `NOEMA-PROBE ${r.nonce} ${JSON.stringify(BRACKET)}\n`;
    },
  });
  const companion = memoryCompanion({ app, origin: 'https://noema.anr.4kq.net', account: () => 'acc1', now });
  if (o.pair !== false) {
    const p = await companion.pair({});
    assert.ok(p.ok);
    assert.ok((await companion.confirm(p.value.pairingId, app.control.codeOf(p.value.pairingId) ?? '')).ok);
  }
  const calls: Readonly<Record<string, unknown>>[] = [];
  const call: RemoteCall = input => {
    calls.push(input);
    return Promise.resolve({
      score: 1,
      passed: true,
      detail: '+thickness',
      results: [],
      observedAt: 'now',
      observedOn: 'learner-device',
      assertionsFrom: 'published',
    });
  };
  const tools = createDeviceTools({
    fetch: () => Promise.reject(new Error('no network here')),
    now,
    secrets: memoryDeviceSecrets(),
    account: () => 'acc1',
    places: memoryToolPlaces(),
    call,
    companion,
    nonceCall: o.nonce ?? (() => Promise.resolve({ nonce: SERVER_NONCE, expiresAt: t + 300_000 })),
    nonce: () => 'd'.repeat(32),
    ...(o.published ? { published: () => ({ publisher: PUBLISHER, subject: 'fusion', version: '1.0.0' }) } : {}),
  });
  return { tools, app, calls, nonces, advance: (ms: number) => (t += ms) };
}
const req = { activityId: 'bracket', tool: 'fusion@1', environment: 'companion' as const, assertions: CHECKS, hintsUsed: 0 };

test('available: only once the Companion was read paired with the program; a stale reading is read again behind it', async () => {
  const s = await setup();
  assert.equal(s.tools.gateway.available('fusion@1', 'companion'), false, 'nothing read yet');
  await s.tools.local?.refresh();
  assert.equal(s.tools.gateway.available('fusion@1', 'companion'), true);
  assert.equal(s.tools.local?.state()?.status.state, 'paired');
  assert.equal(s.tools.gateway.available('blender@1', 'companion'), false, 'no Blender on this computer');
  s.app.control.stop();
  s.advance(11_000);
  s.tools.gateway.available('fusion@1', 'companion');
  await s.tools.local.refresh();
  assert.equal(s.tools.gateway.available('fusion@1', 'companion'), false);
  assert.equal(s.tools.local.state()?.status.state, 'absent');
});

test('a local or own pack: the Companion’s line graded here with the device’s checks and nonce', async () => {
  const s = await setup();
  const r = await s.tools.gateway.check(req);
  assert.ok(r.ok, r.ok ? '' : r.error.code);
  assert.equal(r.value.passed, true);
  const x = r.value as unknown as Record<string, unknown>;
  assert.equal(x['assertionsFrom'], 'device');
  assert.equal(x['observedOn'], 'learner-device');
  assert.deepEqual(x['saved'], { file: 'Bracket v3', at: new Date(Date.UTC(2026, 11, 26, 14)).toISOString(), live: true, modified: true });
  assert.deepEqual(s.nonces, ['d'.repeat(32)]);
  assert.equal(s.calls.length, 0, 'our API is not asked');
  const p = await s.tools.gateway.prepare('bracket', 'fusion@1', 'companion', {});
  assert.ok(p.ok && p.value.created.length === 0, 'nothing is prepared on the computer');
});

test('a published task online: the server’s nonce to the probe, the line to learn.check_tool_task', async () => {
  const s = await setup({ published: true });
  const r = await s.tools.gateway.check(req);
  assert.ok(r.ok, r.ok ? '' : r.error.code);
  assert.deepEqual(s.nonces, [SERVER_NONCE]);
  assert.equal(s.calls.length, 1);
  const sent = s.calls[0] ?? {};
  assert.equal(sent['environment'], 'companion');
  assert.equal(sent['nonce'], SERVER_NONCE);
  assert.equal(sent['publisher'], PUBLISHER);
  assert.ok(String(sent['probeLine']).startsWith(`NOEMA-PROBE ${SERVER_NONCE} `));
  assert.equal((r.value as unknown as Record<string, unknown>)['observedOn'], 'learner-device');
});

test('a published task offline: graded here; a refusal of the server is said as it is; unpaired is said', async () => {
  const off = await setup({ published: true, nonce: () => Promise.reject(new NoemaError('dependency.unavailable', 'offline')) });
  const r = await off.tools.gateway.check(req);
  assert.ok(r.ok, r.ok ? '' : r.error.code);
  assert.equal((r.value as unknown as Record<string, unknown>)['assertionsFrom'], 'device');
  const limited = await setup({ published: true, nonce: () => Promise.reject(new NoemaError('rate.limited', 'slow down')) });
  const q = await limited.tools.gateway.check(req);
  assert.ok(!q.ok);
  assert.equal(q.error.code, 'rate.limited');
  const none = await setup({ pair: false });
  const u = await none.tools.gateway.check(req);
  assert.ok(!u.ok);
  assert.equal(u.error.code, 'companion.unpaired');
});
