/// <reference types="node" />
/**
 * Recorded answers of a real LocalStack for the AWS tool's tests (docs/adr/057 "Tests"). Every test that makes a tool gets one
 * list of exchanges, in the order the tool made its calls; a replay answers them in that order and fails on any other call.
 *
 *   NOEMA_LOCALSTACK=http://localhost:4566 node --test --experimental-strip-types src/adapters/aws/tool.test.ts
 *       runs against that LocalStack (wiped before each test);
 *   … with NOEMA_RECORD=1 as well, it writes src/adapters/aws/fixtures/localstack.json again.
 * Without NOEMA_LOCALSTACK the tests replay the file: no network, no Docker.
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import type { AwsFetch } from './client.ts';
import { awsClient } from './client.ts';
import { awsTool } from './tool.ts';

export interface Exchange {
  readonly method: string;
  /** the path and query, without the endpoint */
  readonly url: string;
  readonly target?: string;
  readonly body?: string;
  readonly status: number;
  readonly response: string;
}

export const LIVE = process.env.NOEMA_LOCALSTACK ?? '';
export const RECORD = LIVE !== '' && process.env.NOEMA_RECORD === '1';
const FILE = new URL('./fixtures/localstack.json', import.meta.url);

const strip = (u: string): string => {
  const x = new URL(u);
  return x.pathname + x.search;
};
const realFetch: AwsFetch = async (url, init) => {
  const r = await fetch(url, {
    method: init.method,
    headers: init.headers,
    ...(init.body !== undefined ? { body: init.body } : {}),
    ...(init.signal ? { signal: init.signal } : {}),
  });
  return { status: r.status, text: () => r.text() };
};

export function recording(into: Exchange[]): AwsFetch {
  return async (url, init) => {
    const r = await realFetch(url, init);
    const response = await r.text();
    const target = init.headers['x-amz-target'];
    into.push({
      method: init.method,
      url: strip(url),
      ...(target ? { target } : {}),
      ...(init.body !== undefined ? { body: init.body } : {}),
      status: r.status,
      response,
    });
    return { status: r.status, text: () => Promise.resolve(response) };
  };
}

export function replaying(list: readonly Exchange[]): { fetch: AwsFetch; done(): void } {
  let i = 0;
  return {
    fetch: (url, init) => {
      const x = list[i++];
      if (init.signal?.aborted) return Promise.reject(new Error('aborted'));
      assert.ok(x, `no recorded answer for ${init.method} ${strip(url)} (record again: NOEMA_RECORD=1)`);
      assert.equal(
        `${init.method} ${strip(url)} ${init.headers['x-amz-target'] ?? ''}`,
        `${x.method} ${x.url} ${x.target ?? ''}`,
        'the calls changed: record again',
      );
      assert.equal(init.body ?? '', x.body ?? '', 'a call’s body changed: record again');
      return Promise.resolve({ status: x.status, text: () => Promise.resolve(x.response) });
    },
    done: () => {
      assert.equal(i, list.length, 'every recorded answer was used');
    },
  };
}

/** the recorded file: one list of exchanges per test, in order */
export function loadRecorded(): Exchange[][] {
  return RECORD ? [] : (JSON.parse(fs.readFileSync(FILE, 'utf8')) as { tests: Exchange[][] }).tests;
}
export function saveRecorded(tests: readonly Exchange[][]): void {
  fs.mkdirSync(new URL('./', FILE), { recursive: true });
  fs.writeFileSync(
    FILE,
    JSON.stringify(
      { $comment: 'Answers of LocalStack 3.8 recorded by src/adapters/aws/recording.test-util.ts (NOEMA_RECORD=1)', tests },
      null,
      2,
    ) + '\n',
  );
}

/** empties a live LocalStack: every bucket (and its versions), table, function, role and user */
export async function wipe(endpoint: string): Promise<void> {
  const s = { environment: 'localstack' as const };
  const c = awsClient({ fetch: realFetch, now: () => Date.now(), localstackUrl: endpoint });
  const t = awsTool({ fetch: realFetch, now: () => Date.now(), localstackUrl: endpoint });
  const o = await t.observe(s);
  assert.ok(o.ok, 'LocalStack answers');
  const d = o.value.data as {
    s3: { buckets: { name: string }[] };
    iam: { users: { name: string; policies: string[] }[]; roles: { name: string }[] };
    lambda: { functions: { name: string }[] };
    dynamodb: { tables: { name: string }[] };
  };
  const iam = (params: Record<string, string>) =>
    c.call(
      {
        service: 'iam',
        method: 'POST',
        path: '/',
        headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
        body: new URLSearchParams({ Version: '2010-05-08', ...params }).toString(),
      },
      s,
    );
  for (const b of d.s3.buckets) {
    const v = await c.call({ service: 's3', method: 'GET', path: '/' + b.name, query: { versions: '' } }, s);
    if (v.ok)
      for (const m of v.value.body.matchAll(/<Key>([^<]*)<\/Key>\s*<VersionId>([^<]*)<\/VersionId>/g))
        await c.call({ service: 's3', method: 'DELETE', path: `/${b.name}/${m[1] ?? ''}`, query: { versionId: m[2] ?? '' } }, s);
    await c.call({ service: 's3', method: 'DELETE', path: '/' + b.name }, s);
  }
  for (const f of d.lambda.functions) await c.call({ service: 'lambda', method: 'DELETE', path: `/2015-03-31/functions/${f.name}` }, s);
  for (const tb of d.dynamodb.tables)
    await c.call(
      {
        service: 'dynamodb',
        method: 'POST',
        path: '/',
        headers: { 'content-type': 'application/x-amz-json-1.0', 'x-amz-target': 'DynamoDB_20120810.DeleteTable' },
        body: JSON.stringify({ TableName: tb.name }),
      },
      s,
    );
  for (const r of d.iam.roles) await iam({ Action: 'DeleteRole', RoleName: r.name });
  for (const u of d.iam.users) await iam({ Action: 'DeleteUser', UserName: u.name });
}
