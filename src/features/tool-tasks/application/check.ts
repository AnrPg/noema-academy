/**
 * learn.check_tool_task on the server (docs/adr/057, docs/TOOL_TASKS.md §7): a tool task checked in the learner's own account.
 *
 *  1. The task's tool must be one of the deployment's, in an environment observed through our API (a real or free account;
 *     LocalStack is observed on the device and refused here), and the assertions must be valid for it (the shared engine's
 *     rules): no code of the learner or the author runs, the assertions are data.
 *  2. The learner's key comes in the call's context (CallContext.toolCredential, the HTTP header Noema-Tool-Credential), never in
 *     the input: the bus keeps no copy with the idempotency receipt, and nothing here stores or logs it. It is used for one
 *     observation and dropped with the call.
 *  3. The adapter observes only the parts of the snapshot the assertions' paths name (review T7), within the deadline; the
 *     engine grades; the snapshot itself is not kept, only its hash goes in the answer's provenance.
 *  4. One event, ToolTaskChecked (ids and counts only, and where the checks came from), in the caller's unit of work; an
 *     institution's task (tenantId) also gets an entry in that tenant's audit log, failed checks too (the reason code only).
 *  A repeated Idempotency-Key answers the first receipt (the operation bus), so a retried check does not observe again; the
 *  receipt keeps ok and found per assertion, never `got` (replayData, marked receipt.reduced: review T28).
 *  Each person has a rate of their own for this operation (`limiter`, 30 a minute in api.ts) and at most two at a time.
 *
 *  Where the checks come from (docs/adr/057 "Assertions from the published pack", review T3): the server grades with the
 *  published pack's checks, pass and queries, never with the device's list, whenever the grade can count for someone else —
 *  an institution's task (tenantId, which writes the tenant's audit log) or a task that names its pack (publisher and
 *  subject). Such a check whose pack, or task in it, cannot be read is REFUSED (input.constraint, rule tool.published, with
 *  params.reason unnamed · no-source · unreadable · no-task · other-tool, never retryable: review U5), never graded with the
 *  device's list; only a store that is down for now answers dependency.unavailable, retryable. A published grade answers
 *  `pack` {sha256, version?, differs}: differs when the device's copy (packVersion, or its list of checks without labels) is
 *  not the published one, so the device can ask the learner to update the course (review U6). Only a learner's own unpublished or local pack is graded with the list the device sends: the
 *  answer and the event say `assertionsFrom: "device"`, a grade that proves nothing to anyone but the learner, and it never
 *  reaches a tenant's audit log. With the published checks, hintsUsed is clamped to the hints the task has.
 *  A link test (`probe`, docs/TOOL_TASKS.md §16) observes only the part its one assertion names and emits no event and no
 *  audit entry (review T19). At most TOOL_LIM.patterns "matches" per task, and all the patterns of one check share one step
 *  budget and PATTERN_LIM.checkMs of the clock (review U2).
 *  A tool whose hosts differ per learner (Databricks, Foundry) needs `host`, one of the tool's own (hostProblem); the
 *  server's fetch also refuses a name that resolves to a private address (src/adapters/tool-http/pinned-fetch.ts).
 *
 *  The learner's own computer (environment companion, docs/adr/083 and 084: fusion@1, blender@1): the server never reaches
 *  that computer. The device asks learn.tool_nonce for a single-use nonce of this person and activity, the Companion's probe
 *  prints it, and the device sends the probe's line (probeLine) with it. Only a published task is graded here (a local or own
 *  pack is graded on the device); the nonce is taken once, the line is parsed by the tool's adapter with the same parser as
 *  on the device (a line of another nonce, cut or over its cap is refused, workspace.probe, never graded), the published
 *  checks grade it, and the answer, the event and an institution's audit entry say observedOn "learner-device". The learner
 *  controls that computer, so the line can be forged: the accepted risk of LocalStack's (O7 of the phase 6 plan).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { sha256Hex } from '../../../kernel/bytes.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  assertionListProblem,
  assertionProblems,
  hostProblem,
  jsonEqual,
  parsePath,
  type Assertion,
  type Json,
  type ToolEnvironment,
} from '../../../contracts/tool-task.ts';
import {
  WORKSPACE_IMAGES,
  WORKSPACE_LIM,
  WORKSPACE_PATH_RE,
  savedTargetOf,
  ownerKey,
  probeMsOf,
  type ProbeTargets,
} from '../../../contracts/workspaces.ts';
import { queryProblems, type ToolQuery } from '../../../contracts/tool-sql.ts';
import { LOCAL_PROBES } from '../../../contracts/companion.ts';
import type { RateLimiter } from '../../../ports/rate-limit.ts';
import type { TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { ToolRegistry, ToolTaskSource } from '../../../ports/tool.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import { record } from '../../compliance/application/audit.ts';
import type { ToolNonces } from './nonce.ts';

export interface ToolCheckDeps {
  readonly tools: ToolRegistry;
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** a signal that stops one observation in time (composition: AbortSignal.timeout(25 s), under the operation's 30 s) */
  readonly deadline?: () => AbortSignal;
  /** how long one observation may take, in ms (the same 25 s): the adapters share it out between their parts and queries */
  readonly deadlineMs?: number;
  /** the published packs, where the deployment can read them (NOEMA_PACKS_URL); none: only a local pack can be checked */
  readonly published?: ToolTaskSource;
  /** the calls one person may make of this operation (review T29); none: only the API's global limit */
  readonly limiter?: RateLimiter;
  /** how many checks of one person may run at once (default 2) */
  readonly concurrent?: number;
  /** a person's workspace owner key, the same as code.open_workspace's (api.ts: keyed with NOEMA_RUNNER_SECRET, review R15) */
  readonly ownerKey?: (personId: string) => string;
  /** a signal that stops a workspace tool's observation (phase 5: its probes' own time, workspaceCheckMs; default
      AbortSignal.timeout) */
  readonly workspaceDeadline?: (ms: number) => AbortSignal;
  /** the nonces of checks on the learner's own computer (learn.tool_nonce); none: such a check cannot be graded here */
  readonly nonces?: ToolNonces;
}

/** how long the observation of a workspace tool may take (phase 5, docs/adr/072): the longest probe of the images it may
    open (Blender's 30 s; the common probe's 10 s) and 10 s for the runner and the network, never less than `floor` */
export function workspaceCheckMs(desc: { readonly images?: readonly string[]; readonly desktop?: boolean }, floor = 0): number {
  const images = desc.images?.length
    ? desc.images.map(i => WORKSPACE_IMAGES[i])
    : Object.values(WORKSPACE_IMAGES).filter(i => (i.kind === 'desktop') === !!desc.desktop && !i.probe);
  return Math.max(floor, Math.max(...images.map(probeMsOf)) + 10_000);
}

interface CheckInput {
  readonly activityId: string;
  readonly subject?: string;
  readonly tenantId?: string;
  readonly tool: string;
  readonly environment: ToolEnvironment;
  readonly region?: string;
  readonly host?: string;
  readonly scope?: string;
  readonly queries?: readonly ToolQuery[];
  readonly publisher?: string;
  readonly packVersion?: string;
  readonly assertions: readonly Assertion[];
  readonly hintsUsed: number;
  readonly pass?: number;
  readonly probe?: boolean;
  /** environment companion: the probe's line from the learner's computer, and the nonce learn.tool_nonce issued */
  readonly probeLine?: string;
  readonly nonce?: string;
}

/** the top-level keys of the snapshot the assertions read (what the adapter observes) */
export const partsOf = (assertions: readonly Assertion[]): string[] => {
  const out = new Set<string>();
  for (const a of assertions) {
    const p = parsePath(a.path);
    if (p.ok && p.path[0]) out.add(p.path[0].key);
  }
  return [...out].sort();
};

/** the files whose sha256 the assertions read (files[path=…].sha256): a desktop's probe hashes them before the others, so
    which files get a hash never depends on the folder's order (review P11) */
export const hashedPathsOf = (assertions: readonly Assertion[]): string[] => {
  const out = new Set<string>();
  for (const a of assertions) {
    const p = parsePath(a.path);
    if (!p.ok || p.path[0]?.key !== 'files' || p.path[p.path.length - 1]?.key !== 'sha256') continue;
    for (const f of p.path[0].filters) if (f.kind === 'where' && f.key === 'path' && f.value) out.add(f.value);
  }
  return [...out].sort().slice(0, WORKSPACE_LIM.hashFirst);
};

/** what a nonce is bound to beside the person: the pack and the activity (review C12), so a nonce taken for one course's
    task is refused for another's of the same id */
const nonceScope = (i: { readonly activityId: string; readonly publisher?: string; readonly subject?: string }): string =>
  `${i.publisher ?? ''}|${i.subject ?? ''}|${i.activityId}`;

const constraint = (rule: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule } });

/** why a check that needs its published pack is refused (rule tool.published, params.reason; review U5): never retryable,
    so the device says what to do (update the course, ask its author) instead of "Try again" */
export type UnpublishedReason = 'unnamed' | 'no-source' | 'unreadable' | 'no-task' | 'other-tool';
const unpublished = (reason: UnpublishedReason, message: string): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule: 'tool.published', reason } });

/** an assertion as it grades: without its label, which a translated copy of the pack words differently */
const graded = (as: readonly Assertion[]): Json =>
  as.map(a => {
    const c: { -readonly [K in keyof Assertion]?: Assertion[K] } = { ...a };
    delete c.label;
    return c;
  });

export function handleToolTaskOperations(bus: OperationBus, d: ToolCheckDeps): void {
  const running = new Map<string, number>();
  const most = Math.max(1, d.concurrent ?? 2);
  bus.handle(
    'learn.tool_nonce',
    async (input: { readonly activityId: string; readonly publisher?: string; readonly subject?: string }, ctx) => {
      const person = ctx.principal.id;
      if (d.limiter) {
        const r = await d.limiter.take(`tool_nonce:${person}`);
        if (!r.allowed)
          return err(
            new NoemaError('rate.limited', `too many checks: try again in ${String(r.resetSec)} s`, {
              retryable: true,
              params: { retryAfterMs: r.resetSec * 1000 },
            }),
          );
      }
      if (!d.nonces) return err(new NoemaError('dependency.unavailable', 'this server cannot grade checks on the learner’s computer'));
      return ok({ data: d.nonces.issue(person, nonceScope(input)) });
    },
  );

  bus.handle('learn.check_tool_task', async (input: CheckInput, ctx) => {
    const person = ctx.principal.id;
    if (d.limiter) {
      const r = await d.limiter.take(`tool_check:${person}`);
      if (!r.allowed)
        return err(
          new NoemaError('rate.limited', `too many tool checks: try again in ${String(r.resetSec)} s`, {
            retryable: true,
            params: { retryAfterMs: r.resetSec * 1000 },
          }),
        );
    }
    if ((running.get(person) ?? 0) >= most)
      return err(
        new NoemaError('rate.limited', 'a check of yours is still running: wait for it', {
          retryable: true,
          params: { retryAfterMs: 5000 },
        }),
      );
    running.set(person, (running.get(person) ?? 0) + 1);
    try {
      return await check(input, ctx);
    } finally {
      const n = (running.get(person) ?? 1) - 1;
      if (n > 0) running.set(person, n);
      else running.delete(person);
    }
  });

  async function check(input: CheckInput, ctx: Parameters<Parameters<OperationBus['handle']>[1]>[1]) {
    const person = ctx.principal.id;
    const tool = d.tools.get(input.tool);
    if (!tool) return err(new NoemaError('plugin.unknown', `no tool ${input.tool} here`, { params: { tool: input.tool } }));
    const desc = tool.describe();
    const env = desc.environments.find(e => e.id === input.environment);
    // the learner's own computer: only a published task's line is graded here (a local pack's on the device)
    const local = env?.where === 'companion';
    if (!env || (env.where !== 'api' && !(local && (input.tenantId || input.publisher))))
      return err(constraint('tool.where', `${input.tool} in ${input.environment} is checked on the learner’s device`));
    if (local) {
      const lp = LOCAL_PROBES[desc.id];
      if (input.probe)
        return err(new NoemaError('input.invalid', 'a link test is not for a program on the computer', { params: { path: '/probe' } }));
      if (input.probeLine === undefined || input.nonce === undefined)
        return err(
          new NoemaError('input.invalid', 'a check on the learner’s computer sends the probe’s line and its nonce', {
            params: { path: input.probeLine === undefined ? '/probeLine' : '/nonce' },
          }),
        );
      // in bytes, as the Companion caps it (review C25), not in UTF-16 units
      if (!lp || new TextEncoder().encode(input.probeLine).length > lp.bytes)
        return err(new NoemaError('input.invalid', 'the probe’s line is over its cap', { params: { path: '/probeLine' } }));
    } else if (input.probeLine !== undefined || input.nonce !== undefined)
      return err(
        new NoemaError('input.invalid', 'a probe line is for a check on the learner’s computer (environment companion)', {
          params: { path: '/probeLine' },
        }),
      );
    if (input.publisher !== undefined && input.subject === undefined)
      return err(new NoemaError('input.invalid', 'publisher needs subject: the pack is named by both', { params: { path: '/subject' } }));
    // a link test proves the key works: nothing is graded for anyone, so it names no task of a pack or an institution
    if (input.probe && (input.tenantId || input.publisher))
      return err(new NoemaError('input.invalid', 'a link test names no institution and no pack', { params: { path: '/probe' } }));

    // the checks: the published pack's whenever the grade can count for someone else; the device's for a local pack only
    const needsPublished = Boolean(input.tenantId || input.publisher);
    let assertions = input.assertions;
    let pass = input.pass;
    let queries = input.queries;
    let hintsUsed = input.hintsUsed;
    // what a workspace image's probe reads: the PUBLISHED task's targets only (phase 5), never the device's
    let probeTargets: ProbeTargets | undefined;
    let savedTarget: string | undefined;
    // what Blender's probe read on the learner's computer (the published task's local.probe)
    let localTargets: ProbeTargets | undefined;
    let localSaved: string | undefined;
    let from: 'published' | 'device' = 'device';
    let pack: { readonly sha256: string; readonly version?: string; readonly differs: boolean } | null = null;
    const audit = async (outcome: 'ok' | 'failed', reasons: readonly string[]): Promise<void> => {
      if (!input.tenantId || input.probe) return;
      const tenantId = input.tenantId;
      await d.transact(person, tx =>
        record(tx, ctx, d.now(), { tenantId, action: 'learn.check_tool_task', target: input.activityId, outcome, reasons }),
      );
    };
    if (needsPublished) {
      const refused = async (e: NoemaError) => {
        await audit('failed', [e.code === 'input.constraint' ? 'tool.unpublished' : e.code]);
        return err(e);
      };
      if (!input.publisher || !input.subject)
        return refused(
          unpublished('unnamed', 'an institution’s task is graded with its published pack’s checks: name the pack (publisher and subject)'),
        );
      if (!d.published) return refused(unpublished('no-source', 'this server cannot read published packs, so it cannot grade this task'));
      const found = await d.published.find({ publisher: input.publisher, subject: input.subject, activityId: input.activityId });
      // a store that is down for now stays retryable; a pack it cannot read (too large, not JSON, refused) is not
      if (!found.ok)
        return refused(
          found.error.retryable ? found.error : unpublished('unreadable', `the published pack cannot be read: ${found.error.message}`),
        );
      if (!found.value)
        return refused(
          unpublished(
            'no-task',
            `no published task ${input.activityId} in that pack: its checks are taken from the published pack, never from the device`,
          ),
        );
      if (found.value.tool !== input.tool)
        return refused(unpublished('other-tool', `the published task ${input.activityId} is for ${found.value.tool}`));
      // only where its author lets the learner work (its environments; none listed: the tool's default), for every
      // environment: a task its author has observed by our runner is never graded from a line of the learner's computer
      // (phase 6 review 1, C2)
      const offered = found.value.environments ?? (desc.environments[0] ? [desc.environments[0].id] : []);
      if (!offered.includes(input.environment)) {
        const e = new NoemaError('input.constraint', `the published task ${input.activityId} is not done in ${input.environment}`, {
          params: { rule: 'tool.where', reason: 'not-offered' },
        });
        await audit('failed', ['tool.where']);
        return err(e);
      }
      // the device's copy of the course and the published pack can drift apart (review U6): say so, so the device can tell
      // the learner to update the course (its steps, labels and "want" come from its copy)
      const differs =
        (input.packVersion !== undefined && input.packVersion !== (found.value.packVersion ?? '')) ||
        !jsonEqual(graded(input.assertions), graded(found.value.assertions));
      pack = { sha256: found.value.packSha256, ...(found.value.packVersion ? { version: found.value.packVersion } : {}), differs };
      assertions = found.value.assertions;
      pass = found.value.pass;
      queries = found.value.queries;
      if (found.value.hints !== undefined) hintsUsed = Math.min(hintsUsed, found.value.hints);
      probeTargets = found.value.workspace?.probe;
      savedTarget = found.value.workspace ? savedTargetOf(found.value.workspace) : undefined;
      localTargets = found.value.local?.probe;
      localSaved = found.value.local ? savedTargetOf(found.value.local) : undefined;
      from = 'published';
    }
    if (!assertions.length) return err(new NoemaError('input.invalid', 'the task has no checks', { params: { path: '/assertions' } }));
    // at most TOOL_LIM.patterns "matches" (review U2): the device's list, and the published one
    const listWhy = assertionListProblem(assertions);
    if (listWhy) return err(new NoemaError('input.invalid', `assertions: ${listWhy}`, { params: { path: '/assertions' } }));
    if (desc.learnerHost) {
      const why = hostProblem(input.host, desc.apiHosts);
      if (why) return err(new NoemaError('input.invalid', `host: ${why}`, { params: { path: '/host', rule: 'tool.host' } }));
    }
    if (desc.workspace && !local && input.scope === undefined)
      return err(new NoemaError('input.invalid', `${input.tool} needs the workspace to look in (scope)`, { params: { path: '/scope' } }));
    if (input.scope !== undefined && !(desc.scopePattern && new RegExp(desc.scopePattern).test(input.scope)))
      return err(new NoemaError('input.invalid', `${input.tool} takes no such scope`, { params: { path: '/scope' } }));
    const qwhy = queryProblems(queries, desc.queries);
    if (qwhy.length)
      return err(new NoemaError('input.invalid', `queries: ${qwhy[0] ?? ''}`, { params: { path: '/queries', rule: 'tool.sql' } }));
    for (const [i, a] of assertions.entries()) {
      const why = assertionProblems(a, desc.observes, desc.paths);
      if (why.length)
        return err(
          new NoemaError('input.invalid', `assertions[${String(i)}]: ${why[0] ?? ''}`, { params: { path: `/assertions/${String(i)}` } }),
        );
    }
    if (input.probe && assertions.length !== 1)
      return err(new NoemaError('input.invalid', 'a link test has one assertion', { params: { path: '/assertions' } }));
    const credential = ctx.toolCredential;
    if (env.credential && !credential) return err(new NoemaError('tool.credential_missing', 'the call carries no key for the tool'));
    if (local) {
      // the nonce this server issued for this person and activity, taken once (a used or forged one: tool.nonce)
      if (!d.nonces) return err(new NoemaError('dependency.unavailable', 'this server cannot grade checks on the learner’s computer'));
      const took = d.nonces.take(input.nonce ?? '', person, nonceScope(input));
      if (!took.ok) {
        await audit('failed', [took.error.code === 'input.constraint' ? 'tool.nonce' : took.error.code]);
        return took;
      }
    }

    // a workspace tool's probes have a time of their own (Blender's reads saved .blend files: 40 s in all)
    const wsMs = desc.workspace && !local ? workspaceCheckMs(desc, d.deadlineMs ?? 0) : 0;
    const signal = wsMs ? (d.workspaceDeadline ?? ((ms: number) => AbortSignal.timeout(ms)))(wsMs) : d.deadline?.();
    const deadlineMs = wsMs || d.deadlineMs;
    const parts = partsOf(assertions);
    const hashFirst =
      desc.workspace && !local ? hashedPathsOf(assertions).filter(p => WORKSPACE_PATH_RE.test(p) && !p.startsWith('-')) : [];
    const seen = await tool.observe({
      environment: input.environment,
      // the learner's computer: the device's line, parsed with the nonce taken above; the published task's targets name
      // the saved file
      ...(local ? { line: input.probeLine ?? '', nonce: input.nonce ?? '' } : {}),
      ...(local && localTargets ? { probe: localTargets, ...(localSaved ? { savedTarget: localSaved } : {}) } : {}),
      ...(input.region ? { region: input.region } : {}),
      ...(input.host ? { host: input.host } : {}),
      ...(input.scope ? { scope: input.scope } : {}),
      // a terminal workspace (terminal@1) must be the asker's own: the runner refuses another's as closed
      ...(desc.workspace && !local ? { owner: (d.ownerKey ?? ownerKey)(person) } : {}),
      ...(desc.workspace && !local && probeTargets ? { probe: probeTargets } : {}),
      ...(desc.workspace && !local && probeTargets && savedTarget ? { savedTarget } : {}),
      ...(hashFirst.length ? { hashFirst } : {}),
      ...(queries?.length && parts.includes('sql') ? { queries } : {}),
      ...(credential ? { credential } : {}),
      ...(signal ? { signal } : {}),
      parts,
      ...(deadlineMs ? { until: d.now() + deadlineMs } : {}),
    });
    if (!seen.ok) {
      const e = signal?.aborted
        ? new NoemaError('dependency.timeout', `${input.tool} did not answer in time`, { retryable: true })
        : seen.error;
      await audit('failed', [e.code]);
      return err(e);
    }
    // the clock bounds the time all the patterns of the check share on this event loop (review U2)
    const checked = tool.check(assertions, seen.value, { hintsUsed, now: d.now, ...(pass !== undefined ? { pass } : {}) });
    if (!checked.ok) return checked;
    const report = checked.value;
    const answer = {
      score: report.score,
      passed: report.passed,
      detail: report.detail,
      results: report.results,
      observedAt: new Date(seen.value.at).toISOString(),
      ...(seen.value.partial ? { partial: seen.value.partial } : {}),
      // the snapshot was taken on the learner's own computer, by the Companion (institutions see it in the gradebook)
      ...(local ? { observedOn: 'learner-device' as const } : {}),
      assertionsFrom: from,
      ...(pack ? { pack } : {}),
      // a program's task: which saved file was read, and when it was saved (Q2 A of phase 5)
      ...(seen.value.saved ? { saved: seen.value.saved } : {}),
    };
    const provenance = {
      snapshot: sha256Hex(JSON.stringify(seen.value.data)),
      tool: `${desc.id} ${input.environment}`,
      assertions: from,
      ...(local ? { observedOn: 'learner-device' } : {}),
      ...(pack ? { pack: pack.sha256 } : {}),
    };
    // a link test: no event for the learning analytics, no audit entry
    // a replay of this key answers ok and found per assertion, never `got` (what was read from the learner's account): the
    // receipt the bus keeps holds this reduced copy only (review T28)
    const replayData = {
      ...answer,
      results: answer.results.map(r => {
        const c = { ...r };
        delete c.got;
        return c;
      }),
    };
    if (input.probe) return ok({ data: { ...answer, probe: true }, noop: true, provenance, replayData: { ...replayData, probe: true } });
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
        assertionsFrom: from,
        ...(local ? { observedOn: 'learner-device' } : {}),
      },
    };
    await d.transact(person, async tx => {
      await tx.outbox.append([ev]);
      // only a published grade reaches here with a tenant (needsPublished above): never a device grade
      if (input.tenantId && from === 'published')
        await record(tx, ctx, d.now(), {
          tenantId: input.tenantId,
          action: 'learn.check_tool_task',
          target: input.activityId,
          outcome: 'ok',
          reasons: [report.passed ? 'passed' : 'not_passed', ...(local ? ['learner-device'] : [])],
        });
    });
    return ok({ data: answer, events: [ev.id], provenance, replayData });
  }
}
