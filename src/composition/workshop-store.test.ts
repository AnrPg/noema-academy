/* The code workshop's store (workshop-store.ts) over a fake account store: the migration of the older index and of a project that
   held its snapshots, the parse cache, refused writes kept in memory (review X1), the caps of the history (W3), no history without
   its project, and what changed elsewhere (X2). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  HISTORY_CHARS_MAX,
  HISTORY_TOTAL_MAX,
  addSnapshot,
  fitHistory,
  newProject,
  type Project,
  type ProjectHistory,
} from '../features/workshop/domain/projects.ts';
import { projectIds, workshopStore, type WorkshopKv } from './workshop-store.ts';

function fakeKv(acc = 'u1') {
  const data = new Map<string, string>();
  const local = new Map<string, string>();
  let refuse: 'no' | 'paused' | 'full' = 'no';
  let gets = 0;
  const watchers = new Set<(keys: readonly string[]) => void>();
  const kv: WorkshopKv & { data: Map<string, string> } = {
    data,
    get: k => {
      gets++;
      return data.get(k) ?? null;
    },
    set: (k, v) => {
      if (refuse !== 'no') return false;
      data.set(k, String(v));
      return true;
    },
    del: k => {
      data.delete(k);
    },
    accountKey: n => `noema1:${acc}:a:${n}`,
    keys: p => [...data.keys()].filter(k => k.startsWith(p)),
    local(name, value) {
      if (value === null) local.delete(name);
      else if (value !== undefined) local.set(name, value);
      return local.get(name) ?? null;
    },
    paused: () => refuse === 'paused',
    watch(f) {
      watchers.add(f);
      return () => {
        watchers.delete(f);
      };
    },
  };
  return {
    kv,
    local,
    refuse: (r: typeof refuse) => {
      refuse = r;
    },
    gets: () => gets,
    elsewhere: (keys: string[]) => {
      for (const f of watchers) f(keys);
    },
  };
}
const proj = (id: string, text = 'print(1)\n', now = 1): Project => ({
  ...newProject({ id, name: id, language: 'python', now }),
  files: { 'main.py': text },
});

test('an older synced index: its open project becomes this device’s, the index goes', () => {
  const f = fakeKv();
  f.kv.data.set('noema1:u1:a:workshop', JSON.stringify({ ids: ['w1'], current: 'w1' }));
  const s = workshopStore(f);
  assert.equal(s.current(), 'w1');
  assert.equal(f.kv.data.has('noema1:u1:a:workshop'), false);
});

test('an older project that held its snapshots: they move to the history key first (X11)', () => {
  const f = fakeKv();
  const old = { ...proj('w1'), snapshots: [{ at: 5, files: { 'main.py': 'print(0)\n' }, label: 'run' }] };
  f.kv.data.set('noema1:u1:a:workshop.p.w1', JSON.stringify(old));
  const s = workshopStore(f);
  assert.equal(s.history('w1').snapshots.length, 1, 'read from the project key until moved');
  // the history write refused: the project is not written without its snapshots, and the copy waits in memory
  f.refuse('full');
  assert.equal(s.put(proj('w1', 'print(2)\n', 9)), 'full');
  assert.ok(f.kv.data.get('noema1:u1:a:workshop.p.w1')?.includes('"snapshots"'), 'the old copy is still whole');
  assert.deepEqual(s.unsaved(), ['w1']);
  f.refuse('no');
  assert.equal(s.retry(), 'ok');
  assert.ok(!f.kv.data.get('noema1:u1:a:workshop.p.w1')?.includes('"snapshots"'));
  assert.equal((JSON.parse(f.kv.data.get('noema1:u1:a:workshop.s.w1') ?? '{}') as { snapshots: unknown[] }).snapshots.length, 1);
  assert.equal(s.get('w1')?.files['main.py'], 'print(2)\n');
  assert.deepEqual(s.unsaved(), []);
});

test('parsed once while the stored text stays the same; parsed again when it changes', () => {
  const f = fakeKv();
  const s = workshopStore(f);
  assert.equal(s.put(proj('w1')), 'ok');
  const a = s.get('w1');
  assert.equal(s.get('w1'), a, 'the same object: not parsed again');
  f.kv.data.set('noema1:u1:a:workshop.p.w1', JSON.stringify(proj('w1', 'print(3)\n')));
  assert.equal(s.get('w1')?.files['main.py'], 'print(3)\n');
  assert.notEqual(s.get('w1'), a);
});

test('a refused write is kept in memory and handed back until written (X1)', () => {
  const f = fakeKv();
  const s = workshopStore(f);
  s.put(proj('w1'));
  s.put(proj('w2'));
  f.refuse('paused');
  assert.equal(s.put(proj('w1', 'print("typed while paused")\n', 5)), 'paused');
  assert.equal(s.get('w1')?.files['main.py'], 'print("typed while paused")\n', 'get gives the copy that waits');
  assert.equal(s.stored('w1')?.files['main.py'], 'print(1)\n', 'stored is what the store holds');
  assert.equal(s.list().find(p => p.id === 'w1')?.files['main.py'], 'print("typed while paused")\n');
  assert.equal(s.retry(), 'paused', 'still paused');
  f.refuse('no');
  assert.equal(s.retry(), 'ok');
  assert.equal(s.stored('w1')?.files['main.py'], 'print("typed while paused")\n');
  assert.deepEqual(s.unsaved(), []);
  // a project not made yet is not kept when refused
  f.refuse('full');
  assert.equal(s.put(proj('w3'), { keep: false }), 'full');
  assert.deepEqual(s.unsaved(), []);
});

test('a refused copy of a project deleted elsewhere is never written back by retry', () => {
  const f = fakeKv();
  const s = workshopStore(f);
  s.put(proj('w1'));
  f.refuse('paused');
  s.put(proj('w1', 'x = 1\n'));
  f.refuse('no');
  f.kv.data.delete('noema1:u1:a:workshop.p.w1'); // the sync deleted it
  assert.equal(s.retry(), 'ok');
  assert.equal(s.has('w1'), false);
  assert.deepEqual(s.unsaved(), ['w1'], 'kept for the page to offer as a copy');
  s.forget('w1');
  assert.deepEqual(s.unsaved(), []);
});

test('remove clears the open project, the history and a refused copy; the history of a missing project is empty', () => {
  const f = fakeKv();
  const s = workshopStore(f);
  s.put(proj('w1'));
  s.setCurrent('w1');
  s.putHistory('w1', addSnapshot({ snapshots: [] }, { 'main.py': 'a' }, 1));
  s.remove('w1');
  assert.equal(s.current(), null);
  assert.equal(f.kv.data.size, 0);
  assert.deepEqual(s.history('w1').snapshots, []);
  assert.equal(s.putHistory('w1', addSnapshot({ snapshots: [] }, { 'main.py': 'b' }, 2)), 'ok');
  assert.equal(f.kv.data.has('noema1:u1:a:workshop.s.w1'), false, 'no history without its project (X2)');
  assert.deepEqual(projectIds(f.kv), []);
});

test('the history: within HISTORY_CHARS_MAX a project, within HISTORY_TOTAL_MAX the account, and said (W3)', () => {
  const big = 'x'.repeat(190_000);
  let h: ProjectHistory = { snapshots: [] };
  for (let i = 0; i < 20; i++) h = addSnapshot(h, { 'main.py': big + String(i) }, i);
  const fit = fitHistory(h, HISTORY_CHARS_MAX);
  assert.ok(JSON.stringify({ v: 1, ...fit.history }).length <= HISTORY_CHARS_MAX);
  assert.equal(fit.history.snapshots.at(-1)?.files['main.py'], big + '19', 'the newest stays');
  assert.equal(fit.dropped, 20 - fit.history.snapshots.length);
  assert.equal(fitHistory({ snapshots: [] }, 10).dropped, 0);

  const f = fakeKv();
  const s = workshopStore(f);
  const n = Math.ceil(HISTORY_TOTAL_MAX / HISTORY_CHARS_MAX) + 1; // each holds a little under the cap: one more passes the budget
  for (let i = 0; i < n; i++) {
    s.put(proj('w' + String(i)));
    assert.equal(s.putHistory('w' + String(i), h), i < n - 1 ? 'ok' : 'trimmed');
  }
  const total = f.kv.keys('noema1:u1:a:workshop.s.').reduce((t, k) => t + (f.kv.data.get(k)?.length ?? 0), 0);
  assert.ok(total <= HISTORY_TOTAL_MAX, `all histories within the budget: ${String(total)}`);
  for (const k of f.kv.keys('noema1:u1:a:workshop.s.')) assert.ok((f.kv.data.get(k)?.length ?? 0) <= HISTORY_CHARS_MAX);
});

test('what changed elsewhere: the ids of the projects whose keys changed', () => {
  const f = fakeKv();
  const s = workshopStore(f);
  const heard: string[][] = [];
  const off = s.watch(ids => heard.push([...ids]));
  f.elsewhere(['noema1:u1:a:workshop.p.w1', 'noema1:u1:a:workshop.s.w2', 'noema1:u1:a:workshop.s.w1', 'noema1:u1:a:settings']);
  f.elsewhere(['noema1:u1:a:settings']);
  off();
  f.elsewhere(['noema1:u1:a:workshop.p.w9']);
  assert.deepEqual(heard, [['w1', 'w2']]);
});

test('accounts never mix: a refused copy belongs to its account', () => {
  let acc = 'a';
  const f = fakeKv();
  f.kv.accountKey = n => `noema1:${acc}:a:${n}`;
  const s = workshopStore(f);
  s.put(proj('w1'));
  f.refuse('paused');
  s.put(proj('w1', 'mine\n'));
  acc = 'b';
  assert.deepEqual(s.unsaved(), []);
  assert.equal(s.get('w1'), null);
  acc = 'a';
  assert.equal(s.get('w1')?.files['main.py'], 'mine\n');
  assert.ok(f.gets() > 0);
});
