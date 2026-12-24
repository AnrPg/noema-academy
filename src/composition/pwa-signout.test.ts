/* Signing out on a shared device (phase-2 review S3-24, R2-S3-10): only the signed-out account's unsent hand-ins and their
   uploads go, another account's stay; the push subscription goes (the server told first) only when it is theirs. */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forgetAccount } from './pwa.ts';

function memory(init: Record<string, string>): Storage {
  const m = new Map(Object.entries(init));
  return {
    get length() {
      return m.size;
    },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => m.get(k) ?? null,
    setItem: (k, v) => {
      m.set(k, v);
    },
    removeItem: k => {
      m.delete(k);
    },
    clear: () => {
      m.clear();
    },
  };
}

test('only the account signing out loses its hand-ins; its push is unsubscribed on the server first', async () => {
  const store = memory({
    'noema-inst:outbox:ana': JSON.stringify([{ clientKey: 'h1', partIds: ['pt_1'] }]),
    'noema-inst:outbox:ben': JSON.stringify([{ clientKey: 'h2', partIds: ['pt_2'] }]),
    'noema-inst:tus:pt_1': 'https://up/1',
    'noema-inst:tus:pt_2': 'https://up/2',
    'noema-inst:push': JSON.stringify({ person: 'ana', endpoint: 'https://push/1' }),
  });
  const sent: { url: string; body: string; auth: string }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = ((url: string, init: RequestInit) => {
    sent.push({ url, body: init.body as string, auth: new Headers(init.headers).get('authorization') ?? '' });
    return Promise.resolve(new Response('{}'));
  }) as typeof fetch;
  try {
    const w = Object.assign(Object.create(window) as Window, {
      NOEMA_CONFIG: { apiUrl: 'https://api.test/' },
      NoemaCore: { cloud: { session: () => ({ access_token: 'tok' }) } },
      crypto: globalThis.crypto,
    });
    forgetAccount('ana', store, w);
    await new Promise(r => setTimeout(r, 10));
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(store.getItem('noema-inst:outbox:ana'), null);
  assert.equal(store.getItem('noema-inst:tus:pt_1'), null);
  assert.ok(store.getItem('noema-inst:outbox:ben'), 'another account’s hand-ins stay');
  assert.ok(store.getItem('noema-inst:tus:pt_2'));
  assert.equal(store.getItem('noema-inst:push'), null);
  assert.deepEqual(sent, [{ url: 'https://api.test/v1/comm/unsubscribe-push', body: '{"endpoint":"https://push/1"}', auth: 'Bearer tok' }]);
  // ben signs out next: the subscription is no longer his, nothing is sent
  forgetAccount('ben', store, window);
  assert.equal(store.getItem('noema-inst:outbox:ben'), null);
});
