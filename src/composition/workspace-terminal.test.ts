/// <reference types="node" />
/** Terminal workspaces end to end without a container (docs/adr/072 "Phase 4b"): the runner service with memory Workspaces
    behind node:http, the API's bus with code.open_workspace / code.close_workspace over the signed HTTP adapter, the
    one-time ticket, and the API's WebSocket proxy: what the browser types reaches the shell and comes back; a reconnect
    replays what the shell printed; a ticket is taken once; a closed workspace answers workspace.closed; the probe of
    terminal@1 goes through the same runner. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { ownerKey } from '../contracts/workspaces.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { memoryRateLimiter } from '../adapters/memory/rate-limiter.ts';
import { memoryWorkspaces } from '../adapters/memory/workspaces.ts';
import { runnerTerminal, workspacesHttp } from '../adapters/runner-http/workspaces-http.ts';
import { WsConn, clientHandshake, upgradeVia, type WsMessage } from '../adapters/websocket/websocket.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { handleWorkspaceOperations } from '../features/code-runner/application/workspace-ops.ts';
import { createTickets } from '../features/code-runner/application/ticket.ts';
import { createRunnerService } from './runner-node.ts';
import { terminalProxy } from './api-terminal.ts';

const SECRET = 'test-only-runner-key-'.padEnd(40, 'k');
const me: CallContext = { principal: { id: 'maria', kind: 'learner', scopes: ['code:write'] } };
const other: CallContext = { principal: { id: 'nikos', kind: 'learner', scopes: ['code:write'] } };

const listen = async (s: Server): Promise<number> => {
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  return (s.address() as AddressInfo).port;
};

async function setup(o: { origins?: readonly string[]; opens?: number } = {}) {
  let n = 0;
  const memory = memoryWorkspaces({
    run: argv => (argv.join(' ').includes('noema') || argv[0] === '/bin/bash' ? { exitCode: 0, stdout: '' } : { exitCode: 0 }),
  });
  const service = createRunnerService(
    { NOEMA_RUNNER_SECRET: SECRET },
    { workspaces: memory, log: () => undefined, newId: () => `id${String(++n)}` },
  );
  const runnerSrv = createServer((req, res) => {
    service.handle(req, res);
  });
  runnerSrv.on('upgrade', (req, socket, head) => {
    service.upgrade(req, socket, head);
  });
  const runnerUrl = `http://127.0.0.1:${String(await listen(runnerSrv))}`;
  const outbox = memoryOutbox(Date.now);
  const store = memoryTenancy(outbox);
  const tickets = createTickets({ secret: SECRET, now: Date.now, nonce: () => `nonce${String(++n)}`.padEnd(24, '0') });
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: Date.now }, newId: () => `op${String(++n)}` });
  const runner = workspacesHttp({ url: runnerUrl, secret: SECRET, now: Date.now });
  handleWorkspaceOperations(bus, {
    runner,
    tickets,
    transact: store.transact,
    now: Date.now,
    newId: () => `ev${String(++n)}`,
    openLimiter: memoryRateLimiter({ name: 'workspace_opens', limit: o.opens ?? 10, windowSec: 600 }, Date.now),
    ticketLimiter: memoryRateLimiter({ name: 'workspace_tickets', limit: 30, windowSec: 60 }, Date.now),
  });
  const upgrade = terminalProxy({
    tickets,
    connect: runnerTerminal({ url: runnerUrl, secret: SECRET, now: Date.now }),
    origins: o.origins ?? [],
  });
  const apiSrv = createServer((_req, res) => {
    res.writeHead(404).end();
  });
  apiSrv.on('upgrade', (req, socket, head) => {
    if (!upgrade(req, socket, head)) socket.destroy();
  });
  const apiPort = await listen(apiSrv);
  interface Seen {
    text: string;
    messages: unknown[];
    closed: number | null;
  }
  const terminal = async (
    path: string,
    headers: Record<string, string> = {},
  ): Promise<{ readonly refused: { readonly status: number; readonly body: string } } | { readonly conn: WsConn; readonly seen: Seen }> => {
    const r = await clientHandshake(
      upgradeVia(h => request({ host: '127.0.0.1', port: apiPort, path, headers: { ...h, ...headers }, agent: false })),
    );
    if (!('socket' in r)) return { refused: r };
    const conn = new WsConn(r.socket, { role: 'client', maxBytes: 1 << 20, head: r.head });
    const seen: Seen = { text: '', messages: [], closed: null };
    conn.onMessage((m: WsMessage) => {
      if (m.kind === 'binary') seen.text += m.bytes.toString('utf8');
      else seen.messages.push(JSON.parse(m.text));
    });
    conn.onClose(c => {
      seen.closed = c;
    });
    return { conn, seen };
  };
  const stop = async (): Promise<void> => {
    await service.workspaces.closeAll();
    runnerSrv.closeAllConnections();
    apiSrv.closeAllConnections();
    runnerSrv.close();
    apiSrv.close();
  };
  return { bus, memory, outbox, service, runner, terminal, stop };
}

const until = async (f: () => boolean, ms = 3000): Promise<boolean> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (f()) return true;
    await new Promise(r => setTimeout(r, 20));
  }
  return f();
};

interface Opened {
  readonly workspace: { readonly id: string; readonly status: string; readonly activity: string };
  readonly reused: boolean;
  readonly ticket: string;
  readonly path: string;
  readonly expiresAt: number;
}

test('open → ticket → WebSocket through the API: typing reaches the shell, its output comes back; one event, ids only', async () => {
  const h = await setup();
  try {
    const r = await h.bus.call<Opened>(
      'code.open_workspace',
      { activityId: 'git-first-commit', image: 'workspace', files: [{ path: 'project/README.md', text: '# hi\n' }], cwd: 'project' },
      me,
    );
    assert.ok(r.ok, r.ok ? '' : r.error.message);
    const o = r.value.data;
    assert.equal(o.workspace.status, 'on');
    assert.equal(o.reused, false);
    assert.match(o.path, /^\/v1\/workspaces\/terminal\?ticket=v1\./);
    const made = h.memory.made[0];
    assert.ok(made);
    assert.equal(made.files['project/README.md'], '# hi\n');
    assert.ok(made.files['.noema/bashrc'], 'the fixed rc file goes in too');
    assert.deepEqual(made.env, { NOEMA_CWD: 'project' });
    const rows = h.outbox.rows();
    assert.equal(rows.length, 1);
    const [row] = rows;
    assert.ok(row);
    assert.equal(row.event.type, 'noema.code.WorkspaceOpened.v1');
    assert.deepEqual(row.event.data, { workspaceId: o.workspace.id, activityId: 'git-first-commit', image: 'workspace', reused: false });

    const t = await h.terminal(o.path + '&cols=100&rows=30');
    assert.ok('conn' in t, JSON.stringify(t));
    t.conn.sendBinary(Buffer.from('git status\r'));
    assert.ok(await until(() => t.seen.text.includes('git status')), JSON.stringify(t.seen.text));
    assert.ok(
      await until(() => t.seen.messages.some(m => (m as { t: string }).t === 'state')),
      'a state message: ' + JSON.stringify(t.seen),
    );
    t.conn.sendText(JSON.stringify({ t: 'resize', cols: 120, rows: 40 }));
    assert.ok(await until(() => (h.memory.get(o.workspace.id)?.typed ?? '').includes('git status')));
    // the ticket is taken once
    const again = await h.terminal(o.path);
    assert.ok('refused' in again && again.refused.status === 401, 'a ticket works once');
    t.conn.close(1000, '');
  } finally {
    await h.stop();
  }
});

test('reconnect: a new ticket for the same workspace; the shell is the same and what it printed comes back first', async () => {
  const h = await setup();
  try {
    const a = await h.bus.call<Opened>('code.open_workspace', { activityId: 'git-first-commit' }, me);
    assert.ok(a.ok);
    const t1 = await h.terminal(a.value.data.path);
    assert.ok('conn' in t1);
    t1.conn.sendBinary(Buffer.from('echo one\r'));
    assert.ok(await until(() => t1.seen.text.includes('echo one')));
    t1.conn.socket.destroy(); // the network drops
    const b = await h.bus.call<Opened>(
      'code.open_workspace',
      { activityId: 'git-first-commit', workspaceId: a.value.data.workspace.id },
      me,
    );
    assert.ok(b.ok, b.ok ? '' : b.error.message);
    assert.equal(b.value.data.workspace.id, a.value.data.workspace.id);
    assert.equal(b.value.data.reused, true);
    const t2 = await h.terminal(b.value.data.path);
    assert.ok('conn' in t2, JSON.stringify(t2));
    assert.ok(await until(() => t2.seen.text.includes('echo one')), 'the scrollback is replayed');
    assert.equal(h.memory.made.length, 1, 'no second workspace');
    // the same activity without workspaceId gets the open one back
    const c = await h.bus.call<Opened>('code.open_workspace', { activityId: 'git-first-commit' }, me);
    assert.ok(c.ok && c.value.data.workspace.id === a.value.data.workspace.id && c.value.data.reused);
    t2.conn.close(1000, '');
  } finally {
    await h.stop();
  }
});

test('one per learner: another task replaces the first; close removes it; a reconnect then answers workspace.closed', async () => {
  const h = await setup();
  try {
    const a = await h.bus.call<Opened>('code.open_workspace', { activityId: 'git-first-commit' }, me);
    assert.ok(a.ok);
    const t = await h.terminal(a.value.data.path);
    assert.ok('conn' in t);
    const b = await h.bus.call<Opened>('code.open_workspace', { activityId: 'git-branches' }, me);
    assert.ok(b.ok);
    assert.notEqual(b.value.data.workspace.id, a.value.data.workspace.id);
    assert.ok(
      await until(() =>
        t.seen.messages.some(m => (m as { t: string; why?: string }).t === 'closed' && (m as { why: string }).why === 'replaced'),
      ),
    );
    assert.deepEqual(h.memory.alive(), [b.value.data.workspace.id]);
    const gone = await h.bus.call('code.open_workspace', { activityId: 'git-first-commit', workspaceId: a.value.data.workspace.id }, me);
    assert.ok(!gone.ok && gone.error.code === 'workspace.closed', gone.ok ? '' : gone.error.code);
    // someone else's workspace is closed to them, as if it did not exist
    const theirs = await h.bus.call('code.open_workspace', { activityId: 'git-branches', workspaceId: b.value.data.workspace.id }, other);
    assert.ok(!theirs.ok && theirs.error.code === 'workspace.closed');
    const shut = await h.bus.call<{ closed: boolean }>('code.close_workspace', { workspaceId: b.value.data.workspace.id }, me);
    assert.ok(shut.ok && shut.value.data.closed);
    assert.deepEqual(h.memory.alive(), []);
    assert.deepEqual(
      h.outbox.rows().map(r => r.event.type),
      ['noema.code.WorkspaceOpened.v1', 'noema.code.WorkspaceOpened.v1', 'noema.code.WorkspaceClosed.v1'],
    );
  } finally {
    await h.stop();
  }
});

test('the probe through the runner (terminal@1): the owner key is the person’s; files are checked before any call', async () => {
  const h = await setup();
  try {
    const a = await h.bus.call<Opened>('code.open_workspace', { activityId: 'git-first-commit' }, me);
    assert.ok(a.ok);
    const p = await h.runner.probe(a.value.data.workspace.id, ownerKey('maria'));
    assert.ok(p.ok, p.ok ? '' : p.error.message);
    assert.deepEqual(p.value, { files: [], history: [], git: { repos: [] } });
    const notMine = await h.runner.probe(a.value.data.workspace.id, ownerKey('nikos'));
    assert.ok(!notMine.ok && notMine.error.code === 'workspace.closed');
    const bad = await h.bus.call('code.open_workspace', { activityId: 'x-task', files: [{ path: '../etc/passwd', text: '' }] }, me);
    assert.ok(!bad.ok && bad.error.code === 'input.invalid');
    const dot = await h.bus.call('code.open_workspace', { activityId: 'x-task', files: [{ path: '.noema/bashrc', text: '' }] }, me);
    assert.ok(!dot.ok && dot.error.code === 'input.invalid', 'the runner’s own folder is not the task’s');
  } finally {
    await h.stop();
  }
});

test('the proxy refuses: a forged ticket (401), an origin not listed (403), no WebSocket handshake (400)', async () => {
  const h = await setup({ origins: ['https://app.example.test'] });
  try {
    const forged = await h.terminal('/v1/workspaces/terminal?ticket=v1.aaaaaaaaaaaaaaaaaaaaaaaa.' + '0'.repeat(64), {
      origin: 'https://app.example.test',
    });
    assert.ok('refused' in forged && forged.refused.status === 401);
    const a = await h.bus.call<Opened>('code.open_workspace', { activityId: 'git-first-commit' }, me);
    assert.ok(a.ok);
    const wrongOrigin = await h.terminal(a.value.data.path, { origin: 'https://evil.example.test' });
    assert.ok('refused' in wrongOrigin && wrongOrigin.refused.status === 403);
    const good = await h.terminal(a.value.data.path, { origin: 'https://app.example.test' });
    assert.ok('conn' in good, 'the ticket was not spent by the refused origin');
    good.conn.close(1000, '');
  } finally {
    await h.stop();
  }
});

test('no runner: runner.unavailable; the rate of new workspaces per person', async () => {
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: Date.now }, newId: () => 'op' });
  const store = memoryTenancy(memoryOutbox(Date.now));
  handleWorkspaceOperations(bus, { runner: null, tickets: null, transact: store.transact, now: Date.now, newId: () => 'ev' });
  const r = await bus.call('code.open_workspace', { activityId: 'git-first-commit' }, me);
  assert.ok(!r.ok && r.error.code === 'runner.unavailable');
  const h = await setup({ opens: 2 });
  try {
    for (const id of ['a-one', 'a-two']) assert.ok((await h.bus.call('code.open_workspace', { activityId: id }, me)).ok);
    const third = await h.bus.call('code.open_workspace', { activityId: 'a-three' }, me);
    assert.ok(!third.ok && third.error.code === 'rate.limited');
  } finally {
    await h.stop();
  }
});
