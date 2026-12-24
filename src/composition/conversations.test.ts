/** The conversation store (application/conversation-store.ts, as NoemaCore.conversations composes it) over memory adapters. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { manualClock } from '../adapters/memory/clock.ts';
import { catalogI18n } from '../adapters/memory/i18n.ts';
import type { ConversationFolder } from '../ports/conversations.ts';
import { createConversationStore } from '../features/tutor/application/conversation-store.ts';
import type { Json } from '../features/tutor/domain/record.ts';

function store() {
  const storage = memoryStorage(),
    clock = manualClock(Date.UTC(2026, 11, 1, 10)),
    failed: unknown[] = [];
  let n = 0;
  const s = createConversationStore({
    docs: storage.docs,
    kv: storage.kv,
    clock,
    i18n: catalogI18n({ en: { 'loader.convo.tutor': 'Tutor' } }),
    random: k => String(++n).padStart(k, '0'),
    appName: () => 'Noema',
    listenerFailed: e => failed.push(e),
  });
  return { s, storage, clock, failed };
}
const value = <T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw r.error as Error;
  return r.value;
};

/** a folder in a map: path → text */
function folder(files: Map<string, string>, at = ''): ConversationFolder {
  return {
    dir: name => Promise.resolve(folder(files, at + name + '/')),
    write: (name, text) => {
      files.set(at + name, text);
      return Promise.resolve();
    },
    remove: name => {
      files.delete(at + name);
      return Promise.resolve();
    },
  };
}

test('put → get → list: normalised, per account, sorted by id; a change event and a dirty mark; a listener that fails is reported', async () => {
  const { s, storage, failed } = store();
  const seen: string[] = [];
  const off = s.onChange((a, r) => seen.push(a + ':' + r.id));
  s.onChange(() => {
    throw new Error('listener');
  });
  const r = value(await s.put('u1', { id: 'cv_b', messages: [{ role: 'user', content: 'hi' }], subject: { id: 's1' } }));
  value(await s.put('u1', { id: 'cv_a', kind: 'grading' }));
  value(await s.put('u2', { id: 'cv_c' }));
  assert.equal(r.schema, 'noema.conversation/v1');
  assert.equal(r.updatedAt, '2026-12-01T10:00:00.000Z');
  assert.deepEqual(seen, ['u1:cv_b', 'u1:cv_a', 'u2:cv_c']);
  assert.equal(failed.length, 3);
  off();
  assert.deepEqual(
    value(await s.list('u1')).map(x => x.id),
    ['cv_a', 'cv_b'],
  );
  assert.deepEqual(
    value(await s.list('u1', { subject: 's1' })).map(x => x.id),
    ['cv_b'],
  );
  assert.deepEqual(
    value(await s.list('u1', { kinds: ['grading'] })).map(x => x.id),
    ['cv_a'],
  );
  assert.equal(storage.kvMap.get('noema1:u1:meta:convoDirty'), '["cv_b","cv_a"]');
  assert.equal(value(await s.get('u1', 'cv_none')), null);
});

test('a save keeps the stored copy’s turns it lacks (another device) as branches; remove leaves a tombstone; clear empties', async () => {
  const { s } = store();
  value(
    await s.put('u1', {
      id: 'cv_x',
      messages: [
        { id: 'm1', role: 'user', content: 'a' },
        { id: 'm2', role: 'assistant', content: 'b' },
      ],
    }),
  );
  const r = value(await s.put('u1', { id: 'cv_x', messages: [{ id: 'm1', role: 'user', content: 'a' }] }, { silent: true }));
  assert.deepEqual(
    (r['branches'] as Json[]).map(b => b['id']),
    ['m2'],
  );
  value(await s.remove('u1', 'cv_x'));
  assert.deepEqual(value(await s.list('u1')), []);
  const t = value(await s.list('u1', { includeDeleted: true }))[0];
  assert.equal(t?.deleted, true);
  assert.deepEqual(t.messages, []);
  value(await s.clear('u1'));
  assert.deepEqual(value(await s.list('u1', { includeDeleted: true })), []);
});

test('two saves of one record at once (a pulled copy and a new turn): the second merges with the first, no turn is lost', async () => {
  const { s } = store();
  const m1 = { id: 'm1', role: 'user', content: 'a' };
  value(await s.put('u1', { id: 'cv_r', messages: [m1] }));
  // a copy from the cloud with another device's turn, and the tutor's own new turn, both from the copy with m1 only
  const [pulled, mine] = await Promise.all([
    s.put('u1', { id: 'cv_r', messages: [m1, { id: 'm2', role: 'assistant', content: 'from B' }] }, { silent: true, keepUpdatedAt: true }),
    s.put('u1', { id: 'cv_r', messages: [m1, { id: 'm3', role: 'assistant', content: 'from here' }] }),
  ]);
  assert.ok(pulled.ok && mine.ok);
  const kept = value(await s.get('u1', 'cv_r'));
  const ids = [...(kept?.messages ?? []), ...((kept?.['branches'] as Json[] | undefined) ?? [])].map(m => m['id']);
  assert.deepEqual([...ids].sort(), ['m1', 'm2', 'm3']);
});

test('a save that fails does not block the next save of the record', async () => {
  const { s, storage } = store();
  const put = storage.docs.put.bind(storage.docs);
  let fail = true;
  storage.docs.put = (c, k, v) => {
    if (fail) {
      fail = false;
      return Promise.reject(new Error('disk'));
    }
    return put(c, k, v);
  };
  const [a, b] = await Promise.allSettled([s.put('u1', { id: 'cv_f' }), s.put('u1', { id: 'cv_f', title: 't' })]);
  assert.equal(a.status, 'rejected');
  assert.equal(b.status === 'fulfilled' && b.value.ok, true);
});

test('migrateLegacy: the old per-subject keys become records once', async () => {
  const { s, storage } = store();
  storage.kvMap.set('noema1:u1:s:phys:convos', JSON.stringify([{ id: 'old', msgs: [{ role: 'user', text: 'q', t: 1 }] }, { msgs: [] }]));
  assert.equal(value(await s.migrateLegacy('u1', [{ id: 'phys', title: 'Physics' }])), 1);
  assert.equal(value(await s.migrateLegacy('u1', [])), 0);
  const [r] = value(await s.list('u1'));
  assert.deepEqual(r?.['subject'], { id: 'phys', title: 'Physics' });
  assert.deepEqual(r['account'], { id: 'u1' });
});

test('writeToFolder: the changed records as .json and .md, a tombstone without its .md, the index; then nothing is dirty', async () => {
  const { s, storage } = store();
  const files = new Map<string, string>();
  value(
    await s.put('u1', {
      id: 'cv_1',
      subject: { id: 's1' },
      createdAt: '2026-11-05T10:00:00.000Z',
      messages: [{ role: 'user', content: 'x' }],
    }),
  );
  value(await s.put('u1', { id: 'cv_2', createdAt: '2026-11-05T10:00:00.000Z' }));
  assert.equal(value(await s.writeToFolder('u1', folder(files))), 2);
  assert.deepEqual([...files.keys()].sort(), [
    'conversations/_general/2026-11/cv_2.json',
    'conversations/_general/2026-11/cv_2.md',
    'conversations/index.json',
    'conversations/s1/2026-11/cv_1.json',
    'conversations/s1/2026-11/cv_1.md',
  ]);
  assert.match(files.get('conversations/s1/2026-11/cv_1.md') ?? '', /\| Noema \|/);
  assert.equal(storage.kvMap.get('noema1:u1:meta:convoDirty'), '[]');
  assert.equal(value(await s.writeToFolder('u1', folder(files))), 0);
  value(await s.remove('u1', 'cv_2'));
  assert.equal(value(await s.writeToFolder('u1', folder(files))), 1);
  assert.ok(!files.has('conversations/_general/2026-11/cv_2.md'));
  assert.equal(value(await s.writeToFolder('u1', folder(files), { all: true })), 2);
  assert.equal((JSON.parse(files.get('conversations/index.json') ?? '{}') as Json)['count'], 2);
});

test('writeToFolder: a folder that fails is a storage.failed error', async () => {
  const { s } = store();
  value(await s.put('u1', { id: 'cv_1' }));
  const bad: ConversationFolder = {
    dir: () => Promise.reject(new Error('denied')),
    write: () => Promise.resolve(),
    remove: () => Promise.resolve(),
  };
  const r = await s.writeToFolder('u1', bad);
  assert.ok(!r.ok && r.error.code === 'storage.failed');
});
