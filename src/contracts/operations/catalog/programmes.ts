/**
 * Programmes, courses with their ECTS credits and course registration (plan U1-PROG, docs/adr/093), context C3, on the
 * server (noema-api). The catalogue's three registration operations (enrol.check_eligibility, enrol_in_section,
 * drop_section) and those a programme with ECTS and a registration window needs to exist (docs/adr/093 "Operations"):
 * the catalogue of courses, programmes and admission, a class offered as a section, the settings of registration, and
 * a learner's progress (the read U1-GRAD builds on). Behind the tenant's switches `programmes` and `enrolment`.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, num, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { UNIT_ID_PATTERN } from '../../school.ts';
import { ENROL_ID, ENROL_LIMITS as EL, ENROLMENT_STATES, INVITABLE_ROLES, LIFECYCLE_ACTIONS } from '../../enrolment.ts';
import {
  CAPACITY_POLICIES,
  COURSE_COMPONENTS,
  COURSE_STATUSES,
  GROUP_KEY_PATTERN,
  PROGRAMME_CODE_PATTERN,
  PROGRAMME_COURSE_KINDS,
  PROGRAMME_ID,
  PROGRAMME_LIMITS as PL,
  REGISTRATION_PROBLEMS,
  REGISTRATION_RULES,
  REGISTRATION_SETTINGS,
} from '../../programmes.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const UNIT_ID = str({ pattern: UNIT_ID_PATTERN });
const COURSE_ID = str({ pattern: PROGRAMME_ID.course });
const PROGRAMME = str({ pattern: PROGRAMME_ID.programme });
const ENROLMENT_ID = str({ pattern: ENROL_ID.enrolment });
const APPLICATION_ID = str({ pattern: ENROL_ID.application });
const INTAKE_ID = str({ pattern: ENROL_ID.intake });
const PERSON = str({ minLength: 1, maxLength: 200 });
const CODE = str({ pattern: PROGRAMME_CODE_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const DAY = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const TERM_ID = str({ minLength: 1, maxLength: 80 });
const text = (max: number) => str({ minLength: 1, maxLength: max, pattern: '\\S' });
/** ECTS in halves (the domain checks the halves: the schemas' subset has no multipleOf) */
const ECTS = (min: number, max: number) => num({ minimum: min, maximum: max });
const REVISION = int({ minimum: 0 });
const errors = ['state.not_found', 'state.stale_revision', 'input.constraint'] as const;

const course = obj(
  {
    id: COURSE_ID,
    tenantId: TENANT_ID,
    code: CODE,
    title: str(),
    ects: num(),
    prerequisites: arr(COURSE_ID),
    unitId: UNIT_ID,
    components: arr(oneOf([...COURSE_COMPONENTS])),
    status: oneOf([...COURSE_STATUSES]),
    sections: arr(CLASS_ID),
    revision: int({ minimum: 1 }),
  },
  ['id', 'tenantId', 'code', 'title', 'ects', 'prerequisites', 'components', 'status', 'revision'],
);
const GROUP_KEY = str({ pattern: GROUP_KEY_PATTERN });
const programmeCourse = obj(
  {
    courseId: COURSE_ID,
    kind: oneOf([...PROGRAMME_COURSE_KINDS]),
    semester: int({ minimum: 1, maximum: PL.maxSemester }),
    group: GROUP_KEY,
  },
  ['courseId', 'kind'],
);
const group = obj(
  { key: GROUP_KEY, name: text(PL.maxTitle), minEcts: ECTS(0, PL.maxProgrammeEcts), maxEcts: ECTS(0, PL.maxProgrammeEcts) },
  ['key', 'name'],
);
const programme = obj(
  {
    id: PROGRAMME,
    tenantId: TENANT_ID,
    code: CODE,
    name: str(),
    unitId: UNIT_ID,
    ects: num(),
    maxTermEcts: num(),
    courses: arr(programmeCourse),
    groups: arr(group),
    status: oneOf([...COURSE_STATUSES]),
    revision: int({ minimum: 1 }),
  },
  ['id', 'tenantId', 'code', 'name', 'ects', 'maxTermEcts', 'courses', 'groups', 'status', 'revision'],
);
const window = obj({ opens: DAY, closes: DAY, dropUntil: DAY }, ['opens', 'closes']);
const reason = obj({ rule: oneOf([...REGISTRATION_RULES]), key: str(), params: { type: 'object' }, message: str() }, [
  'rule',
  'key',
  'params',
  'message',
]);
const eligibilityOut = obj(
  {
    classId: CLASS_ID,
    personId: PERSON,
    eligible: bool(),
    outcome: oneOf(['enrol', 'waitlist', 'refuse']),
    reasons: arr(reason),
    seats: obj({ capacity: int({ minimum: 0 }), taken: int({ minimum: 0 }), free: int({ minimum: 0 }) }, ['capacity', 'taken', 'free']),
    policy: oneOf([...CAPACITY_POLICIES]),
    window,
    termEcts: num(),
    termLimit: num(),
  },
  ['classId', 'personId', 'eligible', 'outcome', 'reasons', 'seats', 'policy', 'termEcts', 'termLimit'],
);
const enrolment = obj(
  {
    id: ENROLMENT_ID,
    tenantId: TENANT_ID,
    personId: PERSON,
    role: oneOf([...INVITABLE_ROLES]),
    classId: CLASS_ID,
    unitId: UNIT_ID,
    state: oneOf([...ENROLMENT_STATES]),
    from: WHEN,
    until: WHEN,
    suspendedUntil: WHEN,
    applicationId: APPLICATION_ID,
    previousId: ENROLMENT_ID,
    allowed: arr(oneOf([...LIFECYCLE_ACTIONS])),
    revision: int({ minimum: 1 }),
  },
  ['id', 'tenantId', 'personId', 'role', 'state', 'from', 'allowed', 'revision'],
);
// any JSON value: the key's own schema in the settings registry (src/contracts/settings/catalog.ts) checks it
const SETTING_VALUE = { description: 'the value, as the setting’s own schema in the settings registry takes it (null: taken away)' };

export const PROGRAMME_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'enrol.define_course',
    context: 'C3',
    summary: `Add a course to the institution's catalogue, or change one from the revision read: its code (once in the catalogue), title, ECTS credits (${String(PL.minCourseEcts)} to ${String(PL.maxCourseEcts)}, in halves) and the courses a learner must have completed first (never in a circle). Its kinds of work (lecture, lab, project, exam …; absent: unchanged). A retired course takes no new sections or registrations. The office, or a role that manages enrolments in the unit that keeps it.`,
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        courseId: COURSE_ID,
        revision: REVISION,
        code: CODE,
        title: text(PL.maxTitle),
        ects: ECTS(PL.minCourseEcts, PL.maxCourseEcts),
        prerequisites: arr(COURSE_ID, { maxItems: PL.maxPrerequisites }),
        unitId: UNIT_ID,
        components: arr(oneOf([...COURSE_COMPONENTS]), { maxItems: COURSE_COMPONENTS.length }),
        status: oneOf([...COURSE_STATUSES]),
      },
      ['tenantId', 'code', 'title', 'ects'],
    ),
    output: course,
    errors: [...errors],
    emits: ['CourseDefined'],
    expectedRevision: true,
    nextActions: ['enrol.offer_section', 'enrol.define_programme'],
    examples: [
      {
        title: 'Linear algebra, 6 ECTS, after Calculus I',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', code: 'MATH201', title: 'Linear algebra', ects: 6, prerequisites: ['co_calc101'] },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'enrol.list_courses',
    context: 'C3',
    summary:
      'The institution’s course catalogue, by code: each course’s credits, prerequisites and the classes offered as its sections. Any member.',
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ courses: arr(course) }, ['courses']),
    errors: ['state.not_found'],
    examples: [{ title: 'The catalogue', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'enrol.define_programme',
    context: 'C3',
    summary: `Define a programme of study, or change one from the revision read: its code, name, the ECTS it asks for in all (up to ${String(PL.maxProgrammeEcts)}), the most a learner registers for in one term (default ${String(PL.defaultTermEcts)}, up to ${String(PL.maxTermEcts)}) and its courses, each compulsory or elective, once, with the semester it is taken in and (an elective) its group; its elective groups with the credits each asks for (absent: unchanged). The office, or a role that manages enrolments in its unit.`,
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        programmeId: PROGRAMME,
        revision: REVISION,
        code: CODE,
        name: text(PL.maxTitle),
        ects: ECTS(1, PL.maxProgrammeEcts),
        maxTermEcts: ECTS(1, PL.maxTermEcts),
        courses: arr(programmeCourse, { maxItems: PL.maxProgrammeCourses }),
        groups: arr(group, { maxItems: PL.maxGroups }),
        unitId: UNIT_ID,
        status: oneOf([...COURSE_STATUSES]),
      },
      ['tenantId', 'code', 'name', 'ects', 'courses'],
    ),
    output: programme,
    errors: [...errors],
    emits: ['ProgrammeDefined'],
    expectedRevision: true,
    nextActions: ['enrol.admit_to_programme'],
    examples: [
      {
        title: 'A bachelor in mathematics',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          code: 'BSc-MATH',
          name: 'BSc Mathematics',
          ects: 240,
          courses: [{ courseId: 'co_calc101', kind: 'compulsory' }],
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'enrol.list_programmes',
    context: 'C3',
    summary: 'The institution’s programmes of study, by code, with their credits, term limit and courses. Any member.',
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ programmes: arr(programme) }, ['programmes']),
    errors: ['state.not_found'],
    examples: [{ title: 'Our programmes', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'enrol.admit_to_programme',
    context: 'C3',
    summary:
      'Admit a learner of the institution to a programme (its term limit and window then apply to them). Admitting again while they are in it answers already. The office, or a role that manages enrolments in the programme’s unit.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID, programmeId: PROGRAMME, personId: PERSON }, ['tenantId', 'programmeId', 'personId']),
    output: obj({ programmeId: PROGRAMME, personId: PERSON, status: oneOf(['admitted', 'already']), from: WHEN }, [
      'programmeId',
      'personId',
      'status',
    ]),
    errors: [...errors],
    emits: ['ProgrammeAdmitted'],
    idempotent: true,
    examples: [
      { title: 'Admit a student', audience: 'admin', input: { tenantId: 'tn_abc123', programmeId: 'pg_bscmath', personId: 'p_42' } },
    ],
    runs: 'server',
  }),
  command({
    name: 'enrol.offer_section',
    context: 'C3',
    summary:
      'Offer a class as a section of a course, for a term of the calendar, with its places (an intake of the enrolment office: it counts the running enrolments and open offers, and keeps the waitlist), or change the places, term or course from the revision read. The office, or a role that manages enrolments where the class counts.',
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        courseId: COURSE_ID,
        places: int({ minimum: 0, maximum: EL.maxPlaces }),
        termId: TERM_ID,
        offerDays: int({ minimum: 1, maximum: EL.maxOfferDays }),
        revision: REVISION,
      },
      ['tenantId', 'classId', 'courseId', 'places'],
    ),
    output: obj(
      {
        classId: CLASS_ID,
        courseId: COURSE_ID,
        intakeId: INTAKE_ID,
        termId: TERM_ID,
        places: int({ minimum: 0 }),
        revision: int({ minimum: 1 }),
      },
      ['classId', 'courseId', 'intakeId', 'places', 'revision'],
    ),
    errors: [...errors],
    emits: ['SectionOffered'],
    expectedRevision: true,
    nextActions: ['enrol.set_registration_setting', 'enrol.check_eligibility'],
    examples: [
      {
        title: 'Section A of Linear algebra, 40 seats',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', classId: 'cl_la2027a', courseId: 'co_math201', places: 40 },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'enrol.set_registration_setting',
    context: 'C3',
    summary:
      'Set a setting of registration for the institution, a programme or a section: enrolment.window (the days registration is open, both included, in the institution’s time zone, and the last day to drop; none set: registration is closed), enrolment.capacity_policy (a full section refuses: hard; puts the learner on its waitlist: waitlist; or takes more first: overbook_percent) or enrolment.overbook_percent. A value null takes it away; a lock binds the levels below. The narrowest level set wins, as the settings registry resolves it. The office.',
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        key: oneOf([...REGISTRATION_SETTINGS]),
        level: oneOf(['tenant', 'programme', 'section']),
        target: str({ minLength: 1, maxLength: 80 }),
        value: SETTING_VALUE,
        lock: bool(),
      },
      ['tenantId', 'key', 'level', 'value'],
    ),
    output: obj({ key: oneOf([...REGISTRATION_SETTINGS]), level: str(), target: str(), value: SETTING_VALUE, lock: bool(), setAt: WHEN }, [
      'key',
      'level',
      'target',
      'value',
      'lock',
      'setAt',
    ]),
    errors: [...errors],
    emits: ['RegistrationSettingSet'],
    examples: [
      {
        title: 'Registration for the autumn term',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          key: 'enrolment.window',
          level: 'tenant',
          value: { opens: '2027-09-01', closes: '2027-09-14', dropUntil: '2027-09-28' },
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'enrol.check_eligibility',
    context: 'C3',
    summary:
      'Whether a learner may register in a section now, and why not: every reason (the registration window, a retired course, already registered or completed, a prerequisite not completed, the term’s ECTS over the programme’s limit, a full section), each with its rule and the words’ key; the seats as the capacity policy counts them; and what registering would do (enrol, waitlist or refuse). For oneself; the office for any learner.',
    audiences: ['learner', 'admin', 'agent'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, personId: PERSON }, ['tenantId', 'classId']),
    output: eligibilityOut,
    errors: ['state.not_found', 'input.constraint'],
    examples: [{ title: 'May I take Linear algebra?', audience: 'learner', input: { tenantId: 'tn_abc123', classId: 'cl_la2027a' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'enrol.enrol_in_section',
    context: 'C3',
    summary:
      'Register in a section of a course: within the registration window, with every prerequisite completed, within the term’s ECTS limit, while a seat is free — the seats are counted under the section’s lock, so two learners for the last seat never both get it, and a seat others wait for is theirs, not a newcomer’s. A full section under the policy waitlist puts the learner on its waitlist, behind everyone waiting (they are offered a seat that frees up). One registration of a learner at a time. A refusal says why (input.constraint, params.rule and params.rules). For oneself; the office registers any learner.',
    audiences: ['learner', 'admin'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, personId: PERSON }, ['tenantId', 'classId']),
    output: obj(
      {
        status: oneOf(['enrolled', 'waitlisted']),
        enrolment,
        applicationId: APPLICATION_ID,
        waitlistPosition: int({ minimum: 1 }),
        courseId: COURSE_ID,
        ects: num(),
      },
      ['status', 'courseId', 'ects'],
    ),
    errors: [...errors, 'dependency.unavailable'],
    emits: ['EnrolmentActivated', 'RegistrationWaitlisted'],
    nextActions: ['enrol.drop_section', 'enrol.get_programme_progress'],
    examples: [
      { title: 'Register in Linear algebra, section A', audience: 'learner', input: { tenantId: 'tn_abc123', classId: 'cl_la2027a' } },
    ],
    runs: 'server',
  }),
  command({
    name: 'enrol.drop_section',
    context: 'C3',
    summary:
      'Drop a section within the drop period (the window’s last day to drop, else its close): the enrolment ends dropped and never counts as taken; its history keeps the line, the reason sealed. After the drop period the office withdraws the learner instead (enrol.withdraw), which stays on the record. For oneself; the office for any learner.',
    audiences: ['learner', 'admin'],
    input: obj({ tenantId: TENANT_ID, enrolmentId: ENROLMENT_ID, revision: REVISION, reason: text(EL.maxReason) }, [
      'tenantId',
      'enrolmentId',
      'revision',
    ]),
    output: obj({ enrolment, courseId: COURSE_ID }, ['enrolment', 'courseId']),
    errors: [...errors, 'dependency.unavailable'],
    emits: ['EnrolmentDropped'],
    expectedRevision: true,
    examples: [{ title: 'Drop a course', audience: 'learner', input: { tenantId: 'tn_abc123', enrolmentId: 'en_abc123', revision: 1 } }],
    runs: 'server',
  }),
  query({
    name: 'enrol.get_programme_progress',
    context: 'C3',
    summary:
      'A learner’s programmes, every course they registered for (running, completed, dropped or ended otherwise), the courses completed and the ECTS earned, and per programme the compulsory courses still to complete. For oneself; their guardians, the office and a role in a unit of theirs too. With the institution’s registration window in force (registrationWindow), so a learner’s pages open on the term it registers for.',
    audiences: ['learner', 'guardian', 'admin', 'agent'],
    input: obj({ tenantId: TENANT_ID, personId: PERSON }, ['tenantId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        personId: PERSON,
        programmes: arr(
          obj({ programmeId: PROGRAMME, code: CODE, ects: num(), from: WHEN, until: WHEN, compulsoryLeft: arr(COURSE_ID) }, [
            'programmeId',
            'from',
          ]),
        ),
        courses: arr(
          obj(
            {
              courseId: COURSE_ID,
              code: CODE,
              ects: num(),
              classId: CLASS_ID,
              enrolmentId: ENROLMENT_ID,
              termId: TERM_ID,
              state: oneOf([...ENROLMENT_STATES]),
              completed: bool(),
              from: WHEN,
              until: WHEN,
            },
            ['courseId', 'code', 'ects', 'classId', 'enrolmentId', 'state', 'completed', 'from'],
          ),
        ),
        completed: arr(COURSE_ID),
        ectsEarned: num(),
        registrationWindow: window,
      },
      ['tenantId', 'personId', 'programmes', 'courses', 'completed', 'ectsEarned'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'How far am I?', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'enrol.list_sections',
    context: 'C3',
    summary:
      'The sections offered (of a term, or of a course, or all): each with its course, term, the class’s title, its weekly slots and who teaches it, its places and the seats taken and free (a seat someone waits for is not free), and its capacity policy; the office also reads how many wait. What a member reads to choose a section (docs/adr/103). Any member.',
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID, termId: TERM_ID, courseId: COURSE_ID }, ['tenantId']),
    output: obj(
      {
        sections: arr(
          obj(
            {
              classId: CLASS_ID,
              courseId: COURSE_ID,
              termId: TERM_ID,
              title: str(),
              slots: arr(obj({ weekday: int({ minimum: 1, maximum: 7 }), starts: str(), ends: str() }, ['weekday', 'starts', 'ends'])),
              teacherIds: arr(PERSON),
              places: int({ minimum: 0 }),
              taken: int({ minimum: 0 }),
              free: int({ minimum: 0 }),
              waiting: int({ minimum: 0 }),
              policy: oneOf([...CAPACITY_POLICIES]),
            },
            ['classId', 'courseId', 'title', 'slots', 'teacherIds', 'places', 'taken', 'free', 'policy'],
          ),
        ),
      },
      ['sections'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'This term’s sections', audience: 'learner', input: { tenantId: 'tn_abc123', termId: 'tm_2027s' } }],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'enrol.get_registration_settings',
    context: 'C3',
    summary:
      'The settings of registration kept for the institution, its programmes and sections (enrolment.window, enrolment.capacity_policy, enrolment.overbook_percent), each with its level, target and lock, and what holds for the institution as a whole. The office.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj(
      {
        settings: arr(
          obj(
            {
              key: oneOf([...REGISTRATION_SETTINGS]),
              level: oneOf(['tenant', 'programme', 'section']),
              target: str(),
              value: SETTING_VALUE,
              lock: bool(),
              setAt: WHEN,
            },
            ['key', 'level', 'target', 'value', 'lock', 'setAt'],
          ),
        ),
        effective: obj({ window, policy: oneOf([...CAPACITY_POLICIES]), overbookPercent: num() }, ['policy', 'overbookPercent']),
      },
      ['settings', 'effective'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'When registration opens', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'enrol.list_registrations',
    context: 'C3',
    summary:
      'Who registered for the sections (of a term, or all) and who waits: per learner, the sections they are registered in and their ECTS for the term with their limit, and the sections they wait for (with their place in line). The office.' +
      ` A page of ${String(PL.registrationsPage)} learners at a time, by person id after the cursor (after; next while more), with each learner's problems (over the ECTS limit, waiting, two sections at the same time; with a term, also a programme's learner with no course in it), how many learners there are and how many have a problem; only those with a problem (problems), or only one section's people (classId), when asked.`,
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID, termId: TERM_ID, classId: CLASS_ID, problems: bool(), after: PERSON }, ['tenantId']),
    output: obj(
      {
        learners: arr(
          obj(
            {
              personId: PERSON,
              programmeIds: arr(PROGRAMME),
              ects: num(),
              limit: num(),
              sections: arr(
                obj({ classId: CLASS_ID, courseId: COURSE_ID, enrolmentId: ENROLMENT_ID }, ['classId', 'courseId', 'enrolmentId']),
              ),
              waiting: arr(
                obj({ classId: CLASS_ID, courseId: COURSE_ID, applicationId: APPLICATION_ID, position: int({ minimum: 1 }), since: WHEN }, [
                  'classId',
                  'courseId',
                  'applicationId',
                  'position',
                  'since',
                ]),
              ),
              problems: arr(oneOf([...REGISTRATION_PROBLEMS])),
            },
            ['personId', 'programmeIds', 'ects', 'limit', 'sections', 'waiting', 'problems'],
          ),
        ),
        total: int({ minimum: 0 }),
        withProblems: int({ minimum: 0 }),
        next: PERSON,
      },
      ['learners', 'total', 'withProblems'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'Registrations this term', audience: 'admin', input: { tenantId: 'tn_abc123', termId: 'tm_2027s' } }],
    runs: 'server',
  }),
];
