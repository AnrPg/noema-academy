import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OUT_MAX, capText, errorKind, outputMatches, rowsDiff, rowsMatch, truthy } from './grade.ts';
import type { SandboxTable } from './grade.ts';

test('outputMatches: the five modes', () => {
  const cases: [string, string, string | undefined, boolean][] = [
    // trim (the default): line ends and the ends of the whole text do not count, inner lines do
    ['a\nb\n', 'a\nb', undefined, true],
    ['a  \r\nb\r\n\n', 'a\nb', 'trim', true],
    ['a\n\nb', 'a\nb', undefined, false],
    [' a', 'a', undefined, true],
    ['a b', 'a  b', undefined, false],
    // exact: every character
    ['a\n', 'a', 'exact', false],
    ['a', 'a', 'exact', true],
    // lines: the non-empty lines, each trimmed
    ['  a\n\n b \n', 'a\nb', 'lines', true],
    ['a\nb\nc', 'a\nb', 'lines', false],
    ['a\nc', 'a\nb', 'lines', false],
    // contains
    ['the total is 42.', 'is 42', 'contains', true],
    ['the total is 4', 'is 42', 'contains', false],
    // regex (multiline), a bad pattern never matches
    ['x\ntotal: 42\n', '^total: \\d+$', 'regex', true],
    ['total: 4x', '^total: \\d+$', 'regex', false],
    ['anything', '(', 'regex', false],
  ];
  for (const [got, want, match, ok] of cases) assert.equal(outputMatches(got, want, match), ok, JSON.stringify([got, want, match]));
});

const T = (rows: unknown[][], extra: Partial<SandboxTable> = {}): SandboxTable => ({ columns: ['name', 'pop'], rows, ...extra });

test('rowsMatch: order, tolerance, columns, empty results', () => {
  const want = [
    ['Athens', 664],
    ['Patras', 215],
  ];
  assert.equal(
    rowsMatch(
      T([
        ['Patras', 215],
        ['Athens', 664],
      ]),
      want,
      undefined,
      false,
    ),
    true,
    'unordered: any order',
  );
  assert.equal(
    rowsMatch(
      T([
        ['Patras', 215],
        ['Athens', 664],
      ]),
      want,
      undefined,
      true,
    ),
    false,
    'ordered: the order counts',
  );
  assert.equal(
    rowsMatch(
      T([
        ['Athens', 664],
        ['Patras', 215],
      ]),
      want,
      undefined,
      true,
    ),
    true,
  );
  assert.equal(
    rowsMatch(
      T([
        ['Athens', 664.0000000001],
        ['Patras', 215],
      ]),
      want,
      undefined,
      true,
    ),
    true,
    'numbers within 1e-9',
  );
  assert.equal(
    rowsMatch(
      T([
        ['Athens', 664.0000000001],
        ['Patras', 215],
      ]),
      want,
      undefined,
      false,
    ),
    true,
    'unordered: 12 digits',
  );
  assert.equal(
    rowsMatch(
      T([
        ['Athens', 665],
        ['Patras', 215],
      ]),
      want,
      undefined,
      false,
    ),
    false,
  );
  assert.equal(
    rowsMatch(
      T([
        ['Athens', '664'],
        ['Patras', 215],
      ]),
      want,
      undefined,
      false,
    ),
    false,
    'a text is not a number',
  );
  assert.equal(
    rowsMatch(
      T([
        ['Athens', 664],
        ['Patras', 215],
      ]),
      want,
      ['NAME', 'Pop'],
      false,
    ),
    true,
    'columns: case does not count',
  );
  assert.equal(
    rowsMatch(
      T([
        ['Athens', 664],
        ['Patras', 215],
      ]),
      want,
      ['city', 'pop'],
      false,
    ),
    false,
    'columns: names count',
  );
  assert.equal(
    rowsMatch(
      T([
        ['Athens', 664],
        ['Patras', 215],
      ]),
      want,
      ['name'],
      false,
    ),
    false,
    'columns: their number counts',
  );
  assert.equal(rowsMatch(T([['Athens', 664]]), want, undefined, false), false, 'a missing row');
  assert.equal(
    rowsMatch(
      T([
        ['Athens', 664],
        ['Athens', 664],
      ]),
      want,
      undefined,
      false,
    ),
    false,
    'a repeated row is not another',
  );
  assert.equal(rowsMatch(undefined, [], undefined, false), true, 'no result set and no rows expected');
  assert.equal(rowsMatch(undefined, want, undefined, false), false, 'no result set (the last statement returned no rows)');
  assert.equal(rowsMatch(T([]), [], undefined, false), true, 'an empty result set');
});

test('rowsMatch: a cut result never matches (R16: the 500-row cut must not make a wrong query pass)', () => {
  const want = Array.from({ length: 500 }, (_, i) => [String(i), i]);
  const kept = want.map(r => [...r]);
  assert.equal(rowsMatch(T(kept, { rowCount: 500 }), want, undefined, true), true, 'exactly 500 rows');
  assert.equal(rowsMatch(T(kept, { rowCount: 600, cut: true }), want, undefined, true), false, '600 rows, the first 500 kept');
  assert.equal(rowsMatch(T(kept, { rowCount: 600 }), want, undefined, true), false, 'the count alone decides too');
  assert.equal(rowsMatch(T(kept, { rowCount: 500, cut: true }), want, undefined, true), false, 'cut for size');
});

test('rowsDiff: says what is missing, what is extra, and where the order breaks', () => {
  const want = [
    ['Athens', 664],
    ['Patras', 215],
    ['Larissa', 148],
  ];
  const d = rowsDiff(
    T([
      ['Athens', 664],
      ['Volos', 86],
    ]),
    want,
    undefined,
    false,
  );
  assert.deepEqual(d.count, { want: 3, got: 2 });
  assert.deepEqual(d.missing, [
    ['Patras', 215],
    ['Larissa', 148],
  ]);
  assert.deepEqual(d.extra, [['Volos', 86]]);
  assert.equal(d.order, undefined);
  const o = rowsDiff(
    T([
      ['Athens', 664],
      ['Larissa', 148],
      ['Patras', 215],
    ]),
    want,
    undefined,
    true,
  );
  assert.deepEqual([o.missing, o.extra, o.order], [[], [], 1], 'the same rows in another order: the first wrong position');
  const c = rowsDiff(T(want), want, ['city', 'pop'], false);
  assert.deepEqual(c.columns, { want: ['city', 'pop'], got: ['name', 'pop'] });
  const n = rowsDiff(undefined, want, undefined, false);
  assert.deepEqual([n.count, n.missing.length, n.extra.length], [{ want: 3, got: 0 }, 3, 0], 'no result set');
  const many = rowsDiff(T(Array.from({ length: 20 }, (_, i) => ['x', i])), [], undefined, false);
  assert.equal(many.extra.length, 5, 'at most 5 rows each');
  assert.equal(rowsDiff(T([], { rowCount: 900, cut: true }), want, undefined, false).cut, true);
});

test('truthy: the value of a check query', () => {
  for (const v of [1, -2, 0.5, true, 't', 'TRUE', ' yes ', '1']) assert.equal(truthy(v), true, JSON.stringify(v));
  for (const v of [0, false, null, undefined, '', 'no', '0', 'f', 'false']) assert.equal(truthy(v), false, JSON.stringify(v));
});

test('capText: cuts at the limit and says so', () => {
  assert.deepEqual(capText('abc', 5), { text: 'abc', cut: false });
  assert.deepEqual(capText('abcdef', 3), { text: 'abc', cut: true });
  assert.deepEqual(capText(undefined), { text: '', cut: false });
  assert.equal(capText('x'.repeat(OUT_MAX + 10)).text.length, OUT_MAX);
});

test('errorKind: the type and message of an uncaught error (R12: Chromium says "Uncaught …")', () => {
  assert.deepEqual(errorKind("Uncaught SyntaxError: Unexpected token '='"), { type: 'SyntaxError', message: "Unexpected token '='" });
  assert.deepEqual(errorKind('SyntaxError: missing ) after argument list'), {
    type: 'SyntaxError',
    message: 'missing ) after argument list',
  });
  assert.deepEqual(errorKind('Uncaught ReferenceError: x is not defined'), { type: 'ReferenceError', message: 'x is not defined' });
  assert.deepEqual(errorKind('Uncaught (in promise) TypeError: no'), { type: 'TypeError', message: 'no' });
  assert.deepEqual(errorKind('Uncaught 5'), { type: 'Error', message: '5' });
  assert.deepEqual(errorKind('Uncaught AssertionError: expected 1, got 2'), { type: 'AssertionError', message: 'expected 1, got 2' });
});

test('rowsMatch: ordered and unordered tests compare numbers the same way (review 2, S14)', () => {
  const t = (rows: unknown[][]) => ({ columns: ['v'], rows, rowCount: rows.length });
  const cases: [unknown, unknown, boolean][] = [
    [1e-13, 0, true], // an AVG of values that cancel
    [-1e-12, 0, true],
    [0.1 + 0.2, 0.3, true],
    [1e-6, 0, false],
    [100.0000000001, 100, true],
    [100.001, 100, false],
    ['1', 1, false],
  ];
  for (const [got, want, same] of cases)
    for (const ordered of [true, false])
      assert.equal(
        rowsMatch(t([[got], ['x']]), [[want], ['x']], undefined, ordered),
        same,
        `${String(got)} vs ${String(want)}, ordered ${ordered}`,
      );
  // and rowsDiff agrees with rowsMatch: no missing or extra row for a match
  const d = rowsDiff(t([[1e-13]]), [[0]], undefined, false);
  assert.deepEqual([d.missing, d.extra], [[], []]);
});
