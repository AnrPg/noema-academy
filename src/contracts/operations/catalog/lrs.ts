/**
 * A school's learning record store (plan S1-LRS, docs/adr/097; code Λ3), on the server (noema-api), context C20: the LRS's
 * address, xAPI version and credentials (sealed with the server's key, never shown back), who the actor is (a pseudonym per
 * school by default), which kinds of statement go and on what basis; its status and the record of what was sent; pausing,
 * removing, trying again. The worker sends (docs/API_SERVER.md). The tenant's managers only, people only (an agent's call is
 * refused: person_acts), behind the tenant's switch `lrs` (off: switched_off; the data stays).
 *
 * The screen "Exports and learning record store" (UI-4; the owner chose A, two cards — B and C use the same calls) shows
 * S1-REP's exports (integ.get_export, integ.export_csv, integ.export_xapi) beside integ.get_lrs_status.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import {
  LRS_ACTORS,
  LRS_BASES,
  LRS_KINDS,
  LRS_LIMITS as L,
  LRS_OBJECTS,
  LRS_STATEMENT_ID_PATTERN,
  LRS_STATEMENT_STATUSES,
  LRS_STATUSES,
  XAPI_VERSIONS,
} from '../../lrs.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { PERIOD_ID_PATTERN } from '../../school.ts';
import { EXPORT_RECEIPT } from './school-reports.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const MANAGERS = ['admin'] as const;
const errors = ['input.constraint'] as const;

const lrsConfig = obj(
  {
    tenantId: TENANT_ID,
    endpoint: str({ maxLength: L.maxEndpoint }),
    version: oneOf([...XAPI_VERSIONS]),
    actor: oneOf([...LRS_ACTORS]),
    homePage: str({ maxLength: L.maxHomePage }),
    kinds: arr(oneOf([...LRS_KINDS]), { maxItems: LRS_KINDS.length }),
    basis: oneOf([...LRS_BASES]),
    status: oneOf([...LRS_STATUSES]),
    keyHint: str({ maxLength: 8 }),
    updatedBy: PERSON,
    updatedAt: WHEN,
    revision: int({ minimum: 1 }),
    lastSentAt: WHEN,
    lastError: str({ maxLength: 200 }),
    lastErrorAt: WHEN,
  },
  ['tenantId', 'endpoint', 'version', 'actor', 'homePage', 'kinds', 'basis', 'status', 'keyHint', 'updatedBy', 'updatedAt', 'revision'],
);
const counts = obj(
  { pending: int({ minimum: 0 }), sent: int({ minimum: 0 }), failed: int({ minimum: 0 }), cancelled: int({ minimum: 0 }) },
  ['pending', 'sent', 'failed', 'cancelled'],
);
const statement = obj(
  {
    id: str({ pattern: LRS_STATEMENT_ID_PATTERN }),
    kind: oneOf([...LRS_KINDS]),
    object: oneOf([...LRS_OBJECTS]),
    objectId: str({ maxLength: 200 }),
    status: oneOf([...LRS_STATEMENT_STATUSES]),
    attempts: int({ minimum: 0 }),
    occurredAt: WHEN,
    createdAt: WHEN,
    dueAt: WHEN,
    sentAt: WHEN,
    lastStatus: int(),
    lastError: str({ maxLength: 200 }),
  },
  ['id', 'kind', 'object', 'objectId', 'status', 'attempts', 'occurredAt', 'createdAt'],
);

export const LRS_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'integ.export_xapi',
    context: 'C20',
    summary:
      'Export a class’s learning over a term of the school’s calendar as xAPI statements (JSON), made as the school’s learning record store sends them: its actor (a pseudonym per school, or the learner’s id in the roster: a learner without one is left out and counted), the kinds of statement it chose, no learner whose erasure is under way and, on the basis of consent, only learners who gave it; no name or e-mail. Audited, with a receipt (rows, sha-256), never the content; integ.get_export makes it again. A manager, a person; needs the switches report_exports and lrs and a connected LRS.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, classId: str({ pattern: CLASS_ID_PATTERN }), termId: str({ pattern: PERIOD_ID_PATTERN }) }, [
      'tenantId',
      'classId',
      'termId',
    ]),
    output: obj(
      {
        receipt: EXPORT_RECEIPT,
        content: str(),
        mediaType: oneOf(['application/json']),
        statements: int({ minimum: 0 }),
        withoutRosterId: int({ minimum: 0 }),
      },
      ['receipt', 'content', 'mediaType', 'statements', 'withoutRosterId'],
    ),
    errors: [...errors, 'state.not_found'],
    emits: ['XapiExportRequested'],
    idempotent: false,
    examples: [
      { title: 'A class’s term as xAPI', audience: 'admin', input: { tenantId: 'tn_abc123', classId: 'cl_abc123', termId: 'cp_term0001' } },
    ],
    nextActions: ['integ.get_export', 'integ.list_exports'],
    runs: 'server',
  }),
  command({
    name: 'integ.configure_lrs',
    context: 'C20',
    summary:
      'Connect the school’s learning record store, or change it (a manager): its xAPI address (https, a public name), the version it speaks (1.0.3 or 2.0.0), its key and secret (sealed, never shown back; needed the first time, else only to change them), who the actor of a statement is (a pseudonym per school by default, or the learner’s id in the school’s roster), which statements go (handed in and attended by default; scored only when chosen), on what basis (the school’s task, or only learners whose consent to learning data is in force), and rotatePseudonyms to give every learner a new pseudonym. No name or e-mail ever goes.',
    audiences: [...MANAGERS],
    input: obj(
      {
        tenantId: TENANT_ID,
        endpoint: str({ minLength: 1, maxLength: L.maxEndpoint }),
        version: oneOf([...XAPI_VERSIONS]),
        key: str({ minLength: 1, maxLength: L.maxKey, pattern: '^[^:\\s]+$' }),
        secret: str({ minLength: 1, maxLength: L.maxSecret }),
        actor: oneOf([...LRS_ACTORS]),
        homePage: str({ maxLength: L.maxHomePage }),
        kinds: arr(oneOf([...LRS_KINDS]), { maxItems: LRS_KINDS.length }),
        basis: oneOf([...LRS_BASES]),
        rotatePseudonyms: bool(),
        revision: int({ minimum: 0 }),
      },
      ['tenantId', 'endpoint', 'version', 'revision'],
    ),
    output: obj({ config: lrsConfig, pseudonymsRotated: bool() }, ['config', 'pseudonymsRotated']),
    errors: [...errors, 'state.stale_revision'],
    emits: ['LrsConfigured'],
    idempotent: false,
    expectedRevision: true,
    examples: [
      {
        title: 'Connect the school’s LRS',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          endpoint: 'https://lrs.example.org/xapi',
          version: '2.0.0',
          key: 'noema',
          secret: 'a-long-secret',
          revision: 0,
        },
      },
    ],
    nextActions: ['integ.get_lrs_status'],
    runs: 'server',
  }),
  query({
    name: 'integ.get_lrs_status',
    context: 'C20',
    summary:
      'The school’s learning record store as its card shows it (a manager): whether one is connected, its settings without the secret (the first characters of the key only), sending or paused, the last statements accepted and the last failure, and the counts of the last 30 days (waiting, sent, failed, cancelled).',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ configured: bool(), config: lrsConfig, counts, since: WHEN, at: WHEN }, ['configured', 'counts', 'since', 'at']),
    examples: [{ title: 'The LRS card', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['integ.configure_lrs', 'integ.set_lrs_sending', 'integ.list_lrs_statements'],
    runs: 'server',
  }),
  command({
    name: 'integ.set_lrs_sending',
    context: 'C20',
    summary:
      'Stop sending to the school’s learning record store, or start again (a manager). Paused, nothing new is queued and nothing is sent; what waits goes once sending starts again.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, sending: bool(), revision: int({ minimum: 1 }) }, ['tenantId', 'sending', 'revision']),
    output: obj({ config: lrsConfig }, ['config']),
    errors: [...errors, 'state.stale_revision'],
    emits: ['LrsSendingSet'],
    idempotent: true,
    expectedRevision: true,
    examples: [{ title: 'Pause sending', audience: 'admin', input: { tenantId: 'tn_abc123', sending: false, revision: 1 } }],
    runs: 'server',
  }),
  command({
    name: 'integ.remove_lrs',
    context: 'C20',
    summary:
      'Disconnect the school’s learning record store (a manager): its address, credentials and pseudonym key are deleted and what waits is cancelled; the record of what was sent stays until its retention period ends.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ removed: bool(), cancelled: int({ minimum: 0 }) }, ['removed', 'cancelled']),
    errors: [...errors],
    emits: ['LrsRemoved'],
    idempotent: true,
    examples: [{ title: 'Disconnect the LRS', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'integ.list_lrs_statements',
    context: 'C20',
    summary:
      'The record of what was sent to the school’s learning record store, newest first (a manager): each statement’s id, kind, activity, status, tries, the LRS’s last answer and when it went — never the learner’s name.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, status: oneOf([...LRS_STATEMENT_STATUSES]), limit: int({ minimum: 1, maximum: L.maxList }) }, [
      'tenantId',
    ]),
    output: obj({ statements: arr(statement) }, ['statements']),
    examples: [{ title: 'What failed', audience: 'admin', input: { tenantId: 'tn_abc123', status: 'failed' } }],
    nextActions: ['integ.retry_lrs_statements'],
    runs: 'server',
  }),
  command({
    name: 'integ.retry_lrs_statements',
    context: 'C20',
    summary:
      'Put the statements that failed for good back in the send queue (a manager; with cancelled, also those cancelled), for example once the LRS’s credentials are fixed.',
    audiences: [...MANAGERS],
    input: obj({ tenantId: TENANT_ID, cancelled: bool() }, ['tenantId']),
    output: obj({ retried: int({ minimum: 0 }) }, ['retried']),
    errors: [...errors],
    emits: ['LrsStatementsRetried'],
    idempotent: false,
    examples: [{ title: 'Try the failed ones again', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
];
