/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxId, diffCache, entriesToSend, rebuildCaches, tableOf, TABLES, type RowBox, type RowOp } from './entry-tables.ts';

test('every cache key belongs to its table; entries name both ids', () => {
  assert.equal(tableOf('a:srcfiles:bio'), 'source_files');
  assert.equal(tableOf('a:bridges'), 'bridges');
  assert.equal(tableOf('a:bookmarks'), 'bookmarks');
  assert.equal(tableOf('a:usermedia:bio'), 'user_media');
  assert.equal(tableOf('a:curriculum:x'), null);
  assert.deepEqual(TABLES.source_files.entries('a:srcfiles:bio', { s1: { name: 'a.pdf' } }), [['bio', 's1', { name: 'a.pdf' }]]);
  assert.deepEqual(TABLES.bridges.entries('a:bridges', { p1: { 'el-ru': { n: 1 } } }), [['p1', 'el-ru', { n: 1 }]]);
  assert.deepEqual(TABLES.bookmarks.entries('a:bookmarks', { b1: { upd: 'x' } }), [['b1', null, { upd: 'x' }]]);
});

test('a write of a diffed cache queues only the entries that changed; a removal only at the version removed', () => {
  const was = { a: { note: 'x', upd: '1' }, b: { note: 'y', upd: '2' }, c: { note: 'z', upd: '3' } };
  const now = { a: { note: 'x', upd: '1' }, b: { note: 'Y', upd: '4' }, d: { note: 'new', upd: '5' } };
  assert.deepEqual(diffCache('bookmarks', 'a:bookmarks', was, now), [
    { a: 'b', b: null, change: { op: 'put', meta: { note: 'Y', upd: '4' } } },
    { a: 'd', b: null, change: { op: 'put', meta: { note: 'new', upd: '5' } } },
    { a: 'c', b: null, change: { op: 'del', upd: '3' } },
  ]);
  assert.deepEqual(
    diffCache('user_media', 'a:usermedia:bio', undefined, { m1: { kind: 'yt' } }),
    [{ a: 'bio', b: 'm1', change: { op: 'put', meta: { kind: 'yt' } } }],
    'unknown copy before: every entry is sent, none removed',
  );
});

test('the caches are rebuilt from the rows plus the outbox; a row changed since a removal here stays', () => {
  const op = (o: RowOp): RowOp => o;
  const box: RowBox = {
    [boxId('bookmarks', 'n', null)]: op({ t: 'bookmarks', a: 'n', b: null, op: 'put', meta: { upd: '9' }, mark: 1 }),
    [boxId('bookmarks', 'x', null)]: op({ t: 'bookmarks', a: 'x', b: null, op: 'del', upd: '1', mark: 1 }),
    [boxId('bookmarks', 'y', null)]: op({ t: 'bookmarks', a: 'y', b: null, op: 'del', upd: '5', mark: 1 }),
    [boxId('bridges', 'p', 'el')]: op({ t: 'bridges', a: 'p', b: 'el', op: 'del', mark: 1 }),
  };
  const have = rebuildCaches(
    'bookmarks',
    [
      ['x', null, { upd: '2' }],
      ['y', null, { upd: '5' }],
    ],
    box,
  );
  assert.deepEqual(Object.fromEntries(have), { 'a:bookmarks': { x: { upd: '2' }, n: { upd: '9' } } });
  const br = rebuildCaches('bridges', [['p', 'el', { n: 1 }]], box);
  assert.deepEqual(Object.fromEntries(br), { 'a:bridges': {} }, 'the last pair of a pack removed: the pack goes');
});

test('the first pull sends what the table lacks, and newer diffed entries; never one already queued', () => {
  const there = new Map<string, unknown>([
    [boxId('bookmarks', 'a', null), { upd: '1' }],
    [boxId('bookmarks', 'b', null), { upd: '5' }],
  ]);
  const caches = [['a:bookmarks', { a: { upd: '2' }, b: { upd: '4' }, c: { upd: '1' }, q: { upd: '9' } }] as const];
  const box: RowBox = { [boxId('bookmarks', 'q', null)]: { t: 'bookmarks', a: 'q', b: null, op: 'put', meta: {}, mark: 1 } };
  assert.deepEqual(entriesToSend('bookmarks', caches, there, box), [
    { a: 'a', b: null, meta: { upd: '2' } },
    { a: 'c', b: null, meta: { upd: '1' } },
  ]);
  assert.deepEqual(
    entriesToSend(
      'source_files',
      [['a:srcfiles:bio', { s1: { name: 'old' }, s2: { name: 'new' } }]],
      new Map([[boxId('source_files', 'bio', 's1'), {}]]),
      {},
    ),
    [{ a: 'bio', b: 's2', meta: { name: 'new' } }],
    'a table that is not diffed: only what it lacks',
  );
});
