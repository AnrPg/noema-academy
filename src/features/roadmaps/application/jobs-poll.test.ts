/* The Claude app's inbox (jobs.ts App.poll), one row per entry kind: applied (and deleted), waiting (kept for the next poll)
   or dropped (deleted unread only when it can never be applied) — review L-3. Also the re-finish of a step whose subject
   was saved on another device, "push before delete", and a stale tab that leaves the inbox alone. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CloudKvRow, JsonObject, RoadmapCloud, RoadmapWorld } from '../../../ports/roadmap-world.ts';
import type { TimerHandle } from '../../../ports/clock.ts';
import { ok, OK_VOID } from '../../../kernel/result.ts';
import { packId } from '../domain/graph.ts';
import type { Roadmap } from '../domain/model.ts';
import type { CurriculumApi } from './curriculum-api.ts';
import { createJobs } from './jobs.ts';
import type { ServiceClock } from './services.ts';

const NOW = Date.parse('2026-06-01T12:00:00Z');
const H = 3600e3,
  DAY = 24 * H;
const clock: ServiceClock = {
  now: () => NOW,
  setTimeout: () => 0 as unknown as TimerHandle,
  clearTimeout: () => undefined,
  setInterval: () => 0 as unknown as TimerHandle,
  clearInterval: () => undefined,
};

const roadmap = (): Roadmap => ({
  id: 'c1',
  title: 'Patterns',
  goal: 'Patterns',
  language: 'en',
  stage: 'done',
  nodes: {
    a: { id: 'a', title: 'Queues', chapters: [{ ref: 'q1', title: 'Queues one' }] },
    b: { id: 'b', title: 'Principles', chapters: [{ ref: 'p1', title: 'Principles one' }] },
  },
  edges: [],
});

interface Fake {
  c: Roadmap;
  api: CurriculumApi;
  saved: string[];
  finished: string[];
  assigned: string[];
  kv: Map<string, unknown>;
  assign: { result: { ok: true; replan?: boolean } | { error: string; code?: string } };
}
function fakeCurriculum(c: Roadmap): Fake {
  const f: Fake = {
    c,
    api: null as unknown as CurriculumApi,
    saved: [],
    finished: [],
    assigned: [],
    kv: new Map(),
    assign: { result: { ok: true } },
  };
  f.api = {
    list: () => [c],
    get: (_acc: string, id: string) => (id === c.id ? c : null),
    save: (_acc: string, x: Roadmap) => {
      f.saved.push(x.id);
    },
    kvGet: (_acc: string, k: string, d: unknown) => (f.kv.has(k) ? f.kv.get(k) : d),
    shownTitle: (x: Roadmap) => x.title,
    shownNode: (x: Roadmap, nid: string) => x.nodes[nid] ?? null,
    Gen: {
      kick: () => undefined,
      start: () => undefined,
      finish: (x: Roadmap, nid: string) => {
        f.finished.push(nid);
        const n = x.nodes[nid];
        if (n) n.pack = { ...(n.pack ?? {}), status: 'ready', id: packId(x, nid) };
        return Promise.resolve();
      },
    },
    Edit: {
      assign: (_acc: string, _cid: string, nid: string, pid: string) => {
        f.assigned.push(`${nid}=${pid}`);
        return Promise.resolve(f.assign.result);
      },
    },
  } as unknown as CurriculumApi;
  return f;
}

function fakeWorld(rows: CloudKvRow[], o: { packs?: Record<string, JsonObject>; build?: { commit: string | null; live?: string } } = {}) {
  const calls: string[] = [],
    notices: string[] = [],
    warned: string[] = [];
  let reloads = 0;
  const cloud: RoadmapCloud = {
    user: () => ({ id: 'u1', email: 'me@example.com' }),
    api: () => Promise.resolve(ok([])),
    kvRows: () => Promise.resolve(ok(rows)),
    kvDelete: k => {
      calls.push('delete ' + k);
      return Promise.resolve(OK_VOID);
    },
    pull: () => {
      calls.push('pull');
      return Promise.resolve(OK_VOID);
    },
    push: () => {
      calls.push('push');
      return Promise.resolve(OK_VOID);
    },
    putFile: () => Promise.resolve(ok({})),
    getFile: () => Promise.resolve(ok(new Blob([]))),
    partPaths: p => [p],
    deleteObjects: () => Promise.resolve(OK_VOID),
    uploadShareFiles: () => Promise.resolve(ok({ map: {}, paths: [] })),
  };
  const none = (): never => {
    throw new Error('not in this test');
  };
  const world: RoadmapWorld = {
    cloud: () => cloud,
    sourceFiles: () => null,
    library: () => ({
      getPackById: (_acc: string, id: string) => Promise.resolve(ok(o.packs?.[id] ?? null)),
      inlineTranslations: none,
      importPack: none,
      subjects: none,
      deleteSubject: none,
      accountName: () => '',
      toast: m => notices.push(m),
      notice: m => notices.push(m),
    }),
    llm: none,
    viewer: () => null,
    content: () => null,
    bridges: () => null,
    learning: none,
    page: () => ({
      build: () => ({ commit: o.build?.commit ?? null, http: !!o.build, siteUrl: '' }),
      fetchJson: () => Promise.resolve(ok(o.build?.live ? { commit: o.build.live } : null)),
      fetchBlob: () => Promise.resolve(ok(null)),
      visible: () => true,
      onVisible: () => {
        reloads++;
        return () => undefined;
      },
      onFocus: () => () => undefined,
      reload: () => undefined,
      download: () => OK_VOID,
      file: (blob, name) => Object.assign(blob, { name }),
    }),
    warn: (where: string) => warned.push(where),
  };
  return { world, calls, notices, warned, reloads: () => reloads };
}

const row = (seq: string, value: unknown, ageMs = 0): CloudKvRow => ({
  key: 'a:curin:c1:' + seq,
  value: typeof value === 'string' ? value : JSON.stringify(value),
  updated_at: new Date(NOW - ageMs).toISOString(),
});
const ISO = new Date(NOW).toISOString();
const PACK: JsonObject = { id: 'p', chapters: [{ id: 'ch01' }] };

/** One poll over one row: what was applied, whether the row left the inbox. */
async function pollOne(
  entry: unknown,
  o: { age?: number; prep?: (f: Fake) => void; packs?: Record<string, JsonObject> } = {},
): Promise<{ n: number; deleted: boolean; f: Fake; W: ReturnType<typeof fakeWorld> }> {
  const f = fakeCurriculum(roadmap());
  o.prep?.(f);
  const W = fakeWorld([row('001', entry, o.age ?? 0)], { packs: o.packs ?? {} });
  const J = createJobs({ curriculum: () => f.api, world: W.world, clock });
  const n = await J.App.poll('acc');
  return { n, deleted: W.calls.includes('delete a:curin:c1:001'), f, W };
}

test('poll: each kind of entry is applied and leaves the inbox; a refused one waits, then goes after 7 days', async t => {
  const pa = packId(roadmap(), 'a');
  const rows: {
    name: string;
    entry: unknown;
    age?: number;
    prep?: (f: Fake) => void;
    packs?: Record<string, JsonObject>;
    applied: number;
    deleted: boolean;
    check?: (f: Fake) => void;
  }[] = [
    {
      name: 'step: the pack is fetched and the step finished',
      entry: { v: 1, kind: 'step', nid: 'a', packId: pa, version: '2' },
      packs: { [pa]: PACK },
      applied: 1,
      deleted: true,
      check: f => {
        assert.deepEqual(f.finished, ['a']);
      },
    },
    {
      name: 'step: a subject the learner attached is never replaced (deleted, not applied)',
      entry: { v: 1, kind: 'step', nid: 'a', packId: pa },
      prep: f => {
        const n = f.c.nodes['a'];
        if (n) n.pack = { status: 'ready', id: 'mine', assigned: true };
      },
      packs: { [pa]: PACK },
      applied: 0,
      deleted: true,
      check: f => {
        assert.deepEqual(f.finished, []);
      },
    },
    {
      name: 'step: the same version is there already',
      entry: { v: 1, kind: 'step', nid: 'a', packId: pa, version: '2' },
      prep: f => {
        const n = f.c.nodes['a'];
        if (n) n.pack = { status: 'ready', id: pa, version: '2' };
      },
      applied: 0,
      deleted: true,
    },
    {
      name: 'step: not a pack → an error, the entry stays',
      entry: { v: 1, kind: 'step', nid: 'a', packId: pa },
      packs: { [pa]: { nope: true } },
      applied: 0,
      deleted: false,
    },
    {
      name: 'assign: applied',
      entry: { v: 1, kind: 'assign', nid: 'a', packId: 'p9', title: 'Mine' },
      applied: 1,
      deleted: true,
      check: f => {
        assert.deepEqual(f.assigned, ['a=p9']);
      },
    },
    {
      name: 'assign: its card has not synced yet (notInLibrary, under 24 h) → waits',
      entry: { v: 1, kind: 'assign', nid: 'a', packId: 'p9' },
      age: 2 * H,
      prep: f => {
        f.assign.result = { error: 'not in the library', code: 'notInLibrary' };
      },
      applied: 0,
      deleted: false,
    },
    {
      name: 'assign: notInLibrary after 24 h → said and deleted',
      entry: { v: 1, kind: 'assign', nid: 'a', packId: 'p9' },
      age: 25 * H,
      prep: f => {
        f.assign.result = { error: 'not in the library', code: 'notInLibrary' };
      },
      applied: 0,
      deleted: true,
    },
    {
      name: 'i18n: the Roadmap’s words in another language',
      entry: { v: 1, kind: 'i18n', locale: 'el', data: { title: 'Μοτίβα', nodes: { a: { title: 'Ουρές' } } } },
      applied: 1,
      deleted: true,
      check: f => {
        assert.ok(JSON.stringify(f.c).includes('Ουρές'));
      },
    },
    {
      name: 'i18n: a step this copy has not got → waits',
      entry: { v: 1, kind: 'i18n', locale: 'el', data: { nodes: { zz: { title: 'Χ' } } } },
      age: DAY,
      applied: 0,
      deleted: false,
    },
    {
      name: 'i18n: refused for 7 days → deleted',
      entry: { v: 1, kind: 'i18n', locale: 'el', data: { nodes: { zz: { title: 'Χ' } } } },
      age: 8 * DAY,
      applied: 0,
      deleted: true,
    },
    {
      name: 'extend: a new part joined to a step',
      entry: {
        v: 1,
        kind: 'extend',
        part: { id: 'p2', title: 'More', at: ISO },
        nodes: { c: { id: 'c', title: 'Streams', chapters: [] } },
        edges: [{ from: 'a', to: 'c' }],
      },
      applied: 1,
      deleted: true,
      check: f => {
        assert.ok(f.c.nodes['c']);
      },
    },
    {
      name: 'extend: joined to a step this copy has not got → waits',
      entry: {
        v: 1,
        kind: 'extend',
        part: { id: 'p2', title: 'More', at: ISO },
        nodes: { c: { id: 'c', title: 'Streams', chapters: [] } },
        edges: [{ from: 'zz', to: 'c' }],
      },
      applied: 0,
      deleted: false,
    },
    {
      name: 'extend: not an entry of its kind → waits (as a refusal)',
      entry: { v: 1, kind: 'extend', nodes: 'nope' },
      applied: 0,
      deleted: false,
    },
    {
      name: 'chapters: added to a step',
      entry: { v: 1, kind: 'chapters', nid: 'a', chapters: [{ ref: 'q2', title: 'Queues two', position: 'end' }], at: ISO },
      applied: 1,
      deleted: true,
      check: f => {
        assert.deepEqual(
          f.c.nodes['a']?.chapters?.map(ch => ch.ref),
          ['q1', 'q2'],
        );
      },
    },
    {
      name: 'chapters: every chapter there already → applied before, deleted',
      entry: { v: 1, kind: 'chapters', nid: 'a', chapters: [{ ref: 'q1', title: 'Queues one' }], at: ISO },
      applied: 0,
      deleted: true,
    },
    {
      name: 'languages: set',
      entry: { v: 1, kind: 'languages', data: { translations: ['el'] }, at: ISO },
      applied: 1,
      deleted: true,
      check: f => {
        assert.deepEqual(f.c.languages?.translations, ['el']);
      },
    },
    {
      name: 'languages: refused → deleted (they can never be applied)',
      entry: { v: 1, kind: 'languages', data: { translations: ['en'] }, at: ISO },
      applied: 0,
      deleted: true,
    },
    {
      name: 'restructure: not a proposal → waits',
      entry: { v: 1, kind: 'restructure', id: 'rs1' },
      applied: 0,
      deleted: false,
    },
    {
      name: 'a plan answer for steps this copy has not got yet → waits (7 days)',
      entry: { task: 'plan:a,zz@1', data: {} },
      age: 3 * DAY,
      applied: 0,
      deleted: false,
    },
    {
      name: 'a plan answer for steps this copy has not got, after 7 days → deleted',
      entry: { task: 'plan:a,zz@1', data: {} },
      age: 8 * DAY,
      applied: 0,
      deleted: true,
    },
    {
      name: 'an answer to a task done already → deleted',
      entry: { task: 'dag', data: {} },
      applied: 0,
      deleted: true,
    },
  ];
  for (const r of rows)
    await t.test(r.name, async () => {
      const got = await pollOne(r.entry, r);
      assert.equal(got.n, r.applied, 'applied');
      assert.equal(got.deleted, r.deleted, 'deleted');
      r.check?.(got.f);
    });
});

test('poll: the changed Roadmaps reach the cloud BEFORE their answers leave the inbox; a step pulls again after', async () => {
  const pa = packId(roadmap(), 'a');
  const got = await pollOne({ v: 1, kind: 'step', nid: 'a', packId: pa }, { packs: { [pa]: PACK } });
  assert.deepEqual(got.W.calls, ['pull', 'push', 'delete a:curin:c1:001', 'pull']);
});

test('poll: a queued step whose subject was saved on another device is finished here', async () => {
  const f = fakeCurriculum(roadmap());
  const pa = packId(f.c, 'b');
  const n = f.c.nodes['b'];
  assert.ok(n);
  n.pack = { status: 'app', queuedAt: new Date(NOW - H).toISOString() };
  f.kv.set('packmeta:' + pa, { id: pa, curriculum: 'c1', node: 'b', updatedAt: ISO, version: '3' });
  const W = fakeWorld([], { packs: { [pa]: PACK } });
  const J = createJobs({ curriculum: () => f.api, world: W.world, clock });
  assert.equal(await J.App.poll('acc'), 1);
  assert.deepEqual(f.finished, ['b']);
  assert.deepEqual(W.calls, ['push', 'pull']);
});

test('poll: a tab older than the website leaves the inbox alone and reloads when it comes back', async () => {
  const f = fakeCurriculum(roadmap());
  const W = fakeWorld([row('001', { v: 1, kind: 'languages', data: { translations: ['el'] }, at: ISO })], {
    build: { commit: 'old', live: 'new' },
  });
  const J = createJobs({ curriculum: () => f.api, world: W.world, clock });
  assert.equal(await J.App.poll('acc'), 0);
  assert.deepEqual(W.calls, []);
  assert.equal(W.reloads(), 1);
  assert.equal(await J.App.stale(), true, 'seen once, it stays stale');
});

test('decide: not here, a member may not decide, declining marks the proposal; approving needs the learning log', async () => {
  const f = fakeCurriculum(roadmap());
  f.c.proposals = [{ id: 'rs1', status: 'pending' } as never];
  const W = fakeWorld([]);
  const J = createJobs({ curriculum: () => f.api, world: W.world, clock });
  assert.deepEqual(await J.App.decide('acc', 'nope', 'rs1', true), { error: 'roadmap.jobs.notHere' });
  f.c.shared = { role: 'member', ownerName: 'Anna' };
  assert.deepEqual(await J.App.decide('acc', 'c1', 'rs1', true), { error: 'roadmap.levels.proposal.ownerOnly' });
  f.c.shared = null;
  assert.deepEqual(await J.App.decide('acc', 'c1', 'rs1', true), { error: 'roadmap.jobs.notHere' }, 'no learning log here');
  assert.deepEqual(await J.App.decide('acc', 'c1', 'rs1', false), { ok: true });
  assert.deepEqual(f.saved, ['c1']);
  assert.equal(f.c.proposals[0]?.status, 'pending', 'the record itself is not changed: a declined copy is saved');
});

test('importPackage: not JSON, not a pack, a pack the checks refuse, a step not here — each refused; a good one finishes the step', async () => {
  const f = fakeCurriculum(roadmap());
  const W = fakeWorld([]);
  let errors: string[] = [];
  const world: RoadmapWorld = {
    ...W.world,
    content: () => ({ checkPack: () => Promise.resolve(ok({ errors })), requiredLocales: () => null }),
  };
  const J = createJobs({ curriculum: () => f.api, world, clock });
  const file = (x: unknown): Blob => new Blob([typeof x === 'string' ? x : JSON.stringify(x)]);
  await assert.rejects(
    J.App.importPackage('acc', 'c1', 'a', file('nope')),
    (e: unknown) => (e as { code?: string }).code === 'input.invalid',
  );
  await assert.rejects(J.App.importPackage('acc', 'c1', 'a', file({ id: 'x' })), /roadmap\.jobs\.notPack/);
  errors = ['bad engine', 'bad model'];
  await assert.rejects(J.App.importPackage('acc', 'c1', 'a', file(PACK)), /roadmap\.jobs\.packErrors/);
  errors = [];
  await assert.rejects(
    J.App.importPackage('acc', 'c1', 'zz', file(PACK)),
    (e: unknown) => (e as { code?: string }).code === 'state.not_found',
  );
  assert.deepEqual(await J.App.importPackage('acc', 'c1', 'a', file(PACK)), { title: 'Queues' });
  assert.deepEqual(f.finished, ['a']);
});

test('bundle: a step that is not here, and no zip writer, are refused with their codes', async () => {
  const f = fakeCurriculum(roadmap());
  const J = createJobs({ curriculum: () => f.api, world: fakeWorld([]).world, clock });
  await assert.rejects(J.App.bundle('acc', 'c1', 'zz'), (e: unknown) => (e as { code?: string }).code === 'state.not_found');
  await assert.rejects(J.App.bundle('acc', 'c1', 'a'), (e: unknown) => (e as { code?: string }).code === 'files.no_writer');
});

/** A clock whose timers run when the test says, and a page that counts the handlers held (review L2-6). */
function startRig() {
  let seq = 0;
  const timers = new Map<number, () => void>();
  const M: ServiceClock = {
    now: () => NOW,
    setTimeout: f => {
      timers.set(++seq, f);
      return seq as unknown as TimerHandle;
    },
    clearTimeout: h => {
      timers.delete(h as unknown as number);
    },
    setInterval: () => 0 as unknown as TimerHandle,
    clearInterval: () => undefined,
  };
  const held = { visible: new Set<() => void>(), focus: new Set<() => void>() };
  const reads: ((rows: CloudKvRow[]) => void)[] = [];
  const W = fakeWorld([]);
  const cloud = W.world.cloud();
  if (!cloud) throw new Error('the fake has a cloud');
  const world: RoadmapWorld = {
    ...W.world,
    cloud: () => ({
      ...cloud,
      kvRows: () =>
        new Promise(r => {
          reads.push(rows => {
            r(ok(rows));
          });
        }),
    }),
    page: () => ({
      ...W.world.page(),
      onVisible: f => {
        held.visible.add(f);
        return () => held.visible.delete(f);
      },
      onFocus: f => {
        held.focus.add(f);
        return () => held.focus.delete(f);
      },
    }),
  };
  const c = roadmap();
  const a = c.nodes['a'];
  if (a) a.pack = { status: 'app', queuedAt: ISO }; // something waits for the Claude app: the loop polls
  const f = fakeCurriculum(c);
  const J = createJobs({ curriculum: () => f.api, world, clock: M });
  const fire = (): void => {
    const all = [...timers.entries()];
    timers.clear();
    for (const [, run] of all) run();
  };
  const flush = (): Promise<void> => new Promise(r => setImmediate(r));
  return { J, timers, held, reads, fire, flush };
}

test('App.start: another account lets go of the first one’s visibility and focus handlers and its loop', () => {
  const R = startRig();
  R.J.App.start('A');
  assert.equal(R.held.visible.size, 1);
  assert.equal(R.held.focus.size, 1);
  assert.equal(R.timers.size, 1, 'the 20 s loop');
  R.J.App.start('A');
  assert.equal(R.held.visible.size + R.held.focus.size + R.timers.size, 3, 'the same account: nothing new');
  R.J.App.start('B');
  assert.equal(R.held.visible.size, 1, "A's visibility handler is removed, B's added");
  assert.equal(R.held.focus.size, 1);
  assert.equal(R.timers.size, 1, "A's loop is cleared, B's set");
});

test('App.start A → B → A while a poll of the first loop waits: one loop, not two (review L2-7)', async () => {
  const R = startRig();
  R.J.App.start('A');
  R.reads.shift()?.([]); // the first poll of start()
  await R.flush();
  R.fire(); // the 20 s loop polls, and waits for the inbox
  await R.flush();
  assert.equal(R.reads.length, 1, 'the loop awaits its poll');
  R.J.App.start('B');
  R.J.App.start('A');
  assert.equal(R.timers.size, 1, 'the second start of A has its loop');
  R.reads.shift()?.([]); // the first loop's poll ends
  await R.flush();
  assert.equal(R.timers.size, 1, 'the first loop ends instead of setting a second timer');
});
