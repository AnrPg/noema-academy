import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinProgram, toJs, whereIs } from './program.ts';

test('toJs: JavaScript passes through; TypeScript loses its types and keeps its lines', () => {
  assert.deepEqual(toJs('javascript', 'let x: number = 1', 'a.js'), { js: 'let x: number = 1' });
  assert.deepEqual(toJs('typescript', 'const a = 1;', 'data.js'), { js: 'const a = 1;' }, 'a .js file of a TypeScript item');
  const r = toJs('typescript', 'interface P { x: number }\nfunction sq(p: P): number {\n  return p.x * p.x;\n}\n', 'main.ts');
  assert.ok('js' in r);
  assert.ok(!r.js.includes(': number'));
  assert.equal(r.js.split('\n').length, 5, 'the same number of lines');
  assert.ok(r.js.split('\n')[2]?.includes('return p.x * p.x'), 'each line where it was');
});

test('toJs: a TypeScript syntax error names the file and the line', () => {
  const r = toJs('typescript', 'const a = 1;\nconst y: number = (;\n', 'main.ts');
  assert.ok('error' in r);
  assert.equal(r.error.type, 'SyntaxError');
  assert.equal(r.error.file, 'main.ts');
  assert.equal(r.error.line, 2);
  assert.ok(!/\(\d+:\d+\)$/.test(r.error.message), 'the position is not repeated in the message');
});

test('joinProgram: the other files first, the entry last; whereIs maps a line back to its file', () => {
  const j = joinProgram({
    language: 'javascript',
    entry: 'main.js',
    files: { 'main.js': 'run();\nnope();', 'lib.js': 'function run() {}\n', 'data.csv': 'a,b' },
  });
  assert.ok('program' in j);
  assert.deepEqual(j.starts, [
    ['lib.js', 0],
    ['main.js', 2],
  ]);
  assert.equal(j.program, 'function run() {}\n\nrun();\nnope();\n');
  assert.deepEqual(whereIs(j.starts, 1), { file: 'lib.js', line: 1 });
  assert.deepEqual(whereIs(j.starts, 4), { file: 'main.js', line: 2 });
  assert.deepEqual(whereIs(j.starts, 0), {});
  assert.deepEqual(whereIs([], 3), {});
});

test('joinProgram: a TypeScript error in any file stops the join', () => {
  const j = joinProgram({ language: 'typescript', entry: 'main.ts', files: { 'main.ts': 'ok();\n', 'lib.ts': 'let = ;\n' } });
  assert.ok('error' in j);
  assert.equal(j.error.file, 'lib.ts');
});
