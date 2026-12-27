/**
 * The school's learning aggregates in memory (plan LX-INST, docs/adr/096), as cloud/sql/institutions/059_programme_learning.sql:
 * the run, coverage and result cells read by the generated row rules (policyOf), a refresh asked for by a manager or
 * whoever may overview the root unit, and the worker's functions (the tenants due, their structure and evidence, saving a
 * run). Its tables live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';
import type { Assignment } from '../../contracts/assignments.ts';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Enrolment } from '../../contracts/enrolment.ts';
import type { LearnerDiagnosis } from '../../contracts/exam-diagnosis.ts';
import type { Exam, ExamPlan } from '../../contracts/exams.ts';
import type { FeatureSwitch } from '../../contracts/features.ts';
import type { OrgSettings } from '../../contracts/org.ts';
import type { LearningOutcome, LessonPlan, OutcomeMap } from '../../contracts/planning.ts';
import type {
  CoverageRow,
  MisconceptionRow,
  ProgrammeAnswer,
  ProgrammeDiagnosis,
  ProgrammeRun,
  ProgrammeSources,
  ResultCell,
} from '../../contracts/programme.ts';
import type { Syllabus } from '../../contracts/schedule.ts';
import type { CalendarPeriod, ClassStaff, OrgUnit } from '../../contracts/school.ts';
import { stampTime, type SharedEvent } from '../../contracts/share.ts';
import type { RelationTuple } from '../../ports/access.ts';
import type { ProgrammeLearningStore, ProgrammeWork } from '../../ports/programme.ts';

export interface ProgrammeLearningTables {
  programmeRuns: Map<string, ProgrammeRun>;
  programmeCoverage: CoverageRow[];
  programmeCells: ResultCell[];
  /** the worker's record of failed runs (inst.programme_failures): when, and how many in a row */
  programmeFailures: Map<string, { readonly failedAt: number; readonly failures: number }>;
  programmeMisconceptions: MisconceptionRow[];
}

export const emptyProgrammeLearningTables = (): ProgrammeLearningTables => ({
  programmeRuns: new Map(),
  programmeCoverage: [],
  programmeCells: [],
  programmeFailures: new Map(),
  programmeMisconceptions: [],
});
/** A copy of the tables (a unit of work's rollback point). */
export const copyProgrammeLearningTables = (t: ProgrammeLearningTables): ProgrammeLearningTables => ({
  programmeRuns: new Map(t.programmeRuns),
  programmeCoverage: [...t.programmeCoverage],
  programmeCells: [...t.programmeCells],
  programmeFailures: new Map(t.programmeFailures),
  programmeMisconceptions: [...t.programmeMisconceptions],
});

/** what the worker reads, as the memory tenancy keeps it */
interface Sources extends ProgrammeLearningTables {
  orgUnits: Map<string, OrgUnit>;
  spaces: Map<string, ClassSpace>;
  enrolments: Enrolment[];
  classStaff: ClassStaff[];
  relations: RelationTuple[];
  learningOutcomes: LearningOutcome[];
  outcomeMaps: OutcomeMap[];
  lessonPlans: Map<string, LessonPlan>;
  assignments: Map<string, Assignment>;
  exams: Map<string, Exam>;
  examPlans: Map<string, ExamPlan>;
  examDiagnoses: Map<string, LearnerDiagnosis>;
  syllabi: Map<string, Syllabus>;
  itemStats: { tenantId: string; classId: string | null; subject: string; item: string; voided: boolean }[];
  calendarPeriods: CalendarPeriod[];
  orgSettings: Map<string, OrgSettings>;
  featureSwitches: Map<string, FeatureSwitch>;
  platformSettings: Map<string, unknown>;
  sharedEvents: SharedEvent[];
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const rootOf = (t: Sources, tenantId: string): OrgUnit | undefined =>
  [...t.orgUnits.values()].find(u => u.tenantId === tenantId && u.parentId === null && u.status === 'active');

export function programmeFor(db: { t: Sources }, f: RowFacts): ProgrammeLearningStore {
  const pr = policyOf('programme_runs');
  const pc = policyOf('programme_coverage');
  const pl = policyOf('programme_cells');
  const pm = policyOf('programme_misconceptions');
  const row = (x: { tenantId: string; unitId?: string }) => ({ tenant_id: x.tenantId, unit_id: x.unitId ?? null });
  return {
    run(tenantId) {
      const r = db.t.programmeRuns.get(tenantId);
      return Promise.resolve(r && rowAllowed(pr.select, row(r), f) ? r : null);
    },
    coverage(tenantId, unitIds, outcomeIds) {
      const us = new Set(unitIds);
      const os = new Set(outcomeIds);
      return Promise.resolve(
        db.t.programmeCoverage
          .filter(c => c.tenantId === tenantId && us.has(c.unitId) && os.has(c.outcomeId) && rowAllowed(pc.select, row(c), f))
          .sort((a, b) => cmp(a.unitId, b.unitId) || cmp(a.outcomeId, b.outcomeId)),
      );
    },
    cells(tenantId, unitIds, outcomeIds, week) {
      const us = new Set(unitIds);
      const os = new Set(outcomeIds);
      return Promise.resolve(
        db.t.programmeCells
          .filter(
            c =>
              c.tenantId === tenantId &&
              us.has(c.unitId) &&
              os.has(c.outcomeId) &&
              (week === null || c.week === week) &&
              rowAllowed(pl.select, row(c), f),
          )
          .sort((a, b) => cmp(a.unitId, b.unitId) || cmp(a.outcomeId, b.outcomeId) || a.week - b.week),
      );
    },
    misconceptions(tenantId, unitIds) {
      const us = new Set(unitIds);
      return Promise.resolve(
        db.t.programmeMisconceptions
          .filter(m => m.tenantId === tenantId && us.has(m.unitId) && rowAllowed(pm.select, row(m), f))
          .sort((a, b) => cmp(a.unitId, b.unitId) || b.classes - a.classes || b.still - a.still || cmp(a.code, b.code)),
      );
    },
    requestRefresh(tenantId, at) {
      // as inst.programme_request_refresh: a manager, or whoever may overview the school's root unit
      const root = rootOf(db.t, tenantId);
      if (!f.holds(tenantId, ['owner', 'admin']) && !(root && f.mayInUnit(tenantId, root.id, 'learning.overview')))
        return Promise.resolve(false);
      const r = db.t.programmeRuns.get(tenantId);
      if (r && r.requestedAt === null) db.t.programmeRuns.set(tenantId, { ...r, requestedAt: at });
      return Promise.resolve(true);
    },
  };
}

/** The worker's side, over the tables; `inUnit` runs the save in a unit of work and gives it the outbox. */
export function programmeWorkOver(
  db: { t: Sources },
  inUnit: (work: (append: (e: readonly CloudEvent[]) => Promise<void>) => Promise<void>) => Promise<void>,
): ProgrammeWork {
  const off = (tenantId: string, feature: string): boolean =>
    db.t.platformSettings.get(`${feature}.enabled`) === false || db.t.featureSwitches.get(`${tenantId}\u0000${feature}`)?.enabled === false;
  return {
    due(now, everyMs, minGapMs, limit) {
      const tenants = [
        ...new Set([...db.t.orgUnits.values()].filter(u => u.parentId === null && u.status === 'active').map(u => u.tenantId)),
      ];
      const after = (x: { r: ProgrammeRun | undefined; f: { failedAt: number } | undefined }): number =>
        Math.max(x.r?.computedAt ?? -1, x.f?.failedAt ?? -1);
      const due = tenants
        .filter(t => !off(t, 'school') && !off(t, 'programme_learning'))
        .map(t => ({ t, r: db.t.programmeRuns.get(t), f: db.t.programmeFailures.get(t) }))
        .filter(({ f }) => !f || f.failedAt <= now - minGapMs)
        .filter(({ r }) => !r || r.computedAt <= now - everyMs || (r.requestedAt !== null && r.computedAt <= now - minGapMs))
        .sort((a, b) => after(a) - after(b) || cmp(a.t, b.t));
      return Promise.resolve(due.slice(0, Math.max(1, limit)).map(x => x.t));
    },
    sources(tenantId, maxOutcomes) {
      const t = db.t;
      const units = [...t.orgUnits.values()]
        .filter(u => u.tenantId === tenantId && u.status === 'active')
        .sort((a, b) => cmp(a.id, b.id))
        .map(u => ({ id: u.id, parentId: u.parentId, kind: u.kind, classId: u.classId }));
      const classIds = new Set(units.flatMap(u => (u.classId !== null ? [u.classId] : [])));
      const teachers: { classId: string; personId: string }[] = [];
      for (const c of classIds) {
        const space = t.spaces.get(c);
        const ps = new Set<string>();
        if (space) {
          ps.add(space.createdBy);
          for (const r of t.relations)
            if (r.tenantId === tenantId && r.relation === 'co_teacher' && r.objectId === space.createdBy) ps.add(r.subjectId);
        }
        for (const e of t.enrolments)
          if (e.tenantId === tenantId && e.classId === c && e.role === 'teacher' && e.until === null) ps.add(e.personId);
        for (const s of t.classStaff) if (s.tenantId === tenantId && s.classId === c && s.role === 'coteacher') ps.add(s.personId);
        for (const p of [...ps].sort()) teachers.push({ classId: c, personId: p });
      }
      const outcomes = t.learningOutcomes
        .filter(o => o.tenantId === tenantId)
        .sort(
          (a, b) =>
            cmp(a.frameworkId ?? '', b.frameworkId ?? '') || cmp(a.code ?? '', b.code ?? '') || a.madeAt - b.madeAt || cmp(a.id, b.id),
        )
        .slice(0, maxOutcomes + 1)
        .map(o => ({ id: o.id }));
      const maps = t.outcomeMaps
        .filter(m => m.tenantId === tenantId && m.kind === 'item' && m.subject !== null && m.item !== null)
        .map(m => ({ outcomeId: m.outcomeId, subject: m.subject ?? '', item: m.item ?? '' }));
      const plans = [...t.lessonPlans.values()]
        .filter(p => p.tenantId === tenantId && p.status === 'published' && p.classId !== null)
        .map(p => ({ classId: p.classId ?? '', outcomes: [...p.outcomes] }));
      const assignments = [...t.assignments.values()]
        .filter(a => a.tenantId === tenantId && a.status === 'published' && a.source.kind === 'pack')
        .map(a => {
          const s = a.source as Extract<Assignment['source'], { kind: 'pack' }>;
          return {
            classId: a.classId,
            subject: s.packId,
            items: [...s.items],
            whole: s.chapter === null && s.section === null && s.items.length === 0,
          };
        });
      const exams = [...t.exams.values()]
        .filter(e => e.tenantId === tenantId && e.status !== 'cancelled')
        .map(e => ({
          classId: e.classId,
          unitId: e.unitId,
          outcomes: [...new Set((t.examPlans.get(`${tenantId}\u0000${e.id}`)?.blueprint?.cells ?? []).map(c => c.outcomeId))].sort(),
        }));
      const syllabus = [...t.syllabi.values()]
        .filter(s => s.tenantId === tenantId)
        .flatMap(s => s.steps.map(st => ({ classId: s.classId, stepId: st.stepId })));
      const voided = t.itemStats
        .filter(x => x.tenantId === tenantId && x.voided)
        .map(x => ({ classId: x.classId, subject: x.subject, item: x.item }));
      const root = rootOf(t, tenantId);
      const terms = t.calendarPeriods
        .filter(p => p.tenantId === tenantId && root && p.unitId === root.id && p.kind === 'term')
        .map(p => ({ startsOn: p.startsOn, endsOn: p.endsOn, status: p.status ?? 'planned' }));
      const sources: ProgrammeSources = {
        tenantId,
        timeZone: t.orgSettings.get(tenantId)?.timeZone ?? 'UTC',
        units,
        teachers,
        outcomes,
        maps,
        plans,
        assignments,
        exams,
        syllabus,
        voided,
        terms,
      };
      return Promise.resolve(sources);
    },
    evidence(tenantId, from, to, maxAnswers, maxDiagnoses) {
      const t = db.t;
      const mapped = new Set(
        t.outcomeMaps.filter(m => m.tenantId === tenantId && m.kind === 'item').map(m => `${m.subject ?? ''}\u0000${m.item ?? ''}`),
      );
      const all: ProgrammeAnswer[] = [];
      for (const e of t.sharedEvents) {
        if (
          e.tenantId !== tenantId ||
          e.type !== 'answer.given' ||
          e.detail !== 'raw' ||
          e.classId === null ||
          e.subject === null ||
          e.item === null
        )
          continue;
        if (!mapped.has(`${e.subject}\u0000${e.item}`)) continue;
        const s = stampTime(e.hlc);
        const at = Number.isFinite(s) ? s : e.receivedAt;
        if (at < from || at >= to) continue;
        all.push({ classId: e.classId, personId: e.personId, subject: e.subject, item: e.item, at, ok: e.data['ok'] === true });
      }
      all.sort((a, b) => a.at - b.at || cmp(a.personId, b.personId) || cmp(a.item, b.item));
      const dx: ProgrammeDiagnosis[] = [...t.examDiagnoses.values()]
        .filter(
          d => d.tenantId === tenantId && d.status === 'approved' && d.classId !== null && d.finalisedAt >= from && d.finalisedAt < to,
        )
        .sort((a, b) => a.finalisedAt - b.finalisedAt || cmp(a.learnerId, b.learnerId) || cmp(a.examId, b.examId))
        .map(d => ({
          classId: d.classId ?? '',
          learnerId: d.learnerId,
          at: d.finalisedAt,
          outcomes: d.outcomes.map(o => ({ outcomeId: o.outcomeId, state: o.state })),
          misconceptions: [...new Set(d.outcomes.flatMap(o => o.misconceptions.map(m => m.misconception)))].sort(),
        }));
      const cut = all.length > maxAnswers || dx.length > maxDiagnoses;
      return Promise.resolve({
        answers: all.length > maxAnswers ? all.slice(all.length - maxAnswers) : all,
        diagnoses: dx.length > maxDiagnoses ? dx.slice(dx.length - maxDiagnoses) : dx,
        cut,
      });
    },
    save(run, coverage, cells, misconceptions, events, startedAt) {
      return inUnit(async append => {
        const asked = db.t.programmeRuns.get(run.tenantId)?.requestedAt ?? null;
        db.t.programmeRuns.set(run.tenantId, { ...run, requestedAt: asked !== null && asked > startedAt ? asked : null });
        db.t.programmeCoverage = [...db.t.programmeCoverage.filter(c => c.tenantId !== run.tenantId), ...coverage];
        db.t.programmeCells = [...db.t.programmeCells.filter(c => c.tenantId !== run.tenantId), ...cells];
        db.t.programmeFailures.delete(run.tenantId);
        db.t.programmeMisconceptions = [...db.t.programmeMisconceptions.filter(c => c.tenantId !== run.tenantId), ...misconceptions];
        if (events.length) await append(events);
      });
    },
    failed(tenantId, now) {
      db.t.programmeFailures.set(tenantId, { failedAt: now, failures: (db.t.programmeFailures.get(tenantId)?.failures ?? 0) + 1 });
      return Promise.resolve();
    },
  };
}
