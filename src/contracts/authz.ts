/**
 * Authorisation rules as data (plan I1-AUTHZ, docs/adr/015): who may read and write each row of the institutions' tables.
 * The same rules serve three places, so the database agrees with the application:
 *   · `ruleSql` / `renderRls` turn them into PostgreSQL row-level security (cloud/sql/institutions/003_authz.sql is
 *     generated from them: `npm run gen`; a test fails when the file is stale);
 *   · `rowAllowed` evaluates them in memory (the memory adapters keep the same rules in code);
 *   · authorize() (src/features/identity/authz) decides whole operations with roles, relations and attributes.
 * A rule names columns of the row and asks about the person who is asking: are they the person in a column, do they hold a
 * role in the row's tenant, do they stand in a relation to someone in it.
 */
import type { Role } from './tenancy.ts';
import { DEFAULT_CHANNELS, NOTIFY_KINDS } from './notify.ts';

/** What authorize() decides about (src/features/identity/domain/authorize.ts); grants name them too. */
export const ACTIONS = [
  'tenant.read',
  'tenant.update',
  'member.list',
  'member.manage',
  'relation.manage',
  'role.list',
  'service_principal.manage',
  'grant.issue',
  'learner.view',
  'learner.assess',
  'audit.read',
  'oversight.decide',
  'consent.manage',
  'dpa.sign',
  'retention.manage',
  'erasure.request',
  'webhook.manage',
  // a school's structure (S1-HIER, docs/adr/075): the actions a role given in a unit may allow there and below
  'unit.manage',
  'role.assign',
  'calendar.manage',
  'resource.manage',
  'resource.reserve',
  'class.staff',
  // enrolment and the student record (S1-ENR, docs/adr/077): applications, the lifecycle, the office's part of the record
  // and guardians; the support part (accommodations, the individual plan)
  'enrolment.manage',
  'record.support',
  // the institution's library (S1-LIB, docs/adr/078): approve or return a version of an item shared in a unit
  'library.approve',
  // a school's announcements (TH1-COMM, docs/adr/082): to the school, a unit (and every unit below it) or a class
  'announcement.publish',
  // the school's learning aggregates (LX-INST, docs/adr/096): a unit's coverage of outcomes and its learners' results,
  // counted, never a learner's own
  'learning.overview',
  // wellbeing alerts (S1-LRS, docs/adr/097): read and review the alerts about the learners of a unit's subtree; and, the
  // counsellor's alone, take one further (contact the learner, the family or the teachers). Held only by the two built-in
  // unit roles below (counsellor, wellbeing_reviewer): never by a manager, a unit's admin or a role the tenant defines
  'wellbeing.review',
  'wellbeing.counsel',
] as const;
export type Action = (typeof ACTIONS)[number];

/**
 * The actions a role given in a unit may allow (S1-HIER, docs/adr/075): in that unit and every unit below it. learner.view
 * and learner.assess hold towards the learners enrolled in a class of the unit's subtree.
 */
export const UNIT_ACTIONS = [
  'unit.manage',
  'role.assign',
  'calendar.manage',
  'resource.manage',
  'resource.reserve',
  'class.staff',
  'learner.view',
  'learner.assess',
  'enrolment.manage',
  'record.support',
  'library.approve',
  'announcement.publish',
  'learning.overview',
  'wellbeing.review',
  'wellbeing.counsel',
] as const satisfies readonly Action[];
export type UnitAction = (typeof UNIT_ACTIONS)[number];

/**
 * The wellbeing actions (S1-LRS, docs/adr/097): strict access — only the two built-in roles that hold them see a wellbeing
 * alert. A tenant's owner and admin do not hold them tenant-wide (authorize()), a unit's admin role does not hold them, and
 * a role the tenant defines may not allow them (iam.define_role refuses: rule wellbeing_roles). A manager gives the two
 * roles (iam.assign_role) without holding their actions.
 */
export const WELLBEING_ACTIONS = ['wellbeing.review', 'wellbeing.counsel'] as const satisfies readonly UnitAction[];
export const isWellbeingAction = (a: string): boolean => (WELLBEING_ACTIONS as readonly string[]).includes(a);

/**
 * The built-in roles that may be given in a unit, and what each allows there (docs/adr/075): an admin of a unit runs that
 * part of the school (its units, roles, calendar, rooms and class staff, and sees and assesses its learners); a teacher
 * of a unit reserves its rooms and sees and assesses its learners; staff of a unit keep its calendar and rooms. The
 * database answers the same (inst.unit_builtin_allows, generated into 090_policies.sql from this list).
 */
export const UNIT_BUILTIN_ROLES: Readonly<
  Record<'admin' | 'teacher' | 'staff' | 'counsellor' | 'wellbeing_reviewer', readonly UnitAction[]>
> = Object.freeze({
  admin: UNIT_ACTIONS.filter(a => !isWellbeingAction(a)),
  teacher: ['resource.reserve', 'learner.view', 'learner.assess'],
  staff: ['calendar.manage', 'resource.manage', 'resource.reserve', 'enrolment.manage', 'announcement.publish'],
  // wellbeing alerts (S1-LRS, docs/adr/097): the school counsellor reviews alerts and decides whether and whom to contact;
  // the wellbeing alert reviewer only reviews them and hands them to a counsellor. Nothing else.
  counsellor: ['wellbeing.review', 'wellbeing.counsel'],
  wellbeing_reviewer: ['wellbeing.review'],
});
export type UnitBuiltinRole = keyof typeof UNIT_BUILTIN_ROLES;
export const UNIT_BUILTIN_ROLE_NAMES = Object.freeze(Object.keys(UNIT_BUILTIN_ROLES)) as readonly UnitBuiltinRole[];

/**
 * The subject of the platform's own service (a Supabase service_role key: `service:<project ref>`). It founds the tenants
 * a person may not create themselves, for the person it names, and is never a member of one (R2-S1-01); what it does is
 * audited with the actor kind `service` (R2-S1-12).
 */
export const SERVICE_PREFIX = 'service:';

/** Relations between people inside a tenant (ReBAC): subject —relation→ object. */
export const RELATIONS = ['teacher_of', 'guardian_of', 'co_teacher'] as const;
export type Relation = (typeof RELATIONS)[number];

export type RowRule =
  /** the column holds the person who asks */
  | { readonly self: string }
  /** the person holds an active membership in the tenant named by the column (with one of these roles, when given) */
  | { readonly member: { readonly tenant: string; readonly roles?: readonly Role[] } }
  /** the person created the tenant named by the column, and it has no membership yet (its first, the owner's) */
  | { readonly founder: string }
  /** the person (with an active membership) stands in `relation` to the person in column `object`, in that tenant */
  | { readonly related: { readonly tenant: string; readonly relation: Relation; readonly object: string } }
  /** the person in column `person` is marked under the age of consent in the tenant (I1-CONS; the day is checked by the domain) */
  | { readonly marked: { readonly tenant: string; readonly person: string } }
  /** the person is a member of the class in column `class` of that tenant (`teacher`: one of its teachers; inst.person_in_class) */
  | { readonly inClass: { readonly tenant: string; readonly class: string; readonly teacher?: boolean } }
  /**
   * the person may do `action` in the unit named by column `unit` of that tenant: a manager of the tenant, or a role given
   * to them in that unit or a unit above it allows it (inst.person_may_in_unit, docs/adr/075)
   */
  | { readonly unitMay: { readonly tenant: string; readonly unit: string; readonly action: UnitAction } }
  /**
   * the person may do `action` towards the learner in column `person` (S1-ENR, docs/adr/077): a manager of the tenant, or a
   * role given in a unit above one of the learner's running enrolments allows it; with `teachers`, also a teacher of a
   * class the learner is in now (inst.person_may_for_learner)
   */
  | {
      readonly learnerMay: { readonly tenant: string; readonly person: string; readonly action: UnitAction; readonly teachers?: boolean };
    }
  /**
   * the person oversees the class in column `class` of that tenant: they may `learner.view` in its unit (the tree's unit of
   * kind class) or a unit above it, while the switch `school` is on, or they manage the tenant (inst.person_oversees_class,
   * docs/adr/081). It lets them read, never teach.
   */
  | { readonly oversees: { readonly tenant: string; readonly class: string } }
  /**
   * the person reads the conversation named by column `conversation` of that tenant: one of its two people, or (not
   * `party`) a guardian of the learner under 18 of a conversation between staff and them who did not opt out
   * (inst.person_in_conversation, docs/adr/082)
   */
  | { readonly inConversation: { readonly tenant: string; readonly conversation: string; readonly party?: boolean } }
  /** the announcement named by column `announcement` of that tenant reached the person (inst.person_announced_to, docs/adr/082) */
  | { readonly announcedTo: { readonly tenant: string; readonly announcement: string } }
  /**
   * the person may send the announcement named by column `announcement` of that tenant: it is scheduled or going now, and
   * they made it, manage the tenant, may announce in its unit or teach its class (inst.person_sends_announcement, docs/adr/082)
   */
  | { readonly sendsAnnouncement: { readonly tenant: string; readonly announcement: string } }
  /**
   * the person is a guardian of the learner in column `ward` of that tenant and did not opt out of reading the learner's
   * conversations with staff (inst.person_guardian_sees, docs/adr/088: a minor's office-hours bookings are read as their
   * conversations are); a null column: never
   */
  | { readonly guardianSees: { readonly tenant: string; readonly ward: string } }
  /**
   * the person learns in the class in column `class` of that tenant: an active member enrolled in it as a learner, whose
   * enrolment has not ended (inst.person_learns_in, 047_lessons.sql; phase-4 review S1-16: what only a learner writes)
   */
  | { readonly learnsIn: { readonly tenant: string; readonly class: string } }
  /**
   * the person holds a wellbeing role (counsellor or wellbeing_reviewer, nothing else: no manager) that allows `action`,
   * given in a unit at or above one of the running enrolments of the learner in column `person` of that tenant
   * (inst.person_wellbeing_for_learner, docs/adr/097); a null column: never
   */
  | {
      readonly wellbeingFor: {
        readonly tenant: string;
        readonly person: string;
        readonly action: 'wellbeing.review' | 'wellbeing.counsel';
      };
    }
  /** the text[] column contains the value */
  | { readonly contains: { readonly column: string; readonly value: string } }
  /** the text[] column contains the person who asks */
  | { readonly listsSelf: string }
  /** the column is null */
  | { readonly isNull: string }
  /** the column holds this plain value */
  | { readonly is: { readonly column: string; readonly value: string } }
  | { readonly any: readonly RowRule[] }
  | { readonly all: readonly RowRule[] };

export interface TablePolicy {
  /** the table in schema inst */
  readonly table: string;
  readonly select: RowRule;
  readonly insert: RowRule;
  /** rows that may be changed (absent: no updates) */
  readonly update?: RowRule;
  /** what the changed row must pass (absent: `update` again) */
  readonly updateCheck?: RowRule;
  /** rows that may be deleted (absent: no deletes — retention removes data, M2-RET) */
  readonly delete?: RowRule;
}

const MANAGE: readonly Role[] = ['owner', 'admin'];
/** who keeps clients and bookings as a tutor (docs/adr/042) */
const TUTORS: readonly Role[] = ['owner', 'admin', 'teacher'];
/** the institution's staff: who uses its library (docs/adr/078) */
const STAFF: readonly Role[] = ['owner', 'admin', 'teacher', 'staff'];
const manager = (tenant: string): RowRule => ({ member: { tenant, roles: MANAGE } });
/** the office: the managers and staff, who keep enrolments, applications and the record's details (S1-ENR) */
const registrar = (tenant: string): RowRule => ({ member: { tenant, roles: ['owner', 'admin', 'staff'] } });

/** a teacher of the row's class */
const classTeacher: RowRule = { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } };
/** who sets a unit's load limits (S1-HIER units, S1-ASG): the school's scope a manager, a unit's own also whoever may manage it */
const loadLimitWriter: RowRule = {
  any: [
    manager('tenant_id'),
    { all: [{ is: { column: 'scope', value: 'unit' } }, { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'unit.manage' } }] },
  ],
};

/** an exam's staff (S1-ASM): a teacher of its class, a role allowing learner.assess in its unit or above, the managers */
const examStaff = (): RowRule => ({
  any: [
    manager('tenant_id'),
    { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
    { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'learner.assess' } },
  ],
});

/** a marker of an exam (S1-MARK): listed in the row's markers, and a member of the tenant's staff while they are */
const examMarker = (): RowRule => ({ all: [{ listsSelf: 'markers' }, { member: { tenant: 'tenant_id', roles: STAFF } }] });

/** S1-GRD: a class's teachers, whoever oversees it (S1-HIER), the managers */
const classStaff: RowRule = { any: [classTeacher, manager('tenant_id'), { oversees: { tenant: 'tenant_id', class: 'class_id' } }] };
/** S1-GRD: whoever may see the learner in `learner_id` (a teacher of a class they are in now, a unit role, a manager) */
const seesLearner: RowRule = { learnerMay: { tenant: 'tenant_id', person: 'learner_id', action: 'learner.view', teachers: true } };
/** S1-REP: who opens a class's evaluation and moderates its texts — a manager, or whoever may manage the class's unit */
const evaluationRunner: RowRule = {
  any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'unit.manage' } }],
};
/** S1-REP: who reads a report snapshot — about learners: learner.view in its unit; the staff's workload: unit.manage */
const snapshotReader: RowRule = {
  any: [
    manager('tenant_id'),
    {
      all: [
        { is: { column: 'audience', value: 'learners' } },
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'learner.view' } },
      ],
    },
    { all: [{ is: { column: 'audience', value: 'staff' } }, { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'unit.manage' } }] },
    // LX-INST's programme learning (docs/adr/096): whoever may overview the unit's learning
    {
      all: [
        { is: { column: 'audience', value: 'learning' } },
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'learning.overview' } },
      ],
    },
  ],
};
/** S1-GRD: who sets grade rules — the school's a manager, a unit's also whoever may manage the unit */
const gradeRulesWriter: RowRule = {
  any: [
    manager('tenant_id'),
    { all: [{ is: { column: 'scope', value: 'unit' } }, { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'unit.manage' } }] },
  ],
};

/** U1-PROG: the office, or whoever may manage enrolments in the row's unit */
const registrarOrUnit: RowRule = {
  any: [registrar('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } }],
};

/** S1-LRS: a counsellor or a wellbeing alert reviewer whose role reaches the learner in `learner_id` (docs/adr/097) */
const wellbeingReviewer: RowRule = { wellbeingFor: { tenant: 'tenant_id', person: 'learner_id', action: 'wellbeing.review' } };

/**
 * Who reads a learner's grades for their record (a transcript, a degree audit: inst.record_grades, GradebookStore
 * .recordEntries): the learner, their guardian and the office, its staff included (TRANSCRIPT_OFFICE, ADR 102): the
 * office issues transcripts though its staff read no gradebook (grade_entries' own rule).
 */
export const RECORD_GRADE_READERS: RowRule = {
  any: [
    { self: 'learner_id' },
    { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
    { member: { tenant: 'tenant_id', roles: ['owner', 'admin', 'staff'] } },
  ],
};

/** Every table's rules. A new table of the institutions gets its entry here, and its generated policies with it. */
export const TABLE_POLICIES: readonly TablePolicy[] = [
  {
    table: 'tenants',
    select: { any: [{ member: { tenant: 'id' } }, { all: [{ self: 'created_by' }, { founder: 'id' }] }] },
    insert: { self: 'created_by' },
    update: manager('id'),
  },
  {
    table: 'memberships',
    select: { any: [{ self: 'person_id' }, manager('tenant_id')] },
    insert: {
      any: [
        { all: [{ self: 'person_id' }, { contains: { column: 'roles', value: 'owner' } }, { founder: 'tenant_id' }] },
        manager('tenant_id'),
      ],
    },
    update: manager('tenant_id'),
  },
  {
    table: 'person_state',
    select: { self: 'person_id' },
    insert: { all: [{ self: 'person_id' }, { any: [{ isNull: 'active_tenant' }, { member: { tenant: 'active_tenant' } }] }] },
    // the old active tenant may be one the person left: only the new one must be theirs
    update: { self: 'person_id' },
    updateCheck: { all: [{ self: 'person_id' }, { any: [{ isNull: 'active_tenant' }, { member: { tenant: 'active_tenant' } }] }] },
  },
  // a single-level organisation's settings (docs/adr/049): every member reads them, its owner and admins save them
  {
    table: 'org_settings',
    select: { member: { tenant: 'tenant_id' } },
    insert: manager('tenant_id'),
    update: manager('tenant_id'),
  },
  {
    // a person sees the relations they are part of; a manager sees and keeps all of the tenant's
    table: 'relations',
    // (a co-teacher also sees the relations of the teacher they work with: co_teacher(A, B) and teacher_of(B, L) let A see L)
    select: {
      any: [
        // only while the person is still an active member: a suspended or ended one no longer sees the tenant's relations
        { all: [{ member: { tenant: 'tenant_id' } }, { any: [{ self: 'subject_id' }, { self: 'object_id' }] }] },
        { related: { tenant: 'tenant_id', relation: 'co_teacher', object: 'subject_id' } },
        manager('tenant_id'),
      ],
    },
    insert: {
      all: [
        { self: 'created_by' },
        {
          any: [
            manager('tenant_id'),
            // a guardian linked to a learner's record (enrol.link_guardian, S1-ENR) by the office or a role in the learner's unit
            {
              all: [
                { is: { column: 'relation', value: 'guardian_of' } },
                { any: [registrar('tenant_id'), { learnerMay: { tenant: 'tenant_id', person: 'object_id', action: 'enrolment.manage' } }] },
              ],
            },
          ],
        },
      ],
    },
    delete: manager('tenant_id'),
  },
  {
    // service principals and their grants: only the tenant's managers, and a sponsor or issuer is the person who asks
    table: 'service_principals',
    select: manager('tenant_id'),
    insert: { all: [manager('tenant_id'), { self: 'sponsor_id' }] },
    update: manager('tenant_id'),
  },
  {
    table: 'grants',
    select: manager('tenant_id'),
    insert: { all: [manager('tenant_id'), { self: 'issued_by' }] },
    update: manager('tenant_id'),
  },
  {
    // append-only: rows come only through inst.audit_append (security definer); a tenant's managers read them
    table: 'audit_log',
    select: manager('tenant_id'),
    insert: { any: [] },
  },
  {
    // the requester sees their own items; the managers see and decide all of the tenant's
    table: 'oversight_items',
    select: { any: [{ all: [{ self: 'requested_by' }, { member: { tenant: 'tenant_id' } }] }, manager('tenant_id')] },
    // an item starts pending and undecided (nobody queues an approval of their own)
    insert: {
      all: [
        { self: 'requested_by' },
        { member: { tenant: 'tenant_id' } },
        { is: { column: 'status', value: 'pending' } },
        { isNull: 'decided_by' },
        { isNull: 'decided_at' },
      ],
    },
    // a manager decides a pending item; the decision names them. An item its requester may decide (decider 'requester': an
    // agent's message, which its approver reads; phase-4 review S2-R2-05) is also decided by the person the agent acted for
    update: {
      all: [
        { any: [manager('tenant_id'), { all: [{ self: 'requested_by' }, { is: { column: 'decider', value: 'requester' } }] }] },
        { is: { column: 'status', value: 'pending' } },
      ],
    },
    updateCheck: {
      all: [
        { any: [manager('tenant_id'), { all: [{ self: 'requested_by' }, { is: { column: 'decider', value: 'requester' } }] }] },
        { any: [{ is: { column: 'status', value: 'approved' } }, { is: { column: 'status', value: 'rejected' } }] },
        { self: 'decided_by' },
      ],
    },
  },
  {
    // consents (I1-CONS): the learner, their guardians and the tenant's managers see them
    table: 'consents',
    select: {
      any: [
        { all: [{ self: 'subject_id' }, { member: { tenant: 'tenant_id' } }] },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'subject_id' } },
        manager('tenant_id'),
      ],
    },
    // given by the learner for themselves, or by a guardian; it starts given
    insert: {
      all: [
        { self: 'given_by' },
        { is: { column: 'status', value: 'given' } },
        { isNull: 'withdrawn_at' },
        {
          any: [
            { all: [{ self: 'subject_id' }, { member: { tenant: 'tenant_id' } }, { is: { column: 'basis', value: 'self' } }] },
            {
              all: [
                { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'subject_id' } },
                { marked: { tenant: 'tenant_id', person: 'subject_id' } },
                { is: { column: 'basis', value: 'guardian' } },
              ],
            },
          ],
        },
      ],
    },
    // the learner or a guardian withdraws it (once); the withdrawal names them
    update: {
      all: [
        { is: { column: 'status', value: 'given' } },
        {
          any: [
            { all: [{ self: 'subject_id' }, { member: { tenant: 'tenant_id' } }] },
            { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'subject_id' } },
          ],
        },
      ],
    },
    updateCheck: {
      all: [
        { is: { column: 'status', value: 'withdrawn' } },
        { self: 'withdrawn_by' },
        {
          any: [
            { all: [{ self: 'subject_id' }, { member: { tenant: 'tenant_id' } }] },
            { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'subject_id' } },
          ],
        },
      ],
    },
  },
  {
    // who is under the age of consent: marked by a manager or a guardian, seen by the learner too
    table: 'under_age',
    select: {
      any: [
        { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } },
        manager('tenant_id'),
      ],
    },
    // (a learner may mark themselves, which only restricts them; lifting or moving a mark is a manager's or guardian's)
    insert: {
      all: [
        { self: 'marked_by' },
        {
          any: [
            manager('tenant_id'),
            { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } },
            { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
          ],
        },
      ],
    },
    update: { any: [manager('tenant_id'), { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } }] },
    updateCheck: {
      all: [
        { self: 'marked_by' },
        { any: [manager('tenant_id'), { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } }] },
      ],
    },
    delete: { any: [manager('tenant_id'), { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } }] },
  },
  {
    // a request that a guardian consent: made by a manager or the learner, seen by them and the guardian
    table: 'guardian_requests',
    select: {
      any: [
        {
          all: [{ member: { tenant: 'tenant_id' } }, { any: [{ self: 'subject_id' }, { self: 'guardian_id' }, { self: 'requested_by' }] }],
        },
        manager('tenant_id'),
      ],
    },
    insert: {
      all: [
        { self: 'requested_by' },
        { any: [manager('tenant_id'), { all: [{ self: 'subject_id' }, { member: { tenant: 'tenant_id' } }] }] },
      ],
    },
  },
  {
    // the DPA: every member sees whether the tenant signed it; only its owner signs, and a signature is never changed
    table: 'dpa_signatures',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'signed_by' }, { member: { tenant: 'tenant_id', roles: ['owner'] } }] },
  },
  {
    // retention periods (M2-RET): every member sees them, the managers set them
    table: 'retention_policies',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [manager('tenant_id'), { self: 'set_by' }] },
    update: manager('tenant_id'),
    updateCheck: { all: [manager('tenant_id'), { self: 'set_by' }] },
  },
  {
    // erasure requests: asked by the person themselves, a manager, or a guardian of a learner marked under age; seen by
    // the person, who asked and the managers. Only the saga's functions (security definer) change them.
    table: 'erasure_requests',
    select: {
      any: [{ self: 'requested_by' }, { all: [{ member: { tenant: 'tenant_id' } }, { self: 'subject_id' }] }, manager('tenant_id')],
    },
    insert: {
      all: [
        { self: 'requested_by' },
        { is: { column: 'status', value: 'requested' } },
        {
          any: [
            { all: [{ self: 'subject_id' }, { member: { tenant: 'tenant_id' } }] },
            manager('tenant_id'),
            {
              all: [
                { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'subject_id' } },
                { marked: { tenant: 'tenant_id', person: 'subject_id' } },
              ],
            },
          ],
        },
      ],
    },
  },
  {
    // the saga's steps: written only by inst.erase_step; seen as their request is (a manager who asked still sees the
    // receipt once the person is gone; a person who asked for themselves is no longer named in it)
    table: 'erasure_steps',
    select: { any: [{ self: 'requested_by' }, manager('tenant_id')] },
    insert: { any: [] },
  },
  {
    // invitations (E1-INV): a manager invites to any role it may give, a teacher invites learners; they see and revoke
    // their own, a manager every one. Accepting runs through inst.accept_invitation (the person is not a member yet)
    table: 'invitations',
    // the office (staff) also sees, makes and takes back learner invitations: an offered place is one (S1-ENR, docs/adr/077)
    select: {
      any: [
        manager('tenant_id'),
        { all: [{ member: { tenant: 'tenant_id' } }, { self: 'created_by' }] },
        { all: [registrar('tenant_id'), { is: { column: 'role', value: 'learner' } }] },
      ],
    },
    insert: {
      all: [
        { self: 'created_by' },
        { is: { column: 'status', value: 'active' } },
        {
          any: [
            manager('tenant_id'),
            { all: [{ member: { tenant: 'tenant_id', roles: ['teacher', 'staff'] } }, { is: { column: 'role', value: 'learner' } }] },
          ],
        },
      ],
    },
    update: {
      any: [
        manager('tenant_id'),
        { all: [{ member: { tenant: 'tenant_id' } }, { self: 'created_by' }] },
        { all: [registrar('tenant_id'), { is: { column: 'role', value: 'learner' } }] },
      ],
    },
    updateCheck: { all: [{ is: { column: 'status', value: 'revoked' } }, { self: 'revoked_by' }] },
  },
  {
    // enrolments: the person sees their own, their guardian too, a class's teachers its enrolments, a manager every one; written only by
    // inst.accept_invitation
    table: 'enrolments',
    select: {
      any: [
        { self: 'person_id' },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
        // a guardian sees their ward's enrolments (and so whether a share contract still runs)
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } },
        // the office, and whoever may manage enrolments in the unit it counts in (S1-ENR)
        registrar('tenant_id'),
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } },
        // whoever oversees the class (a role in its unit or above that allows learner.view: docs/adr/081)
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    // accepting an invitation writes through inst.accept_invitation; the lifecycle (S1-ENR) starts a learner's enrolment
    // that continues another, and changes an enrolment's state, as the office or a role in its unit; a roster source
    // (S1-SSO, docs/adr/079): a manager enrols with no invitation, and ends such an enrolment (the office's update covers it)
    insert: {
      any: [
        {
          all: [
            { is: { column: 'role', value: 'learner' } },
            { any: [registrar('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } }] },
          ],
        },
        { all: [manager('tenant_id'), { isNull: 'invitation_id' }] },
      ],
    },
    update: { any: [registrar('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } }] },
  },
  {
    // class spaces (C4-SPACE): a manager or a teacher of the tenant makes one, as its first teacher; its members and the
    // tenant's managers see it
    table: 'class_spaces',
    select: {
      any: [{ inClass: { tenant: 'tenant_id', class: 'id' } }, manager('tenant_id'), { oversees: { tenant: 'tenant_id', class: 'id' } }],
    },
    insert: { all: [{ self: 'created_by' }, { any: [manager('tenant_id'), { member: { tenant: 'tenant_id', roles: ['teacher'] } }] }] },
  },
  {
    // a class's stream: its teachers and the tenant's managers post, its members read
    table: 'class_posts',
    select: {
      any: [
        { inClass: { tenant: 'tenant_id', class: 'class_id' } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: {
      all: [{ self: 'author_id' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
  },
  {
    // the Roadmaps attached to a class: as its stream
    table: 'class_roadmaps',
    select: {
      any: [
        { inClass: { tenant: 'tenant_id', class: 'class_id' } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: {
      all: [
        { self: 'attached_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
  },
  {
    // share contracts (E1-SHARE): a teacher of the enrolment's class or a manager proposes; the learner (and their
    // guardian) sees it; the learner accepts, declines or ends it, a teacher or a manager only ends it
    table: 'share_contracts',
    select: {
      any: [
        { self: 'person_id' },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } },
      ],
    },
    insert: {
      all: [
        { self: 'proposed_by' },
        { is: { column: 'status', value: 'proposed' } },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    update: { any: [{ self: 'person_id' }, { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    updateCheck: { any: [{ self: 'person_id' }, { all: [{ is: { column: 'status', value: 'ended' } }, { self: 'ended_by' }] }] },
  },
  {
    // the events a contract let through: what the teacher sees, the learner (and their guardian) sees too; only the
    // learner's own device sends them, while a member
    table: 'shared_events',
    select: {
      any: [
        { self: 'person_id' },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } },
      ],
    },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
    // a daily total is replaced by the newer total of the same day (an event added late); a raw event never changes
    update: { all: [{ self: 'person_id' }, { is: { column: 'detail', value: 'aggregate' } }] },
    updateCheck: { all: [{ self: 'person_id' }, { is: { column: 'detail', value: 'aggregate' } }] },
  },
  // the class picture's reteaching lessons (docs/adr/047): a class's teachers and the tenant's managers plan them, in
  // their own name, and read them; never changed (the erasure takes a learner out of a group)
  {
    table: 'class_reteach',
    select: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    insert: {
      all: [{ self: 'made_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
  },
  // learning outcomes and lesson plans (docs/adr/060): a tenant's members read its outcomes, frameworks and maps; its
  // teachers and managers define and map outcomes in their own name; only managers import frameworks; never changed
  {
    table: 'learning_outcomes',
    select: { member: { tenant: 'tenant_id' } },
    // an outcome of a framework comes with its import, by a manager (and in the same transaction: 038); phase-3 review S1-09
    insert: {
      all: [
        { self: 'made_by' },
        { member: { tenant: 'tenant_id', roles: TUTORS } },
        { any: [{ isNull: 'framework_id' }, manager('tenant_id')] },
      ],
    },
  },
  {
    table: 'outcome_frameworks',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'imported_by' }, manager('tenant_id')] },
  },
  {
    table: 'outcome_maps',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'made_by' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  // a lesson plan: its author, the teachers of its class and the managers read and change it while it is a draft; once
  // published (the trigger of 033_lesson_plans.sql: once, then never changed) the class's learners read it too
  {
    table: 'lesson_plans',
    select: {
      any: [
        { self: 'made_by' },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
        { all: [{ inClass: { tenant: 'tenant_id', class: 'class_id' } }, { is: { column: 'status', value: 'published' } }] },
      ],
    },
    insert: {
      all: [
        { self: 'made_by' },
        { is: { column: 'status', value: 'draft' } },
        { member: { tenant: 'tenant_id', roles: TUTORS } },
        { any: [{ isNull: 'class_id' }, { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    update: {
      all: [
        { member: { tenant: 'tenant_id', roles: TUTORS } },
        // a class's plan is changed by those who teach the class now (its author too only while they do), a plan for no
        // class by its author; a manager always (phase-3 review S1-10)
        {
          any: [
            { all: [{ self: 'made_by' }, { isNull: 'class_id' }] },
            { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
            manager('tenant_id'),
          ],
        },
      ],
    },
    // a draft never published is deleted (041_plan_archive.sql: only a draft; phase-3 review S3-05) by those the use case
    // lets delete it, as discarding (mayDiscardPlan): a manager, or its author while they may change it — a plan for no
    // class, or a class's plan while they teach the class. A co-teacher does not delete another teacher's draft (S1R3-10)
    delete: {
      all: [
        { member: { tenant: 'tenant_id', roles: TUTORS } },
        { is: { column: 'status', value: 'draft' } },
        {
          any: [
            manager('tenant_id'),
            {
              all: [
                { self: 'made_by' },
                { any: [{ isNull: 'class_id' }, { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }] },
              ],
            },
          ],
        },
      ],
    },
  },
  // pedagogy at run time (LX-PED, docs/adr/064): every member reads the tenant's draft bindings and published policies;
  // its owner and admins save and publish, in their own name; a published policy is never changed
  {
    table: 'pedagogy_bindings',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [manager('tenant_id'), { self: 'saved_by' }] },
    update: manager('tenant_id'),
    updateCheck: { all: [manager('tenant_id'), { self: 'saved_by' }] },
  },
  {
    table: 'pedagogy_policies',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [manager('tenant_id'), { self: 'published_by' }] },
  },
  // a teacher's predictions for a class (Ξ24): theirs alone (not a manager's, not a co-teacher's); a teacher of the class
  // records one in their own name; never changed
  {
    table: 'class_predictions',
    select: { self: 'made_by' },
    insert: { all: [{ self: 'made_by' }, { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }] },
  },
  {
    // notification choices (TH1-NOT): a person's own
    table: 'notify_prefs',
    select: { self: 'person_id' },
    insert: { self: 'person_id' },
    update: { self: 'person_id' },
  },
  {
    // notifications: the person reads theirs and marks them read; a member of the tenant tells another member (the
    // database checks the recipient is one), in their own name
    // (phase-2 review S1-20: only staff tell; a learner or a guardian only tells the one who invited them that they
    // joined, which inst.notification_origin checks against the enrolment and its invitation)
    table: 'notifications',
    select: { self: 'person_id' },
    insert: {
      all: [
        { self: 'created_by' },
        { member: { tenant: 'tenant_id' } },
        {
          any: [
            { member: { tenant: 'tenant_id', roles: TUTORS } },
            { is: { column: 'kind', value: 'enrol.joined' } },
            // a school's conversations (docs/adr/082): any member tells the other person of a conversation of a new
            // message (it names only the conversation, which the recipient reads only if it is theirs); an announcement
            // is told by staff, the only ones who may make one (a unit role given to a staff member)
            { is: { column: 'kind', value: 'comm.message' } },
            { all: [{ is: { column: 'kind', value: 'comm.announcement' } }, { member: { tenant: 'tenant_id', roles: ['staff'] } }] },
            // office hours (docs/adr/088): whoever books or cancels tells the other side (it names only the booking,
            // which the recipient reads only if it is theirs)
            { is: { column: 'kind', value: 'office.booked' } },
            { is: { column: 'kind', value: 'office.cancelled' } },
            // … and the worker reminds in the staff member's name (inst.office_remind; in memory, as that person)
            { all: [{ is: { column: 'kind', value: 'office.reminder' } }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
            // wellbeing alerts (docs/adr/097): a member of the staff (a counsellor or a reviewer) hands an alert to the
            // counsellors, and a counsellor invites someone to talk; neither names a signal or a note
            { all: [{ is: { column: 'kind', value: 'wellbeing.escalated' } }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
            { all: [{ is: { column: 'kind', value: 'wellbeing.contact' } }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
            // a wellbeing role given or ended (phase-4 review S1-01): whoever gave or ended it tells the counsellors (or
            // the owners); it names the role, the person and the unit only
            { all: [{ is: { column: 'kind', value: 'wellbeing.role' } }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
            // credentials (docs/adr/104, 105): the office tells a holder of a credential issued to them, or revoked
            { all: [{ is: { column: 'kind', value: 'cred.issued' } }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
            { all: [{ is: { column: 'kind', value: 'cred.revoked' } }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
            // a learning platform registered or changed (phase-5 review S1-13): an owner tells the other owners
            { all: [{ is: { column: 'kind', value: 'integ.lti_platform' } }, { member: { tenant: 'tenant_id', roles: ['owner'] } }] },
          ],
        },
      ],
    },
    update: { self: 'person_id' },
  },
  {
    // deliveries: planned by the database from the person's choices, sent by the worker; the person sees theirs
    table: 'notification_deliveries',
    select: { self: 'person_id' },
    insert: { any: [] },
  },
  // a person's push subscriptions (TH1-NOT): their own; added through inst.add_push_subscription
  {
    table: 'push_subscriptions',
    select: { self: 'person_id' },
    insert: { self: 'person_id' },
    delete: { self: 'person_id' },
  },
  // assignments (A1-ASG): a class's teachers and the tenant's managers make and run them, in their own name, as drafts;
  // a learner of the class reads one once it is published to the whole class or to them
  {
    table: 'assignments',
    select: {
      any: [
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
        {
          all: [
            { inClass: { tenant: 'tenant_id', class: 'class_id' } },
            { is: { column: 'status', value: 'published' } },
            { any: [{ isNull: 'learners' }, { listsSelf: 'learners' }] },
          ],
        },
      ],
    },
    insert: {
      all: [
        { self: 'created_by' },
        { is: { column: 'status', value: 'draft' } },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
  },
  // a learner's variant and extension: set by a teacher of the class or a manager, in their own name; read by them and
  // by the learner
  {
    table: 'assignment_variants',
    select: {
      any: [{ self: 'learner_id' }, { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')],
    },
    insert: {
      all: [{ self: 'set_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    updateCheck: {
      all: [{ self: 'set_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
  },
  {
    table: 'assignment_extensions',
    select: {
      any: [{ self: 'learner_id' }, { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')],
    },
    insert: {
      all: [
        { self: 'granted_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    updateCheck: {
      all: [
        { self: 'granted_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
  },
  // submissions (A1-ASG, part 2): a learner starts and hands in their own, in a class they are in (the database checks
  // the assignment is published to them); a class's teachers and the tenant's managers read them
  // (group work, docs/adr/039: every member of the group, listed in `members`, as the learner who started it)
  {
    table: 'submissions',
    select: {
      any: [
        { self: 'learner_id' },
        { listsSelf: 'members' },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
      ],
    },
    insert: {
      all: [
        { self: 'learner_id' },
        { is: { column: 'status', value: 'started' } },
        { inClass: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    update: { any: [{ self: 'learner_id' }, { listsSelf: 'members' }] },
    updateCheck: {
      all: [{ any: [{ self: 'learner_id' }, { listsSelf: 'members' }] }, { inClass: { tenant: 'tenant_id', class: 'class_id' } }],
    },
  },
  {
    table: 'submission_parts',
    select: {
      any: [
        { self: 'learner_id' },
        { listsSelf: 'members' },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
      ],
    },
    insert: { all: [{ self: 'learner_id' }, { member: { tenant: 'tenant_id' } }] },
    update: { any: [{ self: 'learner_id' }, { listsSelf: 'members' }] },
  },
  // groups (docs/adr/039): the class reads them; its teachers and the tenant's managers form them, in their own name
  {
    table: 'assignment_groups',
    select: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id' } }, manager('tenant_id')] },
    insert: {
      all: [{ self: 'formed_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
    delete: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
  },
  // peer review (docs/adr/040): a class's teachers and the tenant's managers assign it, in their own name; the reviewer
  // reads and submits their own; the authors read those submitted on their work only through inst.peer_feedback
  // (017_peer.sql), which leaves out who wrote an anonymous one
  {
    table: 'peer_reviews',
    select: {
      any: [{ self: 'reviewer_id' }, { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')],
    },
    insert: {
      all: [
        { self: 'assigned_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    update: { self: 'reviewer_id' },
  },
  // private tutoring (docs/adr/042): a tutor (a teacher or a manager of the tenant) keeps their own clients, in their own
  // name; the client's learner and their guardian read the client; the tenant's managers read every client
  {
    table: 'tutor_clients',
    select: {
      any: [
        { self: 'tutor_id' },
        { self: 'learner_id' },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
        manager('tenant_id'),
      ],
    },
    insert: { all: [{ self: 'tutor_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  // a tutor's notes on a client are theirs alone
  {
    table: 'tutor_client_notes',
    select: { self: 'tutor_id' },
    insert: { all: [{ self: 'tutor_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  // a tutor's availability and policy: every member of the tenant reads it (to book); the tutor sets their own
  {
    table: 'tutor_availability',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'tutor_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
    update: { all: [{ self: 'tutor_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  // bookings: the tutor, the client's learner or their guardian book, in their own name, and read and cancel them; the
  // tenant's managers read them (the trigger keeps a booking to its client's tutor and learner)
  {
    table: 'tutor_bookings',
    select: {
      any: [
        { self: 'tutor_id' },
        { self: 'learner_id' },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
        manager('tenant_id'),
      ],
    },
    insert: {
      all: [
        { self: 'booked_by' },
        { member: { tenant: 'tenant_id' } },
        {
          any: [
            { self: 'tutor_id' },
            { self: 'learner_id' },
            { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
          ],
        },
      ],
    },
    update: {
      any: [
        { self: 'tutor_id' },
        { self: 'learner_id' },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
      ],
    },
    updateCheck: { all: [{ is: { column: 'status', value: 'cancelled' } }, { self: 'cancelled_by' }] },
  },
  // the gradebook (docs/adr/045): a class's teachers and the tenant's managers set it, in their own name; the tenant's
  // members read it
  {
    table: 'gradebooks',
    // the categories, weights and scale are no secret: every member reads them (a guardian reads their child's grades)
    select: { member: { tenant: 'tenant_id' } },
    insert: {
      all: [{ self: 'set_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    updateCheck: {
      all: [{ self: 'set_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
  },
  // a tenant's own grading scales: its members read them; its teachers and managers add them
  {
    table: 'grade_scales',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'created_by' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  // grade entries: a class's teachers and the tenant's managers record them, in their own name; the learner and their
  // guardian read the learner's; never changed
  {
    table: 'grade_entries',
    select: {
      any: [
        { self: 'learner_id' },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
      ],
    },
    insert: {
      all: [
        { self: 'recorded_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
  },
  // a tutor's progress reports (docs/adr/044): the client's tutor writes and sends, in their own name; once sent, the
  // client's learner, a guardian of theirs and the tenant's managers read them; drafts are the tutor's alone
  {
    table: 'tutor_reports',
    select: {
      any: [
        { self: 'tutor_id' },
        {
          all: [
            { is: { column: 'status', value: 'sent' } },
            {
              any: [
                { self: 'learner_id' },
                { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
                manager('tenant_id'),
              ],
            },
          ],
        },
      ],
    },
    insert: { all: [{ self: 'tutor_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
    update: { self: 'tutor_id' },
    // a newer preview of the same period replaces the tutor's own draft; a sent report is never removed
    delete: { all: [{ self: 'tutor_id' }, { is: { column: 'status', value: 'draft' } }] },
  },
  // a tutor's ledger and lesson packages (docs/adr/043): the client's tutor records, in their own name (the triggers keep
  // it to their own client); the tutor, the client's learner, the paying guardian and the tenant's managers read; never
  // changed or deleted
  {
    table: 'tutor_packages',
    select: {
      any: [
        { self: 'tutor_id' },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
        { self: 'learner_id' },
        manager('tenant_id'),
      ],
    },
    insert: { all: [{ self: 'tutor_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  {
    table: 'tutor_ledger',
    select: {
      any: [
        { self: 'tutor_id' },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
        { self: 'learner_id' },
        manager('tenant_id'),
      ],
    },
    insert: { all: [{ self: 'tutor_id' }, { self: 'recorded_by' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  // asking for work again (docs/adr/038): a class's teachers and the tenant's managers, in their own name (the trigger
  // copies what was handed in and opens the next version); read as the submission is
  {
    table: 'submission_versions',
    select: {
      any: [
        { self: 'learner_id' },
        { listsSelf: 'members' },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
      ],
    },
    insert: {
      all: [
        { self: 'reopened_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
  },
  // feedback (A1-ASG, part 3): a class's teachers and the tenant's managers, in their own name; a learner reads their
  // own grades and comments, and the class's rubrics (the API shows a rubric only with what was published to them)
  {
    table: 'assignment_rubrics',
    select: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id' } }, manager('tenant_id')] },
    insert: {
      all: [{ self: 'set_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    updateCheck: {
      all: [{ self: 'set_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
  },
  {
    table: 'submission_grades',
    select: {
      any: [
        { self: 'learner_id' },
        { listsSelf: 'members' },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
      ],
    },
    insert: {
      all: [{ self: 'graded_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
  },
  {
    table: 'submission_comments',
    select: {
      any: [
        { self: 'learner_id' },
        { listsSelf: 'members' },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
      ],
    },
    insert: {
      all: [{ self: 'made_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
  },
  // files waiting to leave the file store: the worker's alone (definer functions)
  { table: 'file_garbage', select: { any: [] }, insert: { any: [] } },
  // content quality from mistakes (docs/adr/048): a read model only the worker writes (its functions in 025_quality.sql);
  // a class's teachers read their class's, the tenant's managers every class's and the tenant's own (class_id null)
  {
    table: 'item_stats_scopes',
    select: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    insert: { any: [] },
  },
  {
    table: 'item_stats',
    select: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    insert: { any: [] },
  },
  // the school's learning aggregates (LX-INST, docs/adr/096): a read model only the worker writes (its functions in
  // 059_programme_learning.sql). The run (its window and counts) is the tenant's staff's; a unit's coverage and results
  // the managers' and whoever's role in the unit or above it allows learning.overview. No row names a learner.
  { table: 'programme_runs', select: { member: { tenant: 'tenant_id', roles: STAFF } }, insert: { any: [] } },
  {
    table: 'programme_coverage',
    select: { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'learning.overview' } }] },
    insert: { any: [] },
  },
  {
    table: 'programme_cells',
    select: { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'learning.overview' } }] },
    insert: { any: [] },
  },
  // the misconceptions that persist (phase-4 review S3-04, 068_programme_misconceptions.sql): read as the cells are
  {
    table: 'programme_misconceptions',
    select: { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'learning.overview' } }] },
    insert: { any: [] },
  },
  // webhooks (P0-HOOK): the tenant's managers, in their own name; a subscription only stops (the secret is never read:
  // column grants in 011_webhooks.sql); deliveries are planned by the worker, replayed by a manager as new ones due now
  {
    table: 'webhook_subscriptions',
    select: manager('tenant_id'),
    insert: { all: [manager('tenant_id'), { self: 'created_by' }, { is: { column: 'status', value: 'active' } }] },
    update: manager('tenant_id'),
    updateCheck: { all: [manager('tenant_id'), { is: { column: 'status', value: 'disabled' } }] },
  },
  {
    table: 'webhook_deliveries',
    select: manager('tenant_id'),
    insert: { all: [manager('tenant_id'), { is: { column: 'status', value: 'pending' } }, { is: { column: 'replay', value: 'true' } }] },
  },
  // the tenant's feature switches (docs/adr/016: tdev, plan, pedagogy): read by every member, set by its managers in
  // their own name
  {
    table: 'feature_switches',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [manager('tenant_id'), { self: 'set_by' }] },
    update: manager('tenant_id'),
    updateCheck: { all: [manager('tenant_id'), { self: 'set_by' }] },
  },
  // teacher development (docs/adr/062, 063): a person's rehearsals and runs are theirs alone — no manager, no head
  // teacher reads them
  {
    table: 'tdev_rehearsals',
    select: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  {
    table: 'tdev_simulations',
    select: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
    update: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  // reflection with data and the teacher's advisor (docs/adr/099): a teacher's reflections and the advisor's weekly
  // suggestions are theirs alone — no manager, no head teacher, no admin reads them, not even counted
  {
    table: 'tdev_reflections',
    select: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
    update: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  {
    table: 'tdev_advisor_suggestions',
    select: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
    update: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  // the teacher's progress and community (TD1-SIM, docs/adr/100): study entries, progress records (derived, never changed),
  // the progress head and badges are the person's alone — no manager, no head teacher reads them, not even counts
  {
    table: 'tdev_studies',
    select: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  {
    table: 'tdev_progress',
    select: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  {
    table: 'tdev_progress_heads',
    select: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
    update: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  {
    table: 'tdev_badges',
    select: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  // a peer observation: read only by the person observed and the observer (no manager); asked by the observed in their own
  // name, answered once (declined or submitted) by the observer
  {
    table: 'tdev_observations',
    select: { all: [{ any: [{ self: 'person_id' }, { self: 'observer_id' }] }, { member: { tenant: 'tenant_id' } }] },
    insert: {
      all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }, { is: { column: 'status', value: 'requested' } }],
    },
    update: {
      all: [{ self: 'observer_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }, { is: { column: 'status', value: 'requested' } }],
    },
    updateCheck: {
      all: [
        { self: 'observer_id' },
        { member: { tenant: 'tenant_id', roles: TUTORS } },
        { any: [{ is: { column: 'status', value: 'declined' } }, { is: { column: 'status', value: 'submitted' } }] },
      ],
    },
  },
  // practice groups per subject: open to the tenant's teaching staff (who is in which group, nothing of their training);
  // a person joins and leaves only themselves
  {
    table: 'tdev_practice_groups',
    select: { member: { tenant: 'tenant_id', roles: TUTORS } },
    insert: { all: [{ self: 'created_by' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
  },
  {
    table: 'tdev_group_members',
    select: { member: { tenant: 'tenant_id', roles: TUTORS } },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: TUTORS } }] },
    delete: { self: 'person_id' },
  },
  // a school's structure (S1-HIER, docs/adr/075, 076). Every member reads the unit tree, its roles, its calendars and its
  // rooms; a change is a manager's, or allowed by a role given in the unit or a unit above it (unitMay)
  {
    table: 'org_units',
    select: { member: { tenant: 'tenant_id' } },
    insert: {
      all: [
        { self: 'created_by' },
        { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'parent_id', action: 'unit.manage' } }] },
      ],
    },
    // a unit is changed (renamed, moved, archived) by whoever may manage it, and lands only where they may manage too
    update: { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'id', action: 'unit.manage' } }] },
    updateCheck: {
      any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'parent_id', action: 'unit.manage' } }],
    },
  },
  // the closure table: written only by the trigger of 042 (security definer)
  { table: 'org_unit_paths', select: { member: { tenant: 'tenant_id' } }, insert: { any: [] } },
  {
    table: 'role_definitions',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'created_by' }, manager('tenant_id')] },
    update: manager('tenant_id'),
  },
  {
    // a person sees the roles given to them; a manager, and whoever may give roles in the unit, see the unit's
    table: 'unit_roles',
    select: {
      any: [
        { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
        manager('tenant_id'),
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'role.assign' } },
      ],
    },
    insert: {
      all: [
        { self: 'granted_by' },
        { isNull: 'revoked_at' },
        { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'role.assign' } }] },
      ],
    },
    update: {
      all: [
        { isNull: 'revoked_at' },
        { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'role.assign' } }] },
      ],
    },
    updateCheck: {
      all: [
        { self: 'revoked_by' },
        { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'role.assign' } }] },
      ],
    },
  },
  {
    table: 'calendars',
    select: { member: { tenant: 'tenant_id' } },
    insert: {
      all: [
        { self: 'updated_by' },
        { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'calendar.manage' } }] },
      ],
    },
    update: { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'calendar.manage' } }] },
    updateCheck: {
      all: [
        { self: 'updated_by' },
        { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'calendar.manage' } }] },
      ],
    },
  },
  {
    table: 'calendar_periods',
    select: { member: { tenant: 'tenant_id' } },
    insert: { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'calendar.manage' } }] },
    update: { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'calendar.manage' } }] },
    delete: { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'calendar.manage' } }] },
  },
  {
    // branding (docs/adr/076): every member reads it, the tenant's managers set it in their own name
    table: 'branding',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'updated_by' }, manager('tenant_id')] },
    update: manager('tenant_id'),
    updateCheck: { all: [{ self: 'updated_by' }, manager('tenant_id')] },
  },
  {
    table: 'resources',
    select: { member: { tenant: 'tenant_id' } },
    insert: {
      all: [
        { self: 'created_by' },
        { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'resource.manage' } }] },
      ],
    },
  },
  {
    // every member sees when a room is taken; a teacher, staff or manager reserves (or a role in the room's unit allows
    // it); the person who reserved, a manager or whoever keeps the room's unit cancels
    table: 'reservations',
    select: { member: { tenant: 'tenant_id' } },
    insert: {
      all: [
        { self: 'reserved_by' },
        { is: { column: 'status', value: 'active' } },
        {
          any: [
            { member: { tenant: 'tenant_id', roles: ['owner', 'admin', 'teacher', 'staff'] } },
            { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'resource.reserve' } },
          ],
        },
      ],
    },
    update: {
      all: [
        { is: { column: 'status', value: 'active' } },
        {
          any: [
            { all: [{ self: 'reserved_by' }, { member: { tenant: 'tenant_id' } }] },
            manager('tenant_id'),
            { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'resource.manage' } },
          ],
        },
      ],
    },
    updateCheck: { all: [{ is: { column: 'status', value: 'cancelled' } }, { self: 'cancelled_by' }] },
  },
  // the institution's library (S1-LIB, docs/adr/078): its staff (owner, admin, teacher, staff) read the items and their
  // published versions and make items and versions in their own name; a draft or a returned version is its maker's and
  // of those who may approve in the item's unit (library.approve there or above), who decide on what is sent; the
  // workflow and four eyes are the triggers' of 044_school_library.sql. Learners and guardians never see the library
  {
    table: 'library_items',
    select: { member: { tenant: 'tenant_id', roles: STAFF } },
    insert: { all: [{ self: 'created_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
    update: {
      any: [
        { all: [{ self: 'created_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
        manager('tenant_id'),
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'library.approve' } },
      ],
    },
  },
  {
    table: 'library_versions',
    select: {
      any: [
        {
          all: [
            { member: { tenant: 'tenant_id', roles: STAFF } },
            { any: [{ is: { column: 'status', value: 'published' } }, { is: { column: 'status', value: 'superseded' } }] },
          ],
        },
        { all: [{ self: 'made_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
        manager('tenant_id'),
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'library.approve' } },
      ],
    },
    insert: {
      all: [{ self: 'made_by' }, { is: { column: 'status', value: 'draft' } }, { member: { tenant: 'tenant_id', roles: STAFF } }],
    },
    update: {
      any: [
        { all: [{ self: 'made_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
        manager('tenant_id'),
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'library.approve' } },
      ],
    },
  },
  {
    // a course copy: seen by who made it, the target class's teachers and the managers; made in one's own name by a
    // teacher of the target class or a manager
    table: 'course_copies',
    select: {
      any: [
        { all: [{ self: 'copied_by' }, { member: { tenant: 'tenant_id' } }] },
        { inClass: { tenant: 'tenant_id', class: 'to_class_id', teacher: true } },
        manager('tenant_id'),
      ],
    },
    insert: {
      all: [
        { self: 'copied_by' },
        { any: [manager('tenant_id'), { inClass: { tenant: 'tenant_id', class: 'to_class_id', teacher: true } }] },
      ],
    },
  },
  {
    // a class's co-teachers and assistants: seen by the class's members and the managers; added by its teachers, a
    // manager, or a role in the class's unit that allows class.staff
    table: 'class_staff',
    select: {
      any: [
        { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
        { inClass: { tenant: 'tenant_id', class: 'class_id' } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: {
      all: [
        { self: 'added_by' },
        {
          any: [
            { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
            manager('tenant_id'),
            { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'class.staff' } },
          ],
        },
      ],
    },
  }, // a class at work (S1-CLS, docs/adr/081): its teachers and the tenant's managers run its groups, links, live lessons and
  // attendance; its members read what is theirs; whoever oversees the class (unit roles that allow learner.view) reads
  {
    // a learner reads the group they are in; the class's teachers form, change and dissolve its groups
    table: 'class_groups',
    select: {
      any: [
        { all: [{ listsSelf: 'members' }, { inClass: { tenant: 'tenant_id', class: 'class_id' } }] },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: {
      all: [
        { self: 'formed_by' },
        { self: 'updated_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    updateCheck: {
      all: [
        { self: 'updated_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
  },
  {
    // a class's video links: its members see them; its teachers add and remove them
    table: 'class_video_links',
    select: {
      any: [
        { inClass: { tenant: 'tenant_id', class: 'class_id' } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: {
      all: [
        { self: 'added_by' },
        { is: { column: 'status', value: 'active' } },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    updateCheck: {
      all: [
        { is: { column: 'status', value: 'removed' } },
        { self: 'removed_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
  },
  {
    // a live session, its questions: its class's members see them; its teachers start, ask and end
    table: 'live_sessions',
    select: {
      any: [
        { inClass: { tenant: 'tenant_id', class: 'class_id' } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: {
      all: [
        { self: 'started_by' },
        { is: { column: 'status', value: 'open' } },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    updateCheck: {
      all: [{ self: 'ended_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
  },
  {
    table: 'live_questions',
    select: {
      any: [
        { inClass: { tenant: 'tenant_id', class: 'class_id' } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: {
      all: [{ self: 'asked_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
  },
  {
    // a device that joined: the learner joins themselves; the class's members see who is in the room (every device shows
    // how many joined: one shared state), the API shows a learner only the count
    table: 'live_participants',
    select: {
      any: [
        { inClass: { tenant: 'tenant_id', class: 'class_id' } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: { all: [{ self: 'learner_id' }, { inClass: { tenant: 'tenant_id', class: 'class_id' } }] },
  },
  {
    // an answer: the learner's own (changed while the question is open); the teachers read them all
    table: 'live_answers',
    select: {
      any: [
        { self: 'learner_id' },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: { all: [{ self: 'learner_id' }, { inClass: { tenant: 'tenant_id', class: 'class_id' } }] },
    update: { all: [{ self: 'learner_id' }, { inClass: { tenant: 'tenant_id', class: 'class_id' } }] },
  },
  {
    // a lesson's attendance sheet: the class's members see the lessons; its teachers open them and their check-in
    table: 'attendance_lessons',
    select: {
      any: [
        { inClass: { tenant: 'tenant_id', class: 'class_id' } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: {
      all: [{ self: 'opened_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
  },
  {
    // a mark: the learner and their guardian read it; the teachers mark; a learner's own QR check-in marks them
    table: 'attendance_records',
    select: {
      any: [
        { all: [{ self: 'learner_id' }, { member: { tenant: 'tenant_id' } }] },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: {
      any: [
        {
          all: [
            { self: 'marked_by' },
            { is: { column: 'source', value: 'teacher' } },
            { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
          ],
        },
        {
          all: [
            { self: 'marked_by' },
            { self: 'learner_id' },
            { is: { column: 'source', value: 'qr' } },
            { learnsIn: { tenant: 'tenant_id', class: 'class_id' } },
          ],
        },
      ],
    },
    update: {
      any: [
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
        { all: [{ self: 'learner_id' }, { learnsIn: { tenant: 'tenant_id', class: 'class_id' } }] },
      ],
    },
    updateCheck: {
      any: [
        {
          all: [
            { self: 'marked_by' },
            { is: { column: 'source', value: 'teacher' } },
            { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
          ],
        },
        {
          all: [
            { self: 'marked_by' },
            { self: 'learner_id' },
            { is: { column: 'source', value: 'qr' } },
            { learnsIn: { tenant: 'tenant_id', class: 'class_id' } },
          ],
        },
      ],
    },
  },
  {
    // an excuse: the learner, their guardian and the class's teachers read it; a guardian gives it, or the school for them
    table: 'absence_excuses',
    select: {
      any: [
        { all: [{ self: 'learner_id' }, { member: { tenant: 'tenant_id' } }] },
        { all: [{ self: 'given_by' }, { member: { tenant: 'tenant_id' } }] },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
      ],
    },
    insert: {
      all: [
        { self: 'given_by' },
        {
          any: [
            { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
            { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
            manager('tenant_id'),
          ],
        },
      ],
    },
  },
  // enrolment, applications and the student record (S1-ENR, docs/adr/077). Sealed values only: the API opens a part for
  // the people it is for. The office (managers and staff) and a role in the unit that allows enrolment.manage keep
  // intakes, applications, the lifecycle, the details and the guardians; a role that allows record.support keeps the
  // accommodations and the individual plan, which the learner's teachers read (the plan only when it is shared with them)
  {
    // every member sees an intake; anyone signed in an open one (families apply to it)
    table: 'intakes',
    select: { any: [{ member: { tenant: 'tenant_id' } }, { is: { column: 'open', value: 'true' } }] },
    insert: {
      all: [
        { self: 'updated_by' },
        { any: [registrar('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } }] },
      ],
    },
    update: { any: [registrar('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } }] },
    updateCheck: {
      all: [
        { self: 'updated_by' },
        { any: [registrar('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } }] },
      ],
    },
  },
  {
    // the family sees its own applications; made only through inst.submit_application (the family is no member yet)
    table: 'applications',
    select: {
      any: [
        { self: 'applicant_id' },
        registrar('tenant_id'),
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } },
      ],
    },
    insert: { any: [] },
    update: { any: [registrar('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } }] },
    updateCheck: {
      all: [
        { self: 'updated_by' },
        { any: [registrar('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } }] },
      ],
    },
  },
  {
    // the history: the learner, their guardians, the office and a role in the unit the enrolment counted in
    table: 'enrolment_changes',
    select: {
      any: [
        { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } },
        registrar('tenant_id'),
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } },
      ],
    },
    insert: {
      all: [
        { self: 'changed_by' },
        { any: [registrar('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } }] },
      ],
    },
  },
  {
    // the details: the learner, their guardians, the office and a role in the learner's unit
    table: 'student_records',
    select: {
      any: [
        { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } },
        registrar('tenant_id'),
        { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'enrolment.manage' } },
      ],
    },
    insert: {
      all: [
        { self: 'updated_by' },
        { any: [registrar('tenant_id'), { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'enrolment.manage' } }] },
      ],
    },
    update: { any: [registrar('tenant_id'), { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'enrolment.manage' } }] },
    updateCheck: {
      all: [
        { self: 'updated_by' },
        { any: [registrar('tenant_id'), { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'enrolment.manage' } }] },
      ],
    },
  },
  {
    // accommodations: the learner, their guardians, the managers, a role allowing record.support, and their teachers
    // (who apply them)
    table: 'accommodations',
    select: {
      any: [
        { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } },
        { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'record.support', teachers: true } },
      ],
    },
    insert: { all: [{ self: 'updated_by' }, { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'record.support' } }] },
    update: { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'record.support' } },
    updateCheck: { all: [{ self: 'updated_by' }, { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'record.support' } }] },
  },
  {
    // the individual plan: as accommodations, but the teachers only when it is shared with them
    table: 'individual_plans',
    select: {
      any: [
        { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } },
        { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'record.support' } },
        {
          all: [
            { is: { column: 'audience', value: 'teachers' } },
            { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'record.support', teachers: true } },
          ],
        },
      ],
    },
    insert: { all: [{ self: 'updated_by' }, { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'record.support' } }] },
    update: { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'record.support' } },
    updateCheck: { all: [{ self: 'updated_by' }, { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'record.support' } }] },
  },
  {
    // guardians: the learner, the guardian themselves, the office and a role in the learner's unit
    table: 'guardian_links',
    select: {
      any: [
        { all: [{ self: 'learner_id' }, { member: { tenant: 'tenant_id' } }] },
        { all: [{ self: 'guardian_id' }, { member: { tenant: 'tenant_id' } }] },
        registrar('tenant_id'),
        { learnerMay: { tenant: 'tenant_id', person: 'learner_id', action: 'enrolment.manage' } },
      ],
    },
    insert: {
      all: [
        { self: 'linked_by' },
        { any: [registrar('tenant_id'), { learnerMay: { tenant: 'tenant_id', person: 'learner_id', action: 'enrolment.manage' } }] },
      ],
    },
    update: { any: [registrar('tenant_id'), { learnerMay: { tenant: 'tenant_id', person: 'learner_id', action: 'enrolment.manage' } }] },
    updateCheck: {
      all: [
        { self: 'linked_by' },
        { any: [registrar('tenant_id'), { learnerMay: { tenant: 'tenant_id', person: 'learner_id', action: 'enrolment.manage' } }] },
      ],
    },
  },
  // single sign-on and children's sign-in (S1-SSO, docs/adr/079): a tenant's managers keep its connections, their
  // verified domains and SCIM tokens; a class's teachers and the managers keep its sign-in page and its children's cards
  // (a sign-in itself runs in inst.child_sign_in, security definer)
  {
    table: 'sso_connections',
    select: manager('tenant_id'),
    insert: { all: [manager('tenant_id'), { self: 'updated_by' }] },
    update: manager('tenant_id'),
    updateCheck: { all: [manager('tenant_id'), { self: 'updated_by' }] },
  },
  { table: 'sso_domains', select: manager('tenant_id'), insert: manager('tenant_id'), delete: manager('tenant_id') },
  {
    table: 'scim_tokens',
    select: manager('tenant_id'),
    insert: { all: [manager('tenant_id'), { self: 'created_by' }] },
    update: manager('tenant_id'),
  },
  {
    table: 'class_sign_ins',
    select: { any: [manager('tenant_id'), { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }] },
    insert: {
      all: [
        { self: 'created_by' },
        { any: [manager('tenant_id'), { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }] },
      ],
    },
  },
  {
    table: 'child_credentials',
    select: { any: [manager('tenant_id'), { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }] },
    insert: {
      all: [{ self: 'issued_by' }, { any: [manager('tenant_id'), { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }] }],
    },
    update: { any: [manager('tenant_id'), { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }] },
    updateCheck: {
      all: [{ self: 'issued_by' }, { any: [manager('tenant_id'), { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }] }],
    },
  },
  // roster sources, their runs and changes, and the ExternalIdMap: the tenant's managers alone (S1-SSO)
  {
    table: 'roster_sources',
    select: manager('tenant_id'),
    insert: { all: [manager('tenant_id'), { self: 'connected_by' }] },
    update: manager('tenant_id'),
  },
  {
    table: 'roster_runs',
    select: manager('tenant_id'),
    insert: { all: [manager('tenant_id'), { self: 'created_by' }] },
    update: manager('tenant_id'),
  },
  { table: 'roster_changes', select: manager('tenant_id'), insert: manager('tenant_id'), delete: manager('tenant_id') },
  { table: 'external_ids', select: manager('tenant_id'), insert: manager('tenant_id'), update: manager('tenant_id') },
  // a class's schedule (D1-SYL, docs/adr/080): its members read its syllabus, its publication schedule and its timetable;
  // its teachers and the tenant's managers change them, in their own name. Every member sees when a meeting is held (as
  // when a room is taken: 042's reservations); a class's teachers and the managers add and cancel its meetings
  {
    table: 'class_syllabi',
    select: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id' } }, manager('tenant_id')] },
    insert: {
      all: [
        { self: 'updated_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    updateCheck: {
      all: [
        { self: 'updated_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
  },
  {
    table: 'content_releases',
    select: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id' } }, manager('tenant_id')] },
    insert: {
      all: [
        { self: 'scheduled_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    updateCheck: {
      all: [
        { self: 'scheduled_by' },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    delete: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
  },
  {
    table: 'timetables',
    select: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id' } }, manager('tenant_id')] },
    insert: {
      all: [{ self: 'set_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
    update: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
    updateCheck: {
      all: [{ self: 'set_by' }, { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] }],
    },
  },
  {
    table: 'meetings',
    select: { member: { tenant: 'tenant_id' } },
    insert: {
      all: [
        { is: { column: 'status', value: 'active' } },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    update: {
      all: [
        { is: { column: 'status', value: 'active' } },
        { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } }, manager('tenant_id')] },
      ],
    },
    updateCheck: { all: [{ is: { column: 'status', value: 'cancelled' } }, { self: 'cancelled_by' }] },
  },
  // a school's announcements (TH1-COMM, docs/adr/082): read by whoever made one, the managers, whoever may announce in
  // its unit (inherited down the tree), its class's teachers and the people it reached; made and changed in one's own
  // name by one of those who may announce there. A school-wide one in a tenant with units names the root unit.
  {
    table: 'announcements',
    select: {
      any: [
        { self: 'created_by' },
        manager('tenant_id'),
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'announcement.publish' } },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
        { announcedTo: { tenant: 'tenant_id', announcement: 'id' } },
      ],
    },
    insert: {
      all: [
        { self: 'created_by' },
        { self: 'updated_by' },
        { member: { tenant: 'tenant_id' } },
        {
          any: [
            manager('tenant_id'),
            { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'announcement.publish' } },
            { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
          ],
        },
      ],
    },
    update: {
      any: [
        { self: 'created_by' },
        manager('tenant_id'),
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'announcement.publish' } },
        { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
      ],
    },
    updateCheck: {
      all: [
        { self: 'updated_by' },
        { member: { tenant: 'tenant_id' } },
        {
          any: [
            { self: 'created_by' },
            manager('tenant_id'),
            { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'announcement.publish' } },
            { inClass: { tenant: 'tenant_id', class: 'class_id', teacher: true } },
          ],
        },
      ],
    },
  },
  // who an announcement reached (kept when it goes): each reads their own, the one who sent it and the managers all;
  // written by whoever sends it, of an announcement they may send
  {
    table: 'announcement_recipients',
    select: { any: [{ self: 'person_id' }, { self: 'published_by' }, manager('tenant_id')] },
    insert: {
      all: [
        { self: 'published_by' },
        { member: { tenant: 'tenant_id' } },
        { sendsAnnouncement: { tenant: 'tenant_id', announcement: 'announcement_id' } },
      ],
    },
  },
  // conversations (docs/adr/082, docs/SOCIAL.md): one per pair; read by its two people and, between staff and a learner
  // under 18, by that learner's guardians who did not opt out; started by one of the two, in their own name
  {
    table: 'conversations',
    select: {
      any: [{ self: 'party_a' }, { self: 'party_b' }, { inConversation: { tenant: 'tenant_id', conversation: 'id' } }],
    },
    insert: {
      all: [{ self: 'created_by' }, { member: { tenant: 'tenant_id' } }, { any: [{ self: 'party_a' }, { self: 'party_b' }] }],
    },
    update: { all: [{ member: { tenant: 'tenant_id' } }, { any: [{ self: 'party_a' }, { self: 'party_b' }] }] },
  },
  // its messages: read as the conversation is; written only by its two people, in their own name; never changed
  {
    table: 'conversation_messages',
    select: { inConversation: { tenant: 'tenant_id', conversation: 'conversation_id' } },
    insert: {
      all: [
        { self: 'author_id' },
        { member: { tenant: 'tenant_id' } },
        { inConversation: { tenant: 'tenant_id', conversation: 'conversation_id', party: true } },
      ],
    },
  },
  // how far each reader has read: their own mark, of a conversation they read
  {
    table: 'conversation_reads',
    select: { self: 'person_id' },
    insert: { all: [{ self: 'person_id' }, { inConversation: { tenant: 'tenant_id', conversation: 'conversation_id' } }] },
    update: { self: 'person_id' },
    updateCheck: { all: [{ self: 'person_id' }, { inConversation: { tenant: 'tenant_id', conversation: 'conversation_id' } }] },
  },
  // the school's rules for conversations: every member reads them (the screens show the rule in force), a manager sets them
  {
    table: 'messaging_rules',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [manager('tenant_id'), { self: 'updated_by' }] },
    update: manager('tenant_id'),
    updateCheck: { all: [manager('tenant_id'), { self: 'updated_by' }] },
  },
  // a guardian's rules for a ward: theirs to set while they are its guardian; the ward and the managers read them too
  {
    table: 'guardian_messaging_rules',
    select: {
      any: [{ all: [{ member: { tenant: 'tenant_id' } }, { any: [{ self: 'guardian_id' }, { self: 'ward_id' }] }] }, manager('tenant_id')],
    },
    insert: { all: [{ self: 'guardian_id' }, { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'ward_id' } }] },
    update: { self: 'guardian_id' },
    updateCheck: { all: [{ self: 'guardian_id' }, { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'ward_id' } }] },
  }, // the homework load (S1-ASG, docs/adr/086): every member reads the limits; the school's are a manager's, a unit's own
  // are set by whoever may manage the unit (the trigger of 050_workload.sql refuses a limit above one higher up)
  {
    table: 'load_limits',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'set_by' }, loadLimitWriter] },
    update: loadLimitWriter,
    updateCheck: { all: [{ self: 'set_by' }, loadLimitWriter] },
    delete: loadLimitWriter,
  },
  // work published over a limit: its class's teachers acknowledged it; they, the managers and the class's overseers read it
  {
    table: 'load_overrides',
    select: { any: [classTeacher, manager('tenant_id'), { oversees: { tenant: 'tenant_id', class: 'class_id' } }] },
    insert: { all: [{ self: 'published_by' }, { any: [classTeacher, manager('tenant_id')] }] },
  },
  // an oral check of authenticity: the class's teachers and the managers keep it (the class's overseers read it); the
  // learner reads their own once the talk is scheduled (the API shows them its time only); flagged, it is staff's alone
  {
    table: 'oral_checks',
    select: {
      any: [
        classTeacher,
        manager('tenant_id'),
        { oversees: { tenant: 'tenant_id', class: 'class_id' } },
        {
          all: [
            { self: 'learner_id' },
            { member: { tenant: 'tenant_id' } },
            { any: [{ is: { column: 'state', value: 'scheduled' } }, { is: { column: 'state', value: 'done' } }] },
          ],
        },
      ],
    },
    insert: {
      all: [{ self: 'requested_by' }, { is: { column: 'state', value: 'flagged' } }, { any: [classTeacher, manager('tenant_id')] }],
    },
    update: { any: [classTeacher, manager('tenant_id')] },
  },
  // a person's calendar feed (docs/adr/085): their own alone, as an active member of the tenant; never deleted by a person
  // (disconnecting revokes it); a calendar app reads it only through inst.calendar_feed_use (security definer)
  {
    table: 'calendar_feeds',
    select: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
    update: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id' } }] },
  }, // a school's exams (S1-ASM, docs/adr/087). The item bank is the staff's: learners never read an item; a member of staff
  // adds items and versions in their own name, and changes an item they made (a manager, or a role allowing learner.assess
  // in its unit, any of the unit's). A version is never changed.
  {
    table: 'exam_items',
    select: { member: { tenant: 'tenant_id', roles: STAFF } },
    insert: { all: [{ self: 'created_by' }, { self: 'updated_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
    update: {
      any: [
        { all: [{ self: 'created_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
        manager('tenant_id'),
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'learner.assess' } },
      ],
    },
    updateCheck: { all: [{ self: 'updated_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
  },
  {
    table: 'exam_item_versions',
    select: { member: { tenant: 'tenant_id', roles: STAFF } },
    insert: { all: [{ self: 'made_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
  },
  // an exam's header (its title, kind, day, rooms) is read by the tenant's members, like a room's bookings; its staff — a
  // teacher of its class, a role allowing learner.assess in its unit or above, the managers — make and change it in
  // their own name
  {
    table: 'exams',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'created_by' }, { self: 'updated_by' }, examStaff()] },
    update: examStaff(),
    updateCheck: { all: [{ self: 'updated_by' }, examStaff()] },
  },
  // what makes it (blueprint, delivery, rubric, seed) and its variants: its staff alone
  {
    table: 'exam_plans',
    select: examStaff(),
    insert: { all: [{ self: 'updated_by' }, examStaff()] },
    update: examStaff(),
    updateCheck: { all: [{ self: 'updated_by' }, examStaff()] },
  },
  {
    table: 'exam_variants',
    select: examStaff(),
    insert: { all: [{ self: 'generated_by' }, examStaff()] },
    delete: examStaff(),
  },
  // a sitting and the marks of a sheet: the learner, their guardians and the exam's staff (a sitting of a unit's exam
  // names the learner's class, so its teachers see their learners)
  {
    table: 'exam_sittings',
    select: {
      any: [
        { all: [{ self: 'learner_id' }, { member: { tenant: 'tenant_id' } }] },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
        examStaff(),
      ],
    },
    insert: { all: [{ self: 'updated_by' }, examStaff()] },
    update: examStaff(),
    updateCheck: { all: [{ self: 'updated_by' }, examStaff()] },
  },
  {
    table: 'exam_marks',
    select: {
      any: [
        { all: [{ self: 'learner_id' }, { member: { tenant: 'tenant_id' } }] },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
        examStaff(),
      ],
    },
    insert: { all: [{ self: 'marked_by' }, examStaff()] },
    update: examStaff(),
    updateCheck: { all: [{ self: 'marked_by' }, examStaff()] },
  },
  // marking an exam (S1-MARK, docs/adr/089). The setup: its staff keep it; its markers read it
  {
    table: 'exam_marking',
    select: { any: [examStaff(), examMarker()] },
    insert: { all: [{ self: 'updated_by' }, examStaff()] },
    update: examStaff(),
    updateCheck: { all: [{ self: 'updated_by' }, examStaff()] },
  },
  // a script joins an anonymous code to its learner: the exam's staff alone (never a marker as such), and the learner and
  // their guardians once a person released it
  {
    table: 'exam_scripts',
    select: {
      any: [
        examStaff(),
        { all: [{ self: 'learner_id' }, { member: { tenant: 'tenant_id' } }, { is: { column: 'status', value: 'released' } }] },
        {
          all: [
            { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
            { is: { column: 'status', value: 'released' } },
          ],
        },
      ],
    },
    insert: { all: [{ self: 'updated_by' }, examStaff()] },
    update: examStaff(),
    updateCheck: { all: [{ self: 'updated_by' }, examStaff()] },
  },
  // a response names a code, never a learner: the exam's staff record it; the markers it is given read it
  {
    table: 'exam_responses',
    select: { any: [examStaff(), examMarker()] },
    insert: { all: [{ self: 'recorded_by' }, examStaff()] },
    update: examStaff(),
    updateCheck: { all: [{ self: 'recorded_by' }, examStaff()] },
  },
  // a score is never changed: given in one's own name by the exam's staff or a marker of the response (053's trigger
  // checks the markers named are the response's); read by the staff, whoever gave it and the response's markers (the
  // second marker's independence is the application's: a marker's queue never shows another's mark while one is due)
  {
    table: 'exam_scores',
    select: { any: [examStaff(), { self: 'marked_by' }, examMarker()] },
    insert: { all: [{ self: 'marked_by' }, { any: [examStaff(), examMarker()] }] },
  },
  // an appeal: filed in one's own name by the learner or a guardian of theirs; read by them, the exam's staff and its
  // reviewer; moved on by the staff or the reviewer
  {
    table: 'exam_appeals',
    select: {
      any: [
        { all: [{ self: 'learner_id' }, { member: { tenant: 'tenant_id' } }] },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
        examStaff(),
        { self: 'reviewer_id' },
      ],
    },
    insert: {
      all: [
        { self: 'filed_by' },
        {
          any: [
            { all: [{ self: 'learner_id' }, { member: { tenant: 'tenant_id' } }] },
            { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
          ],
        },
      ],
    },
    update: { any: [examStaff(), { self: 'reviewer_id' }] },
    updateCheck: { all: [{ self: 'updated_by' }, { any: [examStaff(), { self: 'reviewer_id' }] }] },
  },
  // the item analyses: the exam's staff; the flags they raise on items' versions: the tenant's staff, as the bank is
  {
    table: 'exam_item_analyses',
    select: examStaff(),
    insert: { all: [{ self: 'computed_by' }, examStaff()] },
  },
  {
    table: 'exam_item_flags',
    select: { member: { tenant: 'tenant_id', roles: STAFF } },
    insert: { all: [{ self: 'raised_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
    update: { member: { tenant: 'tenant_id', roles: STAFF } },
  },
  // the diagnosis after the score is final (LX-EXAM, docs/adr/090): the map is the exam's staff's; a learner's diagnosis
  // is a draft only its staff read, until a person approves it — then the learner and their guardians read it too
  {
    table: 'exam_diagnosis_maps',
    select: examStaff(),
    insert: { all: [{ self: 'updated_by' }, examStaff()] },
    update: examStaff(),
    updateCheck: { all: [{ self: 'updated_by' }, examStaff()] },
  },
  {
    table: 'exam_diagnoses',
    select: {
      any: [
        { all: [{ self: 'learner_id' }, { member: { tenant: 'tenant_id' } }, { is: { column: 'status', value: 'approved' } }] },
        {
          all: [
            { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
            { is: { column: 'status', value: 'approved' } },
          ],
        },
        examStaff(),
      ],
    },
    insert: { all: [{ self: 'updated_by' }, { self: 'computed_by' }, examStaff()] },
    update: examStaff(),
    updateCheck: { all: [{ self: 'updated_by' }, examStaff()] },
  },
  // office hours (S1-OFF, docs/adr/088): every member reads a person's (to book); a member of the staff keeps their own
  {
    table: 'office_hours',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'staff_id' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
    update: { all: [{ self: 'staff_id' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
  },
  // their bookings: read by the staff member, the attendee, whoever booked, the managers and, for a learner under 18, the
  // guardians who did not opt out of reading the ward's conversations; made in one's own name for oneself or a ward;
  // cancelled (never otherwise changed) by the staff member, the attendee, whoever booked or a guardian of the attendee
  {
    table: 'office_bookings',
    select: {
      any: [
        { self: 'staff_id' },
        { self: 'attendee_id' },
        { self: 'booked_by' },
        manager('tenant_id'),
        { guardianSees: { tenant: 'tenant_id', ward: 'minor_id' } },
      ],
    },
    insert: {
      all: [
        { self: 'booked_by' },
        { is: { column: 'status', value: 'confirmed' } },
        { member: { tenant: 'tenant_id' } },
        { any: [{ self: 'attendee_id' }, { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'attendee_id' } }] },
      ],
    },
    update: {
      all: [
        { is: { column: 'status', value: 'confirmed' } },
        { member: { tenant: 'tenant_id' } },
        {
          any: [
            { self: 'staff_id' },
            { self: 'attendee_id' },
            { self: 'booked_by' },
            { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'attendee_id' } },
          ],
        },
      ],
    },
    updateCheck: { all: [{ is: { column: 'status', value: 'cancelled' } }, { self: 'cancelled_by' }] },
  },
  // a profile's settings: the person's alone (a member of the staff)
  {
    table: 'staff_profiles',
    select: { self: 'person_id' },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
    update: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
  },
  // its published parts: the school (staff and learners) reads every one; the families (guardians) those for families
  // or public; anyone with the link the public ones (inst.office_public_profile); replaced whole by the person
  {
    table: 'staff_profile_parts',
    select: {
      any: [
        { self: 'person_id' },
        { member: { tenant: 'tenant_id', roles: ['owner', 'admin', 'staff', 'teacher', 'learner'] } },
        {
          all: [
            { member: { tenant: 'tenant_id' } },
            { any: [{ is: { column: 'level', value: 'families' } }, { is: { column: 'level', value: 'public' } }] },
          ],
        },
      ],
    },
    insert: { all: [{ self: 'person_id' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
    delete: { self: 'person_id' },
  },
  // S1-GRD (docs/adr/091): the school's grade rules — read by its staff; the school's set by a manager, a unit's by whoever
  // may manage the unit
  {
    table: 'grade_rules',
    select: { member: { tenant: 'tenant_id', roles: STAFF } },
    insert: { all: [{ self: 'set_by' }, gradeRulesWriter] },
    update: gradeRulesWriter,
    updateCheck: { all: [{ self: 'set_by' }, gradeRulesWriter] },
  },
  // the reviews of early warnings: the class's teachers, its overseers and the managers, never the learner or a family;
  // never changed
  {
    table: 'warning_reviews',
    select: classStaff,
    insert: { all: [{ self: 'reviewed_by' }, classStaff] },
  },
  // progress reports: the class's teachers and the managers write them; they and the class's overseers read them; once
  // sent, the learner and the guardians it went to read it (a sent one never changes: 055's trigger)
  {
    table: 'progress_reports',
    select: {
      any: [
        classStaff,
        { all: [{ is: { column: 'status', value: 'sent' } }, { self: 'learner_id' }] },
        { all: [{ is: { column: 'status', value: 'sent' } }, { listsSelf: 'recipients' }] },
      ],
    },
    insert: { all: [{ self: 'created_by' }, { any: [classTeacher, manager('tenant_id')] }] },
    update: { any: [classTeacher, manager('tenant_id')] },
    updateCheck: { all: [{ self: 'updated_by' }, { any: [classTeacher, manager('tenant_id')] }] },
  },
  // normalisation runs: the tenant's staff read them (methods and group statistics, no learner); a member of the staff
  // records one in their name and reverts it in theirs (the API decides who may normalise: the school's grade rules)
  {
    table: 'normalisation_runs',
    select: { member: { tenant: 'tenant_id', roles: STAFF } },
    insert: { all: [{ self: 'applied_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
    update: { all: [{ is: { column: 'status', value: 'active' } }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
    updateCheck: { all: [{ is: { column: 'status', value: 'reverted' } }, { self: 'reverted_by' }] },
  },
  // the adjusted marks, read as the grade entries are; written with their run, only reverted after
  {
    table: 'normalised_marks',
    select: {
      any: [{ self: 'learner_id' }, { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } }, classStaff],
    },
    insert: { all: [{ self: 'applied_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
    update: { all: [{ is: { column: 'status', value: 'active' } }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
    updateCheck: { is: { column: 'status', value: 'reverted' } },
  },
  // a learner's portfolio: theirs to keep; a piece shown to the school is read by whoever may see the learner, one shown to
  // the family by their guardians too
  {
    table: 'portfolio_pieces',
    select: {
      any: [
        { self: 'learner_id' },
        {
          all: [
            { any: [{ is: { column: 'visibility', value: 'school' } }, { is: { column: 'visibility', value: 'family' } }] },
            seesLearner,
          ],
        },
        {
          all: [
            { is: { column: 'visibility', value: 'family' } },
            { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'learner_id' } },
          ],
        },
      ],
    },
    insert: { all: [{ self: 'learner_id' }, { member: { tenant: 'tenant_id' } }] },
    update: { self: 'learner_id' },
    delete: { self: 'learner_id' },
  },
  // the staff's comments on the pieces: written by whoever may see the learner, read by them and the learner
  {
    table: 'portfolio_comments',
    select: { any: [{ self: 'learner_id' }, { self: 'author_id' }, seesLearner] },
    insert: { all: [{ self: 'author_id' }, seesLearner] },
  },
  // LTI 1.3 Advantage (U1-LTI, docs/adr/092): a tenant's managers keep its learning platforms, their deployments and the
  // links (a launch acts for the manager who registered its platform); a person reads their own link and launch (and marks
  // their deep-linking request answered); a class's teachers read its course link and line items, make a line item and
  // queue its scores in their own name; the worker sends the scores (inst.lti_score_claim, inst.lti_score_finish)
  {
    table: 'lti_platforms',
    // the staff read a platform (its addresses, never a secret): a class's teachers read its course's roster through it
    select: { member: { tenant: 'tenant_id', roles: STAFF } },
    // an owner alone registers or changes one: its launches sign people in (phase-5 review S1-13)
    insert: { all: [{ member: { tenant: 'tenant_id', roles: ['owner'] } }, { self: 'registered_by' }] },
    update: { member: { tenant: 'tenant_id', roles: ['owner'] } },
    updateCheck: { all: [{ member: { tenant: 'tenant_id', roles: ['owner'] } }, { self: 'registered_by' }] },
  },
  {
    table: 'lti_deployments',
    select: manager('tenant_id'),
    insert: { member: { tenant: 'tenant_id', roles: ['owner'] } },
    delete: { member: { tenant: 'tenant_id', roles: ['owner'] } },
  },
  {
    table: 'lti_users',
    // a person their own; a teacher of a class the learner is in now (their grades go to the platform under it)
    select: {
      any: [
        manager('tenant_id'),
        { self: 'person_id' },
        { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'learner.view', teachers: true } },
      ],
    },
    insert: manager('tenant_id'),
    update: manager('tenant_id'),
  },
  {
    table: 'lti_contexts',
    select: { any: [manager('tenant_id'), classTeacher] },
    insert: manager('tenant_id'),
    update: manager('tenant_id'),
  },
  {
    table: 'lti_line_items',
    select: { any: [manager('tenant_id'), classTeacher] },
    insert: { any: [manager('tenant_id'), classTeacher] },
    update: { any: [manager('tenant_id'), classTeacher] },
  },
  // a launch: its person reads it and marks it answered; only a manager (the platform's registrar) takes it — its facts
  // never change and the person sets only answered_at (056's column grants and trigger, phase-5 review S1-18)
  {
    table: 'lti_launches',
    select: { any: [manager('tenant_id'), { self: 'person_id' }] },
    insert: manager('tenant_id'),
    update: { any: [manager('tenant_id'), { self: 'person_id' }] },
    delete: manager('tenant_id'),
  },
  {
    table: 'lti_scores',
    select: { any: [manager('tenant_id'), classTeacher] },
    insert: { all: [{ any: [manager('tenant_id'), classTeacher] }, { self: 'requested_by' }] },
  },
  // ── programmes, courses and course registration (U1-PROG, docs/adr/093) ───────────────────────────────────────────
  // the catalogue and the programmes: every member reads them; the office, or whoever may manage enrolments in the unit
  // that keeps one, writes it
  {
    table: 'courses',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'updated_by' }, registrarOrUnit] },
    update: registrarOrUnit,
    updateCheck: { all: [{ self: 'updated_by' }, registrarOrUnit] },
  },
  {
    table: 'programmes',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'updated_by' }, registrarOrUnit] },
    update: registrarOrUnit,
    updateCheck: { all: [{ self: 'updated_by' }, registrarOrUnit] },
  },
  // who is admitted to a programme: the learner, their guardians, whoever may see the learner (a unit role above one of
  // their enrolments, a teacher of theirs now), the office; admitted by the office or a role in the programme's unit
  {
    table: 'programme_members',
    select: {
      any: [
        { self: 'person_id' },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } },
        registrar('tenant_id'),
        { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'enrolment.manage' } },
        { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'learner.view', teachers: true } },
      ],
    },
    insert: { all: [{ self: 'admitted_by' }, registrarOrUnit] },
    update: registrarOrUnit,
  },
  // a class offered as a section of a course: every member reads it; the office or a role in the class's unit offers it
  {
    table: 'course_sections',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'offered_by' }, registrarOrUnit] },
    update: registrarOrUnit,
    updateCheck: { all: [{ self: 'offered_by' }, registrarOrUnit] },
  },
  // the settings of registration (the window, the capacity policy, overbooking): read by every member, set by the office
  {
    table: 'registration_settings',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'set_by' }, registrar('tenant_id')] },
    update: registrar('tenant_id'),
    updateCheck: { all: [{ self: 'set_by' }, registrar('tenant_id')] },
  },
  // ── graduation rules, what-if and transcripts (U1-GRAD, docs/adr/101, 102) ──────────────────────────────────────────
  // a programme's rule and its draft: every member reads them (they are the programme's regulations); the office, or
  // whoever may manage enrolments in the programme's unit, writes them
  {
    table: 'grad_rules',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'updated_by' }, registrarOrUnit] },
    update: registrarOrUnit,
    updateCheck: { all: [{ self: 'updated_by' }, registrarOrUnit] },
  },
  // a published version: read by every member, published by the same people, never changed or deleted
  {
    table: 'grad_rule_versions',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'published_by' }, registrarOrUnit] },
  },
  // a learner's what-if scenarios: the learner, whoever may see them (an adviser, a teacher of theirs now, a unit role),
  // the office; their guardians read them
  {
    table: 'what_if_scenarios',
    select: {
      any: [
        { self: 'person_id' },
        { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } },
        registrar('tenant_id'),
        { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'learner.view', teachers: true } },
      ],
    },
    insert: {
      all: [
        { self: 'updated_by' },
        {
          any: [
            { self: 'person_id' },
            registrar('tenant_id'),
            { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'learner.view', teachers: true } },
          ],
        },
      ],
    },
    update: {
      any: [
        { self: 'person_id' },
        registrar('tenant_id'),
        { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'learner.view', teachers: true } },
      ],
    },
    updateCheck: {
      all: [
        { self: 'updated_by' },
        {
          any: [
            { self: 'person_id' },
            registrar('tenant_id'),
            { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'learner.view', teachers: true } },
          ],
        },
      ],
    },
    delete: {
      any: [
        { self: 'person_id' },
        registrar('tenant_id'),
        { learnerMay: { tenant: 'tenant_id', person: 'person_id', action: 'learner.view', teachers: true } },
      ],
    },
  },
  // an issued transcript: the learner, their guardians, the office or whoever may manage enrolments in the programme's
  // unit read it; the same staff issue it and revoke it (only the revocation's columns are granted, once: 064's
  // trigger); never deleted (phase-5 review S1-09)
  {
    table: 'transcripts',
    select: {
      any: [{ self: 'person_id' }, { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } }, registrarOrUnit],
    },
    insert: { all: [{ self: 'issued_by' }, registrarOrUnit] },
    update: registrarOrUnit,
    updateCheck: { all: [{ self: 'revoked_by' }, registrarOrUnit] },
  },
  // ── certificates, verifiable credentials and micro-credentials (C1-CRED, docs/adr/104, 105) ─────────────────────────
  // a micro-credential's definition: every member reads it (what can be earned); the office, or whoever may manage
  // enrolments in its unit, defines and changes it
  {
    table: 'micro_credentials',
    select: { member: { tenant: 'tenant_id' } },
    insert: { all: [{ self: 'updated_by' }, registrarOrUnit] },
    update: registrarOrUnit,
    updateCheck: { all: [{ self: 'updated_by' }, registrarOrUnit] },
  },
  // an issued credential: its holder (also after leaving the institution: no membership asked), their guardians, the
  // office or whoever may manage enrolments in the issuing unit; issued and revoked by the same staff
  {
    table: 'credentials',
    select: {
      any: [{ self: 'person_id' }, { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } }, registrarOrUnit],
    },
    insert: { all: [{ self: 'issued_by' }, registrarOrUnit] },
    update: registrarOrUnit,
    updateCheck: { all: [{ self: 'revoked_by' }, registrarOrUnit] },
  },
  // an award of a micro-credential (held, issued, declined) with the evidence weighed: the learner, their guardians and
  // the staff who award it
  {
    table: 'credential_awards',
    select: {
      any: [{ self: 'person_id' }, { related: { tenant: 'tenant_id', relation: 'guardian_of', object: 'person_id' } }, registrarOrUnit],
    },
    insert: { all: [{ self: 'created_by' }, registrarOrUnit] },
    update: registrarOrUnit,
    updateCheck: { all: [{ self: 'decided_by' }, registrarOrUnit] },
  },
  // a wallet offer: made by the holder for themselves or by the office for them; read by the same; redeemed only through
  // the token and credential endpoints (066's functions)
  {
    table: 'credential_offers',
    select: { any: [{ self: 'person_id' }, registrar('tenant_id')] },
    insert: { all: [{ self: 'created_by' }, { any: [{ self: 'person_id' }, registrar('tenant_id')] }] },
  },
  // the CASE identifiers of an imported outcome framework (docs/adr/094): read by every member, written by a manager
  // with the framework's import
  {
    table: 'case_links',
    select: { member: { tenant: 'tenant_id' } },
    insert: manager('tenant_id'),
  },
  // S1-REP (docs/adr/095): a report kept when refreshed — numbers past the minimum group, no learner named. A report about
  // learners is read and refreshed by whoever may see the unit's learners (learner.view), the staff's workload by whoever
  // may manage the unit; the whole school's (no unit) by a manager
  {
    table: 'report_snapshots',
    select: snapshotReader,
    insert: { all: [{ self: 'refreshed_by' }, snapshotReader] },
    update: snapshotReader,
    updateCheck: { all: [{ self: 'refreshed_by' }, snapshotReader] },
  },
  // the school's questionnaires: read by its staff; the school's written by a manager, a unit's also by whoever may manage it
  {
    table: 'evaluation_forms',
    select: { member: { tenant: 'tenant_id', roles: STAFF } },
    insert: { all: [{ self: 'created_by' }, gradeRulesWriter] },
    update: gradeRulesWriter,
    updateCheck: { all: [{ self: 'updated_by' }, gradeRulesWriter] },
  },
  // a questionnaire opened for a class: read by the class (its learners answer it), its staff and its unit's managers;
  // opened and closed by a manager or whoever may manage the class's unit
  {
    table: 'evaluations',
    select: { any: [{ inClass: { tenant: 'tenant_id', class: 'class_id' } }, classStaff, evaluationRunner] },
    insert: { all: [{ self: 'opened_by' }, evaluationRunner] },
    update: evaluationRunner,
  },
  // who answered: the person alone reads their line (and only that they answered); never joined to an answer
  {
    table: 'evaluation_ledger',
    select: { self: 'person_id' },
    insert: { all: [{ self: 'person_id' }, { learnsIn: { tenant: 'tenant_id', class: 'class_id' } }] },
  },
  // the answers: written by a learner of the class (phase-4 review S1-16; the trigger: one per learner who answered, while
  // open); read by no one
  // from the table — inst.evaluation_answer_rows gives them once shown (closed, five answers or more, a reader)
  {
    table: 'evaluation_answers',
    select: { any: [] },
    insert: { learnsIn: { tenant: 'tenant_id', class: 'class_id' } },
  },
  // free text: written by a member of the class; read and reviewed by a manager or whoever may manage the class's unit; the
  // course's teachers read the approved ones through inst.evaluation_comment_rows once shown
  {
    table: 'evaluation_comments',
    select: evaluationRunner,
    insert: { all: [{ is: { column: 'status', value: 'pending' } }, { learnsIn: { tenant: 'tenant_id', class: 'class_id' } }] },
    update: { all: [{ is: { column: 'status', value: 'pending' } }, evaluationRunner] },
    updateCheck: { all: [{ self: 'reviewed_by' }, evaluationRunner] },
  },
  // the receipts of exports: the person who asked and the managers read them
  {
    table: 'report_exports',
    select: { any: [{ self: 'requested_by' }, manager('tenant_id')] },
    insert: { all: [{ self: 'requested_by' }, { member: { tenant: 'tenant_id', roles: STAFF } }] },
  },
  // a school's learning record store (S1-LRS, docs/adr/097): the managers keep it (its credentials are never read back:
  // column grants of 060); the send queue is written by the worker alone, read and put back in the queue by the managers
  {
    table: 'lrs_configs',
    select: manager('tenant_id'),
    insert: { all: [{ self: 'created_by' }, { self: 'updated_by' }, manager('tenant_id')] },
    update: manager('tenant_id'),
    updateCheck: { all: [{ self: 'updated_by' }, manager('tenant_id')] },
    delete: manager('tenant_id'),
  },
  {
    table: 'lrs_statements',
    select: manager('tenant_id'),
    insert: { any: [] },
    update: manager('tenant_id'),
  },
  // wellbeing alerts (S1-LRS, docs/adr/097): strict access — only a counsellor or a wellbeing alert reviewer whose role
  // reaches the learner reads or writes an alert and its history; no manager, teacher, learner, family. The thresholds are
  // read by any member (they say nothing about anyone) and set by a manager or the school's counsellor (at the root unit)
  {
    table: 'wellbeing_rules',
    select: { member: { tenant: 'tenant_id' } },
    insert: {
      all: [
        { self: 'set_by' },
        { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'wellbeing.counsel' } }] },
      ],
    },
    update: { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'wellbeing.counsel' } }] },
    updateCheck: {
      all: [
        { self: 'set_by' },
        { any: [manager('tenant_id'), { unitMay: { tenant: 'tenant_id', unit: 'unit_id', action: 'wellbeing.counsel' } }] },
      ],
    },
  },
  {
    table: 'wellbeing_alerts',
    select: wellbeingReviewer,
    insert: { all: [{ self: 'raised_by' }, { self: 'updated_by' }, wellbeingReviewer] },
    update: wellbeingReviewer,
    updateCheck: { all: [{ self: 'updated_by' }, wellbeingReviewer] },
  },
  {
    table: 'wellbeing_reviews',
    select: wellbeingReviewer,
    insert: {
      all: [
        { self: 'reviewed_by' },
        {
          any: [
            // an invitation to talk is the counsellor's alone
            { wellbeingFor: { tenant: 'tenant_id', person: 'learner_id', action: 'wellbeing.counsel' } },
            {
              all: [
                wellbeingReviewer,
                {
                  any: [
                    { is: { column: 'action', value: 'acknowledge' } },
                    { is: { column: 'action', value: 'dismiss' } },
                    { is: { column: 'action', value: 'note' } },
                    { is: { column: 'action', value: 'escalate' } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  },
];

const ident = (c: string): string => {
  if (!/^[a-z_][a-z0-9_]*$/.test(c)) throw new Error(`not a column name: ${c}`);
  return c;
};
const literal = (s: string): string => {
  if (!/^[a-z_]+(\.[a-z_]+)?$/.test(s)) throw new Error(`not a plain value: ${s}`);
  return `'${s}'`;
};

/** A rule as a PostgreSQL boolean expression over the row's columns (`top`: no parentheses around the whole). */
export function ruleSql(r: RowRule, top = false): string {
  if ('self' in r) return `${ident(r.self)} = inst.current_person()`;
  if ('member' in r)
    return r.member.roles
      ? `inst.person_holds(${ident(r.member.tenant)}, array[${r.member.roles.map(literal).join(', ')}])`
      : `inst.person_holds(${ident(r.member.tenant)})`;
  if ('founder' in r) return `inst.person_founds(${ident(r.founder)})`;
  if ('marked' in r) return `inst.person_marked(${ident(r.marked.tenant)}, ${ident(r.marked.person)})`;
  if ('inClass' in r)
    return `inst.person_in_class(${ident(r.inClass.tenant)}, ${ident(r.inClass.class)}, ${r.inClass.teacher ? 'true' : 'false'})`;
  if ('oversees' in r) return `inst.person_oversees_class(${ident(r.oversees.tenant)}, ${ident(r.oversees.class)})`;
  if ('unitMay' in r) return `inst.person_may_in_unit(${ident(r.unitMay.tenant)}, ${ident(r.unitMay.unit)}, ${literal(r.unitMay.action)})`;
  if ('learnerMay' in r)
    return `inst.person_may_for_learner(${ident(r.learnerMay.tenant)}, ${ident(r.learnerMay.person)}, ${literal(r.learnerMay.action)}, ${r.learnerMay.teachers ? 'true' : 'false'})`;
  if ('inConversation' in r)
    return `inst.person_in_conversation(${ident(r.inConversation.tenant)}, ${ident(r.inConversation.conversation)}, ${r.inConversation.party ? 'true' : 'false'})`;
  if ('announcedTo' in r) return `inst.person_announced_to(${ident(r.announcedTo.tenant)}, ${ident(r.announcedTo.announcement)})`;
  if ('sendsAnnouncement' in r)
    return `inst.person_sends_announcement(${ident(r.sendsAnnouncement.tenant)}, ${ident(r.sendsAnnouncement.announcement)})`;
  if ('guardianSees' in r) return `inst.person_guardian_sees(${ident(r.guardianSees.tenant)}, ${ident(r.guardianSees.ward)})`;
  if ('learnsIn' in r) return `inst.person_learns_in(${ident(r.learnsIn.tenant)}, ${ident(r.learnsIn.class)})`;
  if ('wellbeingFor' in r)
    return `inst.person_wellbeing_for_learner(${ident(r.wellbeingFor.tenant)}, ${ident(r.wellbeingFor.person)}, ${literal(r.wellbeingFor.action)})`;
  if ('related' in r) return `inst.person_related(${ident(r.related.tenant)}, ${literal(r.related.relation)}, ${ident(r.related.object)})`;
  if ('contains' in r) return `${literal(r.contains.value)} = any (${ident(r.contains.column)})`;
  if ('listsSelf' in r) return `inst.current_person() = any (${ident(r.listsSelf)})`;
  if ('isNull' in r) return `${ident(r.isNull)} is null`;
  if ('is' in r) return `${ident(r.is.column)} = ${literal(r.is.value)}`;
  const parts = 'any' in r ? r.any : r.all;
  if (!parts.length) return 'any' in r ? 'false' : 'true';
  if (parts.length === 1 && parts[0]) return ruleSql(parts[0], top);
  const joined = parts.map(x => ruleSql(x)).join('any' in r ? ' or ' : ' and ');
  return top ? joined : `(${joined})`;
}

/**
 * The functions only the worker calls (they refuse inside a person's unit of work, or sweep every tenant): once the login
 * role noema_worker exists they are its own, and the API's role noema_app keeps no execute grant on them (phase-2
 * review S2-25). Granted at the end of 090_policies.sql, which always runs last, so re-running an older file that grants
 * one of them to noema_app cannot give it back for good (R2-S1-08). A new worker-only function is added here.
 */
export const WORKER_FUNCTIONS: readonly string[] = Object.freeze([
  'claim_deliveries',
  'finish_delivery',
  'webhook_fanout',
  'claim_webhooks',
  'finish_webhook',
  'push_targets',
  'drop_push_subscription',
  'take_file_garbage',
  'file_garbage_done',
  'tutor_remind',
  'item_stats_due',
  'item_stats_answers',
  'item_stats_current',
  'item_stats_save',
  'retention_sweep',
  'retention_sweep_batch',
  'security_events_sweep',
  'audit_unanchored',
  'audit_anchor_put',
  // a school's scheduled announcements (docs/adr/082)
  'comm_due_announcements',
  'comm_announcement_failed',
  'comm_announcement_retry',
  // reminders of office hours (docs/adr/088)
  'office_remind',
  'lti_score_claim',
  'lti_score_finish',
  'lti_score_release',
  // a linked course's class list that follows the platform (docs/adr/103)
  'lti_roster_due',
  // the automatic sweep of micro-credentials (docs/adr/104, phase-5 review S1-05)
  'cred_sweep_claim',
  'cred_sweep_micros',
  // a school's learning record store: the send queue (docs/adr/097)
  'lrs_enqueue',
  'lrs_claim',
  'lrs_finish',
  // a school's roster sources due a sync, and a sync that failed (docs/adr/079, phase-4 review S1-03)
  'roster_due',
  'roster_failed',
]);

/** The grants that must hold whatever file ran before (the end of 090_policies.sql). */
function renderGrants(): string[] {
  const list = WORKER_FUNCTIONS.map(f => literal(f)).join(', ');
  return [
    '-- the grants that hold whatever file ran before (R2-S1-08): the API changes the roles and status of a membership, never',
    '-- its name (inst.set_display_name), and the worker-only functions (WORKER_FUNCTIONS) belong to noema_worker once it exists',
    'do $$',
    'declare',
    '  f record;',
    'begin',
    "  if exists (select 1 from pg_roles where rolname = 'noema_app') then",
    "    execute 'revoke update on inst.memberships from noema_app';",
    "    execute 'grant update (roles, status, updated_at) on inst.memberships to noema_app';",
    '  end if;',
    "  if exists (select 1 from pg_roles where rolname = 'noema_worker') and exists (select 1 from pg_roles where rolname = 'noema_app') then",
    "    execute 'grant noema_app to noema_worker';",
    '    for f in',
    '      select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace',
    `       where n.nspname = 'inst' and p.proname = any (array[${list}])`,
    '    loop',
    "      execute format('grant execute on function %s to noema_worker', f.sig);",
    "      execute format('revoke execute on function %s from noema_app', f.sig);",
    '    end loop;',
    '  end if;',
    'end $$;',
    '',
  ];
}

/** What each built-in role allows when given in a unit (UNIT_BUILTIN_ROLES), for inst.person_may_in_unit (042). */
function renderUnitRoles(): string[] {
  const arms = Object.entries(UNIT_BUILTIN_ROLES).map(
    ([role, actions]) => `    when ${literal(role)} then p_action = any (array[${actions.map(literal).join(', ')}])`,
  );
  return [
    '-- what a built-in role given in a unit allows there (UNIT_BUILTIN_ROLES; docs/adr/075): inst.person_may_in_unit asks it',
    'create or replace function inst.unit_builtin_allows(p_role text, p_action text) returns boolean',
    '  language sql immutable set search_path = inst, pg_temp as $$',
    '  select case p_role',
    ...arms,
    '    else false end',
    '$$;',
    'revoke all on function inst.unit_builtin_allows(text, text) from public;',
    '',
  ];
}

/**
 * How a notification gets its deliveries (010_notify.sql's trigger): the person's own choices, else e-mail for the kinds
 * whose DEFAULT_CHANNELS name it. Generated here, after every file that adds kinds, so that no file redefines it with a list
 * of its own and running an older file again drops no kind (phase-4 review S1-22).
 */
function renderNotificationPlan(): string[] {
  const mailed = NOTIFY_KINDS.filter(k => DEFAULT_CHANNELS[k].includes('email')).map(literal);
  return [
    "-- a notification gets its deliveries from the person's own choices, which the one who tells them cannot read (security",
    '-- definer); before a person chooses, e-mail for the kinds of DEFAULT_CHANNELS (src/contracts/notify.ts) that name it',
    'create or replace function inst.notification_plan() returns trigger',
    'language plpgsql security definer set search_path = pg_catalog, inst as $$',
    'declare',
    '  p inst.notify_prefs%rowtype;',
    '  chans jsonb;',
    '  c text;',
    'begin',
    '  select * into p from inst.notify_prefs where person_id = new.person_id;',
    '  chans := coalesce(p.channels -> new.kind,',
    `                    case when new.kind in (${mailed.join(', ')}) then '["email"]'::jsonb else '[]'::jsonb end);`,
    '  for c in select jsonb_array_elements_text(chans) loop',
    "    if c in ('email', 'push') then",
    '      insert into inst.notification_deliveries (notification_id, channel, person_id, due_at)',
    '      values (new.id, c, new.person_id,',
    "              inst.quiet_end(new.created_at, p.quiet_from, p.quiet_to, coalesce(p.time_zone, 'UTC')))",
    '      on conflict do nothing;',
    '    end if;',
    '  end loop;',
    '  return new;',
    'end $$;',
    'revoke all on function inst.notification_plan() from public;',
    '',
  ];
}

/** The row-level security of every table (dropped and created again: safe to run more than once). */
export function renderRls(policies: readonly TablePolicy[] = TABLE_POLICIES): string {
  const out: string[] = [
    '-- GENERATED from src/contracts/authz.ts (TABLE_POLICIES) by `npm run gen`: do not edit; change the rules there.',
    '-- The row-level security of every institutions table (docs/adr/014, 015). Run after the files that create the tables;',
    '-- safe to run again. The API connects as noema_app, which owns no table, so these always apply to it.',
    '',
  ];
  if (policies === TABLE_POLICIES) out.push(...renderUnitRoles(), ...renderNotificationPlan());
  for (const p of policies) {
    const t = `inst.${ident(p.table)}`;
    out.push(`-- ${p.table}`, `alter table ${t} enable row level security;`);
    const names = ['read', 'create', 'change', 'remove', 'own'];
    out.push(...names.map(n => `drop policy if exists ${p.table}_${n} on ${t};`));
    out.push(`create policy ${p.table}_read on ${t} for select using (${ruleSql(p.select, true)});`);
    out.push(`create policy ${p.table}_create on ${t} for insert with check (${ruleSql(p.insert, true)});`);
    if (p.update)
      out.push(
        `create policy ${p.table}_change on ${t} for update using (${ruleSql(p.update, true)}) with check (${ruleSql(p.updateCheck ?? p.update, true)});`,
      );
    if (p.delete) out.push(`create policy ${p.table}_remove on ${t} for delete using (${ruleSql(p.delete, true)});`);
    out.push('');
  }
  if (policies === TABLE_POLICIES) out.push(...renderGrants());
  return out.join('\n');
}

/** What a rule asks about the person, answered by whoever evaluates it (a memory adapter, a test). */
export interface RowFacts {
  readonly person: string | null;
  holds(tenant: string, roles?: readonly Role[]): boolean;
  founds(tenant: string): boolean;
  related(tenant: string, relation: Relation, object: string): boolean;
  /** the person is marked under the age of consent in the tenant (inst.person_marked) */
  marked(tenant: string, person: string): boolean;
  /** the person is a member (`teacher`: a teacher) of the class in the tenant (inst.person_in_class) */
  inClass(tenant: string, classId: string, teacher: boolean): boolean;
  /** the person may do `action` in the unit (inst.person_may_in_unit) */
  mayInUnit(tenant: string, unit: string, action: UnitAction): boolean;
  /** the person may do `action` towards a learner (`teachers`: or teaches them now; inst.person_may_for_learner) */
  mayForLearner(tenant: string, learner: string, action: UnitAction, teachers: boolean): boolean;
  /** the person oversees the class in the tenant (inst.person_oversees_class) */
  oversees(tenant: string, classId: string): boolean;
  /** the person reads (`party`: is one of the two of) the conversation (inst.person_in_conversation); absent: never */
  inConversation?(tenant: string, conversation: string, party: boolean): boolean;
  /** the announcement reached the person (inst.person_announced_to); absent: never */
  announcedTo?(tenant: string, announcement: string): boolean;
  /** the person may send the announcement (inst.person_sends_announcement); absent: never */
  sendsAnnouncement?(tenant: string, announcement: string): boolean;
  /** the person is a guardian of the learner who reads their conversations (inst.person_guardian_sees); absent: never */
  guardianSees?(tenant: string, ward: string): boolean;
  /** the person learns in the class (inst.person_learns_in); absent: never */
  learnsIn?(tenant: string, classId: string): boolean;
  /** the person holds a wellbeing role allowing the action towards the learner (inst.person_wellbeing_for_learner); absent: never */
  wellbeingFor?(tenant: string, learner: string, action: string): boolean;
}

/** Whether a row passes a rule, in memory: the same answer as the generated SQL. */
export function rowAllowed(r: RowRule, row: { readonly [column: string]: unknown }, f: RowFacts): boolean {
  const text = (c: string): string | null => {
    const v = row[c];
    return typeof v === 'string' ? v : null;
  };
  if ('self' in r) return f.person !== null && text(r.self) === f.person;
  if ('member' in r) {
    const t = text(r.member.tenant);
    return t !== null && f.holds(t, r.member.roles);
  }
  if ('founder' in r) {
    const t = text(r.founder);
    return t !== null && f.founds(t);
  }
  if ('related' in r) {
    const t = text(r.related.tenant);
    const o = text(r.related.object);
    return t !== null && o !== null && f.related(t, r.related.relation, o);
  }
  if ('marked' in r) {
    const t = text(r.marked.tenant);
    const p = text(r.marked.person);
    return t !== null && p !== null && f.marked(t, p);
  }
  if ('inClass' in r) {
    const t = text(r.inClass.tenant);
    const c = text(r.inClass.class);
    return t !== null && c !== null && f.inClass(t, c, r.inClass.teacher ?? false);
  }
  if ('oversees' in r) {
    const t = text(r.oversees.tenant);
    const c = text(r.oversees.class);
    return t !== null && c !== null && f.oversees(t, c);
  }
  if ('unitMay' in r) {
    const t = text(r.unitMay.tenant);
    const u = text(r.unitMay.unit);
    return t !== null && u !== null && f.mayInUnit(t, u, r.unitMay.action);
  }
  if ('learnerMay' in r) {
    const t = text(r.learnerMay.tenant);
    const p = text(r.learnerMay.person);
    return t !== null && p !== null && f.mayForLearner(t, p, r.learnerMay.action, r.learnerMay.teachers ?? false);
  }
  if ('inConversation' in r) {
    const t = text(r.inConversation.tenant);
    const c = text(r.inConversation.conversation);
    return t !== null && c !== null && (f.inConversation?.(t, c, r.inConversation.party ?? false) ?? false);
  }
  if ('announcedTo' in r) {
    const t = text(r.announcedTo.tenant);
    const a = text(r.announcedTo.announcement);
    return t !== null && a !== null && (f.announcedTo?.(t, a) ?? false);
  }
  if ('sendsAnnouncement' in r) {
    const t = text(r.sendsAnnouncement.tenant);
    const a = text(r.sendsAnnouncement.announcement);
    return t !== null && a !== null && (f.sendsAnnouncement?.(t, a) ?? false);
  }
  if ('learnsIn' in r) {
    const t = text(r.learnsIn.tenant);
    const c = text(r.learnsIn.class);
    return t !== null && c !== null && (f.learnsIn?.(t, c) ?? false);
  }
  if ('guardianSees' in r) {
    const t = text(r.guardianSees.tenant);
    const w = text(r.guardianSees.ward);
    return t !== null && w !== null && (f.guardianSees?.(t, w) ?? false);
  }
  if ('wellbeingFor' in r) {
    const t = text(r.wellbeingFor.tenant);
    const p = text(r.wellbeingFor.person);
    return t !== null && p !== null && (f.wellbeingFor?.(t, p, r.wellbeingFor.action) ?? false);
  }
  if ('contains' in r) {
    const v = row[r.contains.column];
    return Array.isArray(v) && v.includes(r.contains.value);
  }
  if ('listsSelf' in r) {
    const v = row[r.listsSelf];
    return f.person !== null && Array.isArray(v) && v.includes(f.person);
  }
  if ('isNull' in r) return row[r.isNull] === null || row[r.isNull] === undefined;
  if ('is' in r) return row[r.is.column] === r.is.value;
  return 'any' in r ? r.any.some(x => rowAllowed(x, row, f)) : r.all.every(x => rowAllowed(x, row, f));
}

/** The policy of a table (throws for a table without one: every institutions table has rules). */
export function policyOf(table: string): TablePolicy {
  const p = TABLE_POLICIES.find(x => x.table === table);
  if (!p) throw new Error(`no row rules for inst.${table}`);
  return p;
}
