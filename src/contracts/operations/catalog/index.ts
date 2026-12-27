/** Every operation noema-academy has declared, in the order of the packages that added them (the registry sorts by name). */
import type { OperationDescriptor } from '../descriptor.ts';
import { AGENT_OPERATIONS } from './agents.ts';
import { FOUNDATION_OPERATIONS } from './foundation.ts';
import { LEARNER_LOOP_OPERATIONS, LEARNER_OPERATIONS } from './learner.ts';
import { AUDIT_OPERATIONS } from './audit.ts';
import { CONSENT_OPERATIONS } from './consent.ts';
import { RETENTION_OPERATIONS } from './retention.ts';
import { ENROLMENT_OPERATIONS } from './enrolment.ts';
import { CLASSROOM_OPERATIONS } from './classroom.ts';
import { SHARE_OPERATIONS } from './share.ts';
import { COMM_OPERATIONS } from './comm.ts';
import { HOOKS_OPERATIONS } from './hooks.ts';
import { ASSIGN_OPERATIONS } from './assign.ts';
import { TUTOR_OPERATIONS } from './tutor.ts';
import { GRADE_OPERATIONS } from './grade.ts';
import { REPORT_OPERATIONS } from './report.ts';
import { INSIGHT_OPERATIONS } from './insight.ts';
import { PLAN_OPERATIONS } from './plan.ts';
import { LIBRARY_OPERATIONS } from './library.ts';
import { IAM_OPERATIONS } from './iam.ts';
import { ORG_OPERATIONS } from './org.ts';
import { PEDAGOGY_OPERATIONS } from './pedagogy.ts';
import { PEDAGOGY_RUNTIME_OPERATIONS } from './pedagogy-runtime.ts';
import { TOOL_OPERATIONS } from './tools.ts';
import { TDEV_OPERATIONS } from './tdev.ts';
import { CODE_OPERATIONS } from './code.ts';
import { SCHOOL_OPERATIONS } from './school.ts';
import { SCHOOL_LIBRARY_OPERATIONS } from './school-library.ts';
import { SSO_OPERATIONS } from './sso.ts';
import { ROSTER_OPERATIONS } from './roster.ts';
import { SCHEDULE_OPERATIONS } from './schedule.ts';
import { LESSON_OPERATIONS } from './lessons.ts';
import { MESSAGING_OPERATIONS } from './messaging.ts';
import { CALENDAR_OPERATIONS } from './calendar.ts';
import { WORKLOAD_OPERATIONS } from './workload.ts';
import { ASSESS_OPERATIONS } from './assess.ts';
import { MARKING_OPERATIONS } from './marking.ts';
import { OFFICE_OPERATIONS } from './office.ts';
import { EXAM_DIAGNOSIS_OPERATIONS } from './exam-diagnosis.ts';
import { GRADES_OPERATIONS } from './grades.ts';
import { PROGRAMME_OPERATIONS } from './programmes.ts';
import { SCHOOL_REPORT_OPERATIONS } from './school-reports.ts';
import { PROGRAMME_LEARNING_OPERATIONS } from './programme.ts';
import { LRS_OPERATIONS } from './lrs.ts';
import { WELLBEING_OPERATIONS } from './wellbeing.ts';
import { WORKSPACE_OPERATIONS } from './workspace.ts';
import { LTI_OPERATIONS } from './lti.ts';
import { CREDENTIAL_OPERATIONS, CREDENTIAL_RULE_OPERATIONS } from './credentials.ts';
import { QA_EXPORT_OPERATIONS } from './qa-exports.ts';

export const OPERATIONS: readonly OperationDescriptor[] = [
  ...FOUNDATION_OPERATIONS,
  ...LEARNER_OPERATIONS,
  ...LEARNER_LOOP_OPERATIONS,
  ...AGENT_OPERATIONS,
  ...ORG_OPERATIONS,
  ...IAM_OPERATIONS,
  ...AUDIT_OPERATIONS,
  ...CONSENT_OPERATIONS,
  ...RETENTION_OPERATIONS,
  ...ENROLMENT_OPERATIONS,
  ...CLASSROOM_OPERATIONS,
  ...SHARE_OPERATIONS,
  ...COMM_OPERATIONS,
  ...HOOKS_OPERATIONS,
  ...ASSIGN_OPERATIONS,
  ...TUTOR_OPERATIONS,
  ...GRADE_OPERATIONS,
  ...REPORT_OPERATIONS,
  ...INSIGHT_OPERATIONS,
  ...PLAN_OPERATIONS,
  ...LIBRARY_OPERATIONS,
  ...PEDAGOGY_OPERATIONS,
  ...PEDAGOGY_RUNTIME_OPERATIONS,
  ...TOOL_OPERATIONS,
  ...TDEV_OPERATIONS,
  ...CODE_OPERATIONS,
  ...WORKSPACE_OPERATIONS,
  ...SCHOOL_OPERATIONS,
  ...SCHOOL_LIBRARY_OPERATIONS,
  ...SSO_OPERATIONS,
  ...ROSTER_OPERATIONS,
  ...SCHEDULE_OPERATIONS,
  ...LESSON_OPERATIONS,
  ...MESSAGING_OPERATIONS,
  ...CALENDAR_OPERATIONS,
  ...WORKLOAD_OPERATIONS,
  ...ASSESS_OPERATIONS,
  ...MARKING_OPERATIONS,
  ...OFFICE_OPERATIONS,
  ...EXAM_DIAGNOSIS_OPERATIONS,
  ...GRADES_OPERATIONS,
  ...LTI_OPERATIONS,
  ...PROGRAMME_OPERATIONS,
  ...SCHOOL_REPORT_OPERATIONS,
  ...PROGRAMME_LEARNING_OPERATIONS,
  ...LRS_OPERATIONS,
  ...WELLBEING_OPERATIONS,
  ...CREDENTIAL_RULE_OPERATIONS,
  ...CREDENTIAL_OPERATIONS,
  ...QA_EXPORT_OPERATIONS,
];
