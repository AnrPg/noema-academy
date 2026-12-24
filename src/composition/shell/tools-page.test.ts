/// <reference types="node" />
/** Log out on a shared device (review 2 U1): the sign-out event names the raw uid, the records are named by the account id. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryDeviceSecrets } from '../../adapters/memory/device-secrets.ts';
import { forgetLinkedTools, signedOutAccounts } from './tools-page.ts';

// the page's localStorage (where a removal a reload cut short is noted), in memory
const notes = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage ??= {
  getItem: (k: string) => notes.get(k) ?? null,
  setItem: (k: string, v: string) => notes.set(k, v),
  removeItem: (k: string) => notes.delete(k),
};

const UID = '3f1c2b9e-0000-4000-8000-00000000abcd';

test('signedOutAccounts: the account id of engine/cloud.js’s detail, and of the older detail with the uid only', () => {
  assert.deepEqual(signedOutAccounts({ person: UID, account: 'u_' + UID }), ['u_' + UID]);
  assert.deepEqual(signedOutAccounts({ person: UID }), ['u_' + UID]);
  assert.deepEqual(signedOutAccounts({ person: null, account: null }), []);
  assert.deepEqual(signedOutAccounts(null), []);
});

test('forgetLinkedTools with the sign-out’s accounts removes that account’s key and LocalStack address, no one else’s', async () => {
  const s = memoryDeviceSecrets();
  await s.put(`u_${UID}|tool:aws@1`, 'k');
  await s.put(`u_${UID}|pref:localstack`, 'http://localhost:4566');
  await s.put(`u_${UID}0|tool:aws@1`, 'other');
  await s.put('p-anna|tool:aws@1', 'local');
  const done = await forgetLinkedTools(signedOutAccounts({ person: UID, account: 'u_' + UID }), s);
  assert.deepEqual(done, ['u_' + UID]);
  assert.deepEqual(await s.names(''), ['p-anna|tool:aws@1', `u_${UID}0|tool:aws@1`]);
  assert.deepEqual(await forgetLinkedTools(['p-anna'], s), ['p-anna']);
  assert.deepEqual(await s.names(''), [`u_${UID}0|tool:aws@1`]);
  assert.deepEqual(await forgetLinkedTools([''], s), [], 'an empty id removes nothing');
  assert.equal(notes.size, 0, 'nothing left noted');
});
