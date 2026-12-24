/// <reference types="node" />
/**
 * The DeviceSecrets contract (src/ports/device-secrets.ts, docs/adr/057 "The token rule"): what every place that keeps the
 * learner's secrets on the device must do. `make()` gives an empty store; `raw()`, when the adapter has one, gives every value
 * as it is really stored (an encrypting adapter: never the plain text).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { DeviceSecrets } from '../device-secrets.ts';

/* token-shaped strings are made at run time (GitHub's push protection refuses AKIA… literals) */
const KEY_ID = ['AK', 'IA', 'EXAMPLE0000'].join('');
const SECRET = JSON.stringify({ kind: 'aws-keys', id: KEY_ID, secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' });

export function deviceSecretsContract(
  name: string,
  make: () => { readonly secrets: DeviceSecrets; readonly raw?: () => Promise<readonly unknown[]> },
): void {
  describe(`DeviceSecrets contract: ${name}`, () => {
    test('put, get, replace, remove', async () => {
      const { secrets } = make();
      assert.equal(await secrets.get('a|tool:aws@1'), null);
      await secrets.put('a|tool:aws@1', SECRET);
      assert.equal(await secrets.get('a|tool:aws@1'), SECRET);
      await secrets.put('a|tool:aws@1', 'second');
      assert.equal(await secrets.get('a|tool:aws@1'), 'second');
      await secrets.remove('a|tool:aws@1');
      assert.equal(await secrets.get('a|tool:aws@1'), null);
      await secrets.remove('a|tool:aws@1');
    });
    test('names by prefix, sorted; one account never sees another’s', async () => {
      const { secrets } = make();
      await secrets.put('b|tool:fabric@1', 'x');
      await secrets.put('a|tool:foundry@1', 'y');
      await secrets.put('a|tool:aws@1', 'z');
      assert.deepEqual(await secrets.names('a|'), ['a|tool:aws@1', 'a|tool:foundry@1']);
      assert.deepEqual(await secrets.names('c|'), []);
    });
    test('removeAll: one account’s names go, a longer name that shares the start stays; an empty prefix removes nothing', async () => {
      const { secrets } = make();
      await secrets.put('acc-1|tool:aws@1', 'a');
      await secrets.put('acc-1|pref:localstack', 'http://localhost:4566');
      await secrets.put('acc-10|tool:aws@1', 'b');
      await secrets.put('acc-2|tool:aws@1', 'c');
      assert.equal(await secrets.removeAll(''), 0);
      assert.equal((await secrets.names('')).length, 4);
      assert.equal(await secrets.removeAll('acc-1|'), 2);
      assert.deepEqual(await secrets.names(''), ['acc-10|tool:aws@1', 'acc-2|tool:aws@1']);
      assert.equal(await secrets.get('acc-10|tool:aws@1'), 'b', 'what is left still opens');
      assert.equal(await secrets.removeAll('acc-1|'), 0);
    });
    test('any text, unicode and long values, come back exactly', async () => {
      const { secrets } = make();
      const v = 'κλειδί · ключ · 🔑 ' + 'x'.repeat(5000);
      await secrets.put('a|long', v);
      assert.equal(await secrets.get('a|long'), v);
    });
    test('what is stored never holds the plain text', async t => {
      const { secrets, raw } = make();
      if (!raw) {
        t.skip('this adapter keeps values in memory only');
        return;
      }
      await secrets.put('a|tool:aws@1', SECRET);
      const all = JSON.stringify(await raw(), (_k, v: unknown) => (v instanceof Uint8Array ? Array.from(v) : v));
      assert.ok(!all.includes('wJalrXUtnFEMI'), 'the secret is not in the store as text');
      assert.ok(!all.includes(KEY_ID), 'nor the key id');
    });
  });
}
