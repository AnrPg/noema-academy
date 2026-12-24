/// <reference types="node" />
/** The linked tools' service (links.ts) over its ports: a store that fails answers storage.*, never a spinner that waits for
    ever (T18); every record is one account's (T12); the courses' choices go through ToolPlaces in one step (T30). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ok } from '../kernel/result.ts';
import { memoryDeviceSecrets } from '../adapters/memory/device-secrets.ts';
import { memoryToolPlaces } from '../adapters/memory/tool-places.ts';
import type { DeviceSecrets } from '../ports/device-secrets.ts';
import { createToolLinksService, storageError } from '../features/tool-tasks/application/links.ts';

const KEY = { kind: 'aws-keys' as const, id: ['AK', 'IA', 'EXAMPLE12345WXYZ'].join(''), secret: 's' };
const remote = () => Promise.resolve(ok({ score: 1, passed: true, detail: '+linked', results: [] }));

/** a store whose every call fails, as IndexedDB in a private window or with the quota full */
const failing = (name: string): DeviceSecrets => {
  const no = (): Promise<never> => Promise.reject(Object.assign(new Error('blocked'), { name }));
  return { put: no, get: no, remove: no, names: no, removeAll: no };
};

test('a store that fails: link answers storage.unavailable or storage.quota, list rejects with it', async () => {
  for (const [name, code] of [
    ['InvalidStateError', 'storage.unavailable'],
    ['QuotaExceededError', 'storage.quota'],
  ] as const) {
    const s = createToolLinksService({ secrets: failing(name), account: () => 'a', now: () => 1, remote, places: memoryToolPlaces() });
    const r = await s.link('aws@1', { credential: KEY });
    assert.ok(!r.ok && r.error.code === code, `${name} → ${code}`);
    await assert.rejects(s.list(), (e: unknown) => (e as { code?: string }).code === code);
    const t = await s.test('aws@1');
    assert.ok(!t.ok && t.error.code === code);
  }
  // only a store's own refusals are storage errors; a bug is internal.unexpected, never "this browser does not keep keys" (U13)
  assert.equal(storageError(new TypeError('x')).code, 'internal.unexpected');
  assert.equal(storageError(Object.assign(new Error('x'), { name: 'SecurityError' })).code, 'storage.unavailable');
  assert.equal(storageError(new TypeError('x'), 'storage.unavailable').code, 'storage.unavailable');
  const bug = createToolLinksService({
    secrets: memoryDeviceSecrets(),
    account: () => 'a',
    now: () => 1,
    remote: () => Promise.reject(new TypeError('a bug')),
    places: memoryToolPlaces(),
  });
  const r = await bug.link('aws@1', { credential: KEY });
  assert.ok(!r.ok && r.error.code === 'internal.unexpected', 'a bug in a link is not a storage error');
});

test('records are named by the account; wipe removes one account’s, the LocalStack address too', async () => {
  const secrets = memoryDeviceSecrets();
  let acc = 'a';
  const s = createToolLinksService({ secrets, account: () => acc, now: () => 1, remote, places: memoryToolPlaces() });
  assert.ok((await s.link('aws@1', { credential: KEY })).ok);
  assert.ok(await s.setLocalstack('http://127.0.0.1:4510'));
  acc = 'b';
  assert.ok((await s.link('aws@1', { credential: KEY })).ok);
  assert.deepEqual(await secrets.names(''), ['a|pref:localstack', 'a|tool:aws@1', 'b|tool:aws@1']);
  assert.equal(await s.wipe('a'), 2);
  assert.deepEqual(await secrets.names(''), ['b|tool:aws@1']);
  acc = 'a';
  await s.refresh();
  assert.equal(s.localstack(), 'http://localhost:4566', 'a’s address went with it');
});

test('the courses’ choices: through ToolPlaces, the others kept', () => {
  const places = memoryToolPlaces();
  places.set('other', 'aws@1', 'account');
  const s = createToolLinksService({ secrets: memoryDeviceSecrets(), account: () => 'a', now: () => 1, remote: null, places });
  s.setPlace('aws-course', 'aws@1', 'emulator');
  assert.equal(s.place('aws-course', 'aws@1'), 'emulator');
  assert.deepEqual(s.places(), { other: { 'aws@1': 'account' }, 'aws-course': { 'aws@1': 'emulator' } });
  assert.equal(s.remote(), false);
});
