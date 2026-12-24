/**
 * Retention, erasure and export on the operation bus and in the worker (plan M2-RET, docs/adr/023; GDPR art. 5(1)(e),
 * 15, 17, 20).
 *
 *  · audit.get_retention / audit.set_retention: the tenant's periods (any member reads, a manager sets, within the range
 *    of src/contracts/retention.ts).
 *  · audit.request_erasure: who may is src/features/compliance/domain/retention.ts; the request and ErasureRequested
 *    commit together. The saga (`erasureSaga`, a worker subscriber) then runs one step per context, each in its own
 *    unit of work and done once, so a saga cut off half way resumes where it stopped; the last commits the receipt,
 *    the audit entry and ErasureCompleted together.
 *  · audit.request_export: a job whose result is the export document, read under row-level security as the person who
 *    asked.
 *  · `sweepRetention`: the hourly sweep of what is older than its period.
 * Every refusal is audited, and someone outside the tenant learns nothing (state.not_found). Events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  ERASURE_CONTEXTS,
  EXPORT_FORMAT,
  RETENTION_CATEGORIES,
  type ErasureRequest,
  type ErasureStep,
} from '../../../contracts/retention.ts';
import type { PlatformUnitOfWork } from '../../../ports/jobs.ts';
import type { PedagogyUnitOfWork } from '../../../ports/pedagogy.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { mayErase, mayExport, periodProblem, type ErasureAnswer, type ErasureFacts } from '../domain/retention.ts';
import { audited, check } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import type { EventHandler, Subscriber } from '../../platform/application/dispatch.ts';
import type { JobHandler } from '../../platform/application/jobs.ts';

export interface RetentionDeps {
  readonly transact: TenancyUnitOfWork;
  /** the job store and the outbox, for audit.request_export */
  readonly platform: PlatformUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const day = (t: number): string => iso(t).slice(0, 10);
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

const cloudEvent = (
  newId: () => string,
  at: number,
  type: string,
  subject: string,
  tenant: string,
  data: unknown,
  correlationId?: string,
): CloudEvent => ({
  specversion: '1.0',
  id: newId(),
  source: '/noema/audit',
  type,
  subject,
  time: iso(at),
  datacontenttype: 'application/json',
  tenantid: tenant,
  ...(correlationId ? { correlationid: correlationId } : {}),
  data,
});

async function factsOf(tx: TenancyTx, tenantId: string, subjectId: string, now: number): Promise<ErasureFacts> {
  const [tenant, membership] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
  const [relations, underAge] = tenant
    ? await Promise.all([tx.access.relations(tenantId), tx.consent.underAge(tenantId, subjectId)])
    : [[], null];
  return { tenant, membership, relations, underAge, today: day(now) };
}

async function refuse(
  tx: TenancyTx,
  ctx: CallContext,
  now: number,
  tenantId: string,
  action: string,
  subjectId: string,
  a: ErasureAnswer,
): Promise<Result<never>> {
  const reason = a.ok ? 'ok' : a.reason;
  await tx.audit.append(
    { tenantId, action, target: subjectId, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
    now,
  );
  return err(
    reason === 'not_member'
      ? new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } })
      : new NoemaError('auth.forbidden', `${action} refused (${reason})`, { params: { action, reason } }),
  );
}

const stepView = (s: ErasureStep): Record<string, unknown> => ({
  context: s.context,
  erased: s.erased,
  anonymised: s.anonymised,
  retained: s.retained,
  at: iso(s.at),
});
const erasureView = (r: ErasureRequest, steps: readonly ErasureStep[]): Record<string, unknown> => ({
  requestId: r.id,
  subjectId: r.subjectId,
  requestedBy: r.requestedBy,
  status: r.status,
  createdAt: iso(r.createdAt),
  ...(r.finishedAt !== null ? { finishedAt: iso(r.finishedAt) } : {}),
  steps: steps.map(stepView),
  pending: ERASURE_CONTEXTS.filter(c => !steps.some(s => s.context === c)),
});

export function handleRetentionOperations(bus: OperationBus, d: RetentionDeps): void {
  bus.handle('audit.get_retention', async (input: { tenantId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'tenant.read', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const own = await tx.retention.policies(input.tenantId);
      return ok({
        data: {
          categories: RETENTION_CATEGORIES.map(c => {
            const p = own.find(x => x.category === c.id);
            return {
              id: c.id,
              days: p?.days ?? c.defaultDays,
              defaultDays: c.defaultDays,
              minDays: c.minDays,
              maxDays: c.maxDays,
              basis: c.basis,
              ...(p ? { setBy: p.setBy, setAt: iso(p.setAt) } : {}),
            };
          }),
        },
      });
    });
  });

  bus.handle('audit.set_retention', async (input: { tenantId: string; category: string; days: number }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'retention.manage', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      const problem = periodProblem(input.category, input.days);
      if (problem) {
        await tx.audit.append(
          {
            tenantId: input.tenantId,
            action: 'audit.set_retention',
            target: null,
            outcome: 'denied',
            reasons: [problem],
            correlationId: ctx.correlationId ?? null,
          },
          now,
        );
        return err(
          new NoemaError('input.constraint', `${String(input.days)} days is not allowed for ${input.category} (${problem})`, {
            params: { rule: problem },
          }),
        );
      }
      await tx.retention.setPolicy({ tenantId: input.tenantId, category: input.category, days: input.days, setBy: person, setAt: now });
      await audited(tx, ctx, now, input.tenantId, 'audit.set_retention', null, [input.category, String(input.days)]);
      const e = cloudEvent(
        d.newId,
        now,
        'noema.platform.SettingChanged.v1',
        input.tenantId,
        input.tenantId,
        { tenantId: input.tenantId, key: `retention.${input.category}`, value: input.days },
        ctx.correlationId,
      );
      await tx.outbox.append([e]);
      return ok({ data: { id: input.category, days: input.days }, events: [e.id] });
    });
  });

  bus.handle('audit.request_erasure', async (input: { tenantId: string; subjectId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const f = await factsOf(tx, input.tenantId, input.subjectId, now);
      const a = mayErase(person, input.subjectId, f);
      if (!a.ok) return refuse(tx, ctx, now, input.tenantId, 'audit.request_erasure', input.subjectId, a);
      const r: ErasureRequest = {
        id: safeId('er_', d.newId()),
        tenantId: input.tenantId,
        subjectId: input.subjectId,
        requestedBy: person,
        status: 'requested',
        createdAt: now,
        finishedAt: null,
      };
      if (!(await tx.retention.requestErasure(r))) {
        await tx.audit.append(
          {
            tenantId: r.tenantId,
            action: 'audit.request_erasure',
            target: r.subjectId,
            outcome: 'denied',
            reasons: ['owner'],
            correlationId: ctx.correlationId ?? null,
          },
          now,
        );
        return err(
          new NoemaError('input.constraint', 'an owner of the tenant hands it over before being erased', { params: { rule: 'owner' } }),
        );
      }
      await audited(tx, ctx, now, r.tenantId, 'audit.request_erasure', r.subjectId, [a.as]);
      // the saga opens its units of work as the person who asked (row-level security, inst.erase_step)
      const e = cloudEvent(
        d.newId,
        now,
        'noema.audit.ErasureRequested.v1',
        r.id,
        r.tenantId,
        { requestId: r.id, tenantId: r.tenantId, requestedBy: r.requestedBy },
        ctx.correlationId,
      );
      await tx.outbox.append([e]);
      return ok({ data: { requestId: r.id, status: r.status }, events: [e.id] });
    });
  });

  bus.handle('audit.get_erasure', async (input: { tenantId: string; requestId: string }, ctx) => {
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const r = await tx.retention.erasure(input.requestId);
      if (!r || r.tenantId !== input.tenantId)
        return err(new NoemaError('state.not_found', `no erasure ${input.requestId}`, { params: { entity: 'erasure' } }));
      return ok({ data: erasureView(r, await tx.retention.steps(r.id)) });
    });
  });

  // an open request whose saga stopped (its message buried): the same event again; steps already done are kept (S1-13)
  bus.handle('audit.resume_erasure', async (input: { tenantId: string; requestId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const r = await tx.retention.erasure(input.requestId);
      if (!r || r.tenantId !== input.tenantId)
        return err(new NoemaError('state.not_found', `no erasure ${input.requestId}`, { params: { entity: 'erasure' } }));
      if (r.status !== 'requested' && r.status !== 'running')
        return err(new NoemaError('input.constraint', `erasure ${r.id} is ${r.status}`, { params: { rule: 'closed' } }));
      await audited(tx, ctx, now, r.tenantId, 'audit.resume_erasure', r.id, []);
      const e = cloudEvent(
        d.newId,
        now,
        'noema.audit.ErasureRequested.v1',
        r.id,
        r.tenantId,
        { requestId: r.id, tenantId: r.tenantId, requestedBy: r.requestedBy },
        ctx.correlationId,
      );
      await tx.outbox.append([e]);
      return ok({ data: { requestId: r.id, status: r.status }, events: [e.id] });
    });
  });

  bus.handle('audit.request_export', async (input: { tenantId: string; subjectId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const allowed = await d.transact(person, async tx => {
      const f = await factsOf(tx, input.tenantId, input.subjectId, now);
      const a = mayExport(person, input.subjectId, f);
      if (!a.ok) return refuse(tx, ctx, now, input.tenantId, 'audit.request_export', input.subjectId, a);
      await audited(tx, ctx, now, input.tenantId, 'audit.request_export', input.subjectId, [a.as]);
      return ok({ data: null });
    });
    if (!allowed.ok) return allowed;
    return d.platform(async tx => {
      const j = await tx.jobs.create(
        { id: safeId('job_', d.newId()), operation: 'audit.request_export', owner: person, tenant: input.tenantId, input },
        now,
      );
      const e = cloudEvent(
        d.newId,
        now,
        'noema.audit.DataExportRequested.v1',
        j.id,
        input.tenantId,
        { jobId: j.id, tenantId: input.tenantId },
        ctx.correlationId,
      );
      await tx.outbox.append([e]);
      return ok({ data: { id: j.id, state: j.state }, events: [e.id] });
    });
  });
}

/** The worker's subscriber for the erasure saga (its queue is made by cloud/sql/institutions/006_retention.sql). */
export const ERASURE_SUBSCRIBER: Subscriber = { id: 'compliance_erasure', kind: 'context', events: ['ErasureRequested'] };

/** Thrown inside the last unit of work to roll it back when the request is no longer open. */
class Closed extends Error {}

/**
 * The saga: one step per context, each done once in its own unit of work. The last context (identity) ends the
 * membership, so its step commits with the audit entry (written first, while the person who asked is still a member),
 * the closed receipt and ErasureCompleted.
 */
export function erasureSaga(d: {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}): EventHandler {
  return async e => {
    const data = e.data as { requestId?: unknown; requestedBy?: unknown } | null;
    if (!data || typeof data.requestId !== 'string' || typeof data.requestedBy !== 'string') return;
    const id = data.requestId;
    const person = data.requestedBy;
    const last = ERASURE_CONTEXTS[ERASURE_CONTEXTS.length - 1] ?? 'identity';
    for (const context of ERASURE_CONTEXTS.slice(0, -1)) {
      const r = await d.transact(person, tx => tx.retention.eraseStep(id, context, d.now()));
      // no open request of theirs (done already, gone, or the person became an owner): nothing more to do
      if (!r) return;
    }
    try {
      await d.transact(person, async tx => {
        const now = d.now();
        const r = await tx.retention.erasure(id);
        if (!r) throw new Closed();
        const entry = await tx.audit.append(
          {
            tenantId: r.tenantId,
            action: 'audit.erasure_completed',
            target: r.id,
            outcome: 'ok',
            reasons: [],
            correlationId: e.correlationid ?? null,
          },
          now,
        );
        // the person who asked holds no membership any more (demoted, removed): the fact is recorded by service:erasure
        if (!entry && !(await tx.retention.completionEntry(id, e.correlationid ?? null, now))) throw new Closed();
        if (!(await tx.retention.eraseStep(id, last, now)) || !(await tx.retention.finishErasure(id, now))) throw new Closed();
        await tx.outbox.append([
          cloudEvent(
            d.newId,
            now,
            'noema.audit.ErasureCompleted.v1',
            r.id,
            r.tenantId,
            { requestId: r.id, tenantId: r.tenantId },
            e.correlationid,
          ),
        ]);
      });
    } catch (thrown) {
      if (!(thrown instanceof Closed)) throw thrown;
    }
  };
}

/** the most proposals to the pedagogy catalogue one export carries (a person keeps at most a few open at a time) */
const EXPORTED_CORRECTIONS = 10_000;

/**
 * The export job: the document, read as the person who asked. With the pedagogy catalogue's store, the subject's own
 * proposals to the catalogue are a part too (`pedagogy_corrections`, phase-3 review S1-16): that store is the
 * platform's, not the tenant's, so it is read after the tenant's unit of work, once that unit allowed the export.
 */
export function exportJob(d: {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly catalog?: PedagogyUnitOfWork;
}): JobHandler {
  const run = async (input: { tenantId: string; subjectId: string }, ctx: { job: { owner: string } }): Promise<unknown> => {
    const doc = await tenantPart(input, ctx);
    if (!d.catalog) return doc;
    const proposals = await d.catalog(tx => tx.catalog.corrections({ by: input.subjectId, limit: EXPORTED_CORRECTIONS }));
    return { ...doc, parts: { ...doc.parts, pedagogy_corrections: proposals } };
  };
  const tenantPart = async (
    input: { tenantId: string; subjectId: string },
    ctx: { job: { owner: string } },
  ): Promise<Record<string, unknown> & { parts: Record<string, unknown> }> => {
    const person = ctx.job.owner;
    const now = d.now();
    return d.transact(person, async tx => {
      const f = await factsOf(tx, input.tenantId, input.subjectId, now);
      const a = mayExport(person, input.subjectId, f);
      if (!a.ok) throw new NoemaError('auth.forbidden', `audit.request_export refused (${a.reason})`, { params: { reason: a.reason } });
      const [consents, underAge, requests] = await Promise.all([
        tx.consent.list(input.tenantId, input.subjectId),
        tx.consent.underAge(input.tenantId, input.subjectId),
        tx.consent.requests(input.tenantId, input.subjectId),
      ]);
      // the subject's membership and every relation naming them (a guardian may not read these row by row)
      const record = await tx.retention.subjectRecord(input.tenantId, input.subjectId);
      // what every other context holds about the subject (S1-12), with the same rule of who may read it
      const parts = await tx.retention.exportParts(input.tenantId, input.subjectId);
      return {
        format: EXPORT_FORMAT,
        tenantId: input.tenantId,
        subjectId: input.subjectId,
        exportedAt: iso(now),
        exportedBy: person,
        membership: record?.membership
          ? { roles: record.membership.roles, status: record.membership.status, since: iso(record.membership.since) }
          : null,
        relations: record?.relations ?? [],
        consents: consents.map(c => ({
          id: c.id,
          purpose: c.purpose,
          textVersion: c.textVersion,
          basis: c.basis,
          givenBy: c.givenBy,
          status: c.status,
          givenAt: iso(c.givenAt),
          ...(c.withdrawnAt !== null ? { withdrawnAt: iso(c.withdrawnAt) } : {}),
        })),
        underAge: underAge ? { adultOn: underAge.adultOn, markedBy: underAge.markedBy, markedAt: iso(underAge.markedAt) } : null,
        guardianRequests: requests.map(r => ({
          id: r.id,
          guardianId: r.guardianId,
          purposes: r.purposes,
          requestedAt: iso(r.requestedAt),
        })),
        parts: parts ?? {},
      };
    });
  };
  return run;
}

/**
 * The sweep (hourly, in the worker): rows deleted per category. In batches of `batch` rows per category, each in its own
 * short unit of work, until every category has fewer left (phase-2 review S1-27); at most `maxPasses` of them.
 */
export async function sweepRetention(
  transact: TenancyUnitOfWork,
  now: number,
  worker: string,
  batch = 5000,
  maxPasses = 200,
): Promise<Readonly<Record<string, number>>> {
  const total: Record<string, number> = {};
  // the first pass runs every category; the next only those that reached the limit (R2-S1-05)
  let left: readonly string[] | undefined;
  for (let pass = 0; pass < maxPasses; pass++) {
    const only = left;
    const r = await transact(`service:${worker}`, tx => tx.retention.sweep(now, batch, only));
    for (const [k, n] of Object.entries(r)) total[k] = (total[k] ?? 0) + n;
    left = Object.entries(r)
      .filter(([, n]) => n >= batch)
      .map(([k]) => k);
    if (!left.length) break;
  }
  return total;
}
