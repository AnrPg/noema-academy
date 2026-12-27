/**
 * TenancyStore and AccessStore in memory (tests, and noema-api without a database). The row-level rules are kept in
 * code: the tenancy tables by hand, as in cloud/sql/institutions/002_tenancy.sql; relations, service principals and grants
 * through the same rules the database's policies are generated from (src/contracts/authz.ts, rowAllowed). A person sees
 * only the tenants they belong to and their own memberships. A unit of work that throws leaves nothing behind (its changes and its events are dropped).
 */
import { holds, MANAGERS, type Membership, type Role, type Tenant } from '../../contracts/tenancy.ts';
import { policyOf, rowAllowed, SERVICE_PREFIX, type Relation, type RowFacts } from '../../contracts/authz.ts';
import { NoemaError } from '../../kernel/errors.ts';
import type { CloudEvent } from '../../contracts/events/cloudevents.ts';
import type { AccessStore, Grant, RelationTuple, ServicePrincipal } from '../../ports/access.ts';
import type { AuditAnchorQueue, AuditStore, OversightStore } from '../../ports/audit.ts';
import {
  canonicalEntry,
  GENESIS,
  type AuditAnchor,
  type AuditEntry,
  type NewAuditEntry,
  type OversightItem,
} from '../../contracts/audit.ts';
import { sha256Hex } from '../../kernel/bytes.ts';
import {
  DPA_VERSION,
  currentConsents,
  type Consent,
  type DpaSignature,
  type GuardianRequest,
  type UnderAge,
} from '../../contracts/consent.ts';
import type { ConsentStore } from '../../ports/consent.ts';
import {
  ERASURE_CONTEXTS,
  EXPORT_PARTS,
  RETENTION_CATEGORIES,
  erasedId,
  type ErasureRequest,
  type ErasureStep,
  type ExportPart,
  type RetentionPolicy,
} from '../../contracts/retention.ts';
import type { RetentionStore, StepResult } from '../../ports/retention.ts';
import { invitationState, type Enrolment, type Invitation } from '../../contracts/enrolment.ts';
import type { AcceptResult, EnrolmentStore } from '../../ports/enrolment.ts';
import type { ClassPost, ClassRoadmap, ClassSpace } from '../../contracts/classroom.ts';
import type { ClassroomStore } from '../../ports/classroom.ts';
import type { Assignment, AssignmentVariant, Extension } from '../../contracts/assignments.ts';
import { assignmentsFor } from './assignments.ts';
import { dropParts, memoryFileGarbage, submissionsFor } from './submissions.ts';
import { dropFeedback, feedbackFor } from './feedback.ts';
import type { Grade, InlineComment, Rubric } from '../../contracts/feedback.ts';
import type { Submission, SubmissionPart, SubmissionVersion } from '../../contracts/submissions.ts';
import type { Group } from '../../contracts/groups.ts';
import type { PeerReview } from '../../contracts/peer.ts';
import { dropPeerReviews, peerFor } from './peer.ts';
import { dropClients, tutoringFor } from './tutoring.ts';
import { orgFor } from './org.ts';
import { copySchoolTables, emptySchoolTables, mayInUnitFor, schoolFor } from './school.ts';
import {
  copyEnrolmentTables,
  emptyEnrolmentTables,
  enrolmentLifeFor,
  eraseEnrolmentLife,
  exportEnrolmentLife,
  fromOffer,
  mayForLearnerFor,
  withUnit,
  type EnrolmentTables,
} from './enrolment.ts';
import { copyLibraryTables, emptyLibraryTables, schoolLibraryFor } from './school-library.ts';
import type { CourseCopy, LibraryItem, LibraryVersion } from '../../contracts/school-library.ts';
import { copySsoTables, emptySsoTables, ssoFor, type SsoTables } from './sso.ts';
import { calendarFor, copyCalendarTables, emptyCalendarTables, type CalendarTables } from './calendar.ts';
import { copyRosterTables, emptyRosterTables, memoryRosterDueOver, rosterFor, suppressPerson, type RosterTables } from './roster.ts';
import type { RosterDue } from '../../ports/roster.ts';
import { ROSTER_LIMITS } from '../../contracts/roster.ts';
import { CHILD_LIMITS } from '../../contracts/sso.ts';
import { copyScheduleTables, emptyScheduleTables, scheduleFor } from './schedule.ts';
import type { ContentRelease, Meeting, Syllabus, Timetable } from '../../contracts/schedule.ts';
import { copyLessonTables, emptyLessonTables, lessonsFor, type LessonTables } from './lessons.ts';
import { cascadeWorkload, copyWorkloadTables, emptyWorkloadTables, eraseWorkload, sweepOralChecks, workloadFor } from './workload.ts';
import type { LoadOverride, OralCheck, UnitLoadLimits } from '../../contracts/workload.ts';
import {
  announcedToFor,
  sendsAnnouncementIn,
  copyMessagingTables,
  emptyMessagingTables,
  inConversationFor,
  memoryDueAnnouncementsOver,
  messagingFor,
  type MessagingTables,
} from './messaging.ts';
import type { DueAnnouncements } from '../../ports/messaging.ts';
import { copyExamTables, emptyExamTables, eraseExams, examsFor, exportExams, type ExamTables } from './exams.ts';
import { copyMarkingTables, emptyMarkingTables, eraseMarking, exportMarking, markingFor, type MarkingTables } from './marking.ts';
import {
  copyExamDiagnosisTables,
  emptyExamDiagnosisTables,
  eraseExamDiagnoses,
  examDiagnosisFor,
  exportExamDiagnoses,
  type ExamDiagnosisTables,
} from './exam-diagnosis.ts';
import { copyOfficeTables, emptyOfficeTables, guardianSeesFor, memoryOfficeRemindersOver, officeFor, type OfficeTables } from './office.ts';
import {
  caseLinksFor,
  copyProgrammeTables,
  emptyProgrammeTables,
  eraseProgrammes,
  exportProgrammes,
  programmesFor,
  type ProgrammeTables,
} from './programmes.ts';
import {
  copySchoolReportsTables,
  emptySchoolReportsTables,
  eraseSchoolReports,
  exportSchoolReports,
  schoolReportsFor,
  type SchoolReportsTables,
} from './school-reports.ts';
import { copyGradesTables, emptyGradesTables, eraseGrades, exportGrades, gradesFor, portfolioFor, type GradesTables } from './grades.ts';
import { copyLtiTables, emptyLtiTables, eraseLti, exportLti, ltiFor, type LtiTables } from './lti.ts';
import {
  copyGraduationTables,
  emptyGraduationTables,
  eraseGraduation,
  exportGraduation,
  graduationFor,
  type GraduationTables,
} from './graduation.ts';
import {
  copyCredentialTables,
  credentialsFor,
  emptyCredentialTables,
  eraseCredentials,
  exportCredentials,
  type CredentialTables,
} from './credentials.ts';
import { copyLrsTables, emptyLrsTables, eraseLrs, lrsFor, memoryLrsQueueOver, sweepLrs, type LrsTables } from './lrs.ts';
import {
  copyWellbeingTables,
  emptyWellbeingTables,
  eraseWellbeing,
  sweepWellbeing,
  wellbeingFor,
  wellbeingForFor,
  type WellbeingTables,
} from './wellbeing.ts';
import type { LrsQueue } from '../../ports/lrs.ts';
import type { OfficeReminders } from '../../ports/office.ts';
import type {
  Branding,
  CalendarPeriod,
  ClassStaff,
  CustomRole,
  OrgUnit,
  Reservation,
  Resource,
  UnitCalendar,
  UnitRole,
} from '../../contracts/school.ts';
import { policyStoreFor, predictionStoreFor } from './pedagogy-runtime.ts';
import type { ClassPrediction, PublishedPolicy, SavedBinding } from '../../contracts/pedagogy-runtime.ts';
import type { OrgSettings } from '../../contracts/org.ts';
import { ledgerFor } from './ledger.ts';
import { gradebookFor } from './gradebook.ts';
import { pendingFor } from './pending.ts';
import type { GradeEntry, Gradebook, Scale } from '../../contracts/gradebook.ts';
import { insightFor } from './insight.ts';
import { planningFor } from './planning.ts';
import {
  PLAN_REVIEW_OPERATIONS,
  type LearningOutcome,
  type LessonPlan,
  type OutcomeFramework,
  type OutcomeMap,
} from '../../contracts/planning.ts';
import { trainingFor } from './tdev.ts';
import {
  copyReflectionTables,
  emptyReflectionTables,
  eraseReflections,
  exportReflections,
  reflectionFor,
  type ReflectionTables,
} from './tdev-reflection.ts';
import {
  communityFor,
  copyCommunityTables,
  emptyCommunityTables,
  eraseTdevCommunity,
  exportTdevCommunity,
  type CommunityTables,
} from './tdev-community.ts';
import type { Rehearsal, Simulation } from '../../contracts/tdev.ts';
import type { FeatureSwitch } from '../../contracts/features.ts';
import { featureKey, featuresFor } from './features.ts';
import type { Reteach } from '../../contracts/insight.ts';
import { itemStatsFor, itemStatsWorkOver, type StoredItemStat } from './quality.ts';
import {
  copyProgrammeLearningTables,
  emptyProgrammeLearningTables,
  programmeFor,
  programmeWorkOver,
  type ProgrammeLearningTables,
} from './programme.ts';
import type { ProgrammeWork } from '../../ports/programme.ts';
import type { ItemStatsScope } from '../../contracts/quality.ts';
import type { ItemStatsWork } from '../../ports/quality.ts';
import type { LedgerEntry, LessonPackage } from '../../contracts/payments.ts';
import type { Availability, Booking, Client, ClientNote, ProgressReport } from '../../contracts/tutoring.ts';
import type { FileGarbage } from '../../ports/submissions.ts';
import type { LessonReminders } from '../../ports/tutoring.ts';
import { onceEach, SHARE_CONTRACT_ID_PATTERN, type ShareContract, type SharedEvent } from '../../contracts/share.ts';
import type { ShareStore, ShareTotals } from '../../ports/share.ts';
import {
  channelsFor,
  defaultPrefs,
  NOTIFICATION_ID_PATTERN,
  quietEnd,
  type Delivery,
  type Notification,
  type NotifyPrefs,
  type PushSubscription,
} from '../../contracts/notify.ts';
import type { DeliveryQueue, DeliveryWork, NotifyStore } from '../../ports/notify.ts';
import {
  MAX_REPLAY,
  WEBHOOK_FAILING_DAYS,
  WEBHOOK_FAILING_TRIES,
  WEBHOOK_ID_PATTERN,
  type WebhookDelivery,
  type WebhookSubscription,
} from '../../contracts/webhooks.ts';
import type { WebhookQueue, WebhookStore, WebhookWork } from '../../ports/webhooks.ts';
import type { ServerOutbox } from '../../ports/dispatch.ts';
import type { TenancyStore, TenancyUnitOfWork } from '../../ports/tenancy.ts';

interface Tables
  extends
    SsoTables,
    RosterTables,
    MessagingTables,
    CalendarTables,
    ExamTables,
    MarkingTables,
    ExamDiagnosisTables,
    ProgrammeLearningTables,
    OfficeTables,
    GradesTables,
    ReflectionTables,
    CommunityTables,
    LtiTables,
    ProgrammeTables,
    GraduationTables,
    CredentialTables,
    SchoolReportsTables,
    LrsTables,
    WellbeingTables {
  tenants: Map<string, Tenant>;
  /** key: tenant|person */
  members: Map<string, Membership>;
  /** outsiders' refusals, counted per tenant|actor|action|hour (inst.security_events) */
  securityEvents: Map<string, number>;
  /** key: tenant|person — a member's own display name in the tenant (inst.memberships.display_name) */
  names: Map<string, string>;
  active: Map<string, string>;
  relations: RelationTuple[];
  principals: Map<string, ServicePrincipal>;
  grants: Grant[];
  /** per tenant, in sequence order */
  audit: Map<string, AuditEntry[]>;
  /** the chains' anchors (S1-09), oldest first */
  anchors: AuditAnchor[];
  oversight: Map<string, OversightItem>;
  consents: Consent[];
  /** key: tenant|person */
  underAge: Map<string, UnderAge>;
  requests: GuardianRequest[];
  dpas: DpaSignature[];
  retention: RetentionPolicy[];
  erasures: Map<string, ErasureRequest>;
  steps: ErasureStep[];
  invitations: Map<string, Invitation>;
  enrolments: Enrolment[];
  spaces: Map<string, ClassSpace>;
  posts: ClassPost[];
  classRoadmaps: ClassRoadmap[];
  /** the last post's place in any stream (as the identity column of inst.class_posts) */
  postSeq: number;
  shareContracts: Map<string, ShareContract>;
  sharedEvents: SharedEvent[];
  itemStatsScopes: ItemStatsScope[];
  itemStats: StoredItemStat[];
  notifyPrefs: Map<string, NotifyPrefs>;
  notifications: Notification[];
  deliveries: (Delivery & { claimedAt: number | null; lastError: string | null })[];
  webhooks: Map<string, WebhookSubscription & { secret: string; failingSince?: number | null; failures?: number }>;
  pushSubs: PushSubscription[];
  assignments: Map<string, Assignment>;
  variants: AssignmentVariant[];
  groups: Group[];
  peerReviews: PeerReview[];
  tutorClients: Map<string, Client>;
  tutorNotes: ClientNote[];
  tutorAvailability: Map<string, Availability>;
  tutorBookings: Map<string, Booking>;
  tutorPackages: LessonPackage[];
  tutorLedger: LedgerEntry[];
  tutorReports: ProgressReport[];
  tutorReminded: Set<string>;
  gradebooks: Map<string, Gradebook>;
  gradeScales: Scale[];
  gradeEntries: GradeEntry[];
  classReteach: Reteach[];
  outcomeFrameworks: OutcomeFramework[];
  learningOutcomes: LearningOutcome[];
  outcomeMaps: OutcomeMap[];
  lessonPlans: Map<string, LessonPlan>;
  /** the tenant's feature switches (039_feature_switches.sql), key tenant \u0000 feature */
  featureSwitches: Map<string, FeatureSwitch>;
  /** the operator's platform-level settings (039_feature_switches.sql's inst.platform_settings) */
  platformSettings: Map<string, unknown>;
  /** teacher development (034_teacher_dev.sql) */
  tdevRehearsals: Rehearsal[];
  tdevSimulations: Simulation[];
  orgSettings: Map<string, OrgSettings>;
  /** pedagogy at run time (LX-PED): key tenant|term */
  pedagogyBindings: Map<string, SavedBinding>;
  pedagogyPolicies: PublishedPolicy[];
  classPredictions: ClassPrediction[];
  extensions: Extension[];
  submissions: Map<string, Submission>;
  parts: SubmissionPart[];
  versions: SubmissionVersion[];
  garbage: { id: number; bucket: string; path: string; at: number }[];
  garbageSeq: number;
  rubrics: Map<string, Rubric>;
  grades: Grade[];
  comments: InlineComment[];
  webhookDeliveries: (WebhookDelivery & { body: string; claimedAt: number | null; lastError: string | null })[];
  /** a school's structure (042_school.sql) */
  orgUnits: Map<string, OrgUnit>;
  customRoles: Map<string, CustomRole>;
  unitRoles: UnitRole[];
  calendars: Map<string, UnitCalendar>;
  calendarPeriods: CalendarPeriod[];
  branding: Map<string, Branding>;
  resources: Map<string, Resource>;
  reservations: Map<string, Reservation>;
  classStaff: ClassStaff[];
  /** the lifecycle, applications and the student record (043_enrolment_life.sql) */
  intakes: EnrolmentTables['intakes'];
  applications: EnrolmentTables['applications'];
  enrolmentChanges: EnrolmentTables['enrolmentChanges'];
  studentRecords: EnrolmentTables['studentRecords'];
  accommodations: EnrolmentTables['accommodations'];
  individualPlans: EnrolmentTables['individualPlans'];
  guardianLinks: EnrolmentTables['guardianLinks'];
  /** the institution's library and course copies (044_school_library.sql) */
  libraryItems: Map<string, LibraryItem>;
  libraryVersions: LibraryVersion[];
  courseCopies: CourseCopy[];
  /** a class's schedule (046_schedule.sql) */
  syllabi: Map<string, Syllabus>;
  releases: ContentRelease[];
  timetables: Map<string, Timetable>;
  meetings: Map<string, Meeting>;
  /** a class at work (047_lessons.sql) */
  classGroups: LessonTables['classGroups'];
  videoLinks: LessonTables['videoLinks'];
  liveSessions: LessonTables['liveSessions'];
  liveQuestions: LessonTables['liveQuestions'];
  liveParticipants: LessonTables['liveParticipants'];
  liveAnswers: LessonTables['liveAnswers'];
  attendanceLessons: LessonTables['attendanceLessons'];
  attendanceRecords: LessonTables['attendanceRecords'];
  absenceExcuses: LessonTables['absenceExcuses'];
  /** the homework load and the oral checks (050_workload.sql) */
  loadLimits: Map<string, UnitLoadLimits>;
  loadOverrides: Map<string, LoadOverride>;
  oralChecks: Map<string, OralCheck>;
}

const key = (tenant: string, person: string): string => `${tenant}|${person}`;
const copy = (t: Tables): Tables => ({
  tenants: new Map(t.tenants),
  members: new Map(t.members),
  names: new Map(t.names),
  securityEvents: new Map(t.securityEvents),
  active: new Map(t.active),
  relations: [...t.relations],
  principals: new Map(t.principals),
  grants: [...t.grants],
  audit: new Map([...t.audit].map(([k, v]) => [k, [...v]])),
  anchors: [...t.anchors],
  oversight: new Map(t.oversight),
  consents: [...t.consents],
  underAge: new Map(t.underAge),
  requests: [...t.requests],
  dpas: [...t.dpas],
  retention: [...t.retention],
  erasures: new Map(t.erasures),
  steps: [...t.steps],
  invitations: new Map(t.invitations),
  enrolments: [...t.enrolments],
  spaces: new Map(t.spaces),
  posts: [...t.posts],
  classRoadmaps: [...t.classRoadmaps],
  postSeq: t.postSeq,
  shareContracts: new Map(t.shareContracts),
  sharedEvents: [...t.sharedEvents],
  itemStatsScopes: [...t.itemStatsScopes],
  itemStats: [...t.itemStats],
  notifyPrefs: new Map(t.notifyPrefs),
  notifications: [...t.notifications],
  deliveries: [...t.deliveries],
  webhooks: new Map(t.webhooks),
  pushSubs: [...t.pushSubs],
  assignments: new Map(t.assignments),
  variants: [...t.variants],
  groups: [...t.groups],
  peerReviews: [...t.peerReviews],
  tutorClients: new Map(t.tutorClients),
  tutorNotes: [...t.tutorNotes],
  tutorAvailability: new Map(t.tutorAvailability),
  tutorBookings: new Map(t.tutorBookings),
  tutorPackages: [...t.tutorPackages],
  tutorLedger: [...t.tutorLedger],
  tutorReports: [...t.tutorReports],
  tutorReminded: new Set(t.tutorReminded),
  gradebooks: new Map(t.gradebooks),
  gradeScales: [...t.gradeScales],
  gradeEntries: [...t.gradeEntries],
  classReteach: [...t.classReteach],
  outcomeFrameworks: [...t.outcomeFrameworks],
  learningOutcomes: [...t.learningOutcomes],
  outcomeMaps: [...t.outcomeMaps],
  lessonPlans: new Map(t.lessonPlans),
  featureSwitches: new Map(t.featureSwitches),
  platformSettings: new Map(t.platformSettings),
  tdevRehearsals: [...t.tdevRehearsals],
  tdevSimulations: [...t.tdevSimulations],
  orgSettings: new Map(t.orgSettings),
  pedagogyBindings: new Map(t.pedagogyBindings),
  pedagogyPolicies: [...t.pedagogyPolicies],
  classPredictions: [...t.classPredictions],
  extensions: [...t.extensions],
  submissions: new Map(t.submissions),
  parts: [...t.parts],
  versions: [...t.versions],
  garbage: [...t.garbage],
  garbageSeq: t.garbageSeq,
  rubrics: new Map(t.rubrics),
  grades: [...t.grades],
  comments: [...t.comments],
  webhookDeliveries: [...t.webhookDeliveries],
  ...copySchoolTables(t),
  ...copyEnrolmentTables(t),
  ...copyLibraryTables(t),
  ...copySsoTables(t),
  ...copyCalendarTables(t),
  ...copyRosterTables(t),
  ...copyScheduleTables(t),
  ...copyLessonTables(t),
  ...copyMessagingTables(t),
  ...copyWorkloadTables(t),
  ...copyExamTables(t),
  ...copyMarkingTables(t),
  ...copyExamDiagnosisTables(t),
  ...copyProgrammeLearningTables(t),
  ...copyOfficeTables(t),
  ...copyCommunityTables(t),
  ...copyGradesTables(t),
  ...copyReflectionTables(t),
  ...copyLtiTables(t),
  ...copyProgrammeTables(t),
  ...copyGraduationTables(t),
  ...copyCredentialTables(t),
  ...copySchoolReportsTables(t),
  ...copyLrsTables(t),
  ...copyWellbeingTables(t),
});

/** What the generated row rules ask about the person, answered from the tables (as inst.person_holds and friends do). */
function factsFor(db: { t: Tables }, person: string): RowFacts {
  const active = (tenant: string): Membership | null => {
    const m = db.t.members.get(key(tenant, person));
    return m && m.status === 'active' ? m : null;
  };
  const related = (tenant: string, relation: Relation, object: string): boolean =>
    !!active(tenant) &&
    db.t.relations.some(r => r.tenantId === tenant && r.subjectId === person && r.relation === relation && r.objectId === object);
  const inClass = (tenant: string, classId: string, teacher: boolean): boolean => {
    const c = db.t.spaces.get(classId);
    if (!c || c.tenantId !== tenant || !active(tenant)) return false;
    return (
      c.createdBy === person ||
      related(tenant, 'co_teacher', c.createdBy) ||
      db.t.enrolments.some(
        e =>
          e.tenantId === tenant && e.classId === classId && e.personId === person && e.until === null && (!teacher || e.role === 'teacher'),
      ) ||
      // a co-teacher teaches it, an assistant is a member (042_school.sql)
      db.t.classStaff.some(
        x => x.tenantId === tenant && x.classId === classId && x.personId === person && (!teacher || x.role === 'coteacher'),
      )
    );
  };
  const facts: RowFacts = {
    person,
    holds: (tenant: string, roles?: readonly Role[]) => {
      const m = active(tenant);
      return !!m && (!roles || m.roles.some(r => roles.includes(r)));
    },
    founds: (tenant: string) =>
      db.t.tenants.get(tenant)?.createdBy === person && ![...db.t.members.values()].some(m => m.tenantId === tenant),
    marked: (tenant: string, who: string) => db.t.underAge.has(key(tenant, who)),
    related: (tenant: string, relation: Relation, object: string) => related(tenant, relation, object),
    inClass,
    // inst.person_learns_in (047_lessons.sql): enrolled in it as a learner now
    learnsIn: (tenant: string, classId: string) =>
      !!active(tenant) &&
      db.t.enrolments.some(
        e => e.tenantId === tenant && e.classId === classId && e.personId === person && e.until === null && e.role === 'learner',
      ),
    mayInUnit: mayInUnitFor(db, person),
    mayForLearner: mayForLearnerFor(db, person, inClass),
    // inst.person_oversees_class (047_lessons.sql): a manager, or a role in the class's unit or above that allows
    // learner.view while the switch `school` is on
    oversees: (tenant: string, classId: string) => {
      const m = active(tenant);
      if (!m) return false;
      const u = [...db.t.orgUnits.values()].find(x => x.tenantId === tenant && x.classId === classId);
      if (!u) return false;
      if (m.roles.includes('owner') || m.roles.includes('admin')) return true;
      const on =
        db.t.platformSettings.get('school.enabled') !== false && db.t.featureSwitches.get(featureKey(tenant, 'school'))?.enabled !== false;
      return on && mayInUnitFor(db, person)(tenant, u.id, 'learner.view');
    },
    // a school's conversations and announcements (048_messaging.sql)
    inConversation: inConversationFor(db, person),
    announcedTo: announcedToFor(db, person),
    sendsAnnouncement: (tenant, id) => sendsAnnouncementIn(db.t, tenant, id, facts),
    // office hours (052_office_hours.sql)
    guardianSees: guardianSeesFor(db, person),
    // wellbeing alerts (060_lrs_wellbeing.sql)
    wellbeingFor: wellbeingForFor(db, person),
  };
  return facts;
}

const relationRow = (r: RelationTuple) => ({
  tenant_id: r.tenantId,
  relation: r.relation,
  subject_id: r.subjectId,
  object_id: r.objectId,
  created_by: r.createdBy,
});
const principalRow = (p: ServicePrincipal) => ({ tenant_id: p.tenantId, sponsor_id: p.sponsorId });
const grantRow = (g: Grant) => ({ tenant_id: g.tenantId, issued_by: g.issuedBy });
// as the Postgres adapter answers a refusal of row-level security or of a trigger (42501, fromPg): auth.forbidden (R2-S1-07)
const refused = (what: string): Promise<never> =>
  Promise.reject(new NoemaError('auth.forbidden', `row-level security refuses ${what}`, { params: { action: 'db', reason: 'refused' } }));

function accessFor(db: { t: Tables }, person: string): AccessStore {
  const f = factsFor(db, person);
  const rel = policyOf('relations');
  const sp = policyOf('service_principals');
  const gr = policyOf('grants');
  const canSeeSp = (p: ServicePrincipal): boolean => rowAllowed(sp.select, principalRow(p), f);
  return {
    relations(tenantId) {
      return Promise.resolve(db.t.relations.filter(r => r.tenantId === tenantId && rowAllowed(rel.select, relationRow(r), f)));
    },
    addRelation(r) {
      if (!rowAllowed(rel.insert, relationRow(r), f)) return refused('this relation');
      if (r.subjectId === r.objectId) return Promise.reject(new Error('a relation links two people'));
      const same = (x: RelationTuple): boolean =>
        x.tenantId === r.tenantId && x.subjectId === r.subjectId && x.relation === r.relation && x.objectId === r.objectId;
      // as the keyed insert (on conflict do nothing): an existing relation stays as it is (R2-S1-14)
      const kept = db.t.relations.find(same);
      if (kept) return Promise.resolve({ added: false, relation: kept });
      db.t.relations.push(r);
      return Promise.resolve({ added: true, relation: r });
    },
    relationPage(tenantId, o) {
      const k = (r: { subjectId: string; relation: string; objectId: string }): string =>
        `${r.subjectId}\u0000${r.relation}\u0000${r.objectId}`;
      const after = o.after ? k(o.after) : null;
      const list = db.t.relations
        .filter(r => r.tenantId === tenantId && rowAllowed(rel.select, relationRow(r), f))
        .filter(r => o.personId === undefined || r.subjectId === o.personId || r.objectId === o.personId)
        .filter(r => after === null || k(r) > after)
        .sort((a, b) => (k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0));
      return Promise.resolve(list.slice(0, o.limit));
    },
    removeRelation(tenantId, subjectId, relation, objectId) {
      const i = db.t.relations.findIndex(
        x => x.tenantId === tenantId && x.subjectId === subjectId && x.relation === relation && x.objectId === objectId,
      );
      const r = db.t.relations[i];
      if (!r || !rel.delete || !rowAllowed(rel.delete, relationRow(r), f) || !rowAllowed(rel.select, relationRow(r), f))
        return Promise.resolve(false);
      db.t.relations.splice(i, 1);
      return Promise.resolve(true);
    },
    createServicePrincipal(p) {
      if (db.t.principals.has(p.id)) return Promise.reject(new Error(`service principal ${p.id} exists`));
      if (!rowAllowed(sp.insert, principalRow(p), f)) return refused('this service principal');
      db.t.principals.set(p.id, p);
      return Promise.resolve();
    },
    getServicePrincipal(id) {
      const p = db.t.principals.get(id);
      return Promise.resolve(p && canSeeSp(p) ? p : null);
    },
    saveServicePrincipal(p, expected) {
      const now = db.t.principals.get(p.id);
      if (!now || now.revision !== expected || !sp.update || !rowAllowed(sp.update, principalRow(now), f)) return Promise.resolve(false);
      if (!rowAllowed(sp.updateCheck ?? sp.update, principalRow(p), f)) return Promise.resolve(false);
      db.t.principals.set(p.id, p);
      return Promise.resolve(true);
    },
    issueGrant(g) {
      if (!rowAllowed(gr.insert, grantRow(g), f)) return refused('this grant');
      const p = db.t.principals.get(g.principalId);
      if (!p || p.tenantId !== g.tenantId) return Promise.reject(new Error(`no service principal ${g.principalId} in ${g.tenantId}`));
      if (db.t.grants.some(x => x.id === g.id)) return Promise.reject(new Error(`grant ${g.id} exists`));
      db.t.grants.push(g);
      return Promise.resolve();
    },
    grantsOf(principalId) {
      return Promise.resolve(db.t.grants.filter(g => g.principalId === principalId && rowAllowed(gr.select, grantRow(g), f)));
    },
    revokeGrant(id, at) {
      const i = db.t.grants.findIndex(g => g.id === id);
      const g = db.t.grants[i];
      if (!g || g.revokedAt !== null || !gr.update || !rowAllowed(gr.update, grantRow(g), f)) return Promise.resolve(null);
      const next: Grant = { ...g, revokedAt: at };
      db.t.grants[i] = next;
      return Promise.resolve(next);
    },
  };
}

/** The classes of a tenant the person teaches (as inst.person_in_class with p_teacher, 028_iam.sql). */
function taughtClasses(db: { t: Tables }, person: string, tenant: string): string[] {
  const f = factsFor(db, person);
  return [...db.t.spaces.values()].filter(c => c.tenantId === tenant && f.inClass(tenant, c.id, true)).map(c => c.id);
}
/** The members of a class: its creator and everyone enrolled in it now. */
function classPeople(db: { t: Tables }, classId: string, teachersOnly = false): string[] {
  const c = db.t.spaces.get(classId);
  const enrolled = db.t.enrolments
    .filter(e => e.classId === classId && e.until === null && (!teachersOnly || e.role === 'teacher'))
    .map(e => e.personId);
  return c ? [c.createdBy, ...enrolled] : enrolled;
}
/** Whom the person may see in a tenant (inst.visible_people, 028_iam.sql); empty for anyone not an active member. */
export function visiblePeople(db: { t: Tables }, person: string, tenant: string): Set<string> {
  const me = db.t.members.get(key(tenant, person));
  if (!me || me.status !== 'active') return new Set();
  if (me.roles.some(r => r === 'owner' || r === 'admin' || r === 'staff'))
    return new Set([...db.t.members.values()].filter(m => m.tenantId === tenant).map(m => m.personId));
  const out = new Set<string>([person]);
  const rels = db.t.relations.filter(r => r.tenantId === tenant);
  for (const r of rels) {
    if (r.subjectId === person) out.add(r.objectId);
    if (r.objectId === person) out.add(r.subjectId);
  }
  for (const c of taughtClasses(db, person, tenant)) for (const p of classPeople(db, c)) out.add(p);
  const wards = rels.filter(r => r.subjectId === person && r.relation === 'guardian_of').map(r => r.objectId);
  for (const who of [person, ...wards])
    for (const e of db.t.enrolments)
      if (e.tenantId === tenant && e.personId === who && e.until === null && e.classId)
        for (const p of classPeople(db, e.classId, true)) out.add(p);
  // R2-S2-09: a private tutor and the people of their client records, either way
  for (const c of db.t.tutorClients.values()) {
    if (c.tenantId !== tenant) continue;
    if (c.learnerId === person || c.guardianId === person) out.add(c.tutorId);
    if (c.tutorId === person) {
      out.add(c.learnerId);
      if (c.guardianId) out.add(c.guardianId);
    }
  }
  // the co-members of the person's groups, and who reviewed their submitted work without hiding
  for (const g of db.t.groups) if (g.tenantId === tenant && g.members.includes(person)) for (const p of g.members) out.add(p);
  for (const r of db.t.peerReviews)
    if (r.tenantId === tenant && r.status === 'submitted' && !r.anonymous && r.authors.includes(person)) out.add(r.reviewerId);
  // only active members, beyond a manager's or staff member's view (R2-S1-03: a removed member's name goes too)
  for (const p of out) {
    const m = db.t.members.get(key(tenant, p));
    if (!m || m.status !== 'active') out.delete(p);
  }
  return out;
}

function storeFor(db: { t: Tables }, person: string): TenancyStore {
  const mine = (tenant: string): Membership | null => {
    const m = db.t.members.get(key(tenant, person));
    return m && m.status === 'active' ? m : null;
  };
  // as the trigger inst.membership_guard (031_platform_r2.sql): no change leaves a tenant without an active owner
  const lastOwner = (tenant: string, who: string): boolean =>
    ![...db.t.members.values()].some(
      x => x.tenantId === tenant && x.personId !== who && x.status === 'active' && x.roles.includes('owner'),
    );
  const keepsOwner = (): Promise<never> =>
    Promise.reject(
      new NoemaError('input.constraint', 'the last owner keeps the role: hand the tenant over first', { params: { rule: 'last_owner' } }),
    );
  return {
    createTenant(tenant, owner) {
      if (db.t.tenants.has(tenant.id)) return Promise.reject(new Error(`tenant ${tenant.id} exists`));
      // a person founds their own tenant; the platform's service founds one for the person it names, and is never a
      // member itself (R2-S1-01; inst.found_tenant_owner)
      const forOther = person.startsWith(SERVICE_PREFIX) && !owner.personId.startsWith(SERVICE_PREFIX);
      if (tenant.createdBy !== person || (owner.personId !== person && !forOther) || (person.startsWith(SERVICE_PREFIX) && !forOther))
        return Promise.reject(
          new NoemaError('auth.forbidden', 'a tenant is created by its owner', { params: { action: 'db', reason: 'refused' } }),
        );
      db.t.tenants.set(tenant.id, tenant);
      db.t.members.set(key(tenant.id, owner.personId), owner);
      return Promise.resolve();
    },
    getTenant(id) {
      return Promise.resolve(mine(id) ? (db.t.tenants.get(id) ?? null) : null);
    },
    saveTenant(tenant, expected) {
      const now = db.t.tenants.get(tenant.id);
      if (!now || now.revision !== expected || !holds(mine(tenant.id), MANAGERS)) return Promise.resolve(false);
      db.t.tenants.set(tenant.id, tenant);
      return Promise.resolve(true);
    },
    myMemberships() {
      const list = [...db.t.members.values()]
        .filter(m => m.personId === person)
        .sort((a, b) => b.createdAt - a.createdAt || a.tenantId.localeCompare(b.tenantId))
        .map(m => {
          // as in Postgres: the tenant is readable only through an active membership
          const t = m.status === 'active' ? db.t.tenants.get(m.tenantId) : undefined;
          return t ? { ...m, tenantName: t.name, tenantKind: t.kind } : { ...m };
        });
      return Promise.resolve(list);
    },
    addMembership(m) {
      if (!holds(mine(m.tenantId), MANAGERS)) return Promise.reject(new Error('row-level security refuses this membership'));
      if (db.t.members.has(key(m.tenantId, m.personId))) return Promise.reject(new Error('the membership exists'));
      db.t.members.set(key(m.tenantId, m.personId), m);
      return Promise.resolve();
    },
    myMembership(tenantId) {
      return Promise.resolve(db.t.members.get(key(tenantId, person)) ?? null);
    },
    countMembers(tenantId) {
      if (!holds(mine(tenantId), MANAGERS)) return Promise.resolve(0);
      return Promise.resolve([...db.t.members.values()].filter(m => m.tenantId === tenantId && m.status !== 'ended').length);
    },
    activeTenant() {
      return Promise.resolve(db.t.active.get(person) ?? null);
    },
    setActiveTenant(tenantId) {
      if (!mine(tenantId)) return Promise.reject(new Error(`no active membership in ${tenantId}`));
      db.t.active.set(person, tenantId);
      return Promise.resolve();
    },
    members(tenantId, o) {
      const me = mine(tenantId);
      if (!me) return Promise.resolve([]);
      const wide = me.roles.some(r => r === 'owner' || r === 'admin' || r === 'staff');
      const taught = new Set(taughtClasses(db, person, tenantId).flatMap(c => classPeople(db, c)));
      const may = (who: string): boolean => wide || who === person || taught.has(who);
      const after = o.after;
      const q = o.q?.trim().toLowerCase();
      const named = (who: string): boolean => !q || (db.t.names.get(key(tenantId, who)) ?? '').toLowerCase().includes(q);
      const list = [...db.t.members.values()]
        .filter(m => m.tenantId === tenantId && may(m.personId) && (!o.role || m.roles.includes(o.role)) && named(m.personId))
        .filter(m => !after || m.createdAt > after.at || (m.createdAt === after.at && m.personId > after.personId))
        .sort((a, b) => a.createdAt - b.createdAt || (a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0))
        .slice(0, o.limit)
        .map(m => ({ ...m, displayName: db.t.names.get(key(tenantId, m.personId)) ?? null }));
      return Promise.resolve(list);
    },
    people(tenantId, ids) {
      const seen = visiblePeople(db, person, tenantId);
      const out: { personId: string; displayName: string }[] = [];
      for (const id of new Set(ids)) {
        const name = db.t.names.get(key(tenantId, id));
        if (seen.has(id) && name) out.push({ personId: id, displayName: name });
      }
      return Promise.resolve(out);
    },
    setDisplayName(tenantId, name, now) {
      const m = db.t.members.get(key(tenantId, person));
      if (!m) return Promise.resolve(false);
      if (name === null) db.t.names.delete(key(tenantId, person));
      else db.t.names.set(key(tenantId, person), name);
      db.t.members.set(key(tenantId, person), { ...m, updatedAt: now });
      return Promise.resolve(true);
    },
    member(tenantId, who) {
      // as the memberships policy: a manager reads any, anyone else only their own
      const m = db.t.members.get(key(tenantId, who));
      if (!m || (who !== person && !holds(mine(tenantId), MANAGERS))) return Promise.resolve(null);
      return Promise.resolve({ ...m, displayName: db.t.names.get(key(tenantId, who)) ?? null });
    },
    ownerCount(tenantId) {
      if (!holds(mine(tenantId), MANAGERS)) return Promise.resolve(0);
      return Promise.resolve(
        [...db.t.members.values()].filter(m => m.tenantId === tenantId && m.status === 'active' && m.roles.includes('owner')).length,
      );
    },
    setRoles(tenantId, who, roles, now) {
      const me = mine(tenantId);
      const m = db.t.members.get(key(tenantId, who));
      if (!m || !holds(me, MANAGERS)) return Promise.resolve(false);
      // as the trigger inst.membership_guard: the role owner moves only by an owner's hand
      if ((m.roles.includes('owner') || roles.includes('owner')) && !me?.roles.includes('owner'))
        return refused('a change of the role owner by someone who is not an owner');
      if (m.status === 'active' && m.roles.includes('owner') && !roles.includes('owner') && lastOwner(tenantId, who)) return keepsOwner();
      db.t.members.set(key(tenantId, who), { ...m, roles: [...roles], updatedAt: now });
      return Promise.resolve(true);
    },
    endMembership(tenantId, who, now) {
      const me = mine(tenantId);
      const m = db.t.members.get(key(tenantId, who));
      if (!m || !holds(me, MANAGERS)) return Promise.resolve(false);
      if (m.roles.includes('owner') && !me?.roles.includes('owner'))
        return refused('the end of an owner’s membership by someone who is not an owner');
      if (m.status === 'active' && m.roles.includes('owner') && lastOwner(tenantId, who)) return keepsOwner();
      db.t.members.set(key(tenantId, who), { ...m, status: 'ended', updatedAt: now });
      db.t.relations = db.t.relations.filter(r => !(r.tenantId === tenantId && (r.subjectId === who || r.objectId === who)));
      // as inst.end_membership (R2-S1-03): their enrolments end now, and the share contracts that still run with them
      // (043: they end as withdrawn)
      db.t.enrolments = db.t.enrolments.map(e =>
        e.tenantId === tenantId && e.personId === who && e.until === null
          ? { ...e, until: now, state: 'withdrawn', updatedAt: now, revision: e.revision + 1 }
          : e,
      );
      for (const [k, c] of db.t.shareContracts)
        if (c.tenantId === tenantId && c.personId === who && (c.status === 'proposed' || c.status === 'accepted'))
          db.t.shareContracts.set(k, { ...c, status: 'ended', endedBy: person, endedAt: now });
      return Promise.resolve(true);
    },
  };
}

/** as inst.audit_write: the next entry of a tenant's chain, by the given actor */
function chainWrite(db: { t: Tables }, actorId: string, actorKind: AuditEntry['actorKind'], e: NewAuditEntry, at: number): AuditEntry {
  const chain = db.t.audit.get(e.tenantId) ?? [];
  const last = chain.at(-1);
  const base = {
    tenantId: e.tenantId,
    action: e.action,
    target: e.target,
    outcome: e.outcome,
    reasons: [...e.reasons],
    correlationId: e.correlationId,
    seq: (last?.seq ?? 0) + 1,
    at,
    actorId,
    actorKind,
    prevHash: last?.hash ?? GENESIS,
  };
  const entry: AuditEntry = { ...base, hash: sha256Hex(canonicalEntry(base)) };
  db.t.audit.set(e.tenantId, [...chain, entry]);
  return entry;
}

function auditFor(db: { t: Tables }, person: string, via: 'person' | 'agent' | 'service' = 'person'): AuditStore {
  const f = factsFor(db, person);
  const p = policyOf('audit_log');
  return {
    // as inst.audit_append: only for a tenant that exists, and for an outsider only a refusal
    append(e, at) {
      if (!db.t.tenants.has(e.tenantId)) return Promise.resolve(null);
      // the platform's service is never a member, yet what it does is the tenant's record, as a service (R2-S1-01, 12)
      if (person.startsWith(SERVICE_PREFIX)) return Promise.resolve(chainWrite(db, person, 'service', e, at));
      // as inst.audit_append: someone outside the tenant leaves no entry in its chain; a refusal is only counted
      if (!f.holds(e.tenantId)) {
        if (e.outcome === 'denied') {
          const k = `${e.tenantId}|${person}|${e.action}|${String(at - (at % 3_600_000))}`;
          db.t.securityEvents.set(k, (db.t.securityEvents.get(k) ?? 0) + 1);
        }
        return Promise.resolve(null);
      }
      return Promise.resolve(chainWrite(db, person, via, e, at));
    },
    // as inst.audit_did (041): the person's own successful entry, whatever their role
    did(tenantId, action, target) {
      return Promise.resolve(
        (db.t.audit.get(tenantId) ?? []).some(
          e => e.actorId === person && e.action === action && e.target === target && e.outcome === 'ok',
        ),
      );
    },
    search(tenantId, q) {
      const rows = (db.t.audit.get(tenantId) ?? []).filter(
        e =>
          rowAllowed(p.select, { tenant_id: e.tenantId }, f) &&
          (q.actorId === undefined || e.actorId === q.actorId) &&
          (q.action === undefined || e.action === q.action) &&
          (q.outcome === undefined || e.outcome === q.outcome) &&
          (q.afterSeq === undefined || e.seq > q.afterSeq),
      );
      return Promise.resolve(rows.slice(0, q.limit));
    },
    // as inst.audit_anchor_latest: a manager of the tenant
    latestAnchor(tenantId) {
      if (!rowAllowed(p.select, { tenant_id: tenantId }, f)) return Promise.resolve(null);
      return Promise.resolve(db.t.anchors.filter(a => a.tenantId === tenantId).at(-1) ?? null);
    },
    anchors(tenantId) {
      if (!rowAllowed(p.select, { tenant_id: tenantId }, f)) return Promise.resolve([]);
      return Promise.resolve(db.t.anchors.filter(a => a.tenantId === tenantId).sort((a, b) => a.seq - b.seq));
    },
  };
}

/** The worker's side of the anchors (S1-09), as inst.audit_unanchored and inst.audit_anchor_put. */
export function memoryAuditAnchors(tenancy: MemoryTenancy): AuditAnchorQueue {
  const { db } = tenancy;
  return {
    unanchored(limit) {
      // as inst.audit_unanchored (031): the longest-waiting heads first (R2-S1-14), so no tenant waits behind busy ones
      const out: { tenantId: string; seq: number; hash: string; waiting: number }[] = [];
      for (const [tenantId, chain] of db.t.audit) {
        const head = chain.at(-1);
        if (!head) continue;
        const last = db.t.anchors.filter(a => a.tenantId === tenantId).at(-1);
        if (last && last.seq >= head.seq) continue;
        out.push({ tenantId, seq: head.seq, hash: head.hash, waiting: last?.at ?? 0 });
      }
      return Promise.resolve(
        out
          .sort((a, b) => a.waiting - b.waiting || (a.tenantId < b.tenantId ? -1 : a.tenantId > b.tenantId ? 1 : 0))
          .slice(0, limit)
          .map(({ tenantId, seq, hash }) => ({ tenantId, seq, hash })),
      );
    },
    put(a) {
      const entry = (db.t.audit.get(a.tenantId) ?? []).find(e => e.seq === a.seq);
      if (!entry || entry.hash !== a.hash || db.t.anchors.some(x => x.tenantId === a.tenantId && x.seq === a.seq))
        return Promise.resolve(false);
      db.t.anchors.push(a);
      return Promise.resolve(true);
    },
  };
}

function oversightFor(db: { t: Tables }, person: string): OversightStore {
  const f = factsFor(db, person);
  const p = policyOf('oversight_items');
  const row = (i: OversightItem) => ({
    tenant_id: i.tenantId,
    requested_by: i.requestedBy,
    status: i.status,
    decided_by: i.decidedBy,
    decided_at: i.decidedAt,
    decider: i.decider ?? 'manager',
  });
  const sees = (i: OversightItem): boolean => rowAllowed(p.select, row(i), f);
  /** as inst.ai_draft_made_by (038): an AI draft's review item names a draft of the person who queues it */
  const aiDraftMadeBy = (i: OversightItem): boolean => {
    if (PLAN_REVIEW_OPERATIONS.includes(i.operation) && i.resultRef?.startsWith('plan:') === true)
      return (
        i.requestedBy === person &&
        [...db.t.lessonPlans.values()].some(pl => pl.tenantId === i.tenantId && i.resultRef === `plan:${pl.id}` && pl.madeBy === person)
      );
    if (i.operation === 'assign.draft_from_lesson')
      return (
        i.requestedBy === person &&
        [...db.t.assignments.values()].some(
          a => a.tenantId === i.tenantId && i.resultRef === `assignment:${a.id}` && a.createdBy === person,
        )
      );
    return true;
  };
  return {
    enqueue(item) {
      if (db.t.oversight.has(item.id)) return Promise.reject(new Error(`oversight item ${item.id} exists`));
      if (!rowAllowed(p.insert, row(item), f)) return refused('this oversight item');
      // as 070's checks: what an approver reads is an approve item's, and only such an item is its requester's to decide
      if ((item.copy || item.decider) && (item.kind !== 'approve' || !item.copy || item.decider !== 'requester'))
        return refused('this oversight item');
      // a review item of an AI draft names a draft its requester made (inst.oversight_item_insert of 038, S1R2-02)
      if (item.kind === 'review' && !aiDraftMadeBy(item)) return refused('this review item');
      db.t.oversight.set(item.id, item);
      return Promise.resolve();
    },
    findOwn(tenantId, operation, inputHash) {
      const mine = [...db.t.oversight.values()]
        .filter(
          i => i.tenantId === tenantId && i.operation === operation && i.inputHash === inputHash && i.requestedBy === person && sees(i),
        )
        .sort((a, b) => b.createdAt - a.createdAt);
      return Promise.resolve(mine.find(i => i.status === 'approved') ?? mine.find(i => i.status === 'pending') ?? null);
    },
    use(id) {
      const i = db.t.oversight.get(id);
      if (!i || i.requestedBy !== person || i.status !== 'approved') return Promise.resolve(false);
      db.t.oversight.set(id, { ...i, status: 'used' });
      return Promise.resolve(true);
    },
    restore(id) {
      // as inst.oversight_restore
      const i = db.t.oversight.get(id);
      if (!i || i.requestedBy !== person || i.status !== 'used') return Promise.resolve(false);
      const open = [...db.t.oversight.values()].some(
        x =>
          x.id !== id &&
          x.kind === 'approve' &&
          x.tenantId === i.tenantId &&
          x.requestedBy === i.requestedBy &&
          x.operation === i.operation &&
          x.inputHash === i.inputHash &&
          (x.status === 'pending' || x.status === 'approved'),
      );
      if (open) return Promise.resolve(false);
      db.t.oversight.set(id, { ...i, status: 'approved' });
      return Promise.resolve(true);
    },
    lastRejected(tenantId, operation, inputHash) {
      const mine = [...db.t.oversight.values()]
        .filter(
          i =>
            i.tenantId === tenantId &&
            i.operation === operation &&
            i.inputHash === inputHash &&
            i.requestedBy === person &&
            i.status === 'rejected' &&
            sees(i),
        )
        .sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0));
      return Promise.resolve(mine[0] ?? null);
    },
    decide(tenantId, id, status, at) {
      const i = db.t.oversight.get(id);
      if (!i || i.tenantId !== tenantId || !p.update || !rowAllowed(p.update, row(i), f)) return Promise.resolve(false);
      // what the approver read goes once it is decided (070's trigger, review S2-R2-05)
      const next: OversightItem = { ...i, status, decidedBy: person, decidedAt: at, ...(i.copy ? { copy: null } : {}) };
      if (!rowAllowed(p.updateCheck ?? p.update, row(next), f)) return Promise.resolve(false);
      db.t.oversight.set(id, next);
      // a manager's rejection of an AI lesson plan's review: the draft is never published (inst.oversight_rejects_plan of
      // 038_phase3_r1.sql, phase-3 review S1-03)
      if (status === 'rejected' && i.kind === 'review' && PLAN_REVIEW_OPERATIONS.includes(i.operation))
        for (const [k, pl] of db.t.lessonPlans)
          if (pl.tenantId === i.tenantId && pl.aiRef === i.resultRef && pl.madeBy === i.requestedBy && pl.status === 'draft')
            db.t.lessonPlans.set(k, { ...pl, aiRejected: true });
      return Promise.resolve(true);
    },
    pending(tenantId) {
      return Promise.resolve(
        [...db.t.oversight.values()]
          .filter(i => i.tenantId === tenantId && i.status === 'pending' && sees(i))
          .sort((a, b) => a.createdAt - b.createdAt),
      );
    },
  };
}

const consentRow = (c: Consent) => ({
  tenant_id: c.tenantId,
  subject_id: c.subjectId,
  given_by: c.givenBy,
  basis: c.basis,
  status: c.status,
  withdrawn_by: c.withdrawnBy,
  withdrawn_at: c.withdrawnAt,
});
const underAgeRow = (u: UnderAge) => ({ tenant_id: u.tenantId, person_id: u.personId, marked_by: u.markedBy });
const requestRow = (r: GuardianRequest) => ({
  tenant_id: r.tenantId,
  subject_id: r.subjectId,
  guardian_id: r.guardianId,
  requested_by: r.requestedBy,
});
const dpaRow = (s: DpaSignature) => ({ tenant_id: s.tenantId, signed_by: s.signedBy });

function consentFor(db: { t: Tables }, person: string): ConsentStore {
  const f = factsFor(db, person);
  const pc = policyOf('consents');
  const pu = policyOf('under_age');
  const pr = policyOf('guardian_requests');
  const pd = policyOf('dpa_signatures');
  const sees = (c: Consent): boolean => rowAllowed(pc.select, consentRow(c), f);
  return {
    record(c) {
      if (db.t.consents.some(x => x.id === c.id)) return Promise.reject(new Error(`consent ${c.id} exists`));
      if (!rowAllowed(pc.insert, consentRow(c), f)) return refused('this consent');
      db.t.consents.push(c);
      return Promise.resolve();
    },
    withdraw(tenantId, subjectId, purpose, at) {
      const done: Consent[] = [];
      db.t.consents = db.t.consents.map(c => {
        if (c.tenantId !== tenantId || c.subjectId !== subjectId || c.purpose !== purpose) return c;
        if (!pc.update || !rowAllowed(pc.update, consentRow(c), f)) return c;
        const next: Consent = { ...c, status: 'withdrawn', withdrawnBy: person, withdrawnAt: at };
        if (!rowAllowed(pc.updateCheck ?? pc.update, consentRow(next), f)) return c;
        done.push(next);
        return next;
      });
      return Promise.resolve(done);
    },
    list(tenantId, subjectId) {
      return Promise.resolve(
        db.t.consents.filter(c => c.tenantId === tenantId && c.subjectId === subjectId && sees(c)).sort((a, b) => a.givenAt - b.givenAt),
      );
    },
    // as inst.consent_in_force (security definer): a yes or no for any member of the tenant
    allows(tenantId, subjectId, purpose) {
      if (!f.holds(tenantId)) return Promise.resolve(false);
      const all = db.t.consents.filter(c => c.tenantId === tenantId && c.subjectId === subjectId);
      return Promise.resolve(currentConsents(all).has(purpose));
    },
    markUnderAge(u) {
      const k = key(u.tenantId, u.personId);
      const was = db.t.underAge.get(k);
      const allowed = was
        ? !!pu.update && rowAllowed(pu.update, underAgeRow(was), f) && rowAllowed(pu.updateCheck ?? pu.update, underAgeRow(u), f)
        : rowAllowed(pu.insert, underAgeRow(u), f);
      if (!allowed) return refused('this under-age mark');
      db.t.underAge.set(k, u);
      return Promise.resolve();
    },
    underAge(tenantId, personId) {
      const u = db.t.underAge.get(key(tenantId, personId));
      return Promise.resolve(u && rowAllowed(pu.select, underAgeRow(u), f) ? u : null);
    },
    request(r) {
      if (db.t.requests.some(x => x.id === r.id)) return Promise.reject(new Error(`request ${r.id} exists`));
      if (!rowAllowed(pr.insert, requestRow(r), f)) return refused('this guardian request');
      db.t.requests.push(r);
      return Promise.resolve();
    },
    requests(tenantId, subjectId) {
      return Promise.resolve(
        db.t.requests
          .filter(r => r.tenantId === tenantId && r.subjectId === subjectId && rowAllowed(pr.select, requestRow(r), f))
          .sort((a, b) => a.requestedAt - b.requestedAt),
      );
    },
    signDpa(s) {
      if (!rowAllowed(pd.insert, dpaRow(s), f)) return refused('this DPA signature');
      if (db.t.dpas.some(x => x.tenantId === s.tenantId && x.textVersion === s.textVersion)) return Promise.resolve(false);
      db.t.dpas.push(s);
      return Promise.resolve(true);
    },
    dpa(tenantId) {
      const mine = db.t.dpas.filter(s => s.tenantId === tenantId && rowAllowed(pd.select, dpaRow(s), f));
      return Promise.resolve(mine.sort((a, b) => b.signedAt - a.signedAt || b.textVersion.localeCompare(a.textVersion))[0] ?? null);
    },
  };
}

const DAY_MS = 86_400_000;
/** The defaults of RETENTION_CATEGORIES, as the sweep of 006_retention.sql writes them out. */
const DEFAULT_DAYS: Readonly<Record<string, number>> = Object.fromEntries(RETENTION_CATEGORIES.map(c => [c.id, c.defaultDays]));

/** As cloud/sql/institutions/006_retention.sql: the policies' rules, and the saga's functions (security definer). */
function retentionFor(db: { t: Tables }, person: string, opts: MemoryTenancyOptions, onCommit: (f: () => void) => void): RetentionStore {
  const f = factsFor(db, person);
  const pp = policyOf('retention_policies');
  const pe = policyOf('erasure_requests');
  const ps = policyOf('erasure_steps');
  const policyRow = (p: RetentionPolicy) => ({ tenant_id: p.tenantId, set_by: p.setBy });
  const erasureRow = (r: ErasureRequest) => ({
    tenant_id: r.tenantId,
    subject_id: r.subjectId,
    requested_by: r.requestedBy,
    status: r.status,
  });
  const days = (tenant: string, category: string): number =>
    db.t.retention.find(p => p.tenantId === tenant && p.category === category)?.days ?? DEFAULT_DAYS[category] ?? 3650;
  const count = <T>(list: T[], gone: (x: T) => boolean): [T[], number] => {
    const kept = list.filter(x => !gone(x));
    return [kept, list.length - kept.length];
  };
  // as inst.export_subject: the subject, or a guardian of a learner marked under age, while an active member
  const mayRead = (tenantId: string, subjectId: string): boolean => {
    const mine = db.t.members.get(key(tenantId, person));
    if (!mine || mine.status !== 'active') return false;
    const guardian =
      db.t.relations.some(
        x => x.tenantId === tenantId && x.subjectId === person && x.relation === 'guardian_of' && x.objectId === subjectId,
      ) && db.t.underAge.has(key(tenantId, subjectId));
    return person === subjectId || guardian;
  };
  return {
    policies(tenantId) {
      return Promise.resolve(db.t.retention.filter(p => p.tenantId === tenantId && rowAllowed(pp.select, policyRow(p), f)));
    },
    setPolicy(p) {
      const i = db.t.retention.findIndex(x => x.tenantId === p.tenantId && x.category === p.category);
      const was = db.t.retention[i];
      const allowed = was
        ? !!pp.update && rowAllowed(pp.update, policyRow(was), f) && rowAllowed(pp.updateCheck ?? pp.update, policyRow(p), f)
        : rowAllowed(pp.insert, policyRow(p), f);
      if (!allowed) return refused('this retention policy');
      if (was) db.t.retention[i] = p;
      else db.t.retention.push(p);
      return Promise.resolve();
    },
    requestErasure(r) {
      if (db.t.erasures.has(r.id)) return Promise.reject(new Error(`erasure ${r.id} exists`));
      if (!rowAllowed(pe.insert, erasureRow(r), f)) return refused('this erasure request');
      const m = db.t.members.get(key(r.tenantId, r.subjectId));
      if (m && m.status === 'active' && m.roles.includes('owner')) return Promise.resolve(false);
      db.t.erasures.set(r.id, r);
      return Promise.resolve(true);
    },
    erasure(id) {
      const r = db.t.erasures.get(id);
      return Promise.resolve(r && rowAllowed(pe.select, erasureRow(r), f) ? r : null);
    },
    steps(id) {
      const r = db.t.erasures.get(id);
      if (!r) return Promise.resolve([]);
      const row = { tenant_id: r.tenantId, requested_by: r.requestedBy };
      return Promise.resolve(rowAllowed(ps.select, row, f) ? db.t.steps.filter(s => s.requestId === id) : []);
    },
    eraseStep(id, context, at) {
      const r = db.t.erasures.get(id);
      if (!r || r.requestedBy !== person || (r.status !== 'requested' && r.status !== 'running')) return Promise.resolve(null);
      const done = db.t.steps.find(s => s.requestId === id && s.context === context);
      if (done) return Promise.resolve({ erased: done.erased, anonymised: done.anonymised, retained: done.retained });
      const t = r.tenantId;
      const who = r.subjectId;
      // an active owner is never erased (a role given after the request was asked cannot slip through)
      const m = db.t.members.get(key(t, who));
      if (m && m.status === 'active' && m.roles.includes('owner')) {
        db.t.erasures.set(id, { ...r, status: 'failed', finishedAt: at });
        return Promise.resolve(null);
      }
      db.t.erasures.set(id, { ...r, status: 'running' });
      const anon = erasedId(id);
      const erased: Record<string, number> = {};
      const anonymised: Record<string, number> = {};
      const retained: string[] = [];
      if (context === 'identity') {
        [db.t.relations, erased['relations']] = count(db.t.relations, x => x.tenantId === t && (x.subjectId === who || x.objectId === who));
        erased['person_state'] = db.t.active.get(who) === t ? 1 : 0;
        if (erased['person_state']) db.t.active.delete(who);
        // who founded the tenant or set its retention periods stays, anonymised (S1-11)
        let founded = 0;
        const tn = db.t.tenants.get(t);
        if (tn && tn.createdBy === who) {
          db.t.tenants.set(t, { ...tn, createdBy: anon });
          founded = 1;
        }
        let setPeriods = 0;
        db.t.retention = db.t.retention.map(p => (p.tenantId === t && p.setBy === who ? (setPeriods++, { ...p, setBy: anon }) : p));
        Object.assign(anonymised, { tenants_created_by: founded, retention_policies_set_by: setPeriods });
        erased['memberships'] = db.t.members.delete(key(t, who)) ? 1 : 0;
        db.t.names.delete(key(t, who));
        // what belongs to the person and to no tenant goes with their last membership anywhere (as 006_retention.sql)
        if (![...db.t.members.values()].some(m => m.personId === who)) {
          // (counted only when there was something: most people have neither)
          if (db.t.notifyPrefs.delete(who)) erased['notify_prefs'] = 1;
          const devices = db.t.pushSubs.length;
          db.t.pushSubs = db.t.pushSubs.filter(p => p.personId !== who);
          if (devices > db.t.pushSubs.length) erased['push_subscriptions'] = devices - db.t.pushSubs.length;
        }
        // what the person did as a manager stays, under an id linked to nobody; a service they answered for stops
        let created = 0;
        db.t.relations = db.t.relations.map(x => {
          if (x.tenantId !== t || x.createdBy !== who) return x;
          created++;
          return { ...x, createdBy: anon };
        });
        let issued = 0;
        db.t.grants = db.t.grants.map(g => {
          if (g.tenantId !== t || g.issuedBy !== who) return g;
          issued++;
          return { ...g, issuedBy: anon };
        });
        let sponsored = 0;
        for (const [k, sp] of db.t.principals)
          if (sp.tenantId === t && sp.sponsorId === who) {
            db.t.principals.set(k, { ...sp, sponsorId: anon, status: 'disabled', updatedAt: at, revision: sp.revision + 1 });
            sponsored++;
          }
        Object.assign(anonymised, { relations_created_by: created, grants_issued_by: issued, service_principals_sponsored: sponsored });
        if (sponsored) retained.push('service_principals: those the person sponsored are disabled; a manager sponsors a new one');
      } else if (context === 'consent') {
        let a = 0;
        let g = 0;
        let w = 0;
        db.t.consents = db.t.consents.map(c => {
          if (c.tenantId !== t) return c;
          let next = c;
          if (c.subjectId === who) {
            next = { ...next, subjectId: anon };
            a++;
          }
          if (c.givenBy === who) {
            next = { ...next, givenBy: anon };
            g++;
          }
          if (c.withdrawnBy === who) {
            next = { ...next, withdrawnBy: anon };
            w++;
          }
          return next;
        });
        Object.assign(anonymised, { consents: a, consents_given_by: g, consents_withdrawn_by: w });
        erased['under_age'] = db.t.underAge.delete(key(t, who)) ? 1 : 0;
        let marks = 0;
        for (const [k, u] of db.t.underAge)
          if (u.tenantId === t && u.markedBy === who) {
            db.t.underAge.set(k, { ...u, markedBy: anon });
            marks++;
          }
        anonymised['under_age_marked_by'] = marks;
        [db.t.requests, erased['guardian_requests']] = count(
          db.t.requests,
          x => x.tenantId === t && (x.subjectId === who || x.guardianId === who || x.requestedBy === who),
        );
        retained.push('consents: kept anonymised as proof that consent was given and withdrawn (GDPR art. 7(1))');
        if (db.t.dpas.some(d => d.tenantId === t && d.signedBy === who))
          retained.push(
            "dpa_signatures: the DPA the person signed for the tenant is kept with their name and role, as the contract's evidence (GDPR art. 28(9), 6(1)(b), 17(3)(e))",
          );
      } else if (context === 'oversight') {
        let a = 0;
        let d = 0;
        for (const [k, i] of db.t.oversight) {
          if (i.tenantId !== t) continue;
          let next = i;
          if (i.requestedBy === who) {
            // what an approver would have read of their agent's call goes with them (070's trigger)
            next = { ...next, requestedBy: anon, ...(i.copy ? { copy: null } : {}) };
            a++;
          }
          if (i.decidedBy === who) {
            next = { ...next, decidedBy: anon };
            d++;
          }
          if (next !== i) db.t.oversight.set(k, next);
        }
        Object.assign(anonymised, { oversight_items: a, oversight_items_decided_by: d });
        retained.push('oversight_items: kept anonymised as evidence of human oversight (AI Act art. 14)');
      } else if (context === 'platform') {
        // the job store is not in this unit of work: count now, delete once it commits
        erased['jobs'] = opts.forgetJobs?.(t, who, false) ?? 0;
        onCommit(() => opts.forgetJobs?.(t, who, true));
      } else if (context === 'enrolment') {
        // share contracts: the person's own go with the events they let through; those they proposed or ended stay, anonymised
        [db.t.sharedEvents, erased['shared_events']] = count(db.t.sharedEvents, x => x.tenantId === t && x.personId === who);
        let gone = 0;
        let proposed = 0;
        let ended = 0;
        for (const [k, c] of db.t.shareContracts) {
          if (c.tenantId !== t) continue;
          if (c.personId === who) {
            db.t.shareContracts.delete(k);
            gone++;
            continue;
          }
          let next = c;
          if (c.proposedBy === who) {
            next = { ...next, proposedBy: anon };
            proposed++;
          }
          if (c.endedBy === who) {
            next = { ...next, endedBy: anon };
            ended++;
          }
          if (next !== c) db.t.shareContracts.set(k, next);
        }
        erased['share_contracts'] = gone;
        Object.assign(anonymised, { share_contracts_proposed_by: proposed, share_contracts_ended_by: ended });
        // the quality statistics hold no learner, only counts: the tenant's are worked out again without the person's answers
        let recounted = 0;
        db.t.itemStatsScopes = db.t.itemStatsScopes.map(x => (x.tenantId === t ? (recounted++, { ...x, through: -1 }) : x));
        anonymised['item_stats_recounted'] = recounted;
        // the school's learning aggregates (docs/adr/096) hold no learner, only counts: a refresh is asked for, so the next
        // run (within the hour) leaves the person's evidence out
        let reruns = 0;
        const run = db.t.programmeRuns.get(t);
        if (run) {
          db.t.programmeRuns.set(t, { ...run, requestedAt: run.requestedAt ?? run.computedAt });
          reruns++;
        }
        anonymised['programme_recounted'] = reruns;
        // notifications: the person's own go (with their deliveries); those they sent stay, anonymised
        [db.t.notifications, erased['notifications']] = count(db.t.notifications, x => x.tenantId === t && x.personId === who);
        db.t.deliveries = db.t.deliveries.filter(d => db.t.notifications.some(n => n.id === d.notificationId));
        let told = 0;
        db.t.notifications = db.t.notifications.map(x => {
          if (x.tenantId !== t || x.createdBy !== who) return x;
          told++;
          return { ...x, createdBy: anon };
        });
        anonymised['notifications_created_by'] = told;
        // webhooks: what was sent naming the person goes; the subscriptions they made stay, anonymised
        [db.t.webhookDeliveries, erased['webhook_deliveries']] = count(
          db.t.webhookDeliveries,
          x => x.tenantId === t && x.body.includes(JSON.stringify(who)),
        );
        let hooked = 0;
        for (const [k, w] of db.t.webhooks)
          if (w.tenantId === t && w.createdBy === who) {
            db.t.webhooks.set(k, { ...w, createdBy: anon });
            hooked++;
          }
        anonymised['webhook_subscriptions_created_by'] = hooked;
        // group work: the person leaves their groups; a group's work stays with the others, as the next member's
        db.t.groups = db.t.groups.filter(g => !(g.tenantId === t && g.members.length === 1 && g.members[0] === who));
        let left = 0;
        db.t.groups = db.t.groups.map(g =>
          g.tenantId === t && g.members.includes(who) ? (left++, { ...g, members: g.members.filter(x => x !== who) }) : g,
        );
        anonymised['assignment_groups_members'] = left;
        let formed = 0;
        db.t.groups = db.t.groups.map(g => (g.tenantId === t && g.formedBy === who ? (formed++, { ...g, formedBy: anon }) : g));
        anonymised['assignment_groups_formed_by'] = formed;
        let kept = 0;
        for (const [k, s] of db.t.submissions) {
          if (s.tenantId !== t || s.groupId === null || !s.members?.includes(who)) continue;
          const rest = s.members.filter(x => x !== who);
          const next = rest[0];
          if (next === undefined) continue;
          kept++;
          db.t.parts = db.t.parts.map(p => (p.submissionId === k && p.learnerId === who ? { ...p, learnerId: next } : p));
          db.t.grades = db.t.grades.map(g => (g.submissionId === k && g.learnerId === who ? { ...g, learnerId: next } : g));
          db.t.comments = db.t.comments.map(c => (c.submissionId === k && c.learnerId === who ? { ...c, learnerId: next } : c));
          db.t.submissions.set(k, { ...s, learnerId: s.learnerId === who ? next : s.learnerId, members: rest });
        }
        anonymised['submissions_members'] = kept;
        // submissions: the person's own go, with their parts (whose files wait for the worker)
        const theirs = new Set([...db.t.submissions.values()].filter(x => x.tenantId === t && x.learnerId === who).map(x => x.id));
        erased['submission_parts'] = dropParts(db.t, p => theirs.has(p.submissionId), at);
        for (const k of theirs) db.t.submissions.delete(k);
        erased['submissions'] = theirs.size;
        dropFeedback(db.t, theirs);
        dropPeerReviews(db.t, theirs);
        // what the person wrote on others' work stays for them, anonymised; they leave the authors of a group's work
        let wrote = 0;
        db.t.peerReviews = db.t.peerReviews.map(r =>
          r.tenantId !== t
            ? r
            : {
                ...r,
                reviewerId: r.reviewerId === who ? (wrote++, anon) : r.reviewerId,
                authors: r.authors.filter(x => x !== who),
              },
        );
        anonymised['peer_reviews_reviewer_id'] = wrote;
        let reviewsAssigned = 0;
        db.t.peerReviews = db.t.peerReviews.map(r =>
          r.tenantId === t && r.assignedBy === who ? (reviewsAssigned++, { ...r, assignedBy: anon }) : r,
        );
        anonymised['peer_reviews_assigned_by'] = reviewsAssigned;
        // the class picture: the person leaves the groups of planned reteaching lessons; who planned one stays, anonymised
        let grouped = 0;
        let planned = 0;
        db.t.classReteach = db.t.classReteach.map(r =>
          r.tenantId !== t
            ? r
            : {
                ...r,
                learners: r.learners.includes(who) ? (grouped++, r.learners.filter(x => x !== who)) : r.learners,
                madeBy: r.madeBy === who ? (planned++, anon) : r.madeBy,
              },
        );
        Object.assign(anonymised, { class_reteach_learners: grouped, class_reteach_made_by: planned });
        // learning outcomes and lesson plans: the tenant's teaching material stays; who made, imported, mapped or
        // published it stays, anonymised
        const tally = { made: 0, published: 0, outcomes: 0, frameworks: 0, maps: 0 };
        for (const [k, lp] of db.t.lessonPlans)
          if (lp.tenantId === t && (lp.madeBy === who || lp.publishedBy === who)) {
            if (lp.madeBy === who) tally.made++;
            if (lp.publishedBy === who) tally.published++;
            db.t.lessonPlans.set(k, {
              ...lp,
              madeBy: lp.madeBy === who ? anon : lp.madeBy,
              publishedBy: lp.publishedBy === who ? anon : lp.publishedBy,
            });
          }
        db.t.learningOutcomes = db.t.learningOutcomes.map(o =>
          o.tenantId === t && o.madeBy === who ? (tally.outcomes++, { ...o, madeBy: anon }) : o,
        );
        db.t.outcomeFrameworks = db.t.outcomeFrameworks.map(x =>
          x.tenantId === t && x.importedBy === who ? (tally.frameworks++, { ...x, importedBy: anon }) : x,
        );
        db.t.outcomeMaps = db.t.outcomeMaps.map(m => (m.tenantId === t && m.madeBy === who ? (tally.maps++, { ...m, madeBy: anon }) : m));
        Object.assign(anonymised, {
          lesson_plans_made_by: tally.made,
          lesson_plans_published_by: tally.published,
          learning_outcomes_made_by: tally.outcomes,
          outcome_frameworks_imported_by: tally.frameworks,
          outcome_maps_made_by: tally.maps,
        });
        // teacher development: the person's own rehearsals and runs go (every count reported, zeros too, like the plans'
        // and the predictions': phase-3 review S1-23); a feature switch they set stays, anonymised (as 006)
        [db.t.tdevSimulations, erased['tdev_simulations']] = count(db.t.tdevSimulations, x => x.tenantId === t && x.personId === who);
        [db.t.tdevRehearsals, erased['tdev_rehearsals']] = count(db.t.tdevRehearsals, x => x.tenantId === t && x.personId === who);
        // reflections and the advisor's suggestions (061_tdev_reflection.sql, docs/adr/099): the person's own go
        Object.assign(erased, eraseReflections(db, t, who));
        // the teacher's progress and community (062_tdev_community.sql, docs/adr/100)
        {
          const x = eraseTdevCommunity(db.t, t, who, anon);
          Object.assign(erased, x.erased);
          Object.assign(anonymised, x.anonymised);
        }
        anonymised['feature_switches_set_by'] = 0;
        for (const sw of [...db.t.featureSwitches.values()])
          if (sw.tenantId === t && sw.setBy === who) {
            db.t.featureSwitches.set(featureKey(t, sw.feature), { ...sw, setBy: anon });
            anonymised['feature_switches_set_by'] += 1;
          }
        // a school's structure (042_school.sql): the roles given to the person in units and their places in classes' staff
        // go; what they made or changed there stays, anonymised (every count reported, zeros too, as 006)
        [db.t.unitRoles, erased['unit_roles']] = count(db.t.unitRoles, x => x.tenantId === t && x.personId === who);
        [db.t.classStaff, erased['class_staff']] = count(db.t.classStaff, x => x.tenantId === t && x.personId === who);
        const tallies: Record<string, number> = {};
        const tick = (k: string): void => {
          tallies[k] = (tallies[k] ?? 0) + 1;
        };
        db.t.unitRoles = db.t.unitRoles.map(x => {
          if (x.tenantId !== t) return x;
          if (x.grantedBy === who) tick('unit_roles_granted_by');
          if (x.revokedBy === who) tick('unit_roles_revoked_by');
          return { ...x, grantedBy: x.grantedBy === who ? anon : x.grantedBy, revokedBy: x.revokedBy === who ? anon : x.revokedBy };
        });
        db.t.classStaff = db.t.classStaff.map(x => {
          if (x.tenantId !== t || x.addedBy !== who) return x;
          tick('class_staff_added_by');
          return { ...x, addedBy: anon };
        });
        const anonymise = <T extends { tenantId: string }>(m: Map<string, T>, col: keyof T, name: string): void => {
          for (const [k, x] of m)
            if (x.tenantId === t && x[col] === who) {
              tick(name);
              m.set(k, { ...x, [col]: anon });
            }
        };
        anonymise(db.t.orgUnits, 'createdBy', 'org_units_created_by');
        anonymise(db.t.customRoles, 'createdBy', 'role_definitions_created_by');
        anonymise(db.t.calendars, 'updatedBy', 'calendars_updated_by');
        anonymise(db.t.branding, 'updatedBy', 'branding_updated_by');
        anonymise(db.t.resources, 'createdBy', 'resources_created_by');
        for (const [k, r] of db.t.reservations) {
          if (r.tenantId !== t || (r.reservedBy !== who && r.cancelledBy !== who)) continue;
          if (r.reservedBy === who) tick('reservations_reserved_by');
          if (r.cancelledBy === who) tick('reservations_cancelled_by');
          db.t.reservations.set(k, {
            ...r,
            reservedBy: r.reservedBy === who ? anon : r.reservedBy,
            cancelledBy: r.cancelledBy === who ? anon : r.cancelledBy,
          });
        }
        // a class at work (047_lessons.sql): the learner's live answers, devices, marks and excuses go, they leave the
        // class's groups (a group of them alone goes); what the person made stays, anonymised (as 006)
        [db.t.liveAnswers, erased['live_answers']] = count(db.t.liveAnswers, x => x.tenantId === t && x.learnerId === who);
        [db.t.liveParticipants, erased['live_participants']] = count(db.t.liveParticipants, x => x.tenantId === t && x.learnerId === who);
        [db.t.attendanceRecords, erased['attendance_records']] = count(
          db.t.attendanceRecords,
          x => x.tenantId === t && x.learnerId === who,
        );
        [db.t.absenceExcuses, erased['absence_excuses']] = count(db.t.absenceExcuses, x => x.tenantId === t && x.learnerId === who);
        erased['class_groups'] = 0;
        erased['class_groups_members'] = 0;
        for (const [k, g] of [...db.t.classGroups])
          if (g.tenantId === t && g.members.includes(who)) {
            if (g.members.length === 1) {
              db.t.classGroups.delete(k);
              erased['class_groups'] += 1;
            } else {
              db.t.classGroups.set(k, { ...g, members: g.members.filter(m => m !== who) });
              erased['class_groups_members'] += 1;
            }
          }
        for (const [k, g] of db.t.classGroups)
          if (g.tenantId === t && (g.formedBy === who || g.updatedBy === who)) {
            if (g.formedBy === who) tick('class_groups_formed_by');
            if (g.updatedBy === who) tick('class_groups_updated_by');
            db.t.classGroups.set(k, {
              ...g,
              formedBy: g.formedBy === who ? anon : g.formedBy,
              updatedBy: g.updatedBy === who ? anon : g.updatedBy,
            });
          }
        anonymise(db.t.videoLinks, 'addedBy', 'class_video_links_added_by');
        anonymise(db.t.liveSessions, 'startedBy', 'live_sessions_started_by');
        anonymise(db.t.liveQuestions, 'askedBy', 'live_questions_asked_by');
        anonymise(db.t.attendanceLessons, 'openedBy', 'attendance_lessons_opened_by');
        db.t.attendanceRecords = db.t.attendanceRecords.map(x =>
          x.tenantId === t && x.markedBy === who ? (tick('attendance_records_marked_by'), { ...x, markedBy: anon }) : x,
        );
        db.t.absenceExcuses = db.t.absenceExcuses.map(x =>
          x.tenantId === t && x.givenBy === who ? (tick('absence_excuses_given_by'), { ...x, givenBy: anon }) : x,
        );
        for (const k of [
          'unit_roles_granted_by',
          'unit_roles_revoked_by',
          'class_staff_added_by',
          'org_units_created_by',
          'role_definitions_created_by',
          'calendars_updated_by',
          'branding_updated_by',
          'resources_created_by',
          'reservations_reserved_by',
          'reservations_cancelled_by',
          'class_groups_formed_by',
          'class_groups_updated_by',
          'class_video_links_added_by',
          'live_sessions_started_by',
          'live_questions_asked_by',
          'attendance_lessons_opened_by',
          'attendance_records_marked_by',
          'absence_excuses_given_by',
        ])
          anonymised[k] = tallies[k] ?? 0;
        // the institution's library (044_school_library.sql): the items, versions and course copies a person made, sent,
        // decided on or published stay for the tenant, anonymised
        {
          const n = { items: 0, made: 0, decided: 0, published: 0, copied: 0 };
          for (const [k, i] of db.t.libraryItems)
            if (i.tenantId === t && i.createdBy === who) {
              n.items++;
              db.t.libraryItems.set(k, { ...i, createdBy: anon });
            }
          db.t.libraryVersions = db.t.libraryVersions.map(v => {
            if (v.tenantId !== t) return v;
            if (v.madeBy === who) n.made++;
            if (v.decidedBy === who) n.decided++;
            if (v.publishedBy === who) n.published++;
            return {
              ...v,
              madeBy: v.madeBy === who ? anon : v.madeBy,
              decidedBy: v.decidedBy === who ? anon : v.decidedBy,
              publishedBy: v.publishedBy === who ? anon : v.publishedBy,
            };
          });
          db.t.courseCopies = db.t.courseCopies.map(c => {
            if (c.tenantId !== t || c.copiedBy !== who) return c;
            n.copied++;
            return { ...c, copiedBy: anon };
          });
          anonymised['library_items_created_by'] = n.items;
          anonymised['library_versions_made_by'] = n.made;
          anonymised['library_versions_decided_by'] = n.decided;
          anonymised['library_versions_published_by'] = n.published;
          anonymised['course_copies_copied_by'] = n.copied;
        }
        // sign-in and rosters (045_sso_roster.sql): the person's cards, the map's entries and the planned changes about them
        // go, open previews are discarded; what they made stays, anonymised (every count reported, zeros too, as 006)
        [db.t.childCredentials, erased['child_credentials']] = count(db.t.childCredentials, x => x.tenantId === t && x.personId === who);
        // the clients' counts on their cards go with the cards (the foreign key's cascade of inst.child_sign_in_clients)
        for (const [k, c] of db.t.signInClients) if (c.tenantId === t && c.personId === who) db.t.signInClients.delete(k);
        const theirIds = new Set(
          [...db.t.externalIds.values()].filter(x => x.tenantId === t && x.kind === 'person' && x.personId === who).map(x => x.externalId),
        );
        let changesGone = 0;
        for (const [runId, list] of db.t.rosterChanges) {
          const run = db.t.rosterRuns.get(runId);
          if (!run || run.tenantId !== t) continue;
          const kept = list.filter(c => {
            const [a = '', b = ''] = c.externalId.split('|');
            return !(
              (c.kind === 'person' && c.internalId === who) ||
              (c.kind !== 'person' && c.kind !== 'class' && (theirIds.has(a) || theirIds.has(b))) ||
              (c.kind === 'person' && theirIds.has(c.externalId))
            );
          });
          changesGone += list.length - kept.length;
          db.t.rosterChanges.set(runId, kept);
        }
        erased['roster_changes'] = changesGone;
        // each source keeps only the SHA-256 of their external id, and holds them instead of bringing them back (S1-06)
        erased['external_ids'] = suppressPerson(db.t, t, who, at);
        let open = 0;
        for (const [k, r] of db.t.rosterRuns)
          if (r.tenantId === t && (r.status === 'previewed' || r.status === 'held')) {
            db.t.rosterRuns.set(k, { ...r, status: 'discarded', roster: null });
            open++;
          }
        erased['roster_runs_open'] = open;
        const ssoTally: Record<string, number> = {
          child_credentials_issued_by: 0,
          class_sign_ins_created_by: 0,
          sso_connections_updated_by: 0,
          scim_tokens_created_by: 0,
          roster_sources_connected_by: 0,
          roster_runs_created_by: 0,
          roster_runs_applied_by: 0,
        };
        const bump = (k: string): void => {
          ssoTally[k] = (ssoTally[k] ?? 0) + 1;
        };
        db.t.childCredentials = db.t.childCredentials.map(x =>
          x.tenantId === t && x.issuedBy === who ? (bump('child_credentials_issued_by'), { ...x, issuedBy: anon }) : x,
        );
        for (const [k, x] of db.t.classSignIns)
          if (x.tenantId === t && x.createdBy === who) {
            bump('class_sign_ins_created_by');
            db.t.classSignIns.set(k, { ...x, createdBy: anon });
          }
        for (const [k, x] of db.t.ssoConnections)
          if (x.tenantId === t && x.updatedBy === who) {
            bump('sso_connections_updated_by');
            db.t.ssoConnections.set(k, { ...x, updatedBy: anon });
          }
        db.t.scimTokens = db.t.scimTokens.map(x =>
          x.tenantId === t && x.createdBy === who ? (bump('scim_tokens_created_by'), { ...x, createdBy: anon }) : x,
        );
        for (const [k, x] of db.t.rosterSources)
          if (x.tenantId === t && x.connectedBy === who) {
            bump('roster_sources_connected_by');
            db.t.rosterSources.set(k, { ...x, connectedBy: anon });
          }
        for (const [k, x] of db.t.rosterRuns) {
          if (x.tenantId !== t || (x.createdBy !== who && x.appliedBy !== who)) continue;
          if (x.createdBy === who) bump('roster_runs_created_by');
          if (x.appliedBy === who) bump('roster_runs_applied_by');
          db.t.rosterRuns.set(k, {
            ...x,
            createdBy: x.createdBy === who ? anon : x.createdBy,
            appliedBy: x.appliedBy === who ? anon : x.appliedBy,
          });
        }
        Object.assign(anonymised, ssoTally);
        // the person's calendar feed in the tenant (049_calendar_feeds.sql) goes: its address stops answering
        erased['calendar_feeds'] = db.t.calendarFeeds.delete(`${t}\u0000${who}`) ? 1 : 0;
        // a class's schedule (046_schedule.sql): what the person dated, released or timetabled stays for the class,
        // anonymised; the lessons they teach keep their place with the teacher anonymised
        {
          const n: Record<string, number> = {
            class_syllabi_updated_by: 0,
            content_releases_scheduled_by: 0,
            timetables_set_by: 0,
            timetables_teacher: 0,
            meetings_teacher_id: 0,
            meetings_cancelled_by: 0,
          };
          const bump = (key: string): void => {
            n[key] = (n[key] ?? 0) + 1;
          };
          for (const [key, x] of db.t.syllabi)
            if (x.tenantId === t && x.updatedBy === who) {
              bump('class_syllabi_updated_by');
              db.t.syllabi.set(key, { ...x, updatedBy: anon });
            }
          db.t.releases = db.t.releases.map(x => {
            if (x.tenantId !== t || x.scheduledBy !== who) return x;
            bump('content_releases_scheduled_by');
            return { ...x, scheduledBy: anon };
          });
          for (const [key, x] of db.t.timetables) {
            if (x.tenantId !== t) continue;
            const by = x.setBy === who;
            const teaches = x.slots.some(sl => sl.teacherId === who);
            if (by) bump('timetables_set_by');
            if (teaches) bump('timetables_teacher');
            if (by || teaches)
              db.t.timetables.set(key, {
                ...x,
                setBy: by ? anon : x.setBy,
                slots: x.slots.map(sl => (sl.teacherId === who ? { ...sl, teacherId: anon } : sl)),
              });
          }
          for (const [key, x] of db.t.meetings) {
            if (x.tenantId !== t || (x.teacherId !== who && x.cancelledBy !== who)) continue;
            if (x.teacherId === who) bump('meetings_teacher_id');
            if (x.cancelledBy === who) bump('meetings_cancelled_by');
            db.t.meetings.set(key, {
              ...x,
              teacherId: x.teacherId === who ? anon : x.teacherId,
              cancelledBy: x.cancelledBy === who ? anon : x.cancelledBy,
            });
          }
          Object.assign(anonymised, n);
        }
        // a school's announcements and conversations (048_messaging.sql): the messages the person wrote, their read marks,
        // the announcements that reached them and their rules as a guardian (or a guardian's for them) go; the
        // conversations they were in, the announcements they made and the school's rules they set stay, anonymised
        [db.t.conversationMessages, erased['conversation_messages']] = count(
          db.t.conversationMessages,
          x => x.tenantId === t && x.authorId === who,
        );
        const reads = [...db.t.conversationReads].filter(([, x]) => x.tenantId === t && x.personId === who);
        for (const [k] of reads) db.t.conversationReads.delete(k);
        erased['conversation_reads'] = reads.length;
        [db.t.announcementRecipients, erased['announcement_recipients']] = count(
          db.t.announcementRecipients,
          x => x.tenantId === t && x.personId === who,
        );
        const guards = [...db.t.guardianRules].filter(([, x]) => x.tenantId === t && (x.guardianId === who || x.wardId === who));
        for (const [k] of guards) db.t.guardianRules.delete(k);
        erased['guardian_messaging_rules'] = guards.length;
        const comm = { party: 0, minor: 0, created: 0, annCreated: 0, annUpdated: 0, published: 0, rules: 0 };
        for (const [k, c] of db.t.conversations) {
          if (c.tenantId !== t || (c.partyA !== who && c.partyB !== who && c.minorId !== who && c.createdBy !== who)) continue;
          if (c.partyA === who || c.partyB === who) comm.party++;
          if (c.minorId === who) comm.minor++;
          if (c.createdBy === who) comm.created++;
          db.t.conversations.set(k, {
            ...c,
            partyA: c.partyA === who ? anon : c.partyA,
            partyB: c.partyB === who ? anon : c.partyB,
            minorId: c.minorId === who ? null : c.minorId,
            createdBy: c.createdBy === who ? anon : c.createdBy,
          });
        }
        for (const [k, x] of db.t.announcements) {
          if (x.tenantId !== t || (x.createdBy !== who && x.updatedBy !== who)) continue;
          if (x.createdBy === who) comm.annCreated++;
          if (x.updatedBy === who) comm.annUpdated++;
          db.t.announcements.set(k, {
            ...x,
            createdBy: x.createdBy === who ? anon : x.createdBy,
            updatedBy: x.updatedBy === who ? anon : x.updatedBy,
          });
        }
        db.t.announcementRecipients = db.t.announcementRecipients.map(x =>
          x.tenantId === t && x.publishedBy === who ? (comm.published++, { ...x, publishedBy: anon }) : x,
        );
        const rules = db.t.messagingRules.get(t);
        if (rules && rules.updatedBy === who) {
          db.t.messagingRules.set(t, { ...rules, updatedBy: anon });
          comm.rules++;
        }
        Object.assign(anonymised, {
          conversations_party: comm.party,
          conversations_minor_id: comm.minor,
          conversations_created_by: comm.created,
          announcements_created_by: comm.annCreated,
          announcements_updated_by: comm.annUpdated,
          announcement_recipients_published_by: comm.published,
          messaging_rules_updated_by: comm.rules,
        });
        // homework load and oral checks (050_workload.sql): the oral checks of the learner's work go; the checks the
        // person asked for, scheduled, recorded or called off, the limits they set and the work they published over a
        // limit stay for the school, anonymised
        const load = eraseWorkload(db.t, t, who, anon);
        Object.assign(erased, load.erased);
        Object.assign(anonymised, load.anonymised);
        // a school's exams (051_exams.sql): the learner's sittings and marks go; what the person made stays, anonymised
        {
          // marking first (053_marking.sql): the learner's scripts, responses, scores and appeals go before their sittings
          const m = eraseMarking(db.t, t, who, anon);
          Object.assign(erased, m.erased);
          Object.assign(anonymised, m.anonymised);
          const x = eraseExams(db.t, t, who, anon);
          Object.assign(erased, x.erased);
          Object.assign(anonymised, x.anonymised);
        }
        // the diagnosis after the score is final (054_exam_diagnosis.sql): the learner's diagnoses go; the maps and what the
        // person computed or approved for others stay, anonymised
        {
          const x = eraseExamDiagnoses(db.t, t, who, anon);
          Object.assign(erased, x.erased);
          Object.assign(anonymised, x.anonymised);
        }
        // office hours and the public profile (052_office_hours.sql): the person's office hours, the bookings they come to
        // or hold as staff, and their profile go; their name on the bookings they made or cancelled for others stays,
        // anonymised
        const officeGone = [...db.t.officeBookings].filter(([, x]) => x.tenantId === t && (x.attendeeId === who || x.staffId === who));
        for (const [k] of officeGone) db.t.officeBookings.delete(k);
        erased['office_bookings'] = officeGone.length;
        const hours = [...db.t.officeHours].filter(([, x]) => x.tenantId === t && x.staffId === who);
        for (const [k] of hours) db.t.officeHours.delete(k);
        erased['office_hours'] = hours.length;
        [db.t.profileParts, erased['staff_profile_parts']] = count(db.t.profileParts, x => x.tenantId === t && x.personId === who);
        const profiles = [...db.t.staffProfiles].filter(([, x]) => x.tenantId === t && x.personId === who);
        for (const [k] of profiles) db.t.staffProfiles.delete(k);
        erased['staff_profiles'] = profiles.length;
        const office = { booked: 0, cancelled: 0 };
        for (const [k, x] of db.t.officeBookings) {
          if (x.tenantId !== t || (x.bookedBy !== who && x.cancelledBy !== who)) continue;
          if (x.bookedBy === who) office.booked++;
          if (x.cancelledBy === who) office.cancelled++;
          db.t.officeBookings.set(k, {
            ...x,
            bookedBy: x.bookedBy === who ? anon : x.bookedBy,
            cancelledBy: x.cancelledBy === who ? anon : x.cancelledBy,
          });
        }
        Object.assign(anonymised, { office_bookings_booked_by: office.booked, office_bookings_cancelled_by: office.cancelled });
        // pedagogy at run time (LX-PED): a teacher's predictions are theirs alone and go; the bindings they saved and the
        // policies they published stay for the tenant, anonymised
        [db.t.classPredictions, erased['class_predictions']] = count(db.t.classPredictions, x => x.tenantId === t && x.madeBy === who);
        let bound = 0;
        for (const [k, x] of db.t.pedagogyBindings)
          if (x.tenantId === t && x.savedBy === who) {
            db.t.pedagogyBindings.set(k, { ...x, savedBy: anon });
            bound++;
          }
        let published = 0;
        db.t.pedagogyPolicies = db.t.pedagogyPolicies.map(x =>
          x.tenantId === t && x.publishedBy === who ? (published++, { ...x, publishedBy: anon }) : x,
        );
        Object.assign(anonymised, { pedagogy_bindings_saved_by: bound, pedagogy_policies_published_by: published });
        // tutoring: the person's clients, as a learner or as a tutor. A client with money on record (ledger entries or
        // packages) stays as tax law requires, anonymised: its name and the person's id go, with its notes, reports and
        // the bookings no entry charges; the rest waits for the retention category tutor_ledger. Any other client goes
        // with everything. Their availability goes; who booked or cancelled someone else's lesson, or is the guardian
        // who pays, stays, anonymised
        const swap = (id: string): string => (id === who ? anon : id);
        const clientsOf = new Set(
          [...db.t.tutorClients.values()].filter(c => c.tenantId === t && (c.learnerId === who || c.tutorId === who)).map(c => c.id),
        );
        const moneyKept = new Set(
          [...clientsOf].filter(id => db.t.tutorLedger.some(e => e.clientId === id) || db.t.tutorPackages.some(p => p.clientId === id)),
        );
        erased['tutor_reports'] = db.t.tutorReports.filter(r => clientsOf.has(r.clientId)).length;
        db.t.tutorReports = db.t.tutorReports.filter(r => !clientsOf.has(r.clientId));
        erased['tutor_client_notes'] = db.t.tutorNotes.filter(n => clientsOf.has(n.clientId)).length;
        db.t.tutorNotes = db.t.tutorNotes.filter(n => !clientsOf.has(n.clientId));
        if (moneyKept.size > 0) {
          const charged = new Set(db.t.tutorLedger.map(e => e.bookingId).filter((b): b is string => b !== null));
          let gone = 0;
          let keptBookings = 0;
          for (const [k, b] of db.t.tutorBookings) {
            if (!moneyKept.has(b.clientId)) continue;
            if (!charged.has(b.id)) {
              db.t.tutorBookings.delete(k);
              gone++;
            } else {
              // the reason typed when it was cancelled goes too (R2-S2-07; 032_features_r2.sql)
              db.t.tutorBookings.set(k, { ...b, learnerId: swap(b.learnerId), tutorId: swap(b.tutorId), reason: '' });
              keptBookings++;
            }
          }
          erased['tutor_bookings'] = gone;
          anonymised['tutor_bookings_kept'] = keptBookings;
          let entries = 0;
          db.t.tutorLedger = db.t.tutorLedger.map(e =>
            moneyKept.has(e.clientId)
              ? (entries++,
                {
                  ...e,
                  learnerId: swap(e.learnerId),
                  tutorId: swap(e.tutorId),
                  recordedBy: swap(e.recordedBy),
                  // the free text goes; a provider's reference stays only as the vendor's opaque id (S2-12)
                  description: '',
                  // a `manual` entry's reference is the tutor's own note, never a vendor's id (R2-S2-07)
                  providerRef:
                    e.provider !== 'manual' && e.providerRef !== null && /^[A-Za-z0-9_.:-]{1,200}$/.test(e.providerRef)
                      ? e.providerRef
                      : null,
                })
              : e,
          );
          let packs = 0;
          db.t.tutorPackages = db.t.tutorPackages.map(p =>
            moneyKept.has(p.clientId) ? (packs++, { ...p, learnerId: swap(p.learnerId), tutorId: swap(p.tutorId) }) : p,
          );
          for (const id of moneyKept) {
            const c = db.t.tutorClients.get(id);
            if (c) db.t.tutorClients.set(id, { ...c, name: 'erased', learnerId: swap(c.learnerId), tutorId: swap(c.tutorId) });
          }
          Object.assign(anonymised, { tutor_ledger: entries, tutor_packages: packs, tutor_clients: moneyKept.size });
          retained.push(
            "tutor_ledger: an erased client's charges, payments, refunds and packages are kept, anonymised, as tax law requires (retention category tutor_ledger)",
          );
        }
        const dropped = new Set([...clientsOf].filter(id => !moneyKept.has(id)));
        dropClients(db.t, dropped);
        erased['tutor_clients'] = dropped.size;
        let paying = 0;
        for (const [k, c] of db.t.tutorClients)
          if (c.tenantId === t && c.guardianId === who) {
            paying++;
            db.t.tutorClients.set(k, { ...c, guardianId: anon });
          }
        anonymised['tutor_clients_guardian_id'] = paying;
        erased['tutor_availability'] = db.t.tutorAvailability.delete(`${t}|${who}`) ? 1 : 0;
        let booked = 0;
        let cancelled = 0;
        for (const [k, b] of db.t.tutorBookings) {
          if (b.tenantId !== t) continue;
          const next = {
            ...b,
            bookedBy: b.bookedBy === who ? (booked++, anon) : b.bookedBy,
            cancelledBy: b.cancelledBy === who ? (cancelled++, anon) : b.cancelledBy,
          };
          db.t.tutorBookings.set(k, next);
        }
        Object.assign(anonymised, { tutor_bookings_booked_by: booked, tutor_bookings_cancelled_by: cancelled });
        // the gradebook: the learner's entries go; who recorded others' entries, set a gradebook or made a scale stays,
        // anonymised
        erased['grade_entries'] = db.t.gradeEntries.filter(e => e.tenantId === t && e.learnerId === who).length;
        let recorded = 0;
        db.t.gradeEntries = db.t.gradeEntries
          .filter(e => !(e.tenantId === t && e.learnerId === who))
          .map(e => (e.tenantId === t && e.recordedBy === who ? (recorded++, { ...e, recordedBy: anon }) : e));
        let setBooks = 0;
        for (const [k, b] of db.t.gradebooks)
          if (b.tenantId === t && b.setBy === who) {
            setBooks++;
            db.t.gradebooks.set(k, { ...b, setBy: anon });
          }
        let scalesMade = 0;
        db.t.gradeScales = db.t.gradeScales.map(x =>
          x.tenantId === t && x.createdBy === who ? (scalesMade++, { ...x, createdBy: anon }) : x,
        );
        Object.assign(anonymised, {
          grade_entries_recorded_by: recorded,
          gradebooks_set_by: setBooks,
          grade_scales_created_by: scalesMade,
        });
        db.t.versions = db.t.versions.filter(v => !theirs.has(v.submissionId));
        // who asked for work again stays, anonymised
        let asked = 0;
        db.t.versions = db.t.versions.map(v => {
          const s = db.t.submissions.get(v.submissionId);
          return s?.tenantId === t && v.reopenedBy === who ? (asked++, { ...v, reopenedBy: anon }) : v;
        });
        anonymised['submission_versions_reopened_by'] = asked;
        // the grades, comments and rubrics the person gave stay with the class, anonymised
        let gave = 0;
        db.t.grades = db.t.grades.map(g => (g.tenantId === t && g.gradedBy === who ? (gave++, { ...g, gradedBy: anon }) : g));
        anonymised['submission_grades_graded_by'] = gave;
        gave = 0;
        db.t.comments = db.t.comments.map(c => (c.tenantId === t && c.by === who ? (gave++, { ...c, by: anon }) : c));
        anonymised['submission_comments_made_by'] = gave;
        gave = 0;
        for (const [k, rb] of db.t.rubrics)
          if (rb.tenantId === t && rb.setBy === who) {
            db.t.rubrics.set(k, { ...rb, setBy: anon });
            gave++;
          }
        anonymised['assignment_rubrics_set_by'] = gave;
        // assignments: the person's own variants and extensions go; what they made or set stays, anonymised
        [db.t.variants, erased['assignment_variants']] = count(db.t.variants, x => x.tenantId === t && x.learnerId === who);
        [db.t.extensions, erased['assignment_extensions']] = count(db.t.extensions, x => x.tenantId === t && x.learnerId === who);
        let named = 0;
        let assigned = 0;
        let approved = 0;
        for (const [k, x] of db.t.assignments) {
          if (x.tenantId !== t) continue;
          let next = x;
          if (x.learners?.includes(who)) {
            next = { ...next, learners: x.learners.map(l => (l === who ? anon : l)) };
            named++;
          }
          if (x.createdBy === who) {
            next = { ...next, createdBy: anon };
            assigned++;
          }
          // who approved an agent's draft stays as evidence of human oversight, anonymised
          if (next.aiDraft?.approvedBy === who) {
            next = { ...next, aiDraft: { ...next.aiDraft, approvedBy: anon } };
            approved++;
          }
          if (next !== x) db.t.assignments.set(k, next);
        }
        let setBy = 0;
        db.t.variants = db.t.variants.map(v => (v.tenantId === t && v.setBy === who ? (setBy++, { ...v, setBy: anon }) : v));
        let grantedBy = 0;
        db.t.extensions = db.t.extensions.map(v =>
          v.tenantId === t && v.grantedBy === who ? (grantedBy++, { ...v, grantedBy: anon }) : v,
        );
        Object.assign(anonymised, {
          assignments_learners: named,
          assignments_created_by: assigned,
          assignments_approved_by: approved,
          assignment_variants_set_by: setBy,
          assignment_extensions_granted_by: grantedBy,
        });
        [db.t.enrolments, erased['enrolments']] = count(db.t.enrolments, x => x.tenantId === t && x.personId === who);
        // the lifecycle, applications and the record (043_enrolment_life.sql)
        {
          const life = eraseEnrolmentLife(db, t, who, anon);
          Object.assign(erased, life.erased);
          Object.assign(anonymised, life.anonymised);
          // early warnings, progress reports, normalisation and the portfolio (055_grades_reports.sql)
          const grades = eraseGrades(db, t, who, anon);
          Object.assign(erased, grades.erased);
          Object.assign(anonymised, grades.anonymised);
          // LTI 1.3 Advantage (056_lti.sql)
          const lti = eraseLti(db, t, who, anon);
          Object.assign(erased, lti.erased);
          Object.assign(anonymised, lti.anonymised);
          // programmes and course registration (057_programmes.sql)
          const progs = eraseProgrammes(db, t, who, anon);
          Object.assign(erased, progs.erased);
          Object.assign(anonymised, progs.anonymised);
          // graduation: scenarios and transcripts (064_graduation.sql)
          const grad = eraseGraduation(db, t, who, anon, at);
          Object.assign(erased, grad.erased);
          Object.assign(anonymised, grad.anonymised);
          // credentials: offers and awards go; a credential keeps its place, revoked and emptied (066_credentials.sql)
          const cred = eraseCredentials(db, t, who, anon, at);
          Object.assign(erased, cred.erased);
          Object.assign(anonymised, cred.anonymised);
          // the evaluations a person answered, and their name on reports, forms, evaluations and exports (058_school_reports.sql)
          const reports = eraseSchoolReports(db, t, who, anon);
          Object.assign(erased, reports.erased);
          Object.assign(anonymised, reports.anonymised);
          // the learning record store and wellbeing alerts (060_lrs_wellbeing.sql)
          for (const part of [eraseLrs(db, t, who, anon), eraseWellbeing(db, t, who, anon)]) {
            Object.assign(erased, part.erased);
            Object.assign(anonymised, part.anonymised);
          }
        }
        let made = 0;
        let revoked = 0;
        for (const [k, i] of db.t.invitations) {
          if (i.tenantId !== t) continue;
          let next = i;
          if (i.createdBy === who) {
            next = { ...next, createdBy: anon };
            made++;
          }
          if (i.revokedBy === who) {
            next = { ...next, revokedBy: anon };
            revoked++;
          }
          if (next !== i) db.t.invitations.set(k, next);
        }
        Object.assign(anonymised, { invitations_created_by: made, invitations_revoked_by: revoked });
        // the classes: what the person made in them stays for the class, anonymised
        let spaces = 0;
        for (const [k, c] of db.t.spaces)
          if (c.tenantId === t && c.createdBy === who) {
            db.t.spaces.set(k, { ...c, createdBy: anon });
            spaces++;
          }
        const mine = <T>(rows: T[], is: (x: T) => boolean, to: (x: T) => T): [T[], number] => {
          let n = 0;
          const out = rows.map(x => {
            if (!is(x)) return x;
            n++;
            return to(x);
          });
          return [out, n];
        };
        let posts: number;
        let attached: number;
        [db.t.posts, posts] = mine(
          db.t.posts,
          x => x.tenantId === t && x.authorId === who,
          x => ({ ...x, authorId: anon }),
        );
        [db.t.classRoadmaps, attached] = mine(
          db.t.classRoadmaps,
          x => x.tenantId === t && x.attachedBy === who,
          x => ({ ...x, attachedBy: anon }),
        );
        Object.assign(anonymised, { class_spaces_created_by: spaces, class_posts_author: posts, class_roadmaps_attached_by: attached });
        retained.push('class_posts: a class keeps its stream and material, anonymised (the other members still learn from it)');
      } else {
        retained.push('audit_log: kept as the law requires (AI Act art. 19, 26(6); GDPR art. 17(3)(b), (e)), ids only');
      }
      const step: ErasureStep = { requestId: id, context, erased, anonymised, retained, at };
      db.t.steps.push(step);
      const out: StepResult = { erased, anonymised, retained };
      return Promise.resolve(out);
    },
    completionEntry(id, correlationId, at) {
      // as inst.erasure_audit
      const r = db.t.erasures.get(id);
      if (!r || r.requestedBy !== person || (r.status !== 'requested' && r.status !== 'running')) return Promise.resolve(false);
      const e = {
        tenantId: r.tenantId,
        action: 'audit.erasure_completed',
        target: r.id,
        outcome: 'ok' as const,
        reasons: [],
        correlationId,
      };
      chainWrite(db, 'service:erasure', 'service', e, at);
      return Promise.resolve(true);
    },
    finishErasure(id, at) {
      const r = db.t.erasures.get(id);
      const all = ERASURE_CONTEXTS.every(c => db.t.steps.some(s => s.requestId === id && s.context === c));
      if (!r || !all || r.requestedBy !== person || (r.status !== 'requested' && r.status !== 'running')) return Promise.resolve(false);
      // the receipt names the person no more, so it cannot be joined to the anonymised proof
      const anon = erasedId(id);
      db.t.erasures.set(id, {
        ...r,
        status: 'done',
        finishedAt: at,
        subjectId: anon,
        requestedBy: r.requestedBy === r.subjectId ? anon : r.requestedBy,
      });
      return Promise.resolve(true);
    },
    exportParts(tenantId, subjectId) {
      // as inst.export_parts
      if (!mayRead(tenantId, subjectId)) return Promise.resolve(null);
      const s = subjectId;
      const t = db.t;
      const rows = <T extends object>(list: Iterable<T>, keep: (x: T) => boolean): Record<string, unknown>[] =>
        [...list].filter(keep).map(x => ({ ...x }) as Record<string, unknown>);
      const inT = (x: { tenantId: string }): boolean => x.tenantId === tenantId;
      const learnerOrMember = (x: { tenantId: string; learnerId: string; members?: readonly string[] | null }): boolean =>
        inT(x) && (x.learnerId === s || (x.members ?? []).includes(s));
      const clients = [...t.tutorClients.values()].filter(c => inT(c) && c.learnerId === s);
      const theirs = new Set([...t.submissions.values()].filter(learnerOrMember).map(x => x.id));
      const prefs = t.notifyPrefs.get(s);
      const out: Record<ExportPart, Record<string, unknown>[]> = {
        notify_prefs: prefs ? [{ ...prefs }] : [],
        push_devices: t.pushSubs.filter(x => x.personId === s).map(x => ({ createdAt: x.createdAt })),
        notifications: rows(t.notifications, x => inT(x) && x.personId === s),
        enrolments: rows(t.enrolments, x => inT(x) && x.personId === s),
        share_contracts: rows(t.shareContracts.values(), x => inT(x) && x.personId === s),
        shared_events: rows(t.sharedEvents, x => inT(x) && x.personId === s),
        class_posts: rows(t.posts, x => inT(x) && x.authorId === s),
        assignments: [...t.assignments.values()].filter(x => inT(x) && (x.learners ?? []).includes(s)).map(x => ({ ...x, learners: [s] })),
        assignment_variants: rows(t.variants, x => inT(x) && x.learnerId === s),
        assignment_extensions: rows(t.extensions, x => inT(x) && x.learnerId === s),
        assignment_groups: rows(t.groups, x => inT(x) && x.members.includes(s)),
        submissions: rows(t.submissions.values(), learnerOrMember),
        // the rows of the subject's submissions (in Postgres each row names its learner and group as the submission does)
        submission_parts: rows(t.parts, x => theirs.has(x.submissionId)),
        submission_versions: rows(t.versions, x => theirs.has(x.submissionId)),
        submission_grades: rows(t.grades, x => theirs.has(x.submissionId)),
        submission_comments: rows(t.comments, x => theirs.has(x.submissionId)),
        peer_reviews_written: rows(t.peerReviews, x => inT(x) && x.reviewerId === s),
        peer_reviews_received: t.peerReviews
          .filter(x => inT(x) && x.authors.includes(s) && x.status === 'submitted')
          .map(x => {
            const { reviewerId, ...rest } = x;
            return x.anonymous ? { ...rest } : { ...rest, reviewerId };
          }),
        tutor_clients: clients.map(c => ({ ...c })),
        // the notes the person wrote as a tutor, never those written about them (ADR 042, R2-S2-12)
        tutor_client_notes: rows(t.tutorNotes, n => inT(n) && n.tutorId === s),
        tutor_bookings: rows(t.tutorBookings.values(), x => inT(x) && x.learnerId === s),
        tutor_packages: rows(t.tutorPackages, x => inT(x) && x.learnerId === s),
        tutor_ledger: rows(t.tutorLedger, x => inT(x) && x.learnerId === s),
        tutor_reports: rows(t.tutorReports, x => inT(x) && x.learnerId === s),
        grade_entries: rows(t.gradeEntries, x => inT(x) && x.learnerId === s),
        class_reteach: t.classReteach.filter(x => inT(x) && x.learners.includes(s)).map(x => ({ ...x, learners: [s] })),
        tdev_rehearsals: rows(t.tdevRehearsals, x => inT(x) && x.personId === s),
        tdev_simulations: rows(t.tdevSimulations, x => inT(x) && x.personId === s),
        ...exportTdevCommunity(t, tenantId, s),
        class_predictions: rows(t.classPredictions, x => inT(x) && x.madeBy === s),
        unit_roles: rows(t.unitRoles, x => inT(x) && x.personId === s),
        class_staff: rows(t.classStaff, x => inT(x) && x.personId === s),
        reservations: rows(t.reservations.values(), x => inT(x) && x.reservedBy === s),
        ...exportEnrolmentLife(db, tenantId, s),
        ...exportGrades(db, tenantId, s),
        ...exportLti(db, tenantId, s),
        ...exportSchoolReports(db, tenantId, s),
        // sign-in and rosters (S1-SSO): the person's cards without their secrets, and what the sources said about them
        child_credentials: t.childCredentials
          .filter(x => inT(x) && x.personId === s)
          .map(x => ({
            tenantId: x.tenantId,
            classId: x.classId,
            personId: x.personId,
            cardName: x.cardName,
            version: x.version,
            status: x.status,
            issuedBy: x.issuedBy,
            issuedAt: x.issuedAt,
            failures: x.failures,
            lockedUntil: x.lockedUntil,
            lastSignInAt: x.lastSignInAt,
          })),
        external_ids: rows(t.externalIds.values(), x => inT(x) && x.personId === s),
        class_groups: rows(t.classGroups.values(), x => inT(x) && x.members.includes(s)),
        live_answers: rows(t.liveAnswers, x => inT(x) && x.learnerId === s),
        attendance_records: rows(t.attendanceRecords, x => inT(x) && x.learnerId === s),
        absence_excuses: rows(t.absenceExcuses, x => inT(x) && (x.learnerId === s || x.givenBy === s)),
        conversations: rows(t.conversations.values(), x => inT(x) && (x.partyA === s || x.partyB === s)),
        conversation_messages: rows(t.conversationMessages, x => inT(x) && x.authorId === s),
        announcement_recipients: rows(t.announcementRecipients, x => inT(x) && x.personId === s),
        guardian_messaging_rules: rows(t.guardianRules.values(), x => inT(x) && (x.guardianId === s || x.wardId === s)),
        oral_checks: rows(t.oralChecks.values(), x => inT(x) && x.learnerId === s),
        ...exportExams(t, tenantId, s),
        ...exportMarking(t, tenantId, s),
        office_hours: rows(t.officeHours.values(), x => inT(x) && x.staffId === s),
        office_bookings: rows(t.officeBookings.values(), x => inT(x) && (x.staffId === s || x.attendeeId === s || x.bookedBy === s)),
        staff_profiles: rows(t.staffProfiles.values(), x => inT(x) && x.personId === s),
        ...exportExamDiagnoses(t, tenantId, s),
        ...exportProgrammes(db, tenantId, s),
        ...exportReflections(db, tenantId, s),
        ...exportGraduation(db, tenantId, s),
        ...exportCredentials(db, tenantId, s),
      };
      // the parts in the order of EXPORT_PARTS, as inst.export_parts (028_iam.sql) and the PostgreSQL adapter give them
      return Promise.resolve(Object.fromEntries(EXPORT_PARTS.map(p => [p, out[p]])) as typeof out);
    },
    subjectRecord(tenantId, subjectId) {
      if (!mayRead(tenantId, subjectId)) return Promise.resolve(null);
      const m = db.t.members.get(key(tenantId, subjectId));
      return Promise.resolve({
        membership: m ? { roles: [...m.roles], status: m.status, since: m.createdAt } : null,
        relations: db.t.relations
          .filter(x => x.tenantId === tenantId && (x.subjectId === subjectId || x.objectId === subjectId))
          .map(x => ({ subjectId: x.subjectId, relation: x.relation, objectId: x.objectId })),
      });
    },
    sweep(now) {
      // as inst.retention_sweep_batch (031): the worker's, never a person's
      if (!person.startsWith(SERVICE_PREFIX)) return refused('the retention sweep by a person');
      const old = (tenant: string, category: string, at: number | null): boolean =>
        at !== null && at < now - DAY_MS * days(tenant, category);
      let items = 0;
      let receipts = 0;
      for (const [k, i] of db.t.oversight)
        if ((i.status === 'rejected' || i.status === 'used') && old(i.tenantId, 'oversight_items', i.decidedAt ?? i.createdAt)) {
          db.t.oversight.delete(k);
          items++;
        }
      const out: Record<string, number> = { oversight_items: items };
      [db.t.consents, out['withdrawn_consents']] = count(
        db.t.consents,
        c => c.status === 'withdrawn' && old(c.tenantId, 'withdrawn_consents', c.withdrawnAt),
      );
      [db.t.requests, out['guardian_requests']] = count(db.t.requests, r => old(r.tenantId, 'guardian_requests', r.requestedAt));
      for (const [k, r] of db.t.erasures)
        if (r.status === 'done' && old(r.tenantId, 'erasure_receipts', r.finishedAt)) {
          db.t.erasures.delete(k);
          db.t.steps = db.t.steps.filter(s => s.requestId !== k);
          receipts++;
        }
      out['erasure_receipts'] = receipts;
      [db.t.sharedEvents, out['shared_learning']] = count(db.t.sharedEvents, e => {
        const c = db.t.shareContracts.get(e.contractId);
        if (!c) return false;
        // ended by someone, its time over or its enrolment ended, whichever came first
        const until = db.t.enrolments.find(x => x.id === c.enrolmentId && x.tenantId === c.tenantId)?.until ?? null;
        const ends = [c.endedAt, c.until, until].filter((t): t is number => t !== null);
        return ends.length > 0 && old(c.tenantId, 'shared_learning', Math.min(...ends));
      });
      const before = db.t.notifications.length;
      db.t.notifications = db.t.notifications.filter(n => !old(n.tenantId, 'notifications', n.createdAt));
      out['notifications'] = before - db.t.notifications.length;
      db.t.deliveries = db.t.deliveries.filter(d => db.t.notifications.some(n => n.id === d.notificationId));
      [db.t.webhookDeliveries, out['webhook_deliveries']] = count(db.t.webhookDeliveries, d =>
        old(d.tenantId, 'webhook_deliveries', d.createdAt),
      );
      const aged = new Set(
        [...db.t.submissions.values()].filter(x => old(x.tenantId, 'submissions', x.receivedAt ?? x.startedAt)).map(x => x.id),
      );
      dropParts(db.t, p => aged.has(p.submissionId), now);
      for (const k of aged) db.t.submissions.delete(k);
      dropFeedback(db.t, aged);
      dropPeerReviews(db.t, aged);
      db.t.versions = db.t.versions.filter(v => !aged.has(v.submissionId));
      out['submissions'] = aged.size;
      // grades, from the day a grade was taken; a correction goes with the grade it replaced
      const oldGrades = new Set(db.t.gradeEntries.filter(e => old(e.tenantId, 'grades', e.takenAt)).map(e => e.id));
      for (let grew = true; grew;) {
        grew = false;
        for (const e of db.t.gradeEntries)
          if (e.replaces !== null && oldGrades.has(e.replaces) && !oldGrades.has(e.id)) {
            oldGrades.add(e.id);
            grew = true;
          }
      }
      db.t.gradeEntries = db.t.gradeEntries.filter(e => !oldGrades.has(e.id));
      out['grades'] = oldGrades.size;
      [db.t.posts, out['class_posts']] = count(db.t.posts, p => old(p.tenantId, 'class_posts', p.createdAt));
      cascadeWorkload(db.t);
      out['oral_checks'] = sweepOralChecks(db.t, (tenantId, at) => old(tenantId, 'oral_checks', at));
      out['wellbeing_alerts'] = sweepWellbeing(db.t, (tenantId, at) => old(tenantId, 'wellbeing_alerts', at));
      out['lrs_statements'] = sweepLrs(db.t, (tenantId, at) => old(tenantId, 'lrs_statements', at));
      // phase 4's personal data (phase-4 review S1-08), as inst.retention_sweep_batch (031)
      const dropFrom = <V extends { readonly tenantId: string }>(m: Map<string, V>, gone: (v: V) => boolean): number => {
        let k = 0;
        for (const [id, v] of m)
          if (gone(v)) {
            m.delete(id);
            k++;
          }
        return k;
      };
      out['applications'] = dropFrom(
        db.t.applications,
        a => (a.status === 'declined' || a.status === 'lapsed') && old(a.tenantId, 'applications', a.decidedAt ?? a.updatedAt),
      );
      let runs = 0;
      for (const [id, r] of db.t.rosterRuns)
        if ((r.status === 'previewed' || r.status === 'held') && r.createdAt < now - ROSTER_LIMITS.previewMs) {
          db.t.rosterRuns.set(id, { ...r, status: 'discarded', roster: null });
          runs++;
        } else if (r.status !== 'previewed' && r.status !== 'held' && old(r.tenantId, 'roster_runs', r.createdAt)) {
          db.t.rosterRuns.delete(id);
          db.t.rosterChanges.delete(id);
          runs++;
        }
      out['roster_runs'] = runs + dropFrom(db.t.externalIds, e => e.state === 'removed' && old(e.tenantId, 'roster_runs', e.updatedAt));
      out['roster_suppressions'] = dropFrom(db.t.rosterSuppressions, x => x.expiresAt <= now);
      let msgs: number;
      [db.t.conversationMessages, msgs] = count(db.t.conversationMessages, x => old(x.tenantId, 'messages', x.createdAt));
      const gone = new Set(
        [...db.t.announcements.values()].filter(a => a.status !== 'scheduled' && old(a.tenantId, 'messages', a.updatedAt)).map(a => a.id),
      );
      for (const id of gone) db.t.announcements.delete(id);
      db.t.announcementRecipients = db.t.announcementRecipients.filter(x => !gone.has(x.announcementId));
      // a conversation whose last message is past the period goes, with its messages and reads (S1-R2-08)
      const ended = new Set([...db.t.conversations.values()].filter(c => old(c.tenantId, 'messages', c.lastMessageAt)).map(c => c.id));
      for (const id of ended) db.t.conversations.delete(id);
      db.t.conversationMessages = db.t.conversationMessages.filter(x => !ended.has(x.conversationId));
      for (const [k, r] of db.t.conversationReads) if (ended.has(r.conversationId)) db.t.conversationReads.delete(k);
      out['messages'] = msgs + gone.size + ended.size;
      let marks: number;
      let excuses: number;
      [db.t.attendanceRecords, marks] = count(db.t.attendanceRecords, x => old(x.tenantId, 'attendance', x.lessonAt));
      [db.t.absenceExcuses, excuses] = count(db.t.absenceExcuses, x => old(x.tenantId, 'attendance', x.to));
      out['attendance'] = marks + excuses;
      [db.t.liveAnswers, out['live_answers']] = count(db.t.liveAnswers, x => old(x.tenantId, 'live_answers', x.answeredAt));
      out['office_bookings'] = dropFrom(db.t.officeBookings, b => old(b.tenantId, 'office_bookings', b.endsAt));
      // a child's card whose membership ended 30 days ago or is gone
      [db.t.childCredentials, out['ended_cards']] = count(db.t.childCredentials, x => {
        const m = db.t.members.get(key(x.tenantId, x.personId));
        return !m || (m.status === 'ended' && m.updatedAt < now - 30 * DAY_MS);
      });
      // one client's count of wrong tries on a child's sign-in once its window and its pause are over (S1-19); a card's
      // counts go with the card (the foreign key's cascade)
      const cards = new Set(db.t.childCredentials.map(x => `${x.tenantId}|${x.classId}|${x.personId}`));
      dropFrom(db.t.signInClients, c => c.personId !== null && !cards.has(`${c.tenantId}|${c.classId}|${c.personId}`));
      out['sign_in_clients'] = dropFrom(
        db.t.signInClients,
        c => Math.max(c.windowStart + CHILD_LIMITS.classWindowMs, c.pausedUntil ?? 0) < now,
      );
      // wallet offers, from their redemption else their end; the grades sent to platforms, sent or failed (S1-19)
      const offers = [...db.t.credentialOffers.values()].filter(o => old(o.tenantId, 'wallet_offers', o.issuedAt ?? o.expiresAt));
      for (const o of offers) db.t.credentialOffers.delete(o.id);
      out['wallet_offers'] = offers.length;
      const scores = [...db.t.ltiScores.values()].filter(
        x => (x.status === 'sent' || x.status === 'failed') && old(x.tenantId, 'lti_scores', x.updatedAt),
      );
      for (const x of scores) db.t.ltiScores.delete(x.id);
      out['lti_scores'] = scores.length;
      // an erased client kept for its money, once its newest entry is old enough, with its ledger, packages and bookings
      const lapsed = new Set(
        [...db.t.tutorClients.values()]
          .filter(c => c.learnerId.startsWith('erased:') || c.tutorId.startsWith('erased:'))
          .filter(c => {
            const newest = Math.max(
              c.createdAt,
              ...db.t.tutorLedger.filter(e => e.clientId === c.id).map(e => e.recordedAt),
              ...db.t.tutorPackages.filter(p => p.clientId === c.id).map(p => p.boughtAt),
            );
            return old(c.tenantId, 'tutor_ledger', newest);
          })
          .map(c => c.id),
      );
      dropClients(db.t, lapsed);
      out['tutor_ledger'] = lapsed.size;
      // the outsiders' refusals after 90 days (R2-S1-06, as inst.retention_sweep_batch)
      let refusals = 0;
      for (const k of [...db.t.securityEvents.keys()])
        if (Number(k.split('|').at(-1)) < now - 90 * DAY_MS) {
          db.t.securityEvents.delete(k);
          refusals++;
        }
      out['security_events'] = refusals;
      return Promise.resolve(out);
    },
  };
}

/** As cloud/sql/institutions/007_enrolment.sql: the policies' rules, and inst.accept_invitation (security definer). */
function enrolmentFor(db: { t: Tables }, person: string): EnrolmentStore {
  const f = factsFor(db, person);
  const pi = policyOf('invitations');
  const pe = policyOf('enrolments');
  const row = (i: Invitation) => ({
    tenant_id: i.tenantId,
    created_by: i.createdBy,
    status: i.status,
    role: i.role,
    revoked_by: i.revokedBy,
  });
  const byCode = (code: string): Invitation | undefined => [...db.t.invitations.values()].find(i => i.code === code);
  return {
    ...enrolmentLifeFor(db, f),
    createInvitation(i) {
      if (i.uses !== 0 || i.revokedAt !== null || !rowAllowed(pi.insert, row(i), f)) return refused('this invitation');
      if (byCode(i.code)) return Promise.resolve(false);
      if (db.t.invitations.has(i.id)) return Promise.reject(new Error(`invitation ${i.id} exists`));
      db.t.invitations.set(i.id, i);
      return Promise.resolve(true);
    },
    invitation(id) {
      const i = db.t.invitations.get(id);
      return Promise.resolve(i && rowAllowed(pi.select, row(i), f) ? i : null);
    },
    invitations(tenantId) {
      return Promise.resolve(
        [...db.t.invitations.values()]
          .filter(i => i.tenantId === tenantId && rowAllowed(pi.select, row(i), f))
          .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1)),
      );
    },
    revoke(id, at) {
      const i = db.t.invitations.get(id);
      if (!i || i.status !== 'active' || !pi.update || !rowAllowed(pi.update, row(i), f) || !rowAllowed(pi.select, row(i), f))
        return Promise.resolve(false);
      const next: Invitation = { ...i, status: 'revoked', revokedBy: person, revokedAt: at };
      if (!rowAllowed(pi.updateCheck ?? pi.update, row(next), f)) return refused('this revocation');
      db.t.invitations.set(id, next);
      return Promise.resolve(true);
    },
    preview(code, now) {
      const i = byCode(code);
      const t = i ? db.t.tenants.get(i.tenantId) : undefined;
      if (!i || !t) return Promise.resolve(null);
      return Promise.resolve({
        tenantId: t.id,
        tenantName: t.name,
        tenantKind: t.kind,
        role: i.role,
        classId: i.classId,
        state: invitationState(i, now),
        expiresAt: i.expiresAt,
      });
    },
    accept(code, enrolmentId, at) {
      const no = (status: Exclude<AcceptResult['status'], 'enrolled' | 'already'>): Promise<AcceptResult> => Promise.resolve({ status });
      const i = byCode(code);
      if (!i) return no('not_found');
      const had = db.t.enrolments.find(e => e.invitationId === i.id && e.personId === person);
      if (had)
        return Promise.resolve({
          status: 'already',
          tenantId: i.tenantId,
          invitationId: i.id,
          enrolmentId: had.id,
          role: had.role,
          joined: false,
          invitedBy: i.createdBy,
        });
      const state = invitationState(i, at);
      if (state !== 'active') return no(state);
      const t = db.t.tenants.get(i.tenantId);
      if (!t || t.status !== 'active' || !t.enabled) return no('suspended');
      if (i.role === 'learner' && !db.t.dpas.some(d => d.tenantId === t.id && d.textVersion === DPA_VERSION)) return no('no_dpa');
      // nobody joins while their erasure runs (the erasure's steps are separate transactions)
      if (
        [...db.t.erasures.values()].some(
          x => x.tenantId === t.id && x.subjectId === person && (x.status === 'requested' || x.status === 'running'),
        )
      )
        return no('suspended');
      const k = key(t.id, person);
      const m = db.t.members.get(k);
      if (m?.status === 'suspended') return no('suspended');
      let joined = false;
      if (!m || m.status === 'ended') {
        // an ended membership holds no place either: both take one only if the tenant has room
        const count = [...db.t.members.values()].filter(x => x.tenantId === t.id && x.status !== 'ended').length;
        if (count >= t.maxMembers) return no('full');
        db.t.members.set(
          k,
          m
            ? { ...m, roles: [i.role], status: 'active', updatedAt: at }
            : { tenantId: t.id, personId: person, roles: [i.role], status: 'active', createdAt: at, updatedAt: at },
        );
        joined = true;
      } else if (m.status !== 'active' || !m.roles.includes(i.role))
        // an invited membership becomes active by accepting; the role is added when missing
        db.t.members.set(k, { ...m, roles: m.roles.includes(i.role) ? m.roles : [...m.roles, i.role], status: 'active', updatedAt: at });
      db.t.invitations.set(i.id, { ...i, uses: i.uses + 1 });
      // an enrolment that comes from an offered place names its application, which is enrolled (043's triggers)
      const e: Enrolment = fromOffer(db, {
        id: enrolmentId,
        tenantId: t.id,
        personId: person,
        invitationId: i.id,
        role: i.role,
        classId: i.classId,
        from: at,
        until: null,
        state: 'active',
        unitId: null,
        applicationId: null,
        previousId: null,
        suspendedUntil: null,
        revision: 1,
        updatedAt: at,
      });
      db.t.enrolments.push(e);
      return Promise.resolve({
        status: 'enrolled',
        tenantId: t.id,
        invitationId: i.id,
        enrolmentId: e.id,
        role: e.role,
        joined,
        invitedBy: i.createdBy,
      });
    },
    enrolment(id) {
      const e = db.t.enrolments.find(x => x.id === id);
      const row = e && withUnit(db, e);
      return Promise.resolve(
        row && rowAllowed(pe.select, { tenant_id: row.tenantId, person_id: row.personId, class_id: row.classId, unit_id: row.unitId }, f)
          ? row
          : null,
      );
    },
    myEnrolments(tenantId) {
      return Promise.resolve(
        db.t.enrolments
          .filter(
            e =>
              e.tenantId === tenantId &&
              e.personId === person &&
              rowAllowed(pe.select, { tenant_id: e.tenantId, person_id: e.personId }, f),
          )
          .map(e => withUnit(db, e)),
      );
    },
  };
}

/** As cloud/sql/institutions/008_classroom.sql: the policies' rules (inClass), the stream's identity column. */
function classroomFor(db: { t: Tables }, person: string): ClassroomStore {
  const f = factsFor(db, person);
  const ps = policyOf('class_spaces');
  const pp = policyOf('class_posts');
  const pr = policyOf('class_roadmaps');
  const pe = policyOf('enrolments');
  const spaceRow = (c: ClassSpace) => ({ id: c.id, tenant_id: c.tenantId, created_by: c.createdBy });
  const postRow = (p: Pick<ClassPost, 'tenantId' | 'classId' | 'authorId'>) => ({
    tenant_id: p.tenantId,
    class_id: p.classId,
    author_id: p.authorId,
  });
  const roadmapRow = (r: ClassRoadmap) => ({ tenant_id: r.tenantId, class_id: r.classId, attached_by: r.attachedBy });
  const inClass = (classId: string) => {
    const c = db.t.spaces.get(classId);
    return !!c && rowAllowed(ps.select, spaceRow(c), f);
  };
  const newestFirst = (a: ClassPost, b: ClassPost) => b.seq - a.seq;
  // the class's unit is the tree's (042_school.sql: the unit of kind class that names it), never the class's own column
  const placed = (c: ClassSpace): ClassSpace => ({
    ...c,
    unitId: [...db.t.orgUnits.values()].find(u => u.tenantId === c.tenantId && u.classId === c.id)?.id ?? null,
  });
  return {
    createSpace(s) {
      if (s.unitId !== null) return Promise.reject(new Error('a class is placed in the tree with SchoolStore.createUnit'));
      if (!rowAllowed(ps.insert, spaceRow(s), f)) return refused('this class');
      if (db.t.spaces.has(s.id)) return Promise.reject(new Error(`class ${s.id} exists`));
      db.t.spaces.set(s.id, s);
      return Promise.resolve();
    },
    space(id) {
      const c = db.t.spaces.get(id);
      return Promise.resolve(c && rowAllowed(ps.select, spaceRow(c), f) ? placed(c) : null);
    },
    spaces(tenantId) {
      return Promise.resolve(
        [...db.t.spaces.values()]
          .filter(c => c.tenantId === tenantId && rowAllowed(ps.select, spaceRow(c), f))
          .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
          .map(placed),
      );
    },
    standing(tenantId, classId) {
      return Promise.resolve({ teacher: f.inClass(tenantId, classId, true), member: f.inClass(tenantId, classId, false) });
    },
    standings(tenantId) {
      const seen = [...db.t.spaces.values()].filter(c => c.tenantId === tenantId && rowAllowed(ps.select, spaceRow(c), f));
      return Promise.resolve(
        new Map(seen.map(c => [c.id, { teacher: f.inClass(tenantId, c.id, true), member: f.inClass(tenantId, c.id, false) }])),
      );
    },
    writable(tenantId) {
      return Promise.resolve(
        ![...db.t.erasures.values()].some(
          x => x.tenantId === tenantId && x.subjectId === person && (x.status === 'requested' || x.status === 'running'),
        ),
      );
    },
    post(p) {
      const c = db.t.spaces.get(p.classId);
      if (!c || c.tenantId !== p.tenantId || !rowAllowed(pp.insert, postRow(p), f)) return refused('this post');
      if (db.t.posts.some(x => x.id === p.id)) return Promise.reject(new Error(`post ${p.id} exists`));
      db.t.postSeq += 1;
      const out: ClassPost = { ...p, seq: db.t.postSeq };
      db.t.posts.push(out);
      return Promise.resolve(out);
    },
    stream(classId, before, limit) {
      return Promise.resolve(
        db.t.posts
          .filter(x => x.classId === classId && (before === null || x.seq < before) && rowAllowed(pp.select, postRow(x), f))
          .sort(newestFirst)
          .slice(0, limit),
      );
    },
    pinned(classId) {
      return Promise.resolve(
        db.t.posts.filter(x => x.classId === classId && x.pinned && rowAllowed(pp.select, postRow(x), f)).sort(newestFirst),
      );
    },
    attach(r) {
      const c = db.t.spaces.get(r.classId);
      if (!c || c.tenantId !== r.tenantId || !rowAllowed(pr.insert, roadmapRow(r), f)) return refused('this attachment');
      if (db.t.classRoadmaps.some(x => x.classId === r.classId && x.roadmapId === r.roadmapId)) return Promise.resolve(false);
      db.t.classRoadmaps.push(r);
      return Promise.resolve(true);
    },
    roadmaps(classId) {
      return Promise.resolve(
        db.t.classRoadmaps
          .filter(x => x.classId === classId && rowAllowed(pr.select, roadmapRow(x), f))
          .sort((a, b) => a.attachedAt - b.attachedAt || (a.roadmapId < b.roadmapId ? -1 : 1)),
      );
    },
    members(classId) {
      if (!inClass(classId)) return Promise.resolve([]);
      return Promise.resolve(
        db.t.enrolments
          .filter(
            e =>
              e.classId === classId &&
              e.until === null &&
              rowAllowed(pe.select, { tenant_id: e.tenantId, person_id: e.personId, class_id: e.classId }, f),
          )
          .sort((a, b) => a.from - b.from || (a.id < b.id ? -1 : 1)),
      );
    },
  };
}

/** As cloud/sql/institutions/009_share.sql: the policies' rules, the column grants (terms set once), each event kept once. */
function notifyFor(db: { t: Tables }, person: string): NotifyStore {
  const f = factsFor(db, person);
  const pn = policyOf('notifications');
  const member = (tenant: string, who: string): boolean => db.t.members.get(key(tenant, who))?.status === 'active';
  const own = (n: Notification): boolean => n.personId === person;
  const newestFirst = (a: Notification, b: Notification): number => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
  return {
    tell(ns) {
      for (const n of ns) {
        if (!new RegExp(NOTIFICATION_ID_PATTERN).test(n.id)) return Promise.reject(new Error(`bad notification id ${n.id}`));
        if (!rowAllowed(pn.insert, { created_by: n.createdBy, tenant_id: n.tenantId, kind: n.kind }, f))
          return refused('this notification');
        // as inst.notification_origin: someone who is not staff tells only the one who invited them that they joined
        if (n.kind === 'enrol.joined' && !f.holds(n.tenantId, ['owner', 'admin', 'teacher'])) {
          const e = db.t.enrolments.find(x => x.id === n.source && x.tenantId === n.tenantId && x.personId === n.createdBy);
          const i = e?.invitationId ? db.t.invitations.get(e.invitationId) : undefined;
          if (!i || i.createdBy !== n.personId) return refused('this notification');
        }
      }
      for (const n of ns) {
        // to someone who is not (any more) a member: dropped without a word (as inst.notification_recipient)
        if (!member(n.tenantId, n.personId)) continue;
        if (db.t.notifications.some(x => x.personId === n.personId && x.kind === n.kind && x.source === n.source)) continue;
        if (db.t.notifications.some(x => x.id === n.id)) return Promise.reject(new Error(`notification ${n.id} exists`));
        db.t.notifications.push({ ...n, readAt: null });
        // the deliveries, from the recipient's own choices (as inst.notification_plan)
        const p = db.t.notifyPrefs.get(n.personId) ?? defaultPrefs(n.personId);
        for (const channel of channelsFor(p, n.kind))
          db.t.deliveries.push({
            notificationId: n.id,
            channel,
            personId: n.personId,
            dueAt: quietEnd(n.createdAt, p.quiet, p.timeZone),
            status: 'pending',
            attempts: 0,
            sentAt: null,
            claimedAt: null,
            lastError: null,
          });
      }
      return Promise.resolve();
    },
    mine(before, limit, unreadOnly) {
      return Promise.resolve(
        db.t.notifications
          .filter(own)
          .filter(n => !unreadOnly || n.readAt === null)
          .sort(newestFirst)
          .filter(n => !before || n.createdAt < before.createdAt || (n.createdAt === before.createdAt && n.id < before.id))
          .slice(0, limit),
      );
    },
    unread() {
      return Promise.resolve(db.t.notifications.filter(n => own(n) && n.readAt === null).length);
    },
    markRead(ids, at) {
      let n = 0;
      db.t.notifications = db.t.notifications.map(x => {
        if (!own(x) || x.readAt !== null || (ids !== 'all' && !ids.includes(x.id))) return x;
        n++;
        return { ...x, readAt: at };
      });
      return Promise.resolve(n);
    },
    prefs() {
      return Promise.resolve(db.t.notifyPrefs.get(person) ?? defaultPrefs(person));
    },
    setPrefs(p) {
      if (p.personId !== person) return refused('these choices');
      db.t.notifyPrefs.set(person, p);
      return Promise.resolve();
    },
    pushSubscriptions() {
      return Promise.resolve(
        db.t.pushSubs.filter(p => p.personId === person).sort((a, b) => b.createdAt - a.createdAt || (a.endpoint < b.endpoint ? -1 : 1)),
      );
    },
    subscribePush(s, max) {
      // as inst.add_push_subscription: the endpoint is the device's; the person keeps their newest `max`
      db.t.pushSubs = db.t.pushSubs.filter(p => p.endpoint !== s.endpoint);
      db.t.pushSubs.push({ ...s, personId: person });
      const keep = new Set(
        db.t.pushSubs
          .filter(p => p.personId === person)
          .sort((a, b) => b.createdAt - a.createdAt || (a.endpoint < b.endpoint ? -1 : 1))
          .slice(0, Math.max(1, max))
          .map(p => p.endpoint),
      );
      db.t.pushSubs = db.t.pushSubs.filter(p => p.personId !== person || keep.has(p.endpoint));
      return Promise.resolve();
    },
    unsubscribePush(endpoint) {
      const before = db.t.pushSubs.length;
      db.t.pushSubs = db.t.pushSubs.filter(p => !(p.endpoint === endpoint && p.personId === person));
      return Promise.resolve(db.t.pushSubs.length < before);
    },
    pushState(endpoint) {
      const s = db.t.pushSubs.find(p => p.endpoint === endpoint);
      return Promise.resolve({ subscribed: !!s, mine: s?.personId === person });
    },
    deliveries(notificationIds) {
      const ids = new Set(notificationIds);
      return Promise.resolve(
        db.t.deliveries
          .filter(d => ids.has(d.notificationId) && d.personId === person)
          .sort((x, y) =>
            x.notificationId < y.notificationId ? -1 : x.notificationId > y.notificationId ? 1 : x.channel < y.channel ? -1 : 1,
          )
          .map(d => {
            const out: Partial<typeof d> = { ...d };
            delete out.claimedAt;
            delete out.lastError;
            return out as Delivery;
          }),
      );
    },
  };
}

/** The worker's side of the deliveries (as inst.claim_deliveries and inst.finish_delivery). `email`: the platform's
 *  address book (Supabase Auth in production). */
export function memoryDeliveryQueue(tenancy: MemoryTenancy, email: (person: string) => string | null = () => null): DeliveryQueue {
  const db = tenancy.db;
  return {
    pushTargets(personId) {
      return Promise.resolve(
        db.t.pushSubs
          .filter(p => p.personId === personId)
          .sort((a, b) => b.createdAt - a.createdAt)
          .map(p => ({ endpoint: p.endpoint, p256dh: p.p256dh, auth: p.auth })),
      );
    },
    dropPushTarget(endpoint) {
      db.t.pushSubs = db.t.pushSubs.filter(p => p.endpoint !== endpoint);
      return Promise.resolve();
    },
    claim(now, limit) {
      const stale = (d: (typeof db.t.deliveries)[number]): boolean =>
        (d.status === 'pending' && d.dueAt <= now) || (d.status === 'sending' && (d.claimedAt ?? 0) < now - 600_000);
      // inside the person's quiet hours as they are now: wait for their end
      db.t.deliveries.forEach((d, i) => {
        const p = db.t.notifyPrefs.get(d.personId);
        if (!p?.quiet || !stale(d)) return;
        const until = quietEnd(now, p.quiet, p.timeZone);
        if (until > now) db.t.deliveries[i] = { ...d, status: 'pending', dueAt: until, claimedAt: null };
      });
      const due = db.t.deliveries
        .filter(stale)
        .sort((a, b) => a.dueAt - b.dueAt)
        .slice(0, Math.max(1, Math.min(limit, 100)));
      const out: DeliveryWork[] = [];
      for (const d of due) {
        const n = db.t.notifications.find(x => x.id === d.notificationId);
        if (!n) continue;
        const i = db.t.deliveries.indexOf(d);
        const next = { ...d, status: 'sending' as const, claimedAt: now, attempts: d.attempts + 1 };
        db.t.deliveries[i] = next;
        out.push({
          notificationId: d.notificationId,
          channel: d.channel,
          personId: d.personId,
          tenantId: n.tenantId,
          kind: n.kind,
          params: n.params,
          attempts: next.attempts,
          locale: db.t.notifyPrefs.get(d.personId)?.locale ?? 'en',
          email: d.channel === 'email' ? email(d.personId) : null,
        });
      }
      return Promise.resolve(out);
    },
    finish(notificationId, channel, attempt, status, at, retryAt, error) {
      const i = db.t.deliveries.findIndex(
        d => d.notificationId === notificationId && d.channel === channel && d.status === 'sending' && d.attempts === attempt,
      );
      const d = db.t.deliveries[i];
      if (!d) return Promise.resolve(false);
      db.t.deliveries[i] = {
        ...d,
        status,
        sentAt: status === 'sent' ? at : null,
        dueAt: status === 'pending' ? (retryAt ?? at) : d.dueAt,
        claimedAt: null,
        // as inst.finish_delivery: a deferred try never started, so it gives its attempt back
        attempts: status === 'pending' && error === 'deferred' ? d.attempts - 1 : d.attempts,
        lastError: error === null ? null : error.slice(0, 200),
      };
      return Promise.resolve(true);
    },
  };
}

const hookView = (w: WebhookSubscription & { secret: string }): WebhookSubscription => ({
  id: w.id,
  tenantId: w.tenantId,
  url: w.url,
  events: w.events,
  description: w.description,
  status: w.status,
  createdBy: w.createdBy,
  createdAt: w.createdAt,
  disabledAt: w.disabledAt,
  disabledReason: w.disabledReason,
});
const deliveryView = (d: Tables['webhookDeliveries'][number]): WebhookDelivery => ({
  id: d.id,
  subscriptionId: d.subscriptionId,
  tenantId: d.tenantId,
  eventId: d.eventId,
  eventType: d.eventType,
  replay: d.replay,
  status: d.status,
  attempts: d.attempts,
  dueAt: d.dueAt,
  sentAt: d.sentAt,
  lastStatus: d.lastStatus,
  createdAt: d.createdAt,
});

/** A tenant manager's webhooks (as 011_webhooks.sql and its generated policies). */
function hooksFor(db: { t: Tables }, person: string): WebhookStore {
  const f = factsFor(db, person);
  const ps = policyOf('webhook_subscriptions');
  const pd = policyOf('webhook_deliveries');
  const subRow = (w: WebhookSubscription): Record<string, string | null> => ({
    tenant_id: w.tenantId,
    created_by: w.createdBy,
    status: w.status,
  });
  const visible = (w: WebhookSubscription): boolean => rowAllowed(ps.select, subRow(w), f);
  return {
    subscribe(w, secret, max) {
      if (!new RegExp(WEBHOOK_ID_PATTERN).test(w.id)) return Promise.reject(new Error(`bad webhook id ${w.id}`));
      if (!rowAllowed(ps.insert, subRow(w), f)) return refused('this webhook');
      if (db.t.webhooks.has(w.id)) return Promise.reject(new Error(`webhook ${w.id} exists`));
      if ([...db.t.webhooks.values()].filter(x => x.tenantId === w.tenantId && x.status === 'active').length >= max)
        return Promise.resolve(false);
      db.t.webhooks.set(w.id, { ...w, secret });
      return Promise.resolve(true);
    },
    list(tenantId) {
      return Promise.resolve(
        [...db.t.webhooks.values()]
          .filter(w => w.tenantId === tenantId && visible(w))
          .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
          .map(hookView),
      );
    },
    get(id) {
      const w = db.t.webhooks.get(id);
      return Promise.resolve(w && visible(w) ? hookView(w) : null);
    },
    disable(id, at, reason) {
      const w = db.t.webhooks.get(id);
      if (!w || !visible(w) || w.status !== 'active') return Promise.resolve(false);
      const next = { ...w, status: 'disabled' as const, disabledAt: at, disabledReason: reason };
      if (!rowAllowed(ps.updateCheck ?? ps.select, subRow(next), f)) return refused('this webhook');
      db.t.webhooks.set(id, next);
      return Promise.resolve(true);
    },
    deliveries(subscriptionId, limit) {
      return Promise.resolve(
        db.t.webhookDeliveries
          .filter(d => d.subscriptionId === subscriptionId && rowAllowed(pd.select, { tenant_id: d.tenantId }, f))
          .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
          .slice(0, limit)
          .map(deliveryView),
      );
    },
    replay(subscriptionId, which, at, newId) {
      const w = db.t.webhooks.get(subscriptionId);
      if (!w || !visible(w)) return Promise.resolve(0);
      if (!rowAllowed(pd.insert, { tenant_id: w.tenantId, status: 'pending', replay: 'true' }, f)) return refused('this replay');
      // the first delivery of each event (its body), newest first
      const firsts = db.t.webhookDeliveries
        .filter(d => d.subscriptionId === subscriptionId && !d.replay)
        .filter(d => (which.eventIds ? which.eventIds.includes(d.eventId) : which.since === undefined || d.createdAt >= which.since))
        .filter(d => !which.failedOnly || d.status === 'failed')
        .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
        .slice(0, MAX_REPLAY);
      for (const d of firsts)
        db.t.webhookDeliveries.push({
          ...d,
          id: `wd_${newId().replace(/[^A-Za-z0-9_-]/g, '')}`,
          replay: true,
          status: 'pending',
          attempts: 0,
          dueAt: at,
          sentAt: null,
          lastStatus: null,
          createdAt: at,
          claimedAt: null,
          lastError: null,
        });
      return Promise.resolve(firsts.length);
    },
  };
}

/** The worker's side of webhooks (as inst.webhook_fanout, inst.claim_webhooks and inst.finish_webhook). */
export function memoryWebhookQueue(tenancy: MemoryTenancy): WebhookQueue {
  const db = tenancy.db;
  return {
    fanout(e, body, now) {
      const tenant = e.tenantid;
      if (!tenant) return Promise.resolve(0);
      // an erasure under way of someone the body names: nothing leaves (as inst.webhook_fanout)
      for (const r of db.t.erasures.values())
        if (r.tenantId === tenant && (r.status === 'requested' || r.status === 'running') && body.includes(JSON.stringify(r.subjectId)))
          return Promise.resolve(0);
      const name = e.type.split('.').slice(2, -1).join('.');
      let n = 0;
      for (const w of db.t.webhooks.values()) {
        if (w.tenantId !== tenant || w.status !== 'active' || !w.events.includes(name)) continue;
        if (db.t.webhookDeliveries.some(d => d.subscriptionId === w.id && d.eventId === e.id && !d.replay)) continue;
        db.t.webhookDeliveries.push({
          id: `wd_${sha256Hex(`${w.id}:${e.id}`).slice(0, 32)}`,
          subscriptionId: w.id,
          tenantId: w.tenantId,
          eventId: e.id,
          eventType: e.type,
          replay: false,
          status: 'pending',
          attempts: 0,
          dueAt: now,
          sentAt: null,
          lastStatus: null,
          createdAt: now,
          body,
          claimedAt: null,
          lastError: null,
        });
        n++;
      }
      return Promise.resolve(n);
    },
    claim(now, limit) {
      db.t.webhookDeliveries = db.t.webhookDeliveries.map(d =>
        (d.status === 'pending' || d.status === 'sending') && db.t.webhooks.get(d.subscriptionId)?.status === 'disabled'
          ? { ...d, status: 'cancelled', claimedAt: null }
          : d,
      );
      // as inst.claim_webhooks: one try in flight per subscription, so one slow endpoint holds up only its own (S1-26)
      const live = (d: (typeof db.t.webhookDeliveries)[number]): boolean => d.status === 'sending' && (d.claimedAt ?? 0) >= now - 600_000;
      const busy = new Set(db.t.webhookDeliveries.filter(live).map(d => d.subscriptionId));
      const due = db.t.webhookDeliveries
        .filter(d => (d.status === 'pending' && d.dueAt <= now) || (d.status === 'sending' && (d.claimedAt ?? 0) < now - 600_000))
        .sort((a, b) => a.dueAt - b.dueAt)
        .filter(d => (busy.has(d.subscriptionId) ? false : (busy.add(d.subscriptionId), true)))
        .slice(0, Math.max(1, Math.min(limit, 100)));
      const out: WebhookWork[] = [];
      for (const d of due) {
        const w = db.t.webhooks.get(d.subscriptionId);
        if (!w) continue;
        const i = db.t.webhookDeliveries.indexOf(d);
        const next = { ...d, status: 'sending' as const, claimedAt: now, attempts: d.attempts + 1 };
        db.t.webhookDeliveries[i] = next;
        out.push({
          id: d.id,
          subscriptionId: w.id,
          url: w.url,
          secret: w.secret,
          eventId: d.eventId,
          body: d.body,
          attempts: next.attempts,
        });
      }
      return Promise.resolve(out);
    },
    finish(id, attempt, status, at, retryAt, httpStatus, error, gone) {
      const i = db.t.webhookDeliveries.findIndex(d => d.id === id && d.status === 'sending' && d.attempts === attempt);
      const d = db.t.webhookDeliveries[i];
      if (!d) return Promise.resolve(false);
      db.t.webhookDeliveries[i] = {
        ...d,
        status,
        sentAt: status === 'sent' ? at : null,
        dueAt: status === 'pending' ? (retryAt ?? at) : d.dueAt,
        claimedAt: null,
        lastStatus: httpStatus,
        lastError: error === null ? null : error.slice(0, 200),
      };
      const w = db.t.webhooks.get(d.subscriptionId);
      if (gone && w?.status === 'active') db.t.webhooks.set(w.id, { ...w, status: 'disabled', disabledAt: at, disabledReason: 'gone' });
      else if (w?.status === 'active') {
        // as inst.finish_webhook (031): nothing got through for WEBHOOK_FAILING_DAYS, over at least WEBHOOK_FAILING_TRIES
        // tries in a row (R2-S1-15): stopped
        const failingSince = status === 'sent' ? null : (w.failingSince ?? at);
        const failures = status === 'sent' ? 0 : (w.failures ?? 0) + 1;
        if (failingSince !== null && at - failingSince >= WEBHOOK_FAILING_DAYS * 86_400_000 && failures >= WEBHOOK_FAILING_TRIES)
          db.t.webhooks.set(w.id, { ...w, status: 'disabled', disabledAt: at, disabledReason: 'failing', failingSince: null, failures });
        else db.t.webhooks.set(w.id, { ...w, failingSince, failures });
      }
      return Promise.resolve(true);
    },
  };
}

function shareFor(db: { t: Tables }, person: string): ShareStore {
  const f = factsFor(db, person);
  const pc = policyOf('share_contracts');
  const pe = policyOf('shared_events');
  const contractRow = (c: ShareContract) => ({
    tenant_id: c.tenantId,
    person_id: c.personId,
    class_id: c.classId,
    proposed_by: c.proposedBy,
    ended_by: c.endedBy,
    status: c.status,
  });
  const eventRow = (e: SharedEvent) => ({ tenant_id: e.tenantId, person_id: e.personId, class_id: e.classId });
  const seen = (c: ShareContract | undefined): c is ShareContract => !!c && rowAllowed(pc.select, contractRow(c), f);
  const newestFirst = (a: ShareContract, b: ShareContract) => b.proposedAt - a.proposedAt || (a.id < b.id ? 1 : -1);
  return {
    propose(c) {
      const e = db.t.enrolments.find(x => x.id === c.enrolmentId);
      if (!e || e.tenantId !== c.tenantId || e.personId !== c.personId || e.classId !== c.classId)
        return Promise.reject(new Error('a share contract carries its enrolment’s class'));
      if (c.status !== 'proposed' || !rowAllowed(pc.insert, contractRow(c), f)) return refused('this contract');
      if (!new RegExp(SHARE_CONTRACT_ID_PATTERN).test(c.id)) return Promise.reject(new Error(`bad contract id ${c.id}`));
      if (db.t.shareContracts.has(c.id)) return Promise.reject(new Error(`contract ${c.id} exists`));
      db.t.shareContracts.set(c.id, c);
      return Promise.resolve();
    },
    contract(id) {
      const c = db.t.shareContracts.get(id);
      return Promise.resolve(seen(c) ? c : null);
    },
    contracts(tenantId, enrolmentId) {
      return Promise.resolve(
        [...db.t.shareContracts.values()]
          .filter(c => c.tenantId === tenantId && c.enrolmentId === enrolmentId && seen(c))
          .sort(newestFirst),
      );
    },
    mine(tenantId) {
      return Promise.resolve(
        [...db.t.shareContracts.values()].filter(c => c.tenantId === tenantId && c.personId === person && seen(c)).sort(newestFirst),
      );
    },
    setStatus(id, from, to, at) {
      const c = db.t.shareContracts.get(id);
      if (!seen(c) || c.status !== from || !pc.update || !rowAllowed(pc.update, contractRow(c), f)) return Promise.resolve(false);
      // as inst.share_contract_forward
      const forward = (from === 'proposed' && to !== 'proposed') || (from === 'accepted' && to === 'ended');
      if (!forward) return Promise.reject(new Error(`a share contract moves only forward (${from} → ${to})`));
      const ending = to === 'declined' || to === 'ended';
      const next: ShareContract = {
        ...c,
        status: to,
        acceptedAt: to === 'accepted' ? at : c.acceptedAt,
        endedAt: ending ? at : c.endedAt,
        endedBy: ending ? person : c.endedBy,
      };
      if (!rowAllowed(pc.updateCheck ?? pc.update, contractRow(next), f)) return refused('this change of the contract');
      db.t.shareContracts.set(id, next);
      return Promise.resolve(true);
    },
    receive(events) {
      for (const e of events) {
        const c = db.t.shareContracts.get(e.contractId);
        if (!c || c.tenantId !== e.tenantId || c.personId !== e.personId)
          return Promise.reject(new Error('a shared event carries its contract'));
        if (c.enrolmentId !== e.enrolmentId || c.classId !== e.classId || c.detail !== e.detail)
          return Promise.reject(new Error('a shared event carries its contract’s enrolment, class and detail'));
        // as inst.shared_event_open
        if (c.status !== 'accepted') return refused('a shared event under a contract that is not accepted');
        if (!rowAllowed(pe.insert, eventRow(e), f)) return refused('this shared event');
      }
      let kept = 0;
      for (const e of onceEach(events)) {
        const i = db.t.sharedEvents.findIndex(x => x.contractId === e.contractId && x.eventId === e.eventId);
        const had = db.t.sharedEvents[i];
        if (!had) {
          db.t.sharedEvents.push(e);
          kept++;
        } else if (
          had.detail === 'aggregate' &&
          e.detail === 'aggregate' &&
          e.hlc >= had.hlc &&
          JSON.stringify(had.data) !== JSON.stringify(e.data)
        ) {
          // a daily total: the newer total of its day; an older one sent late changes nothing (S2-18)
          db.t.sharedEvents[i] = { ...had, data: e.data, hlc: e.hlc, receivedAt: e.receivedAt };
          kept++;
        }
      }
      return Promise.resolve(kept);
    },
    events(contractId, after, limit) {
      const key = (e: { hlc: string; eventId: string }) => `${e.hlc}\u0000${e.eventId}`;
      return Promise.resolve(
        db.t.sharedEvents
          .filter(e => e.contractId === contractId && rowAllowed(pe.select, eventRow(e), f) && (!after || key(e) > key(after)))
          .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
          .slice(0, limit),
      );
    },
    totals(contractId) {
      const by = new Map<string, ShareTotals>();
      for (const e of db.t.sharedEvents) {
        if (e.contractId !== contractId || !rowAllowed(pe.select, eventRow(e), f)) continue;
        const t = by.get(e.type);
        by.set(e.type, { type: e.type, count: (t?.count ?? 0) + 1, lastAt: Math.max(t?.lastAt ?? 0, e.receivedAt) });
      }
      return Promise.resolve([...by.values()].sort((a, b) => (a.type < b.type ? -1 : 1)));
    },
    totalsOf(contractIds) {
      const wanted = new Set(contractIds);
      const by = new Map<string, Map<string, ShareTotals>>();
      for (const e of db.t.sharedEvents) {
        if (!wanted.has(e.contractId) || !rowAllowed(pe.select, eventRow(e), f)) continue;
        const of = by.get(e.contractId) ?? new Map<string, ShareTotals>();
        const t = of.get(e.type);
        of.set(e.type, { type: e.type, count: (t?.count ?? 0) + 1, lastAt: Math.max(t?.lastAt ?? 0, e.receivedAt) });
        by.set(e.contractId, of);
      }
      return Promise.resolve(
        new Map([...by].map(([id, of]) => [id, [...of.values()].sort((a, b) => (a.type < b.type ? -1 : 1))] as const)),
      );
    },
    writable(tenantId) {
      return Promise.resolve(
        ![...db.t.erasures.values()].some(
          x => x.tenantId === tenantId && x.subjectId === person && (x.status === 'requested' || x.status === 'running'),
        ),
      );
    },
  };
}

export interface MemoryTenancy {
  readonly transact: TenancyUnitOfWork;
  /** the tables (the worker's delivery queue reads them, as the database's functions do) */
  readonly db: { t: Tables };
  /** a store for one person outside a transaction (tests) */
  as(person: string): TenancyStore;
}

export interface MemoryTenancyOptions {
  /** who acts in a unit of work: the person themselves or an agent for them (the audit log's actorKind) */
  readonly via?: () => 'person' | 'agent' | 'service';
  /** the erasure's platform step: drop a person's jobs in a tenant (memoryJobStore().forget) */
  readonly forgetJobs?: ((tenant: string, subject: string, apply: boolean) => number) | undefined;
  /** the operator's platform-level settings, as inst.platform_settings holds them (key → value; e.g. `plan.enabled`) */
  readonly platformSettings?: Readonly<Record<string, unknown>>;
}

export function memoryTenancy(outbox: ServerOutbox, opts: MemoryTenancyOptions = {}): MemoryTenancy {
  const empty: Tables = {
    tenants: new Map(),
    members: new Map(),
    names: new Map(),
    securityEvents: new Map(),
    active: new Map(),
    relations: [],
    principals: new Map(),
    grants: [],
    audit: new Map(),
    anchors: [],
    oversight: new Map(),
    consents: [],
    underAge: new Map(),
    requests: [],
    dpas: [],
    retention: [],
    erasures: new Map(),
    steps: [],
    invitations: new Map(),
    enrolments: [],
    spaces: new Map(),
    posts: [],
    classRoadmaps: [],
    postSeq: 0,
    shareContracts: new Map(),
    sharedEvents: [],
    itemStatsScopes: [],
    itemStats: [],
    notifyPrefs: new Map(),
    notifications: [],
    deliveries: [],
    webhooks: new Map(),
    webhookDeliveries: [],
    pushSubs: [],
    assignments: new Map(),
    variants: [],
    groups: [],
    peerReviews: [],
    tutorClients: new Map(),
    tutorNotes: [],
    tutorAvailability: new Map(),
    tutorBookings: new Map(),
    tutorPackages: [],
    tutorLedger: [],
    tutorReports: [],
    tutorReminded: new Set(),
    gradebooks: new Map(),
    gradeScales: [],
    gradeEntries: [],
    classReteach: [],
    outcomeFrameworks: [],
    learningOutcomes: [],
    outcomeMaps: [],
    lessonPlans: new Map(),
    featureSwitches: new Map(),
    platformSettings: new Map(Object.entries(opts.platformSettings ?? {})),
    tdevRehearsals: [],
    tdevSimulations: [],
    orgSettings: new Map(),
    pedagogyBindings: new Map(),
    pedagogyPolicies: [],
    classPredictions: [],
    extensions: [],
    submissions: new Map(),
    parts: [],
    versions: [],
    garbage: [],
    garbageSeq: 0,
    rubrics: new Map(),
    grades: [],
    comments: [],
    ...emptySchoolTables(),
    ...emptyEnrolmentTables(),
    ...emptyLibraryTables(),
    ...emptySsoTables(),
    ...emptyCalendarTables(),
    ...emptyRosterTables(),
    ...emptyScheduleTables(),
    ...emptyLessonTables(),
    ...emptyMessagingTables(),
    ...emptyWorkloadTables(),
    ...emptyExamTables(),
    ...emptyMarkingTables(),
    ...emptyExamDiagnosisTables(),
    ...emptyProgrammeLearningTables(),
    ...emptyOfficeTables(),
    ...emptyCommunityTables(),
    ...emptyGradesTables(),
    ...emptyReflectionTables(),
    ...emptyLtiTables(),
    ...emptyProgrammeTables(),
    ...emptyGraduationTables(),
    ...emptyCredentialTables(),
    ...emptySchoolReportsTables(),
    ...emptyLrsTables(),
    ...emptyWellbeingTables(),
  };
  const db = { t: empty };
  let queue: Promise<unknown> = Promise.resolve();
  return {
    db,
    as: person => storeFor(db, person),
    // One unit of work at a time (as a serializable transaction would), so a rollback can never undo another's commit;
    // its events reach the outbox only when it commits.
    transact(person, work) {
      const run = async () => {
        const before = copy(db.t);
        const pending: CloudEvent[] = [];
        const committed: (() => void)[] = [];
        const buffered: ServerOutbox = {
          ...outbox,
          append: events => {
            pending.push(...events);
            return Promise.resolve();
          },
        };
        try {
          const out = await work({
            tenancy: storeFor(db, person),
            access: accessFor(db, person),
            audit: auditFor(db, person, opts.via?.() ?? 'person'),
            oversight: oversightFor(db, person),
            consent: consentFor(db, person),
            retention: retentionFor(db, person, opts, f => committed.push(f)),
            enrolment: enrolmentFor(db, person),
            classroom: classroomFor(db, person),
            share: shareFor(db, person),
            notify: notifyFor(db, person),
            hooks: hooksFor(db, person),
            assign: assignmentsFor(db, factsFor(db, person)),
            submit: submissionsFor(db, factsFor(db, person)),
            feedback: feedbackFor(db, factsFor(db, person)),
            peer: peerFor(db, factsFor(db, person)),
            tutoring: tutoringFor(db, factsFor(db, person)),
            ledger: ledgerFor(db, factsFor(db, person)),
            gradebook: gradebookFor(db, factsFor(db, person)),
            pending: pendingFor(db, factsFor(db, person)),
            insight: insightFor(db, factsFor(db, person)),
            plans: planningFor(db, factsFor(db, person)),
            quality: itemStatsFor(db, factsFor(db, person)),
            org: orgFor(db, factsFor(db, person)),
            school: schoolFor(db, factsFor(db, person)),
            library: schoolLibraryFor(db, factsFor(db, person)),
            sso: ssoFor(db, factsFor(db, person)),
            roster: rosterFor(db, factsFor(db, person)),
            schedule: scheduleFor(db, factsFor(db, person)),
            lessons: lessonsFor(db, factsFor(db, person)),
            messaging: messagingFor(db, factsFor(db, person)),
            calendar: calendarFor(db, factsFor(db, person)),
            workload: workloadFor(db, factsFor(db, person)),
            exams: examsFor(db, factsFor(db, person)),
            marking: markingFor(db, factsFor(db, person)),
            examDiagnosis: examDiagnosisFor(db, factsFor(db, person)),
            programme: programmeFor(db, factsFor(db, person)),
            office: officeFor(db, factsFor(db, person)),
            grades: gradesFor(db, factsFor(db, person)),
            portfolio: portfolioFor(db, factsFor(db, person)),
            lti: ltiFor(db, factsFor(db, person)),
            programmes: programmesFor(db, factsFor(db, person)),
            graduation: graduationFor(db, factsFor(db, person)),
            credentials: credentialsFor(db, factsFor(db, person)),
            caseLinks: caseLinksFor(db, factsFor(db, person)),
            schoolReports: schoolReportsFor(db, factsFor(db, person)),
            lrs: lrsFor(db, factsFor(db, person)),
            wellbeing: wellbeingFor(db, factsFor(db, person)),
            tdev: trainingFor(db, factsFor(db, person)),
            reflect: reflectionFor(db, factsFor(db, person)),
            tdevCommunity: communityFor(db, factsFor(db, person)),
            features: featuresFor(db, factsFor(db, person)),
            policy: policyStoreFor(db, factsFor(db, person)),
            predictions: predictionStoreFor(db, factsFor(db, person)),
            outbox: buffered,
          });
          if (pending.length) await outbox.append(pending);
          for (const f of committed) f();
          return out;
        } catch (e) {
          db.t = before;
          throw e;
        }
      };
      const done = queue.then(run, run);
      queue = done.then(
        () => undefined,
        () => undefined,
      );
      return done;
    },
  };
}

/** The worker's file garbage over a memory tenancy (inst.take_file_garbage, inst.file_garbage_done). */
export const memoryGarbage = (tenancy: MemoryTenancy): FileGarbage => memoryFileGarbage(tenancy.db);

/** The worker's lesson reminders, as inst.tutor_remind (021_reports.sql): each due booking's learner, a paying guardian
 *  and the tutor are told, the tutor as the teller, once per booking. */
export const memoryLessonReminders = (tenancy: MemoryTenancy): LessonReminders => ({
  async remind(now, ahead, limit) {
    const t = tenancy.db.t;
    const due = [...t.tutorBookings.values()]
      .filter(b => b.status === 'confirmed' && !t.tutorReminded.has(b.id) && b.startsAt > now && b.startsAt <= now + ahead)
      .sort((a, b) => a.startsAt - b.startsAt)
      .slice(0, Math.max(1, limit));
    for (const b of due) {
      const c = t.tutorClients.get(b.clientId);
      const to = [b.learnerId, ...(c?.payer === 'guardian' && c.guardianId ? [c.guardianId] : []), b.tutorId];
      await tenancy.transact(b.tutorId, tx =>
        tx.notify.tell(
          to.map(personId => ({
            id: `nt_rm_${b.id}_${personId}`.replace(/[^A-Za-z0-9_-]/g, ''),
            personId,
            tenantId: b.tenantId,
            kind: 'tutor.reminder' as const,
            params: { bookingId: b.id, clientId: b.clientId },
            source: b.id,
            createdBy: b.tutorId,
            createdAt: now,
            readAt: null,
          })),
        ),
      );
      tenancy.db.t.tutorReminded.add(b.id);
    }
    return due.length;
  },
});

/** The worker's quality statistics over a memory tenancy, as the functions of 025_quality.sql: a save and its events
 *  commit together (in a unit of work run as the worker). */
export const memoryItemStatsWork = (tenancy: MemoryTenancy, worker = 'service:worker'): ItemStatsWork =>
  itemStatsWorkOver(tenancy.db, work => tenancy.transact(worker, tx => work(events => tx.outbox.append(events))));

/** The worker's learning aggregates over a memory tenancy, as the functions of 059_programme_learning.sql: a save and
 *  its event commit together (in a unit of work run as the worker). */
export const memoryProgrammeWork = (tenancy: MemoryTenancy, worker = 'service:worker'): ProgrammeWork =>
  programmeWorkOver(tenancy.db, work => tenancy.transact(worker, tx => work(events => tx.outbox.append(events))));

/** The worker's reminders of office hours over a memory tenancy (inst.office_remind, docs/adr/088). */
export const memoryOfficeReminders = (tenancy: MemoryTenancy): OfficeReminders =>
  memoryOfficeRemindersOver(tenancy.db, (staffId, ns) => tenancy.transact(staffId, tx => tx.notify.tell(ns)));

/** the worker's LRS send queue over the memory tenancy's tables (inst.lrs_enqueue, lrs_claim, lrs_finish) */
export const memoryLrsQueue = (tenancy: MemoryTenancy): LrsQueue => memoryLrsQueueOver(tenancy.db);
/** The worker's roster sources due a sync over a memory tenancy (inst.roster_due, inst.roster_failed, docs/adr/079). */
export const memoryRosterDue = (tenancy: MemoryTenancy): RosterDue => memoryRosterDueOver(tenancy.db);
/** The worker's scheduled announcements over a memory tenancy (inst.comm_due_announcements, docs/adr/082). */
export const memoryDueAnnouncements = (tenancy: MemoryTenancy): DueAnnouncements => memoryDueAnnouncementsOver(tenancy.db);
