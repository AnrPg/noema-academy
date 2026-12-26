/**
 * Progress reports for families on the operation bus (plan S1-GRD, docs/adr/091): grade.create_progress_report,
 * grade.list_reports, grade.get_report, grade.update_report, grade.draft_report_text, grade.review_report,
 * grade.publish_report. Behind the tenant's switch `progress_reports`.
 *
 *  · A class's teachers and the managers make a period's drafts (one per learner, the facts taken from the gradebook, the
 *    attendance and the work of the period), write the comment, hand it for review, approve it, return it and send it;
 *    whoever oversees the class reads them. Their states: draft, in review, approved, sent.
 *  · AI may draft the comment only (grade.draft_report_text, an agent's call, human oversight `review`): the report stays
 *    a draft marked as drafted by AI, which a person edits and approves; an agent never approves or sends.
 *  · Sending is a person's act: an approved report goes to its learner and the guardians who receive reports (the school's
 *    guardian links, S1-ENR; a guardian without a link receives them), each told by a notification (grades.report). Once
 *    sent it never changes; the learner and those guardians read it (as the family sees it, without the staff's marks).
 */
import { err, ok } from '../../../kernel/result.ts';
import {
  GRADES_LIMITS as GL,
  REPORT_STATUSES,
  type ProgressReport,
  type ReportStatus,
  type ReportStep,
} from '../../../contracts/grades.ts';
import type { Notification } from '../../../contracts/notify.ts';
import type { TenancyTx } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { builtinScale } from '../domain/scales.ts';
import { afterEdit, reportFacts, stepTo } from '../domain/reports.ts';
import { DAY_MS, automated, classStanding, guardianOf, iso, kit, learnersOf, notFound, safeId, stale, type GradesDeps } from './access.ts';

/** what the staff read */
export const reportView = (r: ProgressReport): Record<string, unknown> => ({
  id: r.id,
  classId: r.classId,
  learnerId: r.learnerId,
  period: { label: r.periodLabel, from: iso(r.periodFrom), to: iso(r.periodTo) },
  facts: r.facts,
  comment: r.comment,
  aiDrafted: r.aiDrafted,
  status: r.status,
  recipients: r.recipients,
  createdBy: r.createdBy,
  createdAt: iso(r.createdAt),
  updatedBy: r.updatedBy,
  updatedAt: iso(r.updatedAt),
  ...(r.approvedBy !== null && r.approvedAt !== null ? { approvedBy: r.approvedBy, approvedAt: iso(r.approvedAt) } : {}),
  ...(r.sentBy !== null && r.sentAt !== null ? { sentBy: r.sentBy, sentAt: iso(r.sentAt) } : {}),
  revision: r.revision,
});
/** what the family (the learner and their guardians) read: the report, without who wrote what or how */
export const familyView = (r: ProgressReport): Record<string, unknown> => ({
  id: r.id,
  classId: r.classId,
  learnerId: r.learnerId,
  period: { label: r.periodLabel, from: iso(r.periodFrom), to: iso(r.periodTo) },
  facts: r.facts,
  comment: r.comment,
  ...(r.sentAt !== null ? { sentAt: iso(r.sentAt) } : {}),
});

export function handleProgressReportOperations(bus: OperationBus, d: GradesDeps): void {
  const k = kit(d, '/noema/grade');
  /** a teacher of the class or a manager (write); also whoever oversees it (read) */
  const staffOf = async (tx: TenancyTx, ctx: CallContext, tenantId: string, classId: string, write: boolean) => {
    const s = await classStanding(tx, ctx.principal.id, tenantId, classId);
    if (!s) return null;
    return s.teacher || s.manager || (!write && s.oversees) ? s : null;
  };
  /** the report and whether the caller may write it, or a refusal */
  const reportFor = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, id: string) => {
    const r = await tx.grades.report(tenantId, id);
    if (!r || !(await staffOf(tx, ctx, tenantId, r.classId, true))) {
      await k.denied(tx, ctx, tenantId, op, id, 'not_found');
      return null;
    }
    return r;
  };
  const changed = (ctx: CallContext, type: string, r: ProgressReport, extra: Record<string, unknown> = {}) =>
    k.event(ctx, `noema.grade.${type}.v1`, r.id, r.tenantId, { tenantId: r.tenantId, classId: r.classId, reportId: r.id, ...extra });

  /** the facts of a learner's period, from the gradebook, the attendance and the work of the class */
  const factsOf = async (tx: TenancyTx, tenantId: string, classId: string, learnerId: string, from: number, to: number, now: number) => {
    const book = await tx.gradebook.book(tenantId, classId);
    if (!book) return null;
    const scale = builtinScale(book.scale) ?? (await tx.gradebook.scale(book.scale));
    if (!scale) return null;
    const [entries, records, excuses, work] = await Promise.all([
      tx.gradebook.entries(classId, learnerId),
      tx.lessons.records(classId, from, to, learnerId),
      tx.lessons.excuses(classId, from, to, learnerId),
      tx.pending.work({ tenantId, classIds: [classId], learnerId, since: from }),
    ]);
    return reportFacts(
      {
        categories: book.categories,
        scaleId: book.scale,
        scale: scale.def,
        mastery: book.mastery,
        entries,
        records,
        excuses,
        work: work.filter(w => w.learnerId === learnerId),
      },
      from,
      to,
      now,
    );
  };

  bus.handle(
    'grade.create_progress_report',
    async (
      input: { tenantId: string; classId: string; period: { label: string; from: string; to: string }; learnerIds?: readonly string[] },
      ctx,
    ) => {
      const op = 'grade.create_progress_report';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'progress_reports', { write: true, person: true });
        if (!g.ok) return g;
        if (!(await staffOf(tx, ctx, input.tenantId, input.classId, true))) {
          await k.denied(tx, ctx, input.tenantId, op, input.classId, 'not_found');
          return err(notFound('class', input.classId));
        }
        const from = Date.parse(input.period.from);
        const to = Date.parse(input.period.to);
        if (!(to > from) || to - from > GL.maxPeriodDays * DAY_MS)
          return k.refuse(tx, ctx, input.tenantId, op, input.classId, 'period', 'A period ends after it starts, within 400 days.');
        if (!(await tx.gradebook.book(input.tenantId, input.classId)))
          return k.refuse(tx, ctx, input.tenantId, op, input.classId, 'no_gradebook', 'Set up the gradebook first.');
        const inClass = await learnersOf(tx, input.classId);
        const asked = input.learnerIds ? [...new Set(input.learnerIds)].sort() : inClass;
        const outside = asked.filter(l => !inClass.includes(l));
        if (outside.length)
          return k.refuse(tx, ctx, input.tenantId, op, input.classId, 'not_learner', 'Reports are for the learners of the class.', {
            learners: outside,
          });
        const existing = await tx.grades.reports(input.tenantId, { classId: input.classId, periodFrom: from, periodTo: to });
        const made: ProgressReport[] = [];
        for (const learnerId of asked) {
          if (existing.some(r => r.learnerId === learnerId)) continue;
          const facts = await factsOf(tx, input.tenantId, input.classId, learnerId, from, to, now);
          if (!facts) return k.refuse(tx, ctx, input.tenantId, op, input.classId, 'no_gradebook', 'Set up the gradebook first.');
          made.push({
            id: safeId('pr_', d.newId()),
            tenantId: input.tenantId,
            classId: input.classId,
            learnerId,
            periodLabel: input.period.label.trim(),
            periodFrom: from,
            periodTo: to,
            facts,
            comment: '',
            aiDrafted: false,
            status: 'draft',
            recipients: [],
            createdBy: person,
            createdAt: now,
            updatedBy: person,
            updatedAt: now,
            approvedBy: null,
            approvedAt: null,
            sentBy: null,
            sentAt: null,
            revision: 1,
          });
        }
        const kept = existing.filter(r => asked.includes(r.learnerId));
        if (!made.length) return ok({ data: { created: [], existing: kept.map(r => r.id) }, noop: true, events: [] });
        await tx.grades.addReports(made);
        await audited(tx, ctx, now, input.tenantId, op, input.classId, [String(made.length)]);
        const ids = await k.emit(
          tx,
          made.map(r => changed(ctx, 'ProgressReportCreated', r)),
        );
        return ok({ data: { created: made.map(r => r.id), existing: kept.map(r => r.id) }, events: ids });
      });
    },
  );

  bus.handle(
    'grade.list_reports',
    async (input: { tenantId: string; classId: string; periodFrom?: string; periodTo?: string; status?: ReportStatus }, ctx) => {
      const op = 'grade.list_reports';
      return d.transact(ctx.principal.id, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'progress_reports');
        if (!g.ok) return g;
        if (!(await staffOf(tx, ctx, input.tenantId, input.classId, false))) {
          await k.denied(tx, ctx, input.tenantId, op, input.classId, 'not_found');
          return err(notFound('class', input.classId));
        }
        const rs = await tx.grades.reports(input.tenantId, {
          classId: input.classId,
          ...(input.periodFrom !== undefined ? { periodFrom: Date.parse(input.periodFrom) } : {}),
          ...(input.periodTo !== undefined ? { periodTo: Date.parse(input.periodTo) } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
        });
        const counts = Object.fromEntries(REPORT_STATUSES.map(s => [s, rs.filter(r => r.status === s).length]));
        return ok({
          data: {
            reports: rs.map(r => ({
              id: r.id,
              learnerId: r.learnerId,
              period: { label: r.periodLabel, from: iso(r.periodFrom), to: iso(r.periodTo) },
              status: r.status,
              commentMissing: !r.comment.trim(),
              aiDrafted: r.aiDrafted,
              updatedAt: iso(r.updatedAt),
              revision: r.revision,
            })),
            counts,
          },
        });
      });
    },
  );

  bus.handle('grade.get_report', async (input: { tenantId: string; reportId: string; as?: 'learner' | 'guardian' }, ctx) => {
    const op = 'grade.get_report';
    const person = ctx.principal.id;
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'progress_reports');
      if (!g.ok) return g;
      const r = await tx.grades.report(input.tenantId, input.reportId);
      if (!r) return err(notFound('report', input.reportId));
      if (await staffOf(tx, ctx, input.tenantId, r.classId, false)) {
        // the staff read it whole, or preview it as the family will see it
        return ok({ data: input.as !== undefined ? { report: familyView(r), preview: input.as } : { report: reportView(r) } });
      }
      // the family: their own sent report only (the database lets nothing else through)
      const family =
        r.status === 'sent' &&
        (r.learnerId === person || (r.recipients.includes(person) && (await guardianOf(tx, person, input.tenantId, r.learnerId))));
      if (!family) return err(notFound('report', input.reportId));
      return ok({ data: { report: familyView(r) } });
    });
  });

  const edit = (op: 'grade.update_report' | 'grade.draft_report_text'): void => {
    bus.handle(op, async (input: { tenantId: string; reportId: string; revision: number; comment?: string; refresh?: boolean }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      const byAi = op === 'grade.draft_report_text';
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'progress_reports', { write: true, person: !byAi });
        if (!g.ok) return g;
        const r = await reportFor(tx, ctx, op, input.tenantId, input.reportId);
        if (!r) return err(notFound('report', input.reportId));
        if (r.revision !== input.revision) return err(stale(r.revision));
        const status = afterEdit(r.status);
        if (status === null) return k.refuse(tx, ctx, input.tenantId, op, r.id, 'report_sent', 'A sent report never changes.');
        const facts = input.refresh ? await factsOf(tx, r.tenantId, r.classId, r.learnerId, r.periodFrom, r.periodTo, now) : r.facts;
        if (!facts) return k.refuse(tx, ctx, input.tenantId, op, r.id, 'no_gradebook', 'Set up the gradebook first.');
        const next: ProgressReport = {
          ...r,
          facts,
          comment: input.comment !== undefined ? input.comment.trim() : r.comment,
          aiDrafted: r.aiDrafted || byAi,
          status,
          ...(status !== r.status ? { approvedBy: null, approvedAt: null } : {}),
          updatedBy: person,
          updatedAt: now,
          revision: r.revision + 1,
        };
        if (!(await tx.grades.saveReport(next, r.revision))) return err(stale(r.revision));
        await audited(tx, ctx, now, input.tenantId, op, r.id, [
          ...(byAi ? ['ai_draft'] : []),
          ...(input.refresh ? ['refresh'] : []),
          ...(status !== r.status ? [`${r.status}>${status}`] : []),
        ]);
        const ids = await k.emit(tx, [changed(ctx, byAi ? 'ReportTextDrafted' : 'ProgressReportUpdated', next)]);
        return ok({
          data: reportView(next),
          events: ids,
          // an agent's draft waits for a person (the oversight queue names the report)
          ...(byAi && automated(ctx) ? { oversightRef: `report:${next.id}` } : {}),
        });
      });
    });
  };
  edit('grade.update_report');
  edit('grade.draft_report_text');

  bus.handle('grade.review_report', async (input: { tenantId: string; reportId: string; revision: number; step: ReportStep }, ctx) => {
    const op = 'grade.review_report';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'progress_reports', { write: true, person: true });
      if (!g.ok) return g;
      const r = await reportFor(tx, ctx, op, input.tenantId, input.reportId);
      if (!r) return err(notFound('report', input.reportId));
      if (r.revision !== input.revision) return err(stale(r.revision));
      const to = stepTo(r.status, input.step);
      if (to === null)
        return k.refuse(
          tx,
          ctx,
          input.tenantId,
          op,
          r.id,
          r.status === 'sent' ? 'report_sent' : 'report_step',
          'That step doesn’t apply to this report now.',
          {
            status: r.status,
          },
        );
      if (to === 'approved' && !r.comment.trim())
        return k.refuse(tx, ctx, input.tenantId, op, r.id, 'comment_missing', 'Write the comment before you approve the report.');
      const next: ProgressReport = {
        ...r,
        status: to,
        ...(to === 'approved' ? { approvedBy: person, approvedAt: now } : { approvedBy: null, approvedAt: null }),
        updatedBy: person,
        updatedAt: now,
        revision: r.revision + 1,
      };
      if (!(await tx.grades.saveReport(next, r.revision))) return err(stale(r.revision));
      await audited(tx, ctx, now, input.tenantId, op, r.id, [input.step, `${r.status}>${to}`, ...(r.aiDrafted ? ['ai_draft'] : [])]);
      const ids = await k.emit(tx, [changed(ctx, 'ProgressReportReviewed', next, { status: to })]);
      return ok({ data: reportView(next), events: ids });
    });
  });

  bus.handle(
    'grade.publish_report',
    async (input: { tenantId: string; reportIds?: readonly string[]; classId?: string; periodFrom?: string; periodTo?: string }, ctx) => {
      const op = 'grade.publish_report';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'progress_reports', { write: true, person: true });
        if (!g.ok) return g;
        if ((input.reportIds === undefined) === (input.classId === undefined))
          return k.refuse(tx, ctx, input.tenantId, op, null, 'not_approved', 'Name the reports, or a class whose approved reports go.');
        let reports: ProgressReport[] = [];
        if (input.reportIds !== undefined) {
          for (const id of new Set(input.reportIds)) {
            const r = await reportFor(tx, ctx, op, input.tenantId, id);
            if (!r) return err(notFound('report', id));
            if (r.status !== 'approved')
              return k.refuse(
                tx,
                ctx,
                input.tenantId,
                op,
                id,
                r.status === 'sent' ? 'report_sent' : 'not_approved',
                'Only approved reports are sent.',
                {
                  reportId: id,
                },
              );
            reports.push(r);
          }
        } else {
          const classId = input.classId as string;
          if (!(await staffOf(tx, ctx, input.tenantId, classId, true))) {
            await k.denied(tx, ctx, input.tenantId, op, classId, 'not_found');
            return err(notFound('class', classId));
          }
          reports = [
            ...(await tx.grades.reports(input.tenantId, {
              classId,
              status: 'approved',
              ...(input.periodFrom !== undefined ? { periodFrom: Date.parse(input.periodFrom) } : {}),
              ...(input.periodTo !== undefined ? { periodTo: Date.parse(input.periodTo) } : {}),
            })),
          ];
        }
        if (!reports.length) return ok({ data: { sent: [] }, noop: true, events: [] });
        if (reports.length > GL.maxPublish) return k.refuse(tx, ctx, input.tenantId, op, null, 'not_approved', 'Too many reports at once.');
        const sent: ProgressReport[] = [];
        const tell: Notification[] = [];
        for (const r of reports) {
          const recipients = [...(await tx.grades.reportRecipients(r.tenantId, r.learnerId))];
          const next: ProgressReport = {
            ...r,
            status: 'sent',
            recipients,
            sentBy: person,
            sentAt: now,
            updatedBy: person,
            updatedAt: now,
            revision: r.revision + 1,
          };
          if (!(await tx.grades.saveReport(next, r.revision))) return err(stale(r.revision));
          sent.push(next);
          for (const who of [r.learnerId, ...recipients])
            tell.push({
              id: safeId('nt_', d.newId()),
              personId: who,
              tenantId: r.tenantId,
              kind: 'grades.report',
              params: { reportId: r.id, classId: r.classId },
              source: `report:${r.id}`,
              createdBy: person,
              createdAt: now,
              readAt: null,
            });
        }
        if (tell.length) await tx.notify.tell(tell);
        for (const r of sent) await audited(tx, ctx, now, input.tenantId, op, r.id, [String(r.recipients.length)]);
        const ids = await k.emit(
          tx,
          sent.map(r => changed(ctx, 'ProgressReportPublished', r)),
        );
        return ok({ data: { sent: sent.map(r => ({ id: r.id, learnerId: r.learnerId, recipients: r.recipients.length })) }, events: ids });
      });
    },
  );
}
