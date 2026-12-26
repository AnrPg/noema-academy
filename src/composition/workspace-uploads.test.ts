/// <reference types="node" />
/** Phase 5 (docs/adr/072 "Phase 5"): code.open_workspace of a published Blender or Wireshark task opens the desktop with
    the file its program opens and how many files follow, then reads its starting files (workspace.blobs) from the published
    pack (after the policy and rate checks, and only for a desktop that needs them: review P9) and uploads them (runner.busy
    tried again, all within UPLOAD_BUDGET_MS: review P10), closes a desktop whose files could not be read or uploaded, uploads
    nothing into a workspace that was open already with all its files, and sends them again to one whose uploads were cut
    (review P8). The tools and their images come from TOOL_CATALOG. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoemaError } from '../kernel/errors.ts';
import { err } from '../kernel/result.ts';
import { sha256Hex } from '../kernel/bytes.ts';
import { defaultRegistry } from '../contracts/operations/index.ts';
import type { WorkspaceRunner } from '../ports/workspaces.ts';
import type { RateLimiter } from '../ports/rate-limit.ts';
import { memoryOutbox } from '../adapters/memory/dispatch.ts';
import { memoryTenancy } from '../adapters/memory/tenancy.ts';
import { memoryToolTasks } from '../adapters/memory/tool-tasks.ts';
import { memoryToolFiles } from '../adapters/memory/tool-files.ts';
import { memoryWorkspaceRunner } from '../adapters/memory/workspace-runner.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { UNREADABLE_MS, handleWorkspaceOperations } from '../features/code-runner/application/workspace-ops.ts';
import { createTickets } from '../features/code-runner/application/ticket.ts';

const SECRET = 'test-only-runner-key-'.padEnd(40, 'k');
const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';
const me: CallContext = { principal: { id: 'maria', kind: 'learner', scopes: ['code:write'] } };

const scene = new Uint8Array(300_000).map((_, i) => (i * 13) % 256);
const texture = new Uint8Array(5_000).fill(7);
const capture = new Uint8Array(2_000).fill(3);
const blob = (b: Uint8Array) => ({ sha256: sha256Hex(b), bytes: b.length });

const task = (id: string, tool: string, workspace: unknown) => ({
  id,
  runtime: 'tool-task@1',
  tool,
  environments: ['workspace'],
  goal: 'g',
  steps: [],
  checks: [{ id: 'c', path: 'files[path=a]', op: 'exists' }],
  workspace,
});
const PACK = {
  id: 'three-d',
  activities: {
    format: 'noema.activities/v1',
    items: [
      task('mug', 'blender@1', {
        image: 'blender',
        blobs: { 'mug.blend': blob(scene), 'tex/wood.png': blob(texture) },
        open: 'mug.blend',
        probe: { targets: ['mug.blend'] },
      }),
      task('dns', 'wireshark@1', { image: 'wireshark', blobs: { 'dns.pcapng': blob(capture) }, open: 'dns.pcapng' }),
      task('missing', 'blender@1', { image: 'blender', blobs: { 'gone.blend': blob(new Uint8Array([1, 2])) } }),
      task('wrong-image', 'blender@1', { image: 'wireshark' }),
      task('plain', 'blender@1', { image: 'blender' }),
    ],
  },
};

function setup(
  o: {
    busy?: number;
    failUpload?: boolean;
    files?: boolean;
    /** the uploads after this many fail, and the close that follows fails too (the open's uploads were cut: review P8) */
    cutAfter?: number;
    /** each upload takes this long on the clock (review P10) */
    uploadMs?: number;
    desktopLimiter?: RateLimiter;
    desktops?: 'off' | 'published' | 'all';
  } = {},
) {
  let n = 0;
  let clock = 1_798_100_000_000;
  const now = (): number => clock;
  const mem = memoryWorkspaceRunner({ now });
  const opened: Parameters<WorkspaceRunner['open']>[0][] = [];
  const uploads: string[] = [];
  const closed: string[] = [];
  const timeouts: (number | undefined)[] = [];
  let busy = o.busy ?? 0;
  let cut = o.cutAfter;
  let failClose = o.cutAfter !== undefined;
  const runner: WorkspaceRunner = {
    ...mem,
    open(input) {
      opened.push(input);
      return mem.open(input);
    },
    close(id, owner) {
      closed.push(id);
      if (failClose) {
        failClose = false;
        return Promise.resolve(err(new NoemaError('runner.unavailable', 'the runner went away', { retryable: true })));
      }
      return mem.close(id, owner);
    },
    upload(id, owner, f, opts) {
      timeouts.push(opts?.timeoutMs);
      if (o.uploadMs) clock += o.uploadMs;
      if (cut !== undefined && uploads.length >= cut) {
        cut = undefined;
        return Promise.resolve(err(new NoemaError('dependency.timeout', 'the API stopped', { retryable: true })));
      }
      if (busy > 0) {
        busy--;
        return Promise.resolve(err(new NoemaError('runner.busy', 'busy', { retryable: true })));
      }
      if (o.failUpload) return Promise.resolve(err(new NoemaError('sandbox.failed', 'the disk is full')));
      uploads.push(f.path);
      return mem.upload(id, owner, f);
    },
  };
  const files = memoryToolFiles();
  files.put(PUBLISHER, 'three-d', scene);
  files.put(PUBLISHER, 'three-d', texture);
  files.put(PUBLISHER, 'three-d', capture);
  const waits: number[] = [];
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now }, newId: () => `op${String(++n)}` });
  handleWorkspaceOperations(bus, {
    runner,
    tickets: createTickets({ secret: SECRET, now, nonce: () => `nonce${String(++n)}`.padEnd(24, '0') }),
    transact: memoryTenancy(memoryOutbox(now)).transact,
    now,
    newId: () => `ev${String(++n)}`,
    published: memoryToolTasks({ [`${PUBLISHER}/three-d`]: PACK }),
    ...(o.files === false ? {} : { toolFiles: files }),
    ...(o.desktopLimiter ? { desktopLimiter: o.desktopLimiter } : {}),
    ...(o.desktops ? { desktops: o.desktops } : {}),
    sleep: ms => {
      waits.push(ms);
      clock += ms;
      return Promise.resolve();
    },
  });
  const open = (activityId: string) =>
    bus.call('code.open_workspace', { activityId, publisher: PUBLISHER, subject: 'three-d', kind: 'desktop' }, me);
  return { open, mem, opened, uploads, closed, waits, files, timeouts, tick: (ms: number) => (clock += ms) };
}

test('a Blender task: its files are read, the desktop opened with its file and count, then the files uploaded', async () => {
  const s = setup();
  const r = await s.open('mug');
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  const data = r.value.data as { workspaceId: string; reused: boolean };
  assert.equal(s.opened.length, 1);
  assert.equal(s.opened.at(0)?.image, 'blender');
  assert.equal(s.opened.at(0)?.open, 'mug.blend');
  assert.equal(s.opened.at(0)?.uploads, 2);
  assert.deepEqual(s.uploads.sort(), ['mug.blend', 'tex/wood.png']);
  const held = s.mem.held(data.workspaceId);
  assert.equal(sha256Hex(held?.uploaded.get('mug.blend') ?? new Uint8Array()), sha256Hex(scene));
  // the same task again: the same desktop, nothing uploaded again
  s.tick(1_000);
  const again = await s.open('mug');
  assert.ok(again.ok && (again.value.data as { reused: boolean }).reused);
  assert.equal(s.uploads.length, 2);
});

test('a Wireshark task opens the wireshark image with its capture; a task without files opens with no uploads', async () => {
  const s = setup();
  const r = await s.open('dns');
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  assert.equal(s.opened.at(0)?.image, 'wireshark');
  assert.equal(s.opened.at(0)?.uploads, 1);
  assert.deepEqual(s.uploads, ['dns.pcapng']);
  const p = await s.open('plain');
  assert.ok(p.ok);
  assert.equal(s.opened.at(1)?.uploads, undefined);
  assert.equal(s.opened.at(1)?.open, undefined);
});

test('a file that cannot be read closes the desktop; an image the tool may not name is no task; no file source refuses', async () => {
  const s = setup();
  const r = await s.open('missing');
  assert.ok(!r.ok && r.error.code === 'input.constraint' && r.error.params.rule === 'workspace.published');
  // the files are read after the open (review P9): the desktop that cannot have them is closed, never handed out
  assert.equal(s.opened.length, 1);
  assert.deepEqual(s.closed.length, 1, 'the desktop is closed');
  assert.equal(s.uploads.length, 0);
  const w = await s.open('wrong-image');
  assert.ok(!w.ok && w.error.params.reason === 'no-task');
  const none = await setup({ files: false }).open('mug');
  assert.ok(!none.ok && none.error.params.reason === 'no-source');
});

test('runner.busy is tried again with growing waits; a failed upload closes the new desktop and answers why', async () => {
  const s = setup({ busy: 3 });
  const r = await s.open('mug');
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  assert.deepEqual(s.waits, [500, 1000, 2000]);
  assert.equal(s.uploads.length, 2);
  const f = setup({ failUpload: true });
  const bad = await f.open('mug');
  assert.ok(!bad.ok && bad.error.code === 'sandbox.failed');
  assert.equal(f.closed.length, 1, 'the desktop is closed');
  const always = setup({ busy: 1_000 });
  const gaveUp = await always.open('mug');
  assert.ok(!gaveUp.ok && gaveUp.error.code === 'runner.busy');
  assert.ok(always.waits.reduce((a, b) => a + b, 0) <= 90_000);
  assert.equal(always.closed.length, 1);
});

test('review P9: a refused open (rate, policy) and a reused desktop with all its files read no published file', async () => {
  const no: RateLimiter = {
    policy: { name: 'desktops', limit: 6, windowSec: 3600 },
    take: () => Promise.resolve({ allowed: false, remaining: 0, resetSec: 60 }),
  };
  const limited = setup({ desktopLimiter: no });
  const r = await limited.open('mug');
  assert.ok(!r.ok && r.error.code === 'rate.limited');
  assert.equal(limited.files.asked(), 0, 'no blob read for a refused open');
  assert.equal(limited.opened.length, 0);
  const off = setup({ desktops: 'off' });
  const o = await off.open('mug');
  assert.ok(!o.ok && o.error.params.rule === 'workspace.desktops');
  assert.equal(off.files.asked(), 0);
  const s = setup();
  assert.ok((await s.open('mug')).ok);
  assert.equal(s.files.asked(), 2);
  s.tick(1_000);
  const again = await s.open('mug');
  assert.ok(again.ok && (again.value.data as { reused: boolean }).reused);
  assert.equal(s.files.asked(), 2, 'a reused desktop with its files reads none again');
});

test('review P8: a desktop whose uploads were cut is reused and sent its files again; the runner keeps what it had', async () => {
  const s = setup({ cutAfter: 1 });
  const first = await s.open('mug');
  assert.ok(!first.ok && first.error.code === 'dependency.timeout');
  assert.equal(s.closed.length, 1, 'the close was asked, and failed');
  assert.deepEqual(s.uploads, ['mug.blend']);
  s.tick(1_000);
  const again = await s.open('mug');
  assert.ok(again.ok, again.ok ? '' : again.error.message);
  const data = again.value.data as { workspaceId: string; reused: boolean; workspace: { uploadsPending?: number } };
  assert.equal(data.reused, true);
  // both sent again; the one it had is answered ok, the missing one is put
  assert.deepEqual(s.uploads, ['mug.blend', 'mug.blend', 'tex/wood.png']);
  const held = s.mem.held(data.workspaceId);
  assert.equal(held?.uploaded.size, 2);
  assert.equal(held.state.uploadsPending, undefined, 'nothing pending any more');
  // and a third open uploads nothing
  s.tick(1_000);
  assert.ok((await s.open('mug')).ok);
  assert.equal(s.uploads.length, 3);
});

test('review P10: each upload is bounded by what is left of the budget; past it the desktop is closed (dependency.timeout)', async () => {
  const slow = setup({ uploadMs: 50_000 });
  assert.ok((await slow.open('mug')).ok);
  assert.deepEqual(slow.timeouts, [90_000, 40_000], 'the second upload gets what is left');
  const s = setup({ uploadMs: 100_000 });
  const r = await s.open('mug');
  assert.ok(!r.ok && r.error.code === 'dependency.timeout' && r.error.retryable);
  assert.equal(s.closed.length, 1, 'the desktop is closed');
  assert.equal(s.timeouts.length, 1, 'no upload is started past the budget');
});

test('review 2 Q6: a starting file found unreadable is refused before the next open for a while: no desktop, no open spent', async () => {
  let taken = 0;
  const limiter: RateLimiter = {
    policy: { name: 'desktops', limit: 6, windowSec: 3600 },
    take: (_key, cost = 1) => {
      taken += cost;
      return Promise.resolve({ allowed: true, remaining: 5, resetSec: 60 });
    },
  };
  const s = setup({ desktopLimiter: limiter });
  const first = await s.open('missing');
  assert.ok(!first.ok && first.error.params.reason === 'unreadable');
  assert.equal(s.opened.length, 1);
  const spent = taken;
  const again = await s.open('missing');
  assert.ok(!again.ok && again.error.code === 'input.constraint' && again.error.params.reason === 'unreadable');
  assert.equal(s.opened.length, 1, 'no second desktop');
  assert.equal(taken, spent, 'no desktop open spent');
  // past UNREADABLE_MS the file is tried again (an author may have published it since)
  s.tick(UNREADABLE_MS + 1);
  const later = await s.open('missing');
  assert.ok(!later.ok);
  assert.equal(s.opened.length, 2);
});
