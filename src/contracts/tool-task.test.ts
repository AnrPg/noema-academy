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
      if (e.where === 'api')
        assert.ok(e.credential || d.workspace, `${id} ${e.id}: our API reaches only with the learner's own credential`);
    // a workspace of our runner (terminal@1) needs no credential: the runner checks it is the learner's own, and it reaches no host
    if (d.workspace) assert.deepEqual(d.apiHosts, [], `${id}: a workspace reaches no host`);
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

test('the credential header takes real tokens (T13): a 3.5 KB Entra JWT, an AWS SSO session token of 2.5 KB; still bounded', async () => {
  const { decodeToolCredential, encodeToolCredential, TOOL_CREDENTIAL_LIM } = await import('./tool-task.ts');
  // built at run time: nothing token-shaped is written in the repository
  const b64 = (n: number): string => Buffer.from('x'.repeat(n)).toString('base64url').slice(0, n);
  const jwt = ['ey' + b64(40), 'ey' + b64(3400), b64(342)].join('.');
  const entra = { kind: 'token' as const, secret: jwt };
  assert.deepEqual(decodeToolCredential(encodeToolCredential(entra)), entra);
  const aws = { kind: 'aws-keys' as const, id: 'ASIA' + 'Q'.repeat(16), secret: b64(40), session: 'IQoJb3JpZ2lu' + b64(2500) };
  assert.deepEqual(decodeToolCredential(encodeToolCredential(aws)), aws);
  assert.equal(decodeToolCredential(encodeToolCredential({ kind: 'token', secret: b64(TOOL_CREDENTIAL_LIM.secret + 1) })), null);
  assert.equal(decodeToolCredential('A'.repeat(TOOL_CREDENTIAL_LIM.header + 1)), null);
});

test('review U18: a credential whose every field is at its largest fits the header cap, its fields only', async () => {
  const { decodeToolCredential, encodeToolCredential, TOOL_CREDENTIAL_LIM: L } = await import('./tool-task.ts');
  const fill = (n: number): string => 'k'.repeat(n);
  const tenant = `${'t'.repeat(60)}.${'u'.repeat(60)}.${'v'.repeat(60)}.${'w'.repeat(60)}.example`.slice(0, L.tenant);
  const max = { kind: 'entra-client' as const, id: fill(L.id), secret: fill(L.secret), session: fill(L.session), tenant };
  const h = encodeToolCredential(max);
  assert.ok(h.length <= L.header, `${String(h.length)} > ${String(L.header)}`);
  assert.deepEqual(decodeToolCredential(h), max);
  // a field outside printable ASCII, or with " or \ (which JSON would lengthen), is no key of any vendor
  for (const secret of ['a b', 'a"b', 'a\\b', 'a\u00e9b'])
    assert.equal(decodeToolCredential(encodeToolCredential({ kind: 'token', secret })), null, secret);
});

test('hostProblem: a learner’s own host is a bare DNS name under one of the tool’s domains', async () => {
  const { hostProblem } = await import('./tool-task.ts');
  const dbx = TOOL_CATALOG['databricks@1']?.apiHosts ?? [];
  for (const ok of [
    'dbc-a1b2c3d4-e5f6.cloud.databricks.com',
    'adb-1234567890123456.7.azuredatabricks.net',
    '1234567890.1.gcp.databricks.com',
  ])
    assert.equal(hostProblem(ok, dbx), null, ok);
  for (const bad of [
    '',
    'cloud.databricks.com',
    '.cloud.databricks.com',
    'x.cloud.databricks.com.evil.io',
    'xcloud.databricks.com',
    'X.cloud.databricks.com',
    'x.cloud.databricks.com:443',
    'https://x.cloud.databricks.com',
    'x.cloud.databricks.com/path',
    'a@x.cloud.databricks.com',
    '127.0.0.1',
    '[::1]',
    'localhost',
    'x..cloud.databricks.com',
  ])
    assert.notEqual(hostProblem(bad, dbx), null, bad);
  assert.equal(hostProblem('api.fabric.microsoft.com', TOOL_CATALOG['fabric@1']?.apiHosts ?? []), null);
  assert.notEqual(hostProblem('x.api.fabric.microsoft.com', TOOL_CATALOG['fabric@1']?.apiHosts ?? []), null, 'a fixed host is only itself');
});

test('pathShapeProblem: an assertion follows the snapshot the tool declares', async () => {
  const { pathShapeProblem } = await import('./tool-task.ts');
  const paths = TOOL_CATALOG['databricks@1']?.paths ?? [];
  const shape = (p: string): string | null => {
    const r = parsePath(p);
    assert.ok(r.ok, p);
    return pathShapeProblem(r.path, paths);
  };
  assert.equal(shape('unity.catalogs[name=main].schemas[name=default].tables[name=orders].columns[0].name'), null);
  assert.equal(shape('unity.catalogs[name=main].schemas[*].tables[*].properties[key=delta.enableChangeDataFeed].value'), null);
  assert.equal(shape('sql.results[id=n].rows[0].anything_the_author_aliased'), null);
  assert.equal(shape('jobs[*]'), null);
  assert.match(shape('jobs[*].owner') ?? '', /no jobs\.owner/);
  assert.match(shape('warehouses[id=0123].state') ?? '', /no field id/);
  assert.equal(assertionProblems({ id: 'x', path: 'clusters[*].colour', op: 'exists' }, ['clusters'], paths).length, 1);
});

test('the credential kinds: an Entra app with its tenant', async () => {
  const { decodeToolCredential, encodeToolCredential } = await import('./tool-task.ts');
  const app = { kind: 'entra-client' as const, id: '00001111-aaaa-2222-bbbb-3333cccc4444', secret: 's', tenant: 'contoso.onmicrosoft.com' };
  assert.deepEqual(decodeToolCredential(encodeToolCredential(app)), app);
  assert.equal(decodeToolCredential(encodeToolCredential({ ...app, tenant: 'x/../y' })), null);
});
