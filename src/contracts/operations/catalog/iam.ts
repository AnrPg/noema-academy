/**
 * Authorisation (plan I1-AUTHZ, docs/adr/015): the built-in roles, and service principals — identities of a tenant that
 * work without a person signed in (a scheduled job, an institution's agent), each answered for by a sponsor and allowed
 * only what its grants say, until they expire. Context C1, on the server (noema-api).
 */
import { command, query } from '../define.ts';
import { arr, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { ACTIONS, RELATIONS } from '../../authz.ts';
import { ROLES } from '../../tenancy.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const SP_ID = str({ pattern: '^sp_[A-Za-z0-9_-]{6,64}$' });
// an ISO 8601 time with its zone (e.g. 2027-06-30T00:00:00Z)
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const action = oneOf([...ACTIONS]);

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
      'The built-in roles and what each may do: everywhere in the tenant, or only towards the people it stands in a relation to (teacher_of, guardian_of, co_teacher).',
    audiences: ['learner', 'teacher', 'admin', 'guardian', 'agent', 'service'],
    input: obj({}),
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
        id: str({ pattern: '^gr_[A-Za-z0-9_-]{6,64}$' }),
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
];
