/**
 * The school's learning aggregates (plan LX-INST, feature Ξ29, docs/adr/096).
 *
 *  · refreshProgrammeLearning (the worker): each tenant with a school structure and the switches on gets a run once a
 *    day, or within the hour of a refresh being asked for: the window (the term), the coverage of every outcome and the
 *    results of every unit above the classes, worked out by src/features/analytics/domain/programme.ts and kept with its
 *    event ProgrammeLearningRefreshed (counts only) in one transaction. One tenant's failure does not stop the others.
 *  · report.get_programme_learning: the goal coverage table (A, default), the heat map and the trend of a unit, and (the
 *    owner's B and C, phase-4 review S3-04) the misconceptions that persist and the pedagogy policies in force with the
 *    change of the unit's mastery while each was,
 *    for the tenant's managers and whoever's role in the unit or above it allows learning.overview (authorize(), audited
 *    when refused); behind the switches `school` and `programme_learning`. Read straight from the stored rows: no filter
 *    reaches the evidence, so no question can isolate a learner; outcomes in the school's order, units by name, never by a
 *    result.
 *  · requestProgrammeRefresh: the hook S1-REP's `report.refresh` calls (docs/adr/096, "What the integrator wires").
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { LearningOutcome } from '../../../contracts/planning.ts';
import {
  PROGRAMME_K as K,
  PROGRAMME_LIMITS as L,
  type CoverageRow,
  type ProgrammeRule,
  type ProgrammeRun,
  type ProgrammeView,
  type ResultCell,
} from '../../../contracts/programme.ts';
import type { OrgUnit } from '../../../contracts/school.ts';
import type { ProgrammeWork } from '../../../ports/programme.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { check } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { addDays, dayAt, instantOf, isTimeZone } from '../../planning/domain/schedule/time.ts';
import {
  bp,
  gapsOf,
  policyStretches,
  programmeCoverage,
  programmeMisconceptions,
  programmeResults,
  programmeWindow,
  withinLimit,
} from '../domain/programme.ts';

const iso = (t: number): string => new Date(t).toISOString();

/* ── the worker ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ProgrammeRefreshDeps {
  readonly work: ProgrammeWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** tenants asked for at a time (default 5) */
  readonly limit?: number;
  /** how long one pass may go on taking batches (default PROGRAMME_LIMITS.passMs) */
  readonly passMs?: number;
}

/**
 * One pass: the tenants due a run worked out again, a batch at a time for as long as the pass may go on, so the pass keeps
 * up with however many schools there are (phase-4 review S1-03); how many. A tenant that fails is stamped (ProgrammeWork.failed:
 * it waits and goes after the others, so it never holds up the rest) and reported after the others.
 */
export async function refreshProgrammeLearning(d: ProgrammeRefreshDeps): Promise<{ readonly tenants: number; readonly failed: number }> {
  const start = d.now();
  const tried = new Set<string>();
  let done = 0;
  let failed = 0;
  let failure: Error | null = null;
  while (d.now() - start < (d.passMs ?? L.passMs)) {
    const due = (await d.work.due(d.now(), L.refreshEveryMs, L.minGapMs, d.limit ?? 5)).filter(t => !tried.has(t));
    if (!due.length) break;
    for (const tenantId of due) {
      tried.add(tenantId);
      try {
        await refreshTenant(d, tenantId);
        done++;
      } catch (e) {
        failed++;
        failure ??= e instanceof Error ? e : new Error(String(e));
        await d.work.failed(tenantId, d.now());
      }
    }
  }
  if (failure !== null) throw failure;
  return { tenants: done, failed };
}

async function refreshTenant(d: ProgrammeRefreshDeps, tenantId: string): Promise<void> {
  const startedAt = d.now();
  const s = await d.work.sources(tenantId, L.maxOutcomes);
  const timeZone = isTimeZone(s.timeZone) ? s.timeZone : 'UTC';
  const ids = s.outcomes.slice(0, L.maxOutcomes).map(o => o.id);
  const w = programmeWindow(s.terms, dayAt(startedAt, timeZone), timeZone, startedAt);
  const end = w.ends[w.ends.length - 1] ?? w.start;
  const ev = await d.work.evidence(tenantId, w.start, end, L.maxAnswers, L.maxDiagnoses);
  const coverage = programmeCoverage({ ...s, timeZone }, ids);
  const res = programmeResults({ ...s, timeZone }, ev, w, ids);
  const kept = withinLimit(coverage, res.cells, w.weeks, L.maxCells);
  const misconceptions = programmeMisconceptions({ ...s, timeZone }, ev, w);
  const now = d.now();
  const run: ProgrammeRun = {
    tenantId,
    from: w.from,
    to: w.to,
    weeks: w.weeks,
    timeZone,
    term: w.term,
    units: s.units.filter(u => u.kind !== 'class').length,
    outcomes: ids.length,
    shown: res.shown,
    hidden: res.hidden,
    cut: s.outcomes.length > L.maxOutcomes || ev.cut || kept.cut,
    computedAt: now,
    requestedAt: null,
  };
  const event: CloudEvent = {
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/report',
    type: 'noema.report.ProgrammeLearningRefreshed.v1',
    subject: tenantId,
    time: iso(now),
    datacontenttype: 'application/json',
    tenantid: tenantId,
    data: {
      tenantId,
      from: run.from,
      to: run.to,
      weeks: run.weeks,
      units: run.units,
      outcomes: run.outcomes,
      shown: run.shown,
      hidden: run.hidden,
      cut: run.cut,
    },
  };
  await d.work.save(run, coverage, kept.cells, misconceptions, [event], startedAt);
}

/** The hook of S1-REP's `report.refresh`: ask for the tenant's next run now (false: the person may not). */
export const requestProgrammeRefresh = (tx: TenancyTx, tenantId: string, now: number): Promise<boolean> =>
  tx.programme.requestRefresh(tenantId, now);

/* ── the operation ──────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ProgrammeLearningDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
}

interface Input {
  readonly tenantId: string;
  readonly unitId?: string;
  readonly view?: ProgrammeView;
  readonly frameworkId?: string;
  readonly outcomeId?: string;
  readonly after?: string;
  readonly limit?: number;
}

export const programmeRule = (rule: ProgrammeRule, message: string, extra: Record<string, unknown> = {}): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, ...extra } });
const notFound = (entity: string, id: string): NoemaError =>
  new NoemaError('state.not_found', `no ${entity} ${id}`, { params: { entity } });

const unitView = (u: OrgUnit): Record<string, unknown> => ({
  id: u.id,
  name: u.name,
  kind: u.kind,
  ...(u.code !== null ? { code: u.code } : {}),
});
const outcomeView = (o: LearningOutcome): Record<string, unknown> => ({
  id: o.id,
  ...(o.code !== null ? { code: o.code } : {}),
  ...(o.frameworkId !== null ? { frameworkId: o.frameworkId } : {}),
  text: o.text,
});
const coverageView = (c: CoverageRow | undefined): Record<string, number> => ({
  classes: c?.classes ?? 0,
  syllabus: c?.syllabus ?? 0,
  planned: c?.planned ?? 0,
  taught: c?.taught ?? 0,
  assigned: c?.assigned ?? 0,
  examined: c?.examined ?? 0,
});
/** a cell at the end of the window, as a reader sees it: counts and shares, or only why it is held back */
const resultView = (c: ResultCell): Record<string, unknown> =>
  c.hidden !== null
    ? { hidden: c.hidden }
    : {
        n: c.n,
        counted: c.counted,
        mastered: c.mastered,
        developing: c.developing,
        notYet: c.notYet,
        shares: { mastered: bp(c.mastered, c.counted), developing: bp(c.developing, c.counted), notYet: bp(c.notYet, c.counted) },
        fromExams: c.exams,
        fromPractice: c.practice,
      };
const byName = (a: OrgUnit, b: OrgUnit): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1);

export function handleProgrammeLearningOperations(bus: OperationBus, d: ProgrammeLearningDeps): void {
  const OP = 'report.get_programme_learning';
  const refuse = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    target: string | null,
    rule: string,
    e: NoemaError,
  ): Promise<Result<never>> => {
    await tx.audit.append(
      { tenantId, action: OP, target, outcome: 'denied', reasons: [rule], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
    return err(e);
  };

  bus.handle(OP, async (input: Input, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const view: ProgrammeView = input.view ?? 'coverage';
    const limit = Math.min(input.limit ?? L.pageDefault, L.pageMax);
    return d.transact(person, async tx => {
      const tenantId = input.tenantId;
      const member = await check(tx, person, 'tenant.read', { tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!member.ok) return member;
      if (!(await featureOn(tx, tenantId, 'school')) || !(await featureOn(tx, tenantId, 'programme_learning')))
        return refuse(tx, ctx, tenantId, null, 'switched_off', switchedOff(OP));
      const units = await tx.school.units(tenantId, { archived: false });
      const unit = input.unitId !== undefined ? units.find(u => u.id === input.unitId) : units.find(u => u.parentId === null);
      if (!unit) return refuse(tx, ctx, tenantId, input.unitId ?? null, 'not_found', notFound('unit', input.unitId ?? 'root'));
      // the managers everywhere; whoever's role in the unit or above it allows learning.overview (refusals audited)
      const may = await check(tx, person, 'learning.overview', { tenantId, unitId: unit.id }, { now }, 'unit', ctx.correlationId);
      if (!may.ok) return may;
      if (unit.kind === 'class' && view !== 'coverage')
        return refuse(
          tx,
          ctx,
          tenantId,
          unit.id,
          'class_unit',
          programmeRule('class_unit', 'A class’s results are never shown on their own: choose the unit above it.'),
        );

      // the outcomes asked for: one, or a page in the school's order
      let page: readonly LearningOutcome[] = [];
      let next: string | null = null;
      if (input.outcomeId !== undefined) {
        page = await tx.plans.outcomesById(tenantId, [input.outcomeId]);
        if (!page.length)
          return refuse(
            tx,
            ctx,
            tenantId,
            input.outcomeId,
            'outcome_unknown',
            programmeRule('outcome_unknown', 'There’s no such learning outcome in your school.'),
          );
      }
      if (input.frameworkId !== undefined && !(await tx.plans.frameworks(tenantId)).some(f => f.id === input.frameworkId))
        return refuse(
          tx,
          ctx,
          tenantId,
          input.frameworkId,
          'framework_unknown',
          programmeRule('framework_unknown', 'There’s no such framework of outcomes in your school.'),
        );
      if ((view === 'coverage' || view === 'heatmap') && input.outcomeId === undefined) {
        let after;
        if (input.after !== undefined) {
          const [o] = await tx.plans.outcomesById(tenantId, [input.after]);
          if (!o)
            return refuse(
              tx,
              ctx,
              tenantId,
              input.after,
              'cursor_unknown',
              programmeRule('cursor_unknown', 'That page no longer exists: start again from the first.'),
            );
          after = { frameworkId: o.frameworkId ?? '', code: o.code ?? '', madeAt: o.madeAt, id: o.id };
        }
        const got = await tx.plans.outcomes(tenantId, {
          ...(input.frameworkId !== undefined ? { frameworkId: input.frameworkId } : {}),
          ...(after ? { after } : {}),
          limit: limit + 1,
        });
        page = got.slice(0, limit);
        next = got.length > limit ? (page[page.length - 1]?.id ?? null) : null;
      }

      const run = await tx.programme.run(tenantId);
      const head = { view, unit: unitView(unit) };
      if (!run) return ok({ data: { ...head, pending: true } });
      const runView = {
        from: run.from,
        to: run.to,
        weeks: run.weeks,
        term: run.term,
        timeZone: run.timeZone,
        computedAt: iso(run.computedAt),
        stale: run.computedAt < now - L.staleMs,
        cut: run.cut,
        refreshAsked: run.requestedAt !== null,
      };
      const ids = page.map(o => o.id);
      const more = next !== null ? { next } : {};

      if (view === 'coverage') {
        const [cov, cells] = await Promise.all([
          tx.programme.coverage(tenantId, [unit.id], ids),
          tx.programme.cells(tenantId, [unit.id], [...ids, ''], run.weeks),
        ]);
        const covOf = new Map(cov.map(c => [c.outcomeId, c]));
        const cellOf = new Map(cells.map(c => [c.outcomeId, c]));
        const outcomes = page.map(o => {
          const c = covOf.get(o.id);
          const cell = cellOf.get(o.id);
          // a class unit's own rows say only what covers it: it has no results, so no gap of evidence is told for it
          const gaps = gapsOf(c, cell).filter(g => unit.kind !== 'class' || (g !== 'no_evidence' && g !== 'low_mastery'));
          return { outcome: outcomeView(o), ...coverageView(c), ...(cell ? { result: resultView(cell) } : {}), gaps };
        });
        const all = cellOf.get('');
        let byClass: Record<string, unknown>[] | undefined;
        if (input.outcomeId !== undefined && unit.kind !== 'class') {
          const below = new Set((await tx.school.descendants(tenantId, unit.id)).map(x => x.unitId));
          const classes = units.filter(u => u.kind === 'class' && below.has(u.id)).sort(byName);
          const rows = new Map(
            (
              await tx.programme.coverage(
                tenantId,
                classes.map(u => u.id),
                ids,
              )
            ).map(c => [c.unitId, c]),
          );
          byClass = classes.map(u => {
            const c = rows.get(u.id);
            return { unit: unitView(u), ...coverageView(c), classes: 1 };
          });
        }
        return ok({
          data: {
            ...head,
            run: runView,
            pending: false,
            outcomes,
            ...(all ? { all: resultView(all) } : {}),
            ...(byClass ? { byClass } : {}),
            ...more,
          },
        });
      }

      if (view === 'heatmap') {
        const rows = [unit, ...units.filter(u => u.parentId === unit.id && u.kind !== 'class').sort(byName)];
        const rowIds = rows.map(u => u.id);
        const [cov, cells] = await Promise.all([
          tx.programme.coverage(tenantId, rowIds, ids),
          tx.programme.cells(tenantId, rowIds, ids, run.weeks),
        ]);
        const covOf = new Map(cov.map(c => [`${c.unitId}\u0000${c.outcomeId}`, c]));
        const cellOf = new Map(cells.map(c => [`${c.unitId}\u0000${c.outcomeId}`, c]));
        const out: Record<string, unknown>[] = [];
        for (const u of rows)
          for (const o of page) {
            const c = covOf.get(`${u.id}\u0000${o.id}`);
            const cell = cellOf.get(`${u.id}\u0000${o.id}`);
            out.push({
              unitId: u.id,
              outcomeId: o.id,
              classes: c?.classes ?? 0,
              taught: bp(c?.taught ?? 0, c?.classes ?? 0),
              ...(cell ? (cell.hidden !== null ? { hidden: cell.hidden } : { n: cell.n, mastered: bp(cell.mastered, cell.counted) }) : {}),
            });
          }
        return ok({
          data: { ...head, run: runView, pending: false, units: rows.map(unitView), columns: page.map(outcomeView), cells: out, ...more },
        });
      }

      if (view === 'misconceptions') {
        // the unit's rows, the most widely seen first; held back ones keep only their reason
        const rows = await tx.programme.misconceptions(tenantId, [unit.id]);
        return ok({
          data: {
            ...head,
            run: runView,
            pending: false,
            misconceptions: rows.map(m =>
              m.hidden !== null
                ? { code: m.code, hidden: m.hidden }
                : {
                    code: m.code,
                    classes: m.classes,
                    ofClasses: m.ofClasses,
                    counted: m.counted,
                    seen: m.seen,
                    // how many still show it is a number about learners too: shown when none or at least K do, else
                    // only that they are fewer than K (review S2-R2-09)
                    ...(m.still === 0 || m.still >= K ? { still: m.still, stillShare: bp(m.still, m.seen) } : { stillFew: true }),
                  },
            ),
          },
        });
      }

      if (view === 'policies') {
        // the policies in force week by week (ADR 064) and the unit's mastery over each stretch: every outcome together
        const [policies, cells] = await Promise.all([tx.policy.policies(tenantId), tx.programme.cells(tenantId, [unit.id], [''], null)]);
        // each week's end, the last clamped to the window's end as the run's window was (programmeWindow; review S2-R2-12):
        // a policy published after the window is never in force in it
        const last = Math.min(instantOf(addDays(run.to, 1), '00:00', run.timeZone), run.computedAt);
        const ends = Array.from({ length: run.weeks }, (_, i) =>
          Math.min(instantOf(addDays(run.from, 7 * (i + 1)), '00:00', run.timeZone), last),
        );
        const stretches = policyStretches(
          policies.map(p => ({ id: p.id, publishedAt: p.publishedAt })),
          ends,
          cells,
        );
        return ok({
          data: {
            ...head,
            run: runView,
            pending: false,
            policies: stretches.map(x => ({
              policy: x.policy,
              from: addDays(run.from, 7 * (x.fromWeek - 1)),
              weeks: x.toWeek - x.fromWeek + 1,
              ...(x.hidden !== null
                ? { hidden: x.hidden }
                : x.startBp !== null && x.endBp !== null
                  ? { startBp: x.startBp, endBp: x.endBp, change: x.endBp - x.startBp }
                  : {}),
            })),
          },
        });
      }

      // trend: every outcome together and, when asked, one outcome; week by week for the fixed cohort
      const wanted = ['', ...ids];
      const cells = await tx.programme.cells(tenantId, [unit.id], wanted, null);
      const series = wanted
        .map(o => {
          const mine = cells.filter(c => c.outcomeId === o).sort((a, b) => a.week - b.week);
          if (!mine.length) return null;
          const held = mine.find(c => c.hidden !== null);
          if (held) return { outcomeId: o, hidden: held.hidden, weeks: [] };
          return {
            outcomeId: o,
            n: mine[0]?.n ?? 0,
            counted: mine[0]?.counted ?? 0,
            weeks: mine.map(c => ({
              week: c.week,
              from: addDays(run.from, 7 * (c.week - 1)),
              mastered: c.mastered,
              developing: c.developing,
              notYet: c.notYet,
              none: c.none,
            })),
          };
        })
        .filter(x => x !== null);
      return ok({ data: { ...head, run: runView, pending: false, ...(page.length ? { columns: page.map(outcomeView) } : {}), series } });
    });
  });
}
