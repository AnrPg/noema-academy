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
} from '../../lti.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const PLATFORM_ID = str({ pattern: LTI_PLATFORM_ID_PATTERN });
const LAUNCH_ID = str({ pattern: LTI_LAUNCH_ID_PATTERN });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const ASSIGNMENT_ID = str({ pattern: ASSIGNMENT_ID_PATTERN });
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
  },
  ['kind'],
);

export const LTI_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'integ.register_lti_platform',
    context: 'C20',
    summary:
      'Register a learning platform (an LMS such as Moodle, Canvas, Blackboard or Brightspace) that launches Noema Academy as an LTI 1.3 tool, or change one: its issuer and our client id there, its OIDC authorisation endpoint, its OAuth 2.0 token endpoint, its JWKS and the deployment ids this tenant answers for. The answer gives what the platform’s administrator types in for the tool (login URL, launch and redirect URLs, the tool’s JWKS). Launches act for the manager who registers it last (people, classes and enrolments the launches make). disabled: no launch is taken, the links stay. A tenant’s owner or admin.',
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
        deepLinking: obj({ acceptTypes: arr(str()), acceptMultiple: bool(), deadline: WHEN }, [
          'acceptTypes',
          'acceptMultiple',
          'deadline',
        ]),
        returnUrl: URL_,
      },
      ['tenantId', 'launchId', 'messageType', 'role', 'target'],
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
      'Who the learning platform says is in the course linked to a class (LTI NRPS): each member’s platform id, roles mapped to teacher or learner, their status there, and whether they are linked to someone here (personId) and enrolled in the class. Names and addresses stay on the platform. A teacher of the class or a manager.',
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
              role: oneOf(['teacher', 'learner']),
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
];
