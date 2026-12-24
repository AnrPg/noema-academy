/// <reference types="node" />
/** The device's StreamGateway and TerminalGateway calls (review R7, R8): code.open_workspace names the open course's published
    pack (a malformed one is left out); code.stream_ice names the desktop of the last selkies ticket or test, or the one given. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceStreams } from './stream-gateway.ts';
import { deviceTerminals, type OpsCall } from './terminal-gateway.ts';

const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';

function fakeApi(answers: Readonly<Record<string, unknown>>) {
  const calls: { op: string; input: Record<string, unknown> }[] = [];
  const api: OpsCall = {
    call<T>(op: string, input: unknown): Promise<T> {
      calls.push({ op, input: input as Record<string, unknown> });
      return Promise.resolve(answers[op] as T);
    },
  };
  return { api, calls };
}

test('open names the published pack of the open course; a local or malformed one is not sent', async () => {
  let pub: { publisher: string; subject: string } | null = { publisher: PUBLISHER, subject: 'tools-101' };
  const f = fakeApi({ 'code.open_workspace': { workspaceId: 'w1', streams: ['kasmvnc'] } });
  const g = deviceStreams({ api: () => f.api, apiUrl: () => 'https://api.example.org', published: () => pub });
  await g.open({ activityId: 'blender-first-cube', image: 'desktop', files: {} });
  assert.equal(f.calls[0]?.input['publisher'], PUBLISHER);
  assert.equal(f.calls.at(0)?.input['subject'], 'tools-101');
  pub = { publisher: 'not-a-uuid', subject: 'tools-101' };
  await g.open({ activityId: 'blender-first-cube', image: 'desktop', files: {} });
  assert.equal(f.calls[1]?.input['publisher'], undefined);
  pub = null;
  await g.open({ activityId: 'blender-first-cube', image: 'desktop', files: {} });
  assert.equal(f.calls[2]?.input['subject'], undefined);

  const tf = fakeApi({ 'code.open_workspace': { workspaceId: 'w2' } });
  const terms = deviceTerminals({
    api: () => tf.api,
    apiUrl: () => 'https://api.example.org',
    published: () => ({ publisher: PUBLISHER, subject: 'tools-101' }),
  });
  await terms.open({ activityId: 'git-first-commit', image: 'workspace', files: {} });
  assert.equal(tf.calls[0]?.input['publisher'], PUBLISHER);
});

test('ice names a desktop: the one given, else the last selkies ticket’s or test’s; none: refused without a call', async () => {
  const f = fakeApi({
    'code.stream_ice': { iceServers: [], iceTransportPolicy: 'relay', expiresAt: 1 },
    'code.stream_ticket': { path: '/v1/workspaces/stream/selkies?ticket=t', ticket: 't' },
    'code.stream_test': { path: '/v1/workspaces/stream/selkies?ticket=u', ticket: 'u', workspaceId: 'test1' },
  });
  const g = deviceStreams({ api: () => f.api, apiUrl: () => 'https://api.example.org' });
  const none = await g.ice();
  assert.ok(!none.ok && none.error.code === 'input.invalid');
  assert.equal(f.calls.length, 0);
  await g.ticket('desk1', 'kasmvnc');
  assert.ok(!(await g.ice()).ok, 'a kasmvnc ticket names no selkies desktop');
  await g.ticket('desk1', 'selkies');
  await g.ice();
  assert.deepEqual(f.calls.at(-1), { op: 'code.stream_ice', input: { workspaceId: 'desk1' } });
  await g.test?.('selkies');
  await g.ice();
  assert.deepEqual(f.calls.at(-1), { op: 'code.stream_ice', input: { workspaceId: 'test1' } });
  await g.ice('desk2');
  assert.deepEqual(f.calls.at(-1), { op: 'code.stream_ice', input: { workspaceId: 'desk2' } });
});
