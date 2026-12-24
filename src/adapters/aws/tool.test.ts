/// <reference types="node" />
/**
 * The AWS tool: the Tool contract against LocalStack's recorded answers (or a live LocalStack: recording.test-util.ts), a
 * learner's own work seen in the snapshot (a role and a Lambda function), and against a fake AWS the real account's rules:
 * AWS's own hosts, the key never in an answer, a refused key, a service the key may not list.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { holdsNoSecret } from '../../contracts/tool-task.ts';
import { toolContract } from '../../ports/contract/tool.contract.ts';
import type { AwsFetch } from './client.ts';
import { awsClient } from './client.ts';
import { awsTool } from './tool.ts';
import { prepareProblems } from '../../contracts/tool-prepare.ts';
import { LIVE, RECORD, loadRecorded, recording, replaying, saveRecorded, wipe, type Exchange } from './recording.test-util.ts';

const recorded = loadRecorded();
const made: Exchange[][] = [];
let n = 0;
const NOW = Date.UTC(2026, 11, 24, 9, 0, 0);

/** a fetch for the next test: recording, live or a replay of what was recorded for it */
async function nextFetch(): Promise<{ fetch: AwsFetch; done: () => void }> {
  const i = n++;
  if (LIVE) {
    await wipe(LIVE);
    const into: Exchange[] = [];
    made[i] = into;
    return { fetch: recording(into), done: () => undefined };
  }
  return replaying(recorded[i] ?? []);
}
after(() => {
  if (RECORD) saveRecorded(made);
});

const SAMPLE = {
  spec: {
    buckets: [{ name: 'noema-logs', versioning: true, objects: [{ key: 'reports/2026.txt', text: 'hello' }] }],
    tables: [{ name: 'orders', key: { name: 'id', type: 'S' }, sort: { name: 'at', type: 'N' } }],
    users: [{ name: 'alice' }],
  },
  holds: [
    { id: 'bucket', path: 's3.buckets[name=noema-logs]', op: 'exists' as const },
    { id: 'versioned', path: 's3.buckets[name=noema-logs].versioning', op: 'equals' as const, value: 'Enabled' },
    { id: 'report', path: 's3.buckets[name=noema-logs].objects[key="reports/2026.txt"].size', op: 'range' as const, min: 1, max: 10 },
    { id: 'table', path: 'dynamodb.tables[name=orders].billingMode', op: 'equals' as const, value: 'PAY_PER_REQUEST' },
    { id: 'keys', path: 'dynamodb.tables[name=orders].keys[*]', op: 'count' as const, min: 2, max: 2 },
    { id: 'user', path: 'iam.users[name=alice]', op: 'exists' as const },
  ],
};
const down: AwsFetch = () => Promise.reject(new TypeError('fetch failed'));

toolContract('aws@1 on LocalStack' + (LIVE ? ` (live: ${LIVE})` : ' (recorded)'), async () => {
  const f = await nextFetch();
  return {
    // a recorded replay answers the calls in their order: one service at a time
    tool: awsTool({ fetch: f.fetch, now: () => NOW, concurrency: 1, ...(LIVE ? { localstackUrl: LIVE } : {}) }),
    session: { environment: 'localstack' },
    unreachable: { tool: awsTool({ fetch: down, now: () => NOW }), session: { environment: 'localstack' } },
    sample: SAMPLE,
    close: () => {
      f.done();
      return Promise.resolve();
    },
  };
});

test('aws@1: what the learner made in LocalStack shows in the snapshot (a role for Lambda, a function)', async () => {
  const f = await nextFetch();
  const opts = { fetch: f.fetch, now: () => NOW, concurrency: 1, ...(LIVE ? { localstackUrl: LIVE } : {}) };
  const c = awsClient(opts);
  const s = { environment: 'localstack' as const };
  const trust = JSON.stringify({
    Version: '2012-10-17',
    Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
  });
  const role = await c.call(
    {
      service: 'iam',
      method: 'POST',
      path: '/',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body: new URLSearchParams({
        Action: 'CreateRole',
        Version: '2010-05-08',
        RoleName: 'hello-role',
        AssumeRolePolicyDocument: trust,
      }).toString(),
    },
    s,
  );
  assert.ok(role.ok && role.value.status === 200);
  const fn = await c.call(
    {
      service: 'lambda',
      method: 'POST',
      path: '/2015-03-31/functions',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        FunctionName: 'hello',
        Runtime: 'python3.12',
        Handler: 'index.handler',
        Role: 'arn:aws:iam::000000000000:role/hello-role',
        MemorySize: 256,
        Timeout: 10,
        Code: { ZipFile: 'UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==' },
      }),
    },
    s,
  );
  assert.ok(fn.ok && fn.value.status === 201);
  const t = awsTool(opts);
  const o = await t.observe(s);
  assert.ok(o.ok);
  const r = t.check(
    [
      { id: 'fn', path: 'lambda.functions[name=hello].runtime', op: 'matches', pattern: '^python3\\.1[0-3]$' },
      { id: 'mem', path: 'lambda.functions[name=hello].memory', op: 'range', min: 128, max: 512 },
      { id: 'role', path: 'lambda.functions[name=hello].role', op: 'equals', value: 'hello-role' },
      { id: 'trust', path: 'iam.roles[name=hello-role].trustServices', op: 'includes', value: 'lambda.amazonaws.com' },
      { id: 'none', path: 'dynamodb.tables[*]', op: 'count', max: 0 },
    ],
    o.value,
  );
  assert.ok(r.ok && r.value.passed, r.ok ? r.value.detail : '');
  f.done();
});

/* ---------- a real account, against a fake AWS ---------- */

const KEY = {
  kind: 'aws-keys' as const,
  id: 'AKIAIOSFODNN7EXAMPLE',
  secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  session: 'FwoGZXIvYXdzEXAMPLETOKEN',
};
const EMPTY: Readonly<Record<string, string>> = {
  's3 GET /': '<ListAllMyBucketsResult><Buckets></Buckets></ListAllMyBucketsResult>',
  'iam ListUsers': '<ListUsersResponse><ListUsersResult><Users></Users></ListUsersResult></ListUsersResponse>',
  'iam ListRoles': '<ListRolesResponse><ListRolesResult><Roles></Roles></ListRolesResult></ListRolesResponse>',
  'iam ListPolicies': '<ListPoliciesResponse><ListPoliciesResult><Policies></Policies></ListPoliciesResult></ListPoliciesResponse>',
  'lambda GET /2015-03-31/functions/': '{"Functions":[]}',
  'dynamodb ListTables': '{"TableNames":[]}',
};
function fakeAws(over: Readonly<Record<string, { status: number; body: string }>> = {}): {
  fetch: AwsFetch;
  urls: string[];
  sent: string[];
} {
  const urls: string[] = [],
    sent: string[] = [];
  return {
    urls,
    sent,
    fetch: (url, init) => {
      urls.push(url);
      sent.push(JSON.stringify(init));
      const u = new URL(url);
      const svc = u.host.split('.')[0] ?? '';
      const action =
        /Action=(\w+)/.exec(init.body ?? '')?.[1] ?? (init.headers['x-amz-target'] ?? '').split('.')[1] ?? `${init.method} ${u.pathname}`;
      const key = `${svc} ${action}`;
      const o = over[key] ?? over[svc];
      if (o) return Promise.resolve({ status: o.status, text: () => Promise.resolve(o.body) });
      const body = EMPTY[key];
      return Promise.resolve(
        body === undefined ? { status: 404, text: () => Promise.resolve('') } : { status: 200, text: () => Promise.resolve(body) },
      );
    },
  };
}

test('aws@1 in a real account: AWS’s own hosts, a signed key that never comes back in an answer', async () => {
  const a = fakeAws();
  const t = awsTool({ fetch: a.fetch, now: () => NOW });
  const o = await t.observe({ environment: 'real', region: 'eu-central-1', credential: KEY });
  assert.ok(o.ok, o.ok ? '' : o.error.message);
  assert.deepEqual([...new Set(a.urls.map(u => new URL(u).host))].sort(), [
    'dynamodb.eu-central-1.amazonaws.com',
    'iam.amazonaws.com',
    'lambda.eu-central-1.amazonaws.com',
    's3.eu-central-1.amazonaws.com',
  ]);
  assert.ok(
    a.sent.every(x => x.includes('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/') && !x.includes(KEY.secret)),
    'signed; the secret is never sent',
  );
  assert.ok(
    a.sent.every(x => x.includes(KEY.session)),
    'the session token travels as x-amz-security-token',
  );
  assert.ok(holdsNoSecret(JSON.stringify(o.value), [KEY.secret, KEY.session, KEY.id]));
  const miss = await t.observe({ environment: 'real', region: 'eu-central-1' });
  assert.ok(!miss.ok && miss.error.code === 'tool.credential_missing');
  const bad = await t.observe({ environment: 'real', region: 'eu-central-1; rm', credential: KEY });
  assert.ok(!bad.ok && bad.error.code === 'input.invalid');
});

test('aws@1: a refused key stops the observation; a service the key may not list is a partial part', async () => {
  const refused = fakeAws({ s3: { status: 403, body: '<Error><Code>InvalidAccessKeyId</Code><Message>no such key</Message></Error>' } });
  const r = await awsTool({ fetch: refused.fetch, now: () => NOW }).observe({
    environment: 'real',
    region: 'eu-central-1',
    credential: KEY,
  });
  assert.ok(!r.ok && r.error.code === 'tool.denied');
  assert.ok(holdsNoSecret(r.error.message + JSON.stringify(r.error), [KEY.secret, KEY.session]));
  const partial = fakeAws({
    'iam ListUsers': { status: 403, body: '<ErrorResponse><Error><Code>AccessDenied</Code></Error></ErrorResponse>' },
  });
  const p = await awsTool({ fetch: partial.fetch, now: () => NOW }).observe({
    environment: 'real',
    region: 'eu-central-1',
    credential: KEY,
  });
  assert.ok(p.ok);
  assert.deepEqual(p.value.partial, [{ key: 'iam', code: 'tool.denied' }]);
  assert.equal(p.value.data.iam, undefined);
  const busy = fakeAws({ lambda: { status: 503, body: '' } });
  const b = await awsTool({ fetch: busy.fetch, now: () => NOW }).observe({ environment: 'real', region: 'eu-central-1', credential: KEY });
  assert.ok(!b.ok && b.error.code === 'tool.unreachable' && b.error.retryable);
});

test('aws@1 prepare specs: what the content checks refuse', () => {
  assert.deepEqual(prepareProblems('aws@1', SAMPLE.spec), []);
  assert.match(prepareProblems('aws@1', { queues: [] }).join(), /cannot prepare queues/);
  assert.match(prepareProblems('aws@1', { buckets: [{ name: 'Bad_Name' }] }).join(), /a bucket is/);
  assert.match(prepareProblems('aws@1', { tables: [{ name: 'orders', key: { name: 'id', type: 'X' } }] }).join(), /a table is/);
  assert.match(prepareProblems('aws@1', { users: [{ name: 'a b' }] }).join(), /a user is/);
});

test('aws@1 reads only the services the task names (T7); a legacy "EU" bucket is in eu-west-1, other partitions refused (T20)', async () => {
  const urls: string[] = [];
  const fetch: AwsFetch = url => {
    urls.push(url);
    const u = new URL(url);
    const body =
      u.pathname === '/'
        ? '<ListAllMyBucketsResult><Buckets><Bucket><Name>old-logs</Name></Bucket></Buckets></ListAllMyBucketsResult>'
        : u.search === '?location='
          ? '<LocationConstraint>EU</LocationConstraint>'
          : u.search === '?versioning='
            ? '<VersioningConfiguration><Status>Enabled</Status></VersioningConfiguration>'
            : '<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>';
    return Promise.resolve({ status: 200, text: () => Promise.resolve(body) });
  };
  const t = awsTool({ fetch, now: () => NOW });
  const o = await t.observe({ environment: 'real', region: 'eu-central-1', credential: KEY, parts: ['s3'] });
  assert.ok(o.ok, o.ok ? '' : o.error.message);
  assert.deepEqual(Object.keys(o.value.data), ['s3']);
  assert.ok(
    urls.every(u => new URL(u).host.startsWith('s3.')),
    'no IAM, Lambda or DynamoDB call',
  );
  const b = (o.value.data.s3 as { buckets: { name: string; region: string; versioning: string }[] }).buckets[0];
  assert.deepEqual([b?.name, b?.region, b?.versioning], ['old-logs', 'eu-west-1', 'Enabled']);
  assert.ok(
    urls.some(u => new URL(u).host === 's3.eu-west-1.amazonaws.com'),
    'the bucket is read in eu-west-1',
  );
  for (const region of ['cn-north-1', 'us-gov-west-1', 'us-isob-east-1']) {
    const r = await t.observe({ environment: 'real', region, credential: KEY });
    assert.ok(!r.ok && r.error.code === 'input.invalid' && /another AWS partition/.test(r.error.message), region);
  }
  const none = await t.observe({ environment: 'real', region: 'eu-central-1', credential: KEY, parts: [] });
  assert.ok(none.ok && Object.keys(none.value.data).length === 0, 'nothing asked, nothing read');
});

test('aws@1 reads the services of a real account at once (U11); concurrency 1 keeps the order a recorded replay needs', async () => {
  for (const [concurrency, most] of [
    [undefined, 4],
    [1, 1],
  ] as const) {
    const a = fakeAws();
    let flying = 0;
    let peak = 0;
    const slow: AwsFetch = async (url, init) => {
      flying++;
      peak = Math.max(peak, flying);
      await new Promise(r => setTimeout(r, 2));
      flying--;
      return a.fetch(url, init);
    };
    const t = awsTool({ fetch: slow, now: () => NOW, ...(concurrency ? { concurrency } : {}) });
    const o = await t.observe({ environment: 'real', region: 'eu-central-1', credential: KEY });
    assert.ok(o.ok, o.ok ? '' : o.error.message);
    assert.equal(peak, most, `concurrency ${String(concurrency)}`);
  }
});
