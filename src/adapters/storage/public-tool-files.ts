/**
 * The published tool files (src/ports/tool-files.ts, docs/adr/072 "Phase 5"): a task's blob at
 * <base>/<publisher>/<subject>/tool-files/<sha256> in the public bucket (noema-public, where publishing puts it beside the
 * pack), read over its public URL (NOEMA_PACKS_URL). The address is built from a checked publisher (a UUID), subject (the
 * pack id rule) and sha256 (64 hex), never from a URL a caller gives; the download stops past ref.bytes; the bytes must be
 * exactly ref.bytes and hash to ref.sha256. Files are kept in an LRU of at most `cacheBytes` (default 512 MB) by sha256 (the
 * same bytes whoever published them), and two asks for one file share one download.
 */
import { createHash } from 'node:crypto';
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { SHA256_RE, WORKSPACE_LIM } from '../../contracts/workspaces.ts';
import type { ToolFileRef, ToolFiles } from '../../ports/tool-files.ts';
import { PUBLISHER_RE, SUBJECT_RE, type PackResponse } from './public-tool-tasks.ts';

export const TOOL_FILES_CACHE_BYTES = 512 * 1024 * 1024;

export interface PublicToolFilesOptions {
  /** the public bucket's base: https://<project>.supabase.co/storage/v1/object/public/noema-public */
  readonly baseUrl: string;
  readonly fetch: (url: string, init: { readonly signal?: AbortSignal }) => Promise<PackResponse>;
  /** one download (default 60 s: 32 MB) */
  readonly timeoutMs?: number;
  readonly cacheBytes?: number;
}

const refused = (reason: string, message: string): NoemaError => new NoemaError('dependency.unavailable', message, { params: { reason } });

/** the bytes of the answer, at most `max` (null: more) */
async function boundedBytes(r: PackResponse, max: number): Promise<Uint8Array | null> {
  const declared = Number(r.header?.('content-length') ?? NaN);
  if (Number.isFinite(declared) && declared > max) {
    await r.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!r.body) {
    const t = new TextEncoder().encode(await r.text());
    return t.length > max ? null : t;
  }
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return all;
}

export function publicToolFiles(o: PublicToolFilesOptions): ToolFiles {
  const base = o.baseUrl.replace(/\/+$/, '');
  const cap = o.cacheBytes ?? TOOL_FILES_CACHE_BYTES;
  const cache = new Map<string, Uint8Array>();
  let held = 0;
  const flight = new Map<string, Promise<Awaited<AsyncResult<Uint8Array>>>>();
  const keep = (sha: string, b: Uint8Array): void => {
    if (b.length > cap) return;
    const had = cache.get(sha);
    if (had) {
      cache.delete(sha);
      held -= had.length;
    }
    cache.set(sha, b);
    held += b.length;
    while (held > cap) {
      const [k, v] = cache.entries().next().value as [string, Uint8Array];
      cache.delete(k);
      held -= v.length;
    }
  };
  async function download(ref: ToolFileRef): AsyncResult<Uint8Array> {
    let r: PackResponse;
    try {
      r = await o.fetch(`${base}/${ref.publisher}/${ref.subject}/tool-files/${ref.sha256}`, {
        signal: AbortSignal.timeout(o.timeoutMs ?? 60_000),
      });
    } catch (thrown) {
      return err(new NoemaError('dependency.unavailable', 'the published file could not be read', { retryable: true, cause: thrown }));
    }
    // Supabase Storage answers a missing object with 400 or 404
    if (r.status === 404 || r.status === 400) {
      await r.body?.cancel().catch(() => undefined);
      return err(new NoemaError('state.not_found', `no published file ${ref.sha256.slice(0, 12)}… in that pack`, { status: 404 }));
    }
    if (r.status < 200 || r.status >= 300) {
      await r.body?.cancel().catch(() => undefined);
      return err(
        new NoemaError('dependency.unavailable', `the published file answered ${String(r.status)}`, { retryable: r.status >= 500 }),
      );
    }
    let bytes: Uint8Array | null;
    try {
      bytes = await boundedBytes(r, ref.bytes);
    } catch (thrown) {
      return err(new NoemaError('dependency.unavailable', 'the published file could not be read', { retryable: true, cause: thrown }));
    }
    if (bytes === null || bytes.length !== ref.bytes)
      return err(refused('size', `the published file is not of ${String(ref.bytes)} bytes`));
    if (createHash('sha256').update(bytes).digest('hex') !== ref.sha256)
      return err(refused('sha256', 'the published file is not the one its pack names (its sha256 differs)'));
    keep(ref.sha256, bytes);
    return ok(bytes);
  }
  return {
    async get(ref, opts = {}) {
      if (!PUBLISHER_RE.test(ref.publisher) || !SUBJECT_RE.test(ref.subject) || !SHA256_RE.test(ref.sha256))
        return err(
          new NoemaError('input.invalid', 'a published file is named by its publisher, subject and sha256', { params: { path: '/blobs' } }),
        );
      if (!(Number.isInteger(ref.bytes) && ref.bytes >= 0 && ref.bytes <= WORKSPACE_LIM.blobBytes))
        return err(
          new NoemaError('input.invalid', `a published file is at most ${String(WORKSPACE_LIM.blobBytes >> 20)} MB`, {
            params: { path: '/blobs' },
          }),
        );
      const hit = cache.get(ref.sha256);
      if (hit && hit.length === ref.bytes) {
        keep(ref.sha256, hit);
        return ok(hit);
      }
      const key = `${ref.sha256}:${String(ref.bytes)}`;
      let p = flight.get(key);
      if (!p) {
        const made = download(ref).finally(() => flight.delete(key));
        flight.set(key, made);
        p = made;
      }
      // the caller's budget (review P10): its wait ends then; the download goes on for the next caller and the cache
      const left = opts.timeoutMs;
      if (left === undefined || left >= (o.timeoutMs ?? 60_000)) return p;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<Awaited<AsyncResult<Uint8Array>>>(res => {
        timer = setTimeout(
          () => {
            res(err(new NoemaError('dependency.timeout', 'the published file was not read in time', { retryable: true })));
          },
          Math.max(0, left),
        );
        (timer as { unref?: () => void }).unref?.();
      });
      try {
        return await Promise.race([p, late]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
