/**
 * code.run_server on the API (docs/adr/072): a learner's program in a language the browser cannot run, run by the server
 * runner. The API never talks to Docker or Kubernetes: it checks the job (checkJob, the same check the runner makes), keeps
 * each person to two runs at a time and to their rate (30 runs in 10 minutes, `limiter`; checked in that order, so a run
 * refused for the first does not count against the second), and calls the runner through the
 * CodeRunner port (src/adapters/runner-http/, signed). No runner configured (NOEMA_RUNNER_URL unset) or none answering:
 * runner.unavailable, which the learner reads in their language.
 * One event, CodeRanOnServer (the language, how it ended and how long it took: never the code or its output).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { CodeRunner, RunJob } from '../../../ports/code-runner.ts';
import type { RateLimiter } from '../../../ports/rate-limit.ts';
import type { TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import { checkJob } from './job.ts';

export interface CodeRunOpsDeps {
  /** the runner; null where the deployment has none (NOEMA_RUNNER_URL unset) */
  readonly runner: CodeRunner | null;
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** the runs one person may start (api.ts: 30 in 10 minutes) */
  readonly limiter?: RateLimiter;
  /** runs of one person at once (default 2) */
  readonly concurrent?: number;
}

interface RunInput {
  readonly language: string;
  readonly files: readonly { readonly path: string; readonly text: string }[];
  readonly entry?: string;
  readonly stdin?: string;
  readonly args?: readonly string[];
  readonly limits?: RunJob['limits'];
  readonly activityId?: string;
}

export function handleCodeRunOperations(bus: OperationBus, d: CodeRunOpsDeps): void {
  const running = new Map<string, number>();
  const most = Math.max(1, d.concurrent ?? 2);
  bus.handle('code.run_server', async (input: RunInput, ctx) => {
    const person = ctx.principal.id;
    const files: Record<string, string> = {};
    for (const [i, f] of input.files.entries()) {
      if (Object.hasOwn(files, f.path))
        return err(new NoemaError('input.invalid', `the file ${f.path} is there twice`, { params: { path: `/files/${String(i)}/path` } }));
      files[f.path] = f.text;
    }
    const job: RunJob = {
      language: input.language,
      files,
      ...(input.entry !== undefined ? { entry: input.entry } : {}),
      ...(input.stdin !== undefined ? { stdin: input.stdin } : {}),
      ...(input.args !== undefined ? { args: input.args } : {}),
      ...(input.limits !== undefined ? { limits: input.limits } : {}),
    };
    const checked = checkJob(job);
    if (!checked.ok) return checked;
    if (!d.runner)
      return err(
        new NoemaError(
          'runner.unavailable',
          `Programs in ${input.language} run on our code server, which cannot be reached right now. Try again in a moment.`,
          {
            params: { language: input.language },
          },
        ),
      );
    // the cheap check first: a run refused for two at a time does not use up one of the 30 (review R18)
    if ((running.get(person) ?? 0) >= most)
      return err(
        new NoemaError('rate.limited', 'runs of yours are still running: wait for them', {
          retryable: true,
          params: { retryAfterMs: 3000 },
        }),
      );
    // the place is held while the rate is asked (an await), so two calls at once cannot both pass the check above
    running.set(person, (running.get(person) ?? 0) + 1);
    const free = (): void => {
      const n = (running.get(person) ?? 1) - 1;
      if (n > 0) running.set(person, n);
      else running.delete(person);
    };
    let answer;
    try {
      if (d.limiter) {
        const r = await d.limiter.take(`code_run:${person}`);
        if (!r.allowed)
          return err(
            new NoemaError('rate.limited', `too many runs: try again in ${String(r.resetSec)} s`, {
              retryable: true,
              params: { retryAfterMs: r.resetSec * 1000 },
            }),
          );
      }
      answer = await d.runner.run(job);
    } finally {
      free();
    }
    if (!answer.ok) return answer;
    const r = answer.value;
    const ev: CloudEvent = {
      specversion: '1.0',
      id: d.newId(),
      source: '/noema/code',
      type: 'noema.code.CodeRanOnServer.v1',
      subject: person,
      time: new Date(d.now()).toISOString(),
      datacontenttype: 'application/json',
      ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
      data: {
        language: checked.value.lang.id,
        ...(input.activityId ? { activityId: input.activityId } : {}),
        phase: r.phase,
        exitCode: r.exitCode,
        timedOut: r.timedOut,
        oom: r.oom,
        wallMs: r.wallMs,
        bytes: checked.value.bytes,
      },
    };
    await d.transact(person, tx => tx.outbox.append([ev]));
    return ok({ data: r, events: [ev.id], provenance: { runner: checked.value.lang.id } });
  });
}
