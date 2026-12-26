/**
 * The school's exports on the operation bus (plan S1-REP, docs/adr/095): integ.export_report (a report as CSV or as rows
 * ready for a spreadsheet), integ.export_oneroster_results (a class's results as OneRoster 1.2 CSV), integ.list_exports
 * and integ.get_export.
 *
 *  · Each export is audited and keeps a receipt (what was asked, the snapshot it came from, its rows, the sha-256 of its
 *    content, who and when) — never the content, which is answered once and worked out again when asked for by its
 *    receipt (`same` says whether it came out identical).
 *  · Data minimisation: a report is exported as it is read (numbers past the minimum group, no learner named); a class's
 *    results carry sourcedIds, scores and dates only (no name, e-mail or comment).
 *  · Who: a report — whoever may read it (a manager; in a unit, learner.view for reports about learners, unit.manage for
 *    the workload); OneRoster results — a manager. Behind the switch `report_exports` (and `school_reports` for reports).
 *
 * Extension point (S1-LRS, xAPI): `keepExport` records a receipt, its audit entry and its event for any export kind, and
 * `ExportDeps.regenerate` adds how an export kind is worked out again for integ.get_export (the kind `xapi` is reserved in
 * EXPORT_KINDS and in 058's check). S1-LRS's integ.export_xapi (src/features/integrations/application/lrs/export.ts) uses
 * both.
 */
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { SCHOOL_REPORT_LIMITS as L, type ExportKind, type ExportReceipt, type ReportKind } from '../../../contracts/school-reports.ts';
import type { TenancyTx } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { standing } from '../../gradebook/domain/book.ts';
import { readReport } from '../../analytics/application/school-reports.ts';
import { iso, isManager, reportKit, safeId, type ReportKit, type ReportsDeps } from '../../analytics/application/report-access.ts';
import { oneRosterResults, reportCsv, reportSheet, sha256Hex, type CsvFile, type Sheet } from '../domain/export-formats.ts';

/** What an export gives: a text (CSV), rows for a spreadsheet, or several CSV files. */
export interface ExportContent {
  readonly content?: string;
  readonly sheet?: Sheet;
  readonly files?: readonly CsvFile[];
  readonly rows: number;
  readonly snapshotId: string | null;
  /** the text's media type (default text/csv; S1-LRS's xAPI statements: application/json) */
  readonly mediaType?: 'text/csv' | 'application/json';
  /**
   * the content's own checksum, when its kind has one (U1-QA's pack: the sha-256 of its manifest, which names every
   * file's): kept on the receipt and compared when worked out again, instead of the hash of `hashedText`
   */
  readonly digest?: string;
}

/** The text an export's hash is taken of. */
export const hashedText = (c: Omit<ExportContent, 'rows' | 'snapshotId' | 'mediaType' | 'digest'>): string =>
  c.content ?? (c.sheet ? JSON.stringify(c.sheet) : (c.files ?? []).map(f => `${f.name}\n${f.content}`).join('\n'));

/** The checksum kept on an export's receipt: its own digest, else the sha-256 of its text. */
export const checksumOf = async (c: ExportContent): Promise<string> => c.digest ?? (await sha256Hex(hashedText(c)));

/** How an export kind is worked out again from its receipt (for integ.get_export). */
export type Regenerate = (
  tx: TenancyTx,
  ctx: CallContext,
  k: ReportKit,
  receipt: ExportReceipt,
  now: number,
) => Promise<Result<ExportContent>>;

export interface ExportDeps extends ReportsDeps {
  /** export kinds added later (S1-LRS: `xapi`) */
  readonly regenerate?: Partial<Record<ExportKind, Regenerate>>;
}

/** Keep an export's receipt, audit it and emit its event, in the caller's unit of work. */
export async function keepExport(
  tx: TenancyTx,
  ctx: CallContext,
  k: ReportKit,
  d: ReportsDeps,
  x: {
    readonly op: string;
    readonly tenantId: string;
    readonly kind: ExportKind;
    readonly params: Readonly<Record<string, string>>;
    readonly content: ExportContent;
    readonly eventType: string;
  },
): Promise<{ readonly receipt: ExportReceipt; readonly events: string[] }> {
  const now = d.now();
  const receipt: ExportReceipt = {
    id: safeId('xp_', d.newId()),
    tenantId: x.tenantId,
    kind: x.kind,
    params: x.params,
    snapshotId: x.content.snapshotId,
    rows: x.content.rows,
    sha256: await checksumOf(x.content),
    requestedBy: ctx.principal.id,
    requestedAt: now,
  };
  await tx.schoolReports.addExport(receipt);
  await audited(tx, ctx, now, x.tenantId, x.op, receipt.id, [x.kind, ...Object.entries(x.params).map(([key, v]) => `${key}:${v}`)]);
  const e: CloudEvent = k.event(ctx, x.eventType, receipt.id, x.tenantId, {
    tenantId: x.tenantId,
    exportId: receipt.id,
    kind: x.kind,
    rows: receipt.rows,
  });
  return { receipt, events: await k.emit(tx, [e]) };
}

export const receiptView = (r: ExportReceipt): Record<string, unknown> => ({
  id: r.id,
  kind: r.kind,
  params: r.params,
  snapshotId: r.snapshotId,
  rows: r.rows,
  sha256: r.sha256,
  requestedBy: r.requestedBy,
  requestedAt: iso(r.requestedAt),
});
export const contentView = (c: ExportContent): Record<string, unknown> => ({
  ...(c.content !== undefined ? { content: c.content, mediaType: c.mediaType ?? 'text/csv' } : {}),
  ...(c.sheet !== undefined ? { sheet: c.sheet, mediaType: 'application/json' } : {}),
  ...(c.files !== undefined ? { files: c.files, mediaType: 'text/csv' } : {}),
});

export function handleExportOperations(bus: OperationBus, d: ExportDeps): void {
  const k = reportKit(d, '/noema/integ');

  /** a report's export content (from its snapshot, when one is kept) */
  const reportContent = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    input: { tenantId: string; report: ReportKind; unitId?: string; termId: string; format: 'csv' | 'sheet' },
  ): Promise<Result<ExportContent>> => {
    if (!(await featureOn(tx, input.tenantId, 'school_reports'))) {
      await k.denied(tx, ctx, input.tenantId, op, null, 'switched_off');
      return err(switchedOff(op));
    }
    const got = await readReport(
      tx,
      ctx,
      k,
      op,
      {
        tenantId: input.tenantId,
        kind: input.report,
        termId: input.termId,
        ...(input.unitId !== undefined ? { unitId: input.unitId } : {}),
      },
      d.now(),
    );
    if (!got.ok) return got;
    const snapshotId = got.value.snapshot?.id ?? null;
    if (got.value.table.rows.length > L.maxExportRows)
      return k.refuse(tx, ctx, input.tenantId, op, null, 'too_many', 'Choose a smaller part of the school.', { max: L.maxExportRows });
    if (input.format === 'csv') {
      const c = reportCsv(got.value.table);
      return ok({ content: c.content, rows: c.rows, snapshotId });
    }
    const s = reportSheet(got.value.table);
    return ok({ sheet: s.sheet, rows: s.rows, snapshotId });
  };

  /** a class's results as OneRoster 1.2 (a manager's) */
  const onerosterContent = async (
    tx: TenancyTx,
    ctx: CallContext,
    op: string,
    input: { tenantId: string; classId: string; sourceId?: string },
  ): Promise<Result<ExportContent>> => {
    if (!(await isManager(tx, input.tenantId))) return k.notAllowed(tx, ctx, input.tenantId, op, input.classId);
    const space = await tx.classroom.space(input.classId);
    if (!space || space.tenantId !== input.tenantId) return k.missing(tx, ctx, input.tenantId, op, 'class', input.classId);
    const book = await tx.gradebook.book(input.tenantId, input.classId);
    if (!book) return k.refuse(tx, ctx, input.tenantId, op, input.classId, 'no_gradebook', 'This class has no gradebook yet.');
    let map: readonly { kind: string; internalId: string; externalId: string; state: string }[] = [];
    if (input.sourceId !== undefined) {
      if (!(await tx.roster.source(input.tenantId, input.sourceId)))
        return k.missing(tx, ctx, input.tenantId, op, 'roster_source', input.sourceId);
      map = (await tx.roster.map(input.tenantId, input.sourceId)).filter(e => e.state === 'active');
    }
    const external = (kind: string, id: string) => map.find(e => e.kind === kind && e.internalId === id)?.externalId ?? id;
    const entries = standing(await tx.gradebook.entries(input.classId, null));
    if (entries.length > L.maxExportRows)
      return k.refuse(tx, ctx, input.tenantId, op, input.classId, 'too_many', 'Too many grades for one export.', { max: L.maxExportRows });
    const titles = new Map<string, string>();
    for (const a of new Set(entries.map(e => e.assignmentId).filter((x): x is string => x !== null)))
      titles.set(a, (await tx.assign.get(a))?.title ?? a);
    const out = oneRosterResults({
      classId: input.classId,
      classSourcedId: external('class', input.classId),
      learnerSourcedId: l => external('person', l),
      categories: book.categories.map(c => ({ key: c.key, name: c.name })),
      assignmentTitles: titles,
      entries: entries.map(e => ({
        entryId: e.id,
        learnerId: e.learnerId,
        category: e.category,
        score: e.score,
        assignmentId: e.assignmentId,
        takenAt: e.takenAt,
        recordedAt: e.recordedAt,
      })),
    });
    return ok({ files: out.files, rows: out.rows, snapshotId: null });
  };

  const regenerate: Partial<Record<ExportKind, Regenerate>> = {
    report_csv: (tx, ctx, _k, r) =>
      reportContent(tx, ctx, 'integ.get_export', {
        tenantId: r.tenantId,
        report: r.params['report'] as ReportKind,
        termId: r.params['termId'] ?? '',
        format: 'csv',
        ...(r.params['unitId'] ? { unitId: r.params['unitId'] } : {}),
      }),
    report_sheet: (tx, ctx, _k, r) =>
      reportContent(tx, ctx, 'integ.get_export', {
        tenantId: r.tenantId,
        report: r.params['report'] as ReportKind,
        termId: r.params['termId'] ?? '',
        format: 'sheet',
        ...(r.params['unitId'] ? { unitId: r.params['unitId'] } : {}),
      }),
    oneroster_results: (tx, ctx, _k, r) =>
      onerosterContent(tx, ctx, 'integ.get_export', {
        tenantId: r.tenantId,
        classId: r.params['classId'] ?? '',
        ...(r.params['sourceId'] ? { sourceId: r.params['sourceId'] } : {}),
      }),
    ...(d.regenerate ?? {}),
  };

  bus.handle(
    'integ.export_report',
    async (input: { tenantId: string; report: ReportKind; unitId?: string; termId: string; format: 'csv' | 'sheet' }, ctx) => {
      const op = 'integ.export_report';
      return d.transact(ctx.principal.id, async tx => {
        const g = await k.gate(tx, ctx, op, input.tenantId, 'report_exports', { write: true });
        if (!g.ok) return g;
        const c = await reportContent(tx, ctx, op, input);
        if (!c.ok) return c;
        const kept = await keepExport(tx, ctx, k, d, {
          op,
          tenantId: input.tenantId,
          kind: input.format === 'csv' ? 'report_csv' : 'report_sheet',
          params: { report: input.report, termId: input.termId, ...(input.unitId !== undefined ? { unitId: input.unitId } : {}) },
          content: c.value,
          eventType: 'noema.integ.ReportExportRequested.v1',
        });
        return ok({ data: { receipt: receiptView(kept.receipt), ...contentView(c.value) }, events: kept.events });
      });
    },
  );

  bus.handle('integ.export_oneroster_results', async (input: { tenantId: string; classId: string; sourceId?: string }, ctx) => {
    const op = 'integ.export_oneroster_results';
    return d.transact(ctx.principal.id, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'report_exports', { write: true });
      if (!g.ok) return g;
      const c = await onerosterContent(tx, ctx, op, input);
      if (!c.ok) return c;
      const kept = await keepExport(tx, ctx, k, d, {
        op,
        tenantId: input.tenantId,
        kind: 'oneroster_results',
        params: { classId: input.classId, ...(input.sourceId !== undefined ? { sourceId: input.sourceId } : {}) },
        content: c.value,
        eventType: 'noema.integ.OneRosterExportRequested.v1',
      });
      return ok({ data: { receipt: receiptView(kept.receipt), ...contentView(c.value) }, events: kept.events });
    });
  });

  bus.handle('integ.list_exports', async (input: { tenantId: string; limit?: number }, ctx) => {
    const op = 'integ.list_exports';
    return d.transact(ctx.principal.id, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'report_exports');
      if (!g.ok) return g;
      return ok({ data: { exports: (await tx.schoolReports.exports(input.tenantId, input.limit ?? 50)).map(receiptView) } });
    });
  });

  bus.handle('integ.get_export', async (input: { tenantId: string; exportId: string }, ctx) => {
    const op = 'integ.get_export';
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const g = await k.gate(tx, ctx, op, input.tenantId, 'report_exports');
      if (!g.ok) return g;
      const r = await tx.schoolReports.exportReceipt(input.tenantId, input.exportId);
      if (!r) return k.missing(tx, ctx, input.tenantId, op, 'export', input.exportId);
      const again = regenerate[r.kind];
      if (!again) return ok({ data: { receipt: receiptView(r), same: false } });
      const c = await again(tx, ctx, k, r, now);
      if (!c.ok) return c;
      const same = (await checksumOf(c.value)) === r.sha256;
      // the content went out again: audited as the export was
      await audited(tx, ctx, now, input.tenantId, op, r.id, [r.kind, same ? 'same' : 'changed']);
      return ok({ data: { receipt: receiptView(r), same, ...contentView(c.value) } });
    });
  });
}
