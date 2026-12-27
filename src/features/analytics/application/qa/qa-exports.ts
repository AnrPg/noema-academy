/**
 * Quality-assurance packs of a programme on the operation bus (plan U1-QA, docs/adr/106): report.list_qa_templates,
 * report.preview_qa_pack, report.export_qa_pack (a job: the worker makes the pack) and report.list_qa_exports; and the
 * pack's way to be made again from its receipt (integ.get_export, `qaRegenerate`).
 *
 *  · A pack follows a template (a plugin: ESG 2015, HAHE's, or one a deployment adds; src/plugins/qa) for a programme
 *    (U1-PROG), the terms it covers and an as-of day. Every field's value is a measure read with the caller's rights from
 *    what the school keeps: the programme and its learners (U1-PROG), their registrations, the sections' final grades and
 *    attendance (S1-REP's sources), the staff teaching them (counted together, never ranked), the sections' anonymous
 *    evaluations (S1-REP: shown ones only), and transcripts and the graduation rule (U1-GRAD).
 *  · As of the day: nothing that happened after the as-of day counts (the data stops at the start of the next day in the
 *    institution's time zone), and the pack holds no instant of the clock, so the same request on the same data gives
 *    the same bytes.
 *  · Who: the institution's managers (owner, admin) — the only readers who see every source whole (the gradebook's grades
 *    are its managers', a class's teachers' and the learner's), so a pack is the same whoever of them makes it. Behind
 *    the switch `qa_exports` (and `programmes`); a source whose feature is off is a gap (switched_off).
 *  · The export: report.export_qa_pack checks the request, is audited and queues a job (QaPackExportRequested); the
 *    worker (`qaPackJob`) makes the pack as the person who asked, keeps S1-REP's receipt (kind qa_pack, the manifest's
 *    sha-256 as its checksum, never the content), audits it, emits ExportReady and leaves the pack as the job's result.
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../../kernel/result.ts';
import type { FeatureId } from '../../../../contracts/features.ts';
import {
  MIN_GROUP,
  QA_LIMITS,
  QA_MEASURES,
  QA_SOURCES,
  type QaPack,
  type QaRule,
  type QaScope,
  type QaSource,
  type QaTemplate,
} from '../../../../contracts/qa-exports.ts';
import type { CalendarPeriod } from '../../../../contracts/school.ts';
import { evaluationClosed, type ExportReceipt } from '../../../../contracts/school-reports.ts';
import type { CourseRecord, Programme } from '../../../../contracts/programmes.ts';
import type { PlatformUnitOfWork } from '../../../../ports/jobs.ts';
import type { QaTemplateCatalog } from '../../../../ports/qa-templates.ts';
import type { TenancyTx } from '../../../../ports/tenancy.ts';
import { audited } from '../../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../../org/application/features.ts';
import { addDays, localDay } from '../../../org/domain/calendar.ts';
import { instantOf } from '../../../planning/domain/schedule/time.ts';
import { timeZoneOf } from '../../../assignments/application/workload.ts';
import type { JobHandler } from '../../../platform/application/jobs.ts';
import type { CallContext, OperationBus } from '../../../platform/application/operation-bus.ts';
import { keepExport, receiptView, type Regenerate } from '../../../integrations/application/exports.ts';
import { iso, isManager, reportKit, safeId, type ReportKit, type ReportsDeps } from '../report-access.ts';
import { classFacts, membersOf, teachersOf } from '../school-reports.ts';
import {
  attendanceMeasures,
  cohortMeasures,
  evaluationMeasures,
  graduateMeasures,
  registrationMeasures,
  resultsMeasures,
  ruleMeasures,
  staffMeasures,
  structureMeasures,
  type EvaluationFacts,
  type FinalOf,
  type Measures,
} from '../../domain/qa/measures.ts';
import { buildPack, packFields } from '../../domain/qa/pack.ts';

export interface QaDeps extends ReportsDeps {
  readonly templates: QaTemplateCatalog;
}
export interface QaOperationDeps extends QaDeps {
  /** the job store and its outbox: report.export_qa_pack queues its job there */
  readonly platform: PlatformUnitOfWork;
}

/** What a pack is asked for. */
export interface QaRequest {
  readonly tenantId: string;
  readonly templateId: string;
  readonly programmeId: string;
  readonly termIds: readonly string[];
  /** YYYY-MM-DD, in the institution's time zone */
  readonly asOf: string;
}

/** the switches a source needs besides `qa_exports` and `programmes` (off: its fields are gaps, switched_off) */
export const SOURCE_FEATURES: Readonly<Record<QaSource, readonly FeatureId[]>> = {
  'programme.structure': [],
  'programme.cohort': [],
  'programme.registrations': [],
  'report.results': ['school_reports'],
  'report.attendance': ['school_reports', 'lessons'],
  'staff.teaching': ['school_reports'],
  'evaluation.results': ['course_evaluation'],
  'graduation.graduates': ['graduation'],
  'graduation.rules': ['graduation'],
  manual: [],
};

const qaRule = (rule: QaRule, message: string, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, ...extra } });

async function refuse(
  tx: TenancyTx,
  ctx: CallContext,
  k: ReportKit,
  tenantId: string,
  op: string,
  target: string | null,
  rule: QaRule,
  message: string,
  extra: Record<string, unknown> = {},
): Promise<Result<never>> {
  await k.denied(tx, ctx, tenantId, op, target, rule);
  return err(qaRule(rule, message, extra));
}

/** A request checked: its template, programme, terms and the as-of window. */
interface Resolved {
  readonly template: QaTemplate;
  readonly programme: Programme;
  readonly terms: readonly CalendarPeriod[];
  readonly scope: QaScope;
  /** epoch ms: the first term's start, and the end of the data (the earlier of the as-of day's end and the last term's) */
  readonly from: number;
  readonly until: number;
  readonly timeZone: string;
}

/** The gate of every operation: a member of the tenant, `qa_exports` and `programmes` on (else switched_off). */
async function qaGate(
  tx: TenancyTx,
  ctx: CallContext,
  k: ReportKit,
  op: string,
  tenantId: string,
  write = false,
): Promise<Result<unknown>> {
  const g = await k.gate(tx, ctx, op, tenantId, 'qa_exports', { write });
  if (!g.ok) return g;
  if (!(await featureOn(tx, tenantId, 'programmes'))) {
    await k.denied(tx, ctx, tenantId, op, null, 'switched_off');
    return err(switchedOff(op));
  }
  return ok(null);
}

/** Check a request and work out its window. */
async function resolve(
  tx: TenancyTx,
  ctx: CallContext,
  k: ReportKit,
  d: QaDeps,
  op: string,
  input: QaRequest,
  now: number,
): Promise<Result<Resolved>> {
  if (!(await isManager(tx, input.tenantId))) return k.notAllowed(tx, ctx, input.tenantId, op, input.programmeId);
  const template = await d.templates.get(input.templateId);
  if (!template)
    return refuse(tx, ctx, k, input.tenantId, op, input.templateId, 'template_unknown', 'There’s no such quality-assurance template.');
  const programme = (await tx.programmes.programmes(input.tenantId, [input.programmeId]))[0];
  if (!programme)
    return refuse(tx, ctx, k, input.tenantId, op, input.programmeId, 'programme_unknown', 'There’s no such programme at your institution.');
  const ids = [...new Set(input.termIds)].sort();
  const terms: CalendarPeriod[] = [];
  for (const id of ids) {
    const t = await tx.school.period(input.tenantId, id);
    if (!t || t.kind !== 'term')
      return refuse(tx, ctx, k, input.tenantId, op, id, 'term_unknown', 'There’s no such term in your institution’s calendar.');
    terms.push(t);
  }
  const timeZone = await timeZoneOf(tx, input.tenantId);
  if (input.asOf > localDay(now, timeZone))
    return refuse(
      tx,
      ctx,
      k,
      input.tenantId,
      op,
      null,
      'as_of_future',
      'The as-of day can’t be in the future: its data would still change.',
    );
  const first = terms.map(t => t.startsOn).sort()[0] ?? input.asOf;
  const last = terms.map(t => t.endsOn).sort()[terms.length - 1] ?? input.asOf;
  if (input.asOf < first)
    return refuse(tx, ctx, k, input.tenantId, op, null, 'as_of_before', 'The as-of day comes before the first term starts.', {
      from: first,
    });
  const end = input.asOf < last ? input.asOf : last;
  const from = instantOf(first, '00:00', timeZone);
  const until = instantOf(addDays(end, 1), '00:00', timeZone);
  return ok({
    template,
    programme,
    terms,
    from,
    until,
    timeZone,
    scope: {
      tenantId: input.tenantId,
      programmeId: programme.id,
      programmeCode: programme.code,
      unitId: programme.unitId,
      termIds: ids,
      from: first,
      asOf: input.asOf,
      until: iso(until),
      timeZone,
    },
  });
}

/** The sources whose feature is switched off in the tenant. */
async function sourcesOff(tx: TenancyTx, tenantId: string): Promise<Set<QaSource>> {
  const off = new Set<QaSource>();
  const on = new Map<FeatureId, boolean>();
  for (const s of QA_SOURCES)
    for (const f of SOURCE_FEATURES[s]) {
      if (!on.has(f)) on.set(f, await featureOn(tx, tenantId, f));
      if (!on.get(f)) off.add(s);
    }
  return off;
}

/** The measures the template needs, read with the caller's rights, as of the request's day. */
async function measuresOf(tx: TenancyTx, r: Resolved, off: ReadonlySet<QaSource>): Promise<Result<Measures>> {
  const tenantId = r.scope.tenantId;
  const p = r.programme;
  const need = new Set(r.template.fields.map(f => QA_MEASURES[f.measure].source).filter(s => s !== 'manual' && !off.has(s)));
  const has = (...s: QaSource[]) => s.some(x => need.has(x));
  let out: Measures = {};
  const courseIds = new Set(p.courses.map(c => c.courseId));
  if (need.has('programme.structure')) out = { ...out, ...structureMeasures(p, await tx.programmes.courses(tenantId, [...courseIds])) };
  const cohort = has('programme.cohort', 'programme.registrations', 'staff.teaching', 'graduation.graduates')
    ? await tx.programmes.cohort(tenantId, p.id)
    : [];
  const people = [...new Set(cohort.map(m => m.personId))].sort();
  if (people.length > QA_LIMITS.maxCohort)
    return err(qaRule('cohort_too_large', 'This programme has too many learners for one pack.', { max: QA_LIMITS.maxCohort }));
  if (need.has('programme.cohort')) out = { ...out, ...cohortMeasures(cohort, r.from, r.until) };
  // the programme's sections in the pack's terms (each class once)
  const termIds = new Set(r.terms.map(t => t.id));
  const sections = (await tx.programmes.sections(tenantId))
    .filter(s => courseIds.has(s.courseId) && s.termId !== null && termIds.has(s.termId))
    .sort((a, b) => (a.classId < b.classId ? -1 : a.classId > b.classId ? 1 : 0));
  let registered = 0;
  if (has('programme.registrations', 'staff.teaching')) {
    const records = new Map<string, readonly CourseRecord[]>();
    for (const person of people) records.set(person, (await tx.programmes.progress(tenantId, person)).courses);
    const reg = registrationMeasures(records, courseIds, termIds, r.until, sections.length);
    registered = reg.course_registrations?.learners ?? 0;
    if (need.has('programme.registrations')) out = { ...out, ...reg };
  }
  if (has('report.results', 'report.attendance')) {
    const finals: FinalOf[] = [];
    const marks: { learnerId: string; status: 'present' | 'late' | 'absent' | 'excused' }[] = [];
    let lessons = 0;
    for (const term of r.terms) {
      const classes = sections.filter(s => s.termId === term.id).map(s => ({ id: s.classId, unitId: null, title: s.classId }));
      const from = instantOf(term.startsOn, '00:00', r.timeZone);
      const to = Math.min(instantOf(addDays(term.endsOn, 1), '00:00', r.timeZone), r.until);
      if (!classes.length || to <= from) continue;
      const scope = {
        scope: { unitId: null, label: '', units: [], classes },
        span: { termId: term.id, from: term.startsOn, to: term.endsOn },
        from,
        to,
        weeks: 1,
        timeZone: r.timeZone,
      };
      // the classes' enrolments, read once for both kinds of facts (S2-R2-10)
      const members = await membersOf(
        tx,
        classes.map(c => c.id),
      );
      if (need.has('report.results'))
        for (const f of (await classFacts(tx, tenantId, 'results', scope, members)).values())
          for (const x of f.finals) if (x.final !== null) finals.push({ learnerId: x.learnerId, final: x.final, passes: x.passes });
      if (need.has('report.attendance'))
        for (const f of (await classFacts(tx, tenantId, 'attendance', scope, members)).values()) {
          lessons += f.lessons;
          marks.push(...f.marks);
        }
    }
    if (need.has('report.results')) out = { ...out, ...resultsMeasures(finals) };
    if (need.has('report.attendance')) out = { ...out, ...attendanceMeasures(lessons, marks) };
  }
  if (need.has('staff.teaching')) {
    const staff = new Set<string>();
    for (const s of sections) for (const t of await teachersOf(tx, tenantId, s.classId)) staff.add(t);
    out = { ...out, ...staffMeasures(staff.size, registered) };
  }
  if (need.has('evaluation.results')) {
    const classIds = sections.map(s => s.classId);
    const evals = classIds.length ? await tx.schoolReports.evaluations(tenantId, { classIds }) : [];
    const facts: EvaluationFacts[] = [];
    for (const e of [...evals].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      // opened in the period and closed by the as-of instant: its answers are final
      const closedAt = e.closedAt !== null ? Math.min(e.closedAt, e.closesAt) : e.closesAt;
      if (e.opensAt < r.from || closedAt > r.until || !evaluationClosed(e, r.until)) continue;
      const count = await tx.schoolReports.answerCount(tenantId, e.id);
      const answers = count !== null && count >= MIN_GROUP ? await tx.schoolReports.shownAnswers(tenantId, e.id, r.until) : [];
      facts.push({ questions: e.questions, answers: answers.length >= MIN_GROUP ? answers : null });
    }
    out = { ...out, ...evaluationMeasures(facts) };
  }
  if (need.has('graduation.graduates')) {
    const issued = (await tx.graduation.transcripts(tenantId, { programmeId: p.id })).filter(
      t => t.issuedAt >= r.from && t.issuedAt < r.until && t.snapshot.audit?.met === true,
    );
    out = {
      ...out,
      ...graduateMeasures(
        issued.map(t => ({ personId: t.personId, issuedAt: t.issuedAt })),
        cohort,
      ),
    };
  }
  if (need.has('graduation.rules')) {
    const rules = await tx.graduation.rules(tenantId, { programmeIds: [p.id] });
    const versions = rules.length
      ? await tx.graduation.versions(
          tenantId,
          rules.map(x => x.id),
        )
      : [];
    out = { ...out, ...ruleMeasures(rules.length > 0, versions.filter(v => v.publishedAt < r.until).length) };
  }
  return ok(out);
}

/** The pack a request gives, after its checks, read as the caller. */
export async function makePack(
  tx: TenancyTx,
  ctx: CallContext,
  k: ReportKit,
  d: QaDeps,
  op: string,
  input: QaRequest,
): Promise<Result<QaPack>> {
  const r = await resolve(tx, ctx, k, d, op, input, d.now());
  if (!r.ok) return r;
  const off = await sourcesOff(tx, input.tenantId);
  const m = await measuresOf(tx, r.value, off);
  if (!m.ok) {
    await k.denied(tx, ctx, input.tenantId, op, input.programmeId, 'cohort_too_large');
    return m;
  }
  return ok(buildPack(r.value.template, r.value.scope, packFields(r.value.template, m.value, off)));
}

/** A receipt's parameters (ids and codes only), and the request they stand for. */
const paramsOf = (input: QaRequest): Record<string, string> => ({
  templateId: input.templateId,
  programmeId: input.programmeId,
  termIds: [...new Set(input.termIds)].sort().join(','),
  asOf: input.asOf,
});
const requestOf = (r: ExportReceipt): QaRequest => ({
  tenantId: r.tenantId,
  templateId: r.params['templateId'] ?? '',
  programmeId: r.params['programmeId'] ?? '',
  termIds: (r.params['termIds'] ?? '').split(',').filter(Boolean),
  asOf: r.params['asOf'] ?? '',
});

const packContent = (pack: QaPack) => ({
  files: pack.files.map(f => ({ name: f.name, content: f.content, mediaType: f.mediaType })),
  rows: pack.fields.length,
  snapshotId: null,
  mediaType: 'application/json' as const,
  digest: pack.checksum,
});

const templateView = (t: QaTemplate): Record<string, unknown> => ({
  id: t.id,
  version: t.version,
  standard: t.standard,
  title: t.title,
  locales: Object.keys(t.title).sort(),
  sections: t.sections,
  fields: t.fields.map(f => {
    const s = QA_MEASURES[f.measure];
    return {
      key: f.key,
      section: f.section,
      measure: f.measure,
      source: s.source,
      unit: s.unit,
      learners: s.learners,
      required: f.required,
    };
  }),
});
const packView = (pack: QaPack): Record<string, unknown> => ({ checksum: pack.checksum, manifest: pack.manifest, fields: pack.fields });
const historyView = (r: ExportReceipt): Record<string, unknown> => ({
  id: r.id,
  templateId: r.params['templateId'] ?? '',
  programmeId: r.params['programmeId'] ?? '',
  termIds: (r.params['termIds'] ?? '').split(',').filter(Boolean),
  asOf: r.params['asOf'] ?? '',
  fields: r.rows,
  checksum: r.sha256,
  requestedBy: r.requestedBy,
  requestedAt: iso(r.requestedAt),
});

export function handleQaOperations(bus: OperationBus, d: QaOperationDeps): void {
  const k = reportKit(d, '/noema/report');

  bus.handle('report.list_qa_templates', async (input: { tenantId: string }, ctx) => {
    const op = 'report.list_qa_templates';
    return d.transact(ctx.principal.id, async tx => {
      const g = await qaGate(tx, ctx, k, op, input.tenantId);
      if (!g.ok) return g;
      const off = await sourcesOff(tx, input.tenantId);
      return ok({
        data: {
          templates: (await d.templates.list()).map(templateView),
          sources: QA_SOURCES.map(source => ({ source, available: !off.has(source) })),
          minGroup: MIN_GROUP,
        },
      });
    });
  });

  bus.handle('report.preview_qa_pack', async (input: QaRequest, ctx) => {
    const op = 'report.preview_qa_pack';
    return d.transact(ctx.principal.id, async tx => {
      const g = await qaGate(tx, ctx, k, op, input.tenantId);
      if (!g.ok) return g;
      const pack = await makePack(tx, ctx, k, d, op, input);
      if (!pack.ok) return pack;
      return ok({ data: packView(pack.value) });
    });
  });

  bus.handle('report.export_qa_pack', async (input: QaRequest, ctx) => {
    const op = 'report.export_qa_pack';
    const person = ctx.principal.id;
    const now = d.now();
    // checked and audited now; the worker makes the pack as the person who asked
    const allowed = await d.transact(person, async tx => {
      const g = await qaGate(tx, ctx, k, op, input.tenantId, true);
      if (!g.ok) return g;
      const r = await resolve(tx, ctx, k, d, op, input, now);
      if (!r.ok) return r;
      await audited(tx, ctx, now, input.tenantId, op, input.programmeId, [
        input.templateId,
        ...Object.entries(paramsOf(input)).map(([key, v]) => `${key}:${v}`),
      ]);
      return ok(null);
    });
    if (!allowed.ok) return allowed;
    return d.platform(async tx => {
      const j = await tx.jobs.create(
        {
          id: safeId('job_', d.newId()),
          operation: op,
          owner: person,
          tenant: input.tenantId,
          input: { ...input, termIds: [...input.termIds] },
        },
        now,
      );
      const e = k.event(ctx, 'noema.report.QaPackExportRequested.v1', j.id, input.tenantId, {
        jobId: j.id,
        tenantId: input.tenantId,
        templateId: input.templateId,
        programmeId: input.programmeId,
      });
      await tx.outbox.append([e]);
      return ok({ data: { id: j.id, state: j.state }, events: [e.id] });
    });
  });

  bus.handle('report.list_qa_exports', async (input: { tenantId: string; programmeId?: string; limit?: number }, ctx) => {
    const op = 'report.list_qa_exports';
    return d.transact(ctx.principal.id, async tx => {
      const g = await qaGate(tx, ctx, k, op, input.tenantId);
      if (!g.ok) return g;
      if (!(await isManager(tx, input.tenantId))) return k.notAllowed(tx, ctx, input.tenantId, op, null);
      const all = await tx.schoolReports.exports(input.tenantId, QA_LIMITS.maxList, 'qa_pack');
      const mine = all.filter(r => input.programmeId === undefined || r.params['programmeId'] === input.programmeId);
      return ok({ data: { exports: mine.slice(0, input.limit ?? 50).map(historyView) } });
    });
  });
}

/**
 * The worker's handler of report.export_qa_pack: the pack made as the person who asked (checked again: their rights may
 * have changed), its receipt kept, audited, ExportReady emitted; the job's result is the receipt and the pack's files.
 */
export function qaPackJob(d: QaDeps): JobHandler {
  const k = reportKit(d, '/noema/report');
  const run = async (input: QaRequest, job: { job: { id: string; owner: string } }): Promise<unknown> => {
    const op = 'report.export_qa_pack';
    const ctx: CallContext = { principal: { id: job.job.owner, kind: 'admin', scopes: [] }, correlationId: job.job.id };
    const r = await d.transact(job.job.owner, async tx => {
      const g = await qaGate(tx, ctx, k, op, input.tenantId, true);
      if (!g.ok) return g;
      const pack = await makePack(tx, ctx, k, d, op, input);
      if (!pack.ok) return pack;
      const kept = await keepExport(tx, ctx, k, d, {
        op,
        tenantId: input.tenantId,
        kind: 'qa_pack',
        params: paramsOf(input),
        content: packContent(pack.value),
        eventType: 'noema.integ.ExportReady.v1',
      });
      return ok({ receipt: receiptView(kept.receipt), ...packView(pack.value), files: pack.value.files });
    });
    if (!r.ok) throw r.error;
    return r.value;
  };
  return run;
}

/** How integ.get_export makes a pack again from its receipt (`same`: the manifest's checksum is the receipt's). */
export function qaRegenerate(d: QaDeps): Regenerate {
  return async (tx, ctx, k, r) => {
    if (!(await featureOn(tx, r.tenantId, 'qa_exports')) || !(await featureOn(tx, r.tenantId, 'programmes'))) {
      await k.denied(tx, ctx, r.tenantId, 'integ.get_export', r.id, 'switched_off');
      return err(switchedOff('integ.get_export'));
    }
    const pack = await makePack(tx, ctx, k, d, 'integ.get_export', requestOf(r));
    if (!pack.ok) return pack;
    return ok(packContent(pack.value));
  };
}
