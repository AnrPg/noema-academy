/**
 * TenancyStore port (plan I1-TEN, docs/adr/014): tenants, memberships and each person's active membership. Every call runs
 * as one person (`asPerson` on the unit of work): the Postgres adapter sets it for row-level security, so a query can only
 * ever see the tenants that person belongs to and their own memberships (cloud/sql/institutions/002_tenancy.sql). The
 * memory adapter keeps the same rules in code. Contract: src/ports/contract/tenancy.contract.ts.
 */
import type { ConsentStore } from './consent.ts';
import type { RetentionStore } from './retention.ts';
import type { ClassroomStore } from './classroom.ts';
import type { ShareStore } from './share.ts';
import type { NotifyStore } from './notify.ts';
import type { WebhookStore } from './webhooks.ts';
import type { AssignmentStore } from './assignments.ts';
import type { SubmissionStore } from './submissions.ts';
import type { FeedbackStore } from './feedback.ts';
import type { PeerStore } from './peer.ts';
import type { TutoringStore } from './tutoring.ts';
import type { LedgerStore } from './payments.ts';
import type { GradebookStore } from './gradebook.ts';
import type { GradesStore } from './grades.ts';
import type { ProgrammeStore } from './programmes.ts';
import type { CaseLinkStore } from './case-links.ts';
import type { PortfolioStore } from './portfolio.ts';
import type { LtiStore } from './lti.ts';
import type { GraduationStore } from './graduation.ts';
import type { CredentialStore } from './credentials.ts';
import type { SchoolReportsStore } from './school-reports.ts';
import type { LrsStore } from './lrs.ts';
import type { WellbeingStore } from './wellbeing.ts';
import type { PendingWorkStore } from './pending.ts';
import type { ClassInsightStore } from './insight.ts';
import type { LessonPlanStore } from './planning.ts';
import type { ItemStatsStore } from './quality.ts';
import type { OrgStore } from './org.ts';
import type { SchoolStore } from './school.ts';
import type { SchoolLibraryStore } from './school-library.ts';
import type { SsoStore } from './sso.ts';
import type { RosterStore } from './roster.ts';
import type { ScheduleStore } from './schedule.ts';
import type { ExamStore } from './exams.ts';
import type { MarkingStore } from './marking.ts';
import type { ExamDiagnosisStore } from './exam-diagnosis.ts';
import type { ProgrammeLearningStore } from './programme.ts';
import type { LessonStore } from './lessons.ts';
import type { MessagingStore } from './messaging.ts';
import type { CalendarFeedStore } from './calendar.ts';
import type { WorkloadStore } from './workload.ts';
import type { OfficeStore } from './office.ts';
import type { TrainingStore } from './tdev.ts';
import type { TeacherReflectionStore } from './tdev-reflection.ts';
import type { CommunityStore } from './tdev-community.ts';
import type { FeatureSwitchStore } from './features.ts';
import type { PedagogyPolicyStore, PredictionStore } from './pedagogy-runtime.ts';
import type { EnrolmentStore } from './enrolment.ts';
import type { Membership, Role, Tenant } from '../contracts/tenancy.ts';
import type { AccessStore } from './access.ts';
import type { AuditStore, OversightStore } from './audit.ts';
import type { ServerOutbox } from './dispatch.ts';

export interface TenancyStore {
  /** Create a tenant with its owner membership (the owner is the person the unit of work runs as). */
  createTenant(tenant: Tenant, owner: Membership): Promise<void>;
  /** The tenant, when the person belongs to it (otherwise null, as if it did not exist). */
  getTenant(id: string): Promise<Tenant | null>;
  /** Save a changed tenant if its stored revision is still `expected`; false when it moved on (or is not visible). */
  saveTenant(tenant: Tenant, expected: number): Promise<boolean>;
  /**
   * The person's own memberships in every status, newest first. The tenant's name and kind come only where the person may
   * read the tenant (an active membership); an invited, suspended or ended one comes without them.
   */
  myMemberships(): Promise<readonly (Membership & { readonly tenantName?: string; readonly tenantKind?: Tenant['kind'] })[]>;
  /** Add someone to a tenant (a manager of it; refused otherwise). Invitations build on it (E1-INV). */
  addMembership(m: Membership): Promise<void>;
  /** One membership of the person in a tenant (null: none). */
  myMembership(tenantId: string): Promise<Membership | null>;
  /** How many memberships a tenant holds (any status but ended) — only for a tenant the person manages. */
  countMembers(tenantId: string): Promise<number>;
  /** The tenant the person works in now (null: none chosen). */
  activeTenant(): Promise<string | null>;
  /** Choose the active tenant (the caller checked the membership). */
  setActiveTenant(tenantId: string, now: number): Promise<void>;

  /* ── the people directory (phase-2 review S1-04, S3-02) ───────────────────────────────────────────────────────── */
  /**
   * The members the person may list, oldest first (then by id), after a cursor: everyone for an active owner, admin or
   * staff member; the members of the classes they teach for a teacher (the classes' creators included); otherwise only
   * themselves. Every status; with `role`, only memberships that carry it.
   */
  members(
    tenantId: string,
    options: {
      readonly role?: Role;
      /** only members whose display name holds this text (any case; phase-2 review R2-S3-03) */
      readonly q?: string;
      readonly after?: { readonly at: number; readonly personId: string };
      readonly limit: number;
    },
  ): Promise<readonly MemberEntry[]>;
  /**
   * One membership of the tenant with its display name, by a keyed read (phase-2 review R2-S1-14): any of them for a
   * manager (owner, admin), otherwise only the person's own (null: none, or not visible).
   */
  member(tenantId: string, personId: string): Promise<MemberEntry | null>;
  /** How many active owners the tenant has (a manager; 0 for anyone else). */
  ownerCount(tenantId: string): Promise<number>;
  /**
   * The display names of these people that the person may already see in the tenant (an active member only): themselves;
   * everyone for an owner, admin or staff member; the people they stand in a relation to (either way); the members of
   * the classes they teach; the teachers of the classes they or their wards are in. Anyone else, and anyone without a
   * name, is left out.
   * Also (phase-2 review R2-S2-09): the private tutor of a client record whose learner or guardian they are, and the
   * learner and guardian of a tutor's own client records; the co-members of their groups; the reviewers of their own
   * submitted work whose review is not anonymous. Outside an owner's, admin's or staff member's view, only active members.
   */
  people(tenantId: string, personIds: readonly string[]): Promise<readonly { readonly personId: string; readonly displayName: string }[]>;
  /** The person's own display name in the tenant (null: none); false when they have no membership there. */
  setDisplayName(tenantId: string, displayName: string | null, now: number): Promise<boolean>;
  /**
   * Replace a member's roles (a manager of the tenant; the caller checked the owner rules). Giving or taking the role
   * owner is refused unless the person is an owner themselves. false: no such membership the person may change.
   * Any change of an owner's roles is an owner's (auth.forbidden otherwise), and a change that would leave the tenant
   * without an active owner is refused (input.constraint, rule last_owner), serialised per tenant (R2-S1-02, R2-S1-07).
   */
  setRoles(tenantId: string, personId: string, roles: readonly Role[], now: number): Promise<boolean>;
  /**
   * End a membership (a manager; the owner rule as in setRoles); the tenant's relations that name the person go too.
   * Their current enrolments end at `now` and their open share contracts with them (phase-2 review R2-S1-03), so they
   * leave every roster, board and gradebook of the tenant.
   */
  endMembership(tenantId: string, personId: string, now: number): Promise<boolean>;
}

/** A membership as the people directory shows it: with the member's own display name. */
export interface MemberEntry extends Membership {
  readonly displayName: string | null;
}

export interface TenancyTx {
  readonly tenancy: TenancyStore;
  /** relations, service principals and grants (I1-AUTHZ), in the same transaction */
  readonly access: AccessStore;
  /** the audit log and the oversight queue (X1-AUD), in the same transaction */
  readonly audit: AuditStore;
  readonly oversight: OversightStore;
  /** consents, under-age marks, guardian requests and the DPA (I1-CONS), in the same transaction */
  readonly consent: ConsentStore;
  /** retention periods and erasures (M2-RET), in the same transaction */
  readonly retention: RetentionStore;
  /** invitations and enrolments (E1-INV), in the same transaction */
  readonly enrolment: EnrolmentStore;
  /** class spaces, streams and attached Roadmaps (C4-SPACE), in the same transaction */
  readonly classroom: ClassroomStore;
  /** share contracts and the events they let through (E1-SHARE), in the same transaction */
  readonly share: ShareStore;
  /** notifications and the person's choices (TH1-NOT), in the same transaction */
  readonly notify: NotifyStore;
  readonly hooks: WebhookStore;
  /** assignments, variants, extensions (A1-ASG) */
  readonly assign: AssignmentStore;
  /** submissions and their parts (A1-ASG, part 2) */
  readonly submit: SubmissionStore;
  /** rubrics, grades and comments (plan A1-ASG, part 3) */
  readonly feedback: FeedbackStore;
  readonly peer: PeerStore;
  readonly tutoring: TutoringStore;
  readonly ledger: LedgerStore;
  readonly gradebook: GradebookStore;
  readonly pending: PendingWorkStore;
  readonly insight: ClassInsightStore;
  /** learning outcomes and lesson plans (docs/adr/060) */
  readonly plans: LessonPlanStore;
  /** the quality statistics of exercises (LX-QUAL), read only */
  readonly quality: ItemStatsStore;
  /** a single-level organisation's settings (O1-ORG) */
  readonly org: OrgStore;
  /** a school's units, roles per unit, calendars, branding, rooms and class staff (S1-HIER, docs/adr/075, 076) */
  readonly school: SchoolStore;
  /** the institution's library, its versions and the course copies made into classes (S1-LIB, docs/adr/078) */
  readonly library: SchoolLibraryStore;
  /** SSO connections, SCIM tokens, children's sign-in cards and classes' sign-in pages (S1-SSO, docs/adr/079) */
  readonly sso: SsoStore;
  /** roster sources, runs and the ExternalIdMap (S1-SSO, docs/adr/079) */
  readonly roster: RosterStore;
  /** a class's dated syllabus, publication schedule, timetable and meetings (D1-SYL, docs/adr/080) */
  readonly schedule: ScheduleStore;
  /** a class's groups, video links, live lessons and attendance (S1-CLS, docs/adr/081) */
  readonly lessons: LessonStore;
  /** a school's announcements, conversations and messaging rules (TH1-COMM, docs/adr/082) */
  readonly messaging: MessagingStore;
  /** each person's calendar feed (L4-ICS, docs/adr/085) */
  readonly calendar: CalendarFeedStore;
  /** load limits, learners' load across classes, work published over a limit and oral checks (S1-ASG, docs/adr/086) */
  readonly workload: WorkloadStore;
  /** a school's item bank, exams, variants, sittings and oral sheets (S1-ASM, docs/adr/087) */
  readonly exams: ExamStore;
  /** marking an exam: scripts under codes, responses, scores, appeals, item analysis (S1-MARK, docs/adr/089) */
  readonly marking: MarkingStore;
  /** an exam's diagnosis map and each learner's diagnosis after the score is final (LX-EXAM, docs/adr/090) */
  readonly examDiagnosis: ExamDiagnosisStore;
  /** the school's learning aggregates, worked out by the worker (LX-INST, docs/adr/096) */
  readonly programme: ProgrammeLearningStore;
  /** office hours, their bookings and the staff's public profiles (S1-OFF, docs/adr/088) */
  readonly office: OfficeStore;
  /** a school's rules for grades, reviews of early warnings, progress reports, normalisation runs (S1-GRD, docs/adr/091) */
  readonly grades: GradesStore;
  /** each learner's portfolio: pieces and the staff's comments (S1-GRD, docs/adr/091) */
  readonly portfolio: PortfolioStore;
  /** LTI 1.3 Advantage: learning platforms, links, launches, line items and the outbox of scores (U1-LTI, docs/adr/092) */
  readonly lti: LtiStore;
  /** the course catalogue, programmes, sections and course registration (U1-PROG, docs/adr/093) */
  readonly programmes: ProgrammeStore;
  /** graduation rules and their versions, what-if scenarios and transcripts (U1-GRAD, docs/adr/101, 102) */
  readonly graduation: GraduationStore;
  /** micro-credentials, credentials issued (PDF, Open Badges 3.0, EDC), awards and wallet offers (C1-CRED, docs/adr/104, 105) */
  readonly credentials: CredentialStore;
  /** the CASE identifiers of imported outcome frameworks (U1-PROG, docs/adr/094) */
  readonly caseLinks: CaseLinkStore;
  /** report snapshots, questionnaires, evaluations with their ledger and anonymous answers, export receipts (S1-REP, docs/adr/095) */
  readonly schoolReports: SchoolReportsStore;
  /** a school's learning record store: its configuration and the record of what was sent (S1-LRS, docs/adr/097) */
  readonly lrs: LrsStore;
  /** wellbeing thresholds, alerts and their history, for the counsellor and the wellbeing alert reviewer (S1-LRS, docs/adr/097) */
  readonly wellbeing: WellbeingStore;
  /** a teacher's own rehearsals and runs (TD0-BASE, LX-TDX) */
  readonly tdev: TrainingStore;
  /** a teacher's own reflections after their lessons and their advisor's weekly suggestions (TD1-SIM, docs/adr/099) */
  readonly reflect: TeacherReflectionStore;
  /** the teacher's progress (derived records), badges, peer observations and practice groups (TD1-SIM, docs/adr/100) */
  readonly tdevCommunity: CommunityStore;
  /** the tenant's feature switches: teacher development, lesson planning, the pedagogy policy (docs/adr/016) */
  readonly features: FeatureSwitchStore;
  /** a tenant's pedagogy bindings and policies; a teacher's predictions (LX-PED) */
  readonly policy: PedagogyPolicyStore;
  readonly predictions: PredictionStore;
  readonly outbox: ServerOutbox;
}

/** Run `work` as `person`, in one transaction: the change and its events commit together (ADR 013). */
export type TenancyUnitOfWork = <T>(person: string, work: (tx: TenancyTx) => Promise<T>) => Promise<T>;
