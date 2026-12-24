/**
 * learn.check_tool_task on the server (docs/adr/057, docs/TOOL_TASKS.md §7): a tool task checked in the learner's own account.
 *
 *  1. The task's tool must be one of the deployment's, in an environment observed through our API (a real or free account;
 *     LocalStack is observed on the device and refused here), and the assertions must be valid for it (the shared engine's
 *     rules): no code of the learner or the author runs, the assertions are data.
 *  2. The learner's key comes in the call's context (CallContext.toolCredential, the HTTP header Noema-Tool-Credential), never in
 *     the input: the bus keeps no copy with the idempotency receipt, and nothing here stores or logs it. It is used for one
 *     observation and dropped with the call.
 *  3. The adapter observes; the engine grades; the snapshot itself is not kept, only its hash goes in the answer's provenance.
 *  4. One event, ToolTaskChecked (ids and counts only), in the caller's unit of work; an institution's task (tenantId) also gets an
 *     entry in that tenant's audit log, failed checks too (the reason code only).
 *  A repeated Idempotency-Key answers the first receipt (the operation bus), so a retried check does not observe again.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { sha256Hex } from '../../../kernel/bytes.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { assertionProblems, type Assertion, type ToolEnvironment } from '../../../contracts/tool-task.ts';
import type { TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { ToolRegistry } from '../../../ports/tool.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import { record } from '../../compliance/application/audit.ts';

export interface ToolCheckDeps {
  readonly tools: ToolRegistry;
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** a signal that stops one observation in time (composition: AbortSignal.timeout(25 s), under the operation's 30 s) */
  readonly deadline?: () => AbortSignal;
}

interface CheckInput {
  readonly activityId: string;
  readonly subject?: string;
  readonly tenantId?: string;
  readonly tool: string;
  readonly environment: ToolEnvironment;
  readonly region?: string;
  readonly assertions: readonly Assertion[];
  readonly hintsUsed: number;
  readonly pass?: number;
}

export function handleToolTaskOperations(bus: OperationBus, d: ToolCheckDeps): void {
  bus.handle('learn.check_tool_task', async (input: CheckInput, ctx) => {
    const person = ctx.principal.id;
    const tool = d.tools.get(input.tool);
    if (!tool) return err(new NoemaError('plugin.unknown', `no tool ${input.tool} here`, { params: { tool: input.tool } }));
    const desc = tool.describe();
    const env = desc.environments.find(e => e.id === input.environment);
    if (env?.where !== 'api')
      return err(
        new NoemaError('input.constraint', `${input.tool} in ${input.environment} is checked on the learner’s device`, {
          params: { rule: 'tool.where' },
        }),
      );
    for (const [i, a] of input.assertions.entries()) {
      const why = assertionProblems(a, desc.observes);
      if (why.length)
        return err(
          new NoemaError('input.invalid', `assertions[${String(i)}]: ${why[0] ?? ''}`, { params: { path: `/assertions/${String(i)}` } }),
        );
    }
    const credential = ctx.toolCredential;
    if (env.credential && !credential) return err(new NoemaError('tool.credential_missing', 'the call carries no key for the tool'));

    const audit = async (outcome: 'ok' | 'failed', reasons: readonly string[]): Promise<void> => {
      if (!input.tenantId) return;
      const tenantId = input.tenantId;
      await d.transact(person, tx =>
        record(tx, ctx, d.now(), { tenantId, action: 'learn.check_tool_task', target: input.activityId, outcome, reasons }),
      );
    };

    const signal = d.deadline?.();
    const seen = await tool.observe({
      environment: input.environment,
      ...(input.region ? { region: input.region } : {}),
      ...(credential ? { credential } : {}),
      ...(signal ? { signal } : {}),
    });
    if (!seen.ok) {
      const e = signal?.aborted
        ? new NoemaError('dependency.timeout', `${input.tool} did not answer in time`, { retryable: true })
        : seen.error;
      await audit('failed', [e.code]);
      return err(e);
    }
    const graded = tool.check(input.assertions, seen.value, {
      hintsUsed: input.hintsUsed,
      ...(input.pass !== undefined ? { pass: input.pass } : {}),
    });
    if (!graded.ok) return graded;
    const report = graded.value;
    const held = report.results.filter(r => r.ok).length;
    const ev: CloudEvent = {
      specversion: '1.0',
      id: d.newId(),
      source: '/noema/learn',
      type: 'noema.learn.ToolTaskChecked.v1',
      subject: person,
      time: new Date(d.now()).toISOString(),
      datacontenttype: 'application/json',
      ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
      data: {
        activityId: input.activityId,
        tool: input.tool,
        environment: input.environment,
        passed: report.passed,
        score: report.score,
        held,
        total: report.results.length,
      },
    };
    await d.transact(person, async tx => {
      await tx.outbox.append([ev]);
      if (input.tenantId)
        await record(tx, ctx, d.now(), {
          tenantId: input.tenantId,
          action: 'learn.check_tool_task',
          target: input.activityId,
          outcome: 'ok',
          reasons: [report.passed ? 'passed' : 'not_passed'],
        });
    });
    return ok({
      data: {
        score: report.score,
        passed: report.passed,
        detail: report.detail,
        results: report.results,
        observedAt: new Date(seen.value.at).toISOString(),
        ...(seen.value.partial ? { partial: seen.value.partial } : {}),
      },
      events: [ev.id],
      provenance: { snapshot: sha256Hex(JSON.stringify(seen.value.data)), tool: `${desc.id} ${input.environment}` },
    });
  });
}
