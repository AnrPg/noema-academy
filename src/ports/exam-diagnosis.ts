/**
 * ExamDiagnosisStore (plan LX-EXAM, docs/adr/090): an exam's diagnosis map (the misconceptions of its distractors, the
 * outcomes of its rubric's criteria) and each learner's diagnosis after the exam's scores are final. It runs inside a
 * tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in
 * src/contracts/authz.ts) and cloud/sql/institutions/054_exam_diagnosis.sql decide: the map and every draft are the exam's
 * staff's (a teacher of its class, a role allowing `learner.assess` in its unit or above, the managers); a learner reads
 * their own diagnosis, a guardian their ward's, only once it is approved. A write the rules refuse throws or answers false.
 * Nothing here touches a mark, a response or a sitting (S1-ASM's and S1-MARK's tables).
 * Memory: src/adapters/memory/exam-diagnosis.ts; Postgres: src/adapters/postgres/exam-diagnosis.ts. Contract:
 * src/ports/contract/exam-diagnosis.contract.ts.
 */
import type { DiagnosisMap, LearnerDiagnosis } from '../contracts/exam-diagnosis.ts';

export interface ExamDiagnosisStore {
  /** The exam's map (null: none, or not the person's to read). */
  map(tenantId: string, examId: string): Promise<DiagnosisMap | null>;
  /** Keep the map at revision `expected` (0: a new one); false: moved on, or not allowed. */
  saveMap(m: DiagnosisMap, expected: number): Promise<boolean>;
  /** A learner's diagnosis at an exam, as the person may read it (null: none, or not theirs to read). */
  diagnosis(tenantId: string, examId: string, learnerId: string): Promise<LearnerDiagnosis | null>;
  /** The exam's diagnoses the person may read, by learner. */
  diagnoses(tenantId: string, examId: string): Promise<readonly LearnerDiagnosis[]>;
  /** A learner's diagnoses the person may read, by exam. */
  diagnosesOf(tenantId: string, learnerId: string): Promise<readonly LearnerDiagnosis[]>;
  /** Keep a diagnosis at revision `expected` (0: a new one); false: moved on, or not allowed. */
  saveDiagnosis(d: LearnerDiagnosis, expected: number): Promise<boolean>;
}
