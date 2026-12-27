/**
 * Webhooks (plan P0-HOOK, docs/adr/034; Standard Webhooks), context C20, on the server (noema-api): a tenant's managers
 * subscribe an endpoint of theirs to kinds of the tenant's events, see what was sent, stop it, and send events again.
 * Not served to agents over MCP: a subscription sends the tenant's events out of the platform.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { MAX_REPLAY, WEBHOOK_EVENTS, WEBHOOK_ID_PATTERN } from '../../webhooks.ts';

const TENANT = str({ minLength: 1, maxLength: 64 });
const WEBHOOK_ID = str({ pattern: WEBHOOK_ID_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const URL = str({ minLength: 9, maxLength: 2000, pattern: '^https://' });
const EVENT = oneOf([...WEBHOOK_EVENTS]);
const EVENTS = arr(EVENT, { minItems: 1, maxItems: WEBHOOK_EVENTS.length });

const subscription = obj(
  {
    id: WEBHOOK_ID,
    tenantId: TENANT,
    url: URL,
    events: arr(str()),
    description: str({ maxLength: 200 }),
    status: oneOf(['active', 'disabled']),
    disabledReason: oneOf(['unsubscribed', 'gone', 'failing']),
    createdBy: str(),
    createdAt: WHEN,
    disabledAt: WHEN,
  },
  ['id', 'tenantId', 'url', 'events', 'description', 'status', 'createdBy', 'createdAt'],
);
const delivery = obj(
  {
    id: str(),
    eventId: str(),
    eventType: str(),
    replay: bool(),
    status: oneOf(['pending', 'sending', 'sent', 'failed', 'cancelled']),
    attempts: int({ minimum: 0 }),
    dueAt: WHEN,
    sentAt: WHEN,
    lastStatus: int({ minimum: 100, maximum: 599 }),
    createdAt: WHEN,
  },
  ['id', 'eventId', 'eventType', 'replay', 'status', 'attempts', 'dueAt', 'createdAt'],
);

export const HOOKS_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'hooks.subscribe',
    context: 'C20',
    summary:
      "Send the tenant's events of the kinds named to an https endpoint of yours, signed by Standard Webhooks. The signing secret is shown here once: keep it to check the signatures.",
    description:
      'Only events that carry ids only and are not about a learner’s learning can be sent (that goes through a share contract). Each request has the headers webhook-id (the event’s id), webhook-timestamp and webhook-signature (v1, HMAC-SHA256 of "id.timestamp.body" with the secret). An endpoint that answers 2xx has it; 429, 5xx or no answer are tried again after 5 s, 5 min, 30 min, 2 h, 5 h and 10 h; 410 stops the subscription.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT, url: URL, events: EVENTS, description: str({ maxLength: 200 }) }, ['tenantId', 'url', 'events']),
    output: obj({ subscription, secret: str({ pattern: '^whsec_' }) }, ['subscription', 'secret']),
    errors: ['input.invalid', 'input.constraint', 'auth.forbidden'],
    emits: ['WebhookSubscribed'],
    idempotent: false,
    examples: [
      {
        title: 'New members to our student system',
        audience: 'admin',
        input: { tenantId: 'tn_school1', url: 'https://sis.example.org/noema', events: ['InvitationAccepted', 'EnrolmentWithdrawn'] },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'hooks.unsubscribe',
    context: 'C20',
    summary: 'Stop a subscription: nothing more is sent to it, and what waits is not sent. Its history stays.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT, subscriptionId: WEBHOOK_ID }, ['tenantId', 'subscriptionId']),
    output: subscription,
    errors: ['state.not_found', 'auth.forbidden'],
    emits: ['WebhookUnsubscribed'],
    idempotent: true,
    examples: [{ title: 'Stop it', audience: 'admin', input: { tenantId: 'tn_school1', subscriptionId: 'wh_abcdef12' } }],
    runs: 'server',
  }),
  query({
    name: 'hooks.list',
    context: 'C20',
    summary:
      "The tenant's webhook subscriptions, newest first, each with its latest deliveries (what was sent, when, the endpoint's answer), and the event kinds a subscription may name.",
    audiences: ['admin'],
    input: obj({ tenantId: TENANT, deliveries: int({ minimum: 0, maximum: 50 }) }, ['tenantId']),
    output: obj(
      { subscriptions: arr(obj({ subscription, deliveries: arr(delivery) }, ['subscription', 'deliveries'])), events: arr(str()) },
      ['subscriptions', 'events'],
    ),
    errors: ['auth.forbidden'],
    examples: [{ title: 'Our webhooks', audience: 'admin', input: { tenantId: 'tn_school1' } }],
    runs: 'server',
  }),
  command({
    name: 'hooks.replay',
    context: 'C20',
    summary: `Send events again to a subscription, with the same webhook-id (so your endpoint knows them): those named, or all since a time (only the failed ones, if you ask), at most ${String(MAX_REPLAY)}.`,
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT,
        subscriptionId: WEBHOOK_ID,
        eventIds: arr(str({ minLength: 1, maxLength: 200 }), { minItems: 1, maxItems: 100 }),
        since: WHEN,
        failedOnly: bool(),
      },
      ['tenantId', 'subscriptionId'],
    ),
    output: obj({ replayed: int({ minimum: 0 }) }, ['replayed']),
    errors: ['input.invalid', 'input.constraint', 'state.not_found', 'auth.forbidden'],
    emits: ['WebhookReplayed'],
    idempotent: false,
    examples: [
      {
        title: 'What failed since Monday',
        audience: 'admin',
        input: { tenantId: 'tn_school1', subscriptionId: 'wh_abcdef12', since: '2026-12-21T00:00:00Z', failedOnly: true },
      },
    ],
    runs: 'server',
  }),
];
