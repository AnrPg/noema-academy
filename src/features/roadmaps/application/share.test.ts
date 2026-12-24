/* 👥 Shared Roadmaps in the app (share.ts) over a fake Supabase (a router of REST paths) — review L-3: a member's copy
   when the owner changes the map (the change waits, or is taken at once when there is nothing to see), a prepared step
   its author replaced (stale), sharing stopped, the owner's push, a step contributed or found taken, a download, leaving,
   and start() letting go of the previous account. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CurApiOptions, JsonObject, RoadmapCloud, RoadmapWorld } from '../../../ports/roadmap-world.ts';
import type { TimerHandle } from '../../../ports/clock.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, OK_VOID } from '../../../kernel/result.ts';
import { packId } from '../domain/graph.ts';
import type { Roadmap, SharedInfo } from '../domain/model.ts';
import { TABLES as T } from '../domain/share.ts';
import type { CurriculumApi } from './curriculum-api.ts';
import type { ServiceClock } from './services.ts';
import { createShare, type ShareOwnerSource } from './share.ts';
import { shareOwnerOps } from './share-owner.ts';

const NOW = Date.parse('2026-06-01T12:00:00Z');
const iso = (t: number): string => new Date(t).toISOString();

const roadmap = (o: Partial<Roadmap> = {}): Roadmap => ({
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
  ...o,
});

/** A manual clock: timers wait in a list until a test fires them. */
function manualClock() {
  let seq = 0;
  const timers = new Map<number, () => void>(),
    intervals = new Map<number, () => void>();
  const clock: ServiceClock = {
    now: () => NOW,
    setTimeout: f => {
      timers.set(++seq, f);
      return seq as unknown as TimerHandle;
    },
    clearTimeout: h => {
      timers.delete(h as unknown as number);
    },
    setInterval: f => {
      intervals.set(++seq, f);
      return seq as unknown as TimerHandle;
    },
    clearInterval: h => {
      intervals.delete(h as unknown as number);
    },
  };
  return { clock, timers, intervals };
}

function setup(
  c: Roadmap,
  route: (path: string, o?: CurApiOptions) => unknown,
  o: { packs?: Record<string, JsonObject>; owner?: ShareOwnerSource } = {},
) {
  const store = new Map<string, Roadmap>([[c.id, c]]);
  const saves: string[] = [],
    calls: string[] = [],
    imported: string[] = [],
    removed: string[] = [];
  const changeListeners = new Set<(acc: string, c: Roadmap) => void>();
  const curriculum = {
    get: (_acc: string, id: string) => store.get(id) ?? null,
    list: () => [...store.values()],
    save: (acc: string, x: Roadmap) => {
      store.set(x.id, x);
      saves.push(x.id);
      for (const f of changeListeners) f(acc, x);
    },
    remove: (_acc: string, id: string) => {
      store.delete(id);
      removed.push(id);
    },
    domainOf: () => 'cs',
    nextUp: () => [],
    onChange: (f: (acc: string, x: Roadmap) => void) => {
      changeListeners.add(f);
      return () => changeListeners.delete(f);
    },
  } as unknown as CurriculumApi;
  const cloud: RoadmapCloud = {
    user: () => ({ id: 'u1', email: 'me@example.com' }),
    api: (path, opts) => {
      calls.push(`${opts?.method ?? 'GET'} ${path}`);
      try {
        return Promise.resolve(ok(route(path, opts)));
      } catch (e) {
        return Promise.resolve(err(NoemaError.from(e))); // a refused call, as the adapter gives it
      }
    },
    kvRows: () => Promise.resolve(ok([])),
    kvDelete: () => Promise.resolve(OK_VOID),
    pull: () => Promise.resolve(OK_VOID),
    push: () => Promise.resolve(OK_VOID),
    putFile: () => Promise.resolve(ok({ chunks: 0 })),
    getFile: () =>
      Promise.resolve(
        ok(new Blob([JSON.stringify({ subject: { id: 'x' }, chapters: [{ sections: [{ id: 's1' }], exercises: [1, 2] }] })])),
      ),
    partPaths: p => [p],
    deleteObjects: () => Promise.resolve(OK_VOID),
    uploadShareFiles: () => Promise.resolve(ok({ map: {}, paths: [] })),
  };
  const none = (): never => {
    throw new Error('not in this test');
  };
  let visible: (() => void) | null = null;
  const world: RoadmapWorld = {
    cloud: () => cloud,
    sourceFiles: () => null,
    library: () => ({
      getPackById: (_acc: string, id: string) => Promise.resolve(ok(o.packs?.[id] ?? null)),
      inlineTranslations: (_acc: string, p: JsonObject) => Promise.resolve(ok(p)),
      importPack: (_acc: string, p: JsonObject) => {
        imported.push(String((p['subject'] as JsonObject)['id']));
        return Promise.resolve(ok(null));
      },
      subjects: none,
      deleteSubject: none,
      accountName: () => 'Me',
      toast: () => undefined,
      notice: () => undefined,
    }),
    llm: none,
    viewer: () => null,
    content: () => null,
    bridges: () => null,
    learning: none,
    page: () => ({
      build: () => ({ commit: null, http: false, siteUrl: '' }),
      fetchJson: () => Promise.resolve(ok(null)),
      fetchBlob: () => Promise.resolve(ok(null)),
      visible: () => true,
      onVisible: f => {
        visible = f;
        return () => {
          visible = null;
        };
      },
      onFocus: () => () => undefined,
      reload: () => undefined,
      download: () => OK_VOID,
      file: (blob, name) => Object.assign(blob, { name }),
    }),
    warn: () => undefined,
  };
  const M = manualClock();
  const S = createShare({ curriculum: () => curriculum, world, clock: M.clock }, o.owner ?? { shareOwnerOps });
  return { S, store, saves, calls, imported, removed, M, curriculum, listening: () => visible !== null, changeListeners };
}

const member = (o: Partial<SharedInfo> = {}): SharedInfo => ({
  id: 'c1',
  role: 'member',
  owner: 'u2',
  ownerName: 'Anna',
  version: 1,
  ...o,
});
const head = (version: number): JsonObject => ({ id: 'c1', owner_name: 'Anna', public: false, version, updated_at: iso(NOW) });

test('refresh (member): the owner renamed a step → it waits as 🔔 incoming; takeChanges takes it', async () => {
  const c = roadmap({ shared: member() });
  const rec = {
    ...roadmap(),
    nodes: { ...roadmap().nodes, a: { id: 'a', title: 'Message queues', chapters: [{ ref: 'q1', title: 'Queues one' }] } },
  };
  const { S, store } = setup(c, path => {
    if (path.startsWith(T.cur + '?select=id,')) return [head(2)];
    if (path.startsWith(T.cur + '?select=record')) return [{ record: rec, version: 2, updated_at: iso(NOW), meta: {} }];
    return [];
  });
  const got = await S.refresh('u_u1', 'c1');
  assert.equal(got?.nodes['a']?.title, 'Queues', 'nothing changes until I take it');
  const inc = got.shared?.incoming as { count: number; version: number } | null | undefined;
  assert.ok(inc && inc.count > 0 && inc.version === 2);
  const list = await S.incoming('u_u1', 'c1');
  assert.ok(list.list.length > 0);
  const taken = await S.takeChanges(
    'u_u1',
    'c1',
    list.list.map(x => x.key),
    list,
  );
  assert.equal(taken?.nodes['a']?.title, 'Message queues');
  assert.equal(store.get('c1')?.shared?.['incoming'], null);
  assert.equal(store.get('c1')?.shared?.version, 2);
});

test('refresh (member): a newer version with nothing to see is taken at once', async () => {
  const c = roadmap({ shared: member() });
  const { S, store } = setup(c, path => {
    if (path.startsWith(T.cur + '?select=id,')) return [head(3)];
    if (path.startsWith(T.cur + '?select=record')) return [{ record: roadmap(), version: 3, updated_at: iso(NOW), meta: {} }];
    return [];
  });
  await S.refresh('u_u1', 'c1');
  const sh = store.get('c1')?.shared;
  assert.equal(sh?.version, 3);
  assert.equal(sh.incoming, null);
});

test('refresh: a step its author replaced is 🔔 stale; another one preparing it takes it out of my Claude app’s queue', async () => {
  const c = roadmap({ shared: member() });
  const a = c.nodes['a'],
    b = c.nodes['b'];
  assert.ok(a && b);
  a.pack = { status: 'ready', shared: true, author: 'u2', sharedAt: iso(NOW - 3600e3) };
  b.pack = { status: 'app' };
  const { S, store } = setup(c, path => {
    if (path.startsWith(T.cur + '?select=id,')) return [head(1)];
    if (path.startsWith(T.steps))
      return [
        { node_id: 'a', author: 'u2', author_name: 'Anna', status: 'ready', updated_at: iso(NOW) },
        { node_id: 'b', author: 'u3', author_name: 'Bo', status: 'preparing', claimed_until: iso(NOW + 3600e3) },
      ];
    return [];
  });
  await S.refresh('u_u1', 'c1');
  assert.equal(store.get('c1')?.nodes['a']?.pack?.['stale'], true);
  assert.equal(store.get('c1')?.nodes['b']?.pack?.status, null);
});

test('refresh: sharing stopped — a member keeps the copy as ended, an owner’s becomes their own', async () => {
  for (const role of ['member', 'owner'] as const) {
    const { S, store } = setup(roadmap({ shared: member({ role }) }), () => []);
    await S.refresh('u_u1', 'c1');
    const sh = store.get('c1')?.shared;
    if (role === 'member') assert.equal(sh?.ended, true);
    else assert.equal(sh, null);
  }
});

test('push (owner): a changed map is patched with the next version; a map no longer shared lets go', async () => {
  const c = roadmap({ shared: { id: 'c1', role: 'owner', owner: 'u1', version: 4, hash: 'old' } });
  let rowBack: JsonObject | null = { version: 5, updated_at: iso(NOW) };
  const { S, store, calls } = setup(c, (_p, o) => (o?.method === 'PATCH' ? (rowBack ? [rowBack] : []) : []));
  assert.equal(await S.push('u_u1', 'c1'), true);
  assert.ok(calls.some(x => x.startsWith('PATCH ' + T.cur)));
  assert.equal(store.get('c1')?.shared?.version, 5);
  assert.equal(await S.push('u_u1', 'c1'), false, 'the same map: nothing to push');
  const cc = store.get('c1');
  assert.ok(cc);
  cc.title = 'Renamed';
  rowBack = null;
  assert.equal(await S.push('u_u1', 'c1'), false);
  assert.equal(store.get('c1')?.shared, null);
});

test('contribute: nothing to share off a shared map; a step somebody else prepares is theirs; mine is published', async () => {
  const pa = packId(roadmap(), 'a');
  const plain = setup(roadmap(), () => []);
  assert.deepEqual(await plain.S.contribute('u_u1', 'c1', 'a'), { ok: false });

  const c = roadmap({ shared: member() });
  const a = c.nodes['a'];
  assert.ok(a);
  a.pack = { status: 'ready', id: pa };
  const other = { node_id: 'a', author: 'u3', status: 'preparing', claimed_until: iso(NOW + 3600e3) };
  const theirs = setup(c, path => (path.startsWith(T.steps) ? [other] : []));
  const r = await theirs.S.contribute('u_u1', 'c1', 'a');
  assert.ok('taken' in r && r.taken?.author === 'u3');
  assert.equal(theirs.store.get('c1')?.nodes['a']?.pack?.['own'], true, 'I keep mine; theirs is the shared one');

  const c2 = roadmap({ shared: member() });
  const a2 = c2.nodes['a'];
  assert.ok(a2);
  a2.pack = { status: 'ready', id: pa };
  const mine = setup(
    c2,
    (path, o) => {
      if (path.startsWith(T.steps) && o?.method === 'POST') return [{ node_id: 'a', author: 'u1', status: 'ready', updated_at: iso(NOW) }];
      if (path.startsWith(T.steps) && o?.method === 'PATCH') return [{ node_id: 'a', author: 'u1', status: 'ready', updated_at: iso(NOW) }];
      return [];
    },
    { packs: { [pa]: { id: pa, chapters: [{ id: 'ch01' }] } } },
  );
  assert.deepEqual(await mine.S.contribute('u_u1', 'c1', 'a'), { ok: true });
  const p = mine.store.get('c1')?.nodes['a']?.pack;
  assert.equal(p?.['shared'], true);
  assert.equal(p.author, 'u1');
});

test('download: a prepared step comes into my account once, under the same subject id', async () => {
  const c = roadmap({ shared: member() });
  const steps = [
    { node_id: 'a', author: 'u2', author_name: 'Anna', status: 'ready', path: 'c1/steps/u2/a.json', updated_at: iso(NOW), meta: {} },
  ];
  const { S, store, imported } = setup(c, path => {
    if (path.startsWith(T.cur + '?select=id,')) return [head(1)];
    if (path.startsWith(T.steps)) return steps;
    return [];
  });
  const [x, y] = await Promise.all([S.download('u_u1', 'c1', 'a'), S.download('u_u1', 'c1', 'a')]);
  assert.equal(x, packId(c, 'a'));
  assert.equal(y, x);
  assert.deepEqual(imported, [x], 'one job for two calls');
  assert.equal(store.get('c1')?.nodes['a']?.pack?.status, 'ready');
  await assert.rejects(S.download('u_u1', 'c1', 'b'), (e: unknown) => (e as { code?: string }).code === 'state.not_found');
});

test('leave: the copy goes, the membership is marked left', async () => {
  const { S, removed, calls } = setup(roadmap({ shared: member() }), () => []);
  await S.leave('u_u1', 'c1');
  assert.deepEqual(removed, ['c1']);
  assert.ok(calls.some(x => x.startsWith('PATCH ' + T.mem)));
});

test('start: an owner’s change is pushed after a pause; another account lets the first one go', () => {
  const c = roadmap({ shared: { id: 'c1', role: 'owner', owner: 'u1', version: 1, hash: 'old' } });
  const { S, M, curriculum, listening, changeListeners } = setup(c, () => []);
  S.start('u_u1');
  assert.equal(S.acc, 'u_u1');
  assert.ok(listening() && M.intervals.size === 1 && changeListeners.size === 1);
  curriculum.save('u_u1', c);
  curriculum.save('u_u1', c);
  assert.equal(M.timers.size, 1, 'one push for changes close together');
  S.start('u_u1');
  assert.equal(M.intervals.size, 1, 'the same account: nothing new');
  S.start('u_u9'); // another account (not the cloud's: it shares nothing)
  assert.equal(M.timers.size, 0, 'the pending push of the first account is cancelled');
  assert.equal(changeListeners.size, 0, 'its listener is let go');
  assert.equal(M.intervals.size, 0, 'and its interval');
  assert.ok(!listening());
  assert.equal(S.acc, null);
});

test("the owner's operations: a failed load of their piece is said, and the next call loads again (review L2-6)", async () => {
  let loads = 0;
  const { S } = setup(roadmap(), p => (p.startsWith(T.mem) ? [{ email: 'a@example.com' }] : []), {
    owner: () => (++loads === 1 ? Promise.reject(new Error('offline')) : Promise.resolve({ shareOwnerOps })),
  });
  await assert.rejects(S.members('c1'), /offline/);
  assert.deepEqual(await S.members('c1'), [{ email: 'a@example.com' }]);
  await S.members('c1');
  assert.equal(loads, 2, 'loaded again once, then kept');
});

test("invites: read without the owner's piece (the Knowledge screen, review L2-2)", async () => {
  let loads = 0;
  const { S } = setup(
    roadmap(),
    p =>
      p.startsWith(T.mem)
        ? [{ curriculum: 'c1', email: 'me@example.com', status: 'pending' }]
        : [{ id: 'c1', title: 'Patterns', owner: 'u2', owner_name: 'Anna' }],
    {
      owner: () => {
        loads++;
        return Promise.resolve({ shareOwnerOps });
      },
    },
  );
  const inv = await S.invites();
  assert.equal(inv.length, 1);
  assert.equal(inv[0]?.['title'], 'Patterns');
  assert.equal(loads, 0, 'the lazy piece is not loaded');
});
