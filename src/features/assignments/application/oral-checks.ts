/**
 * Authenticity without proctoring on the operation bus (plan S1-ASG, docs/adr/086): a short oral check of handed-in work.
 * assign.request_oral_check (a teacher flags the work, with why), assign.schedule_oral_check (when and where the talk is;
 * it may be moved), assign.record_oral_check (after the talk: notes, and the teacher's judgement with its reason),
 * assign.cancel_oral_check, assign.list_oral_checks (the open checks and their state, screen B), assign.get_oral_check
 * (screen C) and assign.get_writing_history (the facts of how the work came in: started, files, hand-ins, asked again —
 * never a score or a verdict).
 *
 *  · No camera, no voice, no recording, no AI detection: the outcome is always a person's judgement, with a reason.
 *  · Who: a teacher of the class or a manager keeps a check (whoever oversees the class reads it); the learner sees their
 *    own once the talk is scheduled — its time, length and place, never why it was asked, the notes or the judgement.
 *    Nothing goes to a family; nothing is sent to anyone by the app (the teacher tells the learner).
 *  · The tenant's switch `oral_checks` (docs/adr/016): off, these are refused (switched_off); the checks stay.
 * Every change is audited with its event (ids only); every refusal is audited.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { holds, MANAGERS } from '../../../contracts/tenancy.ts';
import {
  OPEN_ORAL_CHECK_STATES,
  WORKLOAD_LIMITS,
  type OralCheck,
  type OralCheckState,
  type OralOutcome,
} from '../../../contracts/workload.ts';
import type { Submission } from '../../../contracts/submissions.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { mayRunAssignments } from '../domain/assignment.ts';
import { cleanText, oralNext, type OralAction } from '../domain/workload.ts';
import { workloadRule } from './workload.ts';

export interface OralCheckDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
const notFound = (entity: string): NoemaError => new NoemaError('state.not_found', `no ${entity}`, { params: { entity } });
const forbidden = (action: string, reason: string): NoemaError =>
  new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } });
const stale = (revision: number): NoemaError =>
  new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });

/** What staff see of a check (screens B and C). */
const staffView = (c: OralCheck): Record<string, unknown> => ({
  id: c.id,
  tenantId: c.tenantId,
  classId: c.classId,
  assignmentId: c.assignmentId,
  submissionId: c.submissionId,
  learnerId: c.learnerId,
  state: c.state,
  reason: c.reason,
  requestedBy: c.requestedBy,
  requestedAt: iso(c.requestedAt),
  ...(c.scheduledAt !== null ? { scheduledAt: iso(c.scheduledAt) } : {}),
  ...(c.minutes !== null ? { minutes: c.minutes } : {}),
  ...(c.place !== null ? { place: c.place } : {}),
  ...(c.notes !== null ? { notes: c.notes } : {}),
  ...(c.outcome !== null ? { outcome: c.outcome } : {}),
  ...(c.outcomeReason !== null ? { outcomeReason: c.outcomeReason } : {}),
  ...(c.recordedAt !== null ? { recordedAt: iso(c.recordedAt) } : {}),
  ...(c.cancelledAt !== null ? { cancelledAt: iso(c.cancelledAt) } : {}),
  revision: c.revision,
});

/** What the learner sees of their own check: that a talk is scheduled (or held), when, how long, where. */
const learnerView = (c: OralCheck): Record<string, unknown> => ({
  id: c.id,
  tenantId: c.tenantId,
  classId: c.classId,
  assignmentId: c.assignmentId,
  learnerId: c.learnerId,
  state: c.state,
  ...(c.scheduledAt !== null ? { scheduledAt: iso(c.scheduledAt) } : {}),
  ...(c.minutes !== null ? { minutes: c.minutes } : {}),
  ...(c.place !== null ? { place: c.place } : {}),
  revision: c.revision,
});

export function handleOralCheckOperations(bus: OperationBus, d: OralCheckDeps): void {
  const event = (ctx: CallContext, type: string, c: OralCheck): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/assign',
    type,
    subject: c.id,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: c.tenantId,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data: { oralCheckId: c.id, assignmentId: c.assignmentId, classId: c.classId, tenantId: c.tenantId },
  });
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, target: string | null, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );

  /** a member (else not found), the switch on (else switched_off); a writer in an active tenant, not being erased */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write: boolean) => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
    if (!tenant || !m || m.status !== 'active' || m.personId !== ctx.principal.id)
      return { error: new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } }) } as const;
    if (!(await featureOn(tx, tenantId, 'oral_checks'))) {
      await denied(tx, ctx, tenantId, op, null, 'switched_off');
      return { error: switchedOff(op) } as const;
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, null, 'erasing');
      return {
        error: new NoemaError('input.constraint', 'your data in this tenant is being erased', { params: { rule: 'erasing' } }),
      } as const;
    }
    return { tenant, m } as const;
  };

  /** the person runs the class: a teacher of it or a manager, while the tenant is active */
  const runs = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, classId: string, target: string) => {
    const [tenant, m, standing] = await Promise.all([
      tx.tenancy.getTenant(tenantId),
      tx.tenancy.myMembership(tenantId),
      tx.classroom.standing(tenantId, classId),
    ]);
    const no = mayRunAssignments(ctx.principal.id, tenant, m, standing);
    if (no) {
      await denied(tx, ctx, tenantId, op, target, no);
      return forbidden(op, no);
    }
    return null;
  };

  bus.handle('assign.request_oral_check', async (input: { tenantId: string; submissionId: string; reason: string }, ctx) => {
    const op = 'assign.request_oral_check';
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if ('error' in g) return err(g.error);
      const s = await tx.submit.get(input.submissionId);
      if (!s || s.tenantId !== input.tenantId) return err(notFound('submission'));
      const no = await runs(tx, ctx, op, input.tenantId, s.classId, s.id);
      if (no) return err(no);
      const reason = cleanText(input.reason);
      if (!reason) return err(workloadRule('reason_empty', 'say why you ask for a talk'));
      if (s.status !== 'submitted') return err(workloadRule('not_handed_in', 'the work is not handed in yet'));
      if (
        (await tx.workload.oralChecks(input.tenantId, { classId: s.classId, states: OPEN_ORAL_CHECK_STATES })).some(
          c => c.submissionId === s.id,
        )
      )
        return err(workloadRule('oral_check_open', 'a check of this work is open already'));
      const c: OralCheck = {
        id: safeId('oc_', d.newId()),
        tenantId: s.tenantId,
        classId: s.classId,
        assignmentId: s.assignmentId,
        submissionId: s.id,
        learnerId: s.learnerId,
        state: 'flagged',
        reason,
        requestedBy: ctx.principal.id,
        requestedAt: now,
        scheduledAt: null,
        minutes: null,
        place: null,
        scheduledBy: null,
        notes: null,
        outcome: null,
        outcomeReason: null,
        recordedBy: null,
        recordedAt: null,
        cancelledBy: null,
        cancelledAt: null,
        revision: 1,
      };
      await tx.workload.addOralCheck(c);
      await audited(tx, ctx, now, c.tenantId, op, c.id, [c.classId]);
      const e = event(ctx, 'noema.assign.OralCheckRequested.v1', c);
      await tx.outbox.append([e]);
      return ok({ data: staffView(c), events: [e.id] });
    });
  });

  /** a check the person keeps, at the revision they read (when given), moved by `action` */
  const moving = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    action: OralAction,
    input: { tenantId: string; oralCheckId: string; expectedRevision?: number },
  ) => {
    const g = await gate(tx, ctx, op, input.tenantId, true);
    if ('error' in g) return { error: g.error } as const;
    const c = await tx.workload.oralCheck(input.tenantId, input.oralCheckId);
    if (!c) return { error: notFound('oral check') } as const;
    const no = await runs(tx, ctx, op, input.tenantId, c.classId, c.id);
    if (no) return { error: no } as const;
    if (input.expectedRevision !== undefined && input.expectedRevision !== c.revision) return { error: stale(c.revision) } as const;
    const next = oralNext(c.state, action);
    if (!next) return { error: workloadRule('oral_check_state', `not from ${c.state}`, { state: c.state }) } as const;
    return { check: c, next } as const;
  };

  const save = async (tx: TenancyTx, ctx: CallContext, op: string, was: OralCheck, c: OralCheck, type: string, now: number) => {
    if (!(await tx.workload.saveOralCheck(c, was.revision))) return err(stale(was.revision));
    const saved = { ...c, revision: was.revision + 1 };
    await audited(tx, ctx, now, c.tenantId, op, c.id, [c.state]);
    const e = event(ctx, type, saved);
    await tx.outbox.append([e]);
    return ok({ data: staffView(saved), events: [e.id] });
  };

  bus.handle(
    'assign.schedule_oral_check',
    async (
      input: { tenantId: string; oralCheckId: string; at: string; minutes: number; place?: string; expectedRevision?: number },
      ctx,
    ) => {
      const op = 'assign.schedule_oral_check';
      const now = d.now();
      return d.transact(ctx.principal.id, async tx => {
        const m = await moving(tx, ctx, op, 'schedule', input);
        if ('error' in m) return err(m.error);
        const at = Date.parse(input.at);
        if (!(at > now)) return err(workloadRule('talk_in_past', 'the talk is in the future'));
        if (!Number.isInteger(input.minutes) || input.minutes < WORKLOAD_LIMITS.minTalk || input.minutes > WORKLOAD_LIMITS.maxTalk)
          return err(
            workloadRule('talk_length', `a talk lasts ${String(WORKLOAD_LIMITS.minTalk)} to ${String(WORKLOAD_LIMITS.maxTalk)} minutes`),
          );
        const c: OralCheck = {
          ...m.check,
          state: m.next,
          scheduledAt: at,
          minutes: input.minutes,
          place: cleanText(input.place),
          scheduledBy: ctx.principal.id,
        };
        return save(tx, ctx, op, m.check, c, 'noema.assign.OralCheckScheduled.v1', now);
      });
    },
  );

  bus.handle(
    'assign.record_oral_check',
    async (
      input: {
        tenantId: string;
        oralCheckId: string;
        notes: string;
        outcome: OralOutcome;
        outcomeReason: string;
        expectedRevision?: number;
      },
      ctx,
    ) => {
      const op = 'assign.record_oral_check';
      const now = d.now();
      return d.transact(ctx.principal.id, async tx => {
        const m = await moving(tx, ctx, op, 'record', input);
        if ('error' in m) return err(m.error);
        if (m.check.scheduledAt !== null && now < m.check.scheduledAt)
          return err(workloadRule('talk_in_past', 'notes are kept after the talk', { state: m.check.state }));
        const notes = cleanText(input.notes);
        const why = cleanText(input.outcomeReason);
        if (!notes || !why) return err(workloadRule('reason_empty', 'write your notes and the reason for your judgement'));
        const c: OralCheck = {
          ...m.check,
          state: m.next,
          notes,
          outcome: input.outcome,
          outcomeReason: why,
          recordedBy: ctx.principal.id,
          recordedAt: now,
        };
        return save(tx, ctx, op, m.check, c, 'noema.assign.OralCheckRecorded.v1', now);
      });
    },
  );

  bus.handle('assign.cancel_oral_check', async (input: { tenantId: string; oralCheckId: string; expectedRevision?: number }, ctx) => {
    const op = 'assign.cancel_oral_check';
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const m = await moving(tx, ctx, op, 'cancel', input);
      if ('error' in m) return err(m.error);
      const c: OralCheck = { ...m.check, state: m.next, cancelledBy: ctx.principal.id, cancelledAt: now };
      return save(tx, ctx, op, m.check, c, 'noema.assign.OralCheckCancelled.v1', now);
    });
  });

  /** the view a person gets: the learner's own (not staff of its class) as the learner sees it, otherwise staff's */
  const viewFor = (person: string, c: OralCheck): Record<string, unknown> => (c.learnerId === person ? learnerView(c) : staffView(c));

  bus.handle(
    'assign.list_oral_checks',
    async (input: { tenantId: string; classId?: string; learnerId?: string; states?: OralCheckState[]; open?: boolean }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const g = await gate(tx, ctx, 'assign.list_oral_checks', input.tenantId, false);
        if ('error' in g) return err(g.error);
        const states = input.states?.length ? input.states : input.open === false ? undefined : OPEN_ORAL_CHECK_STATES;
        const list = await tx.workload.oralChecks(input.tenantId, {
          ...(input.classId !== undefined ? { classId: input.classId } : {}),
          ...(input.learnerId !== undefined ? { learnerId: input.learnerId } : {}),
          ...(states ? { states } : {}),
        });
        return ok({ data: { oralChecks: list.slice(0, 500).map(c => viewFor(ctx.principal.id, c)) } });
      }),
  );

  bus.handle('assign.get_oral_check', async (input: { tenantId: string; oralCheckId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, 'assign.get_oral_check', input.tenantId, false);
      if ('error' in g) return err(g.error);
      const c = await tx.workload.oralCheck(input.tenantId, input.oralCheckId);
      if (!c) return err(notFound('oral check'));
      return ok({ data: viewFor(ctx.principal.id, c) });
    }),
  );

  /** the facts of how a piece of work came in, in order (never a score or a verdict) */
  const history = async (tx: TenancyTx, s: Submission) => {
    const [parts, versions] = await Promise.all([tx.submit.parts(s.id), tx.submit.versions(s.id)]);
    const events: { at: number; kind: string; version: number; [k: string]: unknown }[] = [];
    events.push({ at: s.startedAt, kind: 'started', version: 1 });
    for (const p of parts) {
      events.push({ at: p.createdAt, kind: 'file_added', version: p.version, partId: p.id, partKind: p.kind, size: p.size });
      if (p.uploadedAt !== null) events.push({ at: p.uploadedAt, kind: 'file_uploaded', version: p.version, partId: p.id });
    }
    const handIn = (v: {
      version: number;
      receivedAt: number | null;
      submittedAt: number | null;
      deviceAt: number | null;
      offline: boolean;
      late: boolean;
      text: string;
      results: readonly unknown[];
    }) => {
      if (v.receivedAt === null) return;
      events.push({
        at: v.receivedAt,
        kind: 'handed_in',
        version: v.version,
        ...(v.submittedAt !== null ? { counted: iso(v.submittedAt) } : {}),
        ...(v.deviceAt !== null ? { deviceAt: iso(v.deviceAt) } : {}),
        offline: v.offline,
        late: v.late,
        characters: Array.from(v.text).length,
        items: v.results.length,
      });
    };
    for (const v of versions) {
      handIn(v);
      events.push({ at: v.reopenedAt, kind: 'asked_again', version: v.version });
    }
    if (s.status === 'submitted') handIn(s);
    events.sort((a, b) => a.at - b.at || a.version - b.version);
    return events.map(({ at, ...rest }) => ({ at: iso(at), ...rest }));
  };

  bus.handle('assign.get_writing_history', async (input: { tenantId: string; submissionId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const op = 'assign.get_writing_history';
      const g = await gate(tx, ctx, op, input.tenantId, false);
      if ('error' in g) return err(g.error);
      const s = await tx.submit.get(input.submissionId);
      if (!s || s.tenantId !== input.tenantId) return err(notFound('submission'));
      const own = s.learnerId === ctx.principal.id || (s.members ?? []).includes(ctx.principal.id);
      if (!own && !holds(g.m, MANAGERS) && !(await tx.classroom.standing(input.tenantId, s.classId)).teacher) {
        await denied(tx, ctx, input.tenantId, op, s.id, 'not_allowed');
        return err(forbidden(op, 'not_allowed'));
      }
      return ok({
        data: {
          submissionId: s.id,
          assignmentId: s.assignmentId,
          classId: s.classId,
          learnerId: s.learnerId,
          status: s.status,
          version: s.version,
          events: await history(tx, s),
        },
      });
    }),
  );
}
