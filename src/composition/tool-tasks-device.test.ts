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
import { createDeviceTools, type RemoteCall } from './tool-tasks-device.ts';
import { hostOf, linkLabel, originOf, tokenExpiry } from './tool-links.ts';

function setup(answer?: (input: Readonly<Record<string, unknown>>, cred: string) => unknown) {
  const secrets = memoryDeviceSecrets();
  const settings: Record<string, unknown> = {};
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
    account: () => 'acc1',
    settings: { get: k => settings[k], set: (k, v) => (settings[k] = v) },
    call,
    extra: [fake],
  });
  return { tools, secrets, settings, calls, fake };
}

test('link: tested through our API first, kept encrypted on the device, shown without its secret', async () => {
  const { tools, secrets, calls } = setup();
  const cred = { kind: 'aws-keys' as const, id: 'AKIAEXAMPLE12345WXYZ', secret: 'wJalrXUtnFEMI/K7MDENG' };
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
    credential: { kind: 'token', secret: 'dapi0123456789abcdef' },
    host: 'adb-1.2.azuredatabricks.net',
  });
  assert.ok(!r.ok && r.error.code === 'tool.denied');
  assert.equal(tools.links.has('databricks@1'), false);
  const bad = await tools.links.link('databricks@1', { credential: { kind: 'token', secret: 'dapi0123456789abcdef' }, host: '10.0.0.1' });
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
  const { tools, settings, calls, fake } = setup();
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
  assert.deepEqual(settings.toolPlaces, { 'aws-course': { 'aws@1': 'emulator' } });
  tools.links.setPlace('aws-course', 'aws@1', null);
  assert.deepEqual(settings.toolPlaces, {});
});

test('helpers: a host from a pasted address, an origin, a label, a JWT’s expiry', () => {
  assert.equal(hostOf(' https://ADB-1.2.azuredatabricks.net/?o=1#x '), 'adb-1.2.azuredatabricks.net');
  assert.equal(originOf('http://localhost:4566'), 'http://localhost:4566');
  assert.equal(originOf('file:///x'), null);
  assert.equal(linkLabel({ kind: 'token', secret: 'dapi0123456789abcdef3f9a' }), 'dapi…3f9a');
  assert.equal(linkLabel({ kind: 'token', secret: 'short' }), '••••');
  assert.equal(tokenExpiry({ kind: 'token', secret: 'not.a.jwt' }), undefined);
});
