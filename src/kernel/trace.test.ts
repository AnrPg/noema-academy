import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatTraceParent, parseTraceParent, randomHex } from './trace.ts';

test('W3C traceparent: parsed and written back; invalid ones refused', () => {
  const t = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';
  const p = parseTraceParent(t);
  assert.deepEqual(p, { traceId: '0af7651916cd43dd8448eb211c80319c', spanId: 'b7ad6b7169203331', sampled: true });
  assert.ok(p);
  assert.equal(formatTraceParent(p), t);
  assert.equal(parseTraceParent('00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-00')?.sampled, false);
  for (const bad of [
    null,
    '',
    'ff-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
    '00-00000000000000000000000000000000-b7ad6b7169203331-01',
    '00-0af7651916cd43dd8448eb211c80319c-0000000000000000-01',
    '00-0AF7651916CD43DD8448EB211C80319C-b7ad6b7169203331-01',
    '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01-extra',
  ])
    assert.equal(parseTraceParent(bad), null, String(bad));
});

test('random ids are hex of the asked length and never all zeros', () => {
  let calls = 0;
  const zerosOnce = (b: Uint8Array): Uint8Array => (calls++ === 0 ? b.fill(0) : b.fill(7));
  assert.equal(randomHex(8, zerosOnce), '0707070707070707');
  assert.equal(calls, 2);
});
