/**
 * Invitations and enrolment (plan E1-INV, docs/adr/018), context C3, on the server (noema-api). Inviting, accepting and
 * revoking are a person's own acts, so they are not served to agents over MCP; looking an invitation up is.
 *
 * Applications and the waitlist, the enrolment lifecycle and the student record (plan S1-ENR, docs/adr/077): families
 * apply to an open intake; the office (or a role in the unit) offers a place, waitlists or declines, and the first on
 * the waitlist is offered a place that frees up; an enrolment is suspended, resumed, withdrawn, graduated, transferred,
 * moved to another section and archived, each with a reason, and a change the lifecycle does not allow is refused with
 * a reason in plain words; the record's parts (details, accommodations, the individual plan) and guardians are sealed
 * and shown only to the people each part is for. Behind the tenant's switch `enrolment`. A learner's record is not served
 * to agents over MCP.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { UNIT_ID_PATTERN } from '../../school.ts';
import {
  ACCOMMODATION_KINDS,
  ACCOMMODATION_SETTINGS,
  APPLICATION_DECISIONS,
  APPLICATION_KINDS,
  APPLICATION_STATUSES,
  CONSTRUCTS,
  ENROL_ID,
  ENROL_LIMITS as EL,
  ENROLMENT_STATES,
  GUARDIAN_RELATIONSHIPS,
  INVITABLE_ROLES,
  INVITE_CODE_PATTERN,
  LIFECYCLE_ACTIONS,
  MAX_INVITE_DAYS,
  MAX_INVITE_USES,
  PLAN_AUDIENCES,
  PLAN_KINDS,
  RECORD_PARTS,
} from '../../enrolment.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const INVITATION_ID = str({ pattern: '^iv_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const CODE = str({ pattern: INVITE_CODE_PATTERN });
/** as typed: spaces, dashes and lower case are forgiven */
const TYPED_CODE = str({ minLength: 8, maxLength: 16, pattern: '^[A-Za-z0-9 -]+$' });
const role = oneOf([...INVITABLE_ROLES]);
const state = oneOf(['active', 'used_up', 'expired', 'revoked']);

const invitation = obj(
  {
    id: INVITATION_ID,
    tenantId: TENANT_ID,
    code: CODE,
    path: str(),
    role,
    classId: CLASS_ID,
    maxUses: int({ minimum: 1 }),
    uses: int({ minimum: 0 }),
    state,
    expiresAt: WHEN,
    createdBy: str(),
    createdAt: WHEN,
  },
  ['id', 'tenantId', 'code', 'path', 'role', 'maxUses', 'uses', 'state', 'createdBy', 'createdAt'],
);

export const ENROLMENT_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'enrol.create_invitation',
    context: 'C3',
    summary: `Invite people into the tenant with one role (and a class, when given): a link, an 8-character code and a QR code the app draws from the link. A manager invites to any role but owner and admin, a teacher invites learners. At most ${String(MAX_INVITE_USES)} uses and ${String(MAX_INVITE_DAYS)} days.`,
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        role,
        classId: CLASS_ID,
        maxUses: int({ minimum: 1, maximum: MAX_INVITE_USES }),
        days: int({ minimum: 1, maximum: MAX_INVITE_DAYS }),
      },
      ['tenantId', 'role'],
    ),
    output: invitation,
    errors: ['state.not_found'],
    emits: ['InvitationCreated'],
    nextActions: ['enrol.revoke_invitation'],
    examples: [
      {
        title: 'Invite a class of learners',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', role: 'learner', maxUses: 25, days: 14 },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'enrol.get_invitation',
    context: 'C3',
    summary:
      'An invitation: by its code, what it leads to (the tenant’s name and kind, the role, whether it can still be used), for anyone signed in; by its id, the whole invitation, for the one who made it or a manager.',
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj({ code: TYPED_CODE, tenantId: TENANT_ID, invitationId: INVITATION_ID }),
    output: obj(
      {
        tenantId: TENANT_ID,
        tenantName: str(),
        tenantKind: oneOf(['tutor', 'centre', 'school', 'university']),
        role,
        classId: CLASS_ID,
        state,
        expiresAt: WHEN,
        invitation,
      },
      ['tenantId', 'role', 'state'],
    ),
    errors: ['state.not_found', 'input.invalid', 'rate.limited'],
    examples: [{ title: 'Where does this code lead?', audience: 'learner', input: { code: 'K7MX-3QPA' } }],
    runs: 'server',
    mcp: true,
    // the code lets anyone in: it never goes into a URL (phase-2 review S1-21)
    sensitiveInput: true,
  }),
  command({
    name: 'enrol.accept_invitation',
    context: 'C3',
    summary:
      'Join with an invitation’s code: the membership (when there is none) and the enrolment, in one go. The same invitation accepted again enrols once. A learner under the age of consent says so, and a guardian is asked next. displayName is the name the person is shown by in the tenant (their own; iam.set_display_name changes it).',
    audiences: ['learner', 'teacher', 'guardian'],
    input: obj({ code: TYPED_CODE, underAge: bool(), displayName: str({ minLength: 1, maxLength: 80, pattern: '\\S' }) }, ['code']),
    output: obj(
      {
        tenantId: TENANT_ID,
        invitationId: INVITATION_ID,
        enrolmentId: str(),
        role,
        joined: bool(),
        already: bool(),
        guardianNeeded: bool(),
      },
      ['tenantId', 'invitationId', 'enrolmentId', 'role', 'joined', 'already', 'guardianNeeded'],
    ),
    errors: ['state.not_found', 'input.constraint', 'rate.limited'],
    emits: ['InvitationAccepted'],
    idempotent: true,
    nextActions: ['iam.request_guardian_consent', 'iam.record_consent'],
    examples: [{ title: 'Join a class', audience: 'learner', input: { code: 'K7MX3QPA' } }],
    runs: 'server',
  }),
  command({
    name: 'enrol.revoke_invitation',
    context: 'C3',
    summary: 'Stop an invitation: nobody joins with it any more (who joined stays). Its maker or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, invitationId: INVITATION_ID }, ['tenantId', 'invitationId']),
    output: obj({ id: INVITATION_ID, state }, ['id', 'state']),
    errors: ['state.not_found'],
    emits: ['InvitationRevoked'],
    idempotent: true,
    examples: [{ title: 'Close the link', audience: 'teacher', input: { tenantId: 'tn_abc123', invitationId: 'iv_abc123' } }],
    runs: 'server',
  }),
  ...LIFE_OPERATIONS(),
];

/* ── S1-ENR ─────────────────────────────────────────────────────────────────────────────────────────────────────────── */
function LIFE_OPERATIONS(): OperationDescriptor[] {
  const UNIT_ID = str({ pattern: UNIT_ID_PATTERN });
  const INTAKE_ID = str({ pattern: ENROL_ID.intake });
  const APPLICATION_ID = str({ pattern: ENROL_ID.application });
  const ENROLMENT_ID = str({ pattern: ENROL_ID.enrolment });
  const LINK_ID = str({ pattern: ENROL_ID.guardian });
  const PERSON = str({ minLength: 1, maxLength: 200 });
  const DAY = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
  const REVISION = int({ minimum: 0 });
  const text = (max: number) => str({ minLength: 1, maxLength: max, pattern: '\\S' });
  const REASON = text(EL.maxReason);
  const enrolState = oneOf([...ENROLMENT_STATES]);
  const action = oneOf([...LIFECYCLE_ACTIONS]);
  const errors = ['state.not_found', 'state.stale_revision', 'input.constraint', 'dependency.unavailable'] as const;

  const enrolment = obj(
    {
      id: ENROLMENT_ID,
      tenantId: TENANT_ID,
      personId: PERSON,
      role,
      classId: CLASS_ID,
      unitId: UNIT_ID,
      state: enrolState,
      from: WHEN,
      until: WHEN,
      suspendedUntil: WHEN,
      applicationId: APPLICATION_ID,
      previousId: ENROLMENT_ID,
      allowed: arr(action),
      revision: int({ minimum: 1 }),
    },
    ['id', 'tenantId', 'personId', 'role', 'state', 'from', 'allowed', 'revision'],
  );
  const change = obj(
    {
      id: str({ pattern: ENROL_ID.change }),
      enrolmentId: ENROLMENT_ID,
      action: oneOf(['enrol', 'drop', ...LIFECYCLE_ACTIONS]),
      fromState: enrolState,
      toState: enrolState,
      fromClassId: CLASS_ID,
      toClassId: CLASS_ID,
      nextEnrolmentId: ENROLMENT_ID,
      destination: str(),
      reason: str(),
      changedBy: PERSON,
      changedAt: WHEN,
    },
    ['id', 'enrolmentId', 'action', 'toState', 'changedBy', 'changedAt'],
  );
  const changed = obj({ enrolment, next: enrolment, change, offered: arr(APPLICATION_ID) }, ['enrolment', 'change']);
  const lifecycle = (
    name: string,
    emits: string,
    summary: string,
    extra: Record<string, ReturnType<typeof str>>,
    example: Record<string, unknown>,
    required: string[] = [],
  ): OperationDescriptor =>
    command({
      name,
      context: 'C3',
      summary,
      audiences: ['admin'],
      input: obj({ tenantId: TENANT_ID, enrolmentId: ENROLMENT_ID, reason: REASON, revision: REVISION, ...extra }, [
        'tenantId',
        'enrolmentId',
        'reason',
        'revision',
        ...required,
      ]),
      output: changed,
      errors: [...errors],
      emits: [
        emits,
        ...(['enrol.withdraw', 'enrol.graduate', 'enrol.transfer', 'enrol.change_section'].includes(name) ? ['WaitlistPromoted'] : []),
      ],
      expectedRevision: true,
      nextActions: ['enrol.get_history'],
      examples: [
        {
          title: example['title'] as string,
          audience: 'admin',
          input: { tenantId: 'tn_abc123', enrolmentId: 'en_abc123', revision: 1, ...(example['input'] as object) },
        },
      ],
      runs: 'server',
    });

  const intake = obj(
    {
      id: INTAKE_ID,
      tenantId: TENANT_ID,
      name: str(),
      unitId: UNIT_ID,
      classId: CLASS_ID,
      places: int({ minimum: 0 }),
      taken: int({ minimum: 0 }),
      free: int({ minimum: 0 }),
      waiting: int({ minimum: 0 }),
      open: bool(),
      offerDays: int({ minimum: 1 }),
      revision: int({ minimum: 1 }),
    },
    ['id', 'tenantId', 'name', 'places', 'open', 'offerDays', 'revision'],
  );
  const contact = obj(
    { name: text(EL.maxName), phone: str({ maxLength: 40 }), email: str({ maxLength: 254 }), address: str({ maxLength: 400 }) },
    ['name'],
  );
  const applicationDetails = obj(
    {
      learner: obj({ name: text(EL.maxName), dateOfBirth: DAY, currentSchool: str({ maxLength: EL.maxName }) }, ['name']),
      guardian: obj(
        {
          name: text(EL.maxName),
          relationship: oneOf([...GUARDIAN_RELATIONSHIPS]),
          phone: str({ maxLength: 40 }),
          email: str({ maxLength: 254 }),
        },
        ['name', 'relationship'],
      ),
      notes: str({ maxLength: EL.maxNotes }),
    },
    ['learner', 'guardian'],
  );
  const application = obj(
    {
      id: APPLICATION_ID,
      tenantId: TENANT_ID,
      intakeId: INTAKE_ID,
      kind: oneOf([...APPLICATION_KINDS]),
      applicantId: PERSON,
      unitId: UNIT_ID,
      classId: CLASS_ID,
      status: oneOf([...APPLICATION_STATUSES]),
      details: applicationDetails,
      submittedAt: WHEN,
      waitlistPosition: int({ minimum: 1 }),
      decidedBy: PERSON,
      decidedAt: WHEN,
      reason: str(),
      offer: obj({ code: CODE, path: str(), expiresAt: WHEN }, ['code', 'path']),
      learnerId: PERSON,
      enrolmentId: ENROLMENT_ID,
      revision: int({ minimum: 1 }),
    },
    ['id', 'tenantId', 'intakeId', 'applicantId', 'status', 'submittedAt', 'revision'],
  );
  const details = obj({
    legalName: str({ maxLength: EL.maxName }),
    preferredName: str({ maxLength: EL.maxName }),
    dateOfBirth: DAY,
    studentNumber: str({ maxLength: 40 }),
    address: str({ maxLength: 400 }),
    phone: str({ maxLength: 40 }),
    email: str({ maxLength: 254 }),
    homeLanguages: arr(str({ maxLength: 60 }), { maxItems: EL.maxList }),
    emergencyContacts: arr(
      obj({ name: str({ maxLength: EL.maxName }), phone: str({ maxLength: 40 }), relationship: str({ maxLength: 60 }) }, ['name', 'phone']),
      {
        maxItems: EL.maxList,
      },
    ),
    notes: str({ maxLength: EL.maxNotes }),
  });
  const accommodation = obj(
    {
      id: str({ pattern: ENROL_ID.accommodation }),
      kind: oneOf([...ACCOMMODATION_KINDS]),
      extraTimePercent: int({ minimum: 5, maximum: 200 }),
      textScalePercent: int({ minimum: 110, maximum: 400 }),
      breakMinutesPerHour: int({ minimum: 1, maximum: 30 }),
      tool: str({ maxLength: EL.maxName }),
      description: str({ maxLength: EL.maxText }),
      appliesTo: arr(oneOf([...ACCOMMODATION_SETTINGS]), { maxItems: 2 }),
      alters: arr(oneOf([...CONSTRUCTS]), { maxItems: CONSTRUCTS.length }),
      from: DAY,
      until: DAY,
      basis: str({ maxLength: EL.maxText }),
    },
    ['kind'],
  );
  const plan = obj(
    {
      kind: oneOf([...PLAN_KINDS]),
      needs: str({ maxLength: EL.maxText }),
      goals: arr(obj({ text: str({ maxLength: EL.maxText }), by: DAY }, ['text']), { maxItems: EL.maxGoals }),
      strategies: arr(str({ maxLength: EL.maxText }), { maxItems: EL.maxGoals }),
      reviewOn: DAY,
      contact: str({ maxLength: EL.maxName }),
    },
    ['kind', 'needs'],
  );
  const guardian = obj(
    {
      id: LINK_ID,
      learnerId: PERSON,
      guardianId: PERSON,
      relationship: oneOf([...GUARDIAN_RELATIONSHIPS]),
      responsibility: bool(),
      receivesReports: bool(),
      emergency: bool(),
      priority: int({ minimum: 1, maximum: 9 }),
      contact,
      revision: int({ minimum: 1 }),
    },
    ['id', 'learnerId', 'relationship', 'responsibility', 'receivesReports', 'emergency', 'priority', 'contact', 'revision'],
  );
  const part = (value: ReturnType<typeof obj>) => obj({ value, revision: int({ minimum: 1 }), updatedAt: WHEN }, ['value', 'revision']);
  const record = obj(
    {
      tenantId: TENANT_ID,
      personId: PERSON,
      details: part(details),
      accommodations: part(arr(accommodation)),
      plan: obj({ value: plan, audience: oneOf([...PLAN_AUDIENCES]), revision: int({ minimum: 1 }), updatedAt: WHEN }, [
        'value',
        'audience',
        'revision',
      ]),
      guardians: arr(guardian),
      enrolments: arr(enrolment),
      readable: arr(oneOf([...RECORD_PARTS, 'guardians'])),
      writable: arr(oneOf([...RECORD_PARTS, 'guardians'])),
    },
    ['tenantId', 'personId', 'readable', 'writable'],
  );

  return [
    command({
      name: 'enrol.set_intake',
      context: 'C3',
      summary:
        'Open, change or close an intake: the places a class or a unit (a year group, a section) offers, whether families may apply to it, and how many days an offered place waits. The office, or a role in the unit that allows managing enrolments. Without intakeId a new one; with it, the change at its revision. More places offer them to the waitlist at once.',
      audiences: ['admin'],
      input: obj(
        {
          tenantId: TENANT_ID,
          intakeId: INTAKE_ID,
          name: text(EL.maxName),
          unitId: UNIT_ID,
          classId: CLASS_ID,
          places: int({ minimum: 0, maximum: EL.maxPlaces }),
          open: bool(),
          offerDays: int({ minimum: 1, maximum: EL.maxOfferDays }),
          revision: REVISION,
        },
        ['tenantId', 'places', 'open'],
      ),
      output: obj({ intake, offered: arr(APPLICATION_ID) }, ['intake']),
      errors: [...errors],
      emits: ['IntakeSet', 'WaitlistPromoted'],
      expectedRevision: true,
      examples: [
        {
          title: 'Twenty-five places in year 1, open to applications',
          audience: 'admin',
          input: { tenantId: 'tn_abc123', name: 'Year 1, 2027', unitId: 'ou_abc123', places: 25, open: true },
        },
      ],
      nextActions: ['enrol.list_applications'],
      runs: 'server',
    }),
    query({
      name: 'enrol.list_intakes',
      context: 'C3',
      summary:
        'The intakes of a tenant: every one, with places taken, free and waiting, for its members; the open ones (name and target only) for anyone signed in, so a family can see where to apply.',
      audiences: ['admin', 'guardian', 'public'],
      input: obj({ tenantId: TENANT_ID }, ['tenantId']),
      output: obj({ tenantId: TENANT_ID, intakes: arr(intake) }, ['tenantId', 'intakes']),
      errors: ['state.not_found'],
      examples: [{ title: 'Where can we apply?', audience: 'guardian', input: { tenantId: 'tn_abc123' } }],
      runs: 'server',
    }),
    command({
      name: 'enrol.submit_application',
      context: 'C3',
      summary:
        'A family applies online for a place in an open intake: the learner (name, date of birth, current school), the guardian (name, relationship, phone or email) and notes. Anyone signed in; they need not belong to the tenant. The details are sealed and read only by the family and the office.',
      audiences: ['guardian', 'public'],
      input: obj({ tenantId: TENANT_ID, intakeId: INTAKE_ID, details: applicationDetails }, ['tenantId', 'intakeId', 'details']),
      output: application,
      errors: ['state.not_found', 'input.constraint', 'dependency.unavailable'],
      emits: ['ApplicationSubmitted'],
      idempotent: false,
      examples: [
        {
          title: 'Apply for Maria',
          audience: 'guardian',
          input: {
            tenantId: 'tn_abc123',
            intakeId: 'in_abc123',
            details: {
              learner: { name: 'Maria P.', dateOfBirth: '2020-03-14' },
              guardian: { name: 'Eleni P.', relationship: 'parent', email: 'eleni@example.org' },
            },
          },
        },
      ],
      nextActions: ['enrol.list_applications'],
      runs: 'server',
    }),
    query({
      name: 'enrol.list_applications',
      context: 'C3',
      summary:
        'Applications, filtered by intake and status (submitted, waitlisted, offered, enrolled, declined, lapsed), oldest first, each waitlisted one with its place in the line. The office and roles in the unit see those they may decide; a family sees its own (mine), with the offer’s code once a place is offered.' +
        ' Also by kind (admission or registration) and by term (termId: the requests for that term’s sections only).',
      audiences: ['admin', 'guardian'],
      input: obj(
        {
          tenantId: TENANT_ID,
          intakeId: INTAKE_ID,
          status: oneOf([...APPLICATION_STATUSES]),
          mine: bool(),
          kind: oneOf([...APPLICATION_KINDS]),
          termId: str({ minLength: 1, maxLength: 80 }),
        },
        ['tenantId'],
      ),
      output: obj({ tenantId: TENANT_ID, applications: arr(application) }, ['tenantId', 'applications']),
      errors: ['state.not_found', 'dependency.unavailable'],
      examples: [
        {
          title: 'The waitlist of year 1',
          audience: 'admin',
          input: { tenantId: 'tn_abc123', intakeId: 'in_abc123', status: 'waitlisted' },
        },
      ],
      runs: 'server',
    }),
    command({
      name: 'enrol.decide_application',
      context: 'C3',
      summary:
        'Decide an application, with a reason: offer a place (a one-use learner invitation the family accepts; with classId, into that class of the intake’s unit), put it on the waitlist (the line is the order applications join it), or decline it (an open offer is taken back). An offer with no free place is refused: waitlist instead. A person decides; nothing is decided automatically except offering a freed place to the first in line.',
      audiences: ['admin'],
      input: obj(
        {
          tenantId: TENANT_ID,
          applicationId: APPLICATION_ID,
          decision: oneOf([...APPLICATION_DECISIONS]),
          reason: REASON,
          classId: CLASS_ID,
          revision: REVISION,
        },
        ['tenantId', 'applicationId', 'decision', 'reason', 'revision'],
      ),
      output: application,
      errors: [...errors],
      emits: ['ApplicationDecided', 'WaitlistPromoted'],
      expectedRevision: true,
      examples: [
        {
          title: 'Offer Maria a place',
          audience: 'admin',
          input: {
            tenantId: 'tn_abc123',
            applicationId: 'ap_abc123',
            decision: 'offer',
            reason: 'Sibling already at the school',
            revision: 1,
          },
        },
      ],
      nextActions: ['enrol.list_applications'],
      runs: 'server',
    }),
    command({
      name: 'enrol.promote_from_waitlist',
      context: 'C3',
      summary:
        'Offer the free places of an intake to the first on its waitlist, in order (offers that ran out lapse first and free their place). The same happens by itself when a place frees up (a withdrawal, a graduation, a transfer, more places); this asks for it now.',
      audiences: ['admin'],
      input: obj({ tenantId: TENANT_ID, intakeId: INTAKE_ID }, ['tenantId', 'intakeId']),
      output: obj({ intakeId: INTAKE_ID, offered: arr(APPLICATION_ID), lapsed: arr(APPLICATION_ID), free: int({ minimum: 0 }) }, [
        'intakeId',
        'offered',
        'lapsed',
        'free',
      ]),
      errors: ['state.not_found', 'dependency.unavailable'],
      emits: ['WaitlistPromoted'],
      examples: [{ title: 'Fill the free places of year 1', audience: 'admin', input: { tenantId: 'tn_abc123', intakeId: 'in_abc123' } }],
      runs: 'server',
    }),
    lifecycle(
      'enrol.suspend',
      'EnrolmentSuspended',
      'Suspend a learner’s enrolment for a while (until, when known), with a reason; they stay on the roster. Only an active one.',
      { until: WHEN },
      { title: 'Suspend for two weeks', input: { reason: 'Hospital stay', until: '2027-02-01T00:00:00Z' } },
    ),
    lifecycle(
      'enrol.resume',
      'EnrolmentChanged',
      'Resume a suspended enrolment, with a reason.',
      {},
      { title: 'Back at school', input: { reason: 'Recovered' } },
    ),
    lifecycle(
      'enrol.withdraw',
      'EnrolmentWithdrawn',
      'Withdraw a learner (the enrolment ends now), with a reason. A place freed in an intake goes to the first on its waitlist.',
      {},
      { title: 'The family moves away', input: { reason: 'The family moves abroad' } },
    ),
    lifecycle(
      'enrol.graduate',
      'StudentGraduated',
      'Graduate a learner: the enrolment ends as completed, with a reason (resume a suspended one first).',
      {},
      { title: 'Finished year 6', input: { reason: 'Completed primary school' } },
    ),
    lifecycle(
      'enrol.transfer',
      'EnrolmentTransferred',
      'Transfer a learner, with a reason: to a class in another part of the school (toClassId; a new enrolment continues this one, and the caller may manage enrolments there too), or out to another school (destination; the enrolment ends).',
      { toClassId: CLASS_ID, destination: text(EL.maxDestination) },
      { title: 'To the upper school', input: { reason: 'Moves up', toClassId: 'cl_abc123' } },
    ),
    lifecycle(
      'enrol.change_section',
      'EnrolmentChanged',
      'Move a learner to another section (class) in the same part of the school, with a reason: this enrolment ends as moved and a new one in the other class continues it. Classes in different parts: transfer instead.',
      { toClassId: CLASS_ID },
      { title: 'From 2B to 2C', input: { reason: 'Timetable clash with music', toClassId: 'cl_abc124' } },
      ['toClassId'],
    ),
    lifecycle(
      'enrol.archive',
      'EnrolmentArchived',
      'Archive an enrolment that has ended (withdrawn, graduated, transferred or moved), with a reason; it is kept for the record and changes no more.',
      {},
      { title: 'Close the file', input: { reason: 'End of the school year' } },
    ),
    query({
      name: 'enrol.get_history',
      context: 'C3',
      summary:
        'A learner’s enrolments (each with its state and the actions it allows now) and every change, oldest first, with who changed it and why. The learner, their guardians, the office and roles in the learner’s unit.',
      audiences: ['admin', 'learner', 'guardian'],
      input: obj({ tenantId: TENANT_ID, personId: PERSON }, ['tenantId', 'personId']),
      output: obj({ tenantId: TENANT_ID, personId: PERSON, enrolments: arr(enrolment), changes: arr(change) }, [
        'tenantId',
        'personId',
        'enrolments',
        'changes',
      ]),
      errors: ['state.not_found', 'dependency.unavailable'],
      examples: [
        { title: 'What happened to Maria’s enrolment?', audience: 'admin', input: { tenantId: 'tn_abc123', personId: 'p_maria' } },
      ],
      runs: 'server',
    }),
    query({
      name: 'enrol.get_record',
      context: 'C3',
      summary:
        'A learner’s record, each part only for the people it is for: the details and guardians for the learner, their guardians and the office; the accommodations also for the learner’s teachers; the individual plan for support staff, and for the teachers only when it is shared with them. `readable` and `writable` name the parts the caller may read and change.',
      audiences: ['admin', 'teacher', 'learner', 'guardian'],
      input: obj({ tenantId: TENANT_ID, personId: PERSON }, ['tenantId', 'personId']),
      output: record,
      errors: ['state.not_found', 'dependency.unavailable'],
      examples: [{ title: 'Maria’s record', audience: 'teacher', input: { tenantId: 'tn_abc123', personId: 'p_maria' } }],
      runs: 'server',
    }),
    command({
      name: 'enrol.update_record',
      context: 'C3',
      summary:
        'Change one part of a learner’s record at its revision (0 for a new one): the details (the office), the accommodations (support staff: structured, so an exam applies them — extra time in percent, text size, a reader, a scribe — each with what of the measured skill it may change) or the individual plan (support staff; audience support, or teachers to share it with the learner’s teachers).',
      audiences: ['admin'],
      input: obj(
        {
          tenantId: TENANT_ID,
          personId: PERSON,
          part: oneOf([...RECORD_PARTS]),
          details,
          accommodations: arr(accommodation, { maxItems: EL.maxAccommodations }),
          plan,
          audience: oneOf([...PLAN_AUDIENCES]),
          revision: REVISION,
        },
        ['tenantId', 'personId', 'part', 'revision'],
      ),
      output: record,
      errors: [...errors],
      emits: ['StudentRecordUpdated'],
      expectedRevision: true,
      examples: [
        {
          title: 'A quarter more time and a reader in exams',
          audience: 'admin',
          input: {
            tenantId: 'tn_abc123',
            personId: 'p_maria',
            part: 'accommodations',
            accommodations: [
              { kind: 'extra_time', extraTimePercent: 25 },
              { kind: 'reader', appliesTo: ['exams'] },
            ],
            revision: 0,
          },
        },
      ],
      runs: 'server',
    }),
    command({
      name: 'enrol.set_accommodation',
      context: 'C3',
      summary:
        'Add, change or remove one accommodation of a learner’s record at the revision of its accommodations (0 for the first): without an id a new one; with the id of one kept, its new form; remove: the id to take away. Structured as an exam applies it (S1-ASM): extra time in percent, text size, rest breaks, a reader, a scribe, a separate room… with where it applies and what of the measured skill it may change. Support staff (record.support) or a manager. Sealed like the rest of the record.',
      audiences: ['admin'],
      input: obj(
        {
          tenantId: TENANT_ID,
          personId: PERSON,
          accommodation,
          remove: str({ pattern: ENROL_ID.accommodation }),
          revision: REVISION,
        },
        ['tenantId', 'personId', 'revision'],
      ),
      output: obj({ record, accommodationId: str({ pattern: ENROL_ID.accommodation }), change: oneOf(['added', 'changed', 'removed']) }, [
        'record',
        'accommodationId',
        'change',
      ]),
      errors: [...errors],
      emits: ['AccommodationChanged'],
      expectedRevision: true,
      examples: [
        {
          title: 'A quarter more time in exams',
          audience: 'admin',
          input: {
            tenantId: 'tn_abc123',
            personId: 'p_maria',
            accommodation: { kind: 'extra_time', extraTimePercent: 25, appliesTo: ['exams'], basis: 'Report of 2026-11-02' },
            revision: 0,
          },
        },
      ],
      nextActions: ['assess.get_effective_accommodations'],
      runs: 'server',
    }),
    command({
      name: 'enrol.link_guardian',
      context: 'C3',
      summary:
        'Link a guardian to a learner’s record: their contact (sealed), relationship, parental responsibility, whether they receive reports and are an emergency contact, and the order to call them. With guardianId (a member of the tenant) they also get the relation guardian_of. With linkId, a change at its revision. The office, or a role in the learner’s unit.',
      audiences: ['admin'],
      input: obj(
        {
          tenantId: TENANT_ID,
          learnerId: PERSON,
          linkId: LINK_ID,
          guardianId: PERSON,
          contact,
          relationship: oneOf([...GUARDIAN_RELATIONSHIPS]),
          responsibility: bool(),
          receivesReports: bool(),
          emergency: bool(),
          priority: int({ minimum: 1, maximum: 9 }),
          revision: REVISION,
        },
        ['tenantId', 'learnerId', 'contact', 'relationship'],
      ),
      output: guardian,
      errors: [...errors],
      emits: ['GuardianLinked'],
      expectedRevision: true,
      examples: [
        {
          title: 'Maria’s mother',
          audience: 'admin',
          input: {
            tenantId: 'tn_abc123',
            learnerId: 'p_maria',
            guardianId: 'p_eleni',
            contact: { name: 'Eleni P.', phone: '+30 210 000 0000' },
            relationship: 'parent',
          },
        },
      ],
      runs: 'server',
    }),
  ];
}
