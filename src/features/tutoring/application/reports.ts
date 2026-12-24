/**
 * A tutor's progress reports and calendars on the operation bus (plan T1-TUT, docs/adr/044):
 * tutor.preview_progress_report, tutor.send_progress_report, tutor.get_report and tutor.get_calendar, in the caller's
 * unit of work.
 *
 *  · A report is always previewed first: the preview works out the period's figures (lessons held, minutes,
 *    cancellings, lessons to come, what is owed) and keeps them as a draft with the tutor's message. Sending sends that
 *    draft as it is, once, to the client's learner and a paying guardian (notification tutor.report); it is refused
 *    when what the figures describe changed since the preview, so nobody is sent what the tutor did not see.
 *  · A sent report is never changed; drafts are the tutor's alone.
 *  · A calendar is an iCalendar file of the tutor's lessons, or of one client's (the tutor, the learner, a guardian, a
 *    manager), each event named by the caller's own words or the client's name.
 * Every change and refusal is audited; events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { Booking, Client, ProgressReport } from '../../../contracts/tutoring.ts';
import { MAX_REPORT_DAYS } from '../../../contracts/tutoring.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import { tell } from '../../communication/application/notify.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { mayReadTutoring, mayTutor } from '../domain/access.ts';
import { balances } from '../domain/ledger.ts';
import { calendar, reportFigures, sameFigures } from '../domain/report.ts';

export interface ReportsDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const DAY = 86_400_000;
const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

export const reportView = (r: ProgressReport): Record<string, unknown> => ({
  id: r.id,
  tenantId: r.tenantId,
  tutorId: r.tutorId,
  clientId: r.clientId,
  from: iso(r.from),
  to: iso(r.to),
  figures: r.figures,
  ...(r.message ? { message: r.message } : {}),
  status: r.status,
  ...(r.status === 'sent' ? { recipients: r.recipients } : {}),
  createdAt: iso(r.createdAt),
  ...(r.sentAt !== null ? { sentAt: iso(r.sentAt) } : {}),
});

export function handleReportOperations(bus: OperationBus, d: ReportsDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/tutor',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noClient = (id: string): NoemaError => new NoemaError('state.not_found', `no client ${id}`, { params: { entity: 'client' } });
  const noReport = (id: string): NoemaError => new NoemaError('state.not_found', `no report ${id}`, { params: { entity: 'report' } });
  const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });
  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, action: string, target: string, reason: string) =>
    tx.audit.append({ tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, now);

  /** the person as the tutor of their own client, able to write: refused and audited otherwise */
  const ownClient = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, tenantId: string, clientId: string) => {
    const person = ctx.principal.id;
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
    const no = mayTutor(person, tenant, m);
    if (no === 'not_member') return { error: noTenant() } as const;
    if (no) {
      await denied(tx, ctx, now, tenantId, action, clientId, no);
      return { error: new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } }) } as const;
    }
    const c = await tx.tutoring.client(clientId);
    if (!c || c.tenantId !== tenantId || c.tutorId !== person) return { error: noClient(clientId) } as const;
    if (!(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, now, tenantId, action, clientId, 'erasing');
      return { error: rule('erasing', 'your data in this tenant is being erased') } as const;
    }
    return { client: c } as const;
  };
  const member = async (tx: TenancyTx, tenantId: string): Promise<boolean> => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
    return mayReadTutoring(m?.personId ?? '', tenant, m);
  };
  /** the figures of a client's period as they stood at `at` */
  const figuresOf = async (tx: TenancyTx, c: Client, from: number, to: number, at: number) => {
    const [bookings, entries] = await Promise.all([tx.tutoring.bookings(c.tenantId, c.tutorId, from, to), tx.ledger.entries(c.id)]);
    return reportFigures(
      bookings.filter(b => b.clientId === c.id),
      balances(entries.filter(e => e.recordedAt <= at)),
      from,
      to,
      at,
    );
  };

  bus.handle(
    'tutor.preview_progress_report',
    async (input: { tenantId: string; clientId: string; from: string; to: string; message?: string }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const run = await ownClient(tx, ctx, now, 'tutor.preview_progress_report', input.tenantId, input.clientId);
        if ('error' in run) return err(run.error);
        const c = run.client;
        const [from, to] = [Date.parse(input.from), Date.parse(input.to)];
        if (!(to > from) || to - from > MAX_REPORT_DAYS * DAY)
          return err(rule('period', `from before to, at most ${String(MAX_REPORT_DAYS)} days`));
        const r: ProgressReport = {
          id: safeId('rp_', d.newId()),
          tenantId: c.tenantId,
          tutorId: person,
          clientId: c.id,
          learnerId: c.learnerId,
          from,
          to,
          figures: await figuresOf(tx, c, from, to, now),
          message: input.message ?? '',
          status: 'draft',
          recipients: [],
          createdAt: now,
          sentAt: null,
        };
        // the newest preview of a period replaces the tutor's earlier drafts of it (drafts never pile up)
        await tx.tutoring.dropDrafts(c.id, from, to);
        await tx.tutoring.addReport(r);
        await audited(tx, ctx, now, c.tenantId, 'tutor.preview_progress_report', r.id, [c.id]);
        const e = event(ctx, 'noema.tutor.ReportPreviewed.v1', r.id, r.tenantId, { reportId: r.id, clientId: c.id, tenantId: r.tenantId });
        await tx.outbox.append([e]);
        return ok({ data: reportView(r), events: [e.id] });
      });
    },
  );

  bus.handle('tutor.send_progress_report', async (input: { tenantId: string; reportId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const r = await tx.tutoring.report(input.reportId);
      if (!r || r.tenantId !== input.tenantId) return err(noReport(input.reportId));
      const run = await ownClient(tx, ctx, now, 'tutor.send_progress_report', r.tenantId, r.clientId);
      if ('error' in run) return err(run.error);
      const c = run.client;
      if (r.status === 'sent') return err(rule('sent', 'this report was sent already: preview a new one'));
      if (!sameFigures(r.figures, await figuresOf(tx, c, r.from, r.to, r.createdAt))) {
        await denied(tx, ctx, now, r.tenantId, 'tutor.send_progress_report', r.id, 'stale');
        return err(rule('stale', 'the lessons or the money changed since the preview: preview it again'));
      }
      const to = [c.learnerId, ...(c.payer === 'guardian' && c.guardianId !== null ? [c.guardianId] : [])];
      if (!(await tx.tutoring.sendReport(r.id, now, to))) return err(rule('sent', 'this report was sent already: preview a new one'));
      await audited(tx, ctx, now, r.tenantId, 'tutor.send_progress_report', r.id, [c.id]);
      await tell(tx, {
        tenantId: r.tenantId,
        kind: 'tutor.report',
        params: { reportId: r.id, clientId: c.id },
        source: r.id,
        by: person,
        at: now,
        to,
        newId: d.newId,
      });
      const e = event(ctx, 'noema.report.ReportSent.v1', r.id, r.tenantId, { reportId: r.id, clientId: c.id, tenantId: r.tenantId });
      await tx.outbox.append([e]);
      return ok({ data: reportView({ ...r, status: 'sent', sentAt: now, recipients: to }), events: [e.id] });
    });
  });

  bus.handle('tutor.get_report', async (input: { tenantId: string; reportId?: string; clientId?: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      if (!(await member(tx, input.tenantId))) return err(noTenant());
      if (input.reportId !== undefined) {
        const r = await tx.tutoring.report(input.reportId);
        if (!r || r.tenantId !== input.tenantId) return err(noReport(input.reportId));
        return ok({ data: { report: reportView(r) } });
      }
      if (input.clientId === undefined) return err(rule('which', 'name a report or a client'));
      const c = await tx.tutoring.client(input.clientId);
      if (!c || c.tenantId !== input.tenantId) return err(noClient(input.clientId));
      return ok({ data: { reports: (await tx.tutoring.reports(c.id)).map(reportView) } });
    }),
  );

  bus.handle(
    'tutor.get_calendar',
    async (input: { tenantId: string; clientId?: string; from?: string; to?: string; title?: string }, ctx) =>
      d.transact(ctx.principal.id, async tx => {
        const person = ctx.principal.id;
        if (!(await member(tx, input.tenantId))) return err(noTenant());
        const now = d.now();
        const from = input.from !== undefined ? Date.parse(input.from) : now - 30 * DAY;
        const to = input.to !== undefined ? Date.parse(input.to) : now + 180 * DAY;
        if (!(to > from) || to - from > MAX_REPORT_DAYS * DAY)
          return err(rule('period', `from before to, at most ${String(MAX_REPORT_DAYS)} days`));
        let bookings: readonly Booking[];
        let names: ReadonlyMap<string, string>;
        if (input.clientId !== undefined) {
          const c = await tx.tutoring.client(input.clientId);
          if (!c || c.tenantId !== input.tenantId) return err(noClient(input.clientId));
          bookings = (await tx.tutoring.bookings(c.tenantId, c.tutorId, from, to)).filter(b => b.clientId === c.id);
          names = new Map([[c.id, c.name]]);
        } else {
          // the tutor's own lessons, each named by its client
          const clients = await tx.tutoring.clients(input.tenantId, person);
          bookings = await tx.tutoring.bookings(input.tenantId, person, from, to);
          names = new Map(clients.map(c => [c.id, c.name]));
        }
        const title = (b: Booking): string => input.title ?? names.get(b.clientId) ?? b.clientId;
        return ok({ data: { events: bookings.length, ics: calendar(bookings, title, now) } });
      }),
  );
}
