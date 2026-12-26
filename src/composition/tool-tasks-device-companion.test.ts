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
import { sha256Hex } from '../kernel/bytes.ts';
import type { LocalProbeRequest } from '../contracts/companion.ts';
import { createDeviceTools, type RemoteCall } from './tool-tasks-device.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BRACKET = JSON.parse(readFileSync(`${ROOT}/tests/fixtures/fusion/first-bracket.json`, 'utf8')) as Record<string, unknown>;
const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';
const SERVER_NONCE = '5f3a9c0e1b2d4f6a8c0e2b4d6f8a0c1e';
const CHECKS: Assertion[] = [{ id: 'thickness', path: 'fusion.parameters[name=thickness].value', op: 'equals', value: 5 }];

async function setup(
  o: {
    published?: boolean;
    nonce?: (input: Readonly<Record<string, unknown>>) => Promise<unknown>;
    pair?: boolean;
    blobs?: Readonly<Record<string, string>>;
    differs?: boolean;
    blender?: boolean;
  } = {},
) {
  let t = Date.UTC(2026, 11, 26, 14);
  const now = (): number => t;
  const nonces: string[] = [];
  const probes: LocalProbeRequest[] = [];
  const app = memoryCompanionApp({
    now,
    programs: [
      { id: 'fusion', found: true, version: '2.0.21508', bridge: 'connected' },
      ...(o.blobs || o.blender ? [{ id: 'blender' as const, found: true, version: '4.5.0' }] : []),
    ],
    ...(o.blobs ? { blobs: o.blobs } : {}),
    probe: r => {
      nonces.push(r.nonce);
      probes.push(r);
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
      ...(o.differs ? { pack: { sha256: 'a'.repeat(64), differs: true } } : {}),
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
  return { tools, app, calls, nonces, probes, advance: (ms: number) => (t += ms) };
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

test('the starting files of a published task: downloaded into the task folder once, a file there already kept (review C3)', async () => {
  const blend = 'BLENDER-v402 a cylinder';
  const sha = sha256Hex(blend);
  const s = await setup({ published: true, blobs: { [sha]: blend } });
  const L = s.tools.local;
  assert.ok(L);
  await L.refresh();
  // a folder of the learner's (the Helper's window asks; allowed)
  assert.ok((await L.companion.requestGrant('blender-tasks', '~/Noema')).ok);
  s.app.control.answer('allowed', { label: '~/Noema' });
  const g = await L.companion.grants();
  assert.ok(g.ok && g.value[0]);
  const grant = g.value[0].id;
  const req = { grant, folder: 'blender/blender-first-mug', blobs: { 'starter-mug.blend': { sha256: sha, bytes: blend.length } } };
  const first = await L.startFiles(req);
  assert.ok(first.ok, first.ok ? '' : first.error.code);
  assert.deepEqual(first.value, { placed: ['starter-mug.blend'], kept: [], refused: [] });
  assert.deepEqual(Object.keys(s.app.control.files()), [`${grant}/blender/blender-first-mug/starter-mug.blend`]);
  const again = await L.startFiles(req);
  assert.ok(again.ok);
  assert.deepEqual(again.value, { placed: [], kept: ['starter-mug.blend'], refused: [] }, 'the learner’s work stays');
  const opened = await L.companion.open({ program: 'blender', grant, folder: req.folder, path: 'starter-mug.blend' });
  assert.ok(opened.ok);
  assert.deepEqual(s.app.control.opened(), [`blender:${grant}/blender/blender-first-mug/starter-mug.blend`]);
  // a file that is not the published one: refused, nothing left behind
  const bad = await L.startFiles({ ...req, blobs: { 'tex.png': { sha256: 'b'.repeat(64), bytes: 3 } } });
  assert.ok(!bad.ok);
  assert.equal(bad.error.params['rule'], 'companion.sha256');
  // a course that is not published: nothing the Helper may fetch
  const own = await setup({ blobs: { [sha]: blend } });
  const O = own.tools.local;
  assert.ok(O);
  await O.refresh();
  const r = await O.startFiles(req);
  assert.ok(!r.ok);
  assert.equal(r.error.params['rule'], 'tool.published');
});

test('a published grade that says the device’s copy differs: that check reads every part at once, and so do the next (review C19, review 2)', async () => {
  const s = await setup({ published: true, differs: true, blender: true });
  const L = s.tools.local;
  assert.ok(L);
  await L.refresh();
  assert.ok((await L.companion.requestGrant('blender-tasks', '~/Noema')).ok);
  s.app.control.answer('allowed', { label: '~/Noema' });
  const g = await L.companion.grants();
  const grant = g.ok ? (g.value[0]?.id ?? '') : '';
  const breq = {
    activityId: 'mug',
    tool: 'blender@1',
    environment: 'companion' as const,
    // the device's older copy names only the files' part; the published checks may read blender.* too
    assertions: [{ id: 'f', path: 'files[path=starter-mug.blend].size', op: 'range', min: 1 }] as Assertion[],
    hintsUsed: 0,
    local: { grant, folder: 'blender/mug', targets: ['starter-mug.blend'] },
  };
  const before = s.calls.length;
  const first = await s.tools.gateway.check(breq);
  assert.ok(first.ok, first.ok ? '' : `${first.error.code} ${first.error.message}`);
  assert.deepEqual(s.probes[0]?.parts, ['files'], 'the device’s parts first');
  assert.deepEqual(s.probes[1]?.parts, ['files', 'blender'], 'the same check reads every part of the tool at once');
  assert.notEqual(s.probes[1].nonce, undefined);
  assert.equal(s.calls.length - before, 2, 'and is graded again, with a new nonce');
  assert.ok((await s.tools.gateway.check(breq)).ok);
  assert.deepEqual(s.probes[2]?.parts, ['files', 'blender'], 'the next checks read every part from the start');
  assert.equal(s.probes.length, 3, 'one probe for the next check');
});

test('the starting files: one the Helper does not write is not asked for; the others are placed (review 2 D2)', async () => {
  const blend = 'BLENDER-v402 a cylinder';
  const sha = sha256Hex(blend);
  const s = await setup({ published: true, blobs: { [sha]: blend } });
  const L = s.tools.local;
  assert.ok(L);
  await L.refresh();
  assert.ok((await L.companion.requestGrant('blender-tasks', '~/Noema')).ok);
  s.app.control.answer('allowed', { label: '~/Noema' });
  const g = await L.companion.grants();
  assert.ok(g.ok && g.value[0]);
  const r = await L.startFiles({
    grant: g.value[0].id,
    folder: 'blender/mug',
    blobs: { 'notes.xyz': { sha256: sha, bytes: blend.length }, 'starter-mug.blend': { sha256: sha, bytes: blend.length } },
  });
  assert.ok(r.ok, r.ok ? '' : r.error.code);
  assert.deepEqual(r.value, { placed: ['starter-mug.blend'], kept: [], refused: [{ path: 'notes.xyz', code: 'input.invalid' }] });
});
