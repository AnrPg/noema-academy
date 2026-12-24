/* The job store in memory keeps copies (as IndexedDB does): a job changed after put is not changed in the store. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryJobStore } from './job-store.ts';

test('put, get, all, delete; records are copies', async () => {
  const s = memoryJobStore<{ id: string; n: number }>();
  const j = { id: 'a', n: 1 };
  await s.put(j);
  j.n = 2;
  const got = await s.get('a');
  assert.ok(got.ok && got.value?.n === 1);
  await s.put({ id: 'b', n: 3 });
  const all = await s.all();
  assert.ok(all.ok && all.value.length === 2);
  await s.delete('a');
  const gone = await s.get('a');
  assert.ok(gone.ok && gone.value === undefined);
});
