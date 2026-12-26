/// <reference types="node" />
/** Who may open which workspace, and who gets TURN credentials (docs/adr/072 "Review 1", review R7, R8, R15): a published
    pack's task is opened as its pack names it, never as the device says; a local pack's desktop only where the deployment
    allows; desktops have their own rate per person; code.stream_ice only for the person's own open desktop that offers
    selkies, with one username per desktop good until it closes; the owner key is keyed with the API's secret. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoemaError } from '../kernel/errors.ts';
import { err, ok } from '../kernel/result.ts';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { DESKTOP_LIM, desktopPolicy, type DesktopPolicy } from '../contracts/desktops.ts';
import { ownerKey, ownerKeyer, type WorkspaceState } from '../contracts/workspaces.ts';
import type { WorkspaceRunner } from '../ports/workspaces.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { memoryRateLimiter } from '../adapters/memory/rate-limiter.ts';
import { memoryToolTasks } from '../adapters/memory/tool-tasks.ts';
import { turnCredential, turnRest } from '../adapters/turn/rest.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { handleWorkspaceOperations } from '../features/code-runner/application/workspace-ops.ts';
import { createTickets } from '../features/code-runner/application/ticket.ts';

const SECRET = 'test-only-runner-key-'.padEnd(40, 'k');
const TURN_SECRET = 'test-only-turn-key-'.padEnd(40, 't');
const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';
const me: CallContext = { principal: { id: 'maria', kind: 'learner', scopes: ['code:write'] } };
const other: CallContext = { principal: { id: 'nikos', kind: 'learner', scopes: ['code:write'] } };

const task = (id: string, tool: string, workspace?: unknown) => ({
  id,
  runtime: 'tool-task@1',
  tool,
  environments: ['workspace'],
  goal: 'g',
  steps: [],
  checks: [{ id: 'c', path: 'files[path=a]', op: 'exists' }],
  ...(workspace ? { workspace } : {}),
});
const PACK = {
  id: 'tools-101',
  activities: {
    format: 'noema.activities/v1',
    items: [
      task('git-first-commit', 'terminal@1', { image: 'workspace', files: { 'notes/a.md': '# a\n' }, cwd: 'notes' }),
      task('blender-first-cube', 'desktop@1', { image: 'desktop' }),
      task('orders', 'databricks@1'),
      task('wrong-kind', 'terminal@1', { image: 'desktop' }),
    ],
  },
};

/** a runner in memory: one workspace per owner, the state only to its owner (as the real one answers) */
function fakeRunner(now: () => number) {
  const ws = new Map<string, WorkspaceState & { owner: string; files?: Readonly<Record<string, string>>; cwd?: string }>();
  let n = 0;
  const runner: WorkspaceRunner = {
    open(input) {
      const desktop = input.image === 'desktop';
      const id = `w${String(++n).padStart(19, '0')}`;
      const t = now();
      const s = {
        id,
        owner: input.owner,
        status: 'on' as const,
        image: input.image,
        activity: input.activity,
        startedAt: t,
        lastActiveAt: t,
        idleAt: t + 15 * 60_000,
        closesAt: t + (input.capMs ?? 2 * 60 * 60_000),
        kind: desktop ? ('desktop' as const) : ('terminal' as const),
        ...(desktop ? { streams: input.streams ?? ['kasmvnc'] } : {}),
        ...(input.files ? { files: input.files } : {}),
        ...(input.cwd !== undefined ? { cwd: input.cwd } : {}),
      };
      ws.set(id, s);
      return Promise.resolve(ok(s));
    },
    state(id, owner) {
      const s = ws.get(id);
      return Promise.resolve(
        s && s.owner === owner ? ok(s) : err(new NoemaError('workspace.closed', 'closed', { params: { why: 'closed' } })),
      );
    },
    close(id) {
      ws.delete(id);
      return Promise.resolve(ok(undefined));
    },
    probe() {
      return Promise.resolve(err(new NoemaError('internal.unexpected', 'no probe here')));
    },
    upload() {
      return Promise.resolve(err(new NoemaError('internal.unexpected', 'no upload here')));
    },
  };
  return { runner, ws };
}

function setup(o: { desktops?: DesktopPolicy; published?: boolean; turn?: boolean; desktopLimit?: number; keyed?: boolean } = {}) {
  let n = 0;
  let clock = 1_798_100_000_000;
  const now = (): number => clock;
  const { runner, ws } = fakeRunner(now);
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now }, newId: () => `op${String(++n)}` });
  const store = memoryTenancy(memoryOutbox(now));
  handleWorkspaceOperations(bus, {
    runner,
    tickets: createTickets({ secret: SECRET, now, nonce: () => `nonce${String(++n)}`.padEnd(24, '0') }),
    transact: store.transact,
    now,
    newId: () => `ev${String(++n)}`,
    openLimiter: memoryRateLimiter({ name: 'workspace_opens', limit: 100, windowSec: 600 }, now),
    ticketLimiter: memoryRateLimiter({ name: 'workspace_tickets', limit: 100, windowSec: 60 }, now),
    desktopLimiter: memoryRateLimiter({ name: 'workspace_desktops', limit: o.desktopLimit ?? 100, windowSec: 3600 }, now),
    turn: o.turn === false ? null : turnRest({ secret: TURN_SECRET, urls: ['turn:turn.example.org:3478?transport=udp'] }),
    ...(o.published === false ? {} : { published: memoryToolTasks({ [`${PUBLISHER}/tools-101`]: PACK }) }),
    ...(o.desktops ? { desktops: o.desktops } : {}),
    ...(o.keyed ? { ownerKey: ownerKeyer(SECRET) } : {}),
  });
  return { bus, ws, tick: (ms: number) => (clock += ms) };
}

const pub = { publisher: PUBLISHER, subject: 'tools-101' };

test('R7: a published task opens the image, files and folder its pack names, not what the device sends', async () => {
  const t = setup();
  const r = await t.bus.call(
    'code.open_workspace',
    { activityId: 'git-first-commit', ...pub, image: 'bash', files: [{ path: 'evil.sh', text: 'x' }], cwd: 'elsewhere' },
    me,
  );
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  const made = [...t.ws.values()][0];
  assert.ok(made);
  assert.equal(made.image, 'workspace');
  assert.deepEqual(made.files, { 'notes/a.md': '# a\n' });
  assert.equal(made.cwd, 'notes');
  const desk = await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', ...pub, kind: 'desktop' }, me);
  assert.ok(desk.ok, desk.ok ? '' : desk.error.message);
  assert.equal((desk.value.data as { workspace: { image: string } }).workspace.image, 'desktop');
});

test('R7: no such published task, another tool, an image of the wrong kind, no source: input.constraint, nothing opened', async () => {
  for (const [activityId, o, reason] of [
    ['nope', {}, 'no-task'],
    ['orders', {}, 'no-task'],
    ['wrong-kind', {}, 'no-task'],
    ['git-first-commit', { published: false }, 'no-source'],
  ] as const) {
    const t = setup(o);
    const r = await t.bus.call('code.open_workspace', { activityId, ...pub }, me);
    assert.ok(!r.ok, activityId);
    assert.equal(r.error.code, 'input.constraint', activityId);
    assert.equal(r.error.params['rule'], 'workspace.published');
    assert.equal(r.error.params['reason'], reason, activityId);
    assert.equal(t.ws.size, 0);
  }
  const t = setup();
  const half = await t.bus.call('code.open_workspace', { activityId: 'git-first-commit', publisher: PUBLISHER }, me);
  assert.ok(!half.ok && half.error.code === 'input.invalid', 'publisher without subject');
});

test('R7: a local pack: a terminal opens; a desktop only where NOEMA_RUNNER_DESKTOPS allows it (published by default)', async () => {
  assert.equal(desktopPolicy(undefined), 'published');
  assert.equal(desktopPolicy('junk'), 'published');
  assert.equal(desktopPolicy('all'), 'all');
  assert.equal(desktopPolicy('off'), 'off');
  const byDefault = setup();
  const term = await byDefault.bus.call('code.open_workspace', { activityId: 'my-own-task', image: 'bash' }, me);
  assert.ok(term.ok, 'a local terminal task');
  const local = await byDefault.bus.call('code.open_workspace', { activityId: 'my-own-cube', kind: 'desktop' }, me);
  assert.ok(!local.ok && local.error.code === 'input.constraint' && local.error.params['reason'] === 'local');
  const test1 = await byDefault.bus.call('code.stream_test', { purpose: 'kasmvnc' }, me);
  assert.ok(test1.ok, 'Test my connection stays while desktops are on');

  const all = setup({ desktops: 'all' });
  assert.ok((await all.bus.call('code.open_workspace', { activityId: 'my-own-cube', kind: 'desktop' }, me)).ok);

  const off = setup({ desktops: 'off' });
  for (const [op, input] of [
    ['code.open_workspace', { activityId: 'blender-first-cube', ...pub, kind: 'desktop' }],
    ['code.stream_test', { purpose: 'kasmvnc' }],
  ] as const) {
    const r = await off.bus.call(op, input, me);
    assert.ok(!r.ok && r.error.code === 'input.constraint' && r.error.params['rule'] === 'workspace.desktops', op);
  }
  assert.ok((await off.bus.call('code.open_workspace', { activityId: 'git-first-commit', ...pub }, me)).ok, 'terminals stay');
});

test('R7: desktops, the test’s included, have a rate of their own per person', async () => {
  const t = setup({ desktopLimit: 2 });
  assert.ok((await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', ...pub, kind: 'desktop' }, me)).ok);
  assert.ok((await t.bus.call('code.stream_test', { purpose: 'kasmvnc' }, me)).ok);
  const third = await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', ...pub, kind: 'desktop' }, me);
  assert.ok(!third.ok && third.error.code === 'rate.limited');
  assert.ok((await t.bus.call('code.open_workspace', { activityId: 'git-first-commit', ...pub }, me)).ok, 'a terminal is not one');
  assert.ok((await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', ...pub, kind: 'desktop' }, other)).ok);
});

test('R8, R4: TURN credentials only for the person’s own open selkies desktop, one username per desktop, good until it closes', async () => {
  const t = setup();
  const nothing = await t.bus.call('code.stream_ice', {}, me);
  assert.ok(!nothing.ok && nothing.error.code === 'input.invalid', 'no desktop named: refused by the schema');
  const desk = await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', ...pub, kind: 'desktop' }, me);
  assert.ok(desk.ok);
  const d = desk.value.data as { workspaceId: string; workspace: { closesAt: number } };
  const ice = await t.bus.call('code.stream_ice', { workspaceId: d.workspaceId }, me);
  assert.ok(ice.ok, ice.ok ? '' : ice.error.message);
  const v = ice.value.data as { iceServers: { username: string; credential: string }[]; expiresAt: number };
  const s = v.iceServers[0];
  assert.ok(s);
  assert.equal(v.expiresAt, d.workspace.closesAt + DESKTOP_LIM.iceMarginMs, 'good while the desktop is open, and a margin');
  assert.equal(s.username, `${String(v.expiresAt / 1000)}:b${ownerKey('maria').slice(0, 16)}`);
  assert.ok(!s.username.includes('maria'));
  assert.equal(s.credential, turnCredential(TURN_SECRET, s.username));
  t.tick(30 * 60_000);
  const later = await t.bus.call('code.stream_ice', { workspaceId: d.workspaceId }, me);
  assert.ok(later.ok);
  assert.equal(
    (later.value.data as { iceServers: { username: string }[] }).iceServers[0]?.username,
    s.username,
    'the same username: coturn’s user-quota counts per person, not per call',
  );
  const theirs = await t.bus.call('code.stream_ice', { workspaceId: d.workspaceId }, other);
  assert.ok(!theirs.ok && theirs.error.code === 'workspace.closed', 'another person’s desktop');
  const term = await t.bus.call('code.open_workspace', { activityId: 'git-first-commit', ...pub }, me);
  assert.ok(term.ok);
  const onTerminal = await t.bus.call('code.stream_ice', { workspaceId: (term.value.data as { workspaceId: string }).workspaceId }, me);
  assert.ok(!onTerminal.ok && onTerminal.error.code === 'input.invalid', 'a terminal serves no selkies');
  const noTurn = setup({ turn: false });
  const empty = await noTurn.bus.call('code.stream_ice', { workspaceId: d.workspaceId }, me);
  assert.ok(empty.ok && (empty.value.data as { iceServers: unknown[] }).iceServers.length === 0, 'no TURN server: no servers');
});

test('R8: a desktop with only KasmVNC gets no TURN credentials; never longer than DESKTOP_LIM.iceMaxMs', async () => {
  const t = setup({ turn: true });
  // a desktop opened while the API had no TURN would offer kasmvnc only: the fake runner opens it so with streams
  const st = await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', ...pub, kind: 'desktop' }, me);
  assert.ok(st.ok);
  const id = (st.value.data as { workspaceId: string }).workspaceId;
  const w = t.ws.get(id);
  assert.ok(w);
  t.ws.set(id, { ...w, streams: ['kasmvnc'] });
  const r = await t.bus.call('code.stream_ice', { workspaceId: id }, me);
  assert.ok(!r.ok && r.error.code === 'input.invalid');
  t.ws.set(id, { ...w, closesAt: w.closesAt + 10 * 60 * 60_000 });
  const capped = await t.bus.call('code.stream_ice', { workspaceId: id }, me);
  assert.ok(capped.ok);
  assert.ok((capped.value.data as { expiresAt: number }).expiresAt <= 1_798_100_000_000 + DESKTOP_LIM.iceMaxMs);
});

test('R15: the owner key is keyed with the API’s secret; the runner holds that key, never the id or the public hash', async () => {
  const keyed = ownerKeyer(SECRET);
  assert.match(keyed('maria'), /^[0-9a-f]{64}$/);
  assert.notEqual(keyed('maria'), ownerKey('maria'), 'not the public, unkeyed hash');
  assert.notEqual(ownerKeyer('another-secret-'.padEnd(40, 'x'))('maria'), keyed('maria'), 'another deployment, another key');
  assert.equal(keyed('maria'), ownerKeyer(SECRET)('maria'), 'stable');
  const t = setup({ keyed: true });
  const r = await t.bus.call('code.open_workspace', { activityId: 'git-first-commit', ...pub }, me);
  assert.ok(r.ok);
  assert.equal([...t.ws.values()][0]?.owner, keyed('maria'));
  const desk = await t.bus.call('code.open_workspace', { activityId: 'blender-first-cube', ...pub, kind: 'desktop' }, me);
  assert.ok(desk.ok);
  const ice = await t.bus.call('code.stream_ice', { workspaceId: (desk.value.data as { workspaceId: string }).workspaceId }, me);
  assert.ok(ice.ok);
  const username = (ice.value.data as { iceServers: { username: string }[] }).iceServers[0]?.username ?? '';
  assert.ok(username.endsWith(`:b${keyed('maria').slice(0, 16)}`), 'the TURN label is a prefix of the keyed owner key');
});
