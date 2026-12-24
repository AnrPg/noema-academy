import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODE_LIM, checkCodeItem, pyImports, riskyRegex } from './code.ts';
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

test('code@1: everything a run carries counts in its size (sql.setup and stdin too)', () => {
  const big = 'x'.repeat(30 * 1024);
  const py = checkCodeItem({ ...good(), files: { 'main.py': big }, readonly: [], solution: undefined, stdin: 'y'.repeat(16 * 1024) });
  assert.deepEqual(
    py.filter(e => /together over/.test(e)),
    [],
  );
  const py2 = checkCodeItem({
    ...good(),
    files: { 'main.py': big },
    readonly: [],
    solution: undefined,
    stdin: 'y'.repeat(16 * 1024),
    tests: [{ label: 'tEmpty', code: 'z'.repeat(8 * 1024) }, ...good().tests.slice(1)],
    setup: 'w'.repeat(8 * 1024),
  }).join('\n');
  assert.match(py2, /files, setup, sql\.setup, stdin and tests together are over 56 KB/);
  const sql = checkCodeItem({
    ...good(),
    language: 'sql',
    entry: 'activities/sum/q.sql',
    files: { 'q.sql': big },
    readonly: undefined,
    solution: undefined,
    packages: undefined,
    sql: { engine: 'sqlite', setup: 'v'.repeat(30 * 1024) },
    tests: [{ label: 'tEmpty', rows: [[1]] }],
  }).join('\n');
  assert.match(sql, /together are over 56 KB/);
});

test('code@1: the regular expression of an output test cannot freeze the page', () => {
  for (const safe of ['^4\\.0$', '\\d+ items?', '(ab|cd)+', '[(+*)]+x', '\\(a+\\)+', 'a{2}(b{3})+', '(?:x|y)?z*'])
    assert.equal(riskyRegex(safe), null, safe);
  for (const bad of ['(a+)+$', '(\\w*)*', '(\\d+,)*', '((ab)+c)+', '(?:a|b+){2,}', '(x+){1,9}', '(a)\\1', '(?<n>a)\\k<n>'])
    assert.notEqual(riskyRegex(bad), null, bad);
  // review 2, S6: a repeated {n}, a repeated alternation whose branches overlap, and ? inside a repeated group
  for (const bad of ['(a|a)*$', '(.*a){12}$', '^(.*,){11}x', '((a|a))*', '(\\d|x)+', '(a|ab)*c', '(a?){12}a{12}'])
    assert.notEqual(riskyRegex(bad), null, bad);
  for (const safe of ['(?<y>\\d{4})-(\\d\\d)', 'x*?y+?', '(?:ab|cd|ef){3}', '(a+)?b', '(?=x)\\w+'])
    assert.equal(riskyRegex(safe), null, safe);
  assert.match(riskyRegex('a'.repeat(CODE_LIM.regex + 1)) ?? '', /at most 500 characters/);
  const e = checkCodeItem({ ...good(), tests: [{ label: 'tEmpty', output: '^(a+)+$', match: 'regex' }] }).join('\n');
  assert.match(e, /tests\[0\]\.output: a repeated group/);
  assert.deepEqual(checkCodeItem({ ...good(), tests: [{ label: 'tEmpty', output: '^4\\.0\\s*$', match: 'regex' }] }), []);
});

test('code@1: the imports of a Python item need their packages (review 1, R26)', () => {
  assert.deepEqual(
    pyImports('import numpy as np, os\nfrom sklearn.linear_model import Ridge\n  import matplotlib.pyplot as plt\nfrom . import x\n'),
    ['numpy', 'os', 'sklearn', 'matplotlib'],
  );
  const item = (o: object) => ({ ...good(), ...o });
  // listed, the standard library, the item's own modules: fine
  assert.deepEqual(
    checkCodeItem(
      item({
        files: { 'main.py': 'import numpy as np\nimport json\nfrom helper import f\n', 'helper.py': 'f = 1\n' },
        readonly: [],
        solution: undefined,
      }),
    ),
    [],
  );
  const e = checkCodeItem(
    item({
      files: { 'main.py': 'import scipy.stats\n' },
      readonly: [],
      solution: { 'main.py': 'from sklearn.linear_model import Ridge\nimport scipy\n' },
      setup: 'import networkx as nx',
      tests: [{ label: 'tEmpty', code: 'import sympy\nassert True' }, good().tests[1]],
    }),
  );
  assert.deepEqual(e, [
    'files: main.py imports scipy: list scipy in "packages"',
    'solution: main.py imports sklearn: list scikit-learn in "packages"',
    'solution: main.py imports scipy: list scipy in "packages"',
    'setup imports networkx: list networkx in "packages"',
    'tests[0].code imports sympy: list sympy in "packages"',
  ]);
  // a file of the item named like a package is the item's own module
  assert.deepEqual(
    checkCodeItem(item({ files: { 'main.py': 'import regex\n', 'regex.py': 'x = 1\n' }, readonly: [], solution: undefined })),
    [],
  );
  // only Python is looked at
  const js = {
    ...good(),
    language: 'javascript',
    entry: 'activities/sum/main.js',
    files: { 'main.js': 'import numpy' },
    readonly: [],
    solution: undefined,
    packages: undefined,
  };
  assert.equal(checkCodeItem(js).filter(x => /imports/.test(x)).length, 0);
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

test('code@1: a language our server runs (go, java …): online only, output tests, its own limits', () => {
  const go = () => ({
    id: 'loops',
    runtime: 'code@1',
    entry: 'activities/loops/main.go',
    language: 'go',
    requiresNetwork: true,
    files: { 'main.go': 'package main\n', 'go.mod': 'module loops\n', 'in.txt': '3' },
    tests: [
      { label: 'tEmpty', stdin: '3\n', output: 'Hello 1\nHello 2\nHello 3', match: 'lines' },
      { label: 'tSum', hidden: true, exitCode: 0 },
    ],
    task: 'task',
    strings,
  });
  assert.deepEqual(checkCodeItem(go()), []);
  assert.deepEqual(
    checkCodeItem({ ...go(), language: 'java', entry: 'activities/loops/Main.java', files: { 'Main.java': 'class Main {}' } }),
    [],
  );
  assert.deepEqual(
    checkCodeItem({ ...go(), language: 'r', entry: 'activities/loops/main.R', files: { 'main.R': 'print(1)' } }),
    [],
    'main.R: an upper-case extension',
  );
  const e = (o: object): string => checkCodeItem({ ...go(), ...o }).join('\n');
  assert.match(e({ requiresNetwork: undefined }), /runs on our server: set "requiresNetwork": true/);
  assert.match(e({ tests: [{ label: 'tEmpty', code: 'assert x' }] }), /a go test is an output test/);
  assert.match(e({ tests: [{ label: 'tEmpty', exitCode: 300 }] }), /exitCode must be a whole number 0–255/);
  assert.match(e({ tests: [{ label: 'tEmpty', stdin: 'x' }] }), /has output \(what the program prints\) or exitCode/);
  assert.match(e({ setup: 'x' }), /setup: not for a go item/);
  assert.match(e({ timeMs: 5000 }), /timeMs: not for a go item/);
  assert.match(e({ files: { 'main.go': 'x', 'evil.py': 'y' } }), /evil\.py: a go item takes \.go/);
  const many = [1, 2, 3, 4, 5, 6].map(i => ({ label: i === 1 ? 'tEmpty' : 'tSum', stdin: String(i), output: 'x' }));
  assert.match(e({ tests: many }), /at most 5 different inputs/);
  assert.match(e({ language: 'kotlin' }), /language must be one of/, 'no image yet: not offered');
  assert.match(
    checkCodeItem({ ...good(), tests: [{ label: 'tEmpty', output: '0', exitCode: 0 }] }).join('\n'),
    /exitCode: only for a test of a language our server runs/,
  );
});
