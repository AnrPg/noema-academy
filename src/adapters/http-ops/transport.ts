/**
 * The app's Transport to noema-api over HTTP (docs/adr/054, docs/API_SERVER.md "HTTP"): the generated SDK
 * (src/contracts/generated/ops-sdk.ts, createClient) calls `call(operation, input, { idempotencyKey })` and this adapter
 *
 *   · sends a query as GET /v1/<area>/<verb>?input=<JSON> and keeps its answer with its ETag (If-None-Match: a 304 answers
 *     from the copy kept), per person (`who`, else the token), in memory only; a 304 with no copy kept (an intermediary's)
 *     is asked once more, past every cache;
 *   · sends a command or a job as POST with an Idempotency-Key — the caller's, or a new UUID — kept for its own retries, so a
 *     retried command runs once;
 *   · retries what may be retried (no answer at all, 429, 502, 503, 504) at most `retries` times, waiting Retry-After or a
 *     short back-off;
 *   · signs every call with the Supabase session's access token (Bearer), asked for anew before each call (it refreshes);
 *   · turns an RFC 9457 problem (application/problem+json) into a NoemaError with the server's code and params, so the UI
 *     shows its words in the interface language (docs/i18n.md §6), and no answer into dependency.unavailable;
 *   · hands back the envelope's `data` (the SDK's output type); `callWithEnvelope` hands back the rest of that call's
 *     envelope too (receipt, reasons, nextActions) — per call, never another call's (S3-22);
 *   · sends a call's own headers when it has them (`callWith`: the learner's tool key in Noema-Tool-Credential, docs/adr/057),
 *     only on a command (never in a URL or a kept query), and keeps nothing of them.
 * Nothing here knows a screen or a feature: it is the HTTP edge of the SDK's Transport port.
 */
import type { Transport } from '../../contracts/generated/ops-sdk.ts';
import { NoemaError } from '../../kernel/errors.ts';
import { fromProblem } from '../../kernel/failure.ts';

export type OperationKind = 'query' | 'command' | 'job';

export interface HttpOpsSettings {
  /** noema-api's address, e.g. https://api.noema-staging.anr.4kq.net (no trailing slash needed) */
  readonly baseUrl: string;
  /** the page's fetch (a test passes the in-memory API's own) */
  readonly fetch: (req: Request) => Promise<Response>;
  /** the signed-in person's access token (refreshed when needed), or null: the call goes unsigned; a throw (the refresh
   *  failed for a passing reason) is retried like no answer, and the call is never sent unsigned */
  readonly token: () => Promise<string | null>;
  /** whose answers are kept (the signed-in person's id): a refreshed token keeps their copies (S3-22); absent: the token */
  readonly who?: () => string | null;
  /** query | command | job of an operation (OPERATION_KINDS of the generated SDK) */
  readonly kindOf: (operation: string) => OperationKind | undefined;
  /** a query whose input is a secret, sent as POST with the input in the body and never kept (BODY_QUERIES of the SDK) */
  readonly inBody?: (operation: string) => boolean;
  /** a new Idempotency-Key (crypto.randomUUID) */
  readonly newKey: () => string;
  /** waits before a retry (setTimeout); a test passes one that does not wait */
  readonly sleep?: (ms: number) => Promise<void>;
  /** the interface language, sent as Accept-Language */
  readonly locale?: () => string;
  /** retries of one call after the first try (default 2) */
  readonly retries?: number;
  /** queries kept with their ETag (default 200; 0: no cache) */
  readonly cacheSize?: number;
}

/** The envelope of an answer (src/contracts/operations/transport.ts envelope()), its `data` taken out. */
export interface OpsEnvelope {
  readonly operation: string;
  readonly receipt?: unknown;
  readonly reasons?: readonly unknown[];
  readonly nextActions?: readonly string[];
  readonly warnings?: readonly unknown[];
}

/** what one call may add: its own Idempotency-Key, and headers of its own (the API accepts Noema-Tool-Credential only) */
export interface CallOptions {
  readonly idempotencyKey?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface HttpOpsTransport extends Transport {
  /** a call with headers of its own (a command only: a query with them is refused) */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- as Transport.call<T>: the caller names the operation's output type
  callWith<T>(operation: string, input: unknown, options: CallOptions): Promise<T>;
  /** a call's data and the rest of its own envelope */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- as Transport.call<T>: the caller names the operation's output type
  callWithEnvelope<T>(
    operation: string,
    input: unknown,
    options?: CallOptions,
  ): Promise<{ readonly data: T; readonly envelope: OpsEnvelope }>;
  /** forgets every kept query (sign-out, another account) */
  clear(): void;
}

const RETRY_STATUS = new Set([429, 502, 503, 504]);
const kebab = (s: string): string => s.replace(/_/g, '-');

/** "report.get_dashboard" → "/v1/report/get-dashboard" (the same rule as the server's httpPath) */
export const opPath = (operation: string): string => {
  const [area = '', verb = ''] = operation.split('.');
  return `/v1/${area}/${kebab(verb)}`;
};

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** a call's own headers, without the ones this transport sets itself (any spelling): it can add, never replace (ADR 057) */
const RESERVED_HEADERS = new Set(['accept', 'accept-language', 'authorization', 'content-type', 'idempotency-key', 'if-none-match']);
function ownHeaders(h: Readonly<Record<string, string>> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h ?? {})) if (!RESERVED_HEADERS.has(k.toLowerCase())) out[k.toLowerCase()] = v;
  return out;
}

export function httpOpsTransport(s: HttpOpsSettings): HttpOpsTransport {
  const base = s.baseUrl.replace(/\/+$/, '');
  const sleep = s.sleep ?? ((ms: number): Promise<void> => new Promise(r => setTimeout(r, ms)));
  const retries = Math.max(0, s.retries ?? 2);
  const cacheSize = Math.max(0, s.cacheSize ?? 200);
  /** person (else token) + url → the answer's ETag and its body */
  const cache = new Map<string, { readonly etag: string; readonly body: Record<string, unknown> }>();

  const keep = (key: string, etag: string, body: Record<string, unknown>): void => {
    if (!cacheSize) return;
    cache.delete(key);
    cache.set(key, { etag, body });
    while (cache.size > cacheSize) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  };

  const unavailable = (operation: string, cause: unknown): NoemaError =>
    new NoemaError('dependency.unavailable', `noema-api did not answer ${operation}`, { cause, retryable: true, params: { operation } });

  const problemOf = async (r: Response, operation: string): Promise<NoemaError> => {
    let body: unknown = null;
    try {
      body = await r.json();
    } catch {
      body = null; // an error page that is not JSON (a proxy's): judged by its status alone
    }
    if (isObj(body) && typeof body['code'] === 'string') return fromProblem(body);
    if (r.status === 401) return new NoemaError('auth.not_signed_in', 'Not signed in', { status: 401 });
    if (r.status === 403) return new NoemaError('auth.forbidden', 'forbidden', { status: 403, params: { action: operation } });
    if (r.status === 404) return new NoemaError('state.not_found', 'not found', { status: 404, params: { entity: operation } });
    if (r.status === 429) return new NoemaError('rate.limited', 'rate limited', { status: 429, retryable: true });
    return new NoemaError(r.status >= 500 ? 'dependency.unavailable' : 'internal.unexpected', `HTTP ${String(r.status)}`, {
      status: r.status,
      retryable: r.status >= 500,
      params: { operation },
    });
  };

  const waitFor = (r: Response | null, attempt: number): number => {
    const after = Number(r?.headers.get('retry-after'));
    return Number.isFinite(after) && after > 0 ? Math.min(after, 30) * 1000 : 250 * 2 ** attempt;
  };

  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- as Transport.call<T>: the caller names the operation's output type
  async function callWithEnvelope<T>(
    operation: string,
    input: unknown,
    options?: CallOptions,
  ): Promise<{ readonly data: T; readonly envelope: OpsEnvelope }> {
    const kind = s.kindOf(operation);
    if (!kind) throw new NoemaError('ops.unknown', `unknown operation ${operation}`, { params: { operation } });
    const query = kind === 'query';
    if (query && options?.headers)
      throw new NoemaError('input.constraint', 'a query takes no headers of its own', { params: { operation, rule: 'headers' } });
    // a secret (an invitation code) never goes into the URL: POST with the body, never cached (S1-21)
    const inUrl = query && !(s.inBody?.(operation) ?? false);
    const url = base + opPath(operation) + (inUrl ? `?input=${encodeURIComponent(JSON.stringify(input ?? {}))}` : '');
    // one key for every try of this command: the server runs it once, however often it is sent
    const idem = query ? null : (options?.idempotencyKey ?? s.newKey());
    /** a 304 came with no copy kept: asked once more without a validator, past every cache */
    let reload = false;
    for (let attempt = 0; ; attempt++) {
      let token: string | null;
      try {
        token = await s.token();
      } catch (e) {
        // the session could not be refreshed for a passing reason: tried again like no answer, never sent unsigned (S3-17)
        if (attempt < retries) {
          await sleep(waitFor(null, attempt));
          continue;
        }
        throw unavailable(operation, e);
      }
      const ck = `${s.who?.() ?? token ?? ''} ${url}`;
      const kept = inUrl && !reload ? cache.get(ck) : undefined;
      const headers: Record<string, string> = { ...ownHeaders(options?.headers), accept: 'application/json, application/problem+json' };
      if (token) headers['authorization'] = `Bearer ${token}`;
      if (idem) headers['idempotency-key'] = idem;
      if (kept) headers['if-none-match'] = kept.etag;
      const lang = s.locale?.();
      if (lang) headers['accept-language'] = lang;
      if (!inUrl) headers['content-type'] = 'application/json';
      let r: Response | null = null;
      try {
        r = await s.fetch(
          new Request(url, {
            method: inUrl ? 'GET' : 'POST',
            headers,
            ...(inUrl ? {} : { body: JSON.stringify(input ?? {}) }),
            ...(reload ? { cache: 'reload' as const } : {}),
          }),
        );
      } catch (e) {
        if (attempt < retries) {
          await sleep(waitFor(null, attempt));
          continue;
        }
        throw unavailable(operation, e);
      }
      if (RETRY_STATUS.has(r.status) && attempt < retries) {
        await r.body?.cancel().catch(() => undefined);
        await sleep(waitFor(r, attempt));
        continue;
      }
      if (r.status === 304 && !kept && inUrl && !reload) {
        reload = true; // nothing kept to answer from (evicted, or an intermediary's 304): once more, fresh
        attempt--;
        continue;
      }
      let body: Record<string, unknown>;
      if (r.status === 304 && kept) body = kept.body;
      else if (!r.ok) throw await problemOf(r, operation);
      else {
        let parsed: unknown;
        try {
          parsed = await r.json();
        } catch (e) {
          throw unavailable(operation, e);
        }
        if (!isObj(parsed)) throw unavailable(operation, new Error('not an envelope'));
        body = parsed;
        const etag = r.headers.get('etag');
        if (inUrl && etag) keep(ck, etag, body);
      }
      const { data, ...rest } = body;
      return { data: data as T, envelope: { operation, ...rest } };
    }
  }

  return {
    call: async <T>(operation: string, input: unknown, options?: CallOptions): Promise<T> =>
      (await callWithEnvelope<T>(operation, input, options)).data,
    callWith: async <T>(operation: string, input: unknown, options: CallOptions): Promise<T> =>
      (await callWithEnvelope<T>(operation, input, options)).data,
    callWithEnvelope,
    clear: () => {
      cache.clear();
    },
  };
}
