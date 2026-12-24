/// <reference types="node" />
/**
 * The Palantir Foundry tool: the Tool contract against answers hand-built from the Foundry platform API reference
 * (fixtures/docs-examples.json, see its $comment), the learner's ontology and datasets seen in the snapshot, the scope, and
 * the host and credential rules.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdsNoSecret, type Assertion } from '../../contracts/tool-task.ts';
import { toolContract } from '../../ports/contract/tool.contract.ts';
import { fixtureFetch, loadFixture } from '../tool-http/fixture.test-util.ts';
import type { ToolFetch } from '../tool-http/rest.ts';
import type { ToolSession } from '../../ports/tool.ts';
import { foundryTool } from './tool.ts';

const FX = loadFixture(new URL('./fixtures/docs-examples.json', import.meta.url));
const NOW = Date.UTC(2026, 11, 24, 9, 0, 0);
const TOKEN = 'eyJwbG50ciI6IkZPVU5EUlktRVhBTVBMRS1UT0tFTiJ9';
const WRONG = 'eyJwbG50ciI6Ik5PVC1BLVRPS0VOIn0';
const SCOPE = 'ri.compass.main.folder.0b6c5b4e-7f39-4a3c-9a35-9e6b2c1d0e8f';
const SESSION: ToolSession = { environment: 'free-account', host: FX.host, scope: SCOPE, credential: { kind: 'token', secret: TOKEN } };
const guarded =
  (f: ToolFetch): ToolFetch =>
  (url, init) =>
    init.headers.authorization === `Bearer ${TOKEN}`
      ? f(url, init)
      : Promise.resolve({ status: 401, text: () => Promise.resolve('{"errorCode":"UNAUTHORIZED","errorName":"MissingCredentials"}') });
const down: ToolFetch = () => Promise.reject(new TypeError('fetch failed'));

const HOLDS: Assertion[] = [
  { id: 'type', path: 'ontologies[apiName=default-ontology].objectTypes[apiName=employee].primaryKey', op: 'equals', value: 'employeeId' },
  {
    id: 'prop',
    path: 'ontologies[apiName=default-ontology].objectTypes[apiName=employee].properties[apiName=startDate].dataType',
    op: 'equals',
    value: 'date',
  },
  { id: 'dataset', path: 'datasets[path=employees].branches[*].name', op: 'equals', value: 'develop', quantifier: 'any' },
  { id: 'schema', path: 'datasets[path=employees].schema[name=employeeId].nullable', op: 'equals', value: false },
  { id: 'clean', path: 'datasets[path="clean/offices"]', op: 'exists' },
];

toolContract('foundry@1 (answers hand-built from the docs)', () => {
  const f = fixtureFetch(FX);
  return Promise.resolve({
    tool: foundryTool({ fetch: guarded(f.fetch), now: () => NOW }),
    session: SESSION,
    sample: { spec: {}, holds: HOLDS },
    learner: () => {
      f.setState('done');
    },
    unreachable: { tool: foundryTool({ fetch: down, now: () => NOW }), session: SESSION },
    denied: { ...SESSION, credential: { kind: 'token', secret: WRONG } },
    secrets: [TOKEN, WRONG],
  });
});

test('foundry@1: the ontology and the datasets of the scope, by path, without RIDs', async () => {
  const f = fixtureFetch(FX, 'done');
  const r = await foundryTool({ fetch: f.fetch, now: () => NOW }).observe(SESSION);
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  const ds = r.value.data.datasets as unknown as { name: string; path: string; schema: unknown }[];
  assert.deepEqual(
    ds.map(d => d.path),
    ['clean/offices', 'employees'],
  );
  assert.equal(ds[0]?.schema, null, 'a dataset never built has no schema yet');
  assert.ok(holdsNoSecret(JSON.stringify(r.value), [TOKEN, 'ri.', 'f05f8da4']), 'no token, RID or user id');
  assert.ok(f.sent.every(x => x.includes(`Bearer ${TOKEN}`)));
});

test('foundry@1: without a scope the datasets are partial; a bad scope or host is refused before any call', async () => {
  const f = fixtureFetch(FX, 'done');
  const t = foundryTool({ fetch: f.fetch, now: () => NOW });
  const noScope: ToolSession = { environment: 'free-account', host: FX.host, credential: { kind: 'token', secret: TOKEN } };
  const r = await t.observe(noScope);
  assert.ok(r.ok);
  assert.deepEqual(r.value.partial, [{ key: 'datasets', code: 'scope.missing' }]);
  const n = f.routes.length;
  const bad = await t.observe({ ...SESSION, scope: '../../admin' });
  assert.ok(!bad.ok && bad.error.code === 'input.invalid');
  for (const host of ['palantirfoundry.com', 'x.palantirfoundry.com.evil.io', '10.0.0.1', 'stack.palantirfoundry.de']) {
    const h = await t.observe({ ...SESSION, host });
    assert.ok(!h.ok && h.error.params.rule === 'tool.host', host);
  }
  assert.equal(f.routes.length, n, 'nothing was called');
  const g = fixtureFetch({ ...FX, host: 'acme.palantirfoundry.com' }, 'done');
  assert.ok((await foundryTool({ fetch: g.fetch, now: () => NOW }).observe({ ...SESSION, host: 'acme.palantirfoundry.com' })).ok);
});
