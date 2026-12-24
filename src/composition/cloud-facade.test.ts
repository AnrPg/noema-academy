/// <reference types="node" />
/** NoemaCore.cloud (src/composition/cloud.ts): init() after the sync was wired keeps the channels the sync service holds,
    so a change noted afterwards is queued on the channel the loop pushes (phase-4 review R10). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { err, ok, unwrap } from '../kernel/result.ts';
import { NoemaError } from '../kernel/errors.ts';
import { manualClock } from '../adapters/memory/clock.ts';
import { memoryCloud } from '../adapters/memory/remote.ts';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { catalogI18n } from '../adapters/memory/i18n.ts';
import { createErrorReporter } from '../adapters/local/error-reporter.ts';
import type { SyncChannel } from '../features/sync/application/ports.ts';
import type { SyncService } from '../features/sync/application/sync-service.ts';
import { createCloudFacade } from './cloud.ts';
import { Container } from './container.ts';
import { SYNC } from './sync.ts';
import { CLOCK, CLOUD, CONFIG, ERRORS, I18N, STORAGE } from './tokens.ts';

const ACC = 'u_1';
const QUIET = { debug() {}, info() {}, warn() {}, error() {} };

test('init() after the sync was wired keeps its channels: later changes are pending on the channels the service pushes', async () => {
  const cloud = memoryCloud();
  cloud.addUser('a@example.com', 'pw');
  const d = cloud.device();
  unwrap(await d.auth.signIn('a@example.com', 'pw'));
  const channels: SyncChannel[] = [];
  const service = {
    addChannel: (ch: SyncChannel) => {
      channels.push(ch);
      return () => undefined;
    },
    onRemote: () => () => undefined,
    onStatus: () => () => undefined,
    start: () => undefined,
    changed: () => undefined,
  } as unknown as SyncService;
  const c = new Container();
  c.value(CONFIG, {});
  const storage = memoryStorage();
  // a full storage for the conversations' queue: it lives only in the channel's memory, so only the same channel has it
  const set = storage.kv.set.bind(storage.kv);
  storage.kv.set = (k, v) => (k.endsWith(':meta:convoUnsent') ? err(new NoemaError('storage.quota', 'full')) : set(k, v));
  c.value(STORAGE, storage);
  c.value(CLOCK, manualClock(Date.UTC(2026, 11, 24, 10)));
  c.value(I18N, catalogI18n({}));
  c.value(ERRORS, createErrorReporter({ console: QUIET }));
  c.value(CLOUD, {
    ...d,
    server: { user: () => null } as never, // the auto snapshot fails (reported); not what this test looks at
    tables: {
      list: () => Promise.resolve(ok([])),
      put: () => Promise.resolve(ok(undefined)),
      remove: () => Promise.resolve(ok(undefined)),
    },
    conversations: { put: () => Promise.resolve(ok(undefined)), since: () => Promise.resolve(ok({ records: [], cursor: null })) },
  });
  c.value(SYNC, service);
  const kvListeners: ((key: string, acc: string) => void)[] = [];
  const convoListeners: ((acc: string, r: { id: string }) => void)[] = [];
  const page = {
    Noema: { kv: { listeners: kvListeners, accountData: () => ({}) } },
    NoemaCore: {
      conversations: {
        get: () => Promise.resolve(null),
        put: () => Promise.resolve(),
        onChange: (f: (acc: string, r: { id: string }) => void) => convoListeners.push(f),
      },
    },
  };
  const facade = createCloudFacade(c, page);
  facade.startAutoSync(ACC);
  assert.deepEqual(
    channels.map(ch => ch.name),
    ['kv', 'conversations'],
  );
  await facade.init({});
  for (const f of kvListeners) f(`noema1:${ACC}:note:1`, ACC);
  for (const f of convoListeners) f(ACC, { id: 'cv_1' });
  const [kvCh, convoCh] = channels;
  assert.ok(kvCh && convoCh);
  assert.deepEqual(await kvCh.pending(ACC), ok(1));
  assert.deepEqual(await convoCh.pending(ACC), ok(1));
});
