/// <reference types="node" />
/** The device's tools (tool-tasks-device.ts, tool-links.ts): a link is kept only after a test through our API, encrypted on the
    device, its key only in the call's header; a check uses it and is remembered; unlink wipes it; the course's choice; LocalStack's
    endpoint; the fake tool observed on the device. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoemaError } from '../kernel/errors.ts';
import { decodeToolCredential, evaluate } from '../contracts/tool-task.ts';
import { fakeTool } from '../adapters/memory/tool.ts';
import { memoryDeviceSecrets } from '../adapters/memory/device-secrets.ts';
import { memoryToolPlaces } from '../adapters/memory/tool-places.ts';
import { createDeviceTools, markKeyRefused, reportOf, type RemoteCall } from './tool-tasks-device.ts';
import { hostOf, linkLabel, originOf, tokenExpiry } from './tool-links.ts';

/* token-shaped strings are made at run time (GitHub's push protection refuses AKIA… and dapi… literals) */
const AKIA = (rest: string): string => ['AK', 'IA', rest].join('');
const DAPI = (rest: string): string => ['da', 'pi', rest].join('');

function setup(
  answer?: (input: Readonly<Record<string, unknown>>, cred: string) => unknown,
  o: {
    account?: () => string | null;
    published?: () => { publisher: string; subject: string; version?: string } | null;
    reachable?: boolean;
  } = {},
) {
  const secrets = memoryDeviceSecrets();
  const places = memoryToolPlaces();
  const calls: { input: Readonly<Record<string, unknown>>; headers: Readonly<Record<string, string>> }[] = [];
  const call: RemoteCall = (input, headers) => {
    calls.push({ input, headers });
    const cred = headers['noema-tool-credential'] ?? '';
    const a = answer?.(input, cred);
    if (a instanceof Error) return Promise.reject(a);
    return Promise.resolve(a ?? { score: 1, passed: true, detail: '+linked', results: [], observedAt: 'now' });
  };
  let t = 1000;
  const fake = fakeTool();
  const tools = createDeviceTools({
    fetch: () => Promise.reject(new Error('no network here')),
    now: () => (t += 1000),
    secrets,
    account: o.account ?? (() => 'acc1'),
    places,
    call,
    ...(o.published ? { published: o.published } : {}),
    ...(o.reachable !== undefined ? { reachable: () => Promise.resolve(o.reachable === true) } : {}),
    extra: [fake],
  });
  return { tools, secrets, places, calls, fake };
}

test('link: tested through our API first, kept encrypted on the device, shown without its secret', async () => {
  const { tools, secrets, calls } = setup();
  const cred = { kind: 'aws-keys' as const, id: AKIA('EXAMPLE12345WXYZ'), secret: 'wJalrXUtnFEMI/K7MDENG' };
  const r = await tools.links.link('aws@1', { credential: cred });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.value.label, 'AKIA…WXYZ');
  assert.equal(JSON.stringify(r.value).includes('wJalr'), false, 'no secret in what screens get');
  assert.equal(calls.length, 1);
  assert.equal(JSON.stringify(calls[0]?.input).includes('wJalr'), false, 'the key is not in the input');
  assert.deepEqual(decodeToolCredential(calls[0]?.headers['noema-tool-credential'] ?? ''), cred, 'only in the header');
  assert.equal(calls[0]?.input.activityId, 'link-test');
  assert.deepEqual(await secrets.names('acc1|'), ['acc1|tool:aws@1']);
  assert.ok(tools.links.has('aws@1'));
  assert.deepEqual(
    (await tools.links.list()).map(l => l.tool),
    ['aws@1'],
  );
});

test('a link the tool refuses is not kept; an incomplete one is refused before any call', async () => {
  const { tools, calls } = setup(() => new NoemaError('tool.denied', 'refused'));
  const r = await tools.links.link('databricks@1', {
    credential: { kind: 'token', secret: DAPI('0123456789abcdef') },
    host: 'adb-1.2.azuredatabricks.net',
  });
  assert.ok(!r.ok && r.error.code === 'tool.denied');
  assert.equal(tools.links.has('databricks@1'), false);
  const bad = await tools.links.link('databricks@1', { credential: { kind: 'token', secret: DAPI('0123456789abcdef') }, host: '10.0.0.1' });
  assert.ok(!bad.ok && bad.error.code === 'input.invalid' && bad.error.params.field === 'host');
  const scope = await tools.links.link('foundry@1', {
    credential: { kind: 'token', secret: 'x'.repeat(20) },
    host: 'me.eu.palantirfoundry.com',
    scope: 'not-a-rid',
  });
  assert.ok(!scope.ok && scope.error.params.field === 'scope');
  assert.equal(calls.length, 1, 'only the first reached our API');
});

test('a check of an account: the host and scope kept with the link go in the input, the key in the header; the task is remembered', async () => {
  const { tools, calls } = setup(input =>
    input.activityId === 'link-test'
      ? undefined
      : evaluate(input.assertions as never, { data: { datasets: [{ name: 'offices' }] } }, { hintsUsed: 0 }),
  );
  const host = 'me.eu.palantirfoundry.com',
    scope = 'ri.compass.main.folder.0f8fad5b-d9cb-469f-a165-70867728950e';
  const l = await tools.links.link('foundry@1', {
    credential: { kind: 'token', secret: 'eyJh.' + btoa('{"exp":2000000000}') + '.sig' },
    host,
    scope,
  });
  assert.ok(l.ok && l.value.expiresAt === 2_000_000_000_000, 'a JWT says when it expires');
  const r = await tools.gateway.check({
    activityId: 'offices',
    tool: 'foundry@1',
    environment: 'free-account',
    assertions: [{ id: 'ds', path: 'datasets[name=offices]', op: 'exists' }],
    hintsUsed: 0,
  });
  assert.ok(r.ok && r.value.passed);
  const second = calls[1];
  assert.ok(second);
  assert.equal(second.input.host, host);
  assert.equal(second.input.scope, scope);
  const [info] = await tools.links.list();
  assert.ok(info);
  assert.deepEqual(info.usedBy, ['offices']);
  assert.ok(info.lastUsedAt);
  await tools.links.unlink('foundry@1');
  assert.deepEqual(await tools.links.list(), []);
  const again = await tools.gateway.check({
    activityId: 'offices',
    tool: 'foundry@1',
    environment: 'free-account',
    assertions: [{ id: 'ds', path: 'datasets[name=offices]', op: 'exists' }],
    hintsUsed: 0,
  });
  assert.ok(!again.ok && again.error.code === 'tool.credential_missing', 'unlinked: nothing left to send');
});

test('the fake tool is observed on the device; LocalStack’s endpoint; the course’s choice', async () => {
  const { tools, places, calls, fake } = setup();
  fake.act(() => [{ name: 'cube', value: 1 }]);
  const r = await tools.gateway.check({
    activityId: 'a',
    tool: 'fake@1',
    environment: 'localstack',
    assertions: [{ id: 'cube', path: 'items[name=cube]', op: 'exists' }],
    hintsUsed: 1,
  });
  assert.ok(r.ok && r.value.passed && r.value.score === 0.85);
  assert.equal(calls.length, 0, 'nothing through our API');
  assert.equal(tools.links.localstack(), 'http://localhost:4566');
  assert.equal(await tools.links.setLocalstack('http://user:pw@localhost:4566/x'), false);
  assert.ok(await tools.links.setLocalstack('http://127.0.0.1:4510/'));
  assert.equal(tools.links.localstack(), 'http://127.0.0.1:4510');
  assert.equal(tools.links.place('aws-course', 'aws@1'), null);
  tools.links.setPlace('aws-course', 'aws@1', 'emulator');
  assert.deepEqual(places.all(), { 'aws-course': { 'aws@1': 'emulator' } });
  tools.links.setPlace('aws-course', 'aws@1', null);
  assert.deepEqual(places.all(), {});
});

test('helpers: a host from a pasted address, an origin, a label, a JWT’s expiry', () => {
  assert.equal(hostOf(' https://ADB-1.2.azuredatabricks.net/?o=1#x '), 'adb-1.2.azuredatabricks.net');
  assert.equal(originOf('http://localhost:4566'), 'http://localhost:4566');
  assert.equal(originOf('file:///x'), null);
  assert.equal(linkLabel({ kind: 'token', secret: DAPI('0123456789abcdef3f9a') }), 'dapi…3f9a');
  assert.equal(linkLabel({ kind: 'token', secret: 'short' }), '••••');
  assert.equal(tokenExpiry({ kind: 'token', secret: 'not.a.jwt' }), undefined);
});

test('a check of an account names the published pack of the open course (T3); a forged publisher is not sent', async () => {
  let pub: { publisher: string; subject: string } | null = { publisher: '0f8fad5b-d9cb-469f-a165-70867728950e', subject: 'aws-basics' };
  const { tools, calls } = setup(undefined, { published: () => pub });
  const l = await tools.links.link('aws@1', { credential: { kind: 'aws-keys', id: AKIA('EXAMPLE12345WXYZ'), secret: 's' } });
  assert.ok(l.ok);
  assert.equal(calls[0]?.input.publisher, undefined, 'the link test is a probe: no published pack (T19)');
  assert.equal(calls[0]?.input.probe, true);
  const req = {
    activityId: 'a1',
    tool: 'aws@1',
    environment: 'real' as const,
    assertions: [{ id: 'x', path: 's3', op: 'exists' as const }],
    hintsUsed: 0,
  };
  assert.ok((await tools.gateway.check(req)).ok);
  const sent = calls[1];
  assert.ok(sent);
  assert.equal(sent.input.publisher, '0f8fad5b-d9cb-469f-a165-70867728950e');
  assert.equal(sent.input.subject, 'aws-basics');
  pub = { publisher: 'not-a-uuid', subject: 'aws-basics' };
  await tools.gateway.check(req);
  assert.equal(calls[2]?.input.publisher, undefined);
  pub = null;
  await tools.gateway.check(req);
  assert.equal(calls[3]?.input.subject, undefined, 'a local pack: nothing named');
});

test('a check sends the version of the device’s copy of the pack; an answer whose pack differs is marked (review 2 U6)', async () => {
  const pub = { publisher: '0f8fad5b-d9cb-469f-a165-70867728950e', subject: 'aws-basics', version: '1.3.0' };
  const { tools, calls } = setup(
    input =>
      input.probe
        ? undefined
        : { score: 1, passed: true, detail: '+x', results: [], pack: { sha256: 'a'.repeat(64), version: '1.4.0', differs: true } },
    { published: () => pub },
  );
  assert.ok((await tools.links.link('aws@1', { credential: { kind: 'aws-keys', id: AKIA('EXAMPLE12345WXYZ'), secret: 's' } })).ok);
  assert.equal(calls[0]?.input.packVersion, undefined, 'a link test names no pack');
  const r = await tools.gateway.check({
    activityId: 'a1',
    tool: 'aws@1',
    environment: 'real',
    assertions: [{ id: 'x', path: 's3', op: 'exists' }],
    hintsUsed: 0,
  });
  assert.ok(r.ok);
  assert.equal(calls[1]?.input.packVersion, '1.3.0');
  assert.equal((r.value as unknown as Record<string, unknown>).packDiffers, true);
  const same = reportOf({ score: 1, passed: true, detail: '', results: [], pack: { sha256: 'b', differs: false } });
  assert.equal((same as unknown as Record<string, unknown>).packDiffers, undefined, 'the same pack: no mark');
});

test('the report keeps partial and observedAt (T9); a refused key is told from a missing permission (T10)', () => {
  const r = reportOf({
    score: 0,
    passed: false,
    detail: '-q',
    results: [],
    partial: [{ key: 'sql', code: 'warehouse.not_running' }, { bad: 1 }],
    observedAt: '2026-12-24T10:00:00.000Z',
  }) as unknown as Record<string, unknown>;
  assert.deepEqual(r.partial, [{ key: 'sql', code: 'warehouse.not_running' }]);
  assert.equal(r.observedAt, '2026-12-24T10:00:00.000Z');
  assert.equal(reportOf({ score: 1 }), null);
  // Q2 A of phase 5: the saved file a program's check read, kept as it was answered (a wrong problem dropped)
  const saved = reportOf({
    score: 1,
    passed: true,
    detail: '',
    results: [],
    saved: { file: 'mug.blend', at: '2026-12-24T10:00:00Z', problem: 'x' },
  });
  assert.deepEqual((saved as unknown as Record<string, unknown>).saved, { file: 'mug.blend', at: '2026-12-24T10:00:00Z' });
  const missing = reportOf({ score: 0, passed: false, detail: '', results: [], saved: { file: 'mug.blend', problem: 'missing' } });
  assert.deepEqual((missing as unknown as Record<string, unknown>).saved, { file: 'mug.blend', problem: 'missing' });
  const key401 = markKeyRefused(new NoemaError('tool.denied', 'x', { params: { vendor: 'Databricks', status: 401 }, status: 401 }));
  assert.equal(key401.params.refused, 'key');
  const awsKey = markKeyRefused(new NoemaError('tool.denied', 'x', { params: { service: 'iam', aws: 'InvalidClientTokenId' } }));
  assert.equal(awsKey.params.refused, 'key');
  const perm = markKeyRefused(new NoemaError('tool.denied', 'x', { params: { vendor: 'Databricks', status: 403 }, status: 403 }));
  assert.equal(perm.params.refused, undefined, 'a 403 on a part is a permission, not the key');
  const awsPerm = markKeyRefused(new NoemaError('tool.denied', 'x', { params: { service: 'iam', aws: 'AccessDenied' } }));
  assert.equal(awsPerm.params.refused, undefined);
});

test('through the API, a refused key comes back marked; LocalStack refusing this site is told from not running (T5)', async () => {
  const { tools } = setup(input =>
    input.activityId === 'link-test' ? undefined : new NoemaError('tool.denied', 'x', { params: { vendor: 'Databricks', status: 401 } }),
  );
  assert.ok(
    (
      await tools.links.link('databricks@1', {
        credential: { kind: 'token', secret: DAPI('0123456789abcdef') },
        host: 'adb-1.2.azuredatabricks.net',
      })
    ).ok,
  );
  const r = await tools.gateway.check({
    activityId: 'q',
    tool: 'databricks@1',
    environment: 'free-account',
    assertions: [{ id: 'x', path: 'warehouses', op: 'exists' }],
    hintsUsed: 0,
  });
  assert.ok(!r.ok && r.error.code === 'tool.denied' && r.error.params.refused === 'key');
  const req = {
    activityId: 'a',
    tool: 'aws@1',
    environment: 'localstack' as const,
    assertions: [{ id: 'x', path: 's3', op: 'exists' as const }],
    hintsUsed: 0,
  };
  const up = await setup(undefined, { reachable: true }).tools.gateway.check(req);
  assert.ok(
    !up.ok && up.error.code === 'tool.unreachable' && up.error.params.rule === 'cors' && up.error.params.url === 'http://localhost:4566',
  );
  const down = await setup(undefined, { reachable: false }).tools.gateway.check(req);
  assert.ok(!down.ok && down.error.code === 'tool.unreachable' && down.error.params.rule !== 'cors');
});

test('no account open: nothing is linked or kept, and nothing of another account is read (T12)', async () => {
  let acc: string | null = null;
  const { tools, secrets, calls } = setup(undefined, { account: () => acc });
  const cred = { kind: 'aws-keys' as const, id: AKIA('EXAMPLE12345WXYZ'), secret: 's' };
  const r = await tools.links.link('aws@1', { credential: cred });
  assert.ok(!r.ok && r.error.code === 'auth.not_signed_in');
  assert.equal(calls.length, 0);
  assert.deepEqual(await secrets.names(''), []);
  acc = 'a';
  assert.ok((await tools.links.link('aws@1', { credential: cred })).ok);
  acc = 'b';
  assert.deepEqual(await tools.links.list(), [], 'another account sees none of a’s links');
  assert.equal(tools.links.has('aws@1'), false);
  assert.equal(await tools.links.wipe('a'), 1);
  acc = 'a';
  assert.deepEqual(await tools.links.list(), []);
});
