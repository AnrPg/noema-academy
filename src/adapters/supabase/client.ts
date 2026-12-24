/**
 * The Supabase client shared by the Auth and Remote adapters: HTTP over an injected fetch, the session (kept in the
 * device's key-value store in the same form NoemaCloud (src/composition/cloud.ts) keeps it, so both see one sign-in), the token refresh, and
 * the version stamps of compare-and-swap. Supabase shapes live only in src/adapters/supabase/.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult, type Result } from '../../kernel/result.ts';
import type { KeyValueStore } from '../../ports/storage.ts';
import { failedAnswer, networkError, notSignedIn } from './errors.ts';

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: BodyInit | null; signal?: AbortSignal; keepalive?: boolean },
) => Promise<Response>;

/** The session as GoTrue gives it, kept in the device's store ('noema1:cloud:session'). */
export interface StoredSession {
  /** The project that issued it (a session of another project is no session here). */
  readonly base?: string;
  readonly access_token: string;
  readonly refresh_token: string;
  /** Seconds since the epoch. */
  readonly expires_at: number;
  /** NoemaCloud (src/composition/cloud.ts) may keep a session without it */
  readonly user: { readonly id: string; readonly email: string; readonly user_metadata?: { readonly [key: string]: unknown } };
}

export interface SupabaseConfig {
  /** https://<ref>.supabase.co */
  readonly url: string;
  /** The publishable key (sb_publishable_…) or a legacy anon JWT. */
  readonly key: string;
  readonly fetch: FetchLike;
  readonly store: KeyValueStore;
  readonly sessionKey?: string;
  readonly now?: () => number;
}

export const SESSION_KEY = 'noema1:cloud:session';

/** A kept session that has what every call needs: its access token and its user's id. */
function isStoredSession(s: unknown): s is StoredSession {
  if (!s || typeof s !== 'object') return false;
  const o = s as { access_token?: unknown; user?: { id?: unknown } | null };
  return typeof o.access_token === 'string' && !!o.user && typeof o.user.id === 'string';
}

export interface CallOptions {
  readonly method?: string;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
  /** With the user's session (default) or only the project key. */
  readonly auth?: boolean;
  readonly signal?: AbortSignal;
  /** The request outlives the page (it is being closed); the body must stay under 64 KB. */
  readonly keepalive?: boolean;
  /** Leave the answer's body unread (a file to download: Answer.response has it). */
  readonly raw?: boolean;
}

export interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly response: Response;
}

/** A version stamp strictly later than the one it replaces, even within one millisecond or with a clock behind the server
    (= NoemaCloud (src/composition/cloud.ts) isoAfter, cloud/mcp/server.mjs kvUpdate). */
export function versionAfter(previous: string | null, now: number): string {
  const prev = previous ? Date.parse(previous) : NaN;
  return new Date(Math.max(now, (Number.isNaN(prev) ? 0 : prev) + 1)).toISOString();
}

/** The origin of an address (the address itself when it is not one). */
const originOf = (u: string): string => {
  try {
    return new URL(u).origin;
  } catch {
    // not an address: compared as written
    return u;
  }
};
/** The issuer (`iss`) of a JWT, or null when it cannot be read (then the session is kept). */
function issuerOf(token: string): string | null {
  const part = token.split('.')[1];
  const atob_ = (globalThis as { atob?: (s: string) => string }).atob;
  if (!part || !atob_) return null;
  try {
    const claims: unknown = JSON.parse(atob_(part.replace(/-/g, '+').replace(/_/g, '/')));
    const iss = claims && typeof claims === 'object' ? (claims as { iss?: unknown }).iss : undefined;
    return typeof iss === 'string' ? iss : null;
  } catch {
    // not a JWT we can read: no issuer known, the session is kept (the server refuses it if it is not its own)
    return null;
  }
}

export class SupabaseClient {
  readonly #c: SupabaseConfig;
  readonly #base: string;
  readonly now: () => number;
  /** Called when the session changes here (sign-in, refresh, sign-out, expiry). */
  onSession: ((s: StoredSession | null, why: 'signed_in' | 'refreshed' | 'signed_out' | 'expired') => void) | null = null;
  #refreshing: Promise<Result<StoredSession>> | null = null;

  constructor(config: SupabaseConfig) {
    this.#c = config;
    this.#base = config.url.replace(/\/+$/, '');
    this.now = config.now ?? Date.now;
  }

  get key(): string {
    return this.#c.sessionKey ?? SESSION_KEY;
  }

  /**
   * The signed-in session, only if this project issued it: after a move to another Supabase project (its url changed) a
   * token of the old one is refused by the new one, so the learner is shown as signed out and signs in again. A session
   * kept without its `base` is judged by its token's issuer.
   */
  session(): StoredSession | null {
    const raw = this.#c.store.get(this.key);
    if (!raw.ok || !raw.value) return null;
    let s: unknown;
    try {
      s = JSON.parse(raw.value);
    } catch {
      // a session copy that cannot be read is no session: the learner signs in again (nothing of theirs is lost)
      return null;
    }
    if (!isStoredSession(s)) return null;
    const from = s.base ?? issuerOf(s.access_token);
    if (from !== null && originOf(from) !== originOf(this.#base)) {
      this.#c.store.delete(this.key);
      return null;
    }
    return s;
  }

  /** The project's address (https://<ref>.supabase.co). */
  get base(): string {
    return this.#base;
  }

  /** The project's key (the publishable key or a legacy anon JWT). */
  get projectKey(): string {
    return this.#c.key;
  }

  /** Keeps a GoTrue session answer (or forgets the session: null). */
  setSession(answer: unknown, why: 'signed_in' | 'refreshed' | 'signed_out' | 'expired'): StoredSession | null {
    if (!answer) {
      this.#c.store.delete(this.key);
      this.onSession?.(null, why);
      return null;
    }
    const a = answer as {
      access_token: string;
      refresh_token: string;
      expires_at?: number;
      expires_in?: number;
      user: { id: string; email?: string; user_metadata?: Record<string, unknown> };
    };
    const s: StoredSession = {
      base: this.#base,
      access_token: a.access_token,
      refresh_token: a.refresh_token,
      expires_at: a.expires_at ?? Math.floor(this.now() / 1000) + (a.expires_in ?? 3600),
      user: { id: a.user.id, email: a.user.email ?? '', user_metadata: a.user.user_metadata ?? {} },
    };
    this.#c.store.set(this.key, JSON.stringify(s));
    this.onSession?.(s, why);
    return s;
  }

  /** Keeps a newer copy of the signed-in user's record (its metadata changed on the server). */
  keepUser(user: { readonly id: string; readonly email?: string; readonly user_metadata?: Record<string, unknown> }): StoredSession | null {
    const s = this.session();
    if (!s || s.user.id !== user.id) return s;
    const next: StoredSession = {
      ...s,
      user: { ...s.user, user_metadata: { ...(s.user.user_metadata ?? {}), ...(user.user_metadata ?? {}) } },
    };
    this.#c.store.set(this.key, JSON.stringify(next));
    return next;
  }

  /** The session, refreshed when it ends within a minute (one refresh at a time). */
  async fresh(): AsyncResult<StoredSession> {
    const s = this.session();
    if (!s) return err(notSignedIn());
    if (s.expires_at - 60 > this.now() / 1000) return ok(s);
    if (!this.#refreshing)
      this.#refreshing = this.#refresh(s).finally(() => {
        this.#refreshing = null;
      });
    return this.#refreshing;
  }

  async #refresh(s: StoredSession): AsyncResult<StoredSession> {
    const r = await this.call('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: s.refresh_token },
      auth: false,
    });
    if (!r.ok) {
      if (r.error.code === 'auth.session_expired') this.setSession(null, 'expired');
      return r;
    }
    const kept = this.setSession(r.value.body, 'refreshed');
    return kept ? ok(kept) : err(notSignedIn());
  }

  async call(path: string, o: CallOptions = {}): AsyncResult<Answer> {
    let bearer: string | null = /^sb_/.test(this.#c.key) ? null : this.#c.key; // a publishable key is not a JWT
    if (o.auth !== false) {
      const s = await this.fresh();
      if (!s.ok) return s;
      bearer = s.value.access_token;
    }
    const isBinary = o.body instanceof Blob || o.body instanceof Uint8Array;
    const headers: Record<string, string> = {
      apikey: this.#c.key,
      ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
      ...(o.body !== undefined && !isBinary && typeof o.body !== 'string' ? { 'Content-Type': 'application/json' } : {}),
      ...o.headers,
    };
    const body: BodyInit | null =
      o.body === undefined
        ? null
        : o.body instanceof Blob || typeof o.body === 'string'
          ? o.body
          : o.body instanceof Uint8Array
            ? new Blob([o.body as Uint8Array<ArrayBuffer>])
            : JSON.stringify(o.body);
    let response: Response;
    try {
      response = await this.#c.fetch(this.#base + path, {
        method: o.method ?? 'GET',
        headers,
        body,
        ...(o.signal ? { signal: o.signal } : {}),
        ...(o.keepalive ? { keepalive: true } : {}),
      });
    } catch (e) {
      return err(networkError(path, e));
    }
    const ct = response.headers.get('content-type') ?? '';
    if (o.raw && response.ok) return ok({ status: response.status, body: null, response });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      let parsed: unknown = text;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = text;
      } // not JSON: the server's plain words are the body
      return err(failedAnswer(path, parsed, response.status));
    }
    if (!/json/.test(ct)) return ok({ status: response.status, body: null, response });
    const text = await response.text();
    try {
      return ok({ status: response.status, body: text ? (JSON.parse(text) as unknown) : null, response });
    } catch (e) {
      return err(
        new NoemaError('cloud.unknown', 'the cloud answered something that is not JSON', {
          cause: e,
          params: { status: response.status, detail: text.slice(0, 120) },
        }),
      );
    }
  }
}
