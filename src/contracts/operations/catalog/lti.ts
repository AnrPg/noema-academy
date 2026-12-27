/**
 * LTI 1.3 Advantage (plan U1-LTI, docs/adr/092), on the server (noema-api), context C20: a tenant's managers register the
 * learning platforms that launch Noema Academy as a tool; a launch (OIDC third-party login, then the platform's signed
 * id_token at `/lti/v1/launch`) signs the platform's user in and brings them here, where integ.lti_launch takes it into
 * their class; a teacher answers a deep-linking request with the class or its assignments (a signed response the
 * platform takes back); a class's teachers send its released grades to the platform's gradebook (AGS scores, sent by the
 * worker with retry) and read the course's roster on the platform (NRPS). The tenant's switch `lti`. People's own
 * operations: not over MCP, an agent or a service is refused.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { ASSIGNMENT_ID_PATTERN } from '../../assignments.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import {
  LTI_ID_PATTERN,
  LTI_LAUNCH_ID_PATTERN,
  LTI_LIMITS as L,
  LTI_LINE_ITEM_ID_PATTERN,
  LTI_MESSAGE_TYPES,
  LTI_PLATFORM_ID_PATTERN,
  PLATFORM_STATUSES,
  ROSTER_TRIGGERS,
  SCORE_STATUSES,
} from '../../lti.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const PLATFORM_ID = str({ pattern: LTI_PLATFORM_ID_PATTERN });
const LAUNCH_ID = str({ pattern: LTI_LAUNCH_ID_PATTERN });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const ASSIGNMENT_ID = str({ pattern: ASSIGNMENT_ID_PATTERN });
const PLAN_DIGEST = str({ pattern: '^[0-9a-f]{64}$' });
const LTI_ID = str({ pattern: LTI_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const HTTPS = str({ maxLength: L.maxUrl, pattern: '^https://\\S+$' });
const URL_ = str({ maxLength: L.maxUrl, pattern: '^https?://\\S+$' });
const text = (max: number): ReturnType<typeof str> => str({ minLength: 1, maxLength: max, pattern: '\\S' });
const STAFF = ['admin', 'teacher'] as const;

const platform = obj(
  {
    platformId: PLATFORM_ID,
    tenantId: TENANT_ID,
    issuer: str(),
    clientId: str(),
    authLoginUrl: str(),
    authTokenUrl: str(),
    jwksUrl: str(),
    tokenAudience: str(),
    deploymentIds: arr(str()),
    status: oneOf([...PLATFORM_STATUSES]),
    revision: int({ minimum: 1 }),
    createdAt: WHEN,
    updatedAt: WHEN,
    /** what the platform's administrator types in for the tool */
    tool: obj({ loginUrl: str(), launchUrl: str(), deepLinkUrl: str(), jwksUrl: str(), redirectUris: arr(str()), keysReady: bool() }, [
      'loginUrl',
      'launchUrl',
      'deepLinkUrl',
      'jwksUrl',
      'redirectUris',
      'keysReady',
    ]),
  },
  ['platformId', 'tenantId', 'issuer', 'clientId', 'deploymentIds', 'status', 'revision', 'tool'],
);

const target = obj({ kind: oneOf(['class', 'assignment', 'home']), classId: CLASS_ID, assignmentId: ASSIGNMENT_ID }, ['kind']);

const item = obj(
  {
    kind: oneOf(['class', 'assignment']),
    assignmentId: ASSIGNMENT_ID,
    title: text(L.maxTitle),
    /** ask the platform to make a gradebook column for it (assignments only) */
    lineItem: bool(),
    scoreMaximum: int({ minimum: 1, maximum: 100_000 }),
    /** the platform opens it in a new tab, not inside its page */
    newTab: bool(),
  },
  ['kind'],
);

const count = int({ minimum: 0 });
const tool = obj({ loginUrl: str(), launchUrl: str(), deepLinkUrl: str(), jwksUrl: str(), redirectUris: arr(str()), keysReady: bool() }, [
  'loginUrl',
  'launchUrl',
  'deepLinkUrl',
  'jwksUrl',
  'redirectUris',
  'keysReady',
]);
const health = obj(
  {
    people: count,
    lastLaunchAt: WHEN,
    courses: count,
    gradeCourses: count,
    rosterCourses: count,
    rosterSyncing: count,
    lastRosterAt: WHEN,
    lastRosterError: str({ maxLength: 80 }),
    picks: count,
    lineItems: count,
    pending: count,
    failed: count,
    sent: count,
    oldestPendingAt: WHEN,
    lastSentAt: WHEN,
    /** the classes with refused or waiting grades, most refused first (at most five), to open their gradebook */
    gradeClasses: arr(
      obj({ classId: CLASS_ID, title: str({ maxLength: 200 }), failed: count, pending: count }, ['classId', 'title', 'failed', 'pending']),
    ),
  },
  [
    'people',
    'courses',
    'gradeCourses',
    'rosterCourses',
    'rosterSyncing',
    'picks',
    'lineItems',
    'pending',
    'failed',
    'sent',
    'gradeClasses',
  ],
);
const person2 = obj({ personId: PERSON, role: oneOf(['teacher', 'learner']) }, ['personId', 'role']);

export const LTI_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'integ.register_lti_platform',
    context: 'C20',
    summary:
      'Register a learning platform (an LMS such as Moodle, Canvas, Blackboard or Brightspace) that launches Noema Academy as an LTI 1.3 tool, or change one: its issuer and our client id there, its OIDC authorisation endpoint, its OAuth 2.0 token endpoint, its JWKS and the deployment ids this tenant answers for. The answer gives what the platform’s administrator types in for the tool (login URL, launch and redirect URLs, the tool’s JWKS). Launches act for the owner who registers it last (people, classes and enrolments the launches make); a token’s address stands only for an account made by this tenant’s launches or by its own SSO, never for one with a password or another sign-in. The other owners are notified. disabled: no launch is taken, the links stay. A tenant’s owner (an admin who is no owner is refused: not_owner).',
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        platformId: PLATFORM_ID,
        issuer: text(L.maxUrl),
        clientId: text(255),
        authLoginUrl: HTTPS,
        authTokenUrl: HTTPS,
        jwksUrl: HTTPS,
        tokenAudience: text(L.maxUrl),
        deploymentIds: arr(LTI_ID, { minItems: 1, maxItems: L.maxDeployments }),
        status: oneOf([...PLATFORM_STATUSES]),
        revision: int({ minimum: 1 }),
      },
      ['tenantId', 'issuer', 'clientId', 'authLoginUrl', 'authTokenUrl', 'jwksUrl', 'deploymentIds'],
    ),
    output: platform,
    errors: ['state.not_found', 'state.stale_revision', 'input.constraint'],
    emits: ['LtiPlatformRegistered'],
    expectedRevision: true,
    idempotent: false,
    examples: [
      {
        title: 'The university’s Moodle',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          issuer: 'https://moodle.uni.example',
          clientId: 'Xy12abCD',
          authLoginUrl: 'https://moodle.uni.example/mod/lti/auth.php',
          authTokenUrl: 'https://moodle.uni.example/mod/lti/token.php',
          jwksUrl: 'https://moodle.uni.example/mod/lti/certs.php',
          deploymentIds: ['1'],
        },
      },
    ],
    nextActions: ['integ.lti_launch'],
    runs: 'server',
  }),
  command({
    name: 'integ.lti_launch',
    context: 'C20',
    summary:
      'Take a launch from a learning platform, as the person it signed in (the launch page of /lti/v1/launch gives its launchId with their session): they join the class linked to the platform’s course (made the first time) with the role the platform gives them (teacher or learner, never a manager), the course’s grade and roster services are noted, and the answer says where to go — the class, one of its assignments, or, for a teacher’s deep-linking request, the choice of what to link (integ.lti_deep_link). A launch is taken once, within 10 minutes.',
    audiences: ['learner', 'teacher'],
    input: obj({ tenantId: TENANT_ID, launchId: LAUNCH_ID }, ['tenantId', 'launchId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        launchId: LAUNCH_ID,
        messageType: oneOf([...LTI_MESSAGE_TYPES]),
        role: oneOf(['teacher', 'learner']),
        classId: CLASS_ID,
        target,
        /** the person's first time in this course (or, with no course, at this platform): the launch page welcomes them */
        firstTime: bool(),
        /** where it shows: a new tab (the teacher's choice, or the platform's) or inside the platform's page */
        presentation: oneOf(['window', 'iframe']),
        deepLinking: obj({ acceptTypes: arr(str()), acceptMultiple: bool(), deadline: WHEN }, [
          'acceptTypes',
          'acceptMultiple',
          'deadline',
        ]),
        returnUrl: URL_,
        /** the platform as the tenant registered it: the app names it from this, never from an address (review 2 S2-R2-06) */
        issuer: URL_,
        /** the course lets Noema send grades back (the launch's AGS score scope) */
        gradesBack: bool(),
        /** what the platform shared about the person at this launch (its name and e-mail claims), for the welcome */
        shared: obj({ name: text(200), email: text(320) }, []),
      },
      ['tenantId', 'launchId', 'messageType', 'role', 'target', 'firstTime', 'presentation', 'issuer', 'gradesBack'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LtiLaunched'],
    idempotent: false,
    examples: [{ title: 'Opened from the LMS', audience: 'learner', input: { tenantId: 'tn_abc123', launchId: 'll_abcdef12' } }],
    nextActions: ['integ.lti_deep_link'],
    runs: 'server',
  }),
  command({
    name: 'integ.lti_deep_link',
    context: 'C20',
    summary:
      'Answer a teacher’s deep-linking request from a learning platform with what to place in the course: the class itself, or assignments of it (each may ask the platform for a gradebook column, scoreMaximum points). The answer is the response signed with the tool’s key (jwt) and the platform’s return URL it is posted to (returnUrl; formUrl posts it for the app). Once per request, within an hour.',
    audiences: ['teacher'],
    input: obj({ tenantId: TENANT_ID, launchId: LAUNCH_ID, items: arr(item, { minItems: 1, maxItems: L.maxItems }) }, [
      'tenantId',
      'launchId',
      'items',
    ]),
    output: obj({ tenantId: TENANT_ID, launchId: LAUNCH_ID, returnUrl: URL_, formUrl: URL_, jwt: str(), items: int({ minimum: 1 }) }, [
      'tenantId',
      'launchId',
      'returnUrl',
      'formUrl',
      'jwt',
      'items',
    ]),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LtiDeepLinkCreated'],
    idempotent: false,
    examples: [
      {
        title: 'Link the essay',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          launchId: 'll_abcdef12',
          items: [{ kind: 'assignment', assignmentId: 'as_essay01', lineItem: true }],
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'integ.lti_post_score',
    context: 'C20',
    summary:
      'Send an assignment’s released grades to the learning platform’s gradebook (LTI AGS scores): for each learner of the class who came from the platform (or those named), their latest grade of the assignment in the gradebook goes out; the platform’s column is the one deep linking made, or one made for it. The worker sends them and tries again when the platform does not answer. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        assignmentId: ASSIGNMENT_ID,
        learnerIds: arr(PERSON, { minItems: 1, maxItems: 1000 }),
      },
      ['tenantId', 'classId', 'assignmentId'],
    ),
    output: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        assignmentId: ASSIGNMENT_ID,
        lineItemId: str({ pattern: LTI_LINE_ITEM_ID_PATTERN }),
        queued: int({ minimum: 0 }),
        /** learners with no grade of it, or not from the platform */
        skipped: int({ minimum: 0 }),
      },
      ['tenantId', 'classId', 'assignmentId', 'lineItemId', 'queued', 'skipped'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['ScorePosted'],
    idempotent: false,
    examples: [
      {
        title: 'Grades of the essay to Moodle',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_maths01', assignmentId: 'as_essay01' },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'integ.lti_members',
    context: 'C20',
    summary:
      'Who the learning platform says is in the course linked to a class (LTI NRPS): each member’s platform id, roles mapped to teacher or learner (none: a mentor such as a parent, a content developer or an administrator of the course, who has no place in the class), their status there, and whether they are linked to someone here (personId) and enrolled in the class. Names and addresses stay on the platform. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID }, ['tenantId', 'classId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        platformId: PLATFORM_ID,
        contextId: LTI_ID,
        members: arr(
          obj(
            {
              userId: str(),
              role: oneOf(['teacher', 'learner', 'none']),
              status: oneOf(['Active', 'Inactive', 'Deleted']),
              personId: PERSON,
              enrolled: bool(),
            },
            ['userId', 'role', 'status', 'enrolled'],
          ),
        ),
        complete: bool(),
      },
      ['tenantId', 'classId', 'platformId', 'contextId', 'members', 'complete'],
    ),
    errors: ['state.not_found', 'input.constraint', 'dependency.unavailable'],
    timeoutMs: 30_000,
    examples: [{ title: 'Who is in the Moodle course', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_maths01' } }],
    runs: 'server',
  }),
  query({
    name: 'integ.list_lti_platforms',
    context: 'C20',
    summary:
      'The learning platforms the tenant registered, each with its deployments, what its administrator types in for the tool, and how it is doing: people who launched in the last 7 days and the last launch, linked courses (with a gradebook and with a class-list service, and those whose class list follows the platform, with the last sync and its error), deep-linking requests answered in the last day, gradebook columns, and the grades sent, waiting (the oldest) and failed. A tenant’s owner or admin.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        keysReady: bool(),
        tool,
        platforms: arr(
          obj(
            {
              platformId: PLATFORM_ID,
              tenantId: TENANT_ID,
              issuer: str(),
              clientId: str(),
              authLoginUrl: str(),
              authTokenUrl: str(),
              jwksUrl: str(),
              tokenAudience: str(),
              deploymentIds: arr(str()),
              status: oneOf([...PLATFORM_STATUSES]),
              revision: int({ minimum: 1 }),
              createdAt: WHEN,
              updatedAt: WHEN,
              tool,
              registrarActive: bool(),
              health,
            },
            ['platformId', 'tenantId', 'issuer', 'clientId', 'deploymentIds', 'status', 'revision', 'tool', 'registrarActive', 'health'],
          ),
        ),
      },
      ['tenantId', 'keysReady', 'tool', 'platforms'],
    ),
    errors: ['input.constraint'],
    examples: [{ title: 'Is Moodle working?', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['integ.register_lti_platform'],
    runs: 'server',
  }),
  query({
    name: 'integ.lti_class_status',
    context: 'C20',
    summary:
      'What a class’s link to a learning platform course carries: whether it is linked (and to which platform and course), its gradebook and class-list services, whether its class list follows the platform and the log of its last syncs, its gradebook columns, and the latest grade sent of each learner for each column (sent, waiting with its next try, or failed with what the platform answered). A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID }, ['tenantId', 'classId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        linked: bool(),
        platformId: PLATFORM_ID,
        issuer: str(),
        contextId: LTI_ID,
        grades: bool(),
        roster: bool(),
        rosterSync: bool(),
        rosterLog: arr(
          obj({ at: WHEN, trigger: oneOf([...ROSTER_TRIGGERS]), joined: count, left: count, same: count, waiting: count, error: str() }, [
            'at',
            'trigger',
            'joined',
            'left',
            'same',
            'waiting',
          ]),
        ),
        lineItems: arr(
          obj(
            {
              lineItemId: str({ pattern: LTI_LINE_ITEM_ID_PATTERN }),
              assignmentId: ASSIGNMENT_ID,
              label: str(),
              scoreMaximum: int({ minimum: 1 }),
              made: bool(),
            },
            ['lineItemId', 'assignmentId', 'label', 'scoreMaximum', 'made'],
          ),
        ),
        scores: arr(
          obj(
            {
              learnerId: PERSON,
              assignmentId: ASSIGNMENT_ID,
              status: oneOf([...SCORE_STATUSES]),
              /** basis points of the column's maximum (0–10 000) */
              score: int({ minimum: 0, maximum: 10_000 }),
              attempts: count,
              nextAt: WHEN,
              httpStatus: int(),
              error: str(),
              updatedAt: WHEN,
            },
            ['learnerId', 'assignmentId', 'status', 'score', 'attempts', 'updatedAt'],
          ),
        ),
      },
      ['tenantId', 'classId', 'linked'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    examples: [{ title: 'Grades on their way to Moodle', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_maths01' } }],
    nextActions: ['integ.lti_post_score', 'integ.lti_apply_members'],
    runs: 'server',
  }),
  command({
    name: 'integ.lti_apply_members',
    context: 'C20',
    summary:
      'Bring a class’s list in line with its learning platform course (LTI NRPS): members active there who launched once join with the role the platform gives them; people linked to the platform whom it lists as inactive or deleted, or no more, leave (their enrolment ends with its history; people added here are never touched); members who have not launched yet wait for their first launch. dryRun: the plan only, nothing changes; its planDigest fingerprints the joins and leaves. kept: those in both, who stay. expectedPlan: apply only that plan — when the platform’s list has moved since the preview nothing changes and the refusal plan_changed carries the new digest (preview again). Each sync is kept in the course’s log. A teacher of the class or a manager; it acts as the manager the platform’s launches act for.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, dryRun: bool(), expectedPlan: PLAN_DIGEST }, ['tenantId', 'classId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        status: oneOf(['preview', 'applied']),
        joined: arr(person2),
        left: arr(person2),
        kept: arr(person2),
        same: count,
        waiting: count,
        complete: bool(),
        planDigest: PLAN_DIGEST,
      },
      ['tenantId', 'classId', 'status', 'joined', 'left', 'kept', 'same', 'waiting', 'complete', 'planDigest'],
    ),
    errors: ['state.not_found', 'input.constraint', 'dependency.unavailable'],
    emits: ['LtiRosterSynced'],
    idempotent: false,
    timeoutMs: 30_000,
    examples: [{ title: 'What would change', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_maths01', dryRun: true } }],
    runs: 'server',
  }),
  command({
    name: 'integ.set_lti_roster_sync',
    context: 'C20',
    summary:
      'Let a class’s list follow its learning platform course by itself (on): the worker syncs it each night, and a launch into the course syncs it when its last sync is older than an hour; each sync is kept in the course’s log (integ.lti_class_status). off: only by hand (integ.lti_apply_members). A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, on: bool() }, ['tenantId', 'classId', 'on']),
    output: obj({ tenantId: TENANT_ID, classId: CLASS_ID, rosterSync: bool() }, ['tenantId', 'classId', 'rosterSync']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LtiRosterSyncSet'],
    idempotent: true,
    examples: [{ title: 'Follow Moodle', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_maths01', on: true } }],
    runs: 'server',
  }),
];
