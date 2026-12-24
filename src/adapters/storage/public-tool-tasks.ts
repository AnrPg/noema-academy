/**
 * Where the server finds a published tool task (src/ports/tool.ts ToolTaskSource, docs/adr/057 "Assertions from the published
 * pack"): the public pack of a publisher's subject, the file noema-public/<publisher>/<subject>.json that publishing puts in
 * Supabase Storage's public bucket (cloud/supabase.sql §8), read over its public URL. The task is the pack's activity with
 * that id and the runtime tool-task@1, as tools/noema_lib.py built it (task.json merged into the item).
 *
 * The URL is built from a checked publisher (a UUID) and subject (the pack id rule) under the deployment's base, never from a
 * URL a caller gives. No pack, or no such activity in it: null (the caller falls back to the device's list and says so).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok } from '../../kernel/result.ts';
import { sha256Hex } from '../../kernel/bytes.ts';
import type { Assertion } from '../../contracts/tool-task.ts';
import { readQueries } from '../../contracts/tool-sql.ts';
import type { PublishedToolTask, ToolTaskSource } from '../../ports/tool.ts';

export const PUBLISHER_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const SUBJECT_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;
/** a pack larger than this is not read for a check */
const MAX_PACK = 20 * 1024 * 1024;

export interface PublicToolTaskOptions {
  /** the public bucket's base: https://<project>.supabase.co/storage/v1/object/public/noema-public */
  readonly baseUrl: string;
  readonly fetch: (url: string, init: { readonly signal?: AbortSignal }) => Promise<{ readonly status: number; text(): Promise<string> }>;
  readonly timeoutMs?: number;
}

type O = Readonly<Record<string, unknown>>;
const isO = (v: unknown): v is O => v !== null && typeof v === 'object' && !Array.isArray(v);

/** the tool task with this id in a pack's JSON, or null */
export function taskInPack(pack: unknown, activityId: string, packSha256: string): PublishedToolTask | null {
  const acts = isO(pack) && Array.isArray(pack.activities) ? (pack.activities as unknown[]) : [];
  const a = acts.find((x): x is O => isO(x) && x.id === activityId && x.runtime === 'tool-task@1');
  if (!a || typeof a.tool !== 'string' || !Array.isArray(a.checks)) return null;
  const queries = readQueries(a.queries);
  return {
    tool: a.tool,
    assertions: (a.checks as unknown[]).filter(isO) as unknown as Assertion[],
    ...(typeof a.pass === 'number' ? { pass: a.pass } : {}),
    ...(queries.length ? { queries } : {}),
    packSha256,
  };
}

export function publicToolTasks(o: PublicToolTaskOptions): ToolTaskSource {
  const base = o.baseUrl.replace(/\/+$/, '');
  return {
    async find(ref) {
      if (!PUBLISHER_RE.test(ref.publisher) || !SUBJECT_RE.test(ref.subject)) return ok(null);
      let status: number;
      let text: string;
      try {
        const r = await o.fetch(`${base}/${ref.publisher}/${ref.subject}.json`, { signal: AbortSignal.timeout(o.timeoutMs ?? 5_000) });
        status = r.status;
        text = await r.text();
      } catch (thrown) {
        return err(new NoemaError('dependency.unavailable', 'the published pack could not be read', { retryable: true, cause: thrown }));
      }
      // Supabase Storage answers a missing object with 400 or 404
      if (status === 404 || status === 400) return ok(null);
      if (status < 200 || status >= 300 || text.length > MAX_PACK)
        return err(new NoemaError('dependency.unavailable', `the published pack answered ${String(status)}`, { retryable: status >= 500 }));
      let pack: unknown;
      try {
        pack = JSON.parse(text) as unknown;
      } catch {
        return err(new NoemaError('dependency.unavailable', 'the published pack is not JSON'));
      }
      return ok(taskInPack(pack, ref.activityId, sha256Hex(text)));
    },
  };
}

/** the published packs in memory (tests, a deployment without storage): publisher/subject → the pack's JSON */
export function memoryToolTasks(packs: Readonly<Record<string, unknown>> = {}): ToolTaskSource {
  return {
    find(ref) {
      const key = `${ref.publisher}/${ref.subject}`;
      if (!Object.prototype.hasOwnProperty.call(packs, key)) return Promise.resolve(ok(null));
      const text = JSON.stringify(packs[key]);
      return Promise.resolve(ok(taskInPack(packs[key], ref.activityId, sha256Hex(text))));
    },
  };
}
