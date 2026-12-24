/* The Roadmaps' world over the older globals: read at the call (a stub set later is used), absent parts null, the
   library's notice falling back to a toast, a .noema.zip read with its files, a zip of material listed. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { legacyWorld } from './world.ts';

test('the globals are read at the call; what is not loaded is null', async () => {
  const root: Record<string, unknown> = {};
  const W = legacyWorld(() => root);
  assert.equal(W.cloud(), null);
  assert.equal(W.sourceFiles(), null);
  assert.equal(W.viewer(), null);
  assert.equal(W.content(), null);
  assert.equal(W.bridges(), null);
  assert.throws(() => W.library().subjects('a'), /the library \(Noema\) is not in this runtime/);
  assert.equal(W.llm().replyLang(), null);
  const kv: string[] = [];
  root['NoemaCloud'] = {
    session: () => ({ user: { id: 'u1', email: 'a@b.c' } }),
    kvDelete: (k: string) => {
      kv.push(k);
      return Promise.resolve();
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
    NoemaSrcFiles: {
      readBundle: () => Promise.resolve({ pack: { format: 'noema-pack' } }),
      bundleFiles: (_b: unknown, p: { format: string }) => Promise.resolve({ of: p.format }),
    },
    NoemaCore: {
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
  assert.deepEqual(await W.sourceFiles()?.readPackage(new Blob([])), { pack: { format: 'noema-pack' }, files: { of: 'noema-pack' } });
  assert.equal(W.bridges(), null);
  const z = await W.viewer()?.readZip(new ArrayBuffer(0));
  assert.deepEqual(
    z?.map(e => e.name),
    ['a/b.pdf'],
  );
  assert.equal(W.content()?.requiredLocales('en', {}), null);
  assert.deepEqual(await W.content()?.checkPack({}), { errors: [] });
});
