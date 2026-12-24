/// <reference types="node" />
/**
 * The stamps of the shared tables (P4 review 2 S3; tools/esbuild.mjs sharedStamps and uiShared, src/composition/shared-stamps.ts):
 * each table has a stable stamp, a piece built on build/app.js's table runs beside the owner of its stamp and refuses
 * (`piece.stale`) one of another build or none, and the page's piece loader hands that refusal over as it was thrown.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { NoemaError } from '../kernel/errors.ts';
import { pieceLoader } from './pieces.ts';
import { shareTable, sharedStamp } from './shared-stamps.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
interface BuildTools {
  sharedStamps: (root?: string) => Promise<Record<string, string>>;
  uiShared: (
    root: string,
    also: unknown[],
    base: [string, string],
    o: { guard: boolean; stamps: Record<string, string>; out: string },
  ) => unknown;
}
interface Esbuild {
  build: (o: Record<string, unknown>) => Promise<{ outputFiles: { text: string }[] }>;
}
const tools = (): Promise<BuildTools> => import(pathToFileURL(path.join(ROOT, 'tools', 'esbuild.mjs')).href) as Promise<BuildTools>;
const esbuildPkg = 'esbuild';
const esbuild = async (): Promise<Esbuild> => ((await import(esbuildPkg)) as { default: Esbuild }).default;

test('every shared table has a stamp: 16 hex digits, the same for the same code', async () => {
  const t = await tools();
  const a = await t.sharedStamps(ROOT),
    b = await t.sharedStamps(ROOT);
  assert.deepEqual(Object.keys(a).sort(), ['__noemaAppShared', '__noemaInstShared', '__noemaUiShared']);
  for (const s of Object.values(a)) assert.match(s, /^[0-9a-f]{16}$/);
  assert.deepEqual(a, b);
});

test("a piece on build/app.js's table runs beside its stamp and refuses another build's app.js", async () => {
  const t = await tools();
  const r = await (
    await esbuild()
  ).build({
    stdin: { contents: "import { textOf } from './src/kernel/text.ts';\nglobalThis.out = textOf('a');\n", resolveDir: ROOT, loader: 'ts' },
    absWorkingDir: ROOT,
    bundle: true,
    write: false,
    format: 'iife',
    logLevel: 'silent',
    tsconfig: path.join(ROOT, 'tsconfig.json'),
    plugins: [
      t.uiShared(ROOT, [], ['app-shared.ts', '__noemaAppShared'], {
        guard: false,
        stamps: { __noemaAppShared: 'feedc0de' },
        out: 'piece.js',
      }),
    ],
  });
  const code = r.outputFiles[0]?.text ?? '';
  assert.ok(!code.includes('function textOf'), 'the shared module is read, not bundled');
  const table = { 'src/kernel/text.ts': { textOf: (x: unknown) => `<${String(x)}>` } };
  const run = (g: Record<string, unknown>): Record<string, unknown> => {
    const ctx = vm.createContext({ ...g });
    vm.runInContext(code, ctx);
    return ctx;
  };
  const refused = (g: Record<string, unknown>, re: RegExp): void => {
    assert.throws(
      () => run(g),
      (e: unknown) => {
        const x = e as { name?: string; code?: string; message?: string };
        assert.equal(x.name, 'NoemaError');
        assert.equal(x.code, 'piece.stale');
        assert.match(x.message ?? '', re);
        return true;
      },
    );
  };
  refused(
    { __noemaAppShared: table },
    /build\/piece\.js: build\/app\.js on this page is of another build \(stamp none, this piece needs feedc0de\): reload/,
  );
  refused({ __noemaAppShared: table, __noemaAppSharedStamp: 'old' }, /stamp old/);
  assert.equal(run({ __noemaAppShared: table, __noemaAppSharedStamp: 'feedc0de' })['out'], '<a>', 'the shared export is the one called');
});

test('shareTable: the table and its stamp, once per page', () => {
  const page: Record<string, unknown> = {};
  const a = {},
    b = {};
  shareTable('__noemaTestShared', a, page);
  shareTable('__noemaTestShared', b, page);
  assert.equal(page['__noemaTestShared'], a, 'the first owner keeps its table');
  assert.equal(page['__noemaTestSharedStamp'], sharedStamp('__noemaTestShared'));
});

test('the piece loader: a piece that threw while it ran answers its own error; one that is not there, piece.unavailable', async () => {
  const g = globalThis as Record<string, unknown>;
  const listeners = new Set<(ev: { filename: string; error: unknown }) => void>();
  let behave: 'throw' | 'missing' | 'gone' = 'throw';
  const doc = {
    createElement: () => ({ src: '', onload: null as null | (() => void), onerror: null as null | (() => void) }),
    head: {
      append: (s: { src: string; onload: (() => void) | null; onerror: (() => void) | null }) => {
        queueMicrotask(() => {
          if (behave === 'gone') return s.onerror?.();
          if (behave === 'throw') {
            const e = Object.assign(new Error('build/x.js: build/app.js on this page is of another build'), {
              name: 'NoemaError',
              code: 'piece.stale',
            });
            for (const f of listeners) f({ filename: s.src, error: e });
          }
          s.onload?.();
        });
      },
    },
  };
  const saved = { document: g['document'], add: g['addEventListener'], remove: g['removeEventListener'] };
  g['document'] = doc;
  g['addEventListener'] = (_: string, f: (ev: { filename: string; error: unknown }) => void) => listeners.add(f);
  g['removeEventListener'] = (_: string, f: (ev: { filename: string; error: unknown }) => void) => listeners.delete(f);
  try {
    const load = pieceLoader<unknown>('https://x/build/app.js', 'x', '__noemaTestPiece');
    const code = async (): Promise<string> => {
      try {
        await load();
        return 'loaded';
      } catch (e) {
        assert.ok(e instanceof NoemaError);
        return e.code;
      }
    };
    assert.equal(await code(), 'piece.stale');
    behave = 'missing';
    assert.equal(await code(), 'piece.unavailable', 'a failed load is tried again');
    behave = 'gone';
    assert.equal(await code(), 'piece.unavailable');
    assert.equal(listeners.size, 0, 'the loader stops listening');
  } finally {
    g['document'] = saved.document;
    g['addEventListener'] = saved.add;
    g['removeEventListener'] = saved.remove;
  }
});
