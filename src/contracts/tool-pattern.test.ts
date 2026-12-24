import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compilePattern, PATTERN_LIM } from './tool-pattern.ts';
import { assertionListProblem, evaluate, evaluateOne, matchBudget, patternProblem, TOOL_LIM } from './tool-task.ts';

/** the wall-clock bounds below hold on a quiet machine; on a busy CI runner only the step counts are checked (NOEMA_PERF=1 checks both) */
const PERF = process.env.NOEMA_PERF === '1';

const yes = (p: string, v: string): boolean | null => {
  const c = compilePattern(p);
  assert.ok(c.ok, `${p}: ${c.ok ? '' : c.why}`);
  return c.pattern.test(v);
};

test('the pattern language means what RegExp means on it (the same yes/no on every value)', () => {
  const patterns = [
    '^python3\\.(1[0-3])$',
    '^python3\\.1[0-9]$',
    'abc',
    '^a.c$',
    '^[a-z0-9-]{3,63}$',
    '^(?:dev|prod)-[a-z]+$',
    'logs|data',
    '\\d+\\.\\d*',
    '^\\w+@\\w+\\.com$',
    '\\bcat\\b',
    '\\Bat',
    '^$',
    '[^a-c]x',
    '^\\s*select\\s',
    '[\\d-]',
    '[a-]z',
    'a{2}b{1,}c{0,2}$',
    'x?y+z*',
    'é+',
    '\\u00e9\\x41',
    '\\u{1F600}',
    '[\\u0041-\\u005a]+',
    '.*.*.*.*!',
    '^(a|ab)(c|bcd)(d*)$',
    'a.*?b',
    '\\.\\*\\+\\?\\(\\)\\[\\]\\{\\}\\|\\/\\^\\$\\\\',
  ];
  const values = [
    '',
    'python3.12',
    'python3.9',
    'python3.13',
    'abc',
    'xabcx',
    'a\nc',
    'abc-def',
    'prod-eu',
    'dev-',
    'my logs',
    '12.5',
    'me@site.com',
    'a cat sat',
    'concatenate',
    'bat',
    'dx',
    'ax',
    '5',
    '-',
    'az',
    'aabcc',
    'aab',
    'yz',
    'éé',
    'éA',
    '😀',
    'HELLO',
    'hello!',
    'abcd',
    'abbcd',
    'axxb',
    '.*+?()[]{}|/^$\\',
    '   SELECT x',
    '  select x',
  ];
  for (const p of patterns) {
    const re = new RegExp(p, 'u');
    for (const v of values) assert.equal(yes(p, v), re.test(v), `${p} on ${JSON.stringify(v)}`);
  }
});

test('refused: back-references, look-arounds, quantified groups, doubled quantifiers, \\p, too long, invalid', () => {
  const bad: readonly [string, RegExp][] = [
    ['(\\w)\\1', /no back-references/],
    ['(?<n>a)\\k<n>', /\(\?:…\)|back-references/],
    ['(?=a)b', /no look-arounds/],
    ['(?!a)b', /no look-arounds/],
    ['(?<=a)b', /no look-arounds/],
    ['(a+)+', /may not be repeated/],
    ['(a|a)*', /may not be repeated/],
    ['(?:ab){2}', /may not be repeated/],
    ['a**', /one quantifier per atom|not a valid/],
    ['a+*', /one quantifier per atom|not a valid/],
    ['a{1,2}{3}', /one quantifier per atom|not a valid/],
    ['\\p{L}+', /\\p/],
    ['a{1,500}', /at most 100/],
    ['(?:a{100}){0}', /may not be repeated/],
    ['[', /not closed|not a valid/],
    ['(a', /not closed|not a valid/],
    ['a)', /has no \(|not a valid/],
    ['*a', /not a valid/],
    ['^*', /not a valid/],
    ['\\q', /not an escape|not a valid/],
    ['[z-a]', /not a valid/],
    ['a{', /not a valid/],
    ['x'.repeat(201), /at most 200/],
    ['', /non-empty/],
  ];
  for (const [p, why] of bad) assert.match(patternProblem(p) ?? 'accepted', why, p);
  // a long program: repetitions written out past the limit
  assert.match(patternProblem('[a-z]{100}'.repeat(19) + 'x{100}x{100}') ?? 'accepted', /too large|at most 200/);
  assert.equal(patternProblem('^python3\\.(1[0-3])$'), null);
});

test('the review’s probes (T1) run in linear time: a few milliseconds on the longest value, never seconds', () => {
  const probes = [
    '^.*.*.*.*!$',
    '^\\w*\\w*\\w*\\w*\\w*!$',
    '[a-z]*[a-z]*[a-z]*[a-z]*[a-z]*[a-z]*!',
    '^(?:a|aa|aaa)b$',
    '.*.*.*.*.*.*.*.*.*.*!',
  ];
  const long = 'a'.repeat(1024);
  for (const p of probes) {
    assert.equal(patternProblem(p), null, p);
    const t0 = performance.now();
    assert.equal(yes(p, long), false, p);
    const ms = performance.now() - t0;
    // linear, counted in steps (deterministic on any runner): well under the budget of one match
    const c = compilePattern(p);
    assert.ok(c.ok);
    const b = { left: PATTERN_LIM.steps };
    assert.equal(c.pattern.test(long, b), false, p);
    assert.ok(PATTERN_LIM.steps - b.left < 64 * long.length, `${p}: ${String(PATTERN_LIM.steps - b.left)} steps`);
    assert.ok(!PERF || ms < 250, `${p}: ${ms.toFixed(1)} ms`);
  }
  // through the engine, on many long values (the API's event loop): bounded by the shared step budget
  const many = { s3: { buckets: Array.from({ length: 200 }, () => ({ name: long })) } };
  const t0 = performance.now();
  const r = evaluate([{ id: 'x', path: 's3.buckets[*].name', op: 'matches', pattern: '^\\w*\\w*\\w*\\w*\\w*!$' }], {
    data: many,
  });
  const ms = performance.now() - t0;
  assert.equal(r.passed, false);
  assert.ok(!PERF || ms < 100, `200 values: ${ms.toFixed(1)} ms`);
});

test('review U2: the matches of one check share ONE budget, so 40 worst-case patterns take milliseconds, not seconds', () => {
  // the review's probe (/tmp/probe2/redos2.ts): 40 legal patterns of 118 characters over 200 values of 1024 characters took
  // 2242 ms with a budget per assertion
  const p = '[\\s\\S]{0,100}'.repeat(9) + '!';
  assert.equal(patternProblem(p), null);
  const data = { s3: { buckets: Array.from({ length: 200 }, (_, i) => ({ name: 'a'.repeat(1024) + String(i) })) } };
  const as = Array.from({ length: 40 }, (_, i) => ({
    id: `a${String(i)}`,
    path: 's3.buckets[*].name',
    op: 'matches' as const,
    pattern: p,
  }));
  for (const opts of [{}, { now: () => performance.now() }]) {
    const t0 = performance.now();
    const r = evaluate(as, { data }, opts);
    const ms = performance.now() - t0;
    assert.equal(r.passed, false);
    assert.ok(!PERF || ms < 100, `40 patterns × 200 values: ${ms.toFixed(1)} ms`);
  }
  // deterministic: what one match spends is gone for the next one
  const b = matchBudget();
  const full = b.left;
  assert.ok(full === PATTERN_LIM.checkSteps);
  const a0 = { id: 'x', path: 's3.buckets[*].name', op: 'matches' as const, pattern: p };
  evaluateOne(a0, data, b);
  assert.ok(b.left <= 0, 'the first worst-case match spends the whole check budget');
  const ok = { id: 'y', path: 's3.buckets[*].name', op: 'matches' as const, pattern: '^a', quantifier: 'any' as const };
  assert.equal(evaluateOne(ok, data, b).ok, false, 'a match after the budget is spent fails');
  assert.equal(evaluateOne(ok, data).ok, true, 'the same match with a budget of its own holds');
  // the time bound: a clock past the bound fails every match that would start, without running it
  let t = 0;
  const late = matchBudget(() => t);
  t = PATTERN_LIM.checkMs + 1;
  assert.equal(evaluateOne(ok, data, late).ok, false);
  assert.ok(late.left === full, 'nothing ran');
});

test('review U2: a task has at most TOOL_LIM.patterns checks with op matches', () => {
  const m = (i: number) => ({ id: `m${String(i)}`, path: 's3.buckets[*].name', op: 'matches', pattern: '^a' });
  assert.equal(assertionListProblem(Array.from({ length: TOOL_LIM.patterns }, (_, i) => m(i))), null);
  assert.match(
    assertionListProblem(Array.from({ length: TOOL_LIM.patterns + 1 }, (_, i) => m(i))) ?? 'accepted',
    /at most 10 checks with op matches/,
  );
  assert.match(assertionListProblem(Array.from({ length: TOOL_LIM.assertions + 1 }, () => ({ op: 'exists' }))) ?? 'accepted', /at most 40/);
});

test('a match that runs out of its step budget fails, it does not run on', () => {
  const c = compilePattern('.*.*.*.*.*.*.*.*.*.*!');
  assert.ok(c.ok);
  assert.equal(c.pattern.test('a'.repeat(1024), { left: 1000 }), null);
  assert.equal(c.pattern.test('a'.repeat(1024) + '!', { left: PATTERN_LIM.steps }), true);
});
