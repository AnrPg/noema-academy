/**
 * code.open_workspace and code.close_workspace on the API (docs/adr/072 "Phase 4b"): the learner's terminal workspace on the
 * server runner. The API never talks to Docker or Kubernetes: it checks the input, keeps each person to their rate (10 new
 * workspaces in 10 minutes, 30 tickets a minute) and calls the runner through the WorkspaceRunner port (signed HTTP) with the
 * person's owner key (a keyed hash of their id: the runner never holds the id). The ticket of the terminal's WebSocket is
 * issued only for a workspace the runner says is the person's and open. One event each, WorkspaceOpened and WorkspaceClosed
 * (ids only: never what the learner typed); the check of a terminal task is learn.check_tool_task (terminal@1).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { ownerKey, workspaceFilesProblem, type WorkspaceState } from '../../../contracts/workspaces.ts';
import type { RateLimiter } from '../../../ports/rate-limit.ts';
import type { TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { WorkspaceRunner } from '../../../ports/workspaces.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import type { Tickets } from './ticket.ts';

export interface WorkspaceOpsDeps {
  /** the runner; null where the deployment has none (NOEMA_RUNNER_URL unset) */
  readonly runner: WorkspaceRunner | null;
  readonly tickets: Tickets | null;
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** the new workspaces of one person (api.ts: 10 in 10 minutes) */
  readonly openLimiter?: RateLimiter;
  /** the tickets of one person, a reconnect included (api.ts: 30 a minute) */
  readonly ticketLimiter?: RateLimiter;
}

/** where the terminal's WebSocket is on the API */
export const TERMINAL_PATH = '/v1/workspaces/terminal';

interface OpenInput {
  readonly activityId: string;
  readonly workspaceId?: string;
  readonly image?: string;
  readonly files?: readonly { readonly path: string; readonly text: string }[];
  readonly cwd?: string;
}

const noRunner = (): NoemaError =>
  new NoemaError('runner.unavailable', 'Workspaces run on our code server, which cannot be reached right now. Try again in a moment.', {
    params: { language: 'bash' },
  });

export function handleWorkspaceOperations(bus: OperationBus, d: WorkspaceOpsDeps): void {
  const limited = async (limiter: RateLimiter | undefined, key: string): Promise<NoemaError | null> => {
    if (!limiter) return null;
    const r = await limiter.take(key);
    return r.allowed
      ? null
      : new NoemaError('rate.limited', `too many workspace calls: try again in ${String(r.resetSec)} s`, {
          retryable: true,
          params: { retryAfterMs: r.resetSec * 1000 },
        });
  };
  const event = (person: string, type: string, data: Readonly<Record<string, unknown>>, correlationId?: string): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/code',
    type,
    subject: person,
    time: new Date(d.now()).toISOString(),
    datacontenttype: 'application/json',
    ...(correlationId ? { correlationid: correlationId } : {}),
    data,
  });

  bus.handle('code.open_workspace', async (input: OpenInput, ctx) => {
    const person = ctx.principal.id;
    const files: Record<string, string> = {};
    for (const [i, f] of (input.files ?? []).entries()) {
      if (Object.hasOwn(files, f.path))
        return err(new NoemaError('input.invalid', `the file ${f.path} is there twice`, { params: { path: `/files/${String(i)}/path` } }));
      files[f.path] = f.text;
    }
    const why = workspaceFilesProblem(files, input.cwd);
    if (why) return err(new NoemaError('input.invalid', why, { params: { path: '/files' } }));
    if (!d.runner || !d.tickets) return err(noRunner());
    const owner = ownerKey(person);
    const overTicket = await limited(d.ticketLimiter, `workspace_ticket:${person}`);
    if (overTicket) return err(overTicket);
    let reused = false;
    let state: WorkspaceState;
    if (input.workspaceId) {
      // Reconnect: this workspace only, and only while it is the person's and open (else workspace.closed)
      const st = await d.runner.state(input.workspaceId, owner);
      if (!st.ok) return st;
      if (st.value.status === 'closed' || st.value.activity !== input.activityId)
        return err(
          new NoemaError('workspace.closed', 'This workspace has closed and its files are gone. Start a new one.', {
            params: { why: st.value.end ?? 'closed' },
          }),
        );
      state = st.value;
      reused = true;
    } else {
      const overOpen = await limited(d.openLimiter, `workspace_open:${person}`);
      if (overOpen) return err(overOpen);
      const before = d.now();
      const r = await d.runner.open({
        owner,
        activity: input.activityId,
        image: input.image ?? 'workspace',
        ...(input.files ? { files } : {}),
        ...(input.cwd !== undefined ? { cwd: input.cwd } : {}),
      });
      if (!r.ok) return r;
      state = r.value;
      reused = state.startedAt < before;
    }
    const t = d.tickets.issue({ owner, workspace: state.id });
    const ev = event(
      person,
      'noema.code.WorkspaceOpened.v1',
      { workspaceId: state.id, activityId: input.activityId, image: state.image, reused },
      ctx.correlationId,
    );
    await d.transact(person, tx => tx.outbox.append([ev]));
    return ok({
      data: {
        workspace: state,
        reused,
        ticket: t.ticket,
        path: `${TERMINAL_PATH}?ticket=${encodeURIComponent(t.ticket)}`,
        expiresAt: t.expiresAt,
      },
      events: [ev.id],
    });
  });

  bus.handle('code.close_workspace', async (input: { readonly workspaceId: string }, ctx) => {
    const person = ctx.principal.id;
    if (!d.runner) return err(noRunner());
    const r = await d.runner.close(input.workspaceId, ownerKey(person));
    if (!r.ok) return r;
    const ev = event(person, 'noema.code.WorkspaceClosed.v1', { workspaceId: input.workspaceId }, ctx.correlationId);
    await d.transact(person, tx => tx.outbox.append([ev]));
    return ok({ data: { closed: true }, events: [ev.id] });
  });
}
