/**
 * How an adapter reads the parts of a snapshot (docs/adr/057, review T7): only the parts the task's assertions name
 * (ToolSession.parts), a few at a time, each within its share of the deadline (ToolSession.until; the reader's session carries
 * its part's own `until`), and the whole snapshot
 * within a byte cap. A part that cannot be read in time, or would make the snapshot too large, is left out and listed in
 * `partial` (dependency.timeout, snapshot.too_large) — the rest stays exact; a part the key may not read is `partial`
 * (tool.denied); a refused key, or the whole call stopped, fails the observation.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult, type Result } from '../../kernel/result.ts';
import type { Json } from '../../contracts/tool-task.ts';
import type { ToolSession } from '../../ports/tool.ts';

/** what one observation keeps at most (as JSON text) */
export const SNAPSHOT_BYTES = 2 * 1024 * 1024;
/** how long one part may take when the session gives no deadline */
export const PART_MS = 20_000;
/** how many parts are read at once */
export const PART_CONCURRENCY = 4;

export type PartReader = readonly [key: string, read: (s: ToolSession) => AsyncResult<Json>];

export interface PartsRead {
  readonly data: Record<string, Json>;
  readonly partial: { key: string; code: string }[];
  /** how many parts were read or tried (the ones the session asked for) */
  readonly tried: number;
  /** how many of them the key may not read */
  readonly denied: number;
}

/** a signal that stops after `ms` or with its parent */
function child(parent: AbortSignal | undefined, ms: number): { readonly signal: AbortSignal; done(): void } {
  const c = new AbortController();
  const t = setTimeout(
    () => {
      c.abort();
    },
    Math.max(0, ms),
  );
  const stop = (): void => {
    c.abort();
  };
  if (parent?.aborted) c.abort();
  else parent?.addEventListener('abort', stop, { once: true });
  return {
    signal: c.signal,
    done: () => {
      clearTimeout(t);
      parent?.removeEventListener('abort', stop);
    },
  };
}

const TIMEOUT = Symbol('timeout');

export async function readParts(
  s: ToolSession,
  readers: readonly PartReader[],
  o: {
    readonly now: () => number;
    /** does this error refuse the credential itself (nothing else will work either)? */
    readonly refused: (e: NoemaError) => boolean;
    readonly bytes?: number;
    /** parts read at once (default PART_CONCURRENCY; 1 keeps the order of the calls, as a recorded replay needs) */
    readonly concurrency?: number;
  },
): AsyncResult<PartsRead> {
  if (s.signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
  const want = s.parts ? new Set(s.parts) : null;
  const chosen = readers.filter(([k]) => !want || want.has(k));
  const results: (Result<Json> | typeof TIMEOUT)[] = new Array<Result<Json> | typeof TIMEOUT>(chosen.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < chosen.length) {
      const i = next++;
      const [, read] = chosen[i] as PartReader;
      const left = s.until !== undefined ? s.until - o.now() : PART_MS;
      if (left <= 0) {
        results[i] = TIMEOUT;
        continue;
      }
      const share = Math.min(PART_MS, left);
      const c = child(s.signal, share);
      let timer: ReturnType<typeof setTimeout> | undefined;
      // the race returns in time even when a fetch does not listen to its signal
      const late = new Promise<typeof TIMEOUT>(res => {
        timer = setTimeout(() => {
          res(TIMEOUT);
        }, share + 50);
      });
      try {
        // the reader gets its part's own deadline (review U11): what it runs inside (a part's queries) budgets against it, so
        // it can stop in time and keep what finished
        const r = await Promise.race([read({ ...s, signal: c.signal, until: o.now() + share }), late]);
        results[i] =
          r === TIMEOUT || (!r.ok && ((c.signal.aborted && !s.signal?.aborted) || r.error.code === 'dependency.timeout')) ? TIMEOUT : r;
      } finally {
        clearTimeout(timer);
        c.done();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, o.concurrency ?? PART_CONCURRENCY), chosen.length) }, worker));
  if (s.signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
  const data: Record<string, Json> = {};
  const partial: { key: string; code: string }[] = [];
  let denied = 0;
  let size = 0;
  const cap = o.bytes ?? SNAPSHOT_BYTES;
  for (const [i, [key]] of chosen.entries()) {
    const r = results[i];
    if (r === TIMEOUT || r === undefined) {
      partial.push({ key, code: 'dependency.timeout' });
      continue;
    }
    if (!r.ok) {
      if (r.error.code === 'tool.denied' && !o.refused(r.error)) {
        partial.push({ key, code: r.error.code });
        denied++;
        continue;
      }
      return r;
    }
    const n = JSON.stringify(r.value).length;
    if (size + n > cap) {
      partial.push({ key, code: 'snapshot.too_large' });
      continue;
    }
    size += n;
    data[key] = r.value;
  }
  return ok({ data, partial, tried: chosen.length, denied });
}
