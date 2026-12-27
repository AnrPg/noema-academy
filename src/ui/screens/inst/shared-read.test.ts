import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharedRead } from './shared-read.ts';

test('S3-26: one read per context, shared by its loaders; a new context reads again', async () => {
  let reads = 0;
  const units = sharedRead((ctx: { id: number }) => Promise.resolve(ctx.id > 0 ? ++reads : 0));
  const a = { id: 1 };
  assert.equal(await Promise.all([units(a), units(a)]).then(v => v.join()), '1,1');
  assert.equal(reads, 1);
  assert.equal(await units({ id: 1 }), 2);
});

test('S3-R2-04: a failed read is not kept, so Try again reads again and recovers', async () => {
  let reads = 0;
  const units = sharedRead((ctx: object) => {
    reads++;
    return reads === 1 ? Promise.reject(new Error('503 ' + typeof ctx)) : Promise.resolve('units');
  });
  const ctx = {};
  await assert.rejects(units(ctx));
  await new Promise(r => setImmediate(r));
  assert.equal(await units(ctx), 'units');
  assert.equal(reads, 2);
  assert.equal(await units(ctx), 'units');
  assert.equal(reads, 2);
});
