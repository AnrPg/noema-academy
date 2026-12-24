/// <reference types="node" />
/** The second review of phase 4 (docs/adr/072 "After the second review"), its findings proved fixed: a browser that resets
    its connection while the API asks the runner (S1: the process lives, the person's count is freed, bytes before the 101
    are capped), input to a shell that reads none (S2: the browser is read no more until the TTY drains), the scrollback as a
    ring (S3: no chunk the shell printed is kept), a Docker Engine that never answers (S4), open_workspace's published time
    (S8) and the buckets looked at before any is taken (S10). The reviewer's probes (/tmp/probe2: proxy-rst.ts,
    proxy-rst-stream.ts, inflood.mjs, scroll.ts) made permanent; tests/runner_workspace.js floods a real shell too. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { connect as netConnect, createServer as netServer, type AddressInfo, type Socket } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import type { Duplex } from 'node:stream';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { ownerKey, WORKSPACE_BASHRC } from '../contracts/workspaces.ts';
import { ok, err } from '../kernel/result.ts';
import { NoemaError } from '../kernel/errors.ts';
import type { TerminalStream, Workspaces } from '../ports/workspaces.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { memoryRateLimiter } from '../adapters/memory/rate-limiter.ts';
import { memoryWorkspaces } from '../adapters/memory/workspaces.ts';
import { memoryWorkspaceRunner } from '../adapters/memory/workspace-runner.ts';
import { OPEN_TIMEOUT_MS } from '../adapters/runner-http/workspaces-http.ts';
import { dockerWorkspaces } from '../adapters/sandboxes/docker-workspaces.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { handleWorkspaceOperations } from '../features/code-runner/application/workspace-ops.ts';
import { createTickets } from '../features/code-runner/application/ticket.ts';
import { createWorkspaceManager, SCROLLBACK_BYTES, type TerminalClient } from '../features/code-runner/application/workspaces.ts';
import { EARLY_BYTES, terminalProxy } from './api-terminal.ts';
import { streamProxy } from './api-stream.ts';

const SECRET = 'test-only-runner-key-'.padEnd(40, 'k');
const ME = ownerKey('maria');
const me: CallContext = { principal: { id: 'maria', kind: 'learner', scopes: ['code:write'] } };
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const listen = async (s: Server): Promise<number> => {
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  return (s.address() as AddressInfo).port;
};

// S1 ------------------------------------------------------------------------------------------------------------------

/** the API's upgrade handler with a proxy whose runner answers `answer` after `ms`; perPerson 1 */
async function apiWith(kind: 'terminal' | 'stream', ms: number, answer: { status: number }) {
  const tickets = createTickets({ secret: SECRET, now: Date.now, nonce: () => crypto.randomUUID().replace(/-/g, '') });
  const refused = (): Promise<{ readonly ok: false; readonly status: number; readonly body: string }> =>
    new Promise(r =>
      setTimeout(() => {
        r({ ok: false, status: answer.status, body: 'x' });
      }, ms),
    );
  let asked = 0;
  const upgrade =
    kind === 'terminal'
      ? terminalProxy({
          tickets,
          connect: () => {
            asked++;
            return refused();
          },
          origins: [],
          perPerson: 1,
        })
      : streamProxy({
          tickets,
          connect: () => {
            asked++;
            return refused();
          },
          origins: [],
          perPerson: 1,
        });
  const api = createServer((_q, res) => res.writeHead(404).end());
  api.on('upgrade', (req, socket: Duplex, head: Buffer) => {
    if (!upgrade(req, socket, head)) socket.destroy();
  });
  const port = await listen(api);
  const path = (): string => {
    const t =
      kind === 'terminal'
        ? tickets.issue({ owner: ME, workspace: 'a'.repeat(20) })
        : tickets.issue({ owner: ME, workspace: 'a'.repeat(20), purpose: 'kasmvnc' });
    return kind === 'terminal' ? `/v1/workspaces/terminal?ticket=${t.ticket}` : `/v1/workspaces/stream/kasmvnc?ticket=${t.ticket}`;
  };
  /** a raw client: the upgrade request, then what `then` does with the socket; resolves with what the API answered */
  const raw = (then: (s: Socket) => void): Promise<string> =>
    new Promise(resolve => {
      let got = '';
      const s = netConnect(port, '127.0.0.1', () => {
        s.write(
          `GET ${path()} HTTP/1.1\r\nHost: api\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\n` +
            'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
        );
        then(s);
      });
      s.on('data', (c: Buffer) => {
        got += c.toString('latin1');
      });
      s.on('error', () => undefined);
      s.on('close', () => {
        resolve(got);
      });
    });
  return {
    raw,
    asked: () => asked,
    stop: () => {
      api.closeAllConnections();
      api.close();
    },
  };
}

for (const kind of ['terminal', 'stream'] as const) {
  test(`S1: a browser that resets its connection while the ${kind} proxy asks the runner: the API lives, the count is freed`, async () => {
    const thrown: unknown[] = [];
    const catcher = (e: unknown): void => {
      thrown.push(e);
    };
    process.on('uncaughtException', catcher);
    const a = await apiWith(kind, 400, { status: 410 });
    try {
      // the reviewer's probe (proxy-rst.ts, proxy-rst-stream.ts): the upgrade, then an RST while the runner is asked
      await a.raw(s => {
        setTimeout(() => {
          s.resetAndDestroy();
        }, 100);
      });
      await sleep(600);
      assert.deepEqual(thrown, [], 'nothing was thrown in the process');
      assert.equal(a.asked(), 1);
      // the person's one place is free again: the next upgrade reaches the runner (410), not 429
      const next = await a.raw(() => undefined);
      assert.match(next, /^HTTP\/1\.1 410 /, next.slice(0, 80));
    } finally {
      process.off('uncaughtException', catcher);
      a.stop();
    }
  });

  test(`S1: bytes a browser sends before its 101 on the ${kind} route are kept up to EARLY_BYTES, then it is cut`, async () => {
    const a = await apiWith(kind, 1500, { status: 410 });
    try {
      const t0 = Date.now();
      const got = await a.raw(s => {
        const flood = Buffer.alloc(16 * 1024, 0x61);
        const pump = (): void => {
          while (!s.destroyed && s.write(flood));
        };
        s.on('drain', pump);
        pump();
      });
      assert.equal(got, '', 'cut, no answer');
      assert.ok(Date.now() - t0 < 1400, 'cut before the runner answered');
    } finally {
      a.stop();
    }
    assert.ok(EARLY_BYTES <= 64 * 1024);
  });
}

// S2 ------------------------------------------------------------------------------------------------------------------

/** a terminal whose TTY takes `room` bytes, then answers false until drain() */
function stuckTerminal(room: number) {
  const c = { taken: 0, drains: [] as (() => void)[], data: [] as ((b: Uint8Array) => void)[] };
  const term: TerminalStream = {
    write(b) {
      c.taken += b.length;
      return c.taken <= room;
    },
    onData: l => c.data.push(l),
    onEnd: () => undefined,
    onDrain: l => c.drains.push(l),
    pause: () => undefined,
    resume: () => undefined,
    resize: () => undefined,
    close: () => undefined,
  };
  return {
    c,
    term,
    drain: () => {
      c.taken = 0;
      for (const l of c.drains) l();
    },
  };
}

function managerWith(attach: () => TerminalStream) {
  const base = memoryWorkspaces();
  const ws: Workspaces = {
    ...base,
    attach: async (id, a) => ((await base.attach(id, a)).ok ? ok(attach()) : err(new NoemaError('workspace.closed', 'x'))),
  };
  let n = 0;
  return createWorkspaceManager({
    workspaces: ws,
    imageOf: i => i.image,
    now: Date.now,
    newId: () => `w${String(++n)}`.padEnd(20, '0'),
    newNonce: () => '0'.repeat(32),
  });
}

function countingClient() {
  const c = { pauses: 0, resumes: 0, bytes: 0 };
  const client: TerminalClient = {
    sendBytes: b => {
      c.bytes += b.length;
      return true;
    },
    onDrain: () => undefined,
    sendMessage: () => undefined,
    close: () => undefined,
    pause: () => {
      c.pauses++;
    },
    resume: () => {
      c.resumes++;
    },
  };
  return { c, client };
}

test('S2: a shell that takes no more input pauses the browser until its TTY drains (inflood.mjs, in memory)', async () => {
  const t = stuckTerminal(64 * 1024);
  const m = managerWith(() => t.term);
  const o = await m.open({ owner: ME, activity: 'sleep-forever', image: 'workspace' });
  assert.ok(o.ok);
  const { c, client } = countingClient();
  const sink = await m.connect(o.value.id, ME, client);
  assert.ok(sink.ok);
  const chunk = new Uint8Array(32 * 1024);
  sink.value.input(chunk);
  sink.value.input(chunk);
  assert.equal(c.pauses, 0, 'the TTY still took them');
  sink.value.input(chunk);
  assert.equal(c.pauses, 1, 'full: the browser is read no more');
  sink.value.input(chunk); // a frame that was already read
  assert.equal(c.pauses, 1, 'paused once');
  t.drain();
  assert.equal(c.resumes, 1, 'drained: the browser is read again');
  sink.value.input(chunk);
  assert.equal(c.pauses, 1);
  // a new browser starts reading; the one before was paused
  sink.value.input(chunk);
  sink.value.input(chunk);
  assert.equal(c.pauses, 2);
  const b = countingClient();
  const sink2 = await m.connect(o.value.id, ME, b.client);
  assert.ok(sink2.ok);
  t.drain();
  assert.equal(b.c.resumes, 0, 'the new browser was never paused');
  assert.equal(c.resumes, 1, 'the old one is gone');
  await m.closeAll();
});

// S3 ------------------------------------------------------------------------------------------------------------------

test('S3: the scrollback keeps bytes, not the chunks the shell printed (scroll.ts: 65 536 chunks of one byte)', async () => {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc') as () => void;
  const data: ((b: Uint8Array) => void)[] = [];
  const term: TerminalStream = {
    write: () => true,
    onData: l => data.push(l),
    onEnd: () => undefined,
    onDrain: () => undefined,
    pause: () => undefined,
    resume: () => undefined,
    resize: () => undefined,
    close: () => undefined,
  };
  const m = managerWith(() => term);
  const o = await m.open({ owner: ME, activity: 'dots-slowly', image: 'workspace' });
  assert.ok(o.ok);
  const first = countingClient();
  const sink = await m.connect(o.value.id, ME, first.client);
  assert.ok(sink.ok);
  const refs: WeakRef<Uint8Array>[] = [];
  // the shell prints 70 000 single bytes (the scrollback's 64 KB and more), each in a buffer of its own
  const N = SCROLLBACK_BYTES + 4464;
  const print = (): void => {
    for (let i = 0; i < N; i++) {
      const b = new Uint8Array(new ArrayBuffer(1));
      b[0] = 0x30 + (i % 10);
      if (i % 64 === 0) refs.push(new WeakRef(b));
      for (const l of data) l(b);
    }
  };
  print();
  sink.value.gone();
  await sleep(0);
  gc();
  await sleep(0);
  gc();
  const alive = refs.filter(r => r.deref() !== undefined).length;
  assert.equal(alive, 0, `${String(alive)} of ${String(refs.length)} chunks are still held`);
  // a reconnect gets the last 64 KB, in order
  let replay = new Uint8Array(0);
  const again: TerminalClient = {
    ...countingClient().client,
    sendBytes: b => {
      replay = new Uint8Array(b);
      return true;
    },
  };
  assert.ok((await m.connect(o.value.id, ME, again)).ok);
  assert.equal(replay.length, SCROLLBACK_BYTES);
  for (let k = 0; k < replay.length; k++) {
    const i = N - SCROLLBACK_BYTES + k;
    if (replay[k] !== 0x30 + (i % 10)) assert.fail(`byte ${String(k)} of the replay`);
  }
  // and a chunk larger than the scrollback keeps its end
  const big = new Uint8Array(SCROLLBACK_BYTES * 2).map((_, i) => i % 251);
  for (const l of data) l(big);
  assert.ok((await m.connect(o.value.id, ME, again)).ok);
  assert.deepEqual(replay, big.subarray(SCROLLBACK_BYTES));
  await m.closeAll();
});

// S4 ------------------------------------------------------------------------------------------------------------------

test('S4: a Docker Engine that takes the call and never answers: create fails within its time', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'noema-engine-'));
  const sock = join(dir, 'docker.sock');
  const held: Socket[] = [];
  const engine = netServer(s => held.push(s));
  await new Promise<void>(r => engine.listen(sock, r));
  try {
    const ws = dockerWorkspaces({ socketPath: sock, now: Date.now, callMs: 200 });
    const made = ws.create({
      id: 'h'.repeat(20),
      image: 'noema-run-workspace:local',
      files: { '.noema/bashrc': WORKSPACE_BASHRC },
      env: { NOEMA_CWD: '' },
      limits: { cpus: 1, memoryMb: 256, pids: 64, homeMb: 32 },
      deadlineAt: Date.now() + 60_000,
    });
    const r = await Promise.race([made, sleep(3000).then(() => 'hung' as const)]);
    assert.notEqual(r, 'hung', 'create still waits');
    assert.ok(r !== 'hung' && !r.ok && r.error.code === 'sandbox.failed', JSON.stringify(r));
    const listed = await Promise.race([ws.list(), sleep(3000).then(() => 'hung' as const)]);
    assert.ok(listed !== 'hung' && !listed.ok);
  } finally {
    for (const s of held) s.destroy();
    engine.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// S8 ------------------------------------------------------------------------------------------------------------------

test('S8: code.open_workspace publishes a time above the API’s own wait for the runner', () => {
  const op = defaultRegistry().describe('code.open_workspace');
  assert.ok(op.ok);
  assert.ok(op.value.capabilities.timeoutMs > OPEN_TIMEOUT_MS, `${String(op.value.capabilities.timeoutMs)} ≤ ${String(OPEN_TIMEOUT_MS)}`);
});

// S10 -----------------------------------------------------------------------------------------------------------------

test('S10: a desktop refused by its own bucket costs no open; a learner out of tickets is told before anything opens', async () => {
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: Date.now }, newId: () => crypto.randomUUID() });
  const openLimiter = memoryRateLimiter({ name: 'workspace_opens', limit: 10, windowSec: 600 }, Date.now);
  const desktopLimiter = memoryRateLimiter({ name: 'workspace_desktops', limit: 1, windowSec: 3600 }, Date.now);
  const ticketLimiter = memoryRateLimiter({ name: 'workspace_tickets', limit: 30, windowSec: 60 }, Date.now);
  const runner = memoryWorkspaceRunner();
  let opens = 0;
  handleWorkspaceOperations(bus, {
    runner: {
      ...runner,
      open: input => {
        opens++;
        return runner.open(input);
      },
    },
    tickets: createTickets({ secret: SECRET, now: Date.now, nonce: () => crypto.randomUUID() }),
    transact: memoryTenancy(memoryOutbox(Date.now)).transact,
    now: Date.now,
    newId: () => crypto.randomUUID(),
    openLimiter,
    desktopLimiter,
    ticketLimiter,
    desktops: 'all',
  });
  const one = await bus.call('code.open_workspace', { activityId: 'blender-cube', image: 'desktop' }, me);
  assert.ok(one.ok, one.ok ? '' : one.error.message);
  const two = await bus.call('code.open_workspace', { activityId: 'gimp-layers', image: 'desktop' }, me);
  assert.ok(!two.ok && two.error.code === 'rate.limited');
  assert.equal((await openLimiter.take('workspace_open:maria', 0)).remaining, 9, 'the refused desktop took no open');
  // out of tickets: refused before the runner opens anything
  await ticketLimiter.take('workspace_ticket:maria', 30);
  const before = opens;
  const t = await bus.call('code.open_workspace', { activityId: 'git-first-commit' }, me);
  assert.ok(!t.ok && t.error.code === 'rate.limited');
  assert.equal(opens, before, 'no workspace opened for a ticket that cannot be issued');
  assert.equal((await openLimiter.take('workspace_open:maria', 0)).remaining, 9);
});
