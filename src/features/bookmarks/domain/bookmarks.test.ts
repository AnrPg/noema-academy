/// <reference types="node" />
/** 🔖 Bookmarks (docs/BOOKMARKS.md): the record, the store and its merge, a quote found again, the page's filters. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  asBookmark,
  bookmarks,
  bySubject,
  compact,
  contextOf,
  edit,
  filter,
  find,
  firstWords,
  locate,
  locateScored,
  merge,
  newId,
  parseStore,
  put,
  remove,
  type Bookmark,
} from './bookmarks.ts';

const T0 = '2026-12-16T10:00:00.000Z',
  T1 = '2026-12-16T11:00:00.000Z',
  T2 = '2026-12-16T12:00:00.000Z';
const bm = (o: Partial<Bookmark> = {}): Bookmark => ({
  id: 'k1',
  kind: 'block',
  sj: 'bio',
  sjTitle: 'Biology',
  h: '#/s/ch01-s01/b1',
  key: 'block:ch01-s01/b1',
  title: 'The cell membrane',
  path: ['1. Cells', 'Membranes'],
  at: T0,
  upd: T0,
  ...o,
});

describe('the record', () => {
  test('a valid value is read; anything else is not a bookmark', () => {
    assert.deepEqual(asBookmark(bm()), bm());
    assert.equal(asBookmark({ ...bm(), h: 'https://x' }), null);
    assert.equal(asBookmark({ ...bm(), kind: 'nope' }), null);
    assert.equal(asBookmark('x'), null);
    assert.equal(asBookmark({ ...bm(), color: 'purple' })?.color, undefined);
  });
  test('a broken store is empty; tombstones and bookmarks are kept', () => {
    assert.deepEqual(parseStore('nope'), {});
    assert.deepEqual(parseStore(null), {});
    const st = parseStore(JSON.stringify({ k1: bm(), k2: { del: true, upd: T1 }, k3: { id: 'zz' } }));
    assert.deepEqual(Object.keys(st).sort(), ['k1', 'k2']);
    assert.equal(bookmarks(st).length, 1);
  });
});

describe('the store', () => {
  test('put, find, edit, remove', () => {
    let st = put({}, bm(), T0);
    assert.equal(find(st, 'bio', 'block:ch01-s01/b1')?.id, 'k1');
    st = edit(st, 'k1', { note: '  check this  ', color: 'green' }, T1);
    assert.equal(find(st, 'bio', 'block:ch01-s01/b1')?.note, 'check this');
    assert.equal(find(st, 'bio', 'block:ch01-s01/b1')?.color, 'green');
    st = remove(st, 'k1', T2);
    assert.equal(bookmarks(st).length, 0);
    assert.deepEqual(st['k1'], { id: 'k1', del: true, upd: T2 });
  });
  test('a second bookmark of the same thing replaces the first; text bookmarks never do', () => {
    let st = put({}, bm(), T0);
    st = put(st, bm({ id: 'k2' }), T1);
    assert.deepEqual(
      bookmarks(st).map(b => b.id),
      ['k2'],
    );
    st = put(st, bm({ id: 't1', kind: 'text', key: 'text:b1', quote: 'lipid' }), T1);
    st = put(st, bm({ id: 't2', kind: 'text', key: 'text:b1', quote: 'bilayer' }), T1);
    assert.equal(bookmarks(st).filter(b => b.kind === 'text').length, 2);
  });
  test('merge: per entry the later change wins, a removal included', () => {
    const a = put({}, bm({ note: 'here' }), T1);
    const b = remove(put({}, bm(), T0), 'k1', T2);
    assert.equal(bookmarks(merge(a, b)).length, 0);
    assert.equal(bookmarks(merge(b, a)).length, 0);
    const c = edit(a, 'k1', { note: 'later' }, '2026-12-17T00:00:00.000Z');
    assert.equal(bookmarks(merge(b, c))[0]?.note, 'later');
  });
  test('old tombstones are dropped', () => {
    const st = remove(put({}, bm(), T0), 'k1', '2026-01-01T00:00:00.000Z');
    assert.deepEqual(compact(st, Date.parse(T0)), {});
    assert.equal(Object.keys(compact(remove(put({}, bm(), T0), 'k1', T1), Date.parse(T2))).length, 1);
  });
  test('ids are new', () => {
    let r = 0.1;
    const a = newId(() => (r += 0.2), 1000),
      b = newId(() => (r += 0.2), 1000);
    assert.notEqual(a, b);
    assert.match(a, /^k[0-9a-z]+$/);
  });
});

describe('a quote found again', () => {
  const text = 'The membrane is a lipid bilayer. A lipid bilayer\n   keeps   water out; proteins cross the lipid bilayer.';
  test('with its context, the right one of several', () => {
    const second = text.indexOf('A lipid bilayer') + 2;
    const ctx = contextOf(text, second, second + 'lipid bilayer'.length);
    const r = locate(text, 'lipid bilayer', ctx.pre, ctx.post);
    assert.deepEqual(r, [second, second + 13]);
  });
  test('across a reflow of white space', () => {
    const r = locate(text, 'bilayer keeps water', '', '');
    assert.ok(r);
    assert.equal(text.slice(r[0], r[1]).replace(/\s+/g, ' '), 'bilayer keeps water');
  });
  test('a score to compare places in several blocks: the block whose context matches wins', () => {
    const a = 'Cells: the lipid bilayer is thin.',
      b = 'The membrane is a lipid bilayer. A lipid bilayer keeps water out.';
    const at = b.indexOf('A lipid bilayer') + 2;
    const ctx = contextOf(b, at, at + 13);
    const sa = locateScored(a, 'lipid bilayer', ctx.pre, ctx.post),
      sb = locateScored(b, 'lipid bilayer', ctx.pre, ctx.post);
    assert.ok(sa && sb && sb.score > sa.score);
    assert.deepEqual(sb.at, [at, at + 13]);
  });
  test('gone: null', () => {
    assert.equal(locate(text, 'chlorophyll'), null);
    assert.equal(locate(text, '   '), null);
  });
  test('first words', () => {
    assert.equal(firstWords('short'), 'short');
    assert.ok(firstWords('word '.repeat(40), 30).endsWith('…'));
  });
});

describe('the page', () => {
  const list = [
    bm(),
    bm({ id: 'k2', kind: 'text', key: 'text:x', quote: 'Ωσμωτική πίεση', note: 'exam' }),
    bm({ id: 'k3', sj: 'chem', sjTitle: 'Chemistry', key: 'section:s', kind: 'section', title: 'Bonds' }),
  ];
  test('words, accents and kinds', () => {
    assert.deepEqual(
      filter(list, { q: 'ωσμωτικη' }).map(b => b.id),
      ['k2'],
    );
    assert.deepEqual(
      filter(list, { q: 'EXAM' }).map(b => b.id),
      ['k2'],
    );
    assert.deepEqual(
      filter(list, { kinds: ['section'] }).map(b => b.id),
      ['k3'],
    );
    assert.deepEqual(
      filter(list, { sj: 'bio' }).map(b => b.id),
      ['k1', 'k2'],
    );
  });
  test('grouped by subject', () => {
    assert.deepEqual(
      bySubject(list).map(g => [g.sj, g.items.length]),
      [
        ['bio', 2],
        ['chem', 1],
      ],
    );
  });
});
