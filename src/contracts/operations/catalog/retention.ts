/**
 * Retention, erasure and export (plan M2-RET, docs/adr/023; GDPR art. 5(1)(e), 15, 17, 20), context C21, on the server
 * (noema-api). Asking for an erasure or an export is a person's own act, so neither is served to agents over MCP;
 * reading the periods and an erasure's receipt is.
 */
import { command, job, query } from '../define.ts';
import { arr, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { ERASURE_CONTEXTS, EXPORT_FORMAT, RETENTION_CATEGORIES } from '../../retention.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const PERSON = str({ minLength: 1, maxLength: 128 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const ERASURE_ID = str({ pattern: '^er_[A-Za-z0-9_-]{6,64}$' });
const category = oneOf(RETENTION_CATEGORIES.map(c => c.id));
const status = oneOf(['requested', 'running', 'done', 'failed']);
const counts = obj({}, [], { additionalProperties: int({ minimum: 0 }) });

const step = obj({ context: oneOf([...ERASURE_CONTEXTS]), erased: counts, anonymised: counts, retained: arr(str()), at: WHEN }, [
  'context',
  'erased',
  'anonymised',
  'retained',
  'at',
]);
const erasure = obj(
  {
    requestId: ERASURE_ID,
    subjectId: PERSON,
    requestedBy: PERSON,
    status,
    createdAt: WHEN,
    finishedAt: WHEN,
    steps: arr(step),
    pending: arr(oneOf([...ERASURE_CONTEXTS])),
  },
  ['requestId', 'subjectId', 'requestedBy', 'status', 'createdAt', 'steps', 'pending'],
);

export const RETENTION_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'audit.get_retention',
    context: 'C21',
    summary:
      'How long the tenant keeps each category of server data: the period in force, the default, the range it may be set in and why. Any member of the tenant.',
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj(
      {
        categories: arr(
          obj(
            {
              id: category,
              days: int({ minimum: 1 }),
              defaultDays: int({ minimum: 1 }),
              minDays: int({ minimum: 1 }),
              maxDays: int({ minimum: 1 }),
              basis: str(),
              setBy: PERSON,
              setAt: WHEN,
            },
            ['id', 'days', 'defaultDays', 'minDays', 'maxDays', 'basis'],
          ),
        ),
      },
      ['categories'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'How long is the log kept?', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'audit.set_retention',
    context: 'C21',
    summary: 'Set how many days the tenant keeps one category of data, within the range the law allows for it. A manager of the tenant.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID, category, days: int({ minimum: 1, maximum: 36500 }) }, ['tenantId', 'category', 'days']),
    output: obj({ id: category, days: int({ minimum: 1 }) }, ['id', 'days']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['SettingChanged'],
    idempotent: true,
    examples: [
      {
        title: 'Keep oversight decisions three years',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', category: 'oversight_items', days: 1095 },
      },
      {
        title: 'Below the legal minimum',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', category: 'audit_log', days: 30 },
        error: 'input.constraint',
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'audit.request_erasure',
    context: 'C21',
    summary:
      'Erase what the server holds about a person in the tenant (GDPR art. 17): every context deletes it, or anonymises what must stay as proof, and the request ends with a receipt. The person themselves, a guardian of a learner under the age of consent, or a manager. An owner hands the tenant over first.',
    audiences: ['learner', 'guardian', 'admin'],
    input: obj({ tenantId: TENANT_ID, subjectId: PERSON }, ['tenantId', 'subjectId']),
    output: obj({ requestId: ERASURE_ID, status }, ['requestId', 'status']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['ErasureRequested'],
    nextActions: ['audit.get_erasure'],
    examples: [{ title: 'Erase me', audience: 'learner', input: { tenantId: 'tn_abc123', subjectId: 'p_learner' } }],
    runs: 'server',
  }),
  query({
    name: 'audit.get_erasure',
    context: 'C21',
    summary:
      'An erasure and its receipt: each context’s step (rows deleted, anonymised, and what was kept and why) and the contexts still to run. The person who asked, or a manager.',
    audiences: ['learner', 'guardian', 'admin', 'agent'],
    input: obj({ tenantId: TENANT_ID, requestId: ERASURE_ID }, ['tenantId', 'requestId']),
    output: erasure,
    errors: ['state.not_found'],
    examples: [{ title: 'Is it done?', audience: 'learner', input: { tenantId: 'tn_abc123', requestId: 'er_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'audit.resume_erasure',
    context: 'C21',
    summary:
      'Run an open erasure again from where it stopped (a step that failed for good, for example while the database was away). Steps already done are not repeated. The person who asked, or a manager.',
    audiences: ['learner', 'guardian', 'admin'],
    input: obj({ tenantId: TENANT_ID, requestId: ERASURE_ID }, ['tenantId', 'requestId']),
    output: obj({ requestId: ERASURE_ID, status }, ['requestId', 'status']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['ErasureRequested'],
    nextActions: ['audit.get_erasure'],
    examples: [{ title: 'Try again', audience: 'admin', input: { tenantId: 'tn_abc123', requestId: 'er_abc123' } }],
    runs: 'server',
  }),
  job({
    name: 'audit.request_export',
    context: 'C21',
    summary: `Export what the server holds about a person in the tenant as one JSON document (${EXPORT_FORMAT}; GDPR art. 15, 20): memberships, relations, consents, the under-age mark, guardian requests and erasures, and under parts what every other context holds about them (notifications, enrolments and sharing, class posts, assignments, submissions with their versions, grades and comments, peer reviews, tutoring, gradebook entries and reteach groups). The person themselves, or a guardian of a learner under the age of consent. A job: its result is the document.`,
    audiences: ['learner', 'guardian', 'admin'],
    input: obj({ tenantId: TENANT_ID, subjectId: PERSON }, ['tenantId', 'subjectId']),
    output: obj({ id: str(), state: oneOf(['queued', 'running', 'done', 'failed']) }, ['id', 'state']),
    errors: ['state.not_found', 'auth.forbidden'],
    emits: ['DataExportRequested'],
    nextActions: ['jobs.get'],
    examples: [{ title: 'Download my data', audience: 'learner', input: { tenantId: 'tn_abc123', subjectId: 'p_learner' } }],
    runs: 'server',
  }),
];
