/**
 * ExamDiagnosisStore over cloud/sql/institutions/054_exam_diagnosis.sql (plan LX-EXAM, docs/adr/090), in the tenancy
 * transaction: row-level security names the person (a draft is the exam's staff's; the learner and their guardians read an
 * approved one); a map or a diagnosis leans on its exam by a foreign key. Changes are compare-and-swaps on the revision.
 * Statements are parameterised; structured values travel as jsonb.
 */
import type {
  CriterionDiagnosis,
  CriterionLink,
  DiagnosisMap,
  DistractorTag,
  LearnerDiagnosis,
  OutcomeDiagnosis,
} from '../../contracts/exam-diagnosis.ts';
import type { ExamDiagnosisStore } from '../../ports/exam-diagnosis.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const json = (v: unknown): unknown => (typeof v === 'string' ? (JSON.parse(v) as unknown) : v);
const asJson = (v: unknown): string => JSON.stringify(v);

interface MapRow {
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  distractors: unknown;
  criteria: unknown;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const MAP = 'tenant_id, exam_id, class_id, unit_id, distractors, criteria, updated_by, updated_at, revision';
const mapOf = (r: MapRow): DiagnosisMap =>
  Object.freeze({
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    distractors: json(r.distractors) as DistractorTag[],
    criteria: json(r.criteria) as CriterionLink[],
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface DiagnosisRow {
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  learner_id: string;
  finalised_at: Num;
  round: Num;
  comparable: boolean;
  outcomes: unknown;
  criteria: unknown;
  status: LearnerDiagnosis['status'];
  note: string | null;
  computed_by: string;
  computed_at: Num;
  approved_by: string | null;
  approved_at: Num | null;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const DIAGNOSIS =
  'tenant_id, exam_id, class_id, unit_id, learner_id, finalised_at, round, comparable, outcomes, criteria, status, note, computed_by, computed_at, approved_by, approved_at, updated_by, updated_at, revision';
const diagnosisOf = (r: DiagnosisRow): LearnerDiagnosis =>
  Object.freeze({
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    learnerId: r.learner_id,
    finalisedAt: Number(r.finalised_at),
    round: Number(r.round),
    comparable: r.comparable,
    outcomes: json(r.outcomes) as OutcomeDiagnosis[],
    criteria: json(r.criteria) as CriterionDiagnosis[],
    status: r.status,
    note: r.note,
    computedBy: r.computed_by,
    computedAt: Number(r.computed_at),
    approvedBy: r.approved_by,
    approvedAt: r.approved_at === null ? null : Number(r.approved_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

export function pgExamDiagnosisStore(tx: SqlClient): ExamDiagnosisStore {
  return {
    async map(tenantId, examId) {
      const rows = await tx.query<MapRow>(`select ${MAP} from inst.exam_diagnosis_maps where tenant_id = $1 and exam_id = $2`, [
        tenantId,
        examId,
      ]);
      return rows[0] ? mapOf(rows[0]) : null;
    },
    async saveMap(m, expected) {
      const values = [m.tenantId, m.examId, m.classId, m.unitId, asJson(m.distractors), asJson(m.criteria), m.updatedBy, m.updatedAt];
      const rows =
        expected === 0
          ? await tx.query<{ exam_id: string }>(
              `insert into inst.exam_diagnosis_maps (${MAP}) values ($1, $2, $3, $4, ($5::text)::jsonb, ($6::text)::jsonb, $7, $8, 1)
               on conflict (tenant_id, exam_id) do nothing returning exam_id`,
              values,
            )
          : await tx.query<{ exam_id: string }>(
              `update inst.exam_diagnosis_maps set class_id = $3, unit_id = $4, distractors = ($5::text)::jsonb, criteria = ($6::text)::jsonb,
                      updated_by = $7, updated_at = $8, revision = $9 + 1
                where tenant_id = $1 and exam_id = $2 and revision = $9 returning exam_id`,
              [...values, expected],
            );
      return rows.length === 1;
    },
    async diagnosis(tenantId, examId, learnerId) {
      const rows = await tx.query<DiagnosisRow>(
        `select ${DIAGNOSIS} from inst.exam_diagnoses where tenant_id = $1 and exam_id = $2 and learner_id = $3`,
        [tenantId, examId, learnerId],
      );
      return rows[0] ? diagnosisOf(rows[0]) : null;
    },
    async diagnoses(tenantId, examId) {
      const rows = await tx.query<DiagnosisRow>(
        `select ${DIAGNOSIS} from inst.exam_diagnoses where tenant_id = $1 and exam_id = $2 order by learner_id`,
        [tenantId, examId],
      );
      return rows.map(diagnosisOf);
    },
    async diagnosesOf(tenantId, learnerId) {
      const rows = await tx.query<DiagnosisRow>(
        `select ${DIAGNOSIS} from inst.exam_diagnoses where tenant_id = $1 and learner_id = $2 order by exam_id`,
        [tenantId, learnerId],
      );
      return rows.map(diagnosisOf);
    },
    async saveDiagnosis(x, expected) {
      const values = [
        x.tenantId,
        x.examId,
        x.classId,
        x.unitId,
        x.learnerId,
        x.finalisedAt,
        x.round,
        x.comparable,
        asJson(x.outcomes),
        asJson(x.criteria),
        x.status,
        x.note,
        x.computedBy,
        x.computedAt,
        x.approvedBy,
        x.approvedAt,
        x.updatedBy,
        x.updatedAt,
      ];
      const rows =
        expected === 0
          ? await tx.query<{ learner_id: string }>(
              `insert into inst.exam_diagnoses (${DIAGNOSIS})
               values ($1, $2, $3, $4, $5, $6, $7, $8, ($9::text)::jsonb, ($10::text)::jsonb, $11, $12, $13, $14, $15, $16, $17, $18, 1)
               on conflict (tenant_id, exam_id, learner_id) do nothing returning learner_id`,
              values,
            )
          : await tx.query<{ learner_id: string }>(
              `update inst.exam_diagnoses set class_id = $3, unit_id = $4, finalised_at = $6, round = $7, comparable = $8,
                      outcomes = ($9::text)::jsonb, criteria = ($10::text)::jsonb, status = $11, note = $12, computed_by = $13, computed_at = $14,
                      approved_by = $15, approved_at = $16, updated_by = $17, updated_at = $18, revision = $19 + 1
                where tenant_id = $1 and exam_id = $2 and learner_id = $5 and revision = $19 returning learner_id`,
              [...values, expected],
            );
      return rows.length === 1;
    },
  };
}
