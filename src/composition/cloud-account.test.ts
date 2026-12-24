/// <reference types="node" />
/** The account's use cases (src/features/cloud) and the subject's files (src/features/source-files) over small in-memory
    stand-ins of the cloud server: the share rules and rollback, the daily snapshots, files in parts, the files' limits and
    their index rows. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoemaError } from '../kernel/errors.ts';
import { err, ok, OK_VOID, type AsyncResult } from '../kernel/result.ts';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { createErrorReporter } from '../adapters/local/error-reporter.ts';
import type { Auth } from '../ports/auth.ts';
import type { CloudRecord, CloudServer, CloudSnapshotInfo, CloudUser } from '../ports/cloud.ts';
import { createCloudAccount } from '../features/cloud/application/account.ts';
import { SNAPSHOT_DAILY } from '../features/cloud/domain/cloud.ts';
import { createSourceFiles, type SourceCloud } from '../features/source-files/application/source-files.ts';
import type { DeviceFile, FileHost } from '../ports/source-files.ts';
import { memoryFileHost } from '../adapters/memory/file-host.ts';

const USER: CloudUser = { id: 'u1', email: 'ana@example.com', metadata: { name: 'Ana' } };

function fakeServer() {
  const objects = new Map<string, Blob>();
  const shares: CloudRecord[] = [];
  let snaps: CloudSnapshotInfo[] = [];
  let failPut: string | null = null;
  const server = {
    user: () => USER,
    saveProfile: () => Promise.resolve(OK_VOID),
    saveLocale: () => Promise.resolve(ok(USER)),
    snapshots: {
      add: (label: string) => {
        snaps = [{ id: 's' + String(snaps.length), label, createdAt: '', sizeBytes: 1 }, ...snaps];
        return Promise.resolve(OK_VOID);
      },
      list: () => Promise.resolve(ok(snaps)),
      get: () => Promise.resolve(ok(null)),
      remove: (id: string) => {
        snaps = snaps.filter(s => s.id !== id);
        return Promise.resolve(OK_VOID);
      },
    },
    objects: {
      put: (bucket: string, path: string, body: Blob): AsyncResult<void> => {
        if (failPut && path.endsWith(failPut)) return Promise.resolve(err(new NoemaError('cloud.server', 'boom')));
        objects.set(bucket + '/' + path, body);
        return Promise.resolve(OK_VOID);
      },
      get: (bucket: string, path: string) => {
        const b = objects.get(bucket + '/' + path);
        return Promise.resolve(b ? ok(b) : err(new NoemaError('cloud.unknown', 'HTTP 404')));
      },
      list: () => Promise.resolve(ok([])),
      remove: (bucket: string, paths: readonly string[]) => {
        for (const p of paths) objects.delete(bucket + '/' + p);
        return Promise.resolve(OK_VOID);
      },
      publicUrl: (b: string, p: string) => `https://x/${b}/${p}`,
    },
    shares: {
      add: (row: CloudRecord) => {
        const r = { ...row, id: 'sh' + String(shares.length + 1) };
        shares.push(r);
        return Promise.resolve(ok(r));
      },
      update: () => Promise.resolve(OK_VOID),
      remove: (id: string) => {
        shares.splice(
          shares.findIndex(s => s['id'] === id),
          1,
        );
        return Promise.resolve(OK_VOID);
      },
      incoming: () => Promise.resolve(ok([])),
      outgoing: () => Promise.resolve(ok(shares)),
    },
  };
  return {
    server: server as unknown as CloudServer,
    objects,
    shares,
    snaps: () => snaps,
    failOn: (suffix: string | null) => {
      failPut = suffix;
    },
  };
}

function account(f: ReturnType<typeof fakeServer>, now = Date.UTC(2026, 11, 23)) {
  const storage = memoryStorage();
  const a = createCloudAccount({
    auth: {} as Auth,
    server: f.server,
    kv: storage.kv,
    now: () => now,
    errors: createErrorReporter(),
    locale: () => 'el',
    collect: () => Promise.resolve({ ok: 1 }),
    chunkBytes: 4,
    i18n: { t: k => k, err: e => (e instanceof Error ? e.message : String(e)) },
  });
  return { a, storage };
}

test('share: a bad or own address is refused before anything is sent; a failed upload takes the share back', async () => {
  const f = fakeServer();
  const { a } = account(f);
  const pack = { subject: { id: 's1', title: 'S' } };
  const bad = await a.shareWith('nope', pack, {}, null);
  assert.ok(!bad.ok && bad.error.code === 'share.invalid_email');
  const own = await a.shareWith('ANA@example.com', pack, {}, null);
  assert.ok(!own.ok && own.error.code === 'share.own_email');
  f.failOn('.json');
  const failed = await a.shareWith('bo@example.com', pack, {}, 'hi');
  assert.ok(!failed.ok);
  assert.equal(f.shares.length, 0, 'the row is deleted again');
  f.failOn(null);
  const done = await a.shareWith('Bo@Example.com', pack, { ownerName: 'Ana' }, 'hi');
  assert.ok(done.ok);
  assert.equal(f.shares[0]?.['to_email'], 'bo@example.com');
  assert.ok(f.objects.has('noema-shared/sh1.json'));
});

test('files of any size: stored in parts of chunkBytes and read back whole', async () => {
  const f = fakeServer();
  const { a } = account(f);
  const put = await a.putFile('noema-private', 'u1/big.bin', new Blob(['0123456789']), 'application/octet-stream');
  assert.ok(put.ok);
  assert.equal(put.value.chunks, 3);
  assert.ok(f.objects.has('noema-private/u1/big.bin.p002'));
  const back = await a.getFile('noema-private', 'u1/big.bin', 3);
  assert.ok(back.ok);
  assert.equal(await back.value.text(), '0123456789');
});

test('the daily snapshot: at most one every 20 hours; the daily ones beyond the newest 30 are deleted', async () => {
  const f = fakeServer();
  for (let i = 0; i < 31; i++) await f.server.snapshots.add(SNAPSHOT_DAILY, null);
  const { a, storage } = account(f);
  assert.ok((await a.autoSnapshot()).ok);
  assert.equal(f.snaps().filter(s => s.label === SNAPSHOT_DAILY).length, 30);
  const before = f.snaps().length;
  assert.ok((await a.autoSnapshot()).ok);
  assert.equal(f.snaps().length, before, 'not again within 20 hours');
  assert.ok([...storage.kvMap.keys()].some(k => k.endsWith(':meta:lastSnapshot')));
});

function files(host: FileHost = memoryFileHost()) {
  const errors = createErrorReporter({ console: { debug() {}, info() {}, warn() {}, error() {} } });
  const storage = memoryStorage();
  const device = new Map<string, DeviceFile>();
  const rows: string[] = [];
  const uploaded = new Map<string, Blob>();
  const cloud: SourceCloud = {
    user: () => 'u1',
    putFile: (_b, path, blob) => {
      uploaded.set(path, blob);
      return Promise.resolve({ chunks: 0 });
    },
    getFile: (_b, path) => {
      const b = uploaded.get(path);
      return b ? Promise.resolve(b) : Promise.reject(new Error('404'));
    },
    remove: (_b, paths) => {
      for (const p of paths) uploaded.delete(p);
      return Promise.resolve();
    },
    partPaths: path => [path],
    upload: () => Promise.resolve(),
    download: () => Promise.resolve(null),
    row: (_acc, table, a, b, meta) => rows.push(`${table}:${a}:${b}:${meta ? 'put' : 'del'}`),
  };
  const sf = createSourceFiles({
    kv: storage.kv,
    writeIndex: (k, v) => (v === null ? storage.kv.delete(k) : storage.kv.set(k, v)),
    files: {
      get: k => Promise.resolve(device.get(k) ?? null),
      put: (k, v) => {
        device.set(k, v);
        return Promise.resolve();
      },
      delete: k => {
        device.delete(k);
        return Promise.resolve();
      },
    },
    cloud,
    packages: { read: () => Promise.reject(new Error('no zip')), write: () => Promise.reject(new Error('no zip')) },
    host,
    now: () => Date.UTC(2026, 11, 23),
    errors,
    t: k => k,
    errText: e => String(e),
    atob: s => atob(s),
  });
  return { sf, device, rows, uploaded, errors };
}

test("a source's file: kept on the device and in the account, its index row queued; removed everywhere", async () => {
  const { sf, device, rows, uploaded } = files();
  const meta = await sf.put('u_u1', 'subj', 'src1', new File(['hello'], 'Notes.PDF', { type: 'application/pdf' }));
  assert.equal(meta.cloud, true);
  assert.equal(device.size, 1);
  assert.ok(uploaded.has('u1/sources/subj/src1/file.pdf'));
  assert.deepEqual(rows, ['source_files:subj:src1:put']);
  assert.equal(sf.index('u_u1', 'subj')['src1']?.name, 'Notes.PDF');
  await sf.remove('u_u1', 'subj', 'src1');
  assert.equal(device.size, 0);
  assert.equal(uploaded.size, 0);
  assert.deepEqual(rows.at(-1), 'source_files:subj:src1:del');
  assert.deepEqual(sf.index('u_u1', 'subj'), {});
});

test('a file too big for a browser and a package that is not a zip are refused with their codes', async () => {
  const { sf } = files();
  const huge = { size: 3 * 1024 ** 3, name: 'huge.mp4', type: '' } as unknown as Blob;
  await assert.rejects(sf.put('u_u1', 's', 'x', huge), (e: NoemaError) => e.code === 'files.too_big');
  await assert.rejects(sf.readBundle(new Blob(['x'])), (e: NoemaError) => e.code === 'files.not_zip');
});

test("a shared subject's file is kept under its own name, named through the FileHost port (no platform File in the use case)", async () => {
  const named: string[] = [];
  const host = memoryFileHost();
  const { sf, uploaded } = files({
    ...host,
    named: (b, name, type) => {
      named.push(`${name}|${type}`);
      return host.named(b, name, type);
    },
  });
  uploaded.set('shared/notes', new Blob(['hello'], { type: 'text/plain' }));
  const res = await sf.attachShared(
    'u_u1',
    { subject: { id: 'subj' }, sharedFiles: { src2: { path: 'shared/notes', name: 'Notes.txt', type: 'text/plain', size: 5 } } },
    'noema-private',
  );
  assert.deepEqual(res, { attached: 1, failed: [] });
  assert.equal(sf.index('u_u1', 'subj')['src2']?.name, 'Notes.txt');
  assert.deepEqual(named, ['Notes.txt|text/plain']);
});

test('an activity file whose hash fails is not kept unchecked, and the failure is in the journal', async () => {
  const host = memoryFileHost();
  const { sf, device, errors } = files({ ...host, sha256: () => Promise.reject(new Error('no digest')) });
  const kept = await sf.putActivityFile('u_u1', 'subj', { id: 'a1', sha256: 'ab', bytes: 1 } as never, new Blob(['x']));
  assert.equal(kept, false);
  assert.equal(device.size, 0);
  assert.ok(errors.journal().some(j => j.where === 'files.sha256'));
});
