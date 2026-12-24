/// <reference types="node" />
/**
 * The Databricks tool: the Tool contract against answers hand-built from the Databricks REST API reference
 * (fixtures/docs-examples.json, see its $comment), the learner's work seen in the snapshot, the read-only query and its
 * guards (a running warehouse only, a row limit, a cancelling wait), and the host and credential rules.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdsNoSecret, type Assertion } from '../../contracts/tool-task.ts';
import { toolContract } from '../../ports/contract/tool.contract.ts';
import { fixtureFetch, loadFixture } from '../tool-http/fixture.test-util.ts';
import type { ToolFetch } from '../tool-http/rest.ts';
import type { ToolSession } from '../../ports/tool.ts';
import { databricksTool } from './tool.ts';

const FX = loadFixture(new URL('./fixtures/docs-examples.json', import.meta.url));
const NOW = Date.UTC(2026, 11, 24, 9, 0, 0);
const TOKEN = ['dapi', 'test-token-of-the-fixture'].join(''); // not a real token shape, so secret scanners stay quiet
const WRONG = 'dapi-not-a-token-of-this-workspace';
const QUERY = { id: 'orders', sql: 'SELECT count(*) AS n, max(amount) AS top FROM main.default.orders', rows: 5 };
const SESSION: ToolSession = {
  environment: 'free-account',
  host: FX.host,
  credential: { kind: 'token', secret: TOKEN },
  queries: [QUERY],
};
/** the fixture, refusing every token but the learner's (401, as Databricks answers an unknown token) */
const guarded =
  (f: ToolFetch): ToolFetch =>
  (url, init) =>
    init.headers.authorization === `Bearer ${TOKEN}`
      ? f(url, init)
      : Promise.resolve({ status: 401, text: () => Promise.resolve('{"error_code":"UNAUTHENTICATED","message":"Invalid access token."}') });
const down: ToolFetch = () => Promise.reject(new TypeError('fetch failed'));

const HOLDS: Assertion[] = [
  { id: 'table', path: 'unity.catalogs[name=main].schemas[name=default].tables[name=orders].format', op: 'equals', value: 'DELTA' },
  { id: 'key', path: 'unity.catalogs[name=main].schemas[name=default].tables[name=orders].columns[0].name', op: 'equals', value: 'id' },
  {
    id: 'cdf',
    path: 'unity.catalogs[name=main].schemas[name=default].tables[name=orders].properties[key=delta.enableChangeDataFeed].value',
    op: 'equals',
    value: 'true',
  },
  { id: 'job', path: 'jobs[name=nightly-orders].tasks[key=report].dependsOn', op: 'includes', value: 'ingest' },
  { id: 'nightly', path: 'jobs[name=nightly-orders].schedule.cron', op: 'matches', pattern: '^0 0 2 ' },
  { id: 'notebook', path: 'workspace.objects[path=etl/ingest].language', op: 'equals', value: 'PYTHON' },
  { id: 'rows', path: 'sql.results[id=orders].rows[0].n', op: 'range', min: 3, max: 3 },
];

toolContract('databricks@1 (answers hand-built from the docs)', () => {
  const f = fixtureFetch(FX);
  return Promise.resolve({
    tool: databricksTool({ fetch: guarded(f.fetch), now: () => NOW }),
    session: SESSION,
    sample: { spec: {}, holds: HOLDS },
    learner: () => {
      f.setState('done');
    },
    unreachable: { tool: databricksTool({ fetch: down, now: () => NOW }), session: SESSION },
    denied: { ...SESSION, credential: { kind: 'token', secret: WRONG } },
    secrets: [TOKEN, WRONG],
  });
});

test('databricks@1: the snapshot of a new workspace and of the learner’s work', async () => {
  const f = fixtureFetch(FX);
  const t = databricksTool({ fetch: f.fetch, now: () => NOW });
  const a = await t.observe(SESSION);
  assert.ok(a.ok, a.ok ? '' : a.error.message);
  // a stopped warehouse is not started: the query is not run, and the snapshot says why
  assert.deepEqual(a.value.partial, [{ key: 'sql', code: 'warehouse.not_running' }]);
  assert.ok(!f.routes.some(r => r.startsWith('POST')), 'nothing was run');
  assert.deepEqual(a.value.data.clusters, []);
  assert.deepEqual(a.value.data.jobs, []);
  f.setState('done');
  const b = await t.observe(SESSION);
  assert.ok(b.ok);
  assert.equal(b.value.partial, undefined);
  const d = b.value.data as unknown as {
    unity: {
      catalogs: { name: string; schemas?: { name: string; tables?: { columns: { name: string }[]; properties: unknown[] }[] }[] }[];
    };
    sql: { warehouse: string; results: { id: string; rows: Record<string, unknown>[]; columns: string[] }[] };
    jobs: { tasks: { key: string; kind: string; notebook: string | null }[] }[];
    workspace: { objects: { path: string }[] };
  };
  assert.deepEqual(
    d.unity.catalogs.map(c => c.name),
    ['main', 'samples', 'system'],
  );
  assert.equal(d.unity.catalogs[1]?.schemas, undefined, 'the samples are not listed table by table');
  const orders = d.unity.catalogs[0]?.schemas?.[0]?.tables?.[0];
  assert.deepEqual(
    orders?.columns.map(c => c.name),
    ['id', 'amount', 'at'],
    'columns in their order',
  );
  assert.deepEqual(d.sql.results[0]?.rows, [{ n: 3, top: 120.5 }], 'numbers are numbers');
  assert.equal(d.sql.warehouse, 'Serverless Starter Warehouse');
  assert.deepEqual(
    d.jobs[0]?.tasks.map(x => [x.key, x.kind, x.notebook]),
    [
      ['ingest', 'notebook', '~/etl/ingest'],
      ['report', 'sql', null],
    ],
  );
  assert.deepEqual(
    d.workspace.objects.map(x => x.path),
    ['etl', 'etl/ingest', 'notes.md'],
  );
  assert.ok(holdsNoSecret(JSON.stringify(b.value), ['learner@example.com', '0123456789abcdef', 'Users/']), 'no e-mail address or id');
  // the statement went with its guards
  const sent = f.sent.find(x => x.includes('/api/2.0/sql/statements')) ?? '';
  const body = JSON.parse((JSON.parse(sent) as { init: { body: string } }).init.body) as Record<string, unknown>;
  assert.deepEqual(
    { wait: body.wait_timeout, on: body.on_wait_timeout, rows: body.row_limit, bytes: body.byte_limit, disp: body.disposition },
    { wait: '10s', on: 'CANCEL', rows: 5, bytes: 65536, disp: 'INLINE' },
  );
  assert.ok(
    f.sent.every(
      x => x.includes(`"authorization":"Bearer ${TOKEN}"`) && !new URL((JSON.parse(x) as { url: string }).url).search.includes(TOKEN),
    ),
  );
});

test('databricks@1: only the vendor’s hosts, only read-only queries, only a token', async () => {
  const f = fixtureFetch(FX);
  const t = databricksTool({ fetch: f.fetch, now: () => NOW });
  for (const host of [
    'evil.example.com',
    'cloud.databricks.com.evil.com',
    '169.254.169.254',
    'localhost',
    'dbc-1.cloud.databricks.com:8443',
    'https://dbc-1.cloud.databricks.com',
    'DBC-1.cloud.databricks.com',
  ]) {
    const r = await t.observe({ ...SESSION, host });
    assert.ok(!r.ok && r.error.code === 'input.invalid' && r.error.params.rule === 'tool.host', host);
  }
  for (const host of [
    'adb-1234567890123456.7.azuredatabricks.net',
    'dbc-a1b2c3d4-e5f6.cloud.databricks.com',
    '1234567890.1.gcp.databricks.com',
  ]) {
    const g = fixtureFetch({ ...FX, host });
    const r = await databricksTool({ fetch: g.fetch, now: () => NOW }).observe({ ...SESSION, host });
    assert.ok(r.ok, host);
  }
  assert.equal(f.routes.length, 0, 'a refused host is never called');
  const ddl = await t.observe({ ...SESSION, queries: [{ id: 'x', sql: 'DROP TABLE main.default.orders' }] });
  assert.ok(!ddl.ok && ddl.error.code === 'input.invalid');
  const keys = await t.observe({ ...SESSION, credential: { kind: 'aws-keys', id: 'AKIAEXAMPLE', secret: 'x' } });
  assert.ok(!keys.ok && keys.error.code === 'tool.denied');
  const none = await t.observe({ environment: 'real', host: FX.host });
  assert.ok(!none.ok && none.error.code === 'tool.credential_missing');
  const prep = await t.prepare({ tables: [] }, SESSION);
  assert.ok(!prep.ok && prep.error.code === 'input.invalid', 'Noema makes nothing in a Databricks workspace');
});

test('databricks@1: a part the token may not read is partial; a refused token stops all; a busy workspace is unreachable', async () => {
  const f = fixtureFetch(FX);
  const forbid =
    (prefix: string, status: number): ToolFetch =>
    (url, init) =>
      new URL(url).pathname.startsWith(prefix)
        ? Promise.resolve({ status, text: () => Promise.resolve('{"error_code":"PERMISSION_DENIED","message":"no"}') })
        : f.fetch(url, init);
  const p = await databricksTool({ fetch: forbid('/api/2.1/clusters', 403), now: () => NOW }).observe(SESSION);
  assert.ok(p.ok);
  assert.deepEqual(p.value.partial, [
    { key: 'clusters', code: 'tool.denied' },
    { key: 'sql', code: 'warehouse.not_running' },
  ]);
  const r = await databricksTool({ fetch: forbid('/api/2.1/unity-catalog', 401), now: () => NOW }).observe(SESSION);
  assert.ok(!r.ok && r.error.code === 'tool.denied');
  const b = await databricksTool({ fetch: forbid('/api/2.0/sql', 503), now: () => NOW }).observe(SESSION);
  assert.ok(!b.ok && b.error.code === 'tool.unreachable' && b.error.retryable);
  const moved = await databricksTool({ fetch: forbid('/api/2.1/unity-catalog', 302), now: () => NOW }).observe(SESSION);
  assert.ok(!moved.ok && moved.error.code === 'tool.unreachable', 'a redirect is not followed');
});

test('databricks@1 reads only the parts the task names, the queries within the time left, a slow part as partial (T7)', async () => {
  const f = fixtureFetch(FX);
  f.setState('done');
  const t = databricksTool({ fetch: f.fetch, now: () => NOW });
  const w = await t.observe({ ...SESSION, queries: [], parts: ['warehouses'] });
  assert.ok(w.ok, w.ok ? '' : w.error.message);
  assert.deepEqual(Object.keys(w.value.data), ['warehouses']);
  assert.deepEqual([...new Set(f.routes.map(r => r.split('?')[0]))], ['GET /api/2.0/sql/warehouses'], 'one call, not the whole workspace');
  // the queries share the deadline: 8 s left gives a 6 s wait; 5 s left runs none (the API waits at least 5 s)
  const q = await t.observe({ ...SESSION, parts: ['sql'], until: NOW + 8_000 });
  assert.ok(q.ok, q.ok ? '' : q.error.message);
  const sent = f.sent.filter(x => x.includes('/api/2.0/sql/statements')).pop() ?? '';
  assert.equal((JSON.parse((JSON.parse(sent) as { init: { body: string } }).init.body) as { wait_timeout: string }).wait_timeout, '6s');
  const late = await t.observe({ ...SESSION, parts: ['sql'], until: NOW + 5_000 });
  assert.ok(late.ok);
  assert.deepEqual(late.value.partial, [{ key: 'sql', code: 'dependency.timeout' }]);
  // a part whose server never answers is left out in time; the others are exact
  const hang: ToolFetch = (url, init) => (url.includes('/jobs/') ? new Promise(() => undefined) : f.fetch(url, init));
  let clock = NOW;
  const slow = databricksTool({ fetch: hang, now: () => clock });
  clock = Date.now();
  const s = await slow.observe({ ...SESSION, queries: [], parts: ['jobs', 'warehouses'], until: clock + 300 });
  assert.ok(s.ok, s.ok ? '' : s.error.message);
  assert.deepEqual(s.value.partial, [{ key: 'jobs', code: 'dependency.timeout' }]);
  assert.ok(Array.isArray(s.value.data.warehouses));
});

test('databricks@1: the queries budget against their part’s own deadline and keep what finished when time runs out (U11)', async () => {
  const f = fixtureFetch(FX);
  f.setState('done');
  let clock = NOW;
  // each statement takes 8 s of the clock
  const timed: ToolFetch = async (url, init) => {
    const r = await f.fetch(url, init);
    if (url.includes('/api/2.0/sql/statements')) clock += 8_000;
    return r;
  };
  const t = databricksTool({ fetch: timed, now: () => clock });
  const queries = [
    { ...QUERY, id: 'a-orders' },
    { ...QUERY, id: 'b-orders' },
  ];
  // 14 s for the whole observation: the first query waits 10 s (its most) and takes 8, then 6 s are left, too few for the second (5 s + 2 s margin)
  const o = await t.observe({ ...SESSION, queries, parts: ['sql'], until: NOW + 14_000 });
  assert.ok(o.ok, o.ok ? '' : o.error.message);
  assert.equal(o.value.partial, undefined, 'the part is not thrown away');
  const res = (o.value.data.sql as { results: { id: string; state: string; rowCount: number }[] }).results;
  assert.deepEqual(
    res.map(r => [r.id, r.state]),
    [
      ['a-orders', 'SUCCEEDED'],
      ['b-orders', 'NOT_RUN'],
    ],
  );
  assert.ok((res[0]?.rowCount ?? 0) > 0);
});
