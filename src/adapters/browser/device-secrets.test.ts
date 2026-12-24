/// <reference types="node" />
/** DeviceSecrets: the contract on the memory adapter and on the browser's (AES-GCM under a non-extractable key; its storage in
    memory here, IndexedDB in the page: tests/tool_tasks.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceSecretsContract } from '../../ports/contract/device-secrets.contract.ts';
import { memoryDeviceSecrets } from '../memory/device-secrets.ts';
import { browserDeviceSecrets, forgetDeviceSecrets, type SecretsBackend } from './device-secrets.ts';

function memoryBackend(): SecretsBackend & { all(): unknown[] } {
  const stores = new Map<string, Map<string, unknown>>();
  const s = (n: string): Map<string, unknown> => {
    let m = stores.get(n);
    if (!m) stores.set(n, (m = new Map<string, unknown>()));
    return m;
  };
  return {
    get: (st, k) => Promise.resolve(s(st).get(k)),
    put: (st, k, v) => {
      s(st).set(k, v);
      return Promise.resolve();
    },
    delete: (st, k) => {
      s(st).delete(k);
      return Promise.resolve();
    },
    keys: st => Promise.resolve([...s(st).keys()]),
    all: () => [...(stores.get('secrets')?.values() ?? [])],
  };
}

deviceSecretsContract('memory', () => ({ secrets: memoryDeviceSecrets() }));
deviceSecretsContract('browser (AES-GCM, storage in memory)', () => {
  const b = memoryBackend();
  return { secrets: browserDeviceSecrets({ backend: b }), raw: () => Promise.resolve(b.all()) };
});

test('the browser’s key cannot be read out, and each value has its own IV', async () => {
  const b = memoryBackend();
  const s = browserDeviceSecrets({ backend: b });
  await s.put('a|x', 'same');
  await s.put('a|y', 'same');
  const k = (await b.get('key', 'aes-gcm-1')) as CryptoKey;
  assert.equal(k.extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', k));
  const [x, y] = b.all() as { iv: Uint8Array; data: Uint8Array }[];
  assert.ok(x && y && Buffer.compare(x.iv, y.iv) !== 0 && Buffer.compare(x.data, y.data) !== 0);
  // a second adapter over the same storage reads them (the key is kept), one over a lost key reads nothing
  assert.equal(await browserDeviceSecrets({ backend: b }).get('a|x'), 'same');
  await b.delete('key', 'aes-gcm-1');
  assert.equal(await browserDeviceSecrets({ backend: b }).get('a|x'), null);
});

test('forgetDeviceSecrets: one account’s records go, the others stay; an empty prefix removes nothing', async () => {
  const b = memoryBackend();
  const s = browserDeviceSecrets({ backend: b });
  await s.put('acc-1|tool:aws@1', 'a');
  await s.put('acc-1|pref:localstack', 'http://localhost:4566');
  await s.put('acc-10|tool:aws@1', 'b');
  await s.put('acc-2|tool:aws@1', 'c');
  assert.equal(await forgetDeviceSecrets('', b), 0);
  assert.equal(await forgetDeviceSecrets('acc-1|', b), 2);
  assert.deepEqual(await s.names(''), ['acc-10|tool:aws@1', 'acc-2|tool:aws@1']);
  assert.equal(await s.get('acc-10|tool:aws@1'), 'b', 'the key still opens what is left');
});
