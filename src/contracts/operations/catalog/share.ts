/**
 * The share contract per enrolment (plan E1-SHARE, docs/adr/018), contexts C13 and C3, on the server (noema-api). A
 * contract and the learner's events are the learner's own business and their teachers', so none of these is served to
 * agents over MCP.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, open, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import {
  EXPORT_PAGE,
  MAX_EXPORT_PAGE,
  MAX_SHARE_BATCH,
  MAX_SHARE_DAYS,
  MAX_SHARE_SUBJECTS,
  SHARE_BODY_BYTES,
  SHARE_CONTRACT_ID_PATTERN,
  SHARE_DETAILS,
  SHARE_SUBJECT_PATTERN,
  SHAREABLE_TYPES,
} from '../../share.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CONTRACT_ID = str({ pattern: SHARE_CONTRACT_ID_PATTERN });
const ENROLMENT_ID = str({ pattern: '^en_[A-Za-z0-9_-]{1,64}$' });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const DAY = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const HLC = str({ pattern: '^\\d{15}-\\d{5}-[A-Za-z0-9_-]{1,64}$' });
const type = oneOf([...SHAREABLE_TYPES]);
const state = oneOf(['proposed', 'active', 'paused', 'declined', 'ended']);
const CURSOR = str({ maxLength: 300 });
/** the export's cursor: a contract id, a stamp and an event id (S2-34) */
const EXPORT_CURSOR = str({ minLength: 1, maxLength: 600 });

const terms = obj(
  {
    subjects: arr(str({ pattern: SHARE_SUBJECT_PATTERN }), { minItems: 1, maxItems: MAX_SHARE_SUBJECTS }),
    types: arr(type, { minItems: 1, maxItems: SHAREABLE_TYPES.length }),
    detail: oneOf([...SHARE_DETAILS]),
    from: WHEN,
    days: int({ minimum: 1, maximum: MAX_SHARE_DAYS }),
  },
  ['subjects', 'types', 'detail'],
);
const seen = obj({ type, count: int({ minimum: 0 }), lastAt: WHEN }, ['type', 'count', 'lastAt']);
const contract = obj(
  {
    id: CONTRACT_ID,
    tenantId: TENANT_ID,
    enrolmentId: ENROLMENT_ID,
    personId: str(),
    classId: str(),
    subjects: arr(str()),
    types: arr(type),
    detail: oneOf([...SHARE_DETAILS]),
    from: WHEN,
    until: WHEN,
    state,
    proposedBy: str(),
    proposedAt: WHEN,
    acceptedAt: WHEN,
    endedAt: WHEN,
    seen: arr(seen),
  },
  ['id', 'tenantId', 'enrolmentId', 'personId', 'subjects', 'types', 'detail', 'from', 'state', 'proposedBy', 'proposedAt'],
);
const outgoing = obj(
  {
    eventId: str({ minLength: 1, maxLength: 200 }),
    type,
    subject: str({ pattern: SHARE_SUBJECT_PATTERN }),
    item: str({ maxLength: 200 }),
    day: DAY,
    hlc: HLC,
    data: open('the event’s data (raw), or {count, correct} (aggregate)'),
  },
  ['eventId', 'type', 'day', 'hlc', 'data'],
);
const shared = obj(
  {
    contractId: CONTRACT_ID,
    enrolmentId: ENROLMENT_ID,
    eventId: str(),
    type,
    subject: str(),
    item: str(),
    day: DAY,
    hlc: str(),
    detail: oneOf([...SHARE_DETAILS]),
    data: open('as sent'),
    receivedAt: WHEN,
  },
  ['contractId', 'enrolmentId', 'eventId', 'type', 'day', 'hlc', 'detail', 'data', 'receivedAt'],
);

export const SHARE_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'learn.set_share_contract',
    context: 'C13',
    summary:
      'The share contract of an enrolment, step by step: a teacher of the class (or a manager) proposes the terms (subjects, kinds of events, raw or per day, from when and for how long); the learner accepts or declines; the learner, a teacher or a manager ends it. Accepting needs the learner’s consent to learning_data. Personal records (reflections, predictions, metacognition…) are never shared, whatever the terms.',
    audiences: ['admin', 'teacher', 'learner'],
    input: obj(
      {
        tenantId: TENANT_ID,
        action: oneOf(['propose', 'accept', 'decline', 'end']),
        enrolmentId: ENROLMENT_ID,
        contractId: CONTRACT_ID,
        terms,
      },
      ['tenantId', 'action'],
    ),
    output: contract,
    errors: ['state.not_found', 'input.invalid', 'input.constraint'],
    emits: ['ShareContractChanged'],
    nextActions: ['learn.get_share_contract', 'iam.record_consent'],
    examples: [
      {
        title: 'Propose: answers and finished chapters of Mechanics, per day, for a term',
        audience: 'teacher',
        input: {
          tenantId: 'tn_abc123',
          action: 'propose',
          enrolmentId: 'en_abc123',
          terms: { subjects: ['cmech1'], types: ['answer.given', 'chapter.finished'], detail: 'aggregate', days: 120 },
        },
      },
      { title: 'Accept it', audience: 'learner', input: { tenantId: 'tn_abc123', action: 'accept', contractId: 'sc_abc123' } },
    ],
    runs: 'server',
  }),
  query({
    name: 'learn.get_share_contract',
    context: 'C13',
    summary:
      'Share contracts with where each stands and what its readers see (how many events of each kind, the last one): a learner’s own (what my teacher sees), or an enrolment’s for its teachers and the tenant’s managers.',
    audiences: ['admin', 'teacher', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, enrolmentId: ENROLMENT_ID, contractId: CONTRACT_ID }, ['tenantId']),
    output: obj({ contracts: arr(contract) }, ['contracts']),
    errors: ['state.not_found'],
    examples: [{ title: 'What my teacher sees', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'learn.share_events',
    context: 'C13',
    summary: `The learner’s device sends what an active contract covers (at most ${String(MAX_SHARE_BATCH)} events a call), filtered on the device; the server checks each again and keeps it once (by its id). A call with anything the contract does not cover is refused whole.`,
    audiences: ['learner'],
    // a body of its own size, its largest valid input with a margin, not a person's 250 MiB (src/interfaces/body.ts,
    // docs/adr/029, phase-3 review R4-01)
    maxBodyBytes: SHARE_BODY_BYTES,
    input: obj({ tenantId: TENANT_ID, contractId: CONTRACT_ID, events: arr(outgoing, { maxItems: MAX_SHARE_BATCH }) }, [
      'tenantId',
      'contractId',
      'events',
    ]),
    output: obj({ kept: int({ minimum: 0 }), already: int({ minimum: 0 }) }, ['kept', 'already']),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LearningEventsShared'],
    idempotent: true,
    examples: [
      {
        title: 'Yesterday, per day',
        audience: 'learner',
        input: {
          tenantId: 'tn_abc123',
          contractId: 'sc_abc123',
          events: [
            {
              eventId: 'agg:2026-12-22:cmech1-s01:answer.given',
              type: 'answer.given',
              subject: 'cmech1-s01',
              day: '2026-12-22',
              hlc: '001766400000000-00000-dev1',
              data: { count: 12, correct: 9 },
            },
          ],
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'learn.get_shared_events',
    context: 'C13',
    summary:
      'The events a contract let through, in time order, in pages: the learner, their guardian, the class’s teachers and the tenant’s managers read the same.',
    audiences: ['admin', 'teacher', 'learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, contractId: CONTRACT_ID, cursor: CURSOR, limit: int({ minimum: 1, maximum: 500 }) }, [
      'tenantId',
      'contractId',
    ]),
    output: obj({ events: arr(shared), next: CURSOR }, ['events']),
    errors: ['state.not_found'],
    examples: [{ title: 'What was shared', audience: 'learner', input: { tenantId: 'tn_abc123', contractId: 'sc_abc123' } }],
    runs: 'server',
  }),
  query({
    name: 'enrol.portability_preview',
    context: 'C3',
    summary:
      'What the server holds of the caller’s learning in a tenant (enrolments, share contracts, shared events) before they take it with them; their own learning log stays theirs on their device whatever happens.',
    audiences: ['learner', 'guardian', 'teacher'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj(
      { enrolments: int({ minimum: 0 }), contracts: int({ minimum: 0 }), sharedEvents: int({ minimum: 0 }), logStaysOnDevice: bool() },
      ['enrolments', 'contracts', 'sharedEvents', 'logStaysOnDevice'],
    ),
    errors: ['state.not_found'],
    nextActions: ['enrol.export_my_learning'],
    examples: [{ title: 'Before I leave the school', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'enrol.export_my_learning',
    context: 'C3',
    summary: `Take your learning with you: your enrolments, share contracts and the events they let through in a tenant, as JSON (GDPR art. 20), in pages: each page holds the enrolments, the contracts and up to “limit” events (default ${String(EXPORT_PAGE)}); ask again with “next” as the cursor until no “next” comes, and join the pages’ events.`,
    audiences: ['learner', 'teacher'],
    input: obj({ tenantId: TENANT_ID, cursor: EXPORT_CURSOR, limit: int({ minimum: 1, maximum: MAX_EXPORT_PAGE }) }, ['tenantId']),
    output: obj(
      {
        tenantId: TENANT_ID,
        exportedAt: WHEN,
        enrolments: arr(open('an enrolment')),
        contracts: arr(contract),
        events: arr(shared),
        next: EXPORT_CURSOR,
      },
      ['tenantId', 'exportedAt', 'enrolments', 'contracts', 'events'],
    ),
    errors: ['state.not_found'],
    emits: ['LearningExportRequested'],
    examples: [
      { title: 'Export my learning', audience: 'learner', input: { tenantId: 'tn_abc123' } },
      {
        title: 'The next page',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', cursor: 'sc_abc123|001766400000000-00000-dev1|ev_abc123' },
      },
    ],
    runs: 'server',
  }),
];
