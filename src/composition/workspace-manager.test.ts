/// <reference types="node" />
/** The runner's workspace sessions (docs/adr/072 "Phase 4b") on memory Workspaces and a clock the test moves: one per
    learner, the same task back, another task replaces it; the warning 2 min before the idle close, Stay, the idle close and
    the 2 h cap; one shell kept across reconnects (a replaced browser closed 4001), a new shell after `exit`; the probe's
    nonce and timeout; runner.busy at the most, and past an image's own cap (Blender); what a dead runner left removed past its deadline. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownerKey, WORKSPACE_LIM, type TerminalServerMessage } from '../contracts/workspaces.ts';
import { memoryWorkspaces } from '../adapters/memory/workspaces.ts';
import { createWorkspaceManager, type TerminalClient } from '../features/code-runner/application/workspaces.ts';

const ME = ownerKey('maria');
const YOU = ownerKey('nikos');

function setup(
  o: {
    max?: number;
    maxPerImage?: Readonly<Record<string, number>>;
    run?: Parameters<typeof memoryWorkspaces>[0] extends infer P ? (P extends { run?: infer R } ? R : never) : never;
  } = {},
) {
  let now = Date.UTC(2026, 11, 24, 9);
  let n = 0;
  const memory = memoryWorkspaces({ now: () => now, ...(o.run ? { run: o.run } : {}) });
  const manager = createWorkspaceManager({
    workspaces: memory,
    imageOf: i => `noema-run-${i.image}:test`,
    now: () => now,
    newId: () => `ws${String(++n).padStart(18, '0')}`,
    newNonce: () => 'abcdef0123456789abcdef0123456789',
    ...(o.max !== undefined ? { max: o.max } : {}),
    ...(o.maxPerImage !== undefined ? { maxPerImage: o.maxPerImage } : {}),
  });
  return {
    memory,
    manager,
    tick: (ms: number) => {
      now += ms;
    },
    now: () => now,
  };
}

function client() {
  const c = { bytes: '', messages: [] as TerminalServerMessage[], closed: null as null | { code: number; reason: string } };
  const tc: TerminalClient = {
    sendBytes: b => {
      c.bytes += Buffer.from(b).toString('utf8');
      return true;
    },
    onDrain: () => undefined,
    sendMessage: m => c.messages.push(m),
    close: (code, reason) => {
      c.closed = { code, reason };
    },
    pause: () => undefined,
    resume: () => undefined,
  };
  return { c, tc };
}
const flush = () => new Promise(r => setTimeout(r, 5));

test('open: the image, the files with the rc file, limits from the image; the same task back; another task replaces it', async () => {
  const h = setup();
  const a = await h.manager.open({
    owner: ME,
    activity: 'git-first-commit',
    image: 'workspace',
    files: { 'project/a.txt': 'a' },
    cwd: 'project',
  });
  assert.ok(a.ok, a.ok ? '' : a.error.message);
  assert.equal(a.value.status, 'on');
  assert.equal(a.value.idleAt - a.value.startedAt, WORKSPACE_LIM.idleMs);
  assert.equal(a.value.closesAt - a.value.startedAt, WORKSPACE_LIM.maxMs);
  const spec = h.memory.made[0];
  assert.ok(spec);
  assert.equal(spec.image, 'noema-run-workspace:test');
  assert.deepEqual(Object.keys(spec.files).sort(), ['.noema/bashrc', 'project/a.txt']);
  assert.deepEqual(spec.limits, { cpus: 1, memoryMb: 512, pids: 128, homeMb: 256 });
  assert.equal(spec.deadlineAt, a.value.closesAt);
  const again = await h.manager.open({ owner: ME, activity: 'git-first-commit', image: 'workspace' });
  assert.ok(again.ok && again.value.id === a.value.id);
  const theirs = await h.manager.open({ owner: YOU, activity: 'git-first-commit', image: 'workspace' });
  assert.ok(theirs.ok && theirs.value.id !== a.value.id, 'another learner gets their own');
  const b = await h.manager.open({ owner: ME, activity: 'git-branches', image: 'workspace' });
  assert.ok(b.ok && b.value.id !== a.value.id);
  assert.deepEqual([...h.memory.alive()].sort(), [theirs.value.id, b.value.id].sort());
  assert.ok(!h.manager.state(a.value.id, ME).ok, 'the replaced one is closed');
  assert.ok(!h.manager.state(b.value.id, YOU).ok, 'not theirs');
});

test('refused before anything starts: an owner that is no key, an unknown image, a path out of the home', async () => {
  const h = setup();
  for (const input of [
    { owner: 'maria', activity: 'a-task', image: 'workspace' },
    { owner: ME, activity: 'a-task', image: 'windows' },
    { owner: ME, activity: 'a-task', image: 'workspace', files: { '../x': '' } },
    { owner: ME, activity: 'a-task', image: 'workspace', cwd: '/etc' },
  ]) {
    const r = await h.manager.open(input);
    assert.ok(!r.ok && r.error.code === 'input.invalid', JSON.stringify(input));
  }
  assert.equal(h.memory.made.length, 0);
});

test('runner.busy at the most; a workspace that is closed frees its place', async () => {
  const h = setup({ max: 1 });
  const a = await h.manager.open({ owner: ME, activity: 'a-task', image: 'workspace' });
  assert.ok(a.ok);
  const b = await h.manager.open({ owner: YOU, activity: 'a-task', image: 'workspace' });
  assert.ok(!b.ok && b.error.code === 'runner.busy');
  await h.manager.close(a.value.id, ME);
  assert.ok((await h.manager.open({ owner: YOU, activity: 'a-task', image: 'workspace' })).ok);
});

test('Blender desktops have a cap of their own (default 4, within max); the others and the connection test are not held by it', async () => {
  const h = setup();
  const owners = ['a', 'b', 'c', 'd', 'e', 'f'].map(ownerKey);
  for (const o of owners.slice(0, 4)) assert.ok((await h.manager.open({ owner: o, activity: 'mug', image: 'blender' })).ok);
  const fifth = await h.manager.open({ owner: owners[4] ?? '', activity: 'mug', image: 'blender' });
  assert.ok(!fifth.ok && fifth.error.code === 'runner.busy' && fifth.error.retryable && fifth.error.params['image'] === 'blender');
  // another image, and the same learner's Blender task again (their own desktop back), still open
  assert.ok((await h.manager.open({ owner: owners[4] ?? '', activity: 'login', image: 'wireshark' })).ok);
  assert.ok((await h.manager.open({ owner: owners[0] ?? '', activity: 'mug', image: 'blender' })).ok);
  // a Blender desktop replaced by another task frees its place
  assert.ok((await h.manager.open({ owner: owners[1] ?? '', activity: 'shell', image: 'workspace' })).ok);
  assert.ok((await h.manager.open({ owner: owners[5] ?? '', activity: 'mug', image: 'blender' })).ok);
  // NOEMA_RUNNER_MAX_BLENDER (runner-node.ts) sets it
  const one = setup({ maxPerImage: { blender: 1 } });
  assert.ok((await one.manager.open({ owner: ME, activity: 'mug', image: 'blender' })).ok);
  const two = await one.manager.open({ owner: YOU, activity: 'mug', image: 'blender' });
  assert.ok(!two.ok && two.error.code === 'runner.busy');
});

test('the terminal: input reaches the shell; idle warning 2 min before; Stay keeps it; idle close after 15 min', async () => {
  const h = setup();
  const a = await h.manager.open({ owner: ME, activity: 'a-task', image: 'workspace' });
  assert.ok(a.ok);
  const { c, tc } = client();
  const sink = await h.manager.connect(a.value.id, ME, tc, { cols: 90, rows: 20 });
  assert.ok(sink.ok);
  assert.deepEqual(h.memory.get(a.value.id)?.sizes, [{ cols: 90, rows: 20 }]);
  assert.equal(c.messages[0]?.t, 'state');
  sink.value.input(new TextEncoder().encode('ls\r'));
  await flush();
  assert.ok(c.bytes.includes('ls'));
  h.tick(WORKSPACE_LIM.idleMs - WORKSPACE_LIM.warnMs + 1);
  await h.manager.sweep();
  const warn = c.messages.at(-1);
  assert.ok(warn?.t === 'state' && warn.status === 'idle', JSON.stringify(c.messages));
  sink.value.message({ t: 'stay' });
  const back = c.messages.at(-1);
  assert.ok(back?.t === 'state' && back.status === 'on', 'Stay: on again');
  h.tick(WORKSPACE_LIM.idleMs - 1000);
  assert.equal(await h.manager.sweep().then(r => (r.ok ? r.value : -1)), 0, 'not yet');
  h.tick(2000);
  assert.equal(await h.manager.sweep().then(r => (r.ok ? r.value : -1)), 1);
  assert.deepEqual(c.messages.at(-1), { t: 'closed', why: 'idle' });
  assert.equal(c.closed?.code, 4000);
  assert.deepEqual(h.memory.alive(), []);
});

test('the 2 h cap closes it even while the learner types', async () => {
  const h = setup();
  const a = await h.manager.open({ owner: ME, activity: 'a-task', image: 'workspace' });
  assert.ok(a.ok);
  const { c, tc } = client();
  const sink = await h.manager.connect(a.value.id, ME, tc);
  assert.ok(sink.ok);
  for (let t = 0; t < WORKSPACE_LIM.maxMs; t += 10 * 60_000) {
    h.tick(10 * 60_000);
    sink.value.input(new TextEncoder().encode('x'));
    await h.manager.sweep();
  }
  assert.deepEqual(c.messages.at(-1), { t: 'closed', why: 'cap' });
});

test('reconnect: one shell; the replaced browser is closed 4001; the new one gets the scrollback; exit gives a new shell', async () => {
  const h = setup();
  const a = await h.manager.open({ owner: ME, activity: 'a-task', image: 'workspace' });
  assert.ok(a.ok);
  const one = client();
  const s1 = await h.manager.connect(a.value.id, ME, one.tc);
  assert.ok(s1.ok);
  s1.value.input(new TextEncoder().encode('echo one\r'));
  await flush();
  const two = client();
  const s2 = await h.manager.connect(a.value.id, ME, two.tc, { cols: 120, rows: 40 });
  assert.ok(s2.ok);
  assert.equal(one.c.closed?.code, 4001);
  assert.ok(two.c.bytes.includes('echo one'), 'scrollback');
  assert.equal(h.memory.get(a.value.id)?.open, 1, 'the same shell');
  s1.value.input(new TextEncoder().encode('ignored\r'));
  await flush();
  assert.ok(!(h.memory.get(a.value.id)?.typed ?? '').includes('ignored'), 'the replaced browser types nothing');
  s2.value.input(new TextEncoder().encode('exit\r'));
  await flush();
  await flush();
  // the first shell's size, its resize on the reconnect, and the new shell after exit, at the browser's size
  assert.deepEqual(h.memory.get(a.value.id)?.sizes, [
    { cols: 80, rows: 24 },
    { cols: 120, rows: 40 },
    { cols: 120, rows: 40 },
  ]);
  assert.equal(h.memory.get(a.value.id)?.open, 1, 'a new shell after exit');
  s2.value.gone();
});

test('probe: the nonce’s records only; a probe past its time is dependency.timeout; a closed workspace answers workspace.closed', async () => {
  const N = 'abcdef0123456789abcdef0123456789';
  let slow = false;
  const h = setup({
    run: () =>
      slow
        ? { exitCode: null, timedOut: true }
        : { exitCode: 0, stdout: `${N}\tF\tf\t3\tproject/a.txt\0bogus\tF\tf\t1\tx\0${N}\tH\t0\tproject\tgit init\0${N}\tE\0` },
  });
  const a = await h.manager.open({ owner: ME, activity: 'a-task', image: 'workspace' });
  assert.ok(a.ok);
  const p = await h.manager.probe(a.value.id, ME);
  assert.ok(p.ok, p.ok ? '' : p.error.message);
  assert.deepEqual(p.value.files, [{ path: 'project/a.txt', type: 'file', size: 3 }]);
  assert.deepEqual(p.value.history, [{ command: 'git init', exit: 0, cwd: 'project' }]);
  slow = true;
  const t = await h.manager.probe(a.value.id, ME);
  assert.ok(!t.ok && t.error.code === 'dependency.timeout');
  assert.ok(!(await h.manager.probe(a.value.id, YOU)).ok);
  await h.manager.close(a.value.id, ME);
  const gone = await h.manager.probe(a.value.id, ME);
  assert.ok(!gone.ok && gone.error.code === 'workspace.closed');
});

test('sweep: a workspace this runner does not hold (a runner before it left it) is removed at once, whatever its deadline (R2)', async () => {
  const h = setup();
  const spec = {
    id: 'orphan00000000000000',
    image: 'x',
    files: {},
    limits: { cpus: 1, memoryMb: 64, pids: 16, homeMb: 16 },
    deadlineAt: h.now() + 2 * 60 * 60_000,
  };
  assert.ok((await h.memory.create(spec)).ok);
  const mine = await h.manager.open({ owner: ME, activity: 'git-first-commit', image: 'workspace' });
  assert.ok(mine.ok);
  await h.manager.sweep();
  assert.deepEqual(h.memory.alive(), [mine.value.id], 'the orphan went, the session stays');
});
