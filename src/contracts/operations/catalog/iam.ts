/**
 * Authorisation (plan I1-AUTHZ, docs/adr/015): the built-in roles, and service principals — identities of a tenant that
 * work without a person signed in (a scheduled job, an institution's agent), each answered for by a sponsor and allowed
 * only what its grants say, until they expire. Context C1, on the server (noema-api).
 */
import { command, query } from '../define.ts';
import { arr, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { ACTIONS, RELATIONS, UNIT_ACTIONS } from '../../authz.ts';
import { ROLES } from '../../tenancy.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const SP_ID = str({ pattern: '^sp_[A-Za-z0-9_-]{6,64}$' });
const GRANT_ID = str({ pattern: '^gr_[A-Za-z0-9_-]{6,64}$' });
const UNIT_ID = str({ pattern: '^ou_[A-Za-z0-9_-]{6,64}$' });
// an ISO 8601 time with its zone (e.g. 2027-06-30T00:00:00Z)
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const action = oneOf([...ACTIONS]);
const PERSON = str({ minLength: 1, maxLength: 200 });
const role = oneOf([...ROLES]);
/** a member's own name in the tenant: what the people who may see them read instead of an id */
const DISPLAY_NAME = str({ minLength: 1, maxLength: 80, pattern: '\\S' });
const relationKind = oneOf([...RELATIONS]);
const relationView = obj({ kind: relationKind, from: PERSON, to: PERSON, since: WHEN }, ['kind', 'from', 'to', 'since']);
const STAFF_AUDIENCES = ['admin', 'teacher', 'agent'] as const;

const servicePrincipal = obj(
  {
    id: SP_ID,
    tenantId: TENANT_ID,
    name: str({ minLength: 1, maxLength: 120 }),
    sponsorId: str(),
    status: oneOf(['active', 'disabled']),
    createdAt: WHEN,
    expiresAt: WHEN,
    revision: int({ minimum: 1 }),
  },
  ['id', 'tenantId', 'name', 'sponsorId', 'status', 'createdAt', 'revision'],
);

export const IAM_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'iam.list_roles',
    context: 'C1',
    summary:
      'The built-in roles and what each may do: everywhere in the tenant, or only towards the people it stands in a relation to (teacher_of, guardian_of, co_teacher). With tenantId, also the roles that may be given in a unit of that school — the built-in unit roles and the tenant’s own (iam.define_role) — with the unit actions each allows there and below.',
    audiences: ['learner', 'teacher', 'admin', 'guardian', 'agent', 'service'],
    input: obj({ tenantId: TENANT_ID }),
    output: obj(
      {
        roles: arr(
          obj(
            {
              role: oneOf([...ROLES]),
              summary: str(),
              permissions: arr(obj({ action, via: arr(oneOf([...RELATIONS])) }, ['action'])),
            },
            ['role', 'summary', 'permissions'],
          ),
        ),
        unitRoles: arr(
          obj(
            {
              role: str({ pattern: '^(admin|teacher|staff|rl_[A-Za-z0-9_-]{6,64})$' }),
              name: str(),
              builtin: { type: 'boolean' },
              actions: arr(oneOf([...UNIT_ACTIONS])),
              revision: int({ minimum: 1 }),
            },
            ['role', 'name', 'builtin', 'actions'],
          ),
        ),
      },
      ['roles'],
    ),
    examples: [{ title: 'What may a guardian see?', audience: 'guardian', input: {} }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.create_service_principal',
    context: 'C1',
    summary:
      'Create a service principal for a tenant (an identity for a scheduled job or an agent of the institution). Only an owner or admin, who becomes its sponsor; it may do nothing until granted.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, name: str({ minLength: 1, maxLength: 120, pattern: '\\S' }), expiresAt: WHEN }, ['tenantId', 'name']),
    output: servicePrincipal,
    errors: ['state.not_found', 'input.invalid'],
    emits: ['ServicePrincipalCreated'],
    examples: [
      {
        title: 'An identity for the nightly class report',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', name: 'Nightly class report' },
      },
    ],
    nextActions: ['iam.issue_grant'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.issue_grant',
    context: 'C1',
    summary:
      'Allow a service principal some actions in its tenant, until a time. Only an owner or admin, and only actions the issuer may do themselves.',
    audiences: ['admin', 'teacher'],
    input: obj({ servicePrincipalId: SP_ID, actions: arr(action, { minItems: 1, maxItems: ACTIONS.length }), expiresAt: WHEN }, [
      'servicePrincipalId',
      'actions',
    ]),
    output: obj(
      {
        id: GRANT_ID,
        servicePrincipalId: SP_ID,
        actions: arr(action),
        createdAt: WHEN,
        expiresAt: WHEN,
      },
      ['id', 'servicePrincipalId', 'actions', 'createdAt'],
    ),
    errors: ['state.not_found', 'input.invalid'],
    emits: ['GrantIssued'],
    examples: [
      {
        title: 'Let the report read the tenant',
        audience: 'admin',
        input: { servicePrincipalId: 'sp_abc123', actions: ['tenant.read'], expiresAt: '2027-06-30T00:00:00Z' },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.revoke_grant',
    context: 'C1',
    summary:
      'Take back a grant of a service principal at once: from now on it no longer allows its actions. Only an owner or admin of its tenant; revoking twice changes nothing.',
    audiences: ['admin', 'teacher'],
    input: obj({ servicePrincipalId: SP_ID, grantId: GRANT_ID }, ['servicePrincipalId', 'grantId']),
    output: obj({ id: GRANT_ID, servicePrincipalId: SP_ID, actions: arr(action), createdAt: WHEN, expiresAt: WHEN, revokedAt: WHEN }, [
      'id',
      'servicePrincipalId',
      'actions',
      'createdAt',
      'revokedAt',
    ]),
    errors: ['state.not_found'],
    emits: ['GrantRevoked'],
    idempotent: true,
    examples: [
      {
        title: 'The report may no longer read the tenant',
        audience: 'admin',
        input: { servicePrincipalId: 'sp_abc123', grantId: 'gr_abc123' },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.disable_service_principal',
    context: 'C1',
    summary: 'Disable a service principal: from now on every action it tries is refused. Only an owner or admin of its tenant.',
    audiences: ['admin', 'teacher'],
    input: obj({ servicePrincipalId: SP_ID, revision: int({ minimum: 1 }) }, ['servicePrincipalId', 'revision']),
    output: servicePrincipal,
    errors: ['state.not_found', 'state.stale_revision'],
    emits: ['ServicePrincipalDisabled'],
    expectedRevision: true,
    idempotent: true,
    examples: [{ title: 'Stop the nightly report', audience: 'admin', input: { servicePrincipalId: 'sp_abc123', revision: 1 } }],
    runs: 'server',
    mcp: true,
  }),
  // ── members, their roles, the relations between them and their names (phase-2 review S1-04, S3-02) ──────────────
  query({
    name: 'iam.list_members',
    context: 'C1',
    summary:
      'The members of a tenant with their names and roles, a page at a time (oldest first). An owner, admin or staff member lists everyone; a teacher lists the members of the classes they teach; anyone else only themselves. With q, only those whose name holds that text (any case).',
    audiences: [...STAFF_AUDIENCES, 'learner', 'guardian'],
    input: obj(
      {
        tenantId: TENANT_ID,
        role,
        q: str({ minLength: 1, maxLength: 80 }),
        cursor: str({ minLength: 1, maxLength: 200 }),
        limit: int({ minimum: 1, maximum: 200 }),
      },
      ['tenantId'],
    ),
    output: obj(
      {
        items: arr(
          obj(
            {
              personId: PERSON,
              displayName: DISPLAY_NAME,
              roles: arr(role),
              status: oneOf(['active', 'invited', 'suspended', 'ended']),
              since: WHEN,
            },
            ['personId', 'roles', 'status', 'since'],
          ),
        ),
        next: str(),
      },
      ['items'],
    ),
    errors: ['state.not_found'],
    pagination: 'cursor',
    examples: [{ title: 'Who teaches in my school?', audience: 'admin', input: { tenantId: 'tn_abc123', role: 'teacher' } }],
    nextActions: ['iam.set_member_role', 'iam.remove_member', 'iam.add_relation'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'iam.get_people',
    context: 'C1',
    summary:
      'The names of up to 50 people of a tenant, by id: only of those the caller may already see there (themselves, everyone for its managers and staff, the members of the classes they teach, their own teachers, the people they stand in a relation to and the teachers of their wards, their private tutor and a tutor’s own clients, the members of their groups, and who reviewed their work without hiding). Anyone else, and anyone without a name, is left out.',
    audiences: [...STAFF_AUDIENCES, 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, personIds: arr(PERSON, { minItems: 1, maxItems: 50 }) }, ['tenantId', 'personIds']),
    output: obj({ items: arr(obj({ personId: PERSON, displayName: DISPLAY_NAME }, ['personId', 'displayName'])) }, ['items']),
    errors: ['state.not_found'],
    examples: [{ title: 'Names for my gradebook', audience: 'teacher', input: { tenantId: 'tn_abc123', personIds: ['p_ana', 'p_ben'] } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.set_display_name',
    context: 'C1',
    summary:
      'Set the name the caller is shown by in a tenant (1–80 characters). Only the member themselves; it goes with their account when they are erased.',
    audiences: ['learner', 'teacher', 'admin', 'guardian'],
    input: obj({ tenantId: TENANT_ID, displayName: DISPLAY_NAME }, ['tenantId', 'displayName']),
    output: obj({ tenantId: TENANT_ID, displayName: DISPLAY_NAME }, ['tenantId', 'displayName']),
    errors: ['state.not_found'],
    emits: ['MembershipChanged'],
    idempotent: true,
    examples: [{ title: 'Call me Ana P.', audience: 'learner', input: { tenantId: 'tn_abc123', displayName: 'Ana P.' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.set_member_role',
    context: 'C1',
    summary:
      'Give a member of a tenant their roles (all of them, replacing the old). An owner or admin; only an owner gives or takes the role owner (handing the tenant over), and the last owner keeps it.',
    audiences: ['admin', 'agent'],
    input: obj({ tenantId: TENANT_ID, personId: PERSON, roles: arr(role, { minItems: 1, maxItems: ROLES.length }) }, [
      'tenantId',
      'personId',
      'roles',
    ]),
    output: obj({ tenantId: TENANT_ID, personId: PERSON, roles: arr(role) }, ['tenantId', 'personId', 'roles']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['MembershipChanged'],
    idempotent: true,
    risk: { aiActHighRisk: false, humanOversight: 'approve' },
    examples: [
      { title: 'Make Maria a teacher', audience: 'admin', input: { tenantId: 'tn_abc123', personId: 'p_maria', roles: ['teacher'] } },
    ],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.remove_member',
    context: 'C1',
    summary:
      'End a membership: the person no longer reads or does anything in the tenant, and their relations there go. An owner or admin; only an owner removes an owner, and never the last one.',
    audiences: ['admin', 'agent'],
    input: obj({ tenantId: TENANT_ID, personId: PERSON }, ['tenantId', 'personId']),
    output: obj({ tenantId: TENANT_ID, personId: PERSON, status: oneOf(['ended']) }, ['tenantId', 'personId', 'status']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['MembershipChanged'],
    idempotent: true,
    risk: { aiActHighRisk: false, humanOversight: 'approve' },
    examples: [{ title: 'Maria left the school', audience: 'admin', input: { tenantId: 'tn_abc123', personId: 'p_maria' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.add_relation',
    context: 'C1',
    summary:
      'Link two members of a tenant: a guardian to their learner (guardian_of), a teacher to a learner they teach (teacher_of) or a teacher to a colleague they co-teach with (co_teacher). An owner or admin; both must be active members with the fitting roles.',
    audiences: ['admin', 'agent'],
    input: obj({ tenantId: TENANT_ID, kind: relationKind, from: PERSON, to: PERSON }, ['tenantId', 'kind', 'from', 'to']),
    output: relationView,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['RelationAdded'],
    idempotent: true,
    risk: { aiActHighRisk: false, humanOversight: 'approve' },
    examples: [
      {
        title: 'Eleni is Ana’s mother',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', kind: 'guardian_of', from: 'p_eleni', to: 'p_ana' },
      },
    ],
    nextActions: ['iam.request_guardian_consent'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.remove_relation',
    context: 'C1',
    summary:
      'Remove a link between two members of a tenant (a guardian’s or a teacher’s access to a learner ends with it). An owner or admin; an agent’s removal waits for a person’s approval. A link that is not there changes nothing.',
    audiences: ['admin', 'agent'],
    input: obj({ tenantId: TENANT_ID, kind: relationKind, from: PERSON, to: PERSON }, ['tenantId', 'kind', 'from', 'to']),
    output: obj({ tenantId: TENANT_ID, kind: relationKind, from: PERSON, to: PERSON, removed: { type: 'boolean' } }, [
      'tenantId',
      'kind',
      'from',
      'to',
      'removed',
    ]),
    errors: ['state.not_found'],
    emits: ['RelationRemoved'],
    idempotent: true,
    risk: { aiActHighRisk: false, humanOversight: 'approve' },
    examples: [
      {
        title: 'Not Ana’s teacher any more',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', kind: 'teacher_of', from: 'p_t', to: 'p_ana' },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'iam.list_relations',
    context: 'C1',
    summary:
      'The links between members of a tenant: all of them for its owners and admins, otherwise those the caller is part of. With personId, only the links of that person. A page at a time (next: the cursor of the next page).',
    audiences: [...STAFF_AUDIENCES, 'learner', 'guardian'],
    input: obj(
      { tenantId: TENANT_ID, personId: PERSON, cursor: str({ minLength: 1, maxLength: 700 }), limit: int({ minimum: 1, maximum: 500 }) },
      ['tenantId'],
    ),
    output: obj({ items: arr(relationView), next: str() }, ['items']),
    errors: ['state.not_found'],
    pagination: 'cursor',
    examples: [{ title: 'Whose guardian is Eleni?', audience: 'admin', input: { tenantId: 'tn_abc123', personId: 'p_eleni' } }],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'iam.explain_access',
    context: 'C1',
    summary:
      'Why the caller may or may not do an action in a tenant (towards a person, with a purpose; in a unit of a school): the decision, its reasons, the caller’s roles and the relations they hold there. In a unit, the roles given there or above count (a reason unit_role names the role and the unit it was given in, inherited down), and a role given below or beside is named as not reaching (role_elsewhere); the unit’s path from the root comes with it, so the answer can be said in plain words. With subjectId, an owner or admin asks the same about another member.',
    audiences: [...STAFF_AUDIENCES, 'learner', 'guardian'],
    input: obj(
      {
        tenantId: TENANT_ID,
        action,
        personId: PERSON,
        purpose: oneOf(['teaching', 'assessment', 'care', 'support', 'self']),
        subjectId: PERSON,
        unitId: UNIT_ID,
      },
      ['tenantId', 'action'],
    ),
    output: obj(
      {
        allow: { type: 'boolean' },
        action,
        reasons: arr(
          obj(
            {
              code: str(),
              role,
              path: arr(relationKind),
              unitRole: str(),
              unitRoleName: str(),
              fromUnitId: UNIT_ID,
              fromUnitName: str(),
              depth: int({ minimum: 0 }),
            },
            ['code'],
          ),
        ),
        roles: arr(role),
        relations: arr(obj({ kind: relationKind, to: PERSON }, ['kind', 'to'])),
        unit: obj({ id: UNIT_ID, path: arr(obj({ id: UNIT_ID, name: str() }, ['id', 'name'])) }, ['id', 'path']),
      },
      ['allow', 'action', 'reasons', 'roles', 'relations'],
    ),
    errors: ['state.not_found'],
    examples: [
      {
        title: 'May I see Ana’s work?',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', action: 'learner.view', personId: 'p_ana', purpose: 'teaching' },
      },
      {
        title: 'May I keep the physics department’s calendar?',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', action: 'calendar.manage', unitId: 'ou_phys001' },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
];
