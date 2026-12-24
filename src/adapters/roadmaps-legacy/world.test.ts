/* The Roadmaps' world over the older globals: read at the call (a stub set later is used), absent parts null, the
   library's notice falling back to a toast, a .noema.zip read with its files, a zip of material listed. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoemaError } from '../../kernel/errors.ts';
import { legacyWorld } from './world.ts';

test('the globals are read at the call; what is not loaded is null', async () => {
  const root: Record<string, unknown> = {};
  const W = legacyWorld(() => root);
  assert.equal(W.cloud(), null);
  assert.equal(W.sourceFiles(), null);
  assert.equal(W.viewer(), null);
  assert.equal(W.content(), null);
  assert.equal(W.bridges(), null);
  const none = await W.library().subjects('a');
  assert.ok(!none.ok && /the library \(Noema\) is not in this runtime/.test(none.error.message), 'an error, not a throw');
  assert.equal(W.llm().replyLang(), null);
  const kv: string[] = [];
  root['NoemaCore'] = {
    cloud: {
      session: () => ({ user: { id: 'u1', email: 'a@b.c' } }),
      kvDelete: (k: string) => {
        kv.push(k);
        return Promise.resolve();
      },
    },
  };
  assert.equal(W.cloud()?.user()?.id, 'u1');
  await W.cloud()?.kvDelete('x');
  assert.deepEqual(kv, ['x']);
});

test('the library: a notice is a toast where there is no bell; the account’s name', () => {
  const toasts: string[] = [];
  const root: Record<string, unknown> = { Noema: { toast: (m: string) => toasts.push(m), getAccount: () => ({ name: 'Iro' }) } };
  const L = legacyWorld(() => root).library();
  L.notice('news');
  assert.deepEqual(toasts, ['news']);
  assert.equal(L.accountName('a'), 'Iro');
});

test('a package is read with its files; the 文A lookup alone is not the service; a zip is listed', async () => {
  const root: Record<string, unknown> = {
    NoemaCore: {
      sourceFiles: {
        readBundle: () => Promise.resolve({ pack: { format: 'noema-pack' } }),
        bundleFiles: (_b: unknown, p: { format: string }) => Promise.resolve({ of: p.format }),
      },
      bridges: { pairKey: () => '' },
      viewer: {
        loadZip: () =>
          Promise.resolve({ files: { 'a/b.pdf': { name: 'a/b.pdf', dir: false, async: () => Promise.resolve(new Blob(['x'])) } } }),
      },
      content: {
        checkPack: () => ({ errors: [] }),
        requiredLocales: () => {
          throw new Error('bad scope');
        },
      },
      errors: { report: () => undefined },
    },
  };
  const W = legacyWorld(() => root);
  assert.deepEqual(await W.sourceFiles()?.readPackage(new Blob([])), {
    ok: true,
    value: { pack: { format: 'noema-pack' }, files: { of: 'noema-pack' } },
  });
  assert.equal(W.bridges(), null);
  const z = await W.viewer()?.readZip(new ArrayBuffer(0));
  assert.deepEqual(z?.ok ? z.value.map(e => e.name) : z, ['a/b.pdf']);
  assert.equal(W.content()?.requiredLocales('en', {}), null);
  assert.deepEqual(await W.content()?.checkPack({}), { ok: true, value: { errors: [] } });
});

test('what the older scripts throw comes back as a Result with a NoemaError, never as an exception (ADR 004)', async () => {
  const root: Record<string, unknown> = {
    NoemaCore: {
      cloud: {
        api: () => Promise.reject(Object.assign(new Error('HTTP 403'), { code: 'cloud.permission' })),
        kvRows: () => {
          throw new Error('offline');
        },
      },
    },
  };
  const W = legacyWorld(() => root);
  const CL = W.cloud();
  const a = await CL?.api('x');
  assert.ok(a && !a.ok && a.error instanceof NoemaError && a.error.code === 'cloud.permission' && a.error.message === 'HTTP 403');
  const k = await CL?.kvRows('a:');
  assert.ok(k && !k.ok && k.error.message === 'offline', 'a synchronous throw too');
  const g = await W.library().getPackById('a', 'p');
  assert.ok(!g.ok && g.error.code === 'dependency.unavailable', 'no library here: an error, not a throw');
  assert.equal(W.llm().pick('a', 'auto'), null, 'no AI helpers: none can be used');
  assert.ok(!W.page().download(new Blob([]), 'x').ok, 'no page');
});
