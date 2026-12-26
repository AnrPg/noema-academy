/// <reference types="node" />
/** The device's calls to our API through the REAL HTTP transport (phase 6 review 1, C1): a published task on the learner's
    computer takes learn.tool_nonce as a query (no headers of its own, POST with the input in the body, never kept) and sends
    the Companion's line to learn.check_tool_task with that nonce. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OPERATION_KINDS, BODY_QUERIES } from '../contracts/generated/ops-sdk.ts';
import { httpOpsTransport } from '../adapters/http-ops/transport.ts';
import { memoryDeviceSecrets } from '../adapters/memory/device-secrets.ts';
import { memoryToolPlaces } from '../adapters/memory/tool-places.ts';
import { memoryCompanion, memoryCompanionApp } from '../adapters/memory/companion.ts';
import type { Assertion } from '../contracts/tool-task.ts';
import { createDeviceTools } from './tool-tasks-device.ts';
import { toolApiCalls } from './tool-api.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BRACKET = JSON.parse(readFileSync(`${ROOT}/tests/fixtures/fusion/first-bracket.json`, 'utf8')) as Record<string, unknown>;
const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';
const CHECKS: Assertion[] = [{ id: 'thickness', path: 'fusion.parameters[name=thickness].value', op: 'equals', value: 5 }];

interface Sent {
  readonly method: string;
  readonly path: string;
  readonly search: string;
  readonly body: unknown;
  readonly headers: Headers;
}

async function setup() {
  const t = Date.UTC(2026, 11, 26, 14);
  const now = (): number => t;
  let issued = 0;
  const sent: Sent[] = [];
  const nonces: string[] = [];
  const fetch = async (req: Request): Promise<Response> => {
    const u = new URL(req.url);
    const text = req.method === 'POST' ? await req.text() : '';
    sent.push({ method: req.method, path: u.pathname, search: u.search, body: text ? JSON.parse(text) : null, headers: req.headers });
    const json = (data: unknown): Response =>
      new Response(JSON.stringify({ operation: u.pathname, data }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (u.pathname.endsWith('/learn/tool-nonce')) {
      issued++;
      return json({ nonce: String(issued).repeat(32).slice(0, 32), expiresAt: t + 300_000 });
    }
    if (u.pathname.endsWith('/learn/check-tool-task'))
      return json({
        score: 1,
        passed: true,
        detail: '+thickness',
        results: [],
        observedAt: 'now',
        observedOn: 'learner-device',
        assertionsFrom: 'published',
      });
    return new Response('{}', { status: 404 });
  };
  const transport = httpOpsTransport({
    baseUrl: 'https://api.example',
    fetch,
    token: () => Promise.resolve('tok'),
    kindOf: op => OPERATION_KINDS[op],
    inBody: op => BODY_QUERIES.has(op),
    newKey: () => 'key-1',
    sleep: () => Promise.resolve(),
    retries: 0,
  });
  const app = memoryCompanionApp({
    now,
    programs: [{ id: 'fusion', found: true, version: '2.0.21508', bridge: 'connected' }],
    probe: r => {
      nonces.push(r.nonce);
      return `NOEMA-PROBE ${r.nonce} ${JSON.stringify(BRACKET)}\n`;
    },
  });
  const companion = memoryCompanion({ app, origin: 'https://noema.anr.4kq.net', account: () => 'acc1', now });
  const p = await companion.pair({});
  assert.ok(p.ok);
  assert.ok((await companion.confirm(p.value.pairingId, app.control.codeOf(p.value.pairingId) ?? '')).ok);
  const tools = createDeviceTools({
    fetch: () => Promise.reject(new Error('no network here')),
    now,
    secrets: memoryDeviceSecrets(),
    account: () => 'acc1',
    places: memoryToolPlaces(),
    companion,
    published: () => ({ publisher: PUBLISHER, subject: 'fusion', version: '1.0.0' }),
    ...toolApiCalls(() => transport),
  });
  return { tools, sent, nonces };
}

test('a published task on the computer: the nonce as a query through the real transport, then the check with it', async () => {
  const s = await setup();
  await s.tools.local?.refresh();
  const r = await s.tools.gateway.check({
    activityId: 'bracket',
    tool: 'fusion@1',
    environment: 'companion',
    assertions: CHECKS,
    hintsUsed: 0,
  });
  assert.ok(r.ok, r.ok ? '' : `${r.error.code} ${r.error.message}`);
  assert.equal((r.value as unknown as Record<string, unknown>)['observedOn'], 'learner-device');
  assert.equal(s.sent.length, 2, 'one nonce, one check');
  const [nonce, check] = s.sent;
  assert.ok(nonce && check);
  assert.ok(nonce.path.endsWith('/learn/tool-nonce'));
  assert.equal(nonce.method, 'POST', 'a nonce is never asked in a URL that a cache could keep');
  assert.equal(nonce.search, '');
  assert.equal(nonce.headers.get('idempotency-key'), null, 'a query, not a command');
  assert.equal(nonce.headers.get('if-none-match'), null);
  assert.deepEqual(nonce.body, { activityId: 'bracket', publisher: PUBLISHER, subject: 'fusion' });
  assert.ok(check.path.endsWith('/learn/check-tool-task'));
  const body = check.body as Record<string, unknown>;
  assert.equal(body['nonce'], '1'.repeat(32));
  assert.equal(body['environment'], 'companion');
  assert.ok(String(body['probeLine']).startsWith(`NOEMA-PROBE ${'1'.repeat(32)} `));
  assert.deepEqual(s.nonces, ['1'.repeat(32)], 'the server’s nonce went to the probe');
});

test('a second check takes a new nonce: none is answered from a kept copy', async () => {
  const s = await setup();
  await s.tools.local?.refresh();
  const req = { activityId: 'bracket', tool: 'fusion@1', environment: 'companion' as const, assertions: CHECKS, hintsUsed: 0 };
  assert.ok((await s.tools.gateway.check(req)).ok);
  assert.ok((await s.tools.gateway.check(req)).ok);
  assert.deepEqual(s.nonces, ['1'.repeat(32), '2'.repeat(32)]);
  assert.equal(s.sent.filter(x => x.path.endsWith('/learn/tool-nonce')).length, 2);
});
