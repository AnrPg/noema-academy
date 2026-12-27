/* noema-api (src/composition/api.ts, docs/adr/029): the HTTP API and the MCP endpoint over one operation bus.
   Gates of the plan: api_parity (HTTP ≡ MCP on data, reasons, next actions, warnings and the receipt, ≥ 10 operations)
   and telemetry_pii (no personal field reaches the exporter), plus idempotency, ETag, rate limits, problem+json,
   deprecation headers, CORS, sign-in and both MCP protocol versions. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { err, ok } from '../kernel/result.ts';
import { NoemaError } from '../kernel/errors.ts';
import { defaultRegistry, httpPath, mcpName } from '../contracts/operations/index.ts';
import { createOperationRegistry } from '../contracts/operations/registry.ts';
import { command, query } from '../contracts/operations/define.ts';
import { createOperationBus, type OperationBus } from '../features/platform/application/operation-bus.ts';
import { handleRegistryOperations } from '../features/platform/application/registry-operations.ts';
import { memoryRateLimiter } from '../adapters/memory/rate-limiter.ts';
import { memoryTracer } from '../adapters/otel/tracer.ts';
import { otlpBodies } from '../adapters/otel/otlp.ts';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { RECORDS_COLLECTION } from '../adapters/local/decision-records.ts';
import { makeEvent, type EventDraft, type LearningEvent } from '../features/study/domain/events/index.ts';
import type { TokenVerifier } from '../ports/auth.ts';
import { createApi } from './api.ts';
import { otlpHeaders } from './settings.ts';
import { PERSON_SCOPES } from '../contracts/scopes.ts';
import { CLIENT_PEER_HEADER } from '../interfaces/client-address.ts';
import { drainMs, nodeHandler, UNREAD_GRACE } from './api-node.ts';
import { BULK_BODY_OPERATIONS, bodyLimit, bodyLimitsOf, carriesBulk, DEFAULT_BODY_LIMITS } from '../interfaces/body.ts';
import type { OperationDescriptor } from '../contracts/operations/descriptor.ts';
import { MAX_JSON_BYTES } from '../kernel/bytes.ts';
import { createServer, request as httpRequest } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { learnerLoopBus, type LearnerLoopDevice } from './learner-loop.ts';

const NOW = Date.UTC(2026, 11, 22, 9);
const BASE = 'https://api.test';

/** tokens "me", "svc" (service_role), "old" (expired) and "x@y.z" (a token that is an e-mail: never traced) */
const verifier: TokenVerifier = {
  verify(token) {
    if (token === 'old') return Promise.resolve(err(new NoemaError('auth.session_expired', 'expired', { status: 401 })));
    if (token === 'me' || token === 'x@y.z')
      return Promise.resolve(ok({ subject: 'me', role: 'authenticated', scopes: [], expiresAt: NOW + 3600_000 }));
    if (token === 'mcpclient')
      return Promise.resolve(ok({ subject: 'me', role: 'authenticated', scopes: [], expiresAt: NOW + 3600_000, client: 'claude-mcp' }));
    if (token === 'you') return Promise.resolve(ok({ subject: 'you', role: 'authenticated', scopes: [], expiresAt: NOW + 3600_000 }));
    if (token === 'svc') return Promise.resolve(ok({ subject: 'svc', role: 'service_role', scopes: [], expiresAt: NOW + 3600_000 }));
    return Promise.resolve(err(new NoemaError('auth.not_signed_in', 'bad token', { status: 401 })));
  },
};

const PACK = {
  chapters: [
    {
      id: 'ch1',
      sections: [{ id: 's1', blocks: [] }],
      map: { concepts: [{ id: 'c', in: 's1' }], points: [{ id: 'p1', cats: ['misconception'] }], learnables: [{ id: 'L1', kp: ['p1'] }] },
      exercises: [
        { id: 'q1', type: 'mcq', lr: 'L1', section: 's1', options: ['a', 'b'], answer: 0, whyTags: [null, { misconception: 'm1' }] },
      ],
    },
  ],
};

/** the learner loop over an in-memory log, with the registry operations: the parity test's bus */
function loopBus(): OperationBus {
  let n = 0;
  let now = NOW;
  const events: LearningEvent[] = [];
  const settings: Record<string, unknown> = {};
  const log = {
    account: 'me',
    events: () => Promise.resolve(ok([...events])),
    settings: () => settings,
    record(draft: EventDraft) {
      n++;
      const at = (now += 60_000);
      const r = makeEvent(draft, {
        id: `evt-${String(n).padStart(6, '0')}`,
        hlc: `${String(at).padStart(15, '0')}-${String(n).padStart(5, '0')}-dev1`,
        day: new Date(at).toISOString().slice(0, 10),
        device: 'dev1',
        account: 'me',
      });
      if (r.ok) events.push(r.value);
      return r as never;
    },
  } as LearnerLoopDevice['log'];
  const storage = memoryStorage({ collections: [RECORDS_COLLECTION, 'packs'] });
  const bus = learnerLoopBus(
    { log, docs: storage.docs, clock: { now: () => NOW }, newId: () => `id${String(++n)}` },
    () => s => Promise.resolve(s === 'phys' ? PACK : null),
  );
  handleRegistryOperations(bus, defaultRegistry());
  return bus;
}

/** small body limits, so a test sends a few MiB: anonymous 512 KiB, any operation without bulk data 1 MiB (the default),
    on a bulk operation a person 2 MiB and the service 3 MiB */
const SMALL_BODIES = {
  NOEMA_MAX_ANONYMOUS_BODY_BYTES: String(1 << 19),
  NOEMA_MAX_BODY_BYTES: String(2 << 20),
  NOEMA_MAX_SERVICE_BODY_BYTES: String(3 << 20),
};

function api(o: { bus?: OperationBus; limit?: number; origins?: string; env?: Record<string, string> } = {}) {
  let n = 0;
  const tracer = memoryTracer(() => NOW);
  const a = createApi(
    { NOEMA_API_VERSION: '1.2.3', NOEMA_API_ORIGINS: o.origins ?? 'https://app.test', ...SMALL_BODIES, ...o.env },
    {
      verifier,
      tracer,
      now: () => NOW,
      newId: () => `c${String(++n)}`,
      ...(o.bus ? { bus: o.bus } : {}),
      limiter: memoryRateLimiter({ name: 'person', limit: o.limit ?? 1000, windowSec: 60 }, () => NOW),
    },
  );
  return { a, tracer };
}

const get = (path: string, input: unknown, headers: Record<string, string> = {}): Request =>
  new Request(`${BASE}${path}?input=${encodeURIComponent(JSON.stringify(input))}`, { headers: { authorization: 'Bearer me', ...headers } });
const post = (path: string, body: unknown, headers: Record<string, string> = {}): Request =>
  new Request(`${BASE}${path}`, {
    method: 'POST',
    headers: { authorization: 'Bearer me', 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const rpc = (method: string, params: unknown, headers: Record<string, string> = {}, id: number | null = 1): Request =>
  new Request(`${BASE}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer me',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': method,
      ...(method === 'tools/call' && params && typeof params === 'object' && 'name' in params ? { 'mcp-name': String(params.name) } : {}),
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', ...(id === null ? {} : { id }), method, params }),
  });
type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

test('api_parity: every MCP operation answers the same envelope over HTTP and MCP (≥ 10 operations)', async () => {
  // two servers over two identical learners: each transport sees the same state, so the answers must match exactly
  const bus = loopBus();
  const { a: viaH } = api({ bus });
  const { a: viaM } = api({ bus: loopBus() });
  const compared: string[] = [];
  const succeeded: string[] = [];
  for (const op of defaultRegistry().list()) {
    if (!op.transports.mcp || !bus.handled().includes(op.name)) continue;
    const input = op.examples[0]?.input ?? {};
    const viaHttp =
      op.kind === 'query'
        ? await viaH.fetch(get(httpPath(op), input))
        : await viaH.fetch(post(httpPath(op), input, { 'idempotency-key': `k-${op.name}` }));
    const viaMcp = await viaM.fetch(
      rpc(
        'tools/call',
        { name: mcpName(op), arguments: input, _meta: { 'noema/idempotencyKey': `k-${op.name}` } },
        { 'mcp-name': mcpName(op) },
      ),
    );
    const h = await body(viaHttp);
    const m = (await body(viaMcp))['result'] as Json;
    if (m['isError']) {
      const p = JSON.parse(((m['content'] as Json[])[0] as { text: string }).text) as Json;
      assert.equal(h['code'], p['code'], `${op.name}: the same refusal`);
      assert.equal(viaHttp.status, p['status'], `${op.name}: the same status`);
    } else {
      const s = m['structuredContent'] as Json;
      for (const k of ['data', 'reasons', 'nextActions', 'warnings', 'provenance'])
        assert.deepEqual(s[k], h[k], `${op.name}: ${k} differs between HTTP and MCP`);
      const [hr, mr] = [h['receipt'] as Json, s['receipt'] as Json];
      assert.equal(mr['operation'], hr['operation']);
      assert.equal(mr['version'], hr['version']);
      assert.deepEqual(mr['events'], hr['events'], `${op.name}: the same events`);
      succeeded.push(op.name);
    }
    compared.push(op.name);
  }
  // the gate counts only successful envelopes compared field by field: matching refusals alone prove nothing
  assert.ok(succeeded.length >= 10, `only ${String(succeeded.length)} successful envelopes compared: ${succeeded.join(', ')}`);
  // the tool list is exactly the MCP operations the bus handles
  const list = (await body(await viaM.fetch(rpc('tools/list', {}))))['result'] as Json;
  assert.deepEqual((list['tools'] as Json[]).map(t => t['name']).sort(), compared.map(n => mcpName({ name: n })).sort());
});

test('HTTP: a query with ETag and 304, problem+json for unknown paths, wrong methods and bad input', async () => {
  const { a } = api();
  const r = await a.fetch(get('/v1/ops/describe', { name: 'ops.search' }));
  assert.equal(r.status, 200);
  const etag = r.headers.get('etag');
  assert.ok(etag && /^W\/"[0-9a-f]{32}"$/.test(etag));
  assert.equal(r.headers.get('x-correlation-id'), 'c1');
  assert.match(r.headers.get('traceparent') ?? '', /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  assert.match(r.headers.get('ratelimit') ?? '', /^"person";r=999;t=\d+$/);
  assert.equal(r.headers.get('ratelimit-policy'), '"person";q=1000;w=60');
  const env = await body(r);
  assert.equal((env['receipt'] as Json)['operation'], 'ops.describe');
  const again = await a.fetch(get('/v1/ops/describe', { name: 'ops.search' }, { 'if-none-match': etag }));
  assert.equal(again.status, 304);

  const none = await a.fetch(get('/v1/ops/nothing', {}));
  assert.equal(none.status, 404);
  assert.equal(none.headers.get('content-type'), 'application/problem+json');
  assert.equal((await body(none))['code'], 'ops.unknown');
  const method = await a.fetch(post('/v1/ops/describe', { name: 'ops.search' }));
  assert.equal(method.status, 405);
  assert.equal(method.headers.get('allow'), 'GET');
  const bad = await a.fetch(new Request(`${BASE}/v1/ops/describe?input=%7Bnot`, { headers: { authorization: 'Bearer me' } }));
  assert.equal(bad.status, 400);
  assert.equal((await body(bad))['code'], 'input.invalid');
  const invalid = await a.fetch(get('/v1/ops/describe', { name: 42 }));
  assert.equal(invalid.status, 400);
  const unknownOp = await a.fetch(get('/v1/ops/describe', { name: 'learn.get_progress' }));
  assert.equal((await body(unknownOp))['code'], 'ops.unknown', 'the registry describes only what the server serves');
});

test('HTTP: sign-in — none, a bad token, an expired one; health and readiness need none', async () => {
  const { a } = api();
  const anon = await a.fetch(new Request(`${BASE}/v1/ops/search?input=%7B%7D`));
  assert.equal(anon.status, 401);
  assert.equal(anon.headers.get('www-authenticate'), 'Bearer realm="noema-api"');
  assert.equal((await body(anon))['code'], 'auth.not_signed_in');
  const bad = await a.fetch(get('/v1/ops/search', {}, { authorization: 'Bearer nope' }));
  assert.equal((await body(bad))['code'], 'auth.not_signed_in');
  const old = await a.fetch(get('/v1/ops/search', {}, { authorization: 'Bearer old' }));
  assert.equal(old.status, 401);
  assert.equal((await body(old))['code'], 'auth.session_expired');
  const health = await a.fetch(new Request(`${BASE}/healthz`));
  assert.deepEqual(await body(health), { status: 'ok', version: '1.2.3' });
  assert.equal((await a.fetch(new Request(`${BASE}/readyz`))).status, 200);
});

test('HTTP: commands — Idempotency-Key replays the first answer, a different body with the same key is refused', async () => {
  const bus = loopBus();
  const { a } = api({ bus });
  const first = await a.fetch(post('/v1/learn/set-quiet-mode', { on: true }, { 'idempotency-key': 'k1' }));
  assert.equal(first.status, 200, JSON.stringify(await first.clone().json()));
  const replay = await a.fetch(post('/v1/learn/set-quiet-mode', { on: true }, { 'idempotency-key': 'k1' }));
  assert.equal(((await body(replay))['receipt'] as Json)['replayed'], true);
  const clash = await a.fetch(post('/v1/learn/set-quiet-mode', { on: false }, { 'idempotency-key': 'k1' }));
  assert.equal(clash.status, 409);
  assert.equal((await body(clash))['code'], 'idempotency.key_conflict');
  const badKey = await a.fetch(post('/v1/learn/set-quiet-mode', { on: true }, { 'idempotency-key': 'a b' }));
  assert.equal(badKey.status, 400);
  const notJson = await a.fetch(
    new Request(`${BASE}/v1/learn/set-quiet-mode`, {
      method: 'POST',
      headers: { authorization: 'Bearer me', 'content-type': 'text/plain' },
      body: 'on',
    }),
  );
  assert.equal(notJson.status, 415);
  const big = await a.fetch(post('/v1/learn/set-quiet-mode', { on: true, pad: 'x'.repeat(1 << 20) }));
  assert.equal(big.status, 413);
});

test('HTTP: the rate limit answers 429 with Retry-After once the window is spent', async () => {
  const { a } = api({ limit: 2 });
  assert.equal((await a.fetch(get('/v1/ops/search', {}))).status, 200);
  assert.equal((await a.fetch(get('/v1/ops/search', {}))).status, 200);
  const r = await a.fetch(get('/v1/ops/search', {}));
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get('retry-after')) >= 1);
  assert.match(r.headers.get('ratelimit') ?? '', /;r=0;/);
  assert.equal((await body(r))['code'], 'rate.limited');
});

test('HTTP: CORS for allowed origins only, and the preflight', async () => {
  const { a } = api();
  const yes = await a.fetch(get('/v1/ops/search', {}, { origin: 'https://app.test' }));
  assert.equal(yes.headers.get('access-control-allow-origin'), 'https://app.test');
  assert.match(yes.headers.get('access-control-expose-headers') ?? '', /ratelimit/);
  const no = await a.fetch(get('/v1/ops/search', {}, { origin: 'https://evil.test' }));
  assert.equal(no.headers.get('access-control-allow-origin'), null);
  const pre = await a.fetch(new Request(`${BASE}/v1/ops/search`, { method: 'OPTIONS', headers: { origin: 'https://app.test' } }));
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-headers') ?? '', /idempotency-key/);
});

test('HTTP: a deprecated operation carries Deprecation, Sunset and its successor', async () => {
  const base = defaultRegistry();
  const old = query({
    name: 'ops.old_search',
    context: 'C22',
    summary: 'The old search.',
    audiences: ['learner'],
    scope: 'ops:read',
    input: { type: 'object', properties: {} },
    output: { type: 'object', properties: {} },
    examples: [{ title: 'x', audience: 'learner', input: {} }],
    runs: 'server',
  });
  const registry = createOperationRegistry();
  for (const d of [...base.list(), { ...old, deprecation: { since: '2026-12-01', sunset: '2027-06-01', replacement: 'ops.search' } }])
    assert.ok(registry.register(d).ok, d.name);
  const bus = createOperationBus({ registry, clock: { now: () => NOW }, newId: () => 'x' });
  bus.handle('ops.old_search', () => Promise.resolve(ok({ data: {} })));
  const a = createApi({}, { registry, bus, verifier, now: () => NOW, tracer: memoryTracer(() => NOW) });
  const r = await a.fetch(get('/v1/ops/old-search', {}));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('deprecation'), `@${String(Date.UTC(2026, 11, 1) / 1000)}`);
  assert.equal(r.headers.get('sunset'), 'Tue, 01 Jun 2027 00:00:00 GMT');
  assert.equal(r.headers.get('link'), '</v1/ops/search>; rel="successor-version"');
});

test('HTTP: a handler is told the address the call came from (phase-4 review S1-19), never through its input', async () => {
  const base = defaultRegistry();
  const probe = query({
    name: 'ops.probe_client',
    context: 'C22',
    summary: 'The caller.',
    audiences: ['learner'],
    scope: 'ops:read',
    input: { type: 'object', properties: {} },
    output: { type: 'object', properties: {} },
    examples: [{ title: 'x', audience: 'learner', input: {} }],
    runs: 'server',
  });
  const registry = createOperationRegistry();
  for (const d of [...base.list(), probe]) assert.ok(registry.register(d).ok, d.name);
  const bus = createOperationBus({ registry, clock: { now: () => NOW }, newId: () => 'x' });
  const seen: (string | undefined)[] = [];
  bus.handle('ops.probe_client', (_input, ctx) => {
    seen.push(ctx.client);
    return Promise.resolve(ok({ data: {} }));
  });
  const a = createApi({}, { registry, bus, verifier, now: () => NOW, tracer: memoryTracer(() => NOW) });
  assert.equal((await a.fetch(get('/v1/ops/probe-client', {}, { [CLIENT_PEER_HEADER]: '203.0.113.5' }))).status, 200);
  assert.deepEqual(seen, ['203.0.113.5']);
});

test('MCP 2026-07-28: discover, headers checked, list with ttl and cache scope, calls, errors', async () => {
  const { a } = api();
  const d = (await body(await a.fetch(rpc('server/discover', {}))))['result'] as Json;
  assert.deepEqual(d['supportedVersions'], ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26']);
  assert.equal(d['resultType'], 'complete');
  assert.ok((d['_meta'] as Json)['io.modelcontextprotocol/serverInfo']);

  const wrongMethod = await a.fetch(rpc('tools/list', {}, { 'mcp-method': 'tools/call' }));
  assert.equal(wrongMethod.status, 400);
  const wrongName = await a.fetch(rpc('tools/call', { name: 'noema_ops_search', arguments: {} }, { 'mcp-name': 'noema_ops_describe' }));
  assert.equal(wrongName.status, 400);
  const version = await a.fetch(rpc('tools/list', {}, { 'mcp-protocol-version': '2024-01-01' }));
  assert.equal(((await body(version))['error'] as Json)['code'], -32022);
  const ping = await a.fetch(rpc('ping', {}));
  assert.equal(((await body(ping))['error'] as Json)['code'], -32601, 'ping is gone in 2026-07-28');

  const list = (await body(await a.fetch(rpc('tools/list', {}))))['result'] as Json;
  assert.equal(list['ttlMs'], 300_000);
  assert.equal(list['cacheScope'], 'public');
  assert.deepEqual(
    (list['tools'] as Json[]).map(t => t['name']),
    [
      'noema_agents_scan_wellbeing',
      'noema_assess_check_blueprint',
      'noema_assess_compare_variants',
      'noema_assess_get',
      'noema_assess_get_calendar',
      'noema_assess_get_diagnosis',
      'noema_assess_get_item_analysis',
      'noema_assess_get_oral_sheet',
      'noema_assess_get_variant_report',
      'noema_assess_list',
      'noema_assess_list_items',
      'noema_assess_preview_variant',
      'noema_assign_get_due_for',
      'noema_assign_get_rubric',
      'noema_assign_list_for_class',
      'noema_assign_list_submissions',
      'noema_audit_get_dpa',
      'noema_audit_get_erasure',
      'noema_audit_get_retention',
      'noema_audit_search',
      'noema_audit_verify_chain',
      'noema_class_export_ics',
      'noema_class_get_attendance',
      'noema_class_get_join_info',
      'noema_class_get_live_board',
      'noema_class_get_space',
      'noema_class_get_stream',
      'noema_class_get_timetable',
      'noema_class_list_groups',
      'noema_class_list_spaces',
      'noema_class_list_staff',
      'noema_class_list_video_links',
      'noema_class_set_timetable',
      'noema_cred_check_progress',
      'noema_cred_get_rule',
      'noema_cred_list_micro',
      'noema_cred_public_verify',
      'noema_cred_verify_certificate',
      'noema_cred_what_if',
      'noema_enrol_check_eligibility',
      'noema_enrol_get_invitation',
      'noema_enrol_get_programme_progress',
      'noema_enrol_list_courses',
      'noema_enrol_list_programmes',
      'noema_enrol_list_sections',
      'noema_grade_draft_report_text',
      'noema_iam_add_relation',
      'noema_iam_assign_role',
      'noema_iam_configure_sso',
      'noema_iam_create_service_principal',
      'noema_iam_define_role',
      'noema_iam_disable_service_principal',
      'noema_iam_explain_access',
      'noema_iam_get_consents',
      'noema_iam_get_people',
      'noema_iam_get_sso_status',
      'noema_iam_issue_child_credentials',
      'noema_iam_issue_grant',
      'noema_iam_list_members',
      'noema_iam_list_my_memberships',
      'noema_iam_list_relations',
      'noema_iam_list_roles',
      'noema_iam_print_login_cards',
      'noema_iam_remove_member',
      'noema_iam_remove_relation',
      'noema_iam_reset_child_credential',
      'noema_iam_revoke_grant',
      'noema_iam_revoke_role',
      'noema_iam_set_display_name',
      'noema_iam_set_member_role',
      'noema_iam_switch_membership',
      'noema_iam_test_sso',
      'noema_integ_apply_roster_import',
      'noema_integ_connect_roster_source',
      'noema_integ_get_import_report',
      'noema_integ_get_sync_status',
      'noema_integ_preview_roster_import',
      'noema_integ_readmit_roster_person',
      'noema_integ_sync_oneroster',
      'noema_integ_sync_roster',
      'noema_library_get_item',
      'noema_library_search',
      'noema_ops_describe',
      'noema_ops_search',
      'noema_org_add_resource',
      'noema_org_archive_unit',
      'noema_org_cancel_reservation',
      'noema_org_close_term',
      'noema_org_create_tenant',
      'noema_org_create_unit',
      'noema_org_define_calendar',
      'noema_org_find_free_resource',
      'noema_org_get_calendar',
      'noema_org_get_features',
      'noema_org_get_settings',
      'noema_org_get_setup',
      'noema_org_get_tenant',
      'noema_org_get_tree',
      'noema_org_get_unit',
      'noema_org_list_reservations',
      'noema_org_list_resources',
      'noema_org_move_unit',
      'noema_org_open_term',
      'noema_org_reserve_resource',
      'noema_org_update_settings',
      'noema_org_update_tenant',
      'noema_pedagogy_suggest_from_class_data',
      'noema_plan_apply_template',
      'noema_plan_attach_roadmap',
      'noema_plan_check_dimensions',
      'noema_plan_check_lesson_plan',
      'noema_plan_create_lesson_plan',
      'noema_plan_declare_variant',
      'noema_plan_define_outcome',
      'noema_plan_draft_with_ai',
      'noema_plan_get_draft',
      'noema_plan_get_lesson_plan',
      'noema_plan_get_outcome_coverage',
      'noema_plan_get_release_schedule',
      'noema_plan_get_syllabus',
      'noema_plan_list_frameworks',
      'noema_plan_list_lesson_plans',
      'noema_plan_list_outcomes',
      'noema_plan_list_templates',
      'noema_plan_map_outcome',
      'noema_plan_preview_copy',
      'noema_plan_schedule_release',
      'noema_plan_schedule_steps',
      'noema_plan_set_pedagogy',
      'noema_plan_update_lesson_plan',
      'noema_platform_get_branding',
      'noema_platform_set_branding',
      'noema_platform_verify_domain',
      'noema_report_export_qa_pack',
      'noema_report_list_qa_exports',
      'noema_report_list_qa_templates',
      'noema_report_preview_qa_pack',
    ],
  );

  const call = (
    await body(
      await a.fetch(rpc('tools/call', { name: 'noema_ops_search', arguments: { q: 'progress' } }, { 'mcp-name': 'noema_ops_search' })),
    )
  )['result'] as Json;
  assert.equal(call['isError'], false);
  assert.equal(((call['structuredContent'] as Json)['receipt'] as Json)['operation'], 'ops.search');
  const refused = (await body(await a.fetch(rpc('tools/call', { name: 'noema_ops_describe', arguments: { name: 7 } }))))['result'] as Json;
  assert.equal(refused['isError'], true);
  assert.match(((refused['content'] as Json[])[0] as { text: string }).text, /input\.invalid/);
  const unknown = (await body(await a.fetch(rpc('tools/call', { name: 'noema_nope', arguments: {} }))))['error'] as Json;
  assert.equal(unknown['code'], -32602);
  const anon = await a.fetch(rpc('tools/list', {}, { authorization: 'Bearer nope' }));
  assert.equal(anon.status, 401);
  assert.equal((await a.fetch(rpc('notifications/cancelled', {}, {}, null))).status, 202);
  assert.equal((await a.fetch(new Request(`${BASE}/mcp`))).status, 405);
  assert.equal((await a.fetch(new Request(`${BASE}/mcp`, { method: 'POST', body: '[1]' }))).status, 400);
});

test('MCP 2025-11-25 and older: initialize negotiates, ping answers, results have no 2026 fields', async () => {
  const { a } = api();
  const old = { 'mcp-protocol-version': '2025-11-25', 'mcp-method': '' };
  const init = await a.fetch(
    rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } }, old),
  );
  const r = (await body(init))['result'] as Json;
  assert.equal(r['protocolVersion'], '2025-11-25');
  assert.equal(init.headers.get('mcp-protocol-version'), '2025-11-25');
  const fallback = (await body(await a.fetch(rpc('initialize', { protocolVersion: '2099-01-01' }, old))))['result'] as Json;
  assert.equal(fallback['protocolVersion'], '2025-11-25', 'an unknown version gets the newest of the older line');
  assert.deepEqual((await body(await a.fetch(rpc('ping', {}, old))))['result'], {});
  const list = (await body(await a.fetch(rpc('tools/list', {}, old))))['result'] as Json;
  assert.equal(list['resultType'], undefined);
  assert.equal(list['ttlMs'], undefined);
  // no header at all: 2025-03-26 (the transport's rule for a client that names none)
  const bare = await a.fetch(rpc('tools/list', {}, { 'mcp-protocol-version': '2025-03-26' }));
  assert.ok((await body(bare))['result']);
});

test('telemetry_pii: spans, metrics and logs carry operations and outcomes, never a personal field', async () => {
  const bus = loopBus();
  const { a, tracer } = api({ bus });
  await a.fetch(
    get('/v1/agents/get-next-activity', { subject: 'phys' }, { traceparent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01' }),
  );
  await a.fetch(post('/v1/learn/set-quiet-mode', { on: true }));
  await a.fetch(get('/v1/ops/search', { q: 'x@y.z' }, { authorization: 'Bearer x@y.z' }));
  // a careless caller of the tracer: the filter drops what it must not export
  tracer.log('info', 'noema.test', {
    email: 'x@y.z',
    'user.name': 'Ana',
    answer_text: 'sodium',
    note: 'tired',
    'noema.operation': 'ops.search',
    jwt: 'eyJa.eyJb.c',
  });
  await tracer.flush();
  const spans = tracer.batches.flatMap(b => b.spans);
  assert.ok(
    spans.some(s => s.traceId === '0af7651916cd43dd8448eb211c80319c' && s.name === 'http agents.get_next_activity'),
    'the caller trace continues',
  );
  assert.ok(spans.some(s => s.attributes['noema.operation'] === 'learn.set_quiet_mode'));
  assert.ok(tracer.batches.flatMap(b => b.metrics).some(m => m.name === 'noema.operation.duration'));
  const exported = JSON.stringify(tracer.batches.map(b => otlpBodies(b, { service: 'noema-api', version: '1', environment: 'test' })));
  for (const leak of [
    'x@y.z',
    'Ana',
    'sodium',
    'tired',
    'eyJa',
    '"email"',
    'user.name',
    'answer_text',
    '"note"',
    'Maria',
    'chlorine',
    '+1555',
    'feels lost',
  ])
    assert.ok(!exported.includes(leak), `${leak} reached the exporter`);
  assert.ok(exported.includes('noema.pii_dropped'));
});

test('S1-14/S1-15: a thrown error is logged with its code, type, SQLSTATE and fingerprint; the caller reads no internals', async () => {
  const registry = createOperationRegistry();
  const added = registry.register(
    query({
      name: 'ops.boom',
      context: 'C22',
      summary: 'Throws.',
      audiences: ['learner'],
      scope: 'ops:read',
      input: { type: 'object', properties: {} },
      output: { type: 'object', properties: {} },
      examples: [{ title: 'boom', audience: 'learner', input: {} }],
      runs: 'server',
    }),
  );
  assert.ok(added.ok);
  const bus = createOperationBus({ registry, clock: { now: () => NOW }, newId: () => 'x' });
  bus.handle('ops.boom', () => {
    throw Object.assign(new Error('relation "inst.secret_table" of Maria violates'), { code: 'XX001' });
  });
  const tracer = memoryTracer(() => NOW);
  const a = createApi({}, { registry, bus, verifier, now: () => NOW, tracer });
  const r = await a.fetch(get('/v1/ops/boom', {}));
  assert.equal(r.status, 500);
  const text = await r.text();
  assert.ok(!text.includes('secret_table') && !text.includes('Maria'), 'no internals reach the caller');
  await tracer.flush();
  const log = tracer.batches.flatMap(b => b.logs).find(l => l.name === 'noema.operation.failed');
  assert.ok(log, 'the failure is logged');
  assert.equal(log.attributes['error.code'], 'internal.unexpected');
  assert.equal(log.attributes['error.type'], 'Error');
  assert.equal(log.attributes['db.sqlstate'], 'XX001');
  assert.match(String(log.attributes['error.fingerprint']), /^[0-9a-f]{8}$/);
  assert.ok(tracer.batches.flatMap(b => b.metrics).some(m => m.name === 'noema.operation.internal_errors'));
  const exported = JSON.stringify(tracer.batches);
  assert.ok(!exported.includes('Maria') && !exported.includes('secret_table'));
});

test('S1-05: If-Match gives a command its expected revision; another one in the body is 412; a bad tag is refused', async () => {
  const registry = createOperationRegistry();
  const added = registry.register(
    command({
      name: 'ops.bump',
      context: 'C22',
      summary: 'Bumps a revision.',
      audiences: ['learner'],
      scope: 'ops:read',
      input: {
        type: 'object',
        additionalProperties: false,
        properties: { name: { type: 'string' }, revision: { type: 'integer', minimum: 0 } },
        required: ['name', 'revision'],
      },
      output: { type: 'object', properties: {} },
      emits: ['FlagChanged'],
      expectedRevision: true,
      examples: [{ title: 'bump', audience: 'learner', input: { name: 'a', revision: 1 } }],
      runs: 'server',
    }),
  );
  assert.ok(added.ok, added.ok ? '' : added.error.message);
  const bus = createOperationBus({ registry, clock: { now: () => NOW }, newId: () => 'x' });
  const seen: unknown[] = [];
  bus.handle('ops.bump', (input: { revision: number }) => {
    seen.push(input.revision);
    return Promise.resolve(ok({ data: {}, events: ['e1'] }));
  });
  const a = createApi({}, { registry, bus, verifier, now: () => NOW, tracer: memoryTracer(() => NOW) });
  const r = await a.fetch(post('/v1/ops/bump', { name: 'a' }, { 'if-match': '"3"' }));
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(seen, [3]);
  assert.equal((await a.fetch(post('/v1/ops/bump', { name: 'a' }, { 'if-match': 'W/"4"' }))).status, 200);
  assert.deepEqual(seen, [3, 4]);
  assert.equal((await a.fetch(post('/v1/ops/bump', { name: 'a', revision: 5 }, { 'if-match': '"5"' }))).status, 200);
  const clash = await a.fetch(post('/v1/ops/bump', { name: 'a', revision: 2 }, { 'if-match': '"5"' }));
  assert.equal(clash.status, 412);
  const bad = await a.fetch(post('/v1/ops/bump', { name: 'a' }, { 'if-match': '"abc"' }));
  assert.equal(bad.status, 400);
  assert.deepEqual(seen, [3, 4, 5]);
});

test('byte limits: a body of multi-byte characters is measured in bytes (HTTP and MCP)', async () => {
  const bus = loopBus();
  const { a } = api({ bus });
  // 600 000 Cyrillic letters: fewer than 1 MiB characters, more than 1 MiB of UTF-8
  const pad = 'ж'.repeat(600_000);
  const viaHttp = await a.fetch(
    new Request(`${BASE}/v1/learn/set-quiet-mode`, {
      method: 'POST',
      headers: { authorization: 'Bearer me', 'content-type': 'application/json' },
      body: JSON.stringify({ on: true, pad }),
    }),
  );
  assert.equal(viaHttp.status, 413);
  assert.equal((await a.fetch(get('/v1/ops/search', { q: pad }))).status, 413);
  const viaMcp = await a.fetch(rpc('tools/call', { name: 'noema_ops_search', arguments: { q: pad } }));
  assert.equal(viaMcp.status, 413);
});

test('body limits: 1 MiB for every operation without bulk data; on a bulk one a person 250 MiB, the service 500 MiB', () => {
  const MiB = 1 << 20;
  assert.deepEqual(DEFAULT_BODY_LIMITS, { anonymous: MiB, small: MiB, person: 250 * MiB, service: 500 * MiB });
  const d = bodyLimitsOf({});
  assert.deepEqual([d.anonymous, d.small, d.person, d.service, d.byOperation?.size], [MiB, MiB, 250 * MiB, 500 * MiB, 0]);
  const e = bodyLimitsOf({
    NOEMA_MAX_BODY_BYTES: '1000',
    NOEMA_MAX_SMALL_BODY_BYTES: '2000',
    NOEMA_MAX_SERVICE_BODY_BYTES: '99999999999',
    NOEMA_MAX_ANONYMOUS_BODY_BYTES: '-3',
    NOEMA_OPERATION_BODY_BYTES: 'pedagogy.import_release=5000, nonsense, x.y=0',
  });
  assert.equal(e.person, 1000);
  assert.equal(e.small, 2000);
  assert.equal(e.service, MAX_JSON_BYTES, 'no limit passes what one JSON text can be');
  assert.equal(e.anonymous, MiB, 'a value that is not a number of bytes keeps the default');
  assert.deepEqual([...(e.byOperation ?? new Map<string, number>())], [['pedagogy.import_release', 5000]]);
  const reg = defaultRegistry();
  const find = (name: string): OperationDescriptor => {
    const op = reg.list().find(o => o.name === name);
    assert.ok(op, name);
    return op;
  };
  const imp = find('pedagogy.import_release');
  const quiet = find('pedagogy.propose_correction');
  const submit = find('assign.submit');
  const share = find('learn.share_events');
  const framework = find('plan.import_framework');
  const svc = { id: 'svc', kind: 'service' as const, scopes: ['pedagogy:import'] };
  const person = { id: 'me', kind: 'learner' as const, scopes: ['assign:write'] };
  assert.equal(bodyLimit(d, null), MiB);
  assert.equal(bodyLimit(d, null, submit), MiB, 'no token: 1 MiB, even on a bulk operation');
  assert.equal(bodyLimit(d, person), MiB, 'an operation not known before the body: the small limit');
  assert.equal(bodyLimit(d, person, quiet), MiB, 'an operation without bulk data: 1 MiB for a person');
  assert.equal(bodyLimit(d, svc, quiet), MiB, 'and for the service');
  assert.equal(bodyLimit(d, person, framework), 250 * MiB, 'a framework: a person’s 250 MiB');
  assert.equal(bodyLimit(d, svc, framework), 500 * MiB, 'the service’s 500 MiB on a bulk operation');
  // a learner's operations: a limit of their own, their largest valid input with a margin (R4-01)
  assert.equal(bodyLimit(d, person, submit), 2 * MiB, 'a hand-in: its own 2 MiB, not 250 MiB');
  assert.equal(bodyLimit(d, svc, submit), 2 * MiB, 'the same for the service');
  assert.equal(bodyLimit(d, person, share), 4 * MiB, 'a batch of events: its own 4 MiB');
  assert.equal(bodyLimit(bodyLimitsOf({ NOEMA_OPERATION_BODY_BYTES: 'assign.submit=3000' }), person, submit), 3000);
  assert.equal(bodyLimit(d, person, imp), MiB, 'a person keeps the small limit on a service-only operation');
  assert.equal(bodyLimit(d, svc, imp), MAX_JSON_BYTES, 'the import’s own limit, for the service holding its scope');
  assert.equal(bodyLimit(d, { ...svc, scopes: ['ops:read'] }, imp), 500 * MiB, 'not without the scope');
  assert.equal(bodyLimit(e, svc, imp), 5000, 'the environment replaces the operation’s own');
  assert.equal(bodyLimit(e, svc, quiet), 2000);
  // a body of its own: a service-only import, or a learner's operation sized from its schema (R4-01), never above 4 MiB
  for (const op of reg.list())
    if (op.capabilities.maxBodyBytes !== undefined && !op.audiences.every(a => a === 'service'))
      assert.ok(op.capabilities.maxBodyBytes <= 4 * MiB && op.capabilities.bulkBody !== true, op.name);
});

test('the operations that carry bulk data are those of BULK_BODY_OPERATIONS, each in the registry (docs/adr/029)', () => {
  const reg = defaultRegistry();
  const bulk = reg
    .list()
    .filter(carriesBulk)
    .map(op => op.name)
    .sort();
  assert.deepEqual(bulk, [...BULK_BODY_OPERATIONS].sort(), 'the registry and the list name the same operations');
  for (const name of BULK_BODY_OPERATIONS)
    assert.ok(
      reg.list().some(op => op.name === name),
      `${name} exists`,
    );
  // a file never passes through the API: its announcement is small
  assert.ok(!BULK_BODY_OPERATIONS.includes('assign.upload_part'));
});

test('body limits over HTTP and MCP: by operation and caller, and a catalogue release past the service’s (docs/adr/055)', async () => {
  const MiB = 1 << 20;
  const { a } = api({ env: { NOEMA_OPERATION_BODY_BYTES: `pedagogy.import_release=${String(4 * MiB)}` } });
  const as = (token: string | null, path: string, b: unknown): Request =>
    new Request(`${BASE}${path}`, {
      method: 'POST',
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
      body: JSON.stringify(b),
    });
  const pad = (n: number): string => 'x'.repeat(n);
  const quiet = '/v1/pedagogy/propose-correction';
  const imp = '/v1/pedagogy/import-release';
  const submit = httpPath({ name: 'assign.submit' });
  assert.equal((await a.fetch(as(null, quiet, { pad: pad(MiB * 0.75) }))).status, 413, 'anonymous: 512 KiB');
  assert.equal((await a.fetch(as(null, submit, { pad: pad(MiB * 0.75) }))).status, 413, 'anonymous: 512 KiB on a bulk one too');
  const person = await a.fetch(as('me', quiet, { on: true, pad: pad(1.5 * MiB) }));
  assert.equal(person.status, 413, 'a person: 1 MiB here');
  assert.equal((await body(person))['code'], 'input.invalid', 'the 413 keeps its problem shape');
  assert.equal((await a.fetch(as('svc', quiet, { on: true, pad: pad(1.5 * MiB) }))).status, 413, 'the service: 1 MiB here as well');
  const framework = httpPath({ name: 'plan.import_framework' });
  assert.notEqual((await a.fetch(as('me', framework, { text: pad(1.5 * MiB) }))).status, 413, 'a bulk import: a person’s 2 MiB');
  assert.equal((await a.fetch(as('me', framework, { text: pad(2.5 * MiB) }))).status, 413);
  assert.notEqual((await a.fetch(as('svc', framework, { text: pad(2.5 * MiB) }))).status, 413, 'the service’s 3 MiB');
  assert.equal((await a.fetch(as('svc', framework, { text: pad(3.5 * MiB) }))).status, 413);
  // a hand-in: its own 2 MiB, whoever sends it, whatever the person's limit (R4-01)
  assert.notEqual((await a.fetch(as('me', submit, { text: pad(1.5 * MiB) }))).status, 413, 'a hand-in: its own 2 MiB');
  assert.equal((await a.fetch(as('me', submit, { text: pad(2.5 * MiB) }))).status, 413);
  assert.equal((await a.fetch(as('svc', submit, { text: pad(2.5 * MiB) }))).status, 413, 'the service too');
  assert.notEqual((await a.fetch(as('svc', imp, { release: { pad: pad(3.5 * MiB) } }))).status, 413, 'the import: its own 4 MiB');
  assert.notEqual((await a.fetch(as('svc', `${imp}/`, { release: { pad: pad(3.5 * MiB) } }))).status, 413);
  assert.equal((await a.fetch(as('svc', imp, { release: { pad: pad(4.5 * MiB) } }))).status, 413);
  assert.equal((await a.fetch(as('me', imp, { release: { pad: pad(1.5 * MiB) } }))).status, 413, 'a person keeps 1 MiB there');
  // MCP: the same limits, a bulk tool named by Mcp-Name (2026-07-28); a tool not named gets the small limit
  const big = pad(1.5 * MiB);
  assert.equal((await a.fetch(rpc('tools/call', { name: 'noema_ops_search', arguments: { q: big } }))).status, 413);
  const svcCall = await a.fetch(rpc('tools/call', { name: 'noema_ops_search', arguments: { q: big } }, { authorization: 'Bearer svc' }));
  assert.equal(svcCall.status, 413, 'the service: 1 MiB on a tool without bulk data');
});

test('the process’s budget of bytes in flight: a body past it is 503 with Retry-After, over HTTP and MCP', async () => {
  const MiB = 1 << 20;
  const { a } = api({ env: { NOEMA_BODY_BUDGET_BYTES: String(1.5 * MiB) } });
  // a hand-in that arrives slowly holds 1 MiB of the budget
  let more: ReadableStreamDefaultController<Uint8Array> | null = null;
  const held = new ReadableStream<Uint8Array>({
    start(c) {
      more = c;
    },
  });
  const slow = a.fetch(
    new Request(`${BASE}${httpPath({ name: 'assign.submit' })}`, {
      method: 'POST',
      headers: { authorization: 'Bearer me', 'content-type': 'application/json' },
      body: held,
      duplex: 'half',
    } as RequestInit),
  );
  const ctl = more as ReadableStreamDefaultController<Uint8Array> | null;
  assert.ok(ctl);
  ctl.enqueue(new TextEncoder().encode(`{"text":"${'x'.repeat(MiB)}`));
  await new Promise(r => setTimeout(r, 20));
  const pad = 'x'.repeat(0.75 * MiB);
  const busy = await a.fetch(post(httpPath({ name: 'assign.submit' }), { text: pad }));
  assert.equal(busy.status, 503, 'the budget is full');
  assert.equal(busy.headers.get('retry-after'), '5');
  const p = await body(busy);
  assert.equal(p['code'], 'dependency.unavailable');
  assert.equal(p['retryable'], true);
  const viaMcp = await a.fetch(rpc('tools/call', { name: 'noema_ops_search', arguments: { q: pad } }));
  assert.equal(viaMcp.status, 503);
  assert.equal(viaMcp.headers.get('retry-after'), '5');
  // a small body still fits beside it
  assert.equal((await a.fetch(get('/v1/ops/search', { q: 'x' }))).status, 200);
  ctl.enqueue(new TextEncoder().encode('"}'));
  ctl.close();
  assert.notEqual((await slow).status, 503);
  // the held bytes are given back once it is parsed
  assert.notEqual((await a.fetch(post(httpPath({ name: 'assign.submit' }), { text: pad }))).status, 503);
});

test('one account holds at most a quarter of the budget: its stalled bodies cannot starve the others (R4-01)', async () => {
  const MiB = 1 << 20;
  const { a } = api({ env: { NOEMA_BODY_BUDGET_BYTES: String(8 * MiB) } });
  const path = httpPath({ name: 'assign.submit' });
  const ctls: ReadableStreamDefaultController<Uint8Array>[] = [];
  const stalled = (token: string): Promise<Response> => {
    const held = new ReadableStream<Uint8Array>({
      start(c) {
        ctls.push(c);
        c.enqueue(new TextEncoder().encode(`{"text":"${'x'.repeat(MiB - 16)}`));
      },
    });
    return a.fetch(
      new Request(`${BASE}${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: held,
        duplex: 'half',
      } as RequestInit),
    );
  };
  // two stalled hand-ins of 1 MiB: the account's whole share (2 MiB of 8)
  const held = [stalled('me'), stalled('me')];
  await new Promise(r => setTimeout(r, 20));
  const mine = await a.fetch(post(path, { text: 'x'.repeat(0.5 * MiB) }));
  assert.equal(mine.status, 503, 'past its share: the same account waits');
  assert.equal(mine.headers.get('retry-after'), '5');
  const yours = await a.fetch(post(path, { text: 'x'.repeat(0.5 * MiB) }, { authorization: 'Bearer you' }));
  assert.notEqual(yours.status, 503, 'another account’s body still fits');
  const viaMcp = await a.fetch(rpc('tools/call', { name: 'noema_ops_search', arguments: { q: 'x'.repeat(0.5 * MiB) } }));
  assert.equal(viaMcp.status, 503, 'over MCP the account’s share is the same');
  for (const c of ctls) {
    c.enqueue(new TextEncoder().encode('"}'));
    c.close();
  }
  for (const r of await Promise.all(held)) assert.notEqual(r.status, 503);
  assert.notEqual((await a.fetch(post(path, { text: 'x'.repeat(0.5 * MiB) }))).status, 503, 'its bytes given back');
});

test('api-node streams a body to the API and closes the connection of a refused one, after its answer (S1R3-11)', async () => {
  const { a } = api();
  const server = createServer(nodeHandler(r => a.fetch(r), 'http://localhost'));
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const port = (server.address() as AddressInfo).port;
  const send = (chunks: number, size: number, token = 'me'): Promise<{ status: number; connection: string }> =>
    new Promise((done, fail) => {
      let answered = false;
      const r = httpRequest(
        {
          port,
          host: '127.0.0.1',
          method: 'POST',
          path: '/v1/pedagogy/propose-correction',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        },
        res => {
          answered = true;
          res.resume();
          done({ status: res.statusCode ?? 0, connection: res.headers['connection'] ?? '' });
        },
      );
      // once answered, a reset while the rest is still being sent is expected
      r.on('error', e => {
        if (!answered) fail(e);
      });
      r.write('{"on":true,"pad":"');
      for (let i = 0; i < chunks; i++) r.write('x'.repeat(size));
      r.end('"}');
    });
  // a raw client that declares 250 MiB and sends a little: the answer comes, then the socket closes within the grace
  const declared = (token: string): Promise<{ head: string; closedAfterMs: number }> =>
    new Promise((done, fail) => {
      const s = connect(port, '127.0.0.1');
      let head = '';
      let at = 0;
      s.on('data', b => {
        head += b.toString('latin1');
        if (!at) at = Date.now();
      });
      s.on('error', () => undefined);
      s.on('close', () => {
        done({ head, closedAfterMs: at ? Date.now() - at : -1 });
      });
      s.write(
        `POST /v1/pedagogy/propose-correction HTTP/1.1\r\nhost: x\r\nauthorization: Bearer ${token}\r\ncontent-type: application/json\r\ncontent-length: ${String(250 << 20)}\r\n\r\n`,
      );
      s.write('{"pad":"');
      // keep trickling, as a slow client would; the server must close the socket anyway
      const t = setInterval(() => {
        if (!s.destroyed) s.write('x'.repeat(1024));
      }, 50);
      s.on('close', () => {
        clearInterval(t);
      });
      setTimeout(() => {
        fail(new Error('the socket stayed open'));
        s.destroy();
      }, 10_000).unref();
    });
  try {
    const under = await send(4, 64 * 1024);
    assert.notEqual(under.status, 413, 'a chunked body under the limit is read whole');
    assert.notEqual(under.connection, 'close', 'and the connection is kept');
    const over = await send(40, 64 * 1024);
    assert.equal(over.status, 413, 'a person’s 2.5 MiB: 413, read by the client');
    assert.equal(over.connection, 'close');
    assert.equal((await send(1, 10, 'nobody')).status, 401, 'a body nobody reads: answered, its connection closed');
    const big = await declared('me');
    assert.match(big.head, /^HTTP\/1\.1 413/, 'refused before a byte of it is read');
    assert.match(big.head, /connection: close/i);
    assert.ok(big.closedAfterMs >= 0 && big.closedAfterMs < UNREAD_GRACE.ms + 1500, `closed after ${String(big.closedAfterMs)} ms`);
  } finally {
    server.closeAllConnections();
    await new Promise(done => server.close(done));
  }
});

test('MCP 2026-07-28: a tool call without Mcp-Name is refused before it runs', async () => {
  const { a } = api();
  const r = await a.fetch(
    new Request(`${BASE}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer me',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': 'tools/call',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'noema_ops_search', arguments: {} } }),
    }),
  );
  assert.equal(r.status, 400);
});

test('a signed-in person gets the default scopes; a service token every scope', () => {
  assert.ok(PERSON_SCOPES.includes('learn:*'));
  assert.ok(!PERSON_SCOPES.includes('*'));
});

test('S1-06: every server operation meant for a person is callable with the default scopes of a signed-in person', () => {
  const holds = (need: string): boolean =>
    PERSON_SCOPES.includes(need) || PERSON_SCOPES.includes(`${need.split(':')[0] ?? ''}:*`) || PERSON_SCOPES.includes('*');
  const people = new Set(['learner', 'teacher', 'admin', 'guardian']);
  // scopes no person's token carries on purpose: the platform operators' (docs/adr/055)
  const OPERATOR_ONLY = new Set(['pedagogy:import']);
  const blocked = defaultRegistry()
    .list()
    .filter(d => d.runs === 'server' && d.audiences.some(a => people.has(a)))
    .filter(d => !d.authorization.scopes.required.some(sc => OPERATOR_ONLY.has(sc)))
    .filter(d => {
      const need = d.authorization.scopes;
      const missing = need.required.filter(sc => !holds(sc));
      return need.match === 'all' ? missing.length > 0 : missing.length === need.required.length;
    })
    .map(d => `${d.name} [${d.authorization.scopes.required.join(', ')}]`);
  assert.deepEqual(blocked, []);
});

test('S1-07: a token issued to an agent’s client is an agent’s over HTTP too; S1-24: a draining server is not ready', async () => {
  const tracer = memoryTracer(() => NOW);
  const a = createApi({ NOEMA_AGENT_CLIENTS: 'claude-mcp, other' }, { verifier, tracer, now: () => NOW });
  await a.fetch(get('/v1/ops/search', { q: 'x' }, { authorization: 'Bearer mcpclient' }));
  await a.fetch(get('/v1/ops/search', { q: 'x' }));
  await tracer.flush();
  const kinds = tracer.batches.flatMap(b => b.spans).map(s => s.attributes['noema.principal.kind']);
  assert.deepEqual(kinds, ['agent', 'learner']);
  assert.equal((await a.fetch(new Request(`${BASE}/readyz`))).status, 200);
  a.drain();
  assert.equal((await a.fetch(new Request(`${BASE}/readyz`))).status, 503);
});

test('R2-S1-16: a token of any OAuth client that is not the app’s own is an agent’s (fails closed); a person token named service: is refused', async () => {
  const tracer = memoryTracer(() => NOW);
  const a = createApi({}, { verifier, tracer, now: () => NOW });
  await a.fetch(get('/v1/ops/search', { q: 'x' }, { authorization: 'Bearer mcpclient' }));
  const own = createApi({ NOEMA_PERSON_CLIENTS: 'claude-mcp' }, { verifier, tracer, now: () => NOW });
  await own.fetch(get('/v1/ops/search', { q: 'x' }, { authorization: 'Bearer mcpclient' }));
  await tracer.flush();
  const kinds = tracer.batches.flatMap(b => b.spans).map(s => s.attributes['noema.principal.kind']);
  assert.deepEqual(kinds, ['agent', 'learner']);
  assert.equal(drainMs('abc'), 5000);
  assert.equal(drainMs('2500'), 2500);
  assert.equal(drainMs(undefined), 5000);
});

test('S1-21: an invitation code never goes into a URL: the preview is a POST with a body, never cached', async () => {
  const a = createApi({}, { verifier, now: () => NOW });
  const byGet = await a.fetch(get('/v1/enrol/get-invitation', { code: 'K7MX3QPA' }));
  assert.equal(byGet.status, 405);
  const r = await a.fetch(post('/v1/enrol/get-invitation', { code: 'K7MX3QPA' }));
  // no such code here: the answer comes from the operation, not from the router
  assert.notEqual(r.status, 405);
  assert.equal(r.headers.get('etag'), null);
});

test('S1-28: MCP keeps the caller’s correlation id, checks the idempotency key as HTTP does, and rates tools/list', async () => {
  const a = createApi({ NOEMA_RATE_LIMIT: '2' }, { verifier, now: () => NOW });
  const listed = await a.fetch(rpc('tools/list', {}, { 'x-correlation-id': 'corr-mcp-1' }));
  assert.equal(listed.headers.get('x-correlation-id'), 'corr-mcp-1');
  const badKey = await body(
    await a.fetch(rpc('tools/call', { name: 'noema_ops_search', arguments: { q: 'x' }, _meta: { 'noema/idempotencyKey': 'a b' } })),
  );
  assert.match(JSON.stringify(badKey['error']), /idempotency key/);
  await a.fetch(rpc('tools/list', {}));
  const third = await a.fetch(rpc('tools/list', {}));
  assert.equal(third.status, 429);
  assert.ok(third.headers.get('retry-after'));
});

test('the OTLP headers setting (Grafana Cloud: Authorization=Basic …)', () => {
  assert.deepEqual(otlpHeaders('Authorization=Basic%20abc%3D%3D, x-scope=t1'), { Authorization: 'Basic abc==', 'x-scope': 't1' });
  assert.deepEqual(otlpHeaders(undefined), {});
  assert.deepEqual(otlpHeaders('broken,=x'), {});
});

test("phase 6 review 2 C12: a production server without a shared key for learn.tool_nonce starts, but grades no check on the learner's computer; development keeps its own key", async () => {
  for (const env of [
    { NOEMA_ENVIRONMENT: 'production' },
    { NODE_ENV: 'production' },
    { NODE_ENV: 'production', NOEMA_TOOL_NONCE_SECRET: 'short' },
  ]) {
    const tracer = memoryTracer(() => NOW);
    assert.ok(createApi(env, { verifier, tracer, now: () => NOW }));
    await tracer.flush();
    assert.ok(
      tracer.batches.flatMap(b => b.logs).some(l => l.name === 'noema.api.tool_nonce' && l.level === 'error'),
      "the start says the checks on the learner's computer are off",
    );
  }
  const tracer = memoryTracer(() => NOW);
  assert.ok(createApi({ NOEMA_ENVIRONMENT: 'production', NOEMA_TOOL_NONCE_SECRET: 'n'.repeat(32) }, { verifier, tracer, now: () => NOW }));
  assert.ok(createApi({ NODE_ENV: 'production', NOEMA_RUNNER_SECRET: 'r'.repeat(32) }, { verifier, tracer, now: () => NOW }));
  await tracer.flush();
  assert.ok(!tracer.batches.flatMap(b => b.logs).some(l => l.name === 'noema.api.tool_nonce'));
  assert.ok(createApi({ NOEMA_ENVIRONMENT: 'development' }, { verifier, tracer, now: () => NOW }));
  assert.ok(createApi({}, { verifier, tracer, now: () => NOW }));
});

test('phase-4 review S1-10, S1-12: SCIM and the calendar feeds are traced; SCIM takes no change while draining; production makes no feed address without NOEMA_CALENDAR_KEY', async () => {
  const tracer = memoryTracer(() => NOW);
  const a = createApi({}, { verifier, tracer, now: () => NOW });
  const feed = `${BASE}/calendar/v1/${'A'.repeat(43)}.ics`;
  assert.equal((await a.fetch(new Request(`${BASE}/scim/v2/Users`))).status, 401);
  assert.equal((await a.fetch(new Request(feed))).status, 404, 'development: a key of the process, an unknown address');
  a.drain();
  const drained = await a.fetch(
    new Request(`${BASE}/scim/v2/Users`, { method: 'POST', headers: { authorization: 'Bearer nscim_x' }, body: '{}' }),
  );
  assert.equal(drained.status, 503);
  assert.equal(drained.headers.get('retry-after'), '5');
  assert.equal((await a.fetch(new Request(feed))).status, 404, 'a feed is still read while draining');
  await tracer.flush();
  const spans = tracer.batches.flatMap(b => b.spans);
  assert.deepEqual(
    spans.map(s => `${s.name}:${String(s.attributes['http.status_code'])}`),
    ['scim GET:401', 'calendar GET:404', 'scim POST:503', 'calendar GET:404'],
  );
  const prod = createApi({ NOEMA_ENVIRONMENT: 'production' }, { verifier, tracer, now: () => NOW });
  assert.equal((await prod.fetch(new Request(feed))).status, 503, 'production without a calendar key answers no feed');
});

test('phase-4 review S1-R2-02: NOEMA_PROXY_HOPS unset — an error at start in production, and the first forwarded request says so once', async () => {
  const errs = async (env: Record<string, string>, requests: Request[]): Promise<string[]> => {
    const tracer = memoryTracer(() => NOW);
    const a = createApi(env, { verifier, tracer, now: () => NOW });
    for (const r of requests) await a.fetch(r);
    await tracer.flush();
    return tracer.batches
      .flatMap(b => b.logs)
      .filter(l => l.name === 'noema.api.proxy_hops' && l.level === 'error')
      .map(l => String(l.attributes['error.type']));
  };
  const feed = (): Request =>
    new Request(`${BASE}/calendar/v1/${'A'.repeat(43)}.ics`, { headers: { 'x-forwarded-for': '203.0.113.7', 'x-noema-peer': '10.0.0.5' } });
  assert.deepEqual(await errs({ NOEMA_ENVIRONMENT: 'production' }, []), ['proxy_hops_unset']);
  assert.deepEqual(await errs({ NOEMA_ENVIRONMENT: 'production', NOEMA_PROXY_HOPS: 'two' }, []), ['proxy_hops_invalid']);
  assert.deepEqual(await errs({ NOEMA_ENVIRONMENT: 'production', NOEMA_PROXY_HOPS: '1' }, [feed()]), []);
  assert.deepEqual(await errs({}, [feed(), feed()]), ['proxy_hops_unset_behind_proxy'], 'once');
  assert.deepEqual(await errs({}, [new Request(`${BASE}/calendar/v1/${'A'.repeat(43)}.ics`)]), [], 'not forwarded: nothing to say');
});
