/**
 * Where the server finds a published tool task (src/ports/tool.ts ToolTaskSource, docs/adr/057 "Assertions from the published
 * pack"): the public pack of a publisher's subject, the file noema-public/<publisher>/<subject>.json that publishing puts in
 * Supabase Storage's public bucket (cloud/supabase.sql §8), read over its public URL. The task is the pack's activity with
 * that id and the runtime tool-task@1, as tools/noema_lib.py built it (task.json merged into the item).
 *
 * The URL is built from a checked publisher (a UUID) and subject (the pack id rule) under the deployment's base, never from a
 * URL a caller gives. No pack, or no such activity in it: null (the caller then refuses a check that needs the published
 * checks, and grades a local pack's with the device's list, marked so). A pack's activities are the registry
 * {format, items, parts?} (review T2). The download stops past MAX_PACK bytes, and the tool tasks of a pack (never the pack)
 * are kept a few minutes by publisher/subject, then asked again with the ETag (review T6).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { sha256Hex, utf8Bytes, utf8Text } from '../../kernel/bytes.ts';
import type { Assertion } from '../../contracts/tool-task.ts';
import { readQueries } from '../../contracts/tool-sql.ts';
import { SHA256_RE, WORKSPACE_LIM, type WorkspaceBlob } from '../../contracts/workspaces.ts';
import { readCaptureQueries } from '../../contracts/probe-wireshark.ts';
import type { PublishedToolTask, ToolTaskSource } from '../../ports/tool.ts';

export const PUBLISHER_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const SUBJECT_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;
/** a pack larger than this is not read for a check (review T6): the download stops at this many bytes */
export const MAX_PACK = 8 * 1024 * 1024;
/** how long the tool tasks read from a pack are used before the store is asked again (with its ETag), and how long "no
    such pack" is believed */
const CACHE_MS = 5 * 60_000;
const MISSING_MS = 60_000;
const CACHE_ENTRIES = 200;

/** what the source needs of an answer: its status, a header, and its body as a stream (a fake may give text() only) */
export interface PackResponse {
  readonly status: number;
  header?(name: string): string | null;
  readonly body?: ReadableStream<Uint8Array> | null;
  text(): Promise<string>;
}

export interface PublicToolTaskOptions {
  /** the public bucket's base: https://<project>.supabase.co/storage/v1/object/public/noema-public */
  readonly baseUrl: string;
  readonly fetch: (
    url: string,
    init: { readonly signal?: AbortSignal; readonly headers?: Readonly<Record<string, string>> },
  ) => Promise<PackResponse>;
  readonly timeoutMs?: number;
  /** the clock of the cache (default Date.now) */
  readonly now?: () => number;
}

type O = Readonly<Record<string, unknown>>;
const isO = (v: unknown): v is O => v !== null && typeof v === 'object' && !Array.isArray(v);

/** the items of a pack's activities: the registry {format, items, parts?} that tools/noema_lib.py builds (an old pack's
    plain list is read too) */
const itemsOf = (pack: unknown): unknown[] => {
  if (!isO(pack)) return [];
  const reg = pack.activities;
  if (Array.isArray(reg)) return reg as unknown[];
  return isO(reg) && Array.isArray(reg.items) ? (reg.items as unknown[]) : [];
};

/** a pack's own version ("version": a text or a number), or undefined */
const versionOf = (pack: unknown): string | undefined => {
  const v = isO(pack) ? pack.version : undefined;
  return typeof v === 'string' && v && v.length <= 64 ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : undefined;
};

/** a workspace task's "workspace" ({image, files?, cwd?, blobs?, open?, probe?}: terminal@1, desktop@1, blender@1,
    wireshark@1), as far as it is well formed; the validator (src/features/content/domain/activities/tool-task.ts) checked the
    rest when the pack was built, and the API and the runner check the image, the files, the blobs and the probe targets again
    before they are used */
function workspaceOf(w: unknown): PublishedToolTask['workspace'] | undefined {
  if (!isO(w) || typeof w.image !== 'string') return undefined;
  const files: Record<string, string> = {};
  if (isO(w.files)) for (const [k, v] of Object.entries(w.files)) if (typeof v === 'string') files[k] = v;
  const blobs: Record<string, WorkspaceBlob> = {};
  if (isO(w.blobs))
    for (const [k, v] of Object.entries(w.blobs).slice(0, WORKSPACE_LIM.blobs))
      if (isO(v) && typeof v.sha256 === 'string' && SHA256_RE.test(v.sha256) && Number.isInteger(v.bytes) && (v.bytes as number) >= 0)
        blobs[k] = { sha256: v.sha256, bytes: v.bytes as number };
  const p = isO(w.probe) ? w.probe : null;
  const targets = p && Array.isArray(p.targets) ? (p.targets as unknown[]).filter((t): t is string => typeof t === 'string') : null;
  const queries = p ? readCaptureQueries(p.queries) : [];
  return {
    image: w.image,
    ...(Object.keys(files).length ? { files } : {}),
    ...(typeof w.cwd === 'string' ? { cwd: w.cwd } : {}),
    ...(Object.keys(blobs).length ? { blobs } : {}),
    ...(typeof w.open === 'string' ? { open: w.open } : {}),
    ...(targets ? { probe: { targets, ...(queries.length ? { queries } : {}) } } : {}),
  };
}

/** a task's "local" ({folder?, blobs?, open?, probe?, minVersion?}: a task on the learner's own computer, docs/adr/084), as
    far as it is well formed (the validator checked the rest when the pack was built) */
function localOf(l: unknown): PublishedToolTask['local'] | undefined {
  if (!isO(l)) return undefined;
  const blobs: Record<string, WorkspaceBlob> = {};
  if (isO(l.blobs))
    for (const [k, v] of Object.entries(l.blobs).slice(0, WORKSPACE_LIM.blobs))
      if (isO(v) && typeof v.sha256 === 'string' && SHA256_RE.test(v.sha256) && Number.isInteger(v.bytes) && (v.bytes as number) >= 0)
        blobs[k] = { sha256: v.sha256, bytes: v.bytes as number };
  const p = isO(l.probe) ? l.probe : null;
  const targets = p && Array.isArray(p.targets) ? (p.targets as unknown[]).filter((t): t is string => typeof t === 'string') : null;
  return {
    ...(typeof l.folder === 'string' ? { folder: l.folder } : {}),
    ...(Object.keys(blobs).length ? { blobs } : {}),
    ...(typeof l.open === 'string' ? { open: l.open } : {}),
    ...(targets ? { probe: { targets } } : {}),
    ...(typeof l.minVersion === 'string' ? { minVersion: l.minVersion } : {}),
  };
}

/** one built tool-task item as the server grades it */
function published(a: O, packSha256: string, packVersion?: string): PublishedToolTask | null {
  if (typeof a.tool !== 'string' || !Array.isArray(a.checks)) return null;
  const queries = readQueries(a.queries);
  const hints = Array.isArray(a.steps)
    ? (a.steps as unknown[]).reduce<number>((n, st) => n + (isO(st) && Array.isArray(st.hints) ? st.hints.length : 0), 0)
    : 0;
  const workspace = workspaceOf(a.workspace);
  const local = localOf(a.local);
  const environments = Array.isArray(a.environments)
    ? (a.environments as unknown[]).filter((e): e is string => typeof e === 'string').slice(0, 8)
    : null;
  return {
    tool: a.tool,
    ...(environments ? { environments } : {}),
    assertions: (a.checks as unknown[]).filter(isO) as unknown as Assertion[],
    ...(workspace ? { workspace } : {}),
    ...(local ? { local } : {}),
    ...(typeof a.pass === 'number' ? { pass: a.pass } : {}),
    ...(queries.length ? { queries } : {}),
    hints,
    packSha256,
    ...(packVersion !== undefined ? { packVersion } : {}),
  };
}

/** the tool task with this id in a pack's JSON, or null */
export function taskInPack(pack: unknown, activityId: string, packSha256: string): PublishedToolTask | null {
  const a = itemsOf(pack).find((x): x is O => isO(x) && x.id === activityId && x.runtime === 'tool-task@1');
  return a ? published(a, packSha256, versionOf(pack)) : null;
}

/** every tool task of a pack, by activity id (what the cache keeps: never the whole pack) */
function tasksInPack(pack: unknown, packSha256: string): Map<string, PublishedToolTask> {
  const out = new Map<string, PublishedToolTask>();
  const version = versionOf(pack);
  for (const x of itemsOf(pack))
    if (isO(x) && typeof x.id === 'string' && x.runtime === 'tool-task@1') {
      const t = published(x, packSha256, version);
      if (t) out.set(x.id, t);
    }
  return out;
}

/** the body as text, read at most `max` bytes: null when it is longer */
async function boundedText(r: PackResponse, max: number): Promise<string | null> {
  const declared = Number(r.header?.('content-length') ?? NaN);
  if (Number.isFinite(declared) && declared > max) {
    await r.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!r.body) {
    const t = await r.text();
    return utf8Bytes(t).length > max ? null : t;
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
  return utf8Text(all);
}

interface Cached {
  readonly at: number;
  readonly etag: string | null;
  /** null: no such pack */
  readonly tasks: Map<string, PublishedToolTask> | null;
}

export function publicToolTasks(o: PublicToolTaskOptions): ToolTaskSource {
  const base = o.baseUrl.replace(/\/+$/, '');
  const now = o.now ?? Date.now;
  const cache = new Map<string, Cached>();
  const keep = (key: string, c: Cached): Cached => {
    cache.delete(key);
    cache.set(key, c);
    while (cache.size > CACHE_ENTRIES) cache.delete(cache.keys().next().value as string);
    return c;
  };
  /** the tool tasks of one pack: from the cache while fresh, else from the store (asking with the ETag it had) */
  async function load(publisher: string, subject: string): AsyncResult<Cached> {
    const key = `${publisher}/${subject}`;
    const had = cache.get(key);
    if (had && now() - had.at < (had.tasks ? CACHE_MS : MISSING_MS)) return ok(had);
    let r: PackResponse;
    try {
      r = await o.fetch(`${base}/${publisher}/${subject}.json`, {
        signal: AbortSignal.timeout(o.timeoutMs ?? 5_000),
        ...(had?.etag ? { headers: { 'if-none-match': had.etag } } : {}),
      });
    } catch (thrown) {
      return err(new NoemaError('dependency.unavailable', 'the published pack could not be read', { retryable: true, cause: thrown }));
    }
    if (r.status === 304 && had) return ok(keep(key, { ...had, at: now() }));
    // Supabase Storage answers a missing object with 400 or 404
    if (r.status === 404 || r.status === 400) {
      await r.body?.cancel().catch(() => undefined);
      return ok(keep(key, { at: now(), etag: null, tasks: null }));
    }
    if (r.status < 200 || r.status >= 300) {
      await r.body?.cancel().catch(() => undefined);
      return err(
        new NoemaError('dependency.unavailable', `the published pack answered ${String(r.status)}`, { retryable: r.status >= 500 }),
      );
    }
    let text: string | null;
    try {
      text = await boundedText(r, MAX_PACK);
    } catch (thrown) {
      return err(new NoemaError('dependency.unavailable', 'the published pack could not be read', { retryable: true, cause: thrown }));
    }
    if (text === null)
      return err(new NoemaError('dependency.unavailable', `the published pack is larger than ${String(MAX_PACK >> 20)} MB`));
    let pack: unknown;
    try {
      pack = JSON.parse(text) as unknown;
    } catch {
      return err(new NoemaError('dependency.unavailable', 'the published pack is not JSON'));
    }
    return ok(keep(key, { at: now(), etag: r.header?.('etag') ?? null, tasks: tasksInPack(pack, sha256Hex(text)) }));
  }
  return {
    async find(ref) {
      if (!PUBLISHER_RE.test(ref.publisher) || !SUBJECT_RE.test(ref.subject)) return ok(null);
      const c = await load(ref.publisher, ref.subject);
      if (!c.ok) return c;
      return ok(c.value.tasks?.get(ref.activityId) ?? null);
    },
  };
}
