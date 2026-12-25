/// <reference types="node" />
/** The runner's resources and lifecycle (docs/adr/072, review phase4-review-1): flow control from the sandbox to a browser
    that does not read (R1), what a runner that stopped left and a SIGTERM that waits for the removals (R2), upgrades that
    get no answer (R5), a workspace replaced or closed while it starts (R6), the light test desktop (R11), masking and
    frames (R12), a refusal that leaves the ticket or the token (R18), the tickets taken (R19), a runner URL with a path
    (R26), bodies the runner does not read (R27), the queue's wait (R28), the API's wait for a new workspace (R29). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request, type Server } from 'node:http';
import { connect as netConnect, type AddressInfo, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { ownerKey } from '../contracts/workspaces.ts';
import { DESKTOP_LIM, STREAM_TEST_ACTIVITY } from '../contracts/desktops.ts';
import { ok, err, type AsyncResult } from '../kernel/result.ts';
import { NoemaError } from '../kernel/errors.ts';
import type { ByteStream, TerminalStream, Workspaces, WorkspaceSpec } from '../ports/workspaces.ts';
import type { Sandboxes } from '../ports/sandboxes.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { memoryRateLimiter } from '../adapters/memory/rate-limiter.ts';
import { memoryWorkspaces } from '../adapters/memory/workspaces.ts';
import { memorySandboxes } from '../adapters/sandboxes/memory.ts';
import { CALL_TIMEOUT_MS, OPEN_TIMEOUT_MS, runnerStream, runnerTerminal, workspacesHttp } from '../adapters/runner-http/workspaces-http.ts';
import { runnerHttp, runnerOrigin } from '../adapters/runner-http/runner-http.ts';
import { SIGNATURE_HEADER, signRequest } from '../adapters/runner-http/signature.ts';
import { KUBE_POD_READY_MS, KUBE_READY_EXEC_MS } from '../adapters/sandboxes/kubernetes-workspaces.ts';
import { DOCKER_READY_MS } from '../adapters/sandboxes/docker-workspaces.ts';
import {
  FrameReader,
  OP,
  type WsConn,
  acceptKey,
  acceptUpgrade,
  clientHandshake,
  encodeFrame,
  maskInPlace,
  upgradeVia,
} from '../adapters/websocket/websocket.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { handleWorkspaceOperations } from '../features/code-runner/application/workspace-ops.ts';
import { handleCodeRunOperations } from '../features/code-runner/application/ops.ts';
import { createTickets } from '../features/code-runner/application/ticket.ts';
import { createWorkspaceManager } from '../features/code-runner/application/workspaces.ts';
import { createCodeRunner } from '../features/code-runner/application/run.ts';
import { createRunnerService, MAX_RUN_BODY, startRunner } from './runner-node.ts';
import { terminalProxy } from './api-terminal.ts';
import { streamProxy } from './api-stream.ts';

const SECRET = 'test-only-runner-key-'.padEnd(40, 'k');
const ME = ownerKey('maria');
const me: CallContext = { principal: { id: 'maria', kind: 'learner', scopes: ['code:write'] } };

const listen = async (s: Server): Promise<number> => {
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  return (s.address() as AddressInfo).port;
};
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 3000): Promise<boolean> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (f()) return true;
    await sleep(10);
  }
  return f();
};

/** a program that prints without end (`yes`, a 30 fps desktop): a chunk every turn of the event loop while not paused; it
    stops on its own past `stopAt` bytes, so a regression fails the test instead of eating the machine */
function flood(o: { readonly handshake?: boolean; readonly stopAt?: number } = {}) {
  const c = { produced: 0, pauses: 0, resumes: 0 };
  const chunk = new Uint8Array(64 * 1024).fill(0x79);
  const make = (): TerminalStream => {
    const data: ((b: Uint8Array) => void)[] = [];
    const ends: (() => void)[] = [];
    let paused = false;
    let ended = false;
    let pumping = false;
    let shaken = !o.handshake;
    const pump = (): void => {
      if (ended || paused || !shaken || c.produced > (o.stopAt ?? 512 * 1024 * 1024)) {
        pumping = false;
        return;
      }
      pumping = true;
      c.produced += chunk.length;
      for (const l of data) l(chunk);
      setImmediate(pump);
    };
    const kick = (): void => {
      if (!pumping) setImmediate(pump);
    };
    queueMicrotask(kick);
    return {
      write(b) {
        if (!shaken) {
          // the streamer's WebSocket handshake, then the flood
          const head = Buffer.from(b).toString('latin1');
          const key = /sec-websocket-key: (\S+)/i.exec(head)?.[1] ?? '';
          const ans = Buffer.from(
            `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(key)}\r\nSec-WebSocket-Protocol: binary\r\n\r\n`,
            'latin1',
          );
          queueMicrotask(() => {
            for (const l of data) l(ans);
            shaken = true;
            kick();
          });
        }
        return true;
      },
      onData: l => data.push(l),
      onEnd: l => ends.push(l),
      onDrain: () => undefined,
      pause() {
        if (!paused) c.pauses++;
        paused = true;
      },
      resume() {
        if (paused) c.resumes++;
        paused = false;
        kick();
      },
      resize: () => undefined,
      close() {
        ended = true;
        for (const l of ends.splice(0)) l();
      },
    };
  };
  return { c, make };
}

function floodingWorkspaces(o: { readonly handshake?: boolean } = {}) {
  const base = memoryWorkspaces();
  const f = flood(o);
  const ws: Workspaces = {
    create: s => base.create(s),
    exec: (id, argv, x) => base.exec(id, argv, x),
    remove: id => base.remove(id),
    list: () => base.list(),
    attach: async (id, a) => {
      const r = await base.attach(id, a);
      return r.ok ? ok(f.make()) : r;
    },
    tunnel: async (id, port) => {
      const r = await base.tunnel(id, port);
      return r.ok ? ok(f.make() as ByteStream) : r;
    },
    upload: (id, path, bytes, u) => base.upload(id, path, bytes, u),
  };
  return { ws, c: f.c };
}

async function runnerOn(workspaces: Workspaces, env: Record<string, string> = {}) {
  let n = 0;
  const service = createRunnerService(
    { NOEMA_RUNNER_SECRET: SECRET, ...env },
    { workspaces, log: () => undefined, newId: () => `id${String(++n)}` },
  );
  const srv = createServer((req, res) => {
    service.handle(req, res);
  });
  srv.on('upgrade', (req, socket, head) => {
    service.upgrade(req, socket, head);
  });
  const port = await listen(srv);
  const url = `http://127.0.0.1:${String(port)}`;
  return {
    service,
    port,
    url,
    http: workspacesHttp({ url, secret: SECRET, now: Date.now }),
    stop: async () => {
      await service.workspaces.closeAll();
      srv.closeAllConnections();
      await new Promise(r => srv.close(r));
    },
  };
}

// R1 ------------------------------------------------------------------------------------------------------------------

test('R1: a browser that never reads a terminal: the shell is paused, the runner holds a socket’s buffer, not the output', async () => {
  const { ws, c } = floodingWorkspaces();
  const r = await runnerOn(ws);
  try {
    const opened = await r.http.open({ owner: ME, activity: 'yes-forever', image: 'workspace' });
    assert.ok(opened.ok, opened.ok ? '' : opened.error.message);
    const t = await runnerTerminal({ url: r.url, secret: SECRET, now: Date.now })(opened.value.id, ME, { cols: 80, rows: 24 });
    assert.ok(t.ok, t.ok ? '' : t.body);
    t.socket.pause(); // the browser does not read
    await sleep(1500);
    const at = c.produced;
    assert.ok(c.pauses >= 1, 'the shell was paused');
    assert.ok(at < 32 * 1024 * 1024, `the runner took ${String(at)} bytes from a shell nobody reads`);
    await sleep(500);
    assert.ok(c.produced - at <= 64 * 1024, 'and takes no more while the browser is behind');
    // the browser reads again: the shell prints again
    let read = 0;
    t.socket.on('data', (b: Buffer) => {
      read += b.length;
    });
    t.socket.resume();
    assert.ok(await until(() => read > 4 * 1024 * 1024 && c.resumes >= 1, 5000), `read ${String(read)}`);
    t.socket.destroy();
  } finally {
    await r.stop();
  }
});

test('R1: a browser that never reads a desktop’s stream: the streamer’s tunnel is paused (both directions are joined with flow control)', async () => {
  const { ws, c } = floodingWorkspaces({ handshake: true });
  const r = await runnerOn(ws);
  try {
    const opened = await r.http.open({ owner: ME, activity: 'blender-cube', image: 'desktop' });
    assert.ok(opened.ok, opened.ok ? '' : opened.error.message);
    const s = await runnerStream({ url: r.url, secret: SECRET, now: Date.now })(opened.value.id, ME, 'kasmvnc', ['binary']);
    assert.ok(s.ok, s.ok ? '' : s.body);
    s.socket.pause();
    await sleep(1500);
    assert.ok(c.pauses >= 1, 'the tunnel was paused');
    assert.ok(c.produced < 32 * 1024 * 1024, `the runner took ${String(c.produced)} bytes for a browser that reads nothing`);
    let read = 0;
    s.socket.on('data', (b: Buffer) => {
      read += b.length;
    });
    s.socket.resume();
    assert.ok(await until(() => read > 4 * 1024 * 1024, 5000), `read ${String(read)}`);
    s.socket.destroy();
  } finally {
    await r.stop();
  }
});

test('R1: WsConn says when its socket is full (sendBinary false, bufferedAmount) and when it drained', async () => {
  const srv = createServer();
  const got = new Promise<WsConn>(resolve => {
    srv.on('upgrade', (req, socket, head) => {
      const up = acceptUpgrade(req, socket, head, { maxBytes: 1 << 20 });
      if (up) resolve(up.conn);
    });
  });
  const port = await listen(srv);
  const r = await clientHandshake(upgradeVia(h => request({ host: '127.0.0.1', port, path: '/', headers: h, agent: false })));
  assert.ok('socket' in r);
  const server = await got;
  r.socket.pause();
  let full = false;
  for (let i = 0; i < 4096 && !full; i++) full = !server.sendBinary(new Uint8Array(64 * 1024));
  assert.ok(full, 'a send answered false');
  assert.ok(server.bufferedAmount > 0);
  const drained = new Promise<void>(res => {
    server.onDrain(res);
  });
  r.socket.resume();
  r.socket.on('data', () => undefined);
  await drained;
  r.socket.destroy();
  srv.close();
});

test('R1: the manager pauses the shell while the browser is behind, and resumes on drain, on a new browser, when it goes', async () => {
  let now = 1_798_100_000_000;
  const f = flood();
  const base = memoryWorkspaces();
  const manager = createWorkspaceManager({
    workspaces: {
      ...base,
      attach: async (id, a) => ((await base.attach(id, a)).ok ? ok(f.make()) : err(new NoemaError('workspace.closed', 'x'))),
    },
    imageOf: i => i.image,
    now: () => now,
    newId: () => 'w1'.padEnd(20, '0'),
    newNonce: () => '0'.repeat(32),
  });
  const o = await manager.open({ owner: ME, activity: 'yes-forever', image: 'workspace' });
  assert.ok(o.ok);
  let behind = true;
  const drains: (() => void)[] = [];
  const client = {
    sendBytes: () => !behind,
    sendMessage: () => undefined,
    close: () => undefined,
    onDrain: (l: () => void) => drains.push(l),
    pause: () => undefined,
    resume: () => undefined,
  };
  const sink = await manager.connect(o.value.id, ME, client);
  assert.ok(sink.ok);
  assert.ok(await until(() => f.c.pauses === 1));
  behind = false;
  for (const l of drains) l();
  assert.equal(f.c.resumes, 1, 'drained: the shell prints again');
  behind = true;
  assert.ok(await until(() => f.c.pauses === 2));
  sink.value.gone();
  assert.equal(f.c.resumes, 2, 'nobody left to wait for: the shell prints to the scrollback');
  now += 1;
  await manager.closeAll();
});

// R2 ------------------------------------------------------------------------------------------------------------------

test('R2: at start the runner removes what a runner before it left; SIGTERM waits until every workspace is removed', async () => {
  const memory = memoryWorkspaces();
  const orphan: WorkspaceSpec = {
    id: 'orphan00000000000000',
    image: 'x',
    files: {},
    limits: { cpus: 1, memoryMb: 64, pids: 16, homeMb: 16 },
    deadlineAt: Date.now() + 2 * 3600_000,
  };
  assert.ok((await memory.create(orphan)).ok);
  // removals that take a while, as the Engine's or the API server's do
  const slow: Workspaces = {
    ...memory,
    remove: async id => {
      await sleep(150);
      return memory.remove(id);
    },
  };
  const sandboxes: Sandboxes = memorySandboxes({ script: () => ({ exitCode: 0 }), now: Date.now });
  const running = startRunner({ NOEMA_RUNNER_SECRET: SECRET, PORT: '0' }, { workspaces: slow, sandboxes, log: () => undefined });
  await running.port;
  assert.ok(await until(() => !memory.alive().includes(orphan.id)), 'the orphan went at start, long before its deadline');
  const a = await running.service.workspaces.open({ owner: ME, activity: 'git-first-commit', image: 'workspace' });
  const b = await running.service.workspaces.open({ owner: ownerKey('nikos'), activity: 'git-first-commit', image: 'workspace' });
  assert.ok(a.ok && b.ok);
  assert.equal(memory.alive().length, 2);
  await running.close();
  assert.deepEqual(memory.alive(), [], 'close resolves after the removals');
});

// R5 ------------------------------------------------------------------------------------------------------------------

/** a server that takes connections and never answers */
async function silent(): Promise<{ readonly port: number; readonly stop: () => void }> {
  const socks: Socket[] = [];
  const srv = createServer();
  srv.on('connection', s => socks.push(s));
  srv.on('request', () => undefined);
  srv.on('upgrade', () => undefined);
  const port = await listen(srv);
  return {
    port,
    stop: () => {
      for (const s of socks) s.destroy();
      srv.close();
    },
  };
}

test('R5: an upgrade nobody answers ends in 504 within its time (upgradeVia), not never', async () => {
  const s = await silent();
  try {
    const t0 = Date.now();
    const r = await clientHandshake(
      upgradeVia(h => request({ host: '127.0.0.1', port: s.port, path: '/', headers: h, agent: false }), { timeoutMs: 300 }),
    );
    assert.ok(!('socket' in r) && r.status === 504, JSON.stringify(r));
    assert.ok(Date.now() - t0 < 2000);
    // the request's own `timeout` (silence) counts too
    const r2 = await clientHandshake(
      upgradeVia(h => request({ host: '127.0.0.1', port: s.port, path: '/', headers: h, agent: false, timeout: 200 })),
    );
    assert.ok(!('socket' in r2) && r2.status === 504);
  } finally {
    s.stop();
  }
});

test('R5: a hung runner: the terminal proxy answers 502 in time and the person’s count is freed (no 429 after two hangs)', async () => {
  const s = await silent();
  const tickets = createTickets({ secret: SECRET, now: Date.now, nonce: () => crypto.randomUUID().replace(/-/g, '') });
  const upgrade = terminalProxy({
    tickets,
    connect: runnerTerminal({ url: `http://127.0.0.1:${String(s.port)}`, secret: SECRET, now: Date.now, timeoutMs: 300 }),
    origins: [],
  });
  const api = createServer((_q, res) => res.writeHead(404).end());
  api.on('upgrade', (req, socket: Duplex, head: Buffer) => {
    if (!upgrade(req, socket, head)) socket.destroy();
  });
  const apiPort = await listen(api);
  const ws = 'a'.repeat(20);
  const open = async (abortAfterMs?: number) => {
    const t = tickets.issue({ owner: ME, workspace: ws });
    return clientHandshake(
      upgradeVia(
        h => {
          const req = request({
            host: '127.0.0.1',
            port: apiPort,
            path: `/v1/workspaces/terminal?ticket=${encodeURIComponent(t.ticket)}`,
            headers: h,
            agent: false,
          });
          if (abortAfterMs) setTimeout(() => req.destroy(), abortAfterMs);
          return req;
        },
        { timeoutMs: 5000 },
      ),
    );
  };
  try {
    // two browsers that give up while the runner hangs, then two that wait for the 502
    await open(50);
    await open(50);
    const a = await open();
    const b = await open();
    assert.ok(!('socket' in a) && a.status === 502, JSON.stringify(a));
    assert.ok(!('socket' in b) && b.status === 502, `still 502, not 429: ${JSON.stringify(b)}`);
  } finally {
    api.closeAllConnections();
    api.close();
    s.stop();
  }
});

// R6 ------------------------------------------------------------------------------------------------------------------

/** memory Workspaces whose create waits until `release()` (the window of the Engine's or the API server's first call) */
function slowCreate() {
  const memory = memoryWorkspaces();
  const waiting: (() => void)[] = [];
  const ws: Workspaces = {
    ...memory,
    create: async (spec): AsyncResult<{ readonly id: string; readonly startedAt: number }> => {
      // the Engine's or the API server's first call is under way: a removal now finds nothing (404), then the sandbox is made
      await new Promise<void>(r => waiting.push(r));
      return memory.create(spec);
    },
  };
  return {
    memory,
    ws,
    release: () => {
      for (const r of waiting.splice(0)) r();
    },
    pending: () => waiting.length,
  };
}

test('R6: two quick opens of two tasks: the second waits for the first and replaces it; nothing is left running', async () => {
  const h = slowCreate();
  let n = 0;
  const manager = createWorkspaceManager({
    workspaces: h.ws,
    imageOf: i => i.image,
    now: Date.now,
    newId: () => `w${String(++n)}`.padEnd(20, '0'),
    newNonce: () => '0'.repeat(32),
  });
  const first = manager.open({ owner: ME, activity: 'task-one', image: 'workspace' });
  const second = manager.open({ owner: ME, activity: 'task-two', image: 'workspace' });
  assert.ok(await until(() => h.pending() === 1));
  h.release();
  assert.ok(await until(() => h.pending() === 1), 'the second starts after the first');
  h.release();
  const [a, b] = await Promise.all([first, second]);
  assert.ok(a.ok && b.ok);
  assert.deepEqual(h.memory.alive(), [b.value.id], 'only the second is running');
  assert.equal(manager.load().open, 1);
});

test('R6: a workspace closed while it starts is removed once create returns', async () => {
  const h = slowCreate();
  const manager = createWorkspaceManager({
    workspaces: h.ws,
    imageOf: i => i.image,
    now: Date.now,
    newId: () => 'w9'.padEnd(20, '0'),
    newNonce: () => '0'.repeat(32),
  });
  const opening = manager.open({ owner: ME, activity: 'task-one', image: 'workspace' });
  assert.ok(await until(() => h.pending() === 1));
  await manager.closeAll();
  assert.deepEqual(h.memory.alive(), [], 'nothing to remove yet: create is under way');
  h.release();
  const r = await opening;
  assert.ok(!r.ok && r.error.code === 'workspace.closed');
  assert.deepEqual(h.memory.alive(), [], 'removed');
  await manager.sweep();
  assert.deepEqual(h.memory.alive(), []);
});

// R11 -----------------------------------------------------------------------------------------------------------------

test('R11: the test desktop is light, counted apart from `max`, and closes soon after its last stream went away', async () => {
  let now = 1_798_100_000_000;
  let n = 0;
  const memory = memoryWorkspaces();
  const manager = createWorkspaceManager({
    workspaces: memory,
    imageOf: i => i.image,
    now: () => now,
    newId: () => `w${String(++n)}`.padEnd(20, '0'),
    newNonce: () => '0'.repeat(32),
    max: 1,
  });
  const task = await manager.open({ owner: ME, activity: 'blender-cube', image: 'desktop' });
  assert.ok(task.ok);
  const t = await manager.open({ owner: ME, activity: STREAM_TEST_ACTIVITY, image: 'desktop', capMs: DESKTOP_LIM.testMs });
  assert.ok(t.ok, 'the runner is full of tasks, and the test still opens');
  const spec = memory.made.find(s => s.id === t.value.id);
  assert.ok(spec);
  assert.equal(spec.limits.cpus, DESKTOP_LIM.testCpus);
  assert.equal(spec.limits.memoryMb, DESKTOP_LIM.testMemoryMb);
  assert.ok(spec.deadlineAt - now <= DESKTOP_LIM.testMs);
  // not used yet: it stays (the browser is about to open its stream)
  now += DESKTOP_LIM.testGraceMs + 1000;
  await manager.sweep();
  assert.ok(manager.state(t.value.id, ME).ok);
  const s = await manager.stream(t.value.id, ME, 'kasmvnc');
  assert.ok(s.ok);
  now += 60_000;
  await manager.sweep();
  assert.ok(manager.state(t.value.id, ME).ok, 'open while its stream is');
  s.value.close();
  now += DESKTOP_LIM.testGraceMs - 1000;
  await manager.sweep();
  assert.ok(manager.state(t.value.id, ME).ok, 'within the grace (the next kind of the test reuses it)');
  now += 2000;
  await manager.sweep();
  assert.ok(!manager.state(t.value.id, ME).ok, 'closed: the test is over');
  assert.ok(!memory.alive().includes(t.value.id));
  assert.ok(memory.alive().includes(task.value.id), 'the task’s desktop stays');
});

// R12 -----------------------------------------------------------------------------------------------------------------

test('R12: masking a word at a time equals the byte rule at every alignment; one frame of 1 MB in many chunks reads back', () => {
  const key = Uint8Array.of(0x12, 0x34, 0x56, 0x78);
  for (const off of [0, 1, 2, 3, 5]) {
    for (const len of [0, 3, 15, 16, 17, 1000, 4099]) {
      const raw = Buffer.alloc(off + len + 8);
      for (let i = 0; i < raw.length; i++) raw[i] = (i * 31) & 0xff;
      const want = Buffer.from(raw);
      for (let i = 0; i < len; i++) want[off + i] = (want[off + i] ?? 0) ^ (key[i & 3] ?? 0);
      maskInPlace(raw, off, len, key);
      assert.ok(raw.equals(want), `offset ${String(off)}, ${String(len)} bytes`);
    }
  }
  for (const pre of [undefined, 1]) {
    const payload = Buffer.alloc(1 << 20);
    for (let i = 0; i < payload.length; i++) payload[i] = (i * 7) & 0xff;
    const f = encodeFrame(OP.binary, payload, true, true, pre);
    const got: Buffer[] = [];
    const r = new FrameReader(
      2 << 20,
      fr => got.push(fr.payload),
      code => assert.fail(String(code)),
    );
    for (let at = 0; at < f.length; at += 16_384 + 3) r.push(f.subarray(at, at + 16_384 + 3));
    assert.equal(got.length, 1);
    const want = pre === undefined ? payload : Buffer.concat([Buffer.of(pre), payload]);
    assert.ok(got[0]?.equals(want), 'the payload back, with the prefix byte when one was given');
  }
});

// R18 -----------------------------------------------------------------------------------------------------------------

test('R18: a 429 of the proxy leaves the ticket good; a run refused for two at a time does not use up the rate', async () => {
  const tickets = createTickets({ secret: SECRET, now: Date.now, nonce: () => crypto.randomUUID().replace(/-/g, '') });
  const t = tickets.issue({ owner: ME, workspace: 'b'.repeat(20) });
  assert.ok(tickets.check(t.ticket).ok);
  assert.ok(tickets.check(t.ticket).ok, 'check takes nothing');
  assert.ok(tickets.take(t.ticket).ok);
  const used = tickets.check(t.ticket);
  assert.ok(!used.ok && used.error.params['why'] === 'used');

  // the proxy: a person at the most gets 429 and keeps the ticket for later
  const hang = await silent();
  const upgrade = streamProxy({
    tickets,
    connect: runnerStream({ url: `http://127.0.0.1:${String(hang.port)}`, secret: SECRET, now: Date.now, timeoutMs: 2000 }),
    origins: [],
    perPerson: 1,
  });
  const api = createServer((_q, res) => res.writeHead(404).end());
  api.on('upgrade', (req, socket: Duplex, head: Buffer) => {
    if (!upgrade(req, socket, head)) socket.destroy();
  });
  const apiPort = await listen(api);
  const ask = (ticket: string) =>
    clientHandshake(
      upgradeVia(h =>
        request({
          host: '127.0.0.1',
          port: apiPort,
          path: `/v1/workspaces/stream/kasmvnc?ticket=${encodeURIComponent(ticket)}`,
          headers: h,
          agent: false,
        }),
      ),
    );
  try {
    const first = tickets.issue({ owner: ME, workspace: 'c'.repeat(20), purpose: 'kasmvnc' });
    const second = tickets.issue({ owner: ME, workspace: 'c'.repeat(20), purpose: 'kasmvnc' });
    const pending = ask(first.ticket); // holds the person's one place while the runner hangs
    await sleep(100);
    const refused = await ask(second.ticket);
    assert.ok(!('socket' in refused) && refused.status === 429);
    assert.ok(tickets.check(second.ticket, 'kasmvnc').ok, 'the refused ticket is still good');
    await pending;
  } finally {
    api.closeAllConnections();
    api.close();
    hang.stop();
  }

  // code.run_server: a third run at once is refused before the rate is asked
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: Date.now }, newId: () => crypto.randomUUID() });
  const limiter = memoryRateLimiter({ name: 'code_runs', limit: 30, windowSec: 600 }, Date.now);
  let release: () => void = () => undefined;
  const gate = new Promise<void>(r => {
    release = r;
  });
  handleCodeRunOperations(bus, {
    runner: {
      run: async () => {
        await gate;
        return ok({ phase: 'run', exitCode: 0, stdout: '', stderr: '', truncated: false, timedOut: false, oom: false, wallMs: 1 });
      },
    },
    transact: memoryTenancy(memoryOutbox(Date.now)).transact,
    now: Date.now,
    newId: () => crypto.randomUUID(),
    limiter,
  });
  const job = { language: 'go', files: [{ path: 'main.go', text: 'package main\nfunc main() {}\n' }] };
  const runs = [bus.call('code.run_server', job, me), bus.call('code.run_server', job, me)];
  await sleep(20);
  for (let i = 0; i < 5; i++) {
    const r = await bus.call('code.run_server', job, me);
    assert.ok(!r.ok && r.error.code === 'rate.limited');
  }
  release();
  await Promise.all(runs);
  const left = await limiter.take('code_run:maria');
  assert.equal(left.remaining, 30 - 3, 'only the two runs and this probe counted');
});

test('R18: an open the runner refuses uses no ticket of the person’s 30 a minute', async () => {
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: Date.now }, newId: () => crypto.randomUUID() });
  const ticketLimiter = memoryRateLimiter({ name: 'workspace_tickets', limit: 30, windowSec: 60 }, Date.now);
  handleWorkspaceOperations(bus, {
    runner: {
      open: () => Promise.resolve(err(new NoemaError('runner.busy', 'full', { retryable: true }))),
      state: () => Promise.resolve(err(new NoemaError('workspace.closed', 'gone'))),
      close: () => Promise.resolve(ok(undefined)),
      probe: () => Promise.resolve(err(new NoemaError('workspace.closed', 'gone'))),
      upload: () => Promise.resolve(err(new NoemaError('workspace.closed', 'gone'))),
    },
    tickets: createTickets({ secret: SECRET, now: Date.now, nonce: () => crypto.randomUUID() }),
    transact: memoryTenancy(memoryOutbox(Date.now)).transact,
    now: Date.now,
    newId: () => crypto.randomUUID(),
    ticketLimiter,
  });
  for (let i = 0; i < 3; i++) {
    const r = await bus.call('code.open_workspace', { activityId: 'git-first-commit' }, me);
    assert.ok(!r.ok && r.error.code === 'runner.busy');
  }
  assert.equal((await ticketLimiter.take('workspace_ticket:maria')).remaining, 29);
});

// R19 -----------------------------------------------------------------------------------------------------------------

test('R19: past the most live tickets taken a ticket is refused (retryable), none forgotten; expired ones are forgotten', () => {
  let now = 1_798_100_000_000;
  let n = 0;
  const tickets = createTickets({ secret: SECRET, now: () => now, nonce: () => String(++n).padStart(24, '0'), maxTaken: 3 });
  const issue = () => tickets.issue({ owner: ME, workspace: 'd'.repeat(20) }).ticket;
  const a = issue();
  for (let i = 0; i < 3; i++) assert.ok(tickets.take(i === 0 ? a : issue()).ok);
  const full = tickets.take(issue());
  assert.ok(!full.ok && full.error.code === 'rate.limited' && full.error.retryable);
  const again = tickets.take(a);
  assert.ok(!again.ok && again.error.params['why'] === 'used', 'a taken ticket is never taken twice');
  now += 31_000;
  assert.ok(tickets.take(issue()).ok, 'the expired ones were forgotten');
});

// R26 -----------------------------------------------------------------------------------------------------------------

test('R26: NOEMA_RUNNER_URL is an origin: a path, a query or credentials are refused when the adapters are made', () => {
  assert.equal(runnerOrigin('http://noema-runner.tenant-m4.svc:8790/'), 'http://noema-runner.tenant-m4.svc:8790');
  for (const bad of ['http://x/runner', 'http://x:1/v1', 'http://x/?a=1', 'http://u:p@x', 'ftp://x', 'not a url'])
    assert.throws(() => runnerOrigin(bad), /NOEMA_RUNNER_URL/, bad);
  for (const make of [
    (url: string) => runnerHttp({ url, secret: SECRET, now: Date.now }),
    (url: string) => workspacesHttp({ url, secret: SECRET, now: Date.now }),
    (url: string) => runnerTerminal({ url, secret: SECRET, now: Date.now }),
    (url: string) => runnerStream({ url, secret: SECRET, now: Date.now }),
  ])
    assert.throws(() => make('http://runner:8790/runner'), /NOEMA_RUNNER_URL/);
});

// R27 -----------------------------------------------------------------------------------------------------------------

/** raw HTTP to the runner: the head of the answer, and how many body bytes the runner took before it closed */
function raw(port: number, head: string, body: number): Promise<{ readonly status: number; readonly sent: number; readonly ms: number }> {
  return new Promise(resolve => {
    const t0 = Date.now();
    const s = netConnect(port, '127.0.0.1');
    let got = '';
    let sent = 0;
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      s.destroy();
      resolve({ status: Number(/^HTTP\/1\.1 (\d{3})/.exec(got)?.[1] ?? 0), sent, ms: Date.now() - t0 });
    };
    s.on('data', (b: Buffer) => {
      got += b.toString('latin1');
    });
    s.on('close', finish);
    s.on('error', finish);
    s.write(head);
    const chunk = Buffer.alloc(64 * 1024, 0x61);
    const pump = (): void => {
      while (!done && sent < body) {
        sent += chunk.length;
        if (!s.write(chunk)) {
          s.once('drain', pump);
          return;
        }
      }
    };
    pump();
    setTimeout(finish, 4000);
  });
}

test('R27: a body without a fresh signature, or over its route’s limit, is refused without being read to its end', async () => {
  const r = await runnerOn(memoryWorkspaces());
  try {
    const big = 64 * 1024 * 1024;
    // no signature: refused at once, the 64 MB are not read
    const a = await raw(r.port, `POST /v1/run HTTP/1.1\r\nHost: x\r\nContent-Length: ${String(big)}\r\n\r\n`, big);
    assert.equal(a.status, 401);
    assert.ok(a.sent < 16 * 1024 * 1024, `sent ${String(a.sent)}`);
    // a stale signature: the same
    const stale = signRequest(SECRET, 'POST', '/v1/workspaces', '', Date.now() - 10 * 60_000);
    const b = await raw(
      r.port,
      `POST /v1/workspaces HTTP/1.1\r\nHost: x\r\n${SIGNATURE_HEADER}: ${stale}\r\nContent-Length: ${String(big)}\r\n\r\n`,
      big,
    );
    assert.equal(b.status, 401);
    // a fresh-looking signature and a body said to be over the limit: 413 unread
    const fresh = signRequest(SECRET, 'POST', '/v1/run', '', Date.now());
    const c = await raw(
      r.port,
      `POST /v1/run HTTP/1.1\r\nHost: x\r\n${SIGNATURE_HEADER}: ${fresh}\r\nContent-Length: ${String(MAX_RUN_BODY + 1)}\r\n\r\n`,
      MAX_RUN_BODY + 1,
    );
    assert.equal(c.status, 413);
    // chunked, growing past the limit: cut off once it is over, not read to its end
    const d = await raw(
      r.port,
      `POST /v1/run HTTP/1.1\r\nHost: x\r\n${SIGNATURE_HEADER}: ${signRequest(SECRET, 'POST', '/v1/run', '', Date.now())}\r\nTransfer-Encoding: chunked\r\n\r\n`,
      0,
    );
    assert.ok(d.status === 0 || d.status >= 400, String(d.status));
  } finally {
    await r.stop();
  }
});

// R28 -----------------------------------------------------------------------------------------------------------------

test('R28: a job that waits past its time for a slot is answered runner.busy and never runs', async () => {
  const sandboxes = memorySandboxes({ script: () => ({ exitCode: 0 }), now: Date.now });
  let starts = 0;
  let release: () => void = () => undefined;
  const hold = new Promise<void>(r => {
    release = r;
  });
  const runner = createCodeRunner({
    sandboxes: {
      ...sandboxes,
      start: async spec => {
        starts++;
        if (starts === 1) await hold;
        return sandboxes.start(spec);
      },
    },
    imageOf: l => l.id,
    now: Date.now,
    newId: () => crypto.randomUUID().slice(0, 20),
    maxRuns: 1,
    queue: 4,
    queueWaitMs: 100,
    after: (ms, fn) => {
      const t = setTimeout(fn, ms);
      return () => {
        clearTimeout(t);
      };
    },
  });
  const job = { language: 'go', files: { 'main.go': 'package main\nfunc main() {}\n' } };
  const first = runner.run(job);
  const waited = await runner.run(job);
  assert.ok(!waited.ok && waited.error.code === 'runner.busy');
  assert.equal(runner.load().waiting, 0, 'it left the queue');
  release();
  await first;
  assert.equal(starts, 1, 'the job that gave up never started');
});

// R29 -----------------------------------------------------------------------------------------------------------------

test('R29: the API waits for a new workspace longer than the runner’s worst case; other calls less', () => {
  assert.ok(OPEN_TIMEOUT_MS > KUBE_POD_READY_MS + KUBE_READY_EXEC_MS + 10_000);
  assert.ok(OPEN_TIMEOUT_MS > DOCKER_READY_MS + 10_000);
  assert.ok(OPEN_TIMEOUT_MS - CALL_TIMEOUT_MS > 60_000);
});
