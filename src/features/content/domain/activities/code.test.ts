import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCodeItem } from './code.ts';
import { engineUses, gameUses } from './registry.ts';

const strings = {
  en: { task: 'Write total(xs).', tEmpty: 'An empty list', tSum: 'A sum' },
  el: { task: 'Γράψε…', tEmpty: 'Κενή', tSum: 'Άθροισμα' },
};
const good = () => ({
  id: 'sum',
  runtime: 'code@1',
  entry: 'activities/sum/main.py',
  language: 'python',
  stateVersion: 1,
  files: { 'main.py': 'def total(xs):\n    return 0\n', 'data.csv': 'a,b\n1,2\n' },
  readonly: ['data.csv'],
  solution: { 'main.py': 'def total(xs):\n    return sum(xs)\n' },
  tests: [
    { label: 'tEmpty', code: 'assert total([]) == 0' },
    { label: 'tSum', hidden: true, weight: 2, stdin: '', output: '6', match: 'trim' },
  ],
  task: 'task',
  packages: ['numpy', 'pandas'],
  strings,
});

test('code@1: a whole python item passes', () => {
  assert.deepEqual(checkCodeItem(good()), []);
});

test('code@1: the language, the files, the entry and the tests are checked', () => {
  const bad = { ...good(), language: 'cobol' };
  assert.match(checkCodeItem(bad).join('\n'), /language must be one of/);
  const e = checkCodeItem({ ...good(), entry: 'activities/sum/other.py', files: { 'main.py': 'x', 'evil.sh': 'rm' } }).join('\n');
  assert.match(e, /evil\.sh: a python item takes/);
  assert.match(e, /entry must name one of the files/);
  const t = checkCodeItem({ ...good(), tests: [{ label: 'tNope', code: 'x', output: 'y' }] }).join('\n');
  assert.match(t, /exactly one of code/);
  assert.match(t, /the string tNope is missing in strings\.el, strings\.en/);
  assert.match(
    checkCodeItem({ ...good(), tests: [{ label: 'tSum', hidden: true, code: 'x' }] }).join('\n'),
    /at least one test is visible/,
  );
  assert.match(checkCodeItem({ ...good(), packages: ['tensorflow'] }).join('\n'), /packages must be some of/);
  assert.match(checkCodeItem({ ...good(), timeMs: 60000 }).join('\n'), /timeMs/);
  assert.match(checkCodeItem({ ...good(), task: undefined }).join('\n'), /task is required/);
  assert.match(checkCodeItem({ ...good(), readonly: ['main.py'] }).join('\n'), /readonly: the entry/);
  assert.match(checkCodeItem({ ...good(), tests: [{ label: 'tEmpty', output: '(', match: 'regex' }] }).join('\n'), /not a valid regular/);
});

test('code@1: a sql item has its engine and row tests', () => {
  const sql = {
    ...good(),
    language: 'sql',
    entry: 'activities/sum/q.sql',
    files: { 'q.sql': 'SELECT 1;' },
    readonly: undefined,
    solution: undefined,
    packages: undefined,
    sql: { engine: 'sqlite', setup: 'CREATE TABLE t(a INT);' },
    tests: [
      { label: 'tEmpty', rows: [[1]] },
      { label: 'tSum', query: 'SELECT 1' },
    ],
  };
  assert.deepEqual(checkCodeItem(sql), []);
  assert.match(checkCodeItem({ ...sql, sql: { engine: 'oracle' } }).join('\n'), /sql\.engine/);
  assert.match(checkCodeItem({ ...sql, tests: [{ label: 'tEmpty', code: 'x' }] }).join('\n'), /exactly one of rows/);
  assert.match(checkCodeItem({ ...sql, stdin: 'x' }).join('\n'), /stdin: not for a sql item/);
});

test('code@1: one run must fit one message', () => {
  const big = 'x'.repeat(30 * 1024);
  const e = checkCodeItem({ ...good(), files: { 'main.py': big, 'b.py': big }, readonly: [], solution: undefined }).join('\n');
  assert.match(e, /together over 48 KB/);
});

test('code@1: practice of the real skill counts neither in the mix of engines nor in the minigames', () => {
  const pack = {
    activities: { items: [good(), { id: 'sim', runtime: 'sim-spec@1', spec: { engine: 'ode@1' } }] },
    chapters: [
      {
        id: 'ch01',
        sections: [
          {
            blocks: [
              { t: 'interactive', activity: 'sum' },
              { t: 'interactive', activity: 'sim' },
            ],
          },
        ],
        exercises: [{ type: 'sim', activity: 'sum' }],
      },
    ],
  };
  assert.deepEqual(engineUses(pack), { 'ode@1': 1 });
  assert.equal(gameUses(pack).total, 1);
});
