/**
 * The nonce of a check on the learner's own computer (docs/adr/083 "Grading a published task", learn.tool_nonce): the server
 * gives the device a nonce just before the Companion runs the program's probe, the probe prints it in its one line, and
 * learn.check_tool_task takes it back once with the line. So a line cannot be replayed across checks, and a line made for
 * another activity or person is refused.
 *
 *   <expiry: 8 hex, seconds> <random: 8 hex> <HMAC-SHA256(key, person|activity|expiry|random): its first 16 hex>
 *
 * 32 hex in all, the probes' nonce form (LOCAL_NONCE_RE). `activity` is what the caller binds it to: learn.check_tool_task
 * passes "<publisher>|<subject>|<activity id>" (phase 6 review 1, C12), so a nonce of one course's task is refused for
 * another's. Nothing is stored when one is issued; each API keeps the nonces it has taken until they expire. The replicas
 * share the key (NOEMA_TOOL_NONCE_SECRET, else NOEMA_RUNNER_SECRET), so a nonce issued by one is taken on another; they do
 * not share that memory: on two replicas, or across a restart, one nonce could be taken twice within its 5 minutes, by its
 * own person, for the same task — the accepted risk of the terminal's tickets (docs/adr/083 "Grading a published task").
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { hmacSha256Hex } from '../../../kernel/bytes.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import { LOCAL_NONCE_RE } from '../../../contracts/companion.ts';

export interface ToolNonces {
  /** a nonce for this person's check of this activity, good `ttlMs` */
  issue(person: string, activity: string): { readonly nonce: string; readonly expiresAt: number };
  /** takes a nonce once: another person's or activity's, a stale, forged or used one is refused (input.constraint, rule
      tool.nonce, params.why); more taken and live than the API keeps: rate.limited */
  take(nonce: string, person: string, activity: string): Result<void>;
}

/** how long a nonce is good */
export const TOOL_NONCE_MS = 5 * 60_000;
/** the nonces taken and still live one API keeps (each is good 5 min: 100 000 live ones is an attack, not a class) */
export const MAX_TAKEN_NONCES = 100_000;

const same = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

export function createToolNonces(o: {
  /** the API's secret (NOEMA_RUNNER_SECRET), or a random key of this process */
  readonly secret: string;
  readonly now: () => number;
  /** 4 random bytes as 8 hex */
  readonly random: () => string;
  readonly ttlMs?: number;
  readonly maxTaken?: number;
}): ToolNonces {
  const key = hmacSha256Hex(o.secret, 'noema-tool-nonce');
  const ttl = o.ttlMs ?? TOOL_NONCE_MS;
  const max = o.maxTaken ?? MAX_TAKEN_NONCES;
  // taken nonces, each until its expiry, in the order they were taken (close to their expiry's): forgetting stops at the
  // first that is still live
  const taken = new Map<string, number>();
  const mac = (person: string, activity: string, e: string, r: string): string =>
    hmacSha256Hex(key, `${person}|${activity}|${e}|${r}`).slice(0, 16);
  const refused = (why: string): NoemaError =>
    new NoemaError('input.constraint', `the check’s nonce is refused: ${why}`, { params: { rule: 'tool.nonce', why } });
  return {
    issue(person, activity) {
      const expiresAt = o.now() + ttl;
      const e = Math.ceil(expiresAt / 1000)
        .toString(16)
        .padStart(8, '0')
        .slice(-8);
      const r = o
        .random()
        .toLowerCase()
        .replace(/[^0-9a-f]/g, '')
        .padStart(8, '0')
        .slice(0, 8);
      return { nonce: e + r + mac(person, activity, e, r), expiresAt: Number.parseInt(e, 16) * 1000 };
    },
    take(nonce, person, activity) {
      if (!LOCAL_NONCE_RE.test(nonce)) return err(refused('malformed'));
      const now = o.now();
      for (const [k, at] of taken) {
        if (at > now) break;
        taken.delete(k);
      }
      const e = nonce.slice(0, 8);
      const r = nonce.slice(8, 16);
      const expires = Number.parseInt(e, 16) * 1000;
      if (!same(nonce.slice(16), mac(person, activity, e, r))) return err(refused('forged'));
      if (expires <= now || expires > now + ttl + 1000) return err(refused('stale'));
      if (taken.has(nonce)) return err(refused('used'));
      if (taken.size >= max)
        return err(
          new NoemaError('rate.limited', 'too many checks at once: try again in a moment', {
            retryable: true,
            params: { retryAfterMs: 5000 },
          }),
        );
      taken.set(nonce, expires);
      return ok(undefined);
    },
  };
}
