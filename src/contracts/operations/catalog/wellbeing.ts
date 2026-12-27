/**
 * Wellbeing alerts (plan S1-LRS, docs/adr/097; code Μ5), on the server (noema-api), context C16 with C11. Two roles, and
 * only they, see an alert: the school counsellor and the wellbeing alert reviewer (unit roles `counsellor` and
 * `wellbeing_reviewer`), for the learners at or below the unit their role is given in; to anyone else an alert does not exist.
 * Signals are explainable patterns that are not sensitive in themselves (a drop of handed-in work, a drop of attendance,
 * work handed in late at night again and again), from the times of hand-ins and the marks of attendance only: no emotion is
 * inferred, no camera, microphone or voice is used, no message or text of the learner is read. An alert is a suggestion: a
 * draft until a person reviews it, and it never leaves the two roles — only a counsellor, after a review, invites the
 * learner, the family or the teachers to talk, and the invitation names no signal and no note. An agent may only scan (its
 * alerts are drafts, marked as an agent's). Behind the tenant's switches `wellbeing_alerts` and `school`.
 *
 * High-risk use under the EU AI Act, treated so for minors (docs/compliance/high_risk.json Μ5): a person always decides.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import {
  ALERT_ACTIONS,
  ALERT_ID_PATTERN,
  ALERT_ORIGINS,
  ALERT_STATUSES,
  REVIEW_DECISIONS,
  ROUTE_TARGETS,
  WELLBEING_LIMITS as L,
  WELLBEING_SIGNALS,
} from '../../wellbeing.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const ALERT_ID = str({ pattern: ALERT_ID_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const STAFF = ['teacher'] as const;
const HIGH_RISK = { aiActHighRisk: true, humanOversight: 'none' } as const;
const REVIEWED = { aiActHighRisk: true, humanOversight: 'review' } as const;
/**
 * a scan an agent may run: high-risk, and overseen by the alert's own review — every alert it raises is a draft marked as
 * an agent's until a counsellor or wellbeing alert reviewer reviews it. It queues no item in the managers' oversight queue,
 * since the managers are exactly whom ADR 097 keeps out of wellbeing data (phase-4 review S1-14)
 */
const SCANNED = { aiActHighRisk: true, humanOversight: 'none' } as const;
const changes = ['state.not_found', 'state.stale_revision', 'input.constraint'] as const;

const count = (min = 1) => ({ type: ['integer', 'null'], minimum: min, maximum: L.maxCount });
const thresholdProps = {
  windowDays: int({ minimum: L.minWindowDays, maximum: L.maxWindowDays }),
  activityDrop: { type: ['integer', 'null'], minimum: 1, maximum: 10_000 },
  minActivity: int({ minimum: 1, maximum: L.maxCount }),
  attendanceDrop: { type: ['integer', 'null'], minimum: 1, maximum: 10_000 },
  minLessons: int({ minimum: 1, maximum: L.maxCount }),
  lateNights: count(),
  nightFrom: int({ minimum: 0, maximum: 1439 }),
  nightTo: int({ minimum: 0, maximum: 1439 }),
  minSignals: int({ minimum: 1, maximum: WELLBEING_SIGNALS.length }),
};
const thresholds = obj(thresholdProps, Object.keys(thresholdProps));
const rules = obj({ thresholds, setBy: PERSON, setAt: WHEN, revision: int({ minimum: 0 }) }, ['thresholds', 'revision']);
const signal = obj(
  {
    kind: oneOf([...WELLBEING_SIGNALS]),
    key: str(),
    params: { type: 'object', additionalProperties: { type: 'number' } },
    refs: arr(str({ maxLength: 100 }), { maxItems: L.maxRefs }),
  },
  ['kind', 'key', 'params', 'refs'],
);
const alert = obj(
  {
    id: ALERT_ID,
    learnerId: PERSON,
    status: oneOf([...ALERT_STATUSES]),
    origin: oneOf([...ALERT_ORIGINS]),
    signals: arr(signal),
    raisedAt: WHEN,
    updatedAt: WHEN,
    revision: int({ minimum: 1 }),
    reviewed: bool(),
  },
  ['id', 'learnerId', 'status', 'origin', 'signals', 'raisedAt', 'updatedAt', 'revision', 'reviewed'],
);
const review = obj(
  {
    id: str({ pattern: '^wv_[A-Za-z0-9_-]{6,64}$' }),
    action: oneOf([...ALERT_ACTIONS]),
    routedTo: oneOf([...ROUTE_TARGETS]),
    recipients: int({ minimum: 0 }),
    note: str({ maxLength: L.maxNote }),
    reviewedBy: PERSON,
    reviewedAt: WHEN,
  },
  ['id', 'action', 'recipients', 'note', 'reviewedBy', 'reviewedAt'],
);
const changed = obj({ alert, review }, ['alert', 'review']);

export const WELLBEING_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'agents.get_wellbeing_rules',
    context: 'C16',
    summary:
      'The school’s wellbeing thresholds (any member: they say nothing about anyone): the days looked back on, the drop of handed-in work and of attendance between the earlier and the recent half that counts, how many hand-ins at night (and when the night is, in the school’s time), and how many signals make an alert. Defaults until someone sets them.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: rules,
    examples: [{ title: 'The thresholds in force', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'agents.set_wellbeing_rules',
    context: 'C16',
    summary:
      'Set the school’s wellbeing thresholds (the counsellor of the whole school, or a manager): what is not given keeps its value; null switches a signal off.',
    audiences: [...STAFF, 'admin'],
    input: obj({ tenantId: TENANT_ID, thresholds: obj(thresholdProps), revision: int({ minimum: 0 }) }, [
      'tenantId',
      'thresholds',
      'revision',
    ]),
    output: rules,
    errors: [...changes],
    emits: ['WellbeingRulesSet'],
    idempotent: false,
    expectedRevision: true,
    examples: [
      {
        title: 'Three late nights are enough',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', thresholds: { lateNights: 3 }, revision: 0 },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'agents.scan_wellbeing',
    context: 'C16',
    summary:
      'Look for wellbeing signals among the learners your wellbeing role reaches (a counsellor or a wellbeing alert reviewer, or an agent for them): from the times of hand-ins and the marks of attendance only, against the school’s thresholds. A learner with signals gets a new alert — a draft until a person reviews it, marked as an agent’s when an agent scanned — or their open alert is updated. Answers counts only. No emotion, camera, voice or text is read.',
    audiences: [...STAFF, 'agent'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ learners: int({ minimum: 0 }), raised: int({ minimum: 0 }), updated: int({ minimum: 0 }), at: WHEN }, [
      'learners',
      'raised',
      'updated',
      'at',
    ]),
    errors: ['input.constraint'],
    emits: ['WellbeingScanned'],
    idempotent: false,
    risk: SCANNED,
    examples: [{ title: 'This week’s scan', audience: 'agent', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['agents.list_wellbeing_alerts'],
    mcp: true,
    runs: 'server',
  }),
  query({
    name: 'agents.list_wellbeing_alerts',
    context: 'C16',
    summary:
      'The wellbeing alerts of the learners your role reaches, newest change first (a counsellor or a wellbeing alert reviewer only; open ones unless statuses or open: false say otherwise), each with its signals and status, and the counts per status. Nobody else sees them.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        learnerId: PERSON,
        statuses: arr(oneOf([...ALERT_STATUSES]), { minItems: 1, maxItems: ALERT_STATUSES.length }),
        open: bool(),
        limit: int({ minimum: 1, maximum: L.maxList }),
      },
      ['tenantId'],
    ),
    output: obj({ alerts: arr(alert), counts: { type: 'object', additionalProperties: { type: 'integer' } }, at: WHEN }, [
      'alerts',
      'counts',
      'at',
    ]),
    risk: HIGH_RISK,
    examples: [{ title: 'The review cards', audience: 'teacher', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['agents.get_wellbeing_alert'],
    runs: 'server',
  }),
  query({
    name: 'agents.get_wellbeing_alert',
    context: 'C16',
    summary:
      'One wellbeing alert explained (a counsellor or a wellbeing alert reviewer whose role reaches the learner): each signal with what was measured, the school’s threshold and the hand-ins or lessons it rests on; what it does not say (nothing about feelings, nothing read of what the learner wrote); its history of reviews and notes; and what you may do next.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, alertId: ALERT_ID }, ['tenantId', 'alertId']),
    output: obj(
      {
        alert,
        history: arr(review),
        thresholds,
        explanation: obj({ key: str(), not: str() }, ['key', 'not']),
        youMay: obj({ review: bool(), escalate: bool(), contact: bool() }, ['review', 'escalate', 'contact']),
      },
      ['alert', 'history', 'thresholds', 'explanation', 'youMay'],
    ),
    errors: ['state.not_found'],
    risk: HIGH_RISK,
    examples: [{ title: 'Why this alert', audience: 'teacher', input: { tenantId: 'tn_abc123', alertId: 'wa_abc12345' } }],
    nextActions: ['agents.review_wellbeing_alert', 'agents.route_wellbeing_alert'],
    runs: 'server',
  }),
  command({
    name: 'agents.review_wellbeing_alert',
    context: 'C16',
    summary:
      'Review a wellbeing alert (a counsellor or a wellbeing alert reviewer, a person): acknowledge it (seen; watch), dismiss it (not a concern), or add a note. The review and the note stay in the alert’s history, seen only by the two roles; nothing is sent.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        alertId: ALERT_ID,
        decision: oneOf([...REVIEW_DECISIONS]),
        note: str({ maxLength: L.maxNote }),
        revision: int({ minimum: 1 }),
      },
      ['tenantId', 'alertId', 'decision', 'revision'],
    ),
    output: changed,
    errors: [...changes],
    emits: ['WellbeingAlertReviewed'],
    idempotent: false,
    expectedRevision: true,
    risk: REVIEWED,
    examples: [
      {
        title: 'Seen; I’ll keep an eye on it',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', alertId: 'wa_abc12345', decision: 'acknowledge', note: 'Exams week.', revision: 1 },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'agents.route_wellbeing_alert',
    context: 'C16',
    summary:
      'Take a wellbeing alert further (a person): to the counsellors whose role reaches the learner (escalate: they are told and see the alert), or — a counsellor only, after the alert was reviewed, with the reason written down — invite the learner, their guardians or their teachers to talk. The invitation says only who would like to talk and about whom: never a signal, a note or that there was an alert.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        alertId: ALERT_ID,
        to: oneOf([...ROUTE_TARGETS]),
        note: str({ maxLength: L.maxNote }),
        revision: int({ minimum: 1 }),
      },
      ['tenantId', 'alertId', 'to', 'revision'],
    ),
    output: changed,
    errors: [...changes],
    emits: ['WellbeingAlertRouted'],
    idempotent: false,
    expectedRevision: true,
    risk: REVIEWED,
    examples: [
      {
        title: 'Hand it to the counsellor',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', alertId: 'wa_abc12345', to: 'counsellor', revision: 2 },
      },
    ],
    runs: 'server',
  }),
];
