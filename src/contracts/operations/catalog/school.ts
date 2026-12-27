/**
 * A school's structure (plan S1-HIER, docs/adr/075, 076), on the server (noema-api): the unit tree (org.*, context C2),
 * roles per unit (iam.*, C1; iam.explain_access and iam.list_roles in catalog/iam.ts take a unit and the tenant's own
 * roles), the academic calendar (org.*, C2), branding and the tenant's own domain (platform.*, C22), rooms and their
 * reservations (org.*, C2), and a class's co-teachers and assistants (class.*, C4). The tenant's switch `school`
 * (docs/adr/016) governs them all: off, they are refused with the reason switched_off and the data stays.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, num, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { UNIT_ACTIONS, UNIT_BUILTIN_ROLE_NAMES } from '../../authz.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import {
  CLASS_STAFF_ROLES,
  COLOUR_PATTERN,
  DAY_PATTERN,
  DOMAIN_STATUSES,
  LOGO_MIMES,
  PERIOD_ID_PATTERN,
  PERIOD_KINDS,
  RESERVATION_ID_PATTERN,
  RESOURCE_ID_PATTERN,
  RESOURCE_KINDS,
  ROLE_ID_PATTERN,
  SCHOOL_LIMITS as L,
  TERM_STATUSES,
  UNIT_ID_PATTERN,
  UNIT_KINDS,
  UNIT_ROLE_ID_PATTERN,
} from '../../school.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const UNIT_ID = str({ pattern: UNIT_ID_PATTERN });
const ROLE_ID = str({ pattern: ROLE_ID_PATTERN });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const PERIOD_ID = str({ pattern: PERIOD_ID_PATTERN });
const RESOURCE_ID = str({ pattern: RESOURCE_ID_PATTERN });
const RESERVATION_ID = str({ pattern: RESERVATION_ID_PATTERN });
const UNIT_ROLE_ID = str({ pattern: UNIT_ROLE_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const DAY = str({ pattern: DAY_PATTERN });
const COLOUR = str({ pattern: COLOUR_PATTERN });
const REVISION = int({ minimum: 0 });
const text = (max: number): ReturnType<typeof str> => str({ minLength: 1, maxLength: max, pattern: '\\S' });
/** a file of the tenant's vault (vault:…) or an https URL */
const REF = str({ minLength: 1, maxLength: L.maxLogoRef, pattern: '^(https://|vault:)\\S+$' });
/** a built-in unit role or a custom role's id */
const UNIT_ROLE = str({ pattern: `^(${UNIT_BUILTIN_ROLE_NAMES.join('|')}|rl_[A-Za-z0-9_-]{6,64})$` });
const unitAction = oneOf([...UNIT_ACTIONS]);
const STAFF = ['admin', 'teacher'] as const;

const unit = obj(
  {
    id: UNIT_ID,
    tenantId: TENANT_ID,
    parentId: UNIT_ID,
    kind: oneOf([...UNIT_KINDS]),
    name: str(),
    code: str(),
    classId: CLASS_ID,
    status: oneOf(['active', 'archived']),
    depth: int({ minimum: 0 }),
    createdAt: WHEN,
    archivedAt: WHEN,
    revision: int({ minimum: 1 }),
  },
  ['id', 'tenantId', 'kind', 'name', 'status', 'createdAt', 'revision'],
);
const step = obj({ id: UNIT_ID, name: str(), kind: oneOf([...UNIT_KINDS]) }, ['id', 'name', 'kind']);
const unitRole = obj(
  {
    id: UNIT_ROLE_ID,
    tenantId: TENANT_ID,
    unitId: UNIT_ID,
    personId: PERSON,
    role: UNIT_ROLE,
    roleName: str(),
    actions: arr(unitAction),
    grantedBy: PERSON,
    grantedAt: WHEN,
    revokedAt: WHEN,
  },
  ['id', 'tenantId', 'unitId', 'personId', 'role', 'actions', 'grantedAt'],
);
const customRole = obj(
  { id: ROLE_ID, tenantId: TENANT_ID, name: str(), actions: arr(unitAction), updatedAt: WHEN, revision: int({ minimum: 1 }) },
  ['id', 'tenantId', 'name', 'actions', 'revision'],
);
const period = obj(
  {
    id: PERIOD_ID,
    unitId: UNIT_ID,
    kind: oneOf([...PERIOD_KINDS]),
    name: str(),
    startsOn: DAY,
    endsOn: DAY,
    colour: COLOUR,
    status: oneOf([...TERM_STATUSES]),
    inherited: bool(),
  },
  ['id', 'unitId', 'kind', 'name', 'startsOn', 'endsOn', 'colour', 'inherited'],
);
const dayView = obj(
  {
    day: DAY,
    weekday: int({ minimum: 1, maximum: 7 }),
    schoolDay: bool(),
    inTerm: bool(),
    holiday: bool(),
    examPeriod: bool(),
    periods: arr(PERIOD_ID),
  },
  ['day', 'weekday', 'schoolDay', 'inTerm', 'holiday', 'examPeriod', 'periods'],
);
const calendar = obj(
  {
    tenantId: TENANT_ID,
    unitId: UNIT_ID,
    timeZone: str(),
    today: DAY,
    schoolDays: arr(int({ minimum: 1, maximum: 7 })),
    revision: REVISION,
    periods: arr(period),
    currentTerm: PERIOD_ID,
    days: arr(dayView),
  },
  ['tenantId', 'unitId', 'timeZone', 'today', 'schoolDays', 'revision', 'periods'],
);
const branding = obj(
  {
    tenantId: TENANT_ID,
    logo: str(),
    // phase-4 review S3-19: where the logo can be shown (an uploaded one: a link signed for a day)
    logoUrl: str(),
    accent: COLOUR,
    contrast: obj({ withWhiteText: num(), onWhitePage: num() }, ['withWhiteText', 'onWhitePage']),
    domain: str(),
    domainStatus: oneOf([...DOMAIN_STATUSES]),
    record: obj({ type: oneOf(['TXT']), name: str(), value: str() }, ['type', 'name', 'value']),
    domainVerifiedAt: WHEN,
    keepsOwnTheme: bool(),
    revision: REVISION,
  },
  ['tenantId', 'domainStatus', 'keepsOwnTheme', 'revision'],
);
const place = obj({
  campus: text(L.maxPlace),
  building: text(L.maxPlace),
  floor: text(L.maxPlace),
  plan: REF,
  x: num({ minimum: 0, maximum: 1 }),
  y: num({ minimum: 0, maximum: 1 }),
});
const resource = obj(
  {
    id: RESOURCE_ID,
    tenantId: TENANT_ID,
    unitId: UNIT_ID,
    kind: oneOf([...RESOURCE_KINDS]),
    name: str(),
    capacity: int({ minimum: 1 }),
    place,
    createdAt: WHEN,
  },
  ['id', 'tenantId', 'kind', 'name', 'place', 'createdAt'],
);
const reservation = obj(
  {
    id: RESERVATION_ID,
    tenantId: TENANT_ID,
    resourceId: RESOURCE_ID,
    from: WHEN,
    to: WHEN,
    title: str(),
    classId: CLASS_ID,
    reservedBy: PERSON,
    reservedAt: WHEN,
    status: oneOf(['active', 'cancelled']),
    cancelledAt: WHEN,
  },
  ['id', 'tenantId', 'resourceId', 'from', 'to', 'title', 'reservedBy', 'reservedAt', 'status'],
);
const staffEntry = obj({ personId: PERSON, role: oneOf(['maker', 'teacher', ...CLASS_STAFF_ROLES]), since: WHEN }, [
  'personId',
  'role',
  'since',
]);
const errors = ['state.not_found', 'input.constraint'] as const;
const changes = ['state.not_found', 'state.stale_revision', 'input.constraint'] as const;

export const SCHOOL_OPERATIONS: readonly OperationDescriptor[] = [
  // ── the unit tree ──────────────────────────────────────────────────────────────────────────────────────────────────
  query({
    name: 'org.get_tree',
    context: 'C2',
    summary:
      'A school’s unit tree: every unit (the school itself, its sections, departments and classes), parents before children, each with its depth below the root. Archived units only with archived: true. Any member reads it.',
    audiences: [...STAFF, 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID, archived: bool() }, ['tenantId']),
    output: obj({ tenantId: TENANT_ID, rootId: UNIT_ID, units: arr(unit) }, ['tenantId', 'units']),
    errors: ['state.not_found'],
    examples: [{ title: 'The school’s structure', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['org.get_unit', 'org.create_unit'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'org.get_unit',
    context: 'C2',
    summary:
      'One unit with its path from the root (a breadcrumb), the units right below it, the roles given in it and the roles given above it that hold in it too (inherited). A person sees the roles given to them; whoever may give roles there, and the managers, see them all.',
    audiences: [...STAFF, 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID, unitId: UNIT_ID }, ['tenantId', 'unitId']),
    output: obj({ unit, path: arr(step), children: arr(unit), roles: arr(unitRole), inherited: arr(unitRole) }, [
      'unit',
      'path',
      'children',
      'roles',
      'inherited',
    ]),
    errors: ['state.not_found'],
    examples: [{ title: 'The upper section', audience: 'admin', input: { tenantId: 'tn_abc123', unitId: 'ou_upper01' } }],
    nextActions: ['org.create_unit', 'iam.assign_role', 'org.get_calendar'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'org.create_unit',
    context: 'C2',
    summary:
      'Add a unit to a school’s tree: first its root (kind school, no parent; a manager), then sections, departments and other units below an active unit, and class units as leaves, each linked to one class space (classId). Whoever may manage units at the parent (a manager, or a role given there or above) adds it. At most 12 below the root; a tenant of one level has no units.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        parentId: UNIT_ID,
        kind: oneOf([...UNIT_KINDS]),
        name: text(L.maxName),
        code: text(L.maxCode),
        classId: CLASS_ID,
      },
      ['tenantId', 'kind', 'name'],
    ),
    output: unit,
    errors: [...errors],
    emits: ['OrgUnitCreated'],
    idempotent: false,
    examples: [
      { title: 'The school itself', audience: 'admin', input: { tenantId: 'tn_abc123', kind: 'school', name: 'Lyceum of Athens' } },
      {
        title: 'The upper section',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', parentId: 'ou_root001', kind: 'section', name: 'Upper section' },
      },
      {
        title: 'Class 2B in the maths department',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', parentId: 'ou_maths01', kind: 'class', name: '2B', classId: 'cl_abc123' },
      },
    ],
    nextActions: ['org.get_tree', 'iam.assign_role'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'org.move_unit',
    context: 'C2',
    summary:
      'Move a unit, with everything below it, under another active unit; its id, its roles and its calendar stay, and the roles given above it now come from its new place. Never below itself, never the root. The caller manages units where it is and where it goes. Refused when the revision moved on.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, unitId: UNIT_ID, parentId: UNIT_ID, revision: int({ minimum: 1 }) }, [
      'tenantId',
      'unitId',
      'parentId',
      'revision',
    ]),
    output: unit,
    errors: [...changes],
    emits: ['OrgUnitMoved'],
    expectedRevision: true,
    examples: [
      {
        title: 'The physics department moves to the upper section',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', unitId: 'ou_phys001', parentId: 'ou_upper01', revision: 1 },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'org.archive_unit',
    context: 'C2',
    summary:
      'Archive a unit: it leaves the tree’s everyday view and nothing new goes into it; its data, roles and calendar stay. Only once every unit below it is archived; never the root. Refused when the revision moved on.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, unitId: UNIT_ID, revision: int({ minimum: 1 }) }, ['tenantId', 'unitId', 'revision']),
    output: unit,
    errors: [...changes],
    emits: ['OrgUnitArchived'],
    expectedRevision: true,
    examples: [{ title: 'Last year’s 3A', audience: 'admin', input: { tenantId: 'tn_abc123', unitId: 'ou_3a2026x', revision: 2 } }],
    runs: 'server',
    mcp: true,
  }),
  // ── roles per unit ─────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'iam.define_role',
    context: 'C1',
    summary:
      'Define a role of the tenant (a name and the unit actions it allows: manage units, give roles, keep the calendar, keep or reserve rooms, add class staff, see or assess the unit’s learners), or change one (roleId with its revision): every unit where it is given follows at once. An owner or admin; a name is used once.',
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        roleId: ROLE_ID,
        revision: int({ minimum: 1 }),
        name: text(L.maxRoleName),
        actions: arr(unitAction, { minItems: 1, maxItems: UNIT_ACTIONS.length }),
      },
      ['tenantId', 'name', 'actions'],
    ),
    output: customRole,
    errors: [...changes],
    emits: ['RoleDefined'],
    idempotent: false,
    expectedRevision: true,
    examples: [
      {
        title: 'Head of department',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', name: 'Head of department', actions: ['unit.manage', 'role.assign', 'learner.view'] },
      },
    ],
    nextActions: ['iam.assign_role'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.assign_role',
    context: 'C1',
    summary:
      'Give a member a role in a unit: a built-in unit role (admin, teacher, staff) or one of the tenant’s roles. It holds in that unit and every unit below it, never above it or beside it. Whoever may give roles there (a manager, or a role given there or above), and only a role allowing no more than they may do there themselves. Giving it again changes nothing.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, unitId: UNIT_ID, personId: PERSON, role: UNIT_ROLE }, ['tenantId', 'unitId', 'personId', 'role']),
    output: unitRole,
    errors: [...errors],
    emits: ['RoleAssigned'],
    idempotent: true,
    risk: { aiActHighRisk: false, humanOversight: 'approve' },
    examples: [
      {
        title: 'Maria heads the maths department',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', unitId: 'ou_maths01', personId: 'p_maria', role: 'rl_head0001' },
      },
    ],
    nextActions: ['iam.explain_access', 'iam.revoke_role'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.revoke_role',
    context: 'C1',
    summary:
      'End a role given in a unit: from now on it allows nothing, there or below. Whoever may give roles in that unit; ending it twice changes nothing.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, unitRoleId: UNIT_ROLE_ID }, ['tenantId', 'unitRoleId']),
    output: unitRole,
    errors: ['state.not_found'],
    emits: ['RoleRevoked'],
    idempotent: true,
    risk: { aiActHighRisk: false, humanOversight: 'approve' },
    examples: [{ title: 'Maria no longer heads maths', audience: 'admin', input: { tenantId: 'tn_abc123', unitRoleId: 'ur_abc12345' } }],
    runs: 'server',
    mcp: true,
  }),
  // ── the academic calendar ──────────────────────────────────────────────────────────────────────────────────────────
  query({
    name: 'org.get_calendar',
    context: 'C2',
    summary:
      'A unit’s academic calendar in the tenant’s time zone: its school days of the week and the periods of its own calendar and of every unit above it (terms with their state, holidays, exam periods, events; each with its colour; they may overlap), today and the open term. With from and to (at most 62 days), each day: is it a school day, in a term, a holiday, in an exam period, and which periods hold it. No unit: the root’s. Any member reads it.',
    audiences: [...STAFF, 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID, unitId: UNIT_ID, from: DAY, to: DAY }, ['tenantId']),
    output: calendar,
    errors: [...errors],
    examples: [
      { title: 'This school year', audience: 'teacher', input: { tenantId: 'tn_abc123' } },
      { title: 'Is there school next week?', audience: 'learner', input: { tenantId: 'tn_abc123', from: '2027-03-01', to: '2027-03-07' } },
    ],
    nextActions: ['org.define_calendar'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'org.define_calendar',
    context: 'C2',
    summary:
      'Save a unit’s own calendar as a whole: its school days of the week and the list of its periods (a period with its id keeps it, one without is new, one left out goes; an open term is never left out). Each period has a kind, a name, its first and last day and a colour (left out: a random colour not in use yet is suggested). Periods may overlap; a new term starts planned. Whoever may keep the calendar there. Refused when the revision moved on (0: the first save).',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        unitId: UNIT_ID,
        revision: REVISION,
        schoolDays: arr(int({ minimum: 1, maximum: 7 }), { minItems: 1, maxItems: 7 }),
        periods: arr(
          obj(
            {
              id: PERIOD_ID,
              kind: oneOf([...PERIOD_KINDS]),
              name: text(L.maxPeriodName),
              startsOn: DAY,
              endsOn: DAY,
              colour: COLOUR,
            },
            ['kind', 'name', 'startsOn', 'endsOn'],
          ),
          { maxItems: L.maxPeriods },
        ),
      },
      ['tenantId', 'unitId', 'revision', 'periods'],
    ),
    output: calendar,
    errors: [...changes],
    emits: ['CalendarDefined'],
    expectedRevision: true,
    examples: [
      {
        title: 'The first term, Christmas and the January exams',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          unitId: 'ou_root001',
          revision: 0,
          periods: [
            { kind: 'term', name: 'First term', startsOn: '2026-09-11', endsOn: '2027-01-31', colour: '#1f6feb' },
            { kind: 'holiday', name: 'Christmas', startsOn: '2026-12-24', endsOn: '2027-01-07' },
            { kind: 'exam_period', name: 'January exams', startsOn: '2027-01-15', endsOn: '2027-01-31' },
          ],
        },
      },
    ],
    nextActions: ['org.open_term', 'org.get_calendar'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'org.open_term',
    context: 'C2',
    summary:
      'Open a planned term of a unit’s calendar: the term work happens in. One term of a calendar is open at a time (close the other first). Whoever may keep the calendar there.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, periodId: PERIOD_ID }, ['tenantId', 'periodId']),
    output: period,
    errors: [...errors],
    emits: ['TermOpened'],
    idempotent: false,
    examples: [{ title: 'The first term begins', audience: 'admin', input: { tenantId: 'tn_abc123', periodId: 'cp_term0001' } }],
    nextActions: ['org.close_term'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'org.close_term',
    context: 'C2',
    summary: 'Close an open term: it stays in the calendar as closed and is never opened again. Whoever may keep the calendar there.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, periodId: PERIOD_ID }, ['tenantId', 'periodId']),
    output: period,
    errors: [...errors],
    emits: ['TermClosed'],
    idempotent: false,
    examples: [{ title: 'The first term ends', audience: 'admin', input: { tenantId: 'tn_abc123', periodId: 'cp_term0001' } }],
    runs: 'server',
    mcp: true,
  }),
  // ── branding and the tenant's own domain ───────────────────────────────────────────────────────────────────────────
  query({
    name: 'platform.get_branding',
    context: 'C22',
    summary:
      'A tenant’s branding: its logo, its accent colour with its contrast (with white text on it, and on the white page), and its own domain with the DNS record that verifies it and its state. Branding never replaces a person’s own character or theme (keepsOwnTheme). Any member reads it.',
    audiences: [...STAFF, 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: branding,
    errors: ['state.not_found'],
    examples: [{ title: 'Our logo and colour', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['platform.set_branding'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'platform.set_branding',
    context: 'C22',
    summary:
      'Set a tenant’s logo (a vault file or an https URL), its accent colour and its own domain; a field left out keeps its value, clear empties the fields it names. An accent that does not keep a contrast of 4.5:1 with white text and with the white page is refused, with a darker one that does (suggestion). A new domain waits for its TXT record (platform.verify_domain); ask the school’s IT or the Noema Academy team to add it. An owner or admin. Refused when the revision moved on (0: the first save).',
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        revision: REVISION,
        logo: REF,
        accent: COLOUR,
        domain: str({ minLength: 4, maxLength: L.maxDomain }),
        clear: arr(oneOf(['logo', 'accent', 'domain']), { maxItems: 3 }),
      },
      ['tenantId', 'revision'],
    ),
    output: branding,
    errors: [...changes],
    emits: ['BrandingChanged'],
    expectedRevision: true,
    examples: [
      {
        title: 'Our blue',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', revision: 0, accent: '#1f4e9a', logo: 'vault:brand/logo.svg' },
      },
      {
        title: 'A yellow too light to read',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', revision: 1, accent: '#ffe066' },
        error: 'input.constraint',
      },
      { title: 'Our own address', audience: 'admin', input: { tenantId: 'tn_abc123', revision: 1, domain: 'learn.lyceum.example' } },
    ],
    nextActions: ['platform.verify_domain'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'platform.upload_logo',
    context: 'C22',
    summary:
      'Get a signed, resumable (TUS) upload for the tenant’s logo, a PNG, JPEG or WebP picture of at most 512 KB, to send straight to the file store within two hours (chunks of chunkSize bytes to endpoint, the token in the x-signature header); then save the logo it names with platform.set_branding, which checks that the picture arrived. An owner or admin.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID, mime: oneOf([...LOGO_MIMES]), size: int({ minimum: 1, maximum: L.maxLogoBytes }) }, [
      'tenantId',
      'mime',
      'size',
    ]),
    output: obj(
      {
        logo: REF,
        upload: obj({ endpoint: str(), bucket: str(), path: str(), token: str(), expiresAt: WHEN, chunkSize: int({ minimum: 1 }) }, [
          'endpoint',
          'bucket',
          'path',
          'token',
          'expiresAt',
          'chunkSize',
        ]),
      },
      ['logo', 'upload'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LogoUploadStarted'],
    idempotent: false,
    examples: [{ title: 'Our logo as a picture', audience: 'admin', input: { tenantId: 'tn_abc123', mime: 'image/png', size: 48000 } }],
    nextActions: ['platform.set_branding'],
    runs: 'server',
    mcp: false,
  }),
  command({
    name: 'platform.verify_domain',
    context: 'C22',
    summary:
      'Check the tenant’s own domain: when its TXT record (_noema-verify.<domain>) says the token platform.get_branding shows, the domain is verified and serves this tenant; otherwise it stays pending (rule domain_unverified). A domain another tenant verified is refused. An owner or admin.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: branding,
    errors: [...errors],
    emits: ['DomainVerified'],
    idempotent: true,
    examples: [{ title: 'Is our record there yet?', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  // ── rooms and reservations ─────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'org.add_resource',
    context: 'C2',
    summary:
      'Add a room, lab, hall or piece of equipment, kept by a unit or by the whole tenant, with its capacity and its place: campus, building, floor, the floor plan’s picture and its point on it (x, y from 0 to 1, from the top left), so it can be picked on a map. Whoever may keep rooms in that unit (the whole tenant’s: a manager).',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        unitId: UNIT_ID,
        kind: oneOf([...RESOURCE_KINDS]),
        name: text(L.maxResourceName),
        capacity: int({ minimum: 1, maximum: L.maxCapacity }),
        place,
      },
      ['tenantId', 'kind', 'name'],
    ),
    output: resource,
    errors: [...errors],
    emits: ['ResourceAdded'],
    idempotent: false,
    examples: [
      {
        title: 'Room 12 on the first floor',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          kind: 'room',
          name: 'Room 12',
          capacity: 28,
          place: { campus: 'Main', building: 'A', floor: '1', plan: 'vault:plans/a1.png', x: 0.42, y: 0.18 },
        },
      },
    ],
    nextActions: ['org.reserve_resource'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'org.list_resources',
    context: 'C2',
    summary:
      'A tenant’s rooms and resources, by name, optionally of one unit (with the whole tenant’s), kind, campus or building; with the floor plans they sit on (campus, building, floor, picture), for picking a room from a list or on a map. Any member reads them.',
    audiences: [...STAFF, 'learner', 'guardian', 'agent'],
    input: obj(
      { tenantId: TENANT_ID, unitId: UNIT_ID, kind: oneOf([...RESOURCE_KINDS]), campus: text(L.maxPlace), building: text(L.maxPlace) },
      ['tenantId'],
    ),
    output: obj(
      {
        resources: arr(resource),
        plans: arr(obj({ campus: str(), building: str(), floor: str(), plan: str() }, ['plan'])),
      },
      ['resources', 'plans'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'The rooms of building A', audience: 'teacher', input: { tenantId: 'tn_abc123', building: 'A' } }],
    nextActions: ['org.list_reservations', 'org.find_free_resource'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'org.find_free_resource',
    context: 'C2',
    summary:
      'The rooms and resources free for the whole of a span (at most 31 days), by name, optionally of one unit, kind, campus or building, or with room for at least so many. Any member asks.',
    audiences: [...STAFF, 'learner', 'agent'],
    input: obj(
      {
        tenantId: TENANT_ID,
        from: WHEN,
        to: WHEN,
        unitId: UNIT_ID,
        kind: oneOf([...RESOURCE_KINDS]),
        campus: text(L.maxPlace),
        building: text(L.maxPlace),
        minCapacity: int({ minimum: 1, maximum: L.maxCapacity }),
      },
      ['tenantId', 'from', 'to'],
    ),
    output: obj({ resources: arr(resource) }, ['resources']),
    errors: [...errors],
    examples: [
      {
        title: 'A room for 25 on Monday morning',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', from: '2027-03-01T08:00:00+02:00', to: '2027-03-01T10:00:00+02:00', minCapacity: 25 },
      },
    ],
    nextActions: ['org.reserve_resource'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'org.list_reservations',
    context: 'C2',
    summary:
      'The active reservations of up to 50 rooms or resources in a span (at most 31 days), by start: one room’s week, or several rooms side by side. Any member sees when a room is taken.',
    audiences: [...STAFF, 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID, resourceIds: arr(RESOURCE_ID, { minItems: 1, maxItems: 50 }), from: WHEN, to: WHEN }, [
      'tenantId',
      'resourceIds',
      'from',
      'to',
    ]),
    output: obj({ reservations: arr(reservation) }, ['reservations']),
    errors: [...errors],
    examples: [
      {
        title: 'Room 12 this week',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', resourceIds: ['rs_room0012'], from: '2027-03-01T00:00:00+02:00', to: '2027-03-08T00:00:00+02:00' },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'org.reserve_resource',
    context: 'C2',
    summary:
      'Reserve a room or resource for a span (at most a day, not in the past), with a title and the class it is for. A teacher, staff member or manager, or a role in the room’s unit that allows reserving. The same room is never booked twice at one moment (the database refuses it too): an overlap is refused with the rule double_booking.',
    audiences: [...STAFF],
    input: obj(
      { tenantId: TENANT_ID, resourceId: RESOURCE_ID, from: WHEN, to: WHEN, title: text(L.maxReservationTitle), classId: CLASS_ID },
      ['tenantId', 'resourceId', 'from', 'to', 'title'],
    ),
    output: reservation,
    errors: [...errors],
    emits: ['ResourceReserved'],
    idempotent: false,
    examples: [
      {
        title: 'Room 12 for 2B’s test',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          resourceId: 'rs_room0012',
          from: '2027-03-01T08:00:00+02:00',
          to: '2027-03-01T09:30:00+02:00',
          title: '2B test',
        },
      },
    ],
    nextActions: ['org.cancel_reservation'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'org.cancel_reservation',
    context: 'C2',
    summary:
      'Cancel an active reservation: the room is free again at that time. The person who reserved it, a manager, or whoever keeps the room’s unit. Cancelling twice changes nothing.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, reservationId: RESERVATION_ID }, ['tenantId', 'reservationId']),
    output: reservation,
    errors: ['state.not_found'],
    emits: ['ReservationCancelled'],
    idempotent: true,
    examples: [{ title: 'The test moved', audience: 'teacher', input: { tenantId: 'tn_abc123', reservationId: 'rv_abc12345' } }],
    runs: 'server',
    mcp: true,
  }),
  // ── a class's staff ────────────────────────────────────────────────────────────────────────────────────────────────
  command({
    name: 'class.add_coteacher',
    context: 'C4',
    summary:
      'Add a co-teacher to a class: they teach it with its teachers (they see and run it as a teacher does). A teacher, admin or owner of the tenant. Its teachers, a manager, or a role in the class’s unit that allows adding class staff. Adding them again changes nothing.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, personId: PERSON }, ['tenantId', 'classId', 'personId']),
    output: staffEntry,
    errors: [...errors],
    emits: ['CoteacherAdded'],
    idempotent: true,
    examples: [
      { title: 'Nikos co-teaches 2B', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123', personId: 'p_nikos' } },
    ],
    nextActions: ['class.list_staff'],
    runs: 'server',
  }),
  command({
    name: 'class.add_assistant',
    context: 'C4',
    summary:
      'Add an assistant to a class: they are one of its members and help (they see the class), they do not run or grade it. A teacher, staff member, admin or owner of the tenant. Its teachers, a manager, or a role in the class’s unit that allows adding class staff. Adding them again changes nothing.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, personId: PERSON }, ['tenantId', 'classId', 'personId']),
    output: staffEntry,
    errors: [...errors],
    emits: ['AssistantAdded'],
    idempotent: true,
    examples: [
      { title: 'Eva assists in 2B', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123', personId: 'p_eva' } },
    ],
    nextActions: ['class.list_staff'],
    runs: 'server',
  }),
  query({
    name: 'class.list_staff',
    context: 'C4',
    summary:
      'Who teaches and helps in a class: the person who made it, the teachers who joined it, its co-teachers and its assistants, each once (the strongest place first). The class’s members and the managers read it.',
    audiences: [...STAFF, 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID }, ['tenantId', 'classId']),
    output: obj({ classId: CLASS_ID, staff: arr(staffEntry) }, ['classId', 'staff']),
    errors: ['state.not_found'],
    examples: [{ title: 'Who teaches 2B?', audience: 'learner', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
];
