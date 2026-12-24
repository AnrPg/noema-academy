/** The compilers' messages (compile-errors.ts): the first error's file and line in Go's, GCC's and Clang's, rustc's and javac's
    formats, the job's paths as the learner named them, and no place for a message in another form. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileError, gccError, goError, javaError, jobPath, rustError } from './compile-errors.ts';

test('go: ./main.go:7:13 after the package line', () => {
  const e = goError('# command-line-arguments\n./main.go:7:13: undefined: fmt.Prinln\n./main.go:9:2: x declared and not used\n');
  assert.deepEqual(e, { message: 'undefined: fmt.Prinln', file: 'main.go', line: 7, col: 13 });
  assert.deepEqual(goError('/work/util/strings.go:3:1: syntax error: unexpected }'), {
    message: 'syntax error: unexpected }',
    file: 'util/strings.go',
    line: 3,
    col: 1,
  });
  assert.equal(goError('go: cannot find main module'), null);
});

test('gcc and clang: the first error, not a warning or the "In function" line', () => {
  const gcc = [
    "main.c: In function 'main':",
    "main.c:3:5: warning: unused variable 'x' [-Wunused-variable]",
    "main.c:5:3: error: expected ';' before 'return'",
    '    5 |   return 0;',
  ].join('\n');
  assert.deepEqual(gccError(gcc), { message: "expected ';' before 'return'", file: 'main.c', line: 5, col: 3 });
  assert.deepEqual(gccError('/work/main.cpp:12:9: fatal error: vectr: No such file or directory'), {
    message: 'vectr: No such file or directory',
    file: 'main.cpp',
    line: 12,
    col: 9,
  });
  const link = gccError(
    "/usr/bin/ld: /tmp/ccX.o: in function `main':\nmain.c:(.text+0x9): undefined reference to `foo'\ncollect2: error: ld returned 1 exit status",
  );
  assert.ok(link && link.line === undefined && /undefined reference/.test(link.message), 'a linker error: no line');
});

test('rustc: error[E…] then the --> line', () => {
  const r = [
    'error[E0425]: cannot find value `y` in this scope',
    ' --> main.rs:3:20',
    '  |',
    '3 |     println!("{}", y);',
    '',
    'error: aborting due to 1 previous error',
  ].join('\n');
  assert.deepEqual(rustError(r), { message: 'cannot find value `y` in this scope', file: 'main.rs', line: 3, col: 20 });
  assert.deepEqual(rustError('error: expected one of `;` or `}`\n  --> /work/src/lib.rs:8:1'), {
    message: 'expected one of `;` or `}`',
    file: 'src/lib.rs',
    line: 8,
    col: 1,
  });
  assert.deepEqual(rustError('error: linking with `cc` failed'), { message: 'linking with `cc` failed' }, 'no place said');
  assert.equal(rustError('error: aborting due to 2 previous errors'), null);
});

test('javac: Main.java:3: error:', () => {
  const j = 'Main.java:3: error: \';\' expected\n        System.out.println("Hi")\n                                 ^\n1 error';
  assert.deepEqual(javaError(j), { message: "';' expected", file: 'Main.java', line: 3 });
});

test('by language; another format or nothing said: null', () => {
  assert.equal(compileError('go', './main.go:2:1: x')?.line, 2);
  assert.equal(compileError('cpp', 'main.cpp:4:2: error: y')?.line, 4);
  assert.equal(compileError('c', 'main.c:4:2: error: y')?.file, 'main.c');
  assert.equal(compileError('rust', 'error: z\n --> main.rs:1:1')?.line, 1);
  assert.equal(compileError('java', 'Main.java:9: error: z')?.line, 9);
  assert.equal(compileError('ruby', 'main.rb:2: syntax error'), null, 'Ruby has no compile step of this kind');
  assert.equal(compileError('go', '   '), null);
  assert.equal(jobPath('./a/b.go'), 'a/b.go');
  assert.equal(jobPath('/tmp/build123/main.c'), 'main.c');
});
