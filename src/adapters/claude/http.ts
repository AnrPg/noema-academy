/**
 * The Claude API over HTTP, shared by the chat adapter (index.ts) and the code agent (agent.ts): the headers of a browser
 * call with the learner's own key, retries with back-off (429, 529, 5xx, a dropped connection; the server's Retry-After
 * kept), and a failed answer → its NoemaError (the contract codes ai.*, docs/i18n.md §6.2).
 */
import { NoemaError, type ErrorCode, type ErrorParams } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { backoffMs, realSleep, type HttpFetch, type Sleep } from '../local/http.ts';

export const CLAUDE_API_VERSION = '2023-06-01';
export const CLAUDE_BASE = 'https://api.anthropic.com';

/* ---------- errors: an answer of the API → [English message, code, params] ---------- */
export function claudeError(status: number, type: string, message: string): NoemaError {
  const m = message;
  const e = (msg: string, code: ErrorCode, params: ErrorParams = {}, retryable = false): NoemaError =>
    new NoemaError(code, msg, { params, status, retryable });
  if (status === 400 && /tool_choice|forced tool|not supported for this model|does not support tools/i.test(m))
    // a model that takes no tools at all, or no forced tool call: the caller asks again without them
    return e(m, 'ai.unsupported', {
      detail: m,
      feature: !/tool_choice/i.test(m) && /\btools?\b[^.]*not supported|does not support tools/i.test(m) ? 'tools' : 'tool_choice',
    });
  if (status === 401)
    return e(
      'The key was not accepted — check that you copied all of it (it starts with sk-ant-), or create a new one.',
      'ai.unauthorized',
    );
  if (status === 403)
    return e('This key is not allowed to do that (' + m + '). Use a key from your own workspace.', 'ai.forbidden', { detail: m });
  if (/credit balance|billing|purchase credits/i.test(m))
    return e('Your Claude API account has no credit left. Add credit: platform.claude.com → Settings → Billing.', 'ai.no_credit');
  if (status === 413)
    return e('A file is too big for the Claude API (' + m + '). Split the PDF or attach fewer files.', 'ai.too_large', { detail: m });
  if (status === 429)
    return e(
      'Too many requests or the spending limit was reached — waiting and trying again… (' + m + ')',
      'ai.rate_limited',
      { detail: m },
      true,
    );
  if (status === 529 || type === 'overloaded_error') return e('Claude is busy right now — trying again…', 'ai.overloaded', {}, true);
  return m ? e(m, 'ai.api', { status, detail: m }, status >= 500) : e(`HTTP ${status}`, 'ai.http', { status }, status >= 500);
}
export const claudeAborted = (): NoemaError => new NoemaError('ai.aborted', 'Stopped.');
export const networkError = (e: unknown): NoemaError => {
  const detail = e instanceof Error ? e.message : String(e);
  return new NoemaError('ai.network', `No connection to Claude (${detail}). Check the internet connection and press Resume.`, {
    params: { detail },
    cause: e,
    retryable: true,
  });
};

export interface ClaudeHttpOptions {
  readonly apiKey: string;
  readonly fetch: HttpFetch;
  readonly baseUrl?: string;
  readonly sleep?: Sleep;
}

export interface ClaudeHttp {
  readonly base: string;
  headers(json: boolean): Record<string, string>;
  /** One call with retries: `attempt` makes the request and reads the answer (it throws a NoemaError to fail). */
  withRetries<T>(signal: AbortSignal | undefined, maxRetries: number, attempt: (n: number) => Promise<T>): AsyncResult<T>;
  /** A failed HTTP answer → its NoemaError (the Retry-After kept for the back-off). */
  failure(res: Response): Promise<NoemaError>;
  /** A dropped connection → ai.network. */
  networkError(e: unknown): NoemaError;
}

export function claudeHttp(o: ClaudeHttpOptions): ClaudeHttp {
  const sleep = o.sleep ?? realSleep;
  return {
    base: (o.baseUrl ?? CLAUDE_BASE).replace(/\/+$/, ''),
    networkError,
    headers: json => ({
      'x-api-key': o.apiKey,
      'anthropic-version': CLAUDE_API_VERSION,
      'anthropic-dangerous-direct-browser-access': 'true',
      ...(json ? { 'content-type': 'application/json' } : {}),
    }),
    async withRetries(signal, maxRetries, attempt) {
      for (let n = 0; ; n++) {
        if (signal?.aborted) return err(claudeAborted());
        try {
          return ok(await attempt(n));
        } catch (e) {
          if (signal?.aborted) return err(claudeAborted());
          const ne = e instanceof NoemaError ? e : networkError(e);
          if (!ne.retryable || n >= maxRetries) return err(ne);
          try {
            await sleep(
              ne.code === 'ai.network'
                ? Math.min(30_000, 1500 * 2 ** n)
                : backoffMs(n, (ne.params['retryAfter'] as string | undefined) ?? null),
              signal,
            );
          } catch {
            return err(claudeAborted()); // aborted while waiting
          }
        }
      }
    },
    async failure(res) {
      let type = '',
        msg = '';
      try {
        const j = (await res.json()) as { error?: { type?: string; message?: string } };
        type = j.error?.type ?? '';
        msg = j.error?.message ?? '';
      } catch {
        msg = ''; // no JSON body: the status alone decides
      }
      const e = claudeError(res.status, type, msg);
      const ra = res.headers.get('retry-after');
      return ra && e.retryable
        ? new NoemaError(e.code, e.message, { params: { ...e.params, retryAfter: ra }, status: res.status, retryable: true })
        : e;
    },
  };
}
