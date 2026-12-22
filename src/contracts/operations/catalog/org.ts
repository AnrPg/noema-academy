/**
 * Tenants and memberships (plan I1-TEN, docs/adr/014): org.* (context C2) and iam.* (context C1). They run on the server
 * (noema-api); row-level security keeps every tenant's rows apart (cloud/sql/institutions/002_tenancy.sql).
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { MEMBERSHIP_STATUSES, ROLES, TENANT_KINDS } from '../../tenancy.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const COUNTRY = str({ pattern: '^[A-Za-z]{2}$' });
// at least one character that is not white space (names are trimmed)
const NAME = str({ minLength: 1, maxLength: 120, pattern: '\\S' });
const tenant = obj(
  {
    id: TENANT_ID,
    kind: oneOf([...TENANT_KINDS]),
    name: NAME,
    country: str({ pattern: '^[A-Z]{2}$' }),
    status: oneOf(['active', 'suspended']),
    enabled: bool(),
    maxMembers: int({ minimum: 1 }),
    structure: oneOf(['single', 'units']),
    revision: int({ minimum: 1 }),
    createdAt: str(),
    updatedAt: str(),
  },
  ['id', 'kind', 'name', 'country', 'status', 'enabled', 'maxMembers', 'structure', 'revision'],
);
const membership = obj(
  {
    tenantId: TENANT_ID,
    tenantName: str(),
    tenantKind: oneOf([...TENANT_KINDS]),
    roles: arr(oneOf([...ROLES]), { minItems: 1 }),
    status: oneOf([...MEMBERSHIP_STATUSES]),
    active: bool(),
  },
  ['tenantId', 'roles', 'status', 'active'],
);

export const ORG_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'org.create_tenant',
    context: 'C2',
    summary:
      'Create a tenant (a tutor’s practice, a centre, a school or a university) with its kind’s defaults; the caller becomes its owner. A person may create a tutor’s practice (up to 30 people); the other kinds are created by the platform.',
    audiences: ['teacher', 'admin', 'service'],
    input: obj({ kind: oneOf([...TENANT_KINDS]), name: NAME, country: COUNTRY }, ['kind', 'name', 'country']),
    output: tenant,
    errors: ['state.not_found'],
    emits: ['TenantCreated'],
    examples: [
      {
        title: 'A private tutor sets up their practice',
        audience: 'teacher',
        input: { kind: 'tutor', name: 'Maria’s Greek lessons', country: 'GR' },
      },
      {
        title: 'A school needs the platform',
        audience: 'teacher',
        input: { kind: 'school', name: 'Lyceum', country: 'GR' },
        error: 'auth.forbidden',
      },
    ],
    nextActions: ['org.get_tenant', 'iam.switch_membership'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'org.get_tenant',
    context: 'C2',
    summary: 'One tenant the caller belongs to; any other tenant answers as not found.',
    audiences: ['learner', 'teacher', 'admin', 'guardian', 'agent', 'service'],
    input: obj({ id: TENANT_ID }, ['id']),
    output: tenant,
    errors: ['state.not_found'],
    examples: [{ title: 'Read my practice', audience: 'teacher', input: { id: 'tn_abc123' } }],
    nextActions: ['org.update_tenant'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'org.update_tenant',
    context: 'C2',
    summary:
      'Change a tenant’s name, country, status or switch (enabled: false hides its institution features; the data stays). Only its owner or an admin; refused when the revision moved on.',
    audiences: ['teacher', 'admin', 'service'],
    input: obj(
      {
        id: TENANT_ID,
        revision: int({ minimum: 1 }),
        name: NAME,
        country: COUNTRY,
        enabled: bool(),
        status: oneOf(['active', 'suspended']),
      },
      ['id', 'revision'],
    ),
    output: tenant,
    errors: ['state.not_found', 'state.stale_revision'],
    emits: ['TenantUpdated'],
    expectedRevision: true,
    examples: [{ title: 'Rename the practice', audience: 'teacher', input: { id: 'tn_abc123', revision: 1, name: 'Greek with Maria' } }],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'iam.list_my_memberships',
    context: 'C1',
    summary: 'The caller’s memberships in every tenant, with their roles, and which one is active.',
    audiences: ['learner', 'teacher', 'admin', 'guardian', 'agent'],
    input: obj({}),
    output: obj({ memberships: arr(membership), active: str() }, ['memberships']),
    examples: [{ title: 'Where do I belong?', audience: 'learner', input: {} }],
    nextActions: ['iam.switch_membership'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.switch_membership',
    context: 'C1',
    summary: 'Make one of the caller’s active memberships the one they work in.',
    audiences: ['learner', 'teacher', 'admin', 'guardian'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: membership,
    errors: ['state.not_found'],
    emits: ['MembershipChanged'],
    idempotent: true,
    examples: [{ title: 'Switch to my school', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
];
