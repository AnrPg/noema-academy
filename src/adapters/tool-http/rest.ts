/**
 * The REST calls of the tools that answer JSON over HTTPS with a bearer token (Databricks, Microsoft Fabric, Palantir Foundry:
 * docs/adr/057, docs/TOOL_TASKS.md §10–12), and the vendor's answers turned into NoemaErrors at this edge (ADR 006):
 *   · 401 → tool.denied, the credential itself is refused (the whole observation stops: credentialRefused);
 *   · 403 → tool.denied, a part the credential may not read (that part becomes `partial`);
 *   · a redirect, 429 or 5xx, or no answer → tool.unreachable (retryable): a redirect is never followed;
 *   · any other answer that is not 2xx → dependency.unavailable with the vendor's code, never its message (it may echo input).
 * The URL is always https://<a host checked with hostProblem><a path built here>; the token travels in the Authorization
 * header only, so no URL, message or error holds it. The server's fetch (pinned-fetch.ts) also refuses private addresses.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { hostProblem } from '../../contracts/tool-task.ts';

/** what an adapter needs of fetch (the server's pinned fetch, or a fixture in the tests): the AWS tool's shape */
export type ToolFetch = (
  url: string,
  init: {
    readonly method: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly signal?: AbortSignal;
  },
) => Promise<{
  readonly status: number;
  text(): Promise<string>;
  /** a header of the answer (null: absent); a fetch that does not give headers leaves it out */
  header?(name: string): string | null;
}>;

/** an answer larger than this is not read as JSON (a list the adapter asks for is bounded far below it) */
export const MAX_ANSWER = 4 * 1024 * 1024;

export interface RestCall {
  readonly method: 'GET' | 'POST';
  /** the path, each variable part already encoded with encodeURIComponent */
  readonly path: string;
  readonly query?: Readonly<Record<string, string>>;
  /** a JSON body (POST) */
  readonly json?: unknown;
  /** a form body (POST, application/x-www-form-urlencoded) */
  readonly form?: Readonly<Record<string, string>>;
}

export interface RestClient {
  /** the JSON of a 2xx answer, or the error (see above) */
  call(host: string, c: RestCall, token: string | null, signal?: AbortSignal): AsyncResult<unknown>;
}

const vendorCode = (body: string): string => {
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    const e = j.error;
    const code =
      typeof j.error_code === 'string'
        ? j.error_code
        : typeof j.errorCode === 'string'
          ? j.errorCode
          : typeof j.errorName === 'string'
            ? j.errorName
            : typeof e === 'string'
              ? e
              : e && typeof e === 'object' && typeof (e as Record<string, unknown>).code === 'string'
                ? ((e as Record<string, unknown>).code as string)
                : '';
    return /^[A-Za-z0-9_.:-]{1,80}$/.test(code) ? code : '';
  } catch {
    return '';
  }
};

export function restClient(o: { readonly fetch: ToolFetch; readonly vendor: string; readonly hosts: readonly string[] }): RestClient {
  return {
    async call(host, c, token, signal) {
      if (signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
      // the host is checked again at the last moment: an adapter never builds a URL from a host the catalogue does not allow
      const bad = hostProblem(host, o.hosts);
      if (bad) return err(new NoemaError('input.invalid', `${o.vendor}: ${bad}`, { params: { path: '/host', rule: 'tool.host' } }));
      const q = Object.entries(c.query ?? {})
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&');
      const url = `https://${host}${c.path}${q ? '?' + q : ''}`;
      const headers: Record<string, string> = { accept: 'application/json' };
      if (token) headers.authorization = `Bearer ${token}`;
      let body: string | undefined;
      if (c.json !== undefined) {
        headers['content-type'] = 'application/json';
        body = JSON.stringify(c.json);
      } else if (c.form) {
        headers['content-type'] = 'application/x-www-form-urlencoded';
        body = new URLSearchParams(c.form).toString();
      }
      let status: number;
      let text: string;
      try {
        const r = await o.fetch(url, { method: c.method, headers, ...(body !== undefined ? { body } : {}), ...(signal ? { signal } : {}) });
        status = r.status;
        text = await r.text();
      } catch (thrown) {
        if (signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
        // the network's own words may hold the URL, never the token: it is only in a header
        return err(new NoemaError('tool.unreachable', `${o.vendor} did not answer`, { retryable: true, cause: thrown }));
      }
      const code = vendorCode(text);
      const params = { vendor: o.vendor, status, ...(code ? { code } : {}) };
      if (status >= 300 && status < 400)
        return err(new NoemaError('tool.unreachable', `${o.vendor} answered with a redirect, which Noema does not follow`, { params }));
      if (status === 429 || status >= 500)
        return err(new NoemaError('tool.unreachable', `${o.vendor} answered ${String(status)}`, { retryable: true, params, status }));
      if (status === 401) return err(new NoemaError('tool.denied', `${o.vendor} refused the credential`, { params, status }));
      if (status === 403) return err(new NoemaError('tool.denied', `${o.vendor} refused: ${code || String(status)}`, { params, status }));
      if (status < 200 || status >= 300)
        return err(new NoemaError('dependency.unavailable', `${o.vendor} answered ${String(status)} ${code}`.trim(), { params, status }));
      if (text.length > MAX_ANSWER) return err(new NoemaError('dependency.unavailable', `${o.vendor} answered too much`, { params }));
      try {
        return ok(text ? (JSON.parse(text) as unknown) : {});
      } catch {
        return err(new NoemaError('dependency.unavailable', `${o.vendor} answered something that is not JSON`, { params }));
      }
    },
  };
}

/** is this error a refusal of the credential itself (so nothing else will work either)? */
export const credentialRefused = (e: NoemaError): boolean => e.code === 'tool.denied' && e.params.status === 401;

/** the part of a session's host check an adapter does before any call: the host, or the error */
export function learnerHost(host: string | undefined, hosts: readonly string[], vendor: string): string | NoemaError {
  if (!host)
    return new NoemaError('input.invalid', `${vendor}: the learner's own host is needed`, { params: { path: '/host', rule: 'tool.host' } });
  const bad = hostProblem(host, hosts);
  return bad ? new NoemaError('input.invalid', `${vendor}: ${bad}`, { params: { path: '/host', rule: 'tool.host' } }) : host;
}

/* ---------- small readers of vendors' JSON ---------- */

export type Obj = Record<string, unknown>;
export const isO = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
export const listOf = (v: unknown): Obj[] => (Array.isArray(v) ? (v as unknown[]).filter(isO) : []);
export const strOr = (v: unknown, d: string | null = null): string | null => (typeof v === 'string' ? v : d);
export const numOr = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** a text cut to n characters (what a snapshot keeps of a vendor's free text) */
export const cut = (v: unknown, n = 200): string | null => (typeof v === 'string' ? (v.length > n ? v.slice(0, n) : v) : null);
const keyText = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
/** sorts vendor objects by a field's text */
export const byKey =
  (k: string) =>
  (a: Obj, b: Obj): number =>
    keyText(a[k]).localeCompare(keyText(b[k]));
