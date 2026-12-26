/// <reference types="node" />
/** The published tool files on Supabase Storage's public bucket (a fake one): the ToolFiles contract, the address, the size
    stop, the hash check, the LRU and the shared download. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { toolFilesContract } from '../../ports/contract/tool-files.contract.ts';
import { publicToolFiles } from './public-tool-files.ts';
import type { PackResponse } from './public-tool-tasks.ts';

const BASE = 'https://project.supabase.co/storage/v1/object/public/noema-public';
const PUB = '0f8fad5b-d9cb-469f-a165-70867728950e';
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

const streamOf = (b: Uint8Array, chunk = 16 * 1024): ReadableStream<Uint8Array> => {
  let at = 0;
  return new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= b.length) {
        c.close();
        return;
      }
      c.enqueue(b.slice(at, at + chunk));
      at += chunk;
    },
  });
};

const bucket =
  (objects: Map<string, Uint8Array>, urls: string[] = []) =>
  (url: string): Promise<PackResponse> => {
    urls.push(url);
    const b = objects.get(url.slice(BASE.length + 1));
    return Promise.resolve(
      b
        ? { status: 200, header: () => null, body: streamOf(b), text: () => Promise.reject(new Error('stream')) }
        : { status: 400, text: () => Promise.resolve('{"statusCode":"404"}') },
    );
  };

toolFilesContract('Supabase Storage (public bucket, fake)', files => {
  const objects = new Map<string, Uint8Array>();
  for (const [key, list] of Object.entries(files)) for (const b of list) objects.set(`${key}/tool-files/${sha(b)}`, b);
  return publicToolFiles({ baseUrl: BASE + '/', fetch: bucket(objects) });
});

test('the address is built from the checked names; a stored object of another hash is refused (sha256)', async () => {
  const good = new Uint8Array([1, 2, 3]);
  const urls: string[] = [];
  const objects = new Map([[`${PUB}/p1/tool-files/${sha(good)}`, new Uint8Array([9, 9, 9])]]);
  const r = await publicToolFiles({ baseUrl: BASE, fetch: bucket(objects, urls) }).get({
    publisher: PUB,
    subject: 'p1',
    sha256: sha(good),
    bytes: 3,
  });
  assert.deepEqual(urls, [`${BASE}/${PUB}/p1/tool-files/${sha(good)}`]);
  assert.ok(!r.ok && r.error.code === 'dependency.unavailable' && r.error.params.reason === 'sha256');
  const down = await publicToolFiles({ baseUrl: BASE, fetch: () => Promise.reject(new Error('down')) }).get({
    publisher: PUB,
    subject: 'p1',
    sha256: sha(good),
    bytes: 3,
  });
  assert.ok(!down.ok && down.error.code === 'dependency.unavailable' && down.error.retryable);
  const e500 = await publicToolFiles({ baseUrl: BASE, fetch: () => Promise.resolve({ status: 503, text: () => Promise.resolve('') }) }).get(
    { publisher: PUB, subject: 'p1', sha256: sha(good), bytes: 3 },
  );
  assert.ok(!e500.ok && e500.error.retryable);
});

test('the download stops past the bytes the pack names: a stream is cancelled, a declared length is not read', async () => {
  let pulled = 0;
  const seen = { cancelled: false };
  const r = await publicToolFiles({
    baseUrl: BASE,
    fetch: () =>
      Promise.resolve({
        status: 200,
        header: () => null,
        body: new ReadableStream<Uint8Array>({
          pull(c) {
            pulled++;
            c.enqueue(new Uint8Array(1024 * 1024));
          },
          cancel() {
            seen.cancelled = true;
          },
        }),
        text: () => Promise.reject(new Error('stream')),
      }),
  }).get({ publisher: PUB, subject: 'p1', sha256: 'a'.repeat(64), bytes: 3 * 1024 * 1024 });
  assert.ok(!r.ok && r.error.params.reason === 'size');
  assert.ok(seen.cancelled && pulled <= 5, `pulled ${String(pulled)}`);
  let read = false;
  const d = await publicToolFiles({
    baseUrl: BASE,
    fetch: () =>
      Promise.resolve({
        status: 200,
        header: (n: string) => (n === 'content-length' ? '999999' : null),
        text: () => {
          read = true;
          return Promise.resolve('');
        },
      }),
  }).get({ publisher: PUB, subject: 'p1', sha256: 'a'.repeat(64), bytes: 10 });
  assert.ok(!d.ok && d.error.params.reason === 'size' && !read);
});

test('files are kept in an LRU by bytes, and two asks share one download', async () => {
  const a = new Uint8Array(600).fill(1);
  const b = new Uint8Array(600).fill(2);
  const objects = new Map([
    [`${PUB}/p1/tool-files/${sha(a)}`, a],
    [`${PUB}/p1/tool-files/${sha(b)}`, b],
  ]);
  const urls: string[] = [];
  const s = publicToolFiles({ baseUrl: BASE, fetch: bucket(objects, urls), cacheBytes: 1000 });
  const ra = { publisher: PUB, subject: 'p1', sha256: sha(a), bytes: a.length };
  const rb = { publisher: PUB, subject: 'p1', sha256: sha(b), bytes: b.length };
  const [x, y] = await Promise.all([s.get(ra), s.get(ra)]);
  assert.ok(x.ok && y.ok);
  assert.equal(urls.length, 1, 'one download for two asks');
  await s.get(ra);
  assert.equal(urls.length, 1, 'kept');
  await s.get(rb); // a leaves: 1200 > 1000
  await s.get(rb);
  assert.equal(urls.length, 2);
  await s.get(ra);
  assert.equal(urls.length, 3, 'a was let go');
});

test('review P10: the caller’s wait ends at its timeoutMs (dependency.timeout, retryable); the download goes on for the next', async () => {
  const b = new Uint8Array([4, 5, 6, 7]);
  let calls = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>(r => (release = r));
  const files = publicToolFiles({
    baseUrl: BASE,
    fetch: async () => {
      calls++;
      await gate;
      return { status: 200, header: () => null, body: streamOf(b), text: () => Promise.reject(new Error('stream')) };
    },
  });
  const ref = { publisher: PUB, subject: 'p1', sha256: sha(b), bytes: b.length };
  // the adapter's timer does not hold the process up (unref): this one does, for the test
  const hold = setInterval(() => undefined, 1_000);
  const t0 = Date.now();
  const late = await files.get(ref, { timeoutMs: 30 });
  assert.ok(!late.ok && late.error.code === 'dependency.timeout' && late.error.retryable, late.ok ? 'answered' : late.error.code);
  assert.ok(Date.now() - t0 < 2_000, 'the wait ended at its time');
  // the next caller joins the same download (one fetch) and gets the file once it is there
  const next = files.get(ref, { timeoutMs: 5_000 });
  release();
  const r = await next;
  clearInterval(hold);
  assert.ok(r.ok && sha(r.value) === sha(b), r.ok ? '' : r.error.message);
  assert.equal(calls, 1);
});
