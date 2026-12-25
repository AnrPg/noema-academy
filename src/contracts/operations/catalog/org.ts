/**
 * Tenants and memberships (plan I1-TEN, docs/adr/014): org.* (context C2) and iam.* (context C1). They run on the server
 * (noema-api); row-level security keeps every tenant's rows apart (cloud/sql/institutions/002_tenancy.sql).
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { MEMBERSHIP_STATUSES, ROLES, TENANT_KINDS } from '../../tenancy.ts';
import { ORG_LIMITS, ORG_LOCALES, ORG_TERMS, SETUP_STEPS } from '../../org.ts';
import { FEATURES } from '../../features.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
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

// a single-level organisation's settings (plan O1-ORG, docs/adr/049)
const settingsFields = {
  timeZone: str({ minLength: 1, maxLength: 64 }),
  locale: oneOf([...ORG_LOCALES]),
  currency: str({ pattern: '^[A-Za-z]{3}$' }),
  lessonMinutes: int({ minimum: ORG_LIMITS.minLessonMinutes, maximum: ORG_LIMITS.maxLessonMinutes }),
  freeCancelHours: int({ minimum: 0, maximum: ORG_LIMITS.maxCancelHours }),
  weekStart: oneOf([1, 7]),
  subjects: arr(str({ maxLength: 200 }), { maxItems: 50 }),
  // the words the tenant renamed for itself ("Edit Ontology terms"): at most one per term and language
  terms: arr(
    obj(
      {
        term: oneOf([...ORG_TERMS]),
        locale: oneOf([...ORG_LOCALES]),
        // at least one character that is not white space, no control characters (the word is trimmed)
        word: str({
          minLength: 1,
          maxLength: ORG_LIMITS.maxTermLength,
          pattern: '^[^\\u0000-\\u001f\\u007f-\\u009f]*\\S[^\\u0000-\\u001f\\u007f-\\u009f]*$',
        }),
      },
      ['term', 'locale', 'word'],
    ),
    { maxItems: ORG_LIMITS.maxTerms },
  ),
};
const settings = obj(
  {
    tenantId: TENANT_ID,
    ...settingsFields,
    saved: bool(),
    revision: int({ minimum: 0 }),
    updatedAt: str(),
  },
  ['tenantId', 'timeZone', 'locale', 'currency', 'lessonMinutes', 'freeCancelHours', 'weekStart', 'subjects', 'terms', 'saved', 'revision'],
);
const setup = obj(
  {
    tenantId: TENANT_ID,
    steps: arr(obj({ step: oneOf([...SETUP_STEPS]), done: bool() }, ['step', 'done'])),
    next: oneOf([...SETUP_STEPS]),
    done: bool(),
    learners: int({ minimum: 0 }),
    seatsLeft: int({ minimum: 0 }),
  },
  ['tenantId', 'steps', 'done', 'learners', 'seatsLeft'],
);

export const ORG_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'org.create_tenant',
    context: 'C2',
    summary:
      'Create a tenant (a tutor’s practice, a centre, a school or a university) with its kind’s defaults; the caller becomes its owner. A person may create a tutor’s practice (up to 30 people); the other kinds are created by the platform. The platform’s service names the person who owns the new tenant (ownerId) and never becomes a member itself.',
    audiences: ['teacher', 'admin', 'service'],
    input: obj({ kind: oneOf([...TENANT_KINDS]), name: NAME, country: COUNTRY, ownerId: str({ minLength: 1, maxLength: 200 }) }, [
      'kind',
      'name',
      'country',
    ]),
    output: tenant,
    errors: ['state.not_found', 'input.constraint'],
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
      {
        title: 'The platform opens a school for its head teacher',
        audience: 'service',
        input: { kind: 'school', name: 'Lyceum', country: 'GR', ownerId: 'p_head' },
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
      'Change a tenant’s name, country or switch (enabled: false hides its institution features; the data stays). Only its owner or an admin; its status is the platform’s. Refused when the revision moved on.',
    audiences: ['teacher', 'admin', 'service'],
    input: obj(
      {
        id: TENANT_ID,
        revision: int({ minimum: 1 }),
        name: NAME,
        country: COUNTRY,
        enabled: bool(),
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
  query({
    name: 'org.get_settings',
    context: 'C2',
    summary:
      'A tenant’s settings: its time zone, the language its messages default to, its currency, its usual lesson, its free-cancellation notice, the day its week starts and what it teaches. Until a manager saves them, they are the country’s defaults (saved: false, revision 0). Any member reads them. The words it renamed for itself come as terms (each a term of the app, a language and its word; empty: the words of its kind).',
    audiences: ['learner', 'teacher', 'admin', 'guardian', 'agent', 'service'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: settings,
    errors: ['state.not_found'],
    examples: [{ title: 'Read my practice’s settings', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['org.update_settings', 'org.get_setup'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'org.update_settings',
    context: 'C2',
    summary:
      'Change a tenant’s settings; every field left out keeps its value (the first save starts from the country’s defaults, at revision 0). Only its owner or an admin. Refused when the revision moved on, for a time zone or currency the platform does not know, or for more than 20 subjects. The renamed words (terms, at most 200) replace the whole list, an empty list gives back the words of the tenant’s kind, and a term renamed twice in one language is refused.',
    audiences: ['teacher', 'admin', 'service'],
    input: obj({ tenantId: TENANT_ID, revision: int({ minimum: 0 }), ...settingsFields }, ['tenantId', 'revision']),
    output: settings,
    errors: ['state.not_found', 'state.stale_revision', 'input.constraint'],
    emits: ['OrgSettingsChanged'],
    expectedRevision: true,
    examples: [
      {
        title: 'A tutor sets up their practice',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', revision: 0, lessonMinutes: 45, freeCancelHours: 12, subjects: ['Mathematics', 'Physics'] },
      },
      {
        title: 'A time zone that does not exist',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', revision: 1, timeZone: 'Mars/Olympus' },
        error: 'input.constraint',
      },
      {
        title: 'A centre says “group” for a class in Greek',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          revision: 1,
          terms: [
            { term: 'class', locale: 'el', word: 'ομάδα' },
            { term: 'classes', locale: 'el', word: 'ομάδες' },
          ],
        },
      },
      {
        title: 'The same term renamed twice in one language',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          revision: 1,
          terms: [
            { term: 'class', locale: 'el', word: 'ομάδα' },
            { term: 'class', locale: 'el', word: 'τμήμα' },
          ],
        },
        error: 'input.constraint',
      },
    ],
    nextActions: ['org.get_setup'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'org.get_setup',
    context: 'C2',
    summary:
      'How far a tenant is set up, step by step — settings saved, the DPA signed, an invitation out, learners in — with the next step, the learners and the seats left. Only its owner or an admin.',
    audiences: ['teacher', 'admin', 'agent', 'service'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: setup,
    errors: ['state.not_found'],
    examples: [{ title: 'What is left to set up?', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['org.update_settings', 'audit.sign_dpa', 'enrol.create_invitation'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'org.get_features',
    context: 'C2',
    summary:
      'Which of the tenant’s features are on — teacher development (tdev), lesson planning (plan), the pedagogy policy at run time (pedagogy) and a school’s structure (school: units, roles per unit, calendar, branding, rooms) — each the setting <feature>.enabled: off when the platform’s operator switched it off for every tenant (level platform; it wins over the tenant’s switch), else the tenant’s switch when a manager set one (level tenant; tenantSwitch), else the platform’s level (the operator’s, or the default). Each names the operations its switch governs. Any member reads them.',
    audiences: ['learner', 'teacher', 'admin', 'guardian', 'agent', 'service'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        features: arr(
          obj(
            {
              feature: oneOf([...FEATURES]),
              enabled: bool(),
              level: oneOf(['platform', 'tenant']),
              tenantSwitch: bool(),
              setAt: WHEN,
              operations: arr(str({ pattern: '^[a-z]+\\.[a-z_]+$' })),
            },
            ['feature', 'enabled', 'level', 'operations'],
          ),
        ),
      },
      ['tenantId', 'features'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'Is lesson planning on?', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['org.set_feature'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'org.set_feature',
    context: 'C2',
    summary:
      'Switch one of the tenant’s features on or off (the setting <feature>.enabled at the tenant’s level): tdev, plan, pedagogy or school. Off hides the feature from everyone — its operations are refused with the reason switched_off — and keeps every row of it; on again, it is all there. A tenant’s on does not override the platform’s off (org.get_features says which level decides). Set to the value it has, nothing changes (reason noop, no event). For the tenant’s owner and admins.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID, feature: oneOf([...FEATURES]), enabled: bool() }, ['tenantId', 'feature', 'enabled']),
    output: obj({ tenantId: TENANT_ID, feature: oneOf([...FEATURES]), enabled: bool(), setAt: WHEN }, [
      'tenantId',
      'feature',
      'enabled',
      'setAt',
    ]),
    emits: ['SettingChanged'],
    errors: ['state.not_found', 'auth.forbidden', 'input.constraint'],
    examples: [
      { title: 'Lesson planning off for now', audience: 'admin', input: { tenantId: 'tn_abc123', feature: 'plan', enabled: false } },
    ],
    runs: 'server',
  }),
];
