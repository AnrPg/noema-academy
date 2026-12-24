/* The HTTP transport of noema-api's SDK (docs/adr/054): queries by GET with their input and the ETag cache, commands by POST
   with one Idempotency-Key for every retry, Bearer, problems as NoemaError with the server's code, no answer as
   dependency.unavailable. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoemaError } from '../../kernel/errors.ts';
import { httpOpsTransport, opPath, type HttpOpsSettings } from './transport.ts';

const KINDS: Record<string, 'query' | 'command' | 'job'> = {
  'report.get_x': 'query',
  'assign.publish': 'command',
  'audit.request_export': 'job',
};
const envelope = (data: unknown): Response =>
  new Response(JSON.stringify({ data, receipt: { operation: 'x' }, reasons: [], nextActions: ['n.a'], warnings: [], provenance: {} }), {
    status: 200,
    headers: { 'content-type': 'application/json', etag: 'W/"e1"' },
  });

function setup(answers: ((req: Request) => Response | Promise<Response>)[], o: Partial<HttpOpsSettings> = {}) {
  const seen: Request[] = [];
  let k = 0;
  const t = httpOpsTransport({
    baseUrl: 'https://api.test/',
    fetch: async req => {
      seen.push(req.clone());
      const a = answers.shift();
      if (!a) throw new TypeError('no answer');
      return a(req);
    },
    token: () => Promise.resolve('tok'),
    kindOf: op => KINDS[op],
    newKey: () => `k${String(++k)}`,
    sleep: () => Promise.resolve(),
    locale: () => 'el',
    ...o,
  });
  return { t, seen };
}

test('the path of an operation is the server’s', () => {
  assert.equal(opPath('report.get_dashboard'), '/v1/report/get-dashboard');
});

test('a query: GET with ?input, Bearer and the language; its data and its envelope', async () => {
  const { t, seen } = setup([() => envelope({ n: 1 })]);
  const { data, envelope: env } = await t.callWithEnvelope('report.get_x', { tenantId: 'tn_1' });
  assert.deepEqual(data, { n: 1 });
  const r = seen[0];
  assert.equal(r?.method, 'GET');
  assert.equal(r.url, 'https://api.test/v1/report/get-x?input=' + encodeURIComponent('{"tenantId":"tn_1"}'));
  assert.equal(r.headers.get('authorization'), 'Bearer tok');
  assert.equal(r.headers.get('accept-language'), 'el');
  assert.equal(r.headers.get('idempotency-key'), null);
  assert.deepEqual(env.nextActions, ['n.a']);
});

test('S1-21: a query whose input is a secret goes as POST with a body, without a key, and is never kept', async () => {
  const { t, seen } = setup([() => envelope({ n: 1 }), () => envelope({ n: 2 })], { inBody: op => op === 'report.get_x' });
  assert.deepEqual(await t.call('report.get_x', { code: 'K7MX3QPA' }), { n: 1 });
  assert.deepEqual(await t.call('report.get_x', { code: 'K7MX3QPA' }), { n: 2 });
  const r = seen[0];
  assert.equal(r?.method, 'POST');
  assert.equal(r.url, 'https://api.test/v1/report/get-x');
  assert.equal(await r.text(), '{"code":"K7MX3QPA"}');
  assert.equal(r.headers.get('idempotency-key'), null);
  assert.equal(seen[1]?.headers.get('if-none-match'), null, 'nothing kept');
});

test('a query asked again sends its ETag; a 304 answers from the copy kept; clear() forgets it', async () => {
  const { t, seen } = setup([() => envelope({ n: 1 }), () => new Response(null, { status: 304 }), () => envelope({ n: 2 })]);
  await t.call('report.get_x', {});
  assert.deepEqual(await t.call('report.get_x', {}), { n: 1 });
  assert.equal(seen[1]?.headers.get('if-none-match'), 'W/"e1"');
  t.clear();
  assert.deepEqual(await t.call('report.get_x', {}), { n: 2 });
  assert.equal(seen[2]?.headers.get('if-none-match'), null);
});

test('a command: POST with its body and one Idempotency-Key kept for its retries', async () => {
  const { t, seen } = setup([
    () => new Response(null, { status: 503, headers: { 'retry-after': '1' } }),
    () => {
      throw new TypeError('offline');
    },
    () => envelope({ ok: true }),
  ]);
  assert.deepEqual(await t.call('assign.publish', { a: 1 }), { ok: true });
  assert.equal(seen.length, 3);
  assert.deepEqual(
    seen.map(r => r.headers.get('idempotency-key')),
    ['k1', 'k1', 'k1'],
  );
  assert.equal(seen[0]?.method, 'POST');
  assert.equal(await seen[0].text(), '{"a":1}');
});

test('the caller’s Idempotency-Key is used as given (a retry by the person keeps it)', async () => {
  const { t, seen } = setup([() => envelope({})]);
  await t.call('assign.publish', {}, { idempotencyKey: 'mine' });
  assert.equal(seen[0]?.headers.get('idempotency-key'), 'mine');
});

test('a problem becomes a NoemaError with the server’s code and params', async () => {
  const problem = {
    type: 'x',
    title: 'auth.forbidden',
    status: 403,
    code: 'auth.forbidden',
    params: { action: 'grade.write' },
    failureClass: 'x',
    retryable: false,
    detail: 'no',
  };
  const { t } = setup([
    () => new Response(JSON.stringify(problem), { status: 403, headers: { 'content-type': 'application/problem+json' } }),
  ]);
  await assert.rejects(
    t.call('report.get_x', {}),
    (e: unknown) => e instanceof NoemaError && e.code === 'auth.forbidden' && e.params['action'] === 'grade.write',
  );
});

test('no answer after the retries is dependency.unavailable; an unknown operation ops.unknown', async () => {
  const { t } = setup([]);
  await assert.rejects(
    t.call('report.get_x', {}),
    (e: unknown) => e instanceof NoemaError && e.code === 'dependency.unavailable' && e.retryable,
  );
  await assert.rejects(t.call('nope.op', {}), (e: unknown) => e instanceof NoemaError && e.code === 'ops.unknown');
});

test('signed out: no Authorization; a 401 without a problem body is auth.not_signed_in', async () => {
  const { t, seen } = setup([() => new Response('', { status: 401 })], { token: () => Promise.resolve(null) });
  await assert.rejects(t.call('report.get_x', {}), (e: unknown) => e instanceof NoemaError && e.code === 'auth.not_signed_in');
  assert.equal(seen[0]?.headers.get('authorization'), null);
});

test('a command with headers of its own (the tool key): sent on every try, never on a query', async () => {
  const { t, seen } = setup([() => new Response(null, { status: 503 }), () => envelope({ ok: true })]);
  assert.deepEqual(await t.callWith('assign.publish', { a: 1 }, { headers: { 'noema-tool-credential': 'abc' } }), { ok: true });
  assert.deepEqual(
    seen.map(r => r.headers.get('noema-tool-credential')),
    ['abc', 'abc'],
  );
  assert.equal(seen[1]?.headers.get('accept'), 'application/json, application/problem+json', 'its own headers cannot replace ours');
  await assert.rejects(
    t.callWith('report.get_x', {}, { headers: { x: '1' } }),
    (e: unknown) => e instanceof NoemaError && e.code === 'input.constraint',
  );
});

test('S3-22: the copies are kept per person, so a refreshed token still sends the ETag', async () => {
  let tok = 'tok1';
  const { t, seen } = setup([() => envelope({ n: 1 }), () => new Response(null, { status: 304 })], {
    token: () => Promise.resolve(tok),
    who: () => 'p_ana',
  });
  await t.call('report.get_x', {});
  tok = 'tok2';
  assert.deepEqual(await t.call('report.get_x', {}), { n: 1 });
  assert.equal(seen[1]?.headers.get('if-none-match'), 'W/"e1"');
  assert.equal(seen[1].headers.get('authorization'), 'Bearer tok2');
});

test('S3-22: a 304 with no copy kept is asked once more without a validator, past the caches', async () => {
  const { t, seen } = setup([() => new Response(null, { status: 304 }), () => envelope({ n: 7 })]);
  assert.deepEqual(await t.call('report.get_x', {}), { n: 7 });
  assert.equal(seen.length, 2);
  assert.equal(seen[1]?.headers.get('if-none-match'), null);
  assert.equal(seen[1].cache, 'reload');
});

test('S3-22: each call has its own envelope, however the calls overlap', async () => {
  const later = (n: string) => () =>
    new Promise<Response>(r => {
      setTimeout(
        () => {
          r(new Response(JSON.stringify({ data: n, nextActions: [n] }), { status: 200 }));
        },
        n === 'a' ? 20 : 1,
      );
    });
  const { t } = setup([later('a'), later('b')]);
  const [a, b] = await Promise.all([t.callWithEnvelope('report.get_x', { x: 1 }), t.callWithEnvelope('report.get_x', { x: 2 })]);
  assert.deepEqual([a.data, a.envelope.nextActions, b.data, b.envelope.nextActions], ['a', ['a'], 'b', ['b']]);
});

test('S3-17: a token that could not be refreshed is tried again, and the call never goes unsigned', async () => {
  let n = 0;
  const { t, seen } = setup([() => envelope({ n: 1 })], {
    token: () => (++n === 1 ? Promise.reject(new Error('offline')) : Promise.resolve('tok')),
  });
  assert.deepEqual(await t.call('report.get_x', {}), { n: 1 });
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.headers.get('authorization'), 'Bearer tok');
  const { t: t2, seen: s2 } = setup([], { token: () => Promise.reject(new Error('offline')) });
  await assert.rejects(t2.call('report.get_x', {}), (e: unknown) => e instanceof NoemaError && e.code === 'dependency.unavailable');
  assert.equal(s2.length, 0);
});

test('a call cannot replace the headers the transport sets, in any spelling', async () => {
  const { t, seen } = setup([() => envelope({ ok: true })]);
  await t.callWith(
    'assign.publish',
    {},
    { headers: { Authorization: 'Bearer evil', 'Idempotency-Key': 'k', 'noema-tool-credential': 'abc' } },
  );
  assert.notEqual(seen[0]?.headers.get('authorization'), 'Bearer evil');
  assert.notEqual(seen[0]?.headers.get('idempotency-key'), 'k');
  assert.equal(seen[0]?.headers.get('noema-tool-credential'), 'abc');
});
