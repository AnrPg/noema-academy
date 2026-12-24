/// <reference types="node" />
/**
 * The Microsoft Fabric tool: the Tool contract against answers hand-built from the Fabric REST API and Microsoft identity
 * platform references (fixtures/docs-examples.json, see its $comment), the client credentials exchange, the learner's work
 * seen in the snapshot, and the credential rules.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeToolCredential, encodeToolCredential, holdsNoSecret, type Assertion } from '../../contracts/tool-task.ts';
import { toolContract } from '../../ports/contract/tool.contract.ts';
import { fixtureFetch, loadFixture } from '../tool-http/fixture.test-util.ts';
import type { ToolFetch } from '../tool-http/rest.ts';
import type { ToolSession } from '../../ports/tool.ts';
import { fabricTool } from './tool.ts';

const FX = loadFixture(new URL('./fixtures/docs-examples.json', import.meta.url));
const NOW = Date.UTC(2026, 11, 24, 9, 0, 0);
const TENANT = 'aaaabbbb-0000-cccc-1111-dddd2222eeee';
const SECRET = 'A1bC2dE3fH4iJ5kL6mN7oP8qR9sT0u';
const WRONG = 'not-the-app-secret';
const ACCESS = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.FABRIC-EXAMPLE-ACCESS-TOKEN';
const APP: ToolSession = {
  environment: 'free-account',
  credential: { kind: 'entra-client', id: '00001111-aaaa-2222-bbbb-3333cccc4444', secret: SECRET, tenant: TENANT },
};
/** Entra refuses any secret but the app's (400 invalid_client, as the identity platform answers it) */
const guarded =
  (f: ToolFetch): ToolFetch =>
  (url, init) =>
    url.includes('/oauth2/v2.0/token') && !(init.body ?? '').includes(`client_secret=${SECRET}`)
      ? Promise.resolve({
          status: 401,
          text: () =>
            Promise.resolve(
              '{"error":"invalid_client","error_description":"AADSTS7000215: Invalid client secret provided.","error_codes":[7000215]}',
            ),
        })
      : f(url, init);
const down: ToolFetch = () => Promise.reject(new TypeError('fetch failed'));

const HOLDS: Assertion[] = [
  { id: 'ws', path: 'workspaces[name=Sales].capacity', op: 'equals', value: true },
  { id: 'lake', path: 'workspaces[name=Sales].items[name=Bronze].type', op: 'equals', value: 'Lakehouse' },
  { id: 'table', path: 'workspaces[name=Sales].items[name=Bronze].tables[name=orders].format', op: 'equals', value: 'Delta' },
  { id: 'pipeline', path: 'workspaces[name=Sales].items[type=DataPipeline]', op: 'count', min: 1 },
  { id: 'model', path: 'workspaces[name=Sales].items[type=SemanticModel].name', op: 'equals', value: 'Gold' },
];

toolContract('fabric@1 (answers hand-built from the docs)', () => {
  const f = fixtureFetch(FX);
  return Promise.resolve({
    tool: fabricTool({ fetch: guarded(f.fetch), now: () => NOW }),
    session: APP,
    sample: { spec: {}, holds: HOLDS },
    learner: () => {
      f.setState('done');
    },
    unreachable: { tool: fabricTool({ fetch: down, now: () => NOW }), session: APP },
    denied: { ...APP, credential: { ...(APP.credential ?? { kind: 'token', secret: '' }), secret: WRONG } },
    secrets: [SECRET, WRONG, ACCESS],
  });
});

test('fabric@1: an app’s credentials are exchanged at Entra, the token goes to Fabric only, nothing comes back', async () => {
  const f = fixtureFetch(FX, 'done');
  const r = await fabricTool({ fetch: f.fetch, now: () => NOW }).observe(APP);
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  assert.equal(f.routes[0], `POST login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`);
  const token = JSON.parse(f.sent[0] ?? '{}') as { init: { body: string } };
  assert.equal(new URLSearchParams(token.init.body).get('scope'), 'https://api.fabric.microsoft.com/.default');
  assert.equal(new URLSearchParams(token.init.body).get('grant_type'), 'client_credentials');
  assert.ok(
    f.sent.slice(1).every(x => x.includes(`Bearer ${ACCESS}`) && !x.includes(SECRET)),
    'the secret goes to Entra only',
  );
  assert.deepEqual([...new Set(f.sent.map(x => new URL((JSON.parse(x) as { url: string }).url).host))].sort(), [
    'api.fabric.microsoft.com',
    'login.microsoftonline.com',
  ]);
  assert.ok(holdsNoSecret(JSON.stringify(r.value), [SECRET, ACCESS, TENANT, 'cfafbeb1', 'abfss://']), 'no secret, id or location');
  const ws = r.value.data.workspaces as unknown as { name: string; items?: { name: string; type: string }[] }[];
  assert.deepEqual(
    ws.map(w => w.name),
    ['My workspace', 'Sales'],
  );
  assert.deepEqual(
    ws[1]?.items?.map(i => `${i.type} ${i.name}`),
    ['DataPipeline load-orders', 'Lakehouse Bronze', 'Notebook ingest', 'SemanticModel Gold', 'Warehouse Gold'],
  );
});

test('fabric@1: a delegated token is used as it is; credentials it cannot use are refused', async () => {
  const f = fixtureFetch(FX);
  const t = fabricTool({ fetch: f.fetch, now: () => NOW });
  const r = await t.observe({ environment: 'real', credential: { kind: 'token', secret: ACCESS } });
  assert.ok(r.ok);
  assert.ok(!f.routes.some(x => x.includes('login.microsoftonline.com')));
  const aws = await t.observe({ environment: 'real', credential: { kind: 'aws-keys', id: 'AKIAEXAMPLE', secret: 'x' } });
  assert.ok(!aws.ok && aws.error.code === 'tool.denied');
  const none = await t.observe({ environment: 'real' });
  assert.ok(!none.ok && none.error.code === 'tool.credential_missing');
  // the header codec carries an Entra app, and only with its client id and a tenant
  const app = APP.credential ?? { kind: 'token' as const, secret: '' };
  assert.deepEqual(decodeToolCredential(encodeToolCredential(app)), app);
  assert.equal(decodeToolCredential(encodeToolCredential({ kind: 'entra-client', secret: 's', tenant: TENANT })), null);
  assert.equal(decodeToolCredential(encodeToolCredential({ kind: 'entra-client', id: 'c', secret: 's', tenant: '../x' })), null);
  assert.equal(decodeToolCredential(encodeToolCredential({ kind: 'token', secret: 's', tenant: TENANT })), null);
});

test('fabric@1: a workspace whose items the app may not see is partial; a lakehouse with schemas has unknown tables', async () => {
  const f = fixtureFetch(FX, 'done');
  const fetch: ToolFetch = (url, init) => {
    const p = new URL(url).pathname;
    if (p.endsWith('/items') && p.includes('fa9ad228'))
      return Promise.resolve({ status: 403, text: () => Promise.resolve('{"errorCode":"InsufficientPrivileges","message":"no"}') });
    if (p.endsWith('/tables'))
      return Promise.resolve({
        status: 400,
        text: () => Promise.resolve('{"errorCode":"UnsupportedOperationForSchemasEnabledLakehouse"}'),
      });
    return f.fetch(url, init);
  };
  const r = await fabricTool({ fetch, now: () => NOW }).observe(APP);
  assert.ok(r.ok);
  assert.deepEqual(r.value.partial, [{ key: 'workspaces', code: 'tool.denied' }]);
  const ws = r.value.data.workspaces as unknown as { name: string; items: { name: string; tables?: unknown }[] | null }[];
  assert.equal(ws[0]?.items, null);
  assert.equal(ws[1]?.items?.find(i => i.name === 'Bronze')?.tables, null);
});
