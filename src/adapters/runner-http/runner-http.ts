/**
 * The CodeRunner port over HTTP (docs/adr/072): the API's way to the runner service (noema runner) inside the cluster.
 * POST <NOEMA_RUNNER_URL>/v1/run with the job as JSON, signed (Noema-Runner-Signature, signature.ts). The runner answers
 * { result } or RFC 9457 problem details, turned back into the NoemaError they carry. A runner that does not answer (no
 * connection, no answer in time, a 5xx without problem details) is runner.unavailable, retryable. NOEMA_RUNNER_URL is an
 * origin only (runnerOrigin).
 */
import { NoemaError } from '../../kernel/errors.ts';
import { fromProblem } from '../../kernel/failure.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import { RUN_LIMITS_MAX } from '../../contracts/code-runner.ts';
import type { CodeRunner, RunJob, RunResult } from '../../ports/code-runner.ts';
import { SIGNATURE_HEADER, signRequest } from './signature.ts';

export interface RunnerHttpOptions {
  /** the runner's base address (http://noema-runner.tenant-m4.svc:8790) */
  readonly url: string;
  readonly secret: string;
  readonly now: () => number;
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** how long one run may take end to end, queue included (default: the most a run may take + 60 s) */
  readonly timeoutMs?: number;
}

export const RUN_PATH = '/v1/run';

/**
 * NOEMA_RUNNER_URL is the runner's origin, http(s)://host[:port], with no path, query or credentials (review R26): the
 * signature is over the path the runner sees, and the runner's routes have no prefix, so a URL with a path could never work
 * (its REST calls would miss every route). Refused when the adapter is made, so a deployment says so at start.
 * → the origin without a trailing slash
 */
export function runnerOrigin(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new NoemaError('input.invalid', 'NOEMA_RUNNER_URL is not a URL', { params: { path: 'NOEMA_RUNNER_URL' } });
  }
  if (
    (u.protocol !== 'http:' && u.protocol !== 'https:') ||
    u.pathname.replace(/\/+$/, '') !== '' ||
    u.search ||
    u.hash ||
    u.username ||
    u.password
  )
    throw new NoemaError(
      'input.invalid',
      'NOEMA_RUNNER_URL must be the runner’s origin (http://host:port), with no path, query or credentials',
      { params: { path: 'NOEMA_RUNNER_URL' } },
    );
  return u.origin;
}

export function runnerHttp(o: RunnerHttpOptions): CodeRunner {
  const base = runnerOrigin(o.url);
  const f = o.fetch ?? ((u: string, init: RequestInit) => fetch(u, init));
  const timeout = o.timeoutMs ?? RUN_LIMITS_MAX.compileMs + RUN_LIMITS_MAX.wallMs + 60_000;
  const unavailable = (job: RunJob, why: string, cause?: unknown): NoemaError =>
    new NoemaError(
      'runner.unavailable',
      `Programs in ${job.language} run on our code server, which cannot be reached right now. Try again in a moment.`,
      { params: { language: job.language, detail: why }, retryable: true, ...(cause !== undefined ? { cause } : {}) },
    );
  return {
    async run(job): AsyncResult<RunResult> {
      const body = JSON.stringify(job);
      let res: Response;
      try {
        res = await f(base + RUN_PATH, {
          method: 'POST',
          headers: { 'content-type': 'application/json', [SIGNATURE_HEADER]: signRequest(o.secret, 'POST', RUN_PATH, body, o.now()) },
          body,
          signal: AbortSignal.timeout(timeout),
        });
      } catch (e) {
        return err(unavailable(job, e instanceof Error ? e.message : 'no connection', e));
      }
      const text = await res.text().catch(() => '');
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        // not JSON: judged by its status below
        parsed = null;
      }
      const p = parsed as { result?: RunResult; code?: unknown } | null;
      if (res.ok && p?.result) return ok(p.result);
      if (p && typeof p.code === 'string') return err(fromProblem(p as Parameters<typeof fromProblem>[0]));
      return err(unavailable(job, `HTTP ${String(res.status)}`));
    },
  };
}
