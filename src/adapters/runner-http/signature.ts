/**
 * The runner's request signature (docs/adr/072): only the API, which holds NOEMA_RUNNER_SECRET, may start a run, so nothing
 * else in the namespace can make the runner start pods.
 *
 *   Noema-Runner-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, METHOD \n path \n t \n sha256hex(body))>
 *
 * The runner accepts a signature whose time is within 60 s of its clock, compares in constant time, and accepts each
 * signature once (a replay cache that forgets a signature when its window has passed).
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { NoemaError } from '../../kernel/errors.ts';
import { err, OK_VOID, type Result } from '../../kernel/result.ts';

export const SIGNATURE_HEADER = 'noema-runner-signature';
export const SIGNATURE_WINDOW_MS = 60_000;
/** the shortest secret the runner and the API take */
export const MIN_SECRET_CHARS = 32;

const sha256hex = (body: string | Uint8Array): string => createHash('sha256').update(body).digest('hex');
const mac = (secret: string, method: string, path: string, t: string, body: string | Uint8Array): string =>
  createHmac('sha256', secret)
    .update(`${method.toUpperCase()}\n${path}\n${t}\n${sha256hex(body)}`)
    .digest('hex');

/** the header's value for a request made at `nowMs` */
export function signRequest(secret: string, method: string, path: string, body: string | Uint8Array, nowMs: number): string {
  const t = String(Math.floor(nowMs / 1000));
  return `t=${t},v1=${mac(secret, method, path, t, body)}`;
}

/** signatures already used, each forgotten once its window has passed */
export interface ReplayCache {
  /** true when it was new (and is now known) */
  claim(signature: string, expiresAt: number, nowMs: number): boolean;
  readonly size: number;
}
export function replayCache(max = 100_000): ReplayCache {
  const seen = new Map<string, number>();
  return {
    claim(signature, expiresAt, nowMs) {
      for (const [k, at] of seen) {
        // insertion order is close to expiry order: stop at the first that is still fresh
        if (at > nowMs) break;
        seen.delete(k);
      }
      if (seen.has(signature)) return false;
      if (seen.size >= max) {
        const oldest = seen.keys().next();
        if (!oldest.done) seen.delete(oldest.value);
      }
      seen.set(signature, expiresAt);
      return true;
    },
    get size() {
      return seen.size;
    },
  };
}

const refused = (why: string): NoemaError => new NoemaError('runner.signature', `runner: ${why}`, { params: { why }, status: 401 });

const SIGNATURE_RE = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/;

/** what can be checked before the body is read (review R27): a header of the right form with a time within the window. A
    request that fails this is refused without reading its body; one that passes is still verified whole (verifyRequest) */
export function signatureLooksFresh(header: string | null | undefined, nowMs: number): Result<void> {
  const m = SIGNATURE_RE.exec(header?.trim() ?? '');
  if (!m) return err(refused('no signature'));
  if (Math.abs(nowMs - Number(m[1] ?? '0') * 1000) > SIGNATURE_WINDOW_MS) return err(refused('stale'));
  return OK_VOID;
}

/** the request is the API's: a well-formed, fresh, matching signature never seen before */
export function verifyRequest(
  secret: string,
  header: string | null | undefined,
  req: { readonly method: string; readonly path: string; readonly body: string | Uint8Array },
  nowMs: number,
  cache: ReplayCache,
): Result<void> {
  const m = SIGNATURE_RE.exec(header?.trim() ?? '');
  if (!m) return err(refused('no signature'));
  const t = m[1] ?? '';
  const given = m[2] ?? '';
  const at = Number(t) * 1000;
  if (Math.abs(nowMs - at) > SIGNATURE_WINDOW_MS) return err(refused('stale'));
  const want = Buffer.from(mac(secret, req.method, req.path, t, req.body), 'hex');
  const got = Buffer.from(given, 'hex');
  if (want.length !== got.length || !timingSafeEqual(want, got)) return err(refused('bad signature'));
  if (!cache.claim(given, at + SIGNATURE_WINDOW_MS, nowMs)) return err(refused('replayed'));
  return OK_VOID;
}
