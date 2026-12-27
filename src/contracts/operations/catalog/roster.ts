/**
 * Roster import and sources that keep in sync (plan S1-SSO, docs/adr/079), on the server (noema-api), context C20: a
 * school connects its sources (a CSV of its own, OneRoster 1.2 as CSV files or over REST, Google Classroom, Microsoft
 * School Data Sync), sees what an import would change before it does (preview → apply, idempotent through the
 * ExternalIdMap: a second import of the same data changes nothing), reads the report, and lets remote sources keep in
 * sync on a schedule (a sync that would remove too much waits for a person). A tenant's managers; the switch `sso`.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import {
  CHANGE_ACTIONS,
  EXTERNAL_ID_PATTERN,
  MAP_KINDS,
  ROSTER_KINDS,
  ROSTER_LIMITS as L,
  ROSTER_RUN_ID_PATTERN,
  ROSTER_SOURCE_ID_PATTERN,
  RUN_STATUSES,
} from '../../roster.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const SOURCE_ID = str({ pattern: ROSTER_SOURCE_ID_PATTERN });
const RUN_ID = str({ pattern: ROSTER_RUN_ID_PATTERN });
const UNIT_ID = str({ pattern: '^ou_[A-Za-z0-9_-]{6,64}$' });
const DIGEST = str({ pattern: '^[0-9a-f]{64}$' });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const HTTPS = str({ maxLength: 2000, pattern: '^https://\\S+$' });
const text = (max: number): ReturnType<typeof str> => str({ minLength: 1, maxLength: max, pattern: '\\S' });
const CSV = str({ maxLength: L.maxCsvBytes });
const FILES = obj({}, [], { additionalProperties: CSV });

const counts = obj(
  {
    add: int({ minimum: 0 }),
    update: int({ minimum: 0 }),
    remove: int({ minimum: 0 }),
    restore: int({ minimum: 0 }),
    held: int({ minimum: 0 }),
    unchanged: int({ minimum: 0 }),
    problems: int({ minimum: 0 }),
  },
  ['add', 'update', 'remove', 'restore', 'held', 'unchanged', 'problems'],
);
const problem = obj({ at: str(), code: str(), field: str() }, ['at', 'code']);
const change = obj(
  {
    kind: oneOf([...MAP_KINDS]),
    action: oneOf([...CHANGE_ACTIONS]),
    externalId: str(),
    internalId: str(),
    label: str(),
    fields: obj({}, [], { additionalProperties: obj({ from: { type: ['string', 'null'] }, to: { type: ['string', 'null'] } }) }),
  },
  ['kind', 'action', 'externalId', 'label'],
);
const run = obj(
  {
    id: RUN_ID,
    tenantId: TENANT_ID,
    sourceId: SOURCE_ID,
    trigger: oneOf(['upload', 'sync', 'scim']),
    status: oneOf([...RUN_STATUSES]),
    digest: DIGEST,
    counts,
    problems: arr(problem),
    heldFor: str(),
    createdAt: WHEN,
    appliedAt: WHEN,
    expiresAt: WHEN,
    changes: arr(change),
    nextOffset: int({ minimum: 0 }),
  },
  ['id', 'tenantId', 'sourceId', 'trigger', 'status', 'digest', 'counts', 'problems', 'createdAt'],
);
const source = obj(
  {
    id: SOURCE_ID,
    tenantId: TENANT_ID,
    kind: oneOf([...ROSTER_KINDS]),
    name: str(),
    status: oneOf(['active', 'paused']),
    baseUrl: str(),
    tokenUrl: str(),
    clientId: str(),
    directoryTenant: str(),
    domain: str(),
    connectionId: str(),
    secretKept: bool(),
    parentUnitId: UNIT_ID,
    everyHours: int(),
    autoApply: bool(),
    lastSyncAt: WHEN,
    lastTriedAt: WHEN,
    nextSyncAt: WHEN,
    lastError: str(),
    pausedBy: str({ enum: ['manager', 'failures'] }),
    failures: int({ minimum: 0 }),
    lastRun: run,
    waiting: arr(run),
    revision: int({ minimum: 1 }),
  },
  ['id', 'tenantId', 'kind', 'name', 'status', 'secretKept', 'autoApply', 'revision'],
);
const MANAGERS = ['admin', 'agent'] as const;
const errors = ['state.not_found', 'input.constraint'] as const;

export const ROSTER_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'integ.connect_roster_source',
    context: 'C20',
    summary:
      'Connect a roster source of the school, or change one: a CSV of its own, OneRoster 1.2 CSV files, OneRoster 1.2 REST (base URL, token URL, client id and secret), Google Classroom (a service account’s key with domain-wide delegation), or Microsoft School Data Sync (an Entra app’s directory, client id and secret). A secret is kept sealed and never shown again. A remote source keeps in sync every few hours when everyHours is set; autoApply lets a sync apply by itself (one that removes too much still waits). New classes go under parentUnitId in the school’s tree. An owner or admin.',
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        sourceId: SOURCE_ID,
        revision: int({ minimum: 1 }),
        kind: oneOf(ROSTER_KINDS.filter(k => k !== 'scim')),
        name: text(L.maxName),
        status: oneOf(['active', 'paused']),
        baseUrl: HTTPS,
        tokenUrl: HTTPS,
        clientId: text(200),
        directoryTenant: str({ minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9.-]+$' }),
        domain: str({ minLength: 4, maxLength: 253 }),
        secret: str({ minLength: 1, maxLength: 10_000 }),
        parentUnitId: UNIT_ID,
        everyHours: int({ minimum: L.minEveryHours, maximum: L.maxEveryHours }),
        autoApply: bool(),
      },
      ['tenantId', 'kind', 'name'],
    ),
    output: source,
    errors: ['state.not_found', 'state.stale_revision', 'input.constraint'],
    emits: ['RosterSourceConnected'],
    idempotent: false,
    expectedRevision: true,
    examples: [
      { title: 'The secretary’s CSV', audience: 'admin', input: { tenantId: 'tn_abc123', kind: 'csv', name: 'Office CSV' } },
      {
        title: 'OneRoster from our SIS, every night',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          kind: 'oneroster_rest',
          name: 'SIS',
          baseUrl: 'https://sis.example.edu',
          tokenUrl: 'https://sis.example.edu/oauth/token',
          clientId: 'noema',
          secret: '…',
          everyHours: 24,
          autoApply: true,
        },
      },
    ],
    nextActions: ['integ.preview_roster_import', 'integ.sync_roster'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'integ.preview_roster_import',
    context: 'C20',
    summary:
      'See what an import would change before it does: read the source (a CSV given here, OneRoster CSV files given here, or a remote source read now), compare it with what this source brought before (the ExternalIdMap), and keep the plan as a run — people, classes, enrolments and guardians to add, update, remove or bring back, the lines that could not be read, and the plan’s digest. Nothing changes until integ.apply_roster_import. An owner or admin.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, sourceId: SOURCE_ID, csv: CSV, files: FILES }, ['tenantId', 'sourceId']),
    output: run,
    errors: [...errors, 'dependency.unavailable', 'auth.forbidden'],
    emits: ['RosterPreviewed'],
    idempotent: false,
    bulkBody: true,
    examples: [
      {
        title: 'This year’s list from the office',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          sourceId: 'rsrc_abc123',
          csv: 'id,role,given_name,family_name,email,class_id,class\ns1,learner,Lena,K,,c1,1A\nt1,teacher,Maria,P,maria@lyceum.edu.gr,c1,1A',
        },
      },
    ],
    nextActions: ['integ.get_import_report', 'integ.apply_roster_import'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'integ.apply_roster_import',
    context: 'C20',
    summary:
      'Apply a previewed run, exactly as it was shown: give its digest. Refused when what it would change now differs (another import came first: preview again) or the preview is older than a week. Accounts are made for new people (Supabase Auth; a child without an address gets one that never receives mail), memberships, class spaces (and class units under the source’s unit), enrolments and guardians follow; people and enrolments the source no longer has end. Applying it twice changes nothing more. An owner or admin.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, runId: RUN_ID, digest: DIGEST }, ['tenantId', 'runId', 'digest']),
    output: run,
    errors: [...errors, 'dependency.unavailable'],
    emits: ['RosterImported'],
    examples: [
      {
        title: 'Apply what I saw',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', runId: 'rrun_abc123', digest: '0'.repeat(64) },
      },
    ],
    nextActions: ['integ.get_import_report'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'integ.readmit_roster_person',
    context: 'C20',
    summary:
      'Readmit a person the school took out (their data erased, or their membership ended by hand), whom a source still lists: their add shows as held in the import report, never carried out by itself. Give the source and the external id the report shows; the next import, sync or SCIM push of that source adds them like anyone new. readmitted false: the source holds no one by that id. An owner or admin.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, sourceId: SOURCE_ID, externalId: str({ pattern: EXTERNAL_ID_PATTERN }) }, [
      'tenantId',
      'sourceId',
      'externalId',
    ]),
    output: obj({ tenantId: TENANT_ID, sourceId: SOURCE_ID, readmitted: bool() }, ['tenantId', 'sourceId', 'readmitted']),
    errors: [...errors],
    emits: ['RosterPersonReadmitted'],
    examples: [
      {
        title: 'She is back at the school',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', sourceId: 'rsrc_abc123', externalId: 's-1042' },
      },
    ],
    nextActions: ['integ.preview_roster_import', 'integ.sync_roster'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'integ.get_import_report',
    context: 'C20',
    summary:
      'A run’s report: its state, counts, the lines that could not be read, and a page of its changes (each with the fields that change, from → to). An owner or admin.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, runId: RUN_ID, offset: int({ minimum: 0 }), limit: int({ minimum: 1, maximum: L.maxReportPage }) }, [
      'tenantId',
      'runId',
    ]),
    output: run,
    errors: ['state.not_found'],
    examples: [{ title: 'What did last night’s sync do?', audience: 'admin', input: { tenantId: 'tn_abc123', runId: 'rrun_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'integ.get_sync_status',
    context: 'C20',
    summary:
      'Every roster source of the school: its kind, whether it keeps in sync and when next, its last sync and run, a failure if the last one failed, and the runs that wait for a person (previews, and syncs held because they would remove too much). An owner or admin.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ tenantId: TENANT_ID, sources: arr(source) }, ['tenantId', 'sources']),
    errors: ['state.not_found'],
    examples: [{ title: 'Are our sources in sync?', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['integ.sync_roster', 'integ.apply_roster_import'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'integ.sync_roster',
    context: 'C20',
    summary:
      'Sync a remote source now (Google Classroom, Microsoft School Data Sync, OneRoster REST), as the worker does on its schedule: read it, plan, and apply by itself when the source allows it and the plan removes no more than a tenth of what it brought (at most 50); otherwise the run waits as a preview. An owner or admin.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, sourceId: SOURCE_ID }, ['tenantId', 'sourceId']),
    output: run,
    errors: [...errors, 'dependency.unavailable', 'auth.forbidden'],
    emits: ['RosterSynced'],
    idempotent: false,
    examples: [{ title: 'Sync Classroom now', audience: 'admin', input: { tenantId: 'tn_abc123', sourceId: 'rsrc_abc123' } }],
    nextActions: ['integ.get_import_report'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'integ.sync_oneroster',
    context: 'C20',
    summary:
      'Sync a OneRoster 1.2 source: over REST it is read now; as CSV the files of the SIS’s export are given here. Then as integ.sync_roster: applied by itself when the source allows it and the plan does not remove too much, else a run that waits for a person. An owner or admin.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, sourceId: SOURCE_ID, files: FILES }, ['tenantId', 'sourceId']),
    output: run,
    errors: [...errors, 'dependency.unavailable', 'auth.forbidden'],
    emits: ['OneRosterSynced'],
    idempotent: false,
    bulkBody: true,
    examples: [{ title: 'Tonight’s OneRoster export', audience: 'admin', input: { tenantId: 'tn_abc123', sourceId: 'rsrc_abc123' } }],
    nextActions: ['integ.get_import_report'],
    runs: 'server',
    mcp: true,
  }),
];
