/**
 * ExamDiagnosisStore in memory, as cloud/sql/institutions/054_exam_diagnosis.sql: the generated row rules (policyOf), the
 * keys (a map or a diagnosis leans on its exam), compare-and-swap on the revision. Its tables live in the memory tenancy's
 * (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { DiagnosisMap, LearnerDiagnosis } from '../../contracts/exam-diagnosis.ts';
import type { Exam } from '../../contracts/exams.ts';
import type { ExamDiagnosisStore } from '../../ports/exam-diagnosis.ts';

export interface ExamDiagnosisTables {
  /** key: tenant \u0000 exam */
  examDiagnosisMaps: Map<string, DiagnosisMap>;
  /** key: tenant \u0000 exam \u0000 learner */
  examDiagnoses: Map<string, LearnerDiagnosis>;
}

export const emptyExamDiagnosisTables = (): ExamDiagnosisTables => ({ examDiagnosisMaps: new Map(), examDiagnoses: new Map() });

/** A copy of the diagnosis tables (a unit of work's rollback point). */
export const copyExamDiagnosisTables = (t: ExamDiagnosisTables): ExamDiagnosisTables => ({
  examDiagnosisMaps: new Map(t.examDiagnosisMaps),
  examDiagnoses: new Map(t.examDiagnoses),
});

const k = (...parts: string[]): string => parts.join('\u0000');
const freeze = <T extends object>(x: T): T => Object.freeze(structuredClone(x));

export function examDiagnosisFor(db: { t: ExamDiagnosisTables & { exams: Map<string, Exam> } }, f: RowFacts): ExamDiagnosisStore {
  const P = { map: policyOf('exam_diagnosis_maps'), dg: policyOf('exam_diagnoses') };
  const ok = (rule: Parameters<typeof rowAllowed>[0] | undefined, row: Record<string, unknown>): boolean =>
    rule !== undefined && rowAllowed(rule, row, f);
  const mapRow = (m: DiagnosisMap) => ({ tenant_id: m.tenantId, class_id: m.classId, unit_id: m.unitId, updated_by: m.updatedBy });
  const dgRow = (x: LearnerDiagnosis) => ({
    tenant_id: x.tenantId,
    class_id: x.classId,
    unit_id: x.unitId,
    learner_id: x.learnerId,
    status: x.status,
    computed_by: x.computedBy,
    updated_by: x.updatedBy,
  });
  const examIs = (tenantId: string, id: string): boolean => db.t.exams.get(id)?.tenantId === tenantId;
  const readable = (x: LearnerDiagnosis): boolean => ok(P.dg.select, dgRow(x));

  return {
    map(tenantId, examId) {
      const m = db.t.examDiagnosisMaps.get(k(tenantId, examId));
      return Promise.resolve(m && ok(P.map.select, mapRow(m)) ? m : null);
    },
    saveMap(m, expected) {
      const key = k(m.tenantId, m.examId);
      const was = db.t.examDiagnosisMaps.get(key);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!examIs(m.tenantId, m.examId)) return Promise.reject(new Error('foreign key: exam_diagnosis_maps → exams'));
        if (!ok(P.map.insert, mapRow(m))) return Promise.reject(new Error('row-level security refuses this map'));
      } else {
        if (!was || was.revision !== expected || !ok(P.map.select, mapRow(was)) || !ok(P.map.update, mapRow(was)))
          return Promise.resolve(false);
        if (!ok(P.map.updateCheck ?? P.map.update, mapRow(m))) return Promise.reject(new Error('row-level security refuses this map'));
      }
      db.t.examDiagnosisMaps.set(key, freeze({ ...m, revision: expected + 1 }));
      return Promise.resolve(true);
    },
    diagnosis(tenantId, examId, learnerId) {
      const x = db.t.examDiagnoses.get(k(tenantId, examId, learnerId));
      return Promise.resolve(x && readable(x) ? x : null);
    },
    diagnoses(tenantId, examId) {
      return Promise.resolve(
        [...db.t.examDiagnoses.values()]
          .filter(x => x.tenantId === tenantId && x.examId === examId && readable(x))
          .sort((a, b) => a.learnerId.localeCompare(b.learnerId)),
      );
    },
    diagnosesOf(tenantId, learnerId) {
      return Promise.resolve(
        [...db.t.examDiagnoses.values()]
          .filter(x => x.tenantId === tenantId && x.learnerId === learnerId && readable(x))
          .sort((a, b) => a.examId.localeCompare(b.examId)),
      );
    },
    saveDiagnosis(x, expected) {
      const key = k(x.tenantId, x.examId, x.learnerId);
      const was = db.t.examDiagnoses.get(key);
      if ((x.status === 'approved') !== (x.approvedBy !== null) || (x.approvedBy === null) !== (x.approvedAt === null))
        return Promise.reject(new Error('check: exam_diagnoses approved_by'));
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!examIs(x.tenantId, x.examId)) return Promise.reject(new Error('foreign key: exam_diagnoses → exams'));
        if (!ok(P.dg.insert, dgRow(x))) return Promise.reject(new Error('row-level security refuses this diagnosis'));
      } else {
        if (!was || was.revision !== expected || !readable(was) || !ok(P.dg.update, dgRow(was))) return Promise.resolve(false);
        if (!ok(P.dg.updateCheck ?? P.dg.update, dgRow(x))) return Promise.reject(new Error('row-level security refuses this diagnosis'));
      }
      db.t.examDiagnoses.set(key, freeze({ ...x, revision: expected + 1 }));
      return Promise.resolve(true);
    },
  };
}

/**
 * Erasure of a person in a tenant, as 006_retention.sql: the learner's diagnoses go; the maps and the diagnoses of others
 * the person made, approved or changed stay, anonymised.
 */
export function eraseExamDiagnoses(
  t: ExamDiagnosisTables,
  tenant: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const erased = { exam_diagnoses: 0 };
  for (const [key, x] of [...t.examDiagnoses])
    if (x.tenantId === tenant && x.learnerId === who) {
      t.examDiagnoses.delete(key);
      erased.exam_diagnoses++;
    }
  const a = {
    exam_diagnosis_maps_updated_by: 0,
    exam_diagnoses_computed_by: 0,
    exam_diagnoses_approved_by: 0,
    exam_diagnoses_updated_by: 0,
  };
  for (const [key, m] of t.examDiagnosisMaps)
    if (m.tenantId === tenant && m.updatedBy === who) {
      a.exam_diagnosis_maps_updated_by++;
      t.examDiagnosisMaps.set(key, Object.freeze({ ...m, updatedBy: anon }));
    }
  for (const [key, x] of t.examDiagnoses) {
    if (x.tenantId !== tenant) continue;
    let next = x;
    if (x.computedBy === who) {
      a.exam_diagnoses_computed_by++;
      next = { ...next, computedBy: anon };
    }
    if (x.approvedBy === who) {
      a.exam_diagnoses_approved_by++;
      next = { ...next, approvedBy: anon };
    }
    if (x.updatedBy === who) {
      a.exam_diagnoses_updated_by++;
      next = { ...next, updatedBy: anon };
    }
    if (next !== x) t.examDiagnoses.set(key, Object.freeze(next));
  }
  return { erased, anonymised: a };
}

/** A person's export part of the diagnoses, as 028's inst.export_parts: their own (draft or approved). */
export const exportExamDiagnoses = (t: ExamDiagnosisTables, tenant: string, s: string): { exam_diagnoses: Record<string, unknown>[] } => ({
  exam_diagnoses: [...t.examDiagnoses.values()].filter(x => x.tenantId === tenant && x.learnerId === s).map(x => ({ ...x })),
});
