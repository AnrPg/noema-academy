import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertionProblems,
  evaluate,
  evaluateOne,
  hintFactor,
  holdsNoSecret,
  jsonEqual,
  parsePath,
  patternProblem,
  select,
  TOOL_CATALOG,
  TOOL_ID_RE,
  type Assertion,
  type Json,
} from './tool-task.ts';

const DATA: Json = {
  s3: {
    buckets: [
      { name: 'logs', versioning: 'Enabled', objects: [{ key: 'a.txt', size: 3 }], objectCount: 1 },
      { name: 'site.www', versioning: null, objects: [], objectCount: 0 },
    ],
  },
  lambda: {
    functions: [
      { name: 'hello', runtime: 'python3.12', memory: 128, tags: ['x', 'y'] },
      { name: 'bye', runtime: 'nodejs20.x', memory: 512, tags: [] },
    ],
  },
  dynamodb: { tables: [{ name: 'orders', billingMode: 'PAY_PER_REQUEST', keys: [{ name: 'id', type: 'HASH' }] }] },
};
const sel = (p: string): Json[] => {
  const r = parsePath(p);
  assert.ok(r.ok, p);
  return select(DATA, r.path);
};

test('the path language: keys, indexes, [*], filters, quoted values', () => {
  assert.deepEqual(sel('s3.buckets[name=logs].versioning'), ['Enabled']);
  assert.deepEqual(sel('s3.buckets[*].name'), ['logs', 'site.www']);
  assert.deepEqual(sel('s3.buckets[-1].name'), ['site.www']);
  assert.deepEqual(sel('s3.buckets[0].objects[0].size'), [3]);
  assert.deepEqual(sel('s3.buckets[name="site.www"].objectCount'), [0]);
  assert.deepEqual(sel('lambda.functions[memory=512].name'), ['bye']);
  assert.deepEqual(sel('lambda.functions[name=nope].name'), []);
  assert.deepEqual(sel('nothing.here'), []);
  assert.deepEqual(sel('s3.buckets[9].name'), []);
  const q = parsePath('a[k="x\\"]y"]');
  assert.ok(q.ok && q.path[0]?.filters[0]?.kind === 'where' && q.path[0].filters[0].value === 'x"]y');
});

test('the path language refuses what it cannot read', () => {
  for (const bad of ['', '.a', 'a.', 'a..b', 'a[', 'a[x]', 'a[k=]', 'a[k="x]', '1a', 'a b', 'a.'.repeat(13) + 'a', 'x'.repeat(201)])
    assert.equal(parsePath(bad).ok, false, bad);
});

test('every op, with "all" and "any"', () => {
  const ok = (a: Omit<Assertion, 'id'>): boolean => evaluateOne({ id: 'a', ...a }, DATA).ok;
  assert.ok(ok({ path: 's3.buckets[name=logs]', op: 'exists' }));
  assert.ok(!ok({ path: 's3.buckets[name=gone]', op: 'exists' }));
  assert.ok(ok({ path: 's3.buckets[name=gone]', op: 'absent' }));
  assert.ok(ok({ path: 's3.buckets[name="site.www"].versioning', op: 'absent' }));
  assert.ok(ok({ path: 'dynamodb.tables[name=orders].billingMode', op: 'equals', value: 'PAY_PER_REQUEST' }));
  assert.ok(ok({ path: 'dynamodb.tables[0].keys', op: 'equals', value: [{ type: 'HASH', name: 'id' }] }));
  assert.ok(!ok({ path: 'lambda.functions[*].runtime', op: 'matches', pattern: '^python3\\.' }));
  assert.ok(ok({ path: 'lambda.functions[*].runtime', op: 'matches', pattern: '^python3\\.', quantifier: 'any' }));
  assert.ok(ok({ path: 'lambda.functions[*].memory', op: 'range', min: 128, max: 512 }));
  assert.ok(!ok({ path: 'lambda.functions[*].memory', op: 'range', max: 256 }));
  assert.ok(ok({ path: 'lambda.functions[*]', op: 'count', min: 2, max: 2 }));
  assert.ok(!ok({ path: 'lambda.functions[*]', op: 'count', min: 3 }));
  assert.ok(ok({ path: 'lambda.functions[name=hello].tags', op: 'includes', value: 'y' }));
  // nothing selected: equals, matches and range fail (an empty "all" never passes)
  assert.ok(!ok({ path: 'nope', op: 'equals', value: 1 }));
  assert.ok(!ok({ path: 'nope', op: 'range', min: 0 }));
  const r = evaluateOne({ id: 'g', path: 's3.buckets[0]', op: 'exists' }, DATA);
  assert.equal(r.found, 1);
  assert.match(r.got ?? '', /^\{"name":"logs"/);
});

test('evaluate: weights, the pass share and the hint factor (× 0.85, never below × 0.5)', () => {
  const as: Assertion[] = [
    { id: 'a', path: 's3.buckets[name=logs]', op: 'exists', weight: 3 },
    { id: 'b', path: 's3.buckets[name=gone]', op: 'exists', weight: 1 },
  ];
  const r = evaluate(as, { data: DATA });
  assert.equal(r.score, 0.75);
  assert.equal(r.passed, false);
  assert.equal(r.detail, '+a -b');
  assert.equal(evaluate(as, { data: DATA }, { pass: 0.7 }).passed, true);
  assert.equal(evaluate(as, { data: DATA }, { hintsUsed: 1 }).score, Math.round(0.75 * 0.85 * 1e4) / 1e4);
  assert.equal(hintFactor(10), 0.5);
  assert.equal(evaluate([], { data: {} }).passed, false);
});

test('assertionProblems: unknown fields, ops, paths outside the tool, risky patterns', () => {
  assert.deepEqual(assertionProblems({ id: 'ok', path: 's3.buckets[*]', op: 'count', min: 1 }, ['s3']), []);
  const all = (a: unknown): string => assertionProblems(a, ['s3']).join('\n');
  assert.match(all({ id: 'x', path: 'iam.users', op: 'exists' }), /snapshot has s3/);
  assert.match(all({ id: 'x', path: 's3', op: 'nope' }), /op must be/);
  assert.match(all({ id: 'x', path: 's3', op: 'equals' }), /needs a value/);
  assert.match(all({ id: 'x', path: 's3', op: 'exists', value: 1 }), /value: not for op exists/);
  assert.match(all({ id: 'x', path: 's3', op: 'range' }), /needs min, max/);
  assert.match(all({ id: 'x', path: 's3', op: 'count', min: 1.5 }), /whole number/);
  assert.match(all({ id: 'x', path: 's3.buckets', op: 'count', min: 1 }), /end the path with \[\*\]/);
  assert.deepEqual(assertionProblems({ id: 'x', path: 's3.buckets[name=a]', op: 'count', max: 0 }, ['s3']), []);
  assert.match(all({ id: 'x', path: 's3', op: 'range', min: 3, max: 1 }), /min is above max/);
  assert.match(all({ id: 'X', path: 's3', op: 'exists', extra: 1 }), /unknown field extra[\s\S]*id is/);
  assert.match(all({ id: 'x', path: 's3', op: 'matches', pattern: '(a+)+' }), /may not be repeated/);
  assert.equal(patternProblem('(\\w)\\1'), 'pattern: no back-references');
  assert.equal(patternProblem('['), 'pattern is not a valid regular expression');
  assert.equal(patternProblem('^python3\\.(1[0-3])$'), null);
});

test('the catalogue: ids, a default environment, hosts never from the learner', () => {
  for (const [id, d] of Object.entries(TOOL_CATALOG)) {
    assert.match(id, TOOL_ID_RE);
    assert.equal(d.id, id);
    assert.ok(d.environments.length >= 1 && d.observes.length >= 1);
    for (const e of d.environments)
      if (e.where === 'api') assert.ok(e.credential, `${id} ${e.id}: our API reaches only with the learner's own credential`);
    for (const h of d.apiHosts) assert.match(h, /^(\*\.)?[a-z0-9.{}-]+$/);
  }
  assert.equal(TOOL_CATALOG['aws@1']?.environments[0]?.id, 'localstack');
});

test('jsonEqual and holdsNoSecret', () => {
  assert.ok(jsonEqual({ a: [1, { b: null }] }, { a: [1, { b: null }] }));
  assert.ok(!jsonEqual({ a: 1 }, { a: 1, b: 2 }));
  assert.ok(!jsonEqual([1], { 0: 1 }));
  assert.ok(holdsNoSecret('{"x":1}', ['s3cr3t', '']));
  assert.ok(!holdsNoSecret('{"x":"s3cr3t"}', ['s3cr3t']));
});

test('the credential header: base64url of its JSON, read back; anything else refused', async () => {
  const { decodeToolCredential, encodeToolCredential } = await import('./tool-task.ts');
  const c = { kind: 'aws-keys' as const, id: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalr/XUtnFEMI+K7MDENG', session: 'tok' };
  const h = encodeToolCredential(c);
  assert.match(h, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeToolCredential(h), c);
  assert.equal(decodeToolCredential('not base64!'), null);
  assert.equal(decodeToolCredential(encodeToolCredential({ ...c, kind: 'password' as 'token' })), null);
  assert.equal(decodeToolCredential(Buffer.from(JSON.stringify({ ...c, extra: 1 })).toString('base64url')), null);
});
