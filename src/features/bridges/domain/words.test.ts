/* 文A word linking without a DOM (domain/words.ts): words, folding, the longest entry, readings and formulas. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { find, index, mathRanges, readings, tokenize, type WordEntry } from './words.ts';

const hits = (text: string, entries: WordEntry[]): string =>
  find(text, index(entries))
    .map(m => m.entry.k + '=' + m.form)
    .join(' | ');

test("tokenize: ' and - stay inside a word, digits count as letters", () => {
  assert.equal(
    tokenize("Spark's data-skew, don’t 42x")
      .map(t => t.t)
      .join('|'),
    "Spark's|data-skew|don’t|42x",
  );
  assert.deepEqual(tokenize('ab cd')[1], { t: 'cd', i: 3, j: 5 });
  assert.deepEqual(tokenize(null), []);
});

test('find: the longest entry that starts at a word wins; case and accents do not matter', () => {
  const E = [{ k: 'data' }, { k: 'data skew', forms: ['data skews'] }, { k: 'κατάσταση', forms: ['καταστάσεις'] }];
  assert.equal(hits('Data skew hurts; data is fine', E), 'data skew=Data skew | data=data');
  assert.equal(hits('ΚΑΤΑΣΤΑΣΕΙΣ και καταστασεις', E), 'κατάσταση=ΚΑΤΑΣΤΑΣΕΙΣ | κατάσταση=καταστασεις');
});

test('find: the words of one entry are joined by spaces only, never across a line or a comma', () => {
  assert.equal(hits('data\nskew and data, skew', [{ k: 'data' }, { k: 'data skew' }]), 'data=data | data=data');
});

test('find: an entry marked case matches only as written', () => {
  assert.equal(hits('delta and Delta', [{ k: 'Delta', case: true }]), 'Delta=Delta');
});

test('find: nothing in an empty index', () => {
  assert.deepEqual(find('data', index([])), []);
  assert.deepEqual(find('data', null), []);
});

test('readings: Arabic clitics, an English possessive, a French elision', () => {
  assert.deepEqual(readings('والجدول'), ['والجدول', 'الجدول', 'جدول']);
  assert.deepEqual(readings("today's"), ["today's", 'today']);
  assert.deepEqual(readings("l'hélicase"), ["l'hélicase", 'hélicase']);
  assert.deepEqual(readings('plain'), ['plain']);
  assert.equal(find('والسلسلة بسلسلة للسلسلة السلاسل', index([{ k: 'سلسلة', forms: ['سلاسل'] }])).length, 4);
  assert.equal(find("l'hélicase d’hélicase hélicase", index([{ k: 'hélicase' }])).length, 3);
});

test('mathRanges: formulas as KaTeX finds them (a $ inside braces, an unclosed one left)', () => {
  assert.deepEqual(mathRanges('$ \\text{data skew} $ and data$x$s, \\(x\\), $\\text{a $ b}$ then $y'), [
    [0, 20],
    [29, 32],
    [35, 40],
    [42, 56],
  ]);
  assert.deepEqual(mathRanges('$$a$$ \\[b\\]'), [
    [0, 5],
    [6, 11],
  ]);
});
