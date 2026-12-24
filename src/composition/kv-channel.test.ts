/// <reference types="node" />
/** The key/value channel between two devices of one account over the in-memory cloud: compare-and-swap, merged copies,
    changed-rows-only pulls, deletions, the entry tables' outbox (docs/SYNC.md §Key/value). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ok, OK_VOID } from '../kernel/result.ts';
import { memoryCloud } from '../adapters/memory/remote.ts';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { createErrorReporter } from '../adapters/local/error-reporter.ts';
import type { RemoteRows } from '../ports/remote.ts';
import type { Entry, EntryTable, EntryTableServer } from '../ports/cloud.ts';
import { createKvChannel, type KvHost } from '../features/sync/application/kv-channel.ts';

const ACC = 'u_1';
const key = (k: string): string => `noema1:${ACC}:${k}`;

async function world() {
  let t = Date.UTC(2026, 11, 23, 10);
  const now = (): number => (t += 1000);
  const cloud = memoryCloud({ now });
  cloud.addUser('a@example.com', 'pw');
  const tables = new Map<string, Entry>();
  const server: EntryTableServer = {
    list: (tb: EntryTable) => Promise.resolve(ok([...tables.entries()].filter(([k]) => k.startsWith(`${tb}|`)).map(([, e]) => e))),
    put: (tb, a, b, meta) => {
      tables.set(`${tb}|${a}|${b ?? ''}`, [a, b, meta]);
      return Promise.resolve(OK_VOID);
    },
    remove: (tb, a, b) => {
      tables.delete(`${tb}|${a}|${b ?? ''}`);
      return Promise.resolve(OK_VOID);
    },
  };
  const device = async () => {
    const d = cloud.device();
    assert.ok((await d.auth.signIn('a@example.com', 'pw')).ok);
    const storage = memoryStorage();
    const events = { remote: [] as string[][], pulled: [] as string[][], restorePoints: 0, many: 0, deletes: [] as string[] };
    const rows: RemoteRows = {
      ...d.remote.rows,
      getMany: (c, keys) => {
        events.many += keys.length;
        return d.remote.rows.getMany(c, keys);
      },
      delete: (c, k, o) => {
        events.deletes.push(`${k}:${String(!!o?.keepalive)}`);
        return d.remote.rows.delete(c, k, o);
      },
    };
    const host: KvHost = {
      accountKeys: () => [...storage.kvMap.keys()].filter(k => k.startsWith(`noema1:${ACC}:`)).map(k => k.slice(`noema1:${ACC}:`.length)),
      restorePoint: () => {
        events.restorePoints++;
        return Promise.resolve();
      },
      mergeCurriculum: null,
      geminiKey: () => ({ get: () => null, set: () => undefined }),
      importLegacySettings: () => Promise.resolve([]),
      legacyProgress: () => Promise.resolve(),
      settingsChanged: () => undefined,
      changed: () => undefined,
      remote: (_a, keys) => events.remote.push([...keys]),
      pulled: (_a, keys) => events.pulled.push([...keys]),
      beforeLeave: () => undefined,
    };
    const ch = createKvChannel({ kv: storage.kv, rows, tables: server, now, errors: createErrorReporter(), host });
    const write = (k: string, v: unknown): void => {
      storage.kv.set(key(k), JSON.stringify(v));
      ch.noteLocal(ACC, key(k));
    };
    const read = (k: string): unknown => {
      const r = storage.kv.get(key(k));
      return r.ok && r.value ? JSON.parse(r.value) : null;
    };
    return { ch, storage, events, write, read };
  };
  return { A: await device(), B: await device(), tables };
}

const pending = async (ch: { pending(a: string): Promise<{ ok: boolean; value?: number }> }) => (await ch.pending(ACC)).value;

test('a record written on A reaches B; a pull where nothing changed downloads no row again', async () => {
  const { A, B } = await world();
  A.write('note:1', { text: 'hello' });
  assert.equal(await pending(A.ch), 1);
  assert.ok((await A.ch.push(ACC, { keepalive: false })).ok);
  assert.equal(await pending(A.ch), 0);
  const p = await B.ch.pull(ACC, { reason: 'manual' });
  assert.ok(p.ok);
  assert.deepEqual(p.value, [key('note:1')]);
  assert.deepEqual(B.read('note:1'), { text: 'hello' });
  assert.deepEqual(B.events.pulled.at(-1), [key('note:1')]);
  const before = B.events.many;
  assert.ok((await B.ch.pull(ACC, { reason: 'manual' })).ok);
  assert.equal(B.events.many, before, 'only the keys and versions were read');
});

test('both devices change one record: the second push is refused (compare-and-swap) and the copies are combined, nothing lost', async () => {
  const { A, B } = await world();
  A.write('note:2', { a: 1 });
  await A.ch.push(ACC, { keepalive: false });
  await B.ch.pull(ACC, { reason: 'manual' });
  A.write('note:2', { a: 1, fromA: true });
  B.write('note:2', { a: 1, fromB: true });
  assert.ok((await A.ch.push(ACC, { keepalive: false })).ok);
  assert.ok((await B.ch.push(ACC, { keepalive: false })).ok);
  assert.deepEqual(B.read('note:2'), { a: 1, fromA: true, fromB: true }, 'B keeps both changes');
  assert.ok(
    B.events.remote.some(k => k.includes(key('note:2'))),
    'the open page is told of the combined copy',
  );
  await A.ch.pull(ACC, { reason: 'manual' });
  assert.deepEqual(A.read('note:2'), { a: 1, fromA: true, fromB: true }, 'A gets the combined copy');
});

test('a record deleted on one device goes on the other, unless that one changed it since (then it is sent again)', async () => {
  const { A, B } = await world();
  A.write('note:3', { x: 1 });
  A.write('note:4', { y: 1 });
  await A.ch.push(ACC, { keepalive: false });
  await B.ch.pull(ACC, { reason: 'manual' });
  for (const k of ['note:3', 'note:4']) {
    A.storage.kv.delete(key(k));
    A.ch.noteLocal(ACC, key(k));
  }
  B.write('note:4', { y: 2 });
  await A.ch.push(ACC, { keepalive: false });
  await B.ch.pull(ACC, { reason: 'manual' });
  assert.equal(B.read('note:3'), null);
  assert.deepEqual(B.read('note:4'), { y: 2 }, 'keeping data beats losing it');
  assert.ok(((await pending(B.ch)) ?? 0) >= 1, 'B sends it again');
});

test('a delete pushed when the page is going away is sent with keepalive, as a changed record is', async () => {
  const { A, B } = await world();
  A.write('note:5', { x: 1 });
  await A.ch.push(ACC, { keepalive: false });
  A.storage.kv.delete(key('note:5'));
  A.ch.noteLocal(ACC, key('note:5'));
  await A.ch.push(ACC, { keepalive: true });
  assert.deepEqual(A.events.deletes, ['note:5:true']);
  assert.equal(await pending(A.ch), 0);
  await B.ch.pull(ACC, { reason: 'manual' });
  assert.equal(B.read('note:5'), null);
});

test('an entry of an entry table is queued once (the last change wins) and sent with the next push', async () => {
  const { A, tables } = await world();
  A.ch.queueRow(ACC, 'bookmarks', 'b1', null, { op: 'put', meta: { id: 'b1', note: 'one' } });
  A.ch.queueRow(ACC, 'bookmarks', 'b1', null, { op: 'put', meta: { id: 'b1', note: 'two' } });
  assert.equal(await pending(A.ch), 1);
  assert.ok((await A.ch.push(ACC, { keepalive: false })).ok);
  assert.deepEqual(tables.get('bookmarks|b1|')?.[2], { id: 'b1', note: 'two' });
  assert.equal(await pending(A.ch), 0);
});
