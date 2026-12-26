/// <reference types="node" />
/** The browser's Companion adapter (docs/adr/083) passes the Companion contract against the memory app served as fetch, and
    its own rules: the port found among COMPANION_PORTS past another app, the loopback permission read before any call (no
    call while the browser would ask, unless from a click), the token only in DeviceSecrets and in the Authorization header,
    the loopback address space on every fetch, a call that hangs stopped in time. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256Hex } from '../../kernel/bytes.ts';
import { companionKeyFingerprint, companionSecretName, companionTokenCheck } from '../../contracts/companion.ts';
import { companionContract } from '../../ports/contract/companion.contract.ts';
import { memoryDeviceSecrets } from '../memory/device-secrets.ts';
import { memoryCompanionApp, type CompanionApp } from '../memory/companion.ts';
import { fakeCompanionFetch, fakeKey } from '../testing/fake-companion.ts';
import { companionHttp, type CompanionFetch, type LoopbackPermission } from './companion.ts';

const ORIGIN = 'https://noema.anr.4kq.net';
const BLOB = 'a starting .blend, as the packs host serves it';
const T0 = Date.UTC(2026, 11, 26, 9);

function appAt(now: () => number): CompanionApp {
  return memoryCompanionApp({
    now,
    programs: [
      { id: 'fusion', found: true, version: '2.0.21508', bridge: 'connected' },
      { id: 'blender', found: true, version: '4.2.3' },
    ],
    blobs: { [sha256Hex(BLOB)]: BLOB },
  });
}

companionContract('loopback HTTP (the memory app served as fetch, a squatter on the first port)', async () => {
  let t = T0;
  let account: string | null = 'acc_1';
  const app = appAt(() => t);
  // the Helper before and after its key changed (D1): the same app behind two fakes that sign with two keys
  const before = fakeCompanionFetch({ app, origin: ORIGIN, port: 47614, squatter: 47613, key: fakeKey() });
  const after = fakeCompanionFetch({ app, origin: ORIGIN, port: 47614, squatter: 47613, key: fakeKey() });
  let rekeyed = false;
  const fetch: CompanionFetch = (url, init) => (rekeyed ? after : before)(url, init);
  const browser = () =>
    companionHttp({
      fetch,
      secrets: memoryDeviceSecrets(),
      account: () => account,
      origin: ORIGIN,
      now: () => t,
      permission: () => Promise.resolve('granted'),
    });
  await Promise.resolve();
  return {
    companion: browser(),
    control: Object.assign(Object.create(app.control) as typeof app.control, {
      rekey: () => {
        rekeyed = true;
      },
    }),
    advance: ms => {
      t += ms;
    },
    signIn: a => {
      account = a;
    },
    browser,
    blob: { sha256: sha256Hex(BLOB), bytes: BLOB.length },
  };
});

function setup(o: { permission?: LoopbackPermission; hang?: (p: string) => boolean } = {}) {
  const app = appAt(() => T0);
  const fake = fakeCompanionFetch({ app, origin: ORIGIN, ...(o.hang ? { hang: o.hang } : {}) });
  const seen: Parameters<CompanionFetch>[1][] = [];
  const fetch: CompanionFetch = (url, init) => {
    seen.push(init);
    return fake(url, init);
  };
  let perm: LoopbackPermission = o.permission ?? 'granted';
  const secrets = memoryDeviceSecrets();
  const companion = companionHttp({
    fetch,
    secrets,
    account: () => 'acc_1',
    origin: ORIGIN,
    now: () => T0,
    permission: () => Promise.resolve(perm),
    // a timer that keeps the test's event loop (AbortSignal.timeout's does not)
    timeout: ms => {
      const c = new AbortController();
      setTimeout(
        () => {
          c.abort();
        },
        Math.min(ms, 50),
      );
      return c.signal;
    },
  });
  return { app, fake, seen, secrets, companion, setPerm: (p: LoopbackPermission) => (perm = p) };
}

test('while the browser would ask for the loopback permission, status() makes no call (unasked) until a click asks', async () => {
  const s = setup({ permission: 'prompt' });
  const a = await s.companion.status();
  assert.ok(a.ok);
  assert.equal(a.value.state, 'unasked');
  assert.equal(s.fake.calls.length, 0, 'no fetch: it would prompt without a click');
  const b = await s.companion.status({ ask: true });
  assert.ok(b.ok);
  assert.equal(b.value.state, 'unpaired');
  s.setPerm('denied');
  const c = await s.companion.status();
  assert.ok(c.ok);
  assert.equal(c.value.state, 'blocked');
});

test('every fetch names the loopback address space; the token is only in DeviceSecrets and the Authorization header', async () => {
  const s = setup();
  const p = await s.companion.pair({ deviceLabel: 'Maria’s laptop' });
  assert.ok(p.ok);
  const c = await s.companion.confirm(p.value.pairingId, s.app.control.codeOf(p.value.pairingId) ?? '');
  assert.ok(c.ok);
  assert.ok(!JSON.stringify(c.value).includes('token'), 'the link holds no token');
  const kept = await s.secrets.get(companionSecretName('acc_1', ORIGIN));
  assert.ok(kept);
  const token = (JSON.parse(kept) as { token: string }).token;
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.ok((await s.companion.programs()).ok);
  assert.ok(s.seen.every(i => i.targetAddressSpace === 'loopback'));
  const withToken = s.seen.filter(i => i.headers['authorization']);
  assert.ok(withToken.length > 0 && withToken.every(i => i.headers['authorization'] === `Bearer ${token}`));
  assert.ok(
    s.seen.every(i => !(i.body ?? '').includes(token)),
    'never in a body',
  );
  // pairing and hello send none
  assert.ok(s.seen.filter(i => (i.body ?? '').includes('pairingId') || i.method === 'GET').some(i => !i.headers['authorization']));
});

test('a call that hangs is stopped in time (dependency.timeout); a Companion that answers no JSON is not one', async () => {
  const s = setup({ hang: p => p === '/v1/programs' });
  const p = await s.companion.pair({});
  assert.ok(p.ok);
  assert.ok((await s.companion.confirm(p.value.pairingId, s.app.control.codeOf(p.value.pairingId) ?? '')).ok);
  const r = await s.companion.programs();
  assert.ok(!r.ok);
  assert.equal(r.error.code, 'dependency.timeout');
  const odd = companionHttp({
    fetch: () => Promise.resolve({ status: 200, json: () => Promise.reject(new SyntaxError('not JSON')) }),
    secrets: memoryDeviceSecrets(),
    account: () => 'acc_1',
    origin: ORIGIN,
    now: () => T0,
    permission: () => Promise.resolve('granted'),
  });
  const st = await odd.status();
  assert.ok(st.ok);
  assert.equal(st.value.state, 'absent');
});

test('a Companion of another API version is outdated; one that refuses this origin is refused (not the browser: C9)', async () => {
  const app = memoryCompanionApp({ now: () => T0, api: 2 });
  const c = companionHttp({
    fetch: fakeCompanionFetch({ app, origin: ORIGIN }),
    secrets: memoryDeviceSecrets(),
    account: () => 'acc_1',
    origin: ORIGIN,
    now: () => T0,
    permission: () => Promise.resolve('granted'),
  });
  const s = await c.status();
  assert.ok(s.ok);
  assert.equal(s.value.state, 'outdated');
  assert.equal(s.value.api, 2);
  const foreign = companionHttp({
    fetch: fakeCompanionFetch({ app: memoryCompanionApp({ now: () => T0 }), origin: 'https://evil.example' }),
    secrets: memoryDeviceSecrets(),
    account: () => 'acc_1',
    origin: 'https://evil.example',
    now: () => T0,
    permission: () => Promise.resolve('granted'),
  });
  const f = await foreign.status();
  assert.ok(f.ok);
  assert.equal(f.value.state, 'refused');
});

/** pairs acc_1 through `fetch` and answers what was kept */
async function pairWith(fetch: CompanionFetch, app: CompanionApp) {
  const secrets = memoryDeviceSecrets();
  const companion = companionHttp({
    fetch,
    secrets,
    account: () => 'acc_1',
    origin: ORIGIN,
    now: () => T0,
    permission: () => Promise.resolve('granted'),
  });
  const p = await companion.pair({});
  assert.ok(p.ok, p.ok ? '' : p.error.code);
  const c = await companion.confirm(p.value.pairingId, app.control.codeOf(p.value.pairingId) ?? '');
  assert.ok(c.ok, c.ok ? '' : c.error.code);
  const kept = JSON.parse((await secrets.get(companionSecretName('acc_1', ORIGIN))) ?? '{}') as { token: string; key: string };
  return { companion, secrets, kept, fingerprint: p.value.fingerprint };
}

test('C4: pairing shows the fingerprint of the key that signed the hello, and pins that key with the token', async () => {
  const app = appAt(() => T0);
  const fake = fakeCompanionFetch({ app, origin: ORIGIN });
  const { kept, fingerprint } = await pairWith(fake, app);
  const real = await fake.key();
  assert.equal(kept.key, real.pub);
  assert.equal(fingerprint, companionKeyFingerprint(real.pub));
  assert.match(fingerprint, /^[0-9A-F]{4}( [0-9A-F]{4}){3}$/);
});

test('C4: once paired, a hello signed with another key is not the Companion: the token goes only to the real one', async () => {
  const app = appAt(() => T0);
  const key = fakeKey();
  const { secrets } = await pairWith(fakeCompanionFetch({ app, origin: ORIGIN, port: 47614, key }), app);
  // an impostor now holds 47613 (the first port tried); the real Companion, the same key, is on 47614
  const fake = fakeCompanionFetch({ app, origin: ORIGIN, port: 47614, impostor: 47613, key });
  const c = companionHttp({
    fetch: fake,
    secrets,
    account: () => 'acc_1',
    origin: ORIGIN,
    now: () => T0,
    permission: () => Promise.resolve('granted'),
  });
  const s = await c.status();
  assert.ok(s.ok);
  assert.equal(s.value.state, 'paired', 'the impostor is skipped');
  assert.ok((await c.programs()).ok);
  assert.equal(fake.tokensSeen.get(47613), undefined, 'the impostor got no token');
  assert.ok((fake.tokensSeen.get(47614) ?? []).length > 0);
  // the real Companion stops: only the impostor answers, with a valid signature of its own key. That reads as a Helper
  // with a new key (review 2 D1): the page pairs again, where the learner compares the fingerprint; no token goes there
  app.control.stop();
  const r = await c.programs();
  assert.ok(!r.ok);
  assert.equal(r.error.code, 'companion.unpaired');
  const t = await c.status();
  assert.ok(t.ok);
  assert.equal(t.value.state, 'unpaired', 'the pairing was forgotten by the call before');
  assert.equal(fake.tokensSeen.get(47613), undefined, 'still no token');
});

test('D1: the Helper’s key changed after pairing: rekeyed with the new fingerprint, not absent; the token is forgotten', async () => {
  const app = appAt(() => T0);
  const { secrets } = await pairWith(fakeCompanionFetch({ app, origin: ORIGIN, port: 47614, key: fakeKey() }), app);
  const fresh = fakeCompanionFetch({ app, origin: ORIGIN, port: 47614, key: fakeKey() });
  const c = companionHttp({
    fetch: fresh,
    secrets,
    account: () => 'acc_1',
    origin: ORIGIN,
    now: () => T0,
    permission: () => Promise.resolve('granted'),
  });
  const s = await c.status();
  assert.ok(s.ok);
  assert.equal(s.value.state, 'rekeyed');
  assert.equal(s.value.fingerprint, companionKeyFingerprint((await fresh.key()).pub));
  assert.equal(await secrets.get(companionSecretName('acc_1', ORIGIN)), null, 'the token and the pin are forgotten');
  assert.equal(fresh.tokensSeen.size, 0, 'no token went to the new key');
  const again = await c.status();
  assert.ok(again.ok);
  assert.equal(again.value.state, 'unpaired');
});

test('C18: hello asks about this browser’s own pairing (tokenCheck), never with the token; an older Helper is asked by account', async () => {
  const app = appAt(() => T0);
  const fake = fakeCompanionFetch({ app, origin: ORIGIN });
  const urls: string[] = [];
  let old = false;
  const fetch: CompanionFetch = (url, init) => {
    urls.push(url);
    if (old && url.includes('tokenCheck='))
      return Promise.resolve({ status: 400, json: () => Promise.resolve({ error: { code: 'bad_request', message: 'unknown field' } }) });
    return fake(url, init);
  };
  const { companion, kept } = await pairWith(fetch, app);
  urls.length = 0;
  const s = await companion.status();
  assert.ok(s.ok);
  assert.equal(s.value.state, 'paired');
  const hellos = urls.filter(u => u.includes('/v1/hello'));
  assert.ok(hellos.length > 0 && hellos.every(u => u.includes(`tokenCheck=${companionTokenCheck(kept.token)}`)));
  assert.ok(
    urls.every(u => !u.includes(kept.token)),
    'the token is never in a URL',
  );
  old = true;
  urls.length = 0;
  const o = await companion.status();
  assert.ok(o.ok);
  assert.equal(o.value.state, 'paired', 'asked again by the account’s tag');
  assert.ok(urls.some(u => u.includes('/v1/hello') && !u.includes('tokenCheck=') && u.includes('accountTag=')));
});

test('C4: a relay of the real Companion’s signed hello from another port fails (the port is signed)', async () => {
  const app = appAt(() => T0);
  const fake = fakeCompanionFetch({ app, origin: ORIGIN, port: 47614, relay: 47613 });
  const { kept } = await pairWith(fake, app);
  const c = companionHttp({
    fetch: fake,
    secrets: await (async () => {
      const s = memoryDeviceSecrets();
      await s.put(companionSecretName('acc_1', ORIGIN), JSON.stringify(kept));
      return s;
    })(),
    account: () => 'acc_1',
    origin: ORIGIN,
    now: () => T0,
    permission: () => Promise.resolve('granted'),
  });
  fake.tokensSeen.clear();
  assert.ok((await c.programs()).ok);
  assert.equal(fake.tokensSeen.get(47613), undefined, 'the relay on 47613 got no token');
  assert.ok((fake.tokensSeen.get(47614) ?? []).length > 0);
  assert.ok(
    fake.calls.some(x => x.startsWith('GET 47613 /v1/hello')),
    'the relay was asked, and refused',
  );
});

test('C4: a pairing kept from before the signed hello (no pinned key) is forgotten: the learner pairs again', async () => {
  const app = appAt(() => T0);
  const secrets = memoryDeviceSecrets();
  await secrets.put(companionSecretName('acc_1', ORIGIN), JSON.stringify({ token: 'x'.repeat(43), pairedAt: T0 }));
  const c = companionHttp({
    fetch: fakeCompanionFetch({ app, origin: ORIGIN }),
    secrets,
    account: () => 'acc_1',
    origin: ORIGIN,
    now: () => T0,
    permission: () => Promise.resolve('granted'),
  });
  const r = await c.programs();
  assert.ok(!r.ok);
  assert.equal(r.error.code, 'companion.unpaired');
});
