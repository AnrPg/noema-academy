/// <reference types="node" />
/** DeviceSecrets: the contract on the memory adapter and on the browser's (AES-GCM under a non-extractable key; its storage in
    memory here, IndexedDB in the page: tests/tool_tasks.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceSecretsContract } from '../../ports/contract/device-secrets.contract.ts';
import { memoryDeviceSecrets } from '../memory/device-secrets.ts';
import { browserDeviceSecrets, type SecretsBackend } from './device-secrets.ts';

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

test('removeAll needs no key: it makes none, and works on a page without WebCrypto', async () => {
  const b = memoryBackend();
  await b.put('secrets', 'acc-1|tool:aws@1', { iv: new Uint8Array(12), data: new Uint8Array(4) });
  const s = browserDeviceSecrets({ backend: b, subtle: undefined as unknown as SubtleCrypto });
  assert.equal(await s.removeAll('acc-1|'), 1);
  assert.equal(await b.get('key', 'aes-gcm-1'), undefined, 'no key was made to remove');
});
