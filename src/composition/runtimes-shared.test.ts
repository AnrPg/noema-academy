/// <reference types="node" />
/**
 * The build's sharing of build/runtimes.js with the code workshop (tools/esbuild.mjs runtimesShared, RUNTIMES_SHARED of
 * src/composition/runtimes.ts, ADR 056): the table is read exactly (a reformat fails instead of sharing nothing), a module bundled
 * twice is found, the stamp is stable, and a piece built with the plugin refuses to run without build/runtimes.js, beside another
 * build's, or when a shared export is missing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
interface Table {
  keys: Set<string>;
  exportsOf: (key: string) => Promise<string[]>;
  stamp: () => Promise<string>;
}
interface BuildTools {
  runtimesTableKeys: (text: string) => string[] | null;
  runtimesTable: (root?: string) => Table;
  runtimesOverlap: (
    piece: readonly string[],
    runtimes: readonly string[],
    keys: Iterable<string>,
  ) => { duplicates: string[]; unused: string[] };
  runtimesShared: (root: string, table: Table, stamp: string, out: string) => unknown;
}
interface Esbuild {
  build: (o: Record<string, unknown>) => Promise<{ outputFiles: { text: string }[] }>;
}
const toolsUrl = pathToFileURL(path.join(ROOT, 'tools', 'esbuild.mjs')).href;
const tools = (): Promise<BuildTools> => import(toolsUrl) as Promise<BuildTools>;
const esbuildPkg = 'esbuild';
const esbuild = async (): Promise<Esbuild> => ((await import(esbuildPkg)) as { default: Esbuild }).default;

const RUNTIMES_TS = readFileSync(path.join(ROOT, 'src', 'composition', 'runtimes.ts'), 'utf8');

test('the table of src/composition/runtimes.ts: exactly its keys, each imported there', async () => {
  const t = await tools();
  const keys = t.runtimesTableKeys(RUNTIMES_TS);
  assert.ok(keys);
  const body = RUNTIMES_TS.slice(RUNTIMES_TS.indexOf('export const RUNTIMES_SHARED'));
  const loose = [...body.slice(0, body.indexOf('\n}')).matchAll(/'(src\/[^']+)'/g)].map(m => m[1]);
  assert.deepEqual(keys, loose, 'every quoted key of the literal is read');
  for (const k of ['src/runtimes/code/editor-door.ts', 'src/runtimes/code/sqlplan.ts', 'src/runtimes/code/python.ts'])
    assert.ok(keys.includes(k), k);
  for (const k of keys) assert.ok(RUNTIMES_TS.includes(`from '../${k.slice('src/'.length)}'`), `${k} is imported by runtimes.ts`);
});

test('the table parser: no table, comments, a line it cannot read, a key twice', async () => {
  const t = await tools();
  assert.equal(t.runtimesTableKeys('export const OTHER = {};\n'), null);
  const ok = "export const RUNTIMES_SHARED = {\n  // a note\n\n  'src/a/b.ts': b,\n  'src/c-d/e.ts': e,\n};\n";
  assert.deepEqual(t.runtimesTableKeys(ok), ['src/a/b.ts', 'src/c-d/e.ts']);
  assert.throws(() => t.runtimesTableKeys("export const RUNTIMES_SHARED = { 'src/a/b.ts': b, 'src/c.ts': c };\n"), /RUNTIMES_SHARED/);
  assert.throws(() => t.runtimesTableKeys('export const RUNTIMES_SHARED = {\n  \'src/a/b.ts\': b,\n  "src/c.ts": c,\n};\n'), /cannot read/);
  assert.throws(() => t.runtimesTableKeys("export const RUNTIMES_SHARED = {\n  'src/a.ts': a,\n  'src/a.ts': b,\n};\n"), /twice/);
});

test('the overlap of a piece with build/runtimes.js: duplicates fail, unused keys warn', async () => {
  const t = await tools();
  const r = t.runtimesOverlap(
    ['src/w.ts', 'src/runtimes/code/editor-door.ts', 'noema-runtimes-shared:#check', 'noema-runtimes-shared:src/a.ts'],
    ['src/a.ts', 'src/runtimes/code/editor-door.ts', 'src/b.ts'],
    ['src/a.ts', 'src/b.ts'],
  );
  assert.deepEqual(r, { duplicates: ['src/runtimes/code/editor-door.ts'], unused: ['src/b.ts'] });
  assert.deepEqual(t.runtimesOverlap(['noema-runtimes-shared:src/a.ts'], ['src/a.ts'], ['src/a.ts']), { duplicates: [], unused: [] });
});

test('the stamp: 16 hex digits, the same for the same code', async () => {
  const t = await tools();
  const a = await t.runtimesTable(ROOT).stamp(),
    b = await t.runtimesTable(ROOT).stamp();
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.equal(a, b);
});

test('a piece built with the plugin reads the shared module, and refuses a missing, stale or partial build/runtimes.js', async () => {
  const t = await tools();
  const table = t.runtimesTable(ROOT);
  const r = await (
    await esbuild()
  ).build({
    stdin: {
      contents: "import { ident } from './src/runtimes/code/sqlplan.ts';\nglobalThis.out = ident('a b');\n",
      resolveDir: ROOT,
      loader: 'ts',
    },
    absWorkingDir: ROOT,
    bundle: true,
    write: false,
    format: 'iife',
    logLevel: 'silent',
    tsconfig: path.join(ROOT, 'tsconfig.json'),
    plugins: [t.runtimesShared(ROOT, table, 'feedc0de', 'piece.js')],
  });
  const code = r.outputFiles[0]?.text ?? '';
  assert.ok(!code.includes('function planHint'), 'the shared module is not bundled');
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
        assert.equal(x.code, 'compute.unavailable');
        assert.match(x.message ?? '', re);
        return true;
      },
    );
  };
  const sqlplan = { ident: (n: string) => `"${n}"`, planHint: () => null, planTree: () => [] };
  refused({}, /build\/piece\.js: build\/runtimes\.js has not run/);
  refused(
    { __noemaRuntimesShared: { 'src/runtimes/code/sqlplan.ts': sqlplan } },
    /another build \(stamp none, this piece needs feedc0de\): reload/,
  );
  refused({ __noemaRuntimesShared: { 'src/runtimes/code/sqlplan.ts': sqlplan }, __noemaRuntimesStamp: 'old' }, /another build \(stamp old/);
  refused({ __noemaRuntimesShared: {}, __noemaRuntimesStamp: 'feedc0de' }, /shares no src\/runtimes\/code\/sqlplan\.ts/);
  refused(
    { __noemaRuntimesShared: { 'src/runtimes/code/sqlplan.ts': { ident: sqlplan.ident } }, __noemaRuntimesStamp: 'feedc0de' },
    /sqlplan\.ts lacks planHint, planTree/,
  );
  const ctx = run({ __noemaRuntimesShared: { 'src/runtimes/code/sqlplan.ts': sqlplan }, __noemaRuntimesStamp: 'feedc0de' });
  assert.equal(ctx['out'], '"a b"', 'the shared export is the one called');
});
