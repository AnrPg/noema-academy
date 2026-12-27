/**
 * The school's learning aggregates over cloud/sql/institutions/059_programme_learning.sql (plan LX-INST, docs/adr/096).
 * pgProgrammeLearningStore reads the run, coverage and cells in the tenancy transaction (row-level security names the person) and
 * asks for a refresh through inst.programme_request_refresh; pgProgrammeWork is the worker's, through the functions
 * refused to a person, and saves a run with its event in one transaction. Statements are parameterised; rows travel as JSON.
 * The misconception rows (phase-4 review S3-04) live in cloud/sql/institutions/065_programme_misconceptions.sql.
 */
import type {
  CoverageRow,
  HiddenReason,
  MisconceptionRow,
  ProgrammeDiagnosis,
  ProgrammeRun,
  ProgrammeSources,
  ProgrammeState,
  ResultCell,
} from '../../contracts/programme.ts';
import type { ProgrammeLearningStore, ProgrammeWork } from '../../ports/programme.ts';
import type { SqlClient } from '../../ports/sql.ts';
import { pgOutbox } from './dispatch.ts';

interface RunRow {
  tenant_id: string;
  from_day: string;
  to_day: string;
  weeks: number;
  time_zone: string;
  term: boolean;
  units: number;
  outcomes: number;
  shown: number;
  hidden: number;
  cut: boolean;
  computed_at: number | string;
  requested_at: number | string | null;
}
const runOf = (r: RunRow): ProgrammeRun => ({
  tenantId: r.tenant_id,
  from: r.from_day,
  to: r.to_day,
  weeks: r.weeks,
  timeZone: r.time_zone,
  term: r.term,
  units: r.units,
  outcomes: r.outcomes,
  shown: r.shown,
  hidden: r.hidden,
  cut: r.cut,
  computedAt: Number(r.computed_at),
  requestedAt: r.requested_at === null ? null : Number(r.requested_at),
});
const RUN = `tenant_id, from_day::text as from_day, to_day::text as to_day, weeks, time_zone, term, units, outcomes, shown, hidden, cut,
  computed_at, requested_at`;

interface CoverageDbRow {
  tenant_id: string;
  unit_id: string;
  outcome_id: string;
  classes: number;
  syllabus: number;
  planned: number;
  taught: number;
  assigned: number;
  examined: number;
}
const coverageOf = (r: CoverageDbRow): CoverageRow => ({
  tenantId: r.tenant_id,
  unitId: r.unit_id,
  outcomeId: r.outcome_id,
  classes: r.classes,
  syllabus: r.syllabus,
  planned: r.planned,
  taught: r.taught,
  assigned: r.assigned,
  examined: r.examined,
});

interface CellRow {
  tenant_id: string;
  unit_id: string;
  outcome_id: string;
  week: number;
  n: number;
  counted: number;
  mastered: number;
  developing: number;
  not_yet: number;
  none: number;
  exams: number;
  practice: number;
  hidden: HiddenReason | null;
}
const cellOf = (r: CellRow): ResultCell => ({
  tenantId: r.tenant_id,
  unitId: r.unit_id,
  outcomeId: r.outcome_id,
  week: r.week,
  n: r.n,
  counted: r.counted,
  mastered: r.mastered,
  developing: r.developing,
  notYet: r.not_yet,
  none: r.none,
  exams: r.exams,
  practice: r.practice,
  hidden: r.hidden,
});

interface MisconceptionDbRow {
  tenant_id: string;
  unit_id: string;
  code: string;
  classes: number;
  of_classes: number;
  counted: number;
  seen: number;
  still: number;
  hidden: HiddenReason | null;
}
const misconceptionOf = (r: MisconceptionDbRow): MisconceptionRow => ({
  tenantId: r.tenant_id,
  unitId: r.unit_id,
  code: r.code,
  classes: r.classes,
  ofClasses: r.of_classes,
  counted: r.counted,
  seen: r.seen,
  still: r.still,
  hidden: r.hidden,
});

export function pgProgrammeLearningStore(tx: SqlClient): ProgrammeLearningStore {
  return {
    async run(tenantId) {
      const rows = await tx.query<RunRow>(`select ${RUN} from inst.programme_runs where tenant_id = $1`, [tenantId]);
      return rows[0] ? runOf(rows[0]) : null;
    },
    async coverage(tenantId, unitIds, outcomeIds) {
      if (!unitIds.length || !outcomeIds.length) return [];
      const rows = await tx.query<CoverageDbRow>(
        `select * from inst.programme_coverage
          where tenant_id = $1 and unit_id = any ($2::text[]) and outcome_id = any ($3::text[])
          order by unit_id, outcome_id`,
        [tenantId, [...unitIds], [...outcomeIds]],
      );
      return rows.map(coverageOf);
    },
    async cells(tenantId, unitIds, outcomeIds, week) {
      if (!unitIds.length || !outcomeIds.length) return [];
      const rows = await tx.query<CellRow>(
        `select * from inst.programme_cells
          where tenant_id = $1 and unit_id = any ($2::text[]) and outcome_id = any ($3::text[]) and ($4::integer is null or week = $4)
          order by unit_id, outcome_id, week`,
        [tenantId, [...unitIds], [...outcomeIds], week],
      );
      return rows.map(cellOf);
    },
    async misconceptions(tenantId, unitIds) {
      if (!unitIds.length) return [];
      const rows = await tx.query<MisconceptionDbRow>(
        `select * from inst.programme_misconceptions
          where tenant_id = $1 and unit_id = any ($2::text[])
          order by unit_id, classes desc, still desc, code`,
        [tenantId, [...unitIds]],
      );
      return rows.map(misconceptionOf);
    },
    async requestRefresh(tenantId, at) {
      const rows = await tx.query<{ ok: boolean }>('select inst.programme_request_refresh($1, $2) as ok', [tenantId, at]);
      return rows[0]?.ok === true;
    },
  };
}

export function pgProgrammeWork(sql: SqlClient): ProgrammeWork {
  return {
    async due(now, everyMs, minGapMs, limit) {
      const rows = await sql.query<{ tenant_id: string }>('select tenant_id from inst.programme_due($1, $2, $3, $4)', [
        now,
        everyMs,
        minGapMs,
        limit,
      ]);
      return rows.map(r => r.tenant_id);
    },
    async failed(tenantId, now) {
      await sql.query('select inst.programme_failed($1, $2)', [tenantId, now]);
    },
    async sources(tenantId, maxOutcomes) {
      const rows = await sql.query<{ s: ProgrammeSources }>('select inst.programme_sources($1, $2) as s', [tenantId, maxOutcomes]);
      const s = rows[0]?.s;
      if (!s) throw new Error('no sources');
      return s;
    },
    async evidence(tenantId, from, to, maxAnswers, maxDiagnoses) {
      const [answers, diagnoses, codes] = await Promise.all([
        sql.query<{ class_id: string; person_id: string; subject: string; item: string; at: number | string; ok: boolean }>(
          'select * from inst.programme_answers($1, $2, $3, $4)',
          [tenantId, from, to, maxAnswers],
        ),
        sql.query<{
          class_id: string;
          learner_id: string;
          at: number | string;
          outcomes: { outcomeId: string; state: string }[];
        }>('select * from inst.programme_diagnoses($1, $2, $3, $4)', [tenantId, from, to, maxDiagnoses]),
        // the misconception codes of the same diagnoses, in the same order (065_programme_misconceptions.sql)
        sql.query<{ learner_id: string; at: number | string; codes: string[] | null }>(
          'select * from inst.programme_misconception_codes($1, $2, $3, $4)',
          [tenantId, from, to, maxDiagnoses],
        ),
      ]);
      const codesAt = (i: number, r: { learner_id: string; at: number | string }): string[] => {
        const c = codes[i];
        return c && c.learner_id === r.learner_id && Number(c.at) === Number(r.at) ? (c.codes ?? []) : [];
      };
      // newest first, one more than the limit: the extra one says the window was cut
      const a = answers.slice(0, maxAnswers).reverse();
      const d = diagnoses
        .slice(0, maxDiagnoses)
        .map((r, i) => ({ ...r, misconceptions: codesAt(i, r) }))
        .reverse();
      return {
        answers: a.map(r => ({ classId: r.class_id, personId: r.person_id, subject: r.subject, item: r.item, at: Number(r.at), ok: r.ok })),
        diagnoses: d.map((r): ProgrammeDiagnosis => ({
          classId: r.class_id,
          learnerId: r.learner_id,
          at: Number(r.at),
          outcomes: r.outcomes.map(o => ({ outcomeId: o.outcomeId, state: o.state as ProgrammeState | 'no_evidence' })),
          misconceptions: r.misconceptions,
        })),
        cut: answers.length > maxAnswers || diagnoses.length > maxDiagnoses,
      };
    },
    async save(run, coverage, cells, misconceptions, events, startedAt) {
      await sql.transaction(async tx => {
        await tx.query('select inst.programme_save($1, ($2::text)::jsonb, ($3::text)::jsonb, ($4::text)::jsonb)', [
          run.tenantId,
          JSON.stringify({ ...run, startedAt }),
          JSON.stringify(coverage),
          JSON.stringify(cells),
        ]);
        await tx.query('select inst.programme_save_misconceptions($1, ($2::text)::jsonb)', [run.tenantId, JSON.stringify(misconceptions)]);
        if (events.length) await pgOutbox(tx).append(events);
      });
    },
  };
}
