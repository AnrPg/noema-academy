/* The Roadmaps' services (jobs.ts, share.ts, import.ts, source-plan.ts) over a fake curriculum module and a fake world
   (src/ports/roadmap-world.ts): the Claude app's inbox applied in order — the curriculum reaches the cloud before its answers
   leave the inbox, an entry this build does not know waits, a pasted answer is checked — a step reserved in a shared
   Roadmap, a zip of material, the inventory of files, and the errors thrown with readable words for the older callers. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CloudKvRow, CurApiOptions, FileExtract, RoadmapCloud, RoadmapWorld } from '../../../ports/roadmap-world.ts';
import type { Roadmap } from '../domain/model.ts';
import type { CurriculumApi } from './curriculum-api.ts';
import { createImport } from './import.ts';
import { createJobs } from './jobs.ts';
import { createRoadmapServices, shareBasics } from './roadmap-services.ts';
import { createSourcePlan, type MaterialFile } from './source-plan.ts';
import { createShare } from './share.ts';
import { shareOwnerOps } from './share-owner.ts';
import type { ServiceClock } from './services.ts';
import type { TimerHandle } from '../../../ports/clock.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import { err, fromThrowable, ok, OK_VOID, type AsyncResult } from '../../../kernel/result.ts';

const NOW = Date.parse('2026-06-01T12:00:00Z');

const roadmap = (): Roadmap => ({
  id: 'c1',
  title: 'Patterns',
  goal: 'Patterns',
  language: 'en',
  stage: 'done',
  nodes: { a: { id: 'a', title: 'Queues', chapters: [] }, b: { id: 'b', title: 'Principles', chapters: [] } },
  edges: [],
});

/** A curriculum module that keeps one account's Roadmaps in memory. */
function fakeCurriculum(list: Roadmap[]) {
  const saved: string[] = [];
  let kicks = 0;
  const api = {
    list: () => list,
    get: (_acc: string, id: string) => list.find(c => c.id === id) ?? null,
    save: (_acc: string, c: Roadmap) => {
      saved.push(c.id);
    },
    kvGet: () => null,
    shownTitle: (c: Roadmap) => c.title,
    shownNode: (c: Roadmap, nid: string) => c.nodes[nid] ?? null,
    applyPlans: () => undefined,
    Gen: {
      kick: () => {
        kicks++;
      },
      start: () => undefined,
      finish: () => Promise.resolve(),
    },
    Edit: { assign: () => Promise.resolve({ ok: true }) },
  };
  return { api: api as unknown as CurriculumApi, saved, kicks: () => kicks };
}

/** A world with a cloud that records what it is asked, in order. */
function fakeWorld(rows: CloudKvRow[], o: { viewer?: RoadmapWorld['viewer'] } = {}) {
  const calls: string[] = [],
    notices: string[] = [],
    warned: string[] = [];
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
      getPackById: none,
      inlineTranslations: none,
      importPack: none,
      subjects: none,
      deleteSubject: none,
      accountName: () => '',
      toast: m => notices.push(m),
      notice: m => notices.push(m),
    }),
    llm: () => ({
      check: () => ok([]),
      parseJSON: t =>
        fromThrowable(
          () => JSON.parse(t) as unknown,
          e => NoemaError.from(e),
        ),
      pick: () => null,
      json: none,
      replyLang: () => null,
    }),
    viewer: o.viewer ?? (() => null),
    content: () => null,
    bridges: () => null,
    learning: none,
    page: () => ({
      build: () => ({ commit: null, http: false, siteUrl: '' }),
      fetchJson: () => Promise.resolve(ok(null)),
      fetchBlob: () => Promise.resolve(ok(null)),
      visible: () => true,
      onVisible: () => () => undefined,
      onFocus: () => () => undefined,
      reload: () => undefined,
      download: () => OK_VOID,
      file: (blob, name, _type, hint) => Object.assign(blob, { name, ...(hint ? { hint } : {}) }),
    }),
    warn: (where: string) => warned.push(where),
  };
  return { world, calls, notices, warned };
}

/** A clock that stands at NOW and never fires (the tests that need timers use manualClock). */
const fixedClock: ServiceClock = {
  now: () => NOW,
  setTimeout: () => 0 as unknown as TimerHandle,
  clearTimeout: () => undefined,
  setInterval: () => 0 as unknown as TimerHandle,
  clearInterval: () => undefined,
};

const row = (key: string, value: unknown, at = NOW): CloudKvRow => ({
  key,
  value: typeof value === 'string' ? value : JSON.stringify(value),
  updated_at: new Date(at).toISOString(),
});

test('jobs: the inbox — links applied and saved, the cloud pushed BEFORE the answers leave, an unknown kind waits', async () => {
  const c = roadmap();
  const C = fakeCurriculum([c]);
  const rows = [
    row('a:curin:c1:001', { kind: 'link', id: 'l1', links: [{ from: 'a', to: 'b', why: 'w' }] }),
    row('a:curin:c1:002', 'not json'),
    row('a:curin:c1:003', { kind: 'from-a-newer-connector' }),
  ];
  const W = fakeWorld(rows);
  const J = createJobs({ curriculum: () => C.api, world: W.world, clock: fixedClock });
  const n = await J.App.poll('acc');
  assert.equal(n, 1);
  assert.deepEqual(c.edges, [{ from: 'a', to: 'b', why: 'w' }]);
  assert.deepEqual(C.saved, ['c1']);
  assert.deepEqual(W.calls, ['pull', 'push', 'delete a:curin:c1:001', 'delete a:curin:c1:002']);
  assert.equal(W.notices.length, 1);
  assert.match(W.notices[0] ?? '', /^🔗 /);
  assert.equal(C.kicks(), 1);
  assert.equal(J.App.error, null);
  assert.equal(J.App.last, NOW);
  assert.match(c.log?.at(-1)?.m ?? '', /^🔗 /);
});

test('jobs: no sync, nothing applied — the answers wait in the inbox', async () => {
  const C = fakeCurriculum([roadmap()]);
  const W = fakeWorld([row('a:curin:c1:001', { kind: 'link', links: [{ from: 'a', to: 'b' }] })]);
  const cloud = W.world.cloud();
  assert.ok(cloud);
  cloud.pull = () => Promise.reject(new Error('offline'));
  const J = createJobs({ curriculum: () => C.api, world: { ...W.world, cloud: () => cloud }, clock: fixedClock });
  assert.equal(await J.App.poll('acc'), 0);
  assert.equal(J.App.error, 'offline');
  assert.deepEqual(W.calls, []);
});

test('jobs: a pasted answer — not JSON, a task done already, the inbox key', () => {
  const c = roadmap();
  c.stage = 'plan';
  c.provider = 'claudeapp';
  const C = fakeCurriculum([c]);
  const J = createJobs({ curriculum: () => C.api, world: fakeWorld([]).world, clock: fixedClock });
  assert.deepEqual(J.App.paste('acc', 'nope', 'dag', '{}'), { errors: ['roadmap.jobs.notHere'] });
  assert.deepEqual(J.App.paste('acc', 'c1', 'dag', '{}'), { errors: ['roadmap.jobs.taskDone'] });
  const t = J.next(c, { want: 'plan' });
  assert.ok(t && !('error' in t));
  assert.deepEqual(J.App.paste('acc', 'c1', t.id, 'no json here'), { errors: ['roadmap.jobs.notJson'] });
  assert.match(J.inboxKey('c1', '7'), /^a:curin:c1:7$/);
  assert.match(J.inboxKey('c1'), /^a:curin:c1:/);
  assert.equal(J.claimExpired({ key: 'k', value: '{}', updated_at: new Date(NOW - 10 * 3600e3).toISOString() }), true);
});

test('jobs: settle — a shared step another participant prepares is not in the queue', () => {
  const c = roadmap();
  c.stage = 'plan';
  c.nodes['a'] = { id: 'a', title: 'Queues', chapters: [{ ref: 'c1', title: 'One' }], pack: { status: 'app' } };
  c.shared = { role: 'member' };
  const C = fakeCurriculum([c]);
  const J = createJobs({ curriculum: () => C.api, world: fakeWorld([]).world, clock: fixedClock });
  const before = J.work(J.settle(c, {}));
  const after = J.work(
    J.settle(c, {
      remote: [{ node_id: 'a', author: 'u2', author_name: 'Anna', status: 'preparing', claimed_until: '2026-06-01T13:00:00Z' }] as never,
      me: 'u1',
      now: NOW,
    }),
  );
  assert.ok(after.steps.length <= before.steps.length);
  assert.ok(!after.steps.includes('a'));
});

test('share: a step is reserved once; a duplicate insert is answered from the row that is there', async () => {
  const S = shareBasics(() => NOW);
  const seen: { path: string; o?: CurApiOptions | undefined }[] = [];
  const claimed = await S.core.claim(
    (path, o) => {
      seen.push({ path, o });
      return Promise.resolve([{ node_id: 'a', author: 'u1', status: 'preparing' }]);
    },
    { cid: 'c1', nid: 'a', me: 'u1', name: 'Me' },
  );
  assert.equal(claimed.ok, true);
  assert.equal(seen[0]?.o?.method, 'POST');
  assert.equal(S.core.stepPath('c1', 'u1', 'a'), 'c1/steps/u1/a.json');
  const dup = Object.assign(new Error('HTTP 409 duplicate key'), { status: 409 });
  const other = await S.core.claim(
    (_path, o) =>
      o?.method === 'POST'
        ? Promise.reject(dup)
        : Promise.resolve(o?.method === 'PATCH' ? [] : [{ node_id: 'a', author: 'u2', status: 'ready' }]),
    { cid: 'c1', nid: 'a', me: 'u1' },
  );
  assert.equal(other.ok, false);
  assert.equal(other.row?.author, 'u2');
});

test('import: a map that cannot be read throws readable words; a zip of material keeps each file’s path', async () => {
  const W = fakeWorld([], {
    viewer: () => ({
      kindOf: () => 'pdf',
      extract: () => Promise.resolve(ok({})),
      readZip: () =>
        Promise.resolve(
          ok([
            { name: 'cells/', dir: true, blob: () => Promise.resolve(ok(new Blob([]))) },
            { name: 'cells/1 Membranes.pdf', dir: false, blob: () => Promise.resolve(ok(new Blob(['%PDF']))) },
            { name: '__MACOSX/x', dir: false, blob: () => Promise.resolve(ok(new Blob([]))) },
            { name: 'cells/.hidden', dir: false, blob: () => Promise.resolve(ok(new Blob([]))) },
          ]),
        ),
      newZip: () => Promise.resolve(ok(null)),
    }),
  });
  const I = createImport({ curriculum: () => fakeCurriculum([]).api, world: W.world, clock: fixedClock });
  assert.throws(() => I.parse('A → B\nB → A'), /Branches and joins are fine/);
  assert.equal(I.parse('A → B').order.length, 2);
  const files = await I.unzipMaterial(new Blob(['zip']));
  assert.deepEqual(
    files.map(f => [f.name, (f as { hint?: string }).hint]),
    [['1 Membranes.pdf', 'cells/1 Membranes.pdf']],
  );
});

test('From your sources: the inventory reads each file once, in natural order; a file it cannot read is still listed', async () => {
  const W = fakeWorld([], {
    viewer: () => ({
      kindOf: (name: string) => (name.endsWith('.png') ? 'image' : 'pdf'),
      extract: (_f: Blob, name: string): AsyncResult<FileExtract> =>
        name.startsWith('bad')
          ? Promise.resolve(err(new NoemaError('internal.unexpected', 'broken')))
          : Promise.resolve(ok({ pageCount: 12, pages: ['Hello   world'], outline: [{ title: 'Intro', depth: 0, page: 1 }] })),
      readZip: () => Promise.resolve(ok([])),
      newZip: () => Promise.resolve(ok(null)),
    }),
  });
  const P = createSourcePlan({ curriculum: () => fakeCurriculum([]).api, world: W.world, clock: fixedClock });
  const f = (name: string): MaterialFile => Object.assign(new Blob(['x'], { type: 'application/pdf' }), { name });
  const inv = await P.inventory([f('10 b.pdf'), f('2 a.pdf'), f('bad.pdf'), f('pic.png')]);
  assert.deepEqual(
    inv.map(i => i.name),
    ['2 a.pdf', '10 b.pdf', 'bad.pdf', 'pic.png'],
  );
  assert.equal(inv[0]?.pages, 12);
  assert.equal(inv[0].excerpt, 'Hello world');
  assert.equal(inv[2]?.pages, 0);
  assert.equal(inv[3]?.kind, 'image');
  assert.deepEqual(W.warned, ['roadmap.sources.inventory']);
  assert.throws(() => P.estimate([]), /Add some material first/);
});

test('the services together: one set, frozen, over the same curriculum', () => {
  const C = fakeCurriculum([roadmap()]);
  const s = createRoadmapServices({ curriculum: () => C.api, world: fakeWorld([]).world, clock: fixedClock });
  assert.ok(Object.isFrozen(s) && Object.isFrozen(s.jobs) && Object.isFrozen(s.share));
  assert.equal(typeof s.import.parse, 'function');
  assert.equal(typeof s.sourcePlan.estimate, 'function');
  assert.equal(s.share.isMember(roadmap()), false);
});

test("sharing's owner half loads when first asked (the app: build/roadmap-services.js), once, then runs over the same kit", async () => {
  const C = fakeCurriculum([roadmap()]);
  let loads = 0;
  const S = createShare({ curriculum: () => C.api, world: fakeWorld([]).world, clock: fixedClock }, () => {
    loads++;
    return Promise.resolve({ shareOwnerOps });
  });
  assert.equal(loads, 0, 'nothing loaded to make the service');
  assert.equal(S.isMember(roadmap()), false, 'the rules of a step answer at once');
  assert.deepEqual(await S.explore(), []);
  assert.deepEqual(await S.invites(), []);
  assert.equal(loads, 1, 'loaded once');
  await assert.rejects(S.invite('local', 'c1', 'a@b.c'), /cloud/i, 'a refusal of the loaded half is thrown as before');
});
