/* The LTI tool's keys (plan U1-LTI, docs/adr/092): NOEMA_LTI_KEYS read into a ring (RSA of 2048 bits at least, each kid
   once), the first key signs, every key verifies and is published; an altered or foreign JWT is not the tool's. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { lazyLtiToolKeys, ltiToolKeys, newLtiKey, parseLtiKeys } from './keys.ts';

describe('the tool’s keys', () => {
  test('a ring signs with its first key and verifies with any', async () => {
    const [a, b] = [await newLtiKey('k-a'), await newLtiKey('k-b')];
    const old = ltiToolKeys(await parseLtiKeys(a));
    const ring = ltiToolKeys(await parseLtiKeys(`${b},${a}`));
    const jwt = await old.sign({ x: 1 });
    assert.deepEqual(await ring.verify(jwt), { x: 1 }, 'a key that moved second still verifies');
    assert.equal(
      (JSON.parse(Buffer.from((await ring.sign({})).split('.')[0] ?? '', 'base64url').toString()) as { kid: string }).kid,
      'k-b',
    );
    assert.deepEqual(
      (await ring.jwks()).map(k => k.kid),
      ['k-b', 'k-a'],
    );
    assert.ok((await ring.jwks()).every(k => !('d' in k)));
    const [h, , s] = jwt.split('.');
    assert.equal(await ring.verify(`${h ?? ''}.${Buffer.from('{"x":2}').toString('base64url')}.${s ?? ''}`), null, 'altered');
    const other = ltiToolKeys(await parseLtiKeys(await newLtiKey('k-a')));
    assert.equal(await other.verify(jwt), null, 'another key under the same kid');
  });
  test('a malformed setting is refused', async () => {
    await assert.rejects(parseLtiKeys(''));
    await assert.rejects(parseLtiKeys('bad kid!:AAAA'));
    const a = await newLtiKey('k-a');
    await assert.rejects(parseLtiKeys(`${a},${a}`));
  });
  test('a lazy ring is read once, at first use', async () => {
    let reads = 0;
    const a = await newLtiKey('k-a');
    const keys = lazyLtiToolKeys(() => {
      reads++;
      return parseLtiKeys(a);
    });
    assert.equal(reads, 0);
    await keys.jwks();
    await keys.sign({});
    assert.equal(reads, 1);
  });
});
