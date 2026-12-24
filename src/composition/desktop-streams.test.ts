/// <reference types="node" />
/** Desktop workspaces and their streams end to end without a container (docs/adr/072 "Phase 4c"): the runner service with
    memory Workspaces whose tunnels lead to a fake streamer (a WebSocket server that greets like KasmVNC and echoes), the
    API's bus with code.open_workspace (kind desktop), code.stream_ticket, code.stream_ice and code.stream_test over the
    signed HTTP adapter, and the API's stream proxy: the browser's frames reach the streamer unchanged and its frames come
    back; the sub-protocol chosen inside comes back to the browser; a ticket opens only its own kind, once; a closed
    workspace is 410; selkies is offered only with a TURN server and a stream network; the TURN credentials are the REST
    scheme's HMAC-SHA1; the manager's spec of a desktop, its idle rule and the test desktop. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { ownerKey } from '../contracts/workspaces.ts';
import { DESKTOP_LIM, DESKTOP_MAIN, DESKTOP_READY, STREAM_ENDPOINTS, STREAM_TEST_ACTIVITY, turnUrls } from '../contracts/desktops.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { memoryRateLimiter } from '../adapters/memory/rate-limiter.ts';
import { memoryWorkspaces } from '../adapters/memory/workspaces.ts';
import { runnerStream, workspacesHttp } from '../adapters/runner-http/workspaces-http.ts';
import { turnCredential, turnFrom, turnRest } from '../adapters/turn/rest.ts';
import {
  FrameReader,
  OP,
  WsConn,
  acceptKey,
  clientHandshake,
  encodeFrame,
  handshakeOver,
  upgradeVia,
  type WsMessage,
} from '../adapters/websocket/websocket.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { handleWorkspaceOperations } from '../features/code-runner/application/workspace-ops.ts';
import { createWorkspaceManager } from '../features/code-runner/application/workspaces.ts';
import { createTickets } from '../features/code-runner/application/ticket.ts';
import { createRunnerService } from './runner-node.ts';
import { streamProxy } from './api-stream.ts';

const SECRET = 'test-only-runner-key-'.padEnd(40, 'k');
const TURN_SECRET = 'test-only-turn-key-'.padEnd(40, 't');
const me: CallContext = { principal: { id: 'maria', kind: 'learner', scopes: ['code:write'] } };
const other: CallContext = { principal: { id: 'nikos', kind: 'learner', scopes: ['code:write'] } };
const GREETING = 'RFB 003.008\n';

const listen = async (s: Server): Promise<number> => {
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  return (s.address() as AddressInfo).port;
};

/** a fake streamer behind a tunnel: the HTTP upgrade (101, "binary" when offered, KasmVNC's Origin required on its port),
    a greeting frame, then every message back with "echo:" in front */
function fakeStreamer(port: number, seen: { requests: string[] }): (b: Uint8Array) => Uint8Array | null {
  let upgraded = false;
  let pending = Buffer.alloc(0);
  const out: Buffer[] = [];
  const reader = new FrameReader(
    1 << 20,
    f => {
      if (f.opcode === OP.text || f.opcode === OP.binary)
        out.push(encodeFrame(f.opcode, Buffer.concat([Buffer.from('echo:'), Buffer.from(f.payload)]), false));
    },
    () => undefined,
  );
  return b => {
    if (!upgraded) {
      pending = Buffer.concat([pending, Buffer.from(b)]);
      const at = pending.indexOf('\r\n\r\n');
      if (at < 0) return null;
      const head = pending.subarray(0, at).toString('latin1');
      seen.requests.push(head);
      upgraded = true;
      const key = /sec-websocket-key: (\S+)/i.exec(head)?.[1] ?? '';
      if (port === STREAM_ENDPOINTS.kasmvnc.port && !/^origin: /im.test(head)) return Buffer.from('HTTP/1.1 404 Not Found\r\n\r\n');
      const binary = /sec-websocket-protocol: .*\bbinary\b/i.test(head);
      return Buffer.concat([
        Buffer.from(
          `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(key)}\r\n${binary ? 'Sec-WebSocket-Protocol: binary\r\n' : ''}\r\n`,
          'latin1',
        ),
        encodeFrame(OP.binary, Buffer.from(GREETING), false),
      ]);
    }
    reader.push(Buffer.from(b));
    const r = out.length ? Buffer.concat(out.splice(0)) : null;
    return r;
  };
}

async function setup(o: { turn?: boolean; streamNetwork?: boolean } = {}) {
  // these tests open local packs' desktops: the deployment allows them (review R7: by default a published task only)
  let n = 0;
  const seen = { requests: [] as string[] };
  const memory = memoryWorkspaces({ tunnel: port => fakeStreamer(port, seen) });
  const service = createRunnerService(
    o.streamNetwork === false
      ? { NOEMA_RUNNER_SECRET: SECRET }
      : { NOEMA_RUNNER_SECRET: SECRET, NOEMA_RUNNER_DOCKER_DESKTOP_NETWORK: 'noema-desktop' },
    { workspaces: memory, log: () => undefined, newId: () => `id${String(++n)}` },
  );
  const runnerSrv = createServer((req, res) => {
    service.handle(req, res);
  });
  runnerSrv.on('upgrade', (req, socket, head) => {
    service.upgrade(req, socket, head);
  });
  const runnerUrl = `http://127.0.0.1:${String(await listen(runnerSrv))}`;
  const store = memoryTenancy(memoryOutbox(Date.now));
  const tickets = createTickets({ secret: SECRET, now: Date.now, nonce: () => `nonce${String(++n)}`.padEnd(24, '0') });
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: Date.now }, newId: () => `op${String(++n)}` });
  handleWorkspaceOperations(bus, {
    runner: workspacesHttp({ url: runnerUrl, secret: SECRET, now: Date.now }),
    tickets,
    transact: store.transact,
    now: Date.now,
    newId: () => `ev${String(++n)}`,
    openLimiter: memoryRateLimiter({ name: 'workspace_opens', limit: 10, windowSec: 600 }, Date.now),
    ticketLimiter: memoryRateLimiter({ name: 'workspace_tickets', limit: 30, windowSec: 60 }, Date.now),
    turn: o.turn === false ? null : turnRest({ secret: TURN_SECRET, urls: ['turn:turn.example.org:3478?transport=udp'] }),
    desktops: 'all',
  });
  const upgrade = streamProxy({ tickets, connect: runnerStream({ url: runnerUrl, secret: SECRET, now: Date.now }), origins: [] });
  const apiSrv = createServer((_req, res) => {
    res.writeHead(404).end();
  });
  apiSrv.on('upgrade', (req, socket, head) => {
    if (!upgrade(req, socket, head)) socket.destroy();
  });
  const apiPort = await listen(apiSrv);
  /** the browser's WebSocket to the API */
  const connect = async (path: string, protocols?: readonly string[]) => {
    const r = await clientHandshake(
      upgradeVia(h => request({ host: '127.0.0.1', port: apiPort, path, headers: h, agent: false })),
      protocols ? { protocols } : {},
    );
    if (!('socket' in r)) return { refused: r.status, body: r.body };
    const conn = new WsConn(r.socket, { role: 'client', maxBytes: 1 << 20, head: r.head });
    const got: WsMessage[] = [];
    conn.onMessage(m => got.push(m));
    return { conn, got, protocol: r.protocol };
  };
  const close = async (): Promise<void> => {
    await service.workspaces.closeAll();
    await new Promise(r => runnerSrv.close(r));
    await new Promise(r => apiSrv.close(r));
  };
  return { bus, memory, seen, connect, close, service };
}

const until = async (f: () => boolean, ms = 3000): Promise<boolean> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (f()) return true;
    await new Promise(r => setTimeout(r, 10));
  }
  return f();
};

test('a desktop: open answers its streams; a KasmVNC ticket opens its stream; frames pass both ways; "binary" comes back', async () => {
  const t = await setup();
  try {
    const opened = await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', kind: 'desktop', image: 'desktop' }, me);
    assert.ok(opened.ok, opened.ok ? '' : opened.error.message);
    const data = opened.value.data as { workspaceId: string; streams: string[]; ticket?: string; workspace: { kind: string } };
    assert.deepEqual(data.streams, ['selkies', 'kasmvnc']);
    assert.equal(data.workspace.kind, 'desktop');
    assert.equal(data.ticket, undefined, 'no terminal ticket for a desktop');
    const spec = t.memory.made[0];
    assert.ok(spec);
    assert.deepEqual(spec.command, DESKTOP_MAIN);
    assert.equal(spec.readyPath, DESKTOP_READY);
    assert.equal(spec.network, 'stream');
    assert.equal(spec.env?.['NOEMA_STREAMERS'], 'kasmvnc selkies');

    const tk = await t.bus.call('code.stream_ticket', { workspaceId: data.workspaceId, purpose: 'kasmvnc' }, me);
    assert.ok(tk.ok, tk.ok ? '' : tk.error.message);
    const path = (tk.value.data as { path: string }).path;
    assert.match(path, /^\/v1\/workspaces\/stream\/kasmvnc\?ticket=v1\./);
    const c = await t.connect(path, ['binary']);
    assert.ok('conn' in c, JSON.stringify(c));
    assert.equal(c.protocol, 'binary', 'the sub-protocol chosen inside');
    assert.ok(await until(() => c.got.some(m => m.kind === 'binary' && m.bytes.toString() === GREETING)), 'the greeting');
    c.conn.sendBinary(Buffer.from([1, 2, 3]));
    c.conn.sendText('hello');
    assert.ok(await until(() => c.got.length >= 3), JSON.stringify(c.got));
    assert.ok(c.got.some(m => m.kind === 'binary' && m.bytes.equals(Buffer.from([...Buffer.from('echo:'), 1, 2, 3]))));
    assert.ok(c.got.some(m => m.kind === 'text' && m.text === 'echo:hello'));
    const inside = t.seen.requests[0] ?? '';
    assert.match(inside, /^GET \/websockify HTTP\/1\.1/);
    assert.match(inside, /Origin: http:\/\/127\.0\.0\.1/);
    assert.doesNotMatch(inside, /extensions/i, 'no extension offered inside');
    assert.deepEqual(t.memory.get(data.workspaceId)?.tunnels, [STREAM_ENDPOINTS.kasmvnc.port]);
    c.conn.close(1000, '');

    const again = await t.connect(path, ['binary']);
    assert.ok('refused' in again && again.refused === 401, 'a ticket is taken once');
    const sel = await t.bus.call('code.stream_ticket', { workspaceId: data.workspaceId, purpose: 'selkies' }, me);
    assert.ok(sel.ok);
    const selPath = (sel.value.data as { path: string }).path;
    const wrongKind = await t.connect(selPath.replace('/selkies?', '/kasmvnc?'));
    assert.ok('refused' in wrongKind && wrongKind.refused === 401, 'a selkies ticket opens no kasmvnc stream');
    const sel2 = await t.bus.call('code.stream_ticket', { workspaceId: data.workspaceId, purpose: 'selkies' }, me);
    assert.ok(sel2.ok);
    const s = await t.connect((sel2.value.data as { path: string }).path);
    assert.ok('conn' in s, JSON.stringify(s));
    assert.ok(await until(() => t.seen.requests.some(r => r.startsWith('GET /api/webrtc/signaling '))), 'Selkies’ signalling inside');
    s.conn.close(1000, '');

    const theirs = await t.bus.call('code.stream_ticket', { workspaceId: data.workspaceId, purpose: 'kasmvnc' }, other);
    assert.ok(!theirs.ok && theirs.error.code === 'workspace.closed', 'another person’s workspace: closed');
    const shut = await t.bus.call('code.close_workspace', { workspaceId: data.workspaceId }, me);
    assert.ok(shut.ok);
    const late = await t.bus.call('code.stream_ticket', { workspaceId: data.workspaceId, purpose: 'kasmvnc' }, me);
    assert.ok(!late.ok && late.error.code === 'workspace.closed');
  } finally {
    await t.close();
  }
});

test('no TURN server, or no stream network: kasmvnc only; a selkies ticket is refused; ICE servers are empty', async () => {
  for (const o of [{ turn: false }, { streamNetwork: false }]) {
    const t = await setup(o);
    try {
      const opened = await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', kind: 'desktop' }, me);
      assert.ok(opened.ok, opened.ok ? '' : opened.error.message);
      const data = opened.value.data as { workspaceId: string; streams: string[] };
      assert.deepEqual(data.streams, ['kasmvnc'], JSON.stringify(o));
      const made = t.memory.made[0];
      assert.ok(made);
      assert.equal(made.network, 'none', 'no network at all without WebRTC');
      assert.equal(made.env?.['NOEMA_STREAMERS'], 'kasmvnc');
      const sel = await t.bus.call('code.stream_ticket', { workspaceId: data.workspaceId, purpose: 'selkies' }, me);
      assert.ok(!sel.ok && sel.error.code === 'input.invalid');
      const ice = await t.bus.call('code.stream_ice', { workspaceId: data.workspaceId }, me);
      if (ice.ok) assert.deepEqual((ice.value.data as { iceServers: unknown[] }).iceServers, [], 'no TURN server: no ICE servers');
      else assert.equal(ice.error.code, 'input.invalid', 'a desktop without selkies gets no TURN credentials');
      assert.equal(ice.ok, o.turn === false);
    } finally {
      await t.close();
    }
  }
});

test('code.stream_ice: TURN REST credentials until the desktop closes, relay only, labelled with no person id', async () => {
  const t = await setup();
  try {
    const opened = await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', kind: 'desktop' }, me);
    assert.ok(opened.ok);
    const ws = opened.value.data as { workspaceId: string; workspace: { closesAt: number } };
    const r = await t.bus.call('code.stream_ice', { workspaceId: ws.workspaceId }, me);
    assert.ok(r.ok, r.ok ? '' : r.error.message);
    const v = r.value.data as {
      iceServers: { urls: string[]; username: string; credential: string }[];
      iceTransportPolicy: string;
      expiresAt: number;
    };
    assert.equal(v.iceTransportPolicy, 'relay');
    const s = v.iceServers[0];
    assert.ok(s);
    assert.deepEqual(s.urls, ['turn:turn.example.org:3478?transport=udp']);
    const [exp, label] = s.username.split(':');
    assert.equal(Number(exp), Math.floor((ws.workspace.closesAt + 600_000) / 1000), s.username);
    assert.equal(label, 'b' + ownerKey('maria').slice(0, 16));
    assert.ok(!s.username.includes('maria'));
    assert.equal(s.credential, turnCredential(TURN_SECRET, s.username));
    assert.equal(v.expiresAt, Number(exp) * 1000);
  } finally {
    await t.close();
  }
});

test('the TURN REST scheme: base64 HMAC-SHA1 of the username (RFC 2202 vector); settings', () => {
  // RFC 2202 test case 2: key "Jefe", data "what do ya want for nothing?" → effcdf6ae5eb2fa2d27416d5f184df9c259a7c79
  assert.equal(
    turnCredential('Jefe', 'what do ya want for nothing?'),
    Buffer.from('effcdf6ae5eb2fa2d27416d5f184df9c259a7c79', 'hex').toString('base64'),
  );
  const t = turnRest({ secret: TURN_SECRET, urls: ['stun:turn.example.org:3478', 'turns:turn.example.org:443?transport=tcp'] });
  const ice = t.mint('b0123', 1_798_100_600_000);
  assert.deepEqual(ice.iceServers[0], { urls: ['stun:turn.example.org:3478'] });
  assert.equal(ice.iceServers[1]?.username, '1798100600:b0123');
  assert.equal(ice.expiresAt, 1_798_100_600_000);
  assert.equal(turnFrom({ NOEMA_TURN_SECRET: 'short', NOEMA_TURN_URLS: 'turn:x.org:3478' }), null, 'a short secret');
  assert.equal(turnFrom({ NOEMA_TURN_SECRET: TURN_SECRET, NOEMA_TURN_URLS: 'http://x.org' }), null, 'no TURN URL');
  assert.ok(turnFrom({ NOEMA_TURN_SECRET: TURN_SECRET, NOEMA_TURN_URLS: 'turn:x.org:3478?transport=udp' }));
  assert.deepEqual(turnUrls(' turn:a.org:3478?transport=udp , junk, turns:[::1]:443?transport=tcp,turn:a.org;x'), [
    'turn:a.org:3478?transport=udp',
    'turns:[::1]:443?transport=tcp',
  ]);
});

test('the stream proxy: a terminal’s ticket opens no stream; an unknown kind is 404; a closed desktop is 410', async () => {
  const t = await setup();
  try {
    const term = await t.bus.call('code.open_workspace', { activityId: 'git-first-commit' }, me);
    assert.ok(term.ok);
    const ticket = (term.value.data as { ticket: string }).ticket;
    const r = await t.connect(`/v1/workspaces/stream/kasmvnc?ticket=${encodeURIComponent(ticket)}`);
    assert.ok('refused' in r && r.refused === 401);
    const nope = await t.connect(`/v1/workspaces/stream/vnc?ticket=x`);
    assert.ok('refused' in nope && nope.refused === 404);
    const d = await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', kind: 'desktop' }, me);
    assert.ok(d.ok);
    const id = (d.value.data as { workspaceId: string }).workspaceId;
    const tk = await t.bus.call('code.stream_ticket', { workspaceId: id, purpose: 'kasmvnc' }, me);
    assert.ok(tk.ok);
    await t.bus.call('code.close_workspace', { workspaceId: id }, me);
    const gone = await t.connect((tk.value.data as { path: string }).path, ['binary']);
    assert.ok('refused' in gone && gone.refused === 410, JSON.stringify(gone));
    const wrongKind = await t.bus.call('code.open_workspace', { activityId: 'x-task', kind: 'terminal', image: 'desktop' }, me);
    assert.ok(!wrongKind.ok && wrongKind.error.code === 'input.invalid');
  } finally {
    await t.close();
  }
});

test('Test my connection: a test desktop of its own, lighter, beside the learner’s workspace, closing after 3 minutes', async () => {
  const t = await setup();
  try {
    const mine = await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', kind: 'desktop' }, me);
    assert.ok(mine.ok);
    const id = (mine.value.data as { workspaceId: string }).workspaceId;
    const before = Date.now();
    const tested = await t.bus.call('code.stream_test', { purpose: 'kasmvnc' }, me);
    assert.ok(tested.ok, tested.ok ? '' : tested.error.message);
    const v = tested.value.data as { workspaceId: string; path: string; streams: string[] };
    assert.notEqual(v.workspaceId, id);
    assert.ok(t.memory.alive().includes(id), 'the learner’s desktop stays');
    const testSpec = t.memory.made.find(s => s.id === v.workspaceId);
    assert.ok(
      testSpec && testSpec.deadlineAt - before <= DESKTOP_LIM.testMs + 2000 && testSpec.deadlineAt - before > DESKTOP_LIM.testMs - 10_000,
    );
    assert.deepEqual(
      { cpus: testSpec.limits.cpus, memoryMb: testSpec.limits.memoryMb },
      { cpus: DESKTOP_LIM.testCpus, memoryMb: DESKTOP_LIM.testMemoryMb },
      'lighter than a task’s desktop',
    );
    const c = await t.connect(v.path, ['binary']);
    assert.ok('conn' in c && c.got);
    const got = c.got;
    assert.ok(await until(() => got.length > 0));
    c.conn.close(1000, '');
    const again = await t.bus.call('code.stream_test', { purpose: 'selkies' }, me);
    assert.ok(again.ok && (again.value.data as { workspaceId: string }).workspaceId === v.workspaceId, 'the same test desktop');
    assert.ok(t.memory.alive().includes(id));
  } finally {
    await t.close();
  }
});

test('the manager: a desktop with a stream open is in use; 15 minutes after its last stream it closes', async () => {
  let now = 1_798_100_000_000;
  const memory = memoryWorkspaces();
  const m = createWorkspaceManager({
    workspaces: memory,
    imageOf: i => `noema-run-${i.image}:test`,
    now: () => now,
    newId: () => 'desk0000000000000001',
    newNonce: () => '0'.repeat(32),
    streamNetwork: true,
  });
  const owner = ownerKey('maria');
  const r = await m.open({ owner, activity: 'blender-first-cube', image: 'desktop', streams: ['selkies', 'kasmvnc'] });
  assert.ok(r.ok);
  assert.deepEqual(r.value.streams, ['selkies', 'kasmvnc']);
  assert.equal(memory.made[0]?.shmMb, 256);
  const term = await m.open({ owner, activity: STREAM_TEST_ACTIVITY, image: 'workspace' });
  assert.ok(!term.ok && term.error.code === 'input.invalid', 'the connection test opens a desktop only');
  const s = await m.stream('desk0000000000000001', owner, 'kasmvnc');
  assert.ok(s.ok);
  const notTheirs = await m.stream('desk0000000000000001', ownerKey('nikos'), 'kasmvnc');
  assert.ok(!notTheirs.ok && notTheirs.error.code === 'workspace.closed');
  now += 20 * 60_000;
  await m.sweep();
  assert.equal(m.state('desk0000000000000001', owner).ok, true, 'open while a stream is');
  s.value.close();
  now += 14 * 60_000;
  await m.sweep();
  assert.equal(m.state('desk0000000000000001', owner).ok, true);
  now += 2 * 60_000;
  await m.sweep();
  assert.equal(m.state('desk0000000000000001', owner).ok, false, 'closed 15 min after the last stream');
  assert.deepEqual(memory.alive(), []);
});

test('handshakeOver: a wrong accept, an extension or a refusal inside are failures', async () => {
  const fake = (answer: (key: string) => string) => {
    const data: ((b: Uint8Array) => void)[] = [];
    return {
      write(b: Uint8Array) {
        const key = /Sec-WebSocket-Key: (\S+)/.exec(Buffer.from(b).toString('latin1'))?.[1] ?? '';
        queueMicrotask(() => {
          for (const l of data) l(Buffer.from(answer(key), 'latin1'));
        });
      },
      onData: (l: (b: Uint8Array) => void) => data.push(l),
      onEnd: () => undefined,
      close: () => undefined,
    };
  };
  const good = await handshakeOver(
    fake(k => `HTTP/1.1 101 OK\r\nSec-WebSocket-Accept: ${acceptKey(k)}\r\n\r\nxy`),
    { path: '/' },
  );
  assert.ok(good.ok && good.protocol === null && good.head.toString() === 'xy');
  const wrong = await handshakeOver(
    fake(() => 'HTTP/1.1 101 OK\r\nSec-WebSocket-Accept: nope\r\n\r\n'),
    { path: '/' },
  );
  assert.ok(!wrong.ok && wrong.status === 502);
  const ext = await handshakeOver(
    fake(k => `HTTP/1.1 101 OK\r\nSec-WebSocket-Accept: ${acceptKey(k)}\r\nSec-WebSocket-Extensions: permessage-deflate\r\n\r\n`),
    { path: '/' },
  );
  assert.ok(!ext.ok);
  const proto = await handshakeOver(
    fake(k => `HTTP/1.1 101 OK\r\nSec-WebSocket-Accept: ${acceptKey(k)}\r\nSec-WebSocket-Protocol: chat\r\n\r\n`),
    {
      path: '/',
      protocols: ['binary'],
    },
  );
  assert.ok(!proto.ok, 'a sub-protocol not offered');
  const refused = await handshakeOver(
    fake(() => 'HTTP/1.1 404 Not Found\r\n\r\n'),
    { path: '/' },
  );
  assert.ok(!refused.ok && refused.status === 404);
});
