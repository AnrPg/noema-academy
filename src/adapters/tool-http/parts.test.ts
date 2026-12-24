/// <reference types="node" />
/** readParts (review T7): only the parts asked for, a slow part left out in time, a byte cap, denied parts counted. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok } from '../../kernel/result.ts';
import { PART_MS, readParts, type PartReader } from './parts.ts';

const refused = (e: NoemaError): boolean => e.params.status === 401;
const now = (): number => Date.now();

test('readParts: only the parts the session names; a part over the byte cap is partial, the rest exact', async () => {
  const read: string[] = [];
  const part =
    (k: string, size: number): PartReader[1] =>
    () => {
      read.push(k);
      return Promise.resolve(ok('x'.repeat(size)));
    };
  const readers: PartReader[] = [
    ['a', part('a', 10)],
    ['b', part('b', 500)],
    ['c', part('c', 10)],
  ];
  const r = await readParts({ environment: 'real', parts: ['a', 'b'] }, readers, { now, refused, bytes: 100 });
  assert.ok(r.ok);
  assert.deepEqual(read.sort(), ['a', 'b']);
  assert.deepEqual(r.value.data, { a: 'x'.repeat(10) });
  assert.deepEqual(r.value.partial, [{ key: 'b', code: 'snapshot.too_large' }]);
  assert.equal(r.value.tried, 2);
});

test('readParts: a denied part is partial and counted; a refused key or another error fails all; no time left reads nothing', async () => {
  const denied: PartReader = ['d', () => Promise.resolve(err(new NoemaError('tool.denied', 'no', { params: { status: 403 } })))];
  const fine: PartReader = ['f', () => Promise.resolve(ok(1))];
  const r = await readParts({ environment: 'real' }, [denied, fine], { now, refused });
  assert.ok(r.ok);
  assert.deepEqual([r.value.denied, r.value.partial], [1, [{ key: 'd', code: 'tool.denied' }]]);
  const key: PartReader = ['k', () => Promise.resolve(err(new NoemaError('tool.denied', 'no', { params: { status: 401 } })))];
  const k = await readParts({ environment: 'real' }, [fine, key], { now, refused });
  assert.ok(!k.ok && k.error.code === 'tool.denied');
  let called = false;
  const t = await readParts(
    { environment: 'real', until: Date.now() - 1 },
    [
      [
        'x',
        () => {
          called = true;
          return Promise.resolve(ok(1));
        },
      ],
    ],
    { now, refused },
  );
  assert.ok(t.ok && !called);
  assert.deepEqual(t.value.partial, [{ key: 'x', code: 'dependency.timeout' }]);
});

test('readParts: each reader gets its part’s own deadline (U11): its share of the time left, never more than PART_MS', async () => {
  const T = 1_000_000;
  const seen: (number | undefined)[] = [];
  const reader: PartReader[1] = s => {
    seen.push(s.until);
    return Promise.resolve(ok(1));
  };
  const at = (): number => T;
  await readParts({ environment: 'real', until: T + 60_000 }, [['a', reader]], { now: at, refused });
  await readParts({ environment: 'real', until: T + 8_000 }, [['a', reader]], { now: at, refused });
  await readParts({ environment: 'real' }, [['a', reader]], { now: at, refused });
  assert.deepEqual(seen, [T + PART_MS, T + 8_000, T + PART_MS]);
});
