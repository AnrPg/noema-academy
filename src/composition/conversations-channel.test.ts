/// <reference types="node" />
/** The conversations channel's queue (src/features/sync/application/conversations-channel.ts): kept in the device's keys,
    so a change survives a reload; an id leaves it only after its batch was taken; a failed read or send keeps it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { err, ok, OK_VOID } from '../kernel/result.ts';
import { NoemaError } from '../kernel/errors.ts';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { createErrorReporter } from '../adapters/local/error-reporter.ts';
import type { ConversationServer, SyncConversation } from '../ports/cloud.ts';
import { createConversationsChannel, type ConversationsChannelDeps } from '../features/sync/application/conversations-channel.ts';

const ACC = 'u_1';
const QUIET = { debug() {}, info() {}, warn() {}, error() {} };

function world() {
  const storage = memoryStorage();
  const records = new Map<string, SyncConversation>([
    ['cv_a', { id: 'cv_a', updatedAt: '2026-12-24T10:00:00.000Z' }],
    ['cv_b', { id: 'cv_b', updatedAt: '2026-12-24T10:00:01.000Z' }],
  ]);
  const sent: string[][] = [];
  const o = { failRead: false, failSend: false, onSend: (): void => undefined };
  const server: ConversationServer = {
    put: recs => {
      o.onSend();
      if (o.failSend) return Promise.resolve(err(new NoemaError('cloud.network', 'offline')));
      sent.push(recs.map(r => r.id));
      return Promise.resolve(OK_VOID);
    },
    since: () => Promise.resolve(ok({ records: [], cursor: null })),
  };
  const deps = (): ConversationsChannelDeps => ({
    kv: storage.kv,
    server,
    store: {
      get: (_a, id) => (o.failRead ? Promise.reject(new Error('IndexedDB')) : Promise.resolve(records.get(id) ?? null)),
      keep: () => Promise.resolve(),
    },
    changed: () => undefined,
    errors: createErrorReporter({ console: QUIET }),
  });
  return { storage, sent, o, deps, records };
}
const pending = async (ch: { pending(a: string): Promise<{ ok: boolean; value?: number }> }): Promise<number | undefined> =>
  (await ch.pending(ACC)).value;

test('a noted change survives a reload of the page (the queue is in the device keys) and is sent then', async () => {
  const w = world();
  createConversationsChannel(w.deps()).note(ACC, 'cv_a');
  const reloaded = createConversationsChannel(w.deps());
  assert.equal(await pending(reloaded), 1);
  const x = await reloaded.push(ACC, { keepalive: false });
  assert.deepEqual(x, ok(1));
  assert.deepEqual(w.sent, [['cv_a']]);
  assert.equal(await pending(reloaded), 0);
  assert.equal(await pending(createConversationsChannel(w.deps())), 0, 'the sent id left the stored queue too');
});

test('a read that fails during a push keeps every queued id', async () => {
  const w = world();
  const ch = createConversationsChannel(w.deps());
  ch.note(ACC, 'cv_a');
  ch.note(ACC, 'cv_b');
  w.o.failRead = true;
  const x = await ch.push(ACC, { keepalive: false });
  assert.equal(x.ok, false);
  assert.equal(await pending(ch), 2);
  assert.equal(await pending(createConversationsChannel(w.deps())), 2);
  w.o.failRead = false;
  assert.deepEqual(await ch.push(ACC, { keepalive: false }), ok(2));
  assert.equal(await pending(ch), 0);
});

test('a send that fails keeps the ids; a record changed again during its push stays queued', async () => {
  const w = world();
  const ch = createConversationsChannel(w.deps());
  ch.note(ACC, 'cv_a');
  w.o.failSend = true;
  assert.equal((await ch.push(ACC, { keepalive: false })).ok, false);
  assert.equal(await pending(createConversationsChannel(w.deps())), 1);
  w.o.failSend = false;
  w.o.onSend = () => {
    ch.note(ACC, 'cv_a'); // the tutor saved a new turn while the older copy was on its way
  };
  assert.deepEqual(await ch.push(ACC, { keepalive: false }), ok(1));
  assert.equal(await pending(ch), 1);
  w.o.onSend = () => undefined;
  assert.deepEqual(await ch.push(ACC, { keepalive: false }), ok(1));
  assert.equal(await pending(ch), 0);
});

test('an id whose record is gone leaves the queue without a send', async () => {
  const w = world();
  const ch = createConversationsChannel(w.deps());
  ch.note(ACC, 'cv_gone');
  assert.deepEqual(await ch.push(ACC, { keepalive: false }), ok(0));
  assert.deepEqual(w.sent, []);
  assert.equal(await pending(ch), 0);
});
