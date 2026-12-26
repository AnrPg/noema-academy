/**
 * A person's calendar feed (plan L4-ICS, docs/adr/085), on the server (noema-api), context C20: a secret address a
 * calendar app subscribes to, which keeps the person's lessons, syllabus days, content openings, due times and school
 * calendar up to date, as they may read them (a guardian: their wards' too, as far as a guardian may see them). The
 * person makes it, resets it (a new address; the old one stops) and disconnects it; the feed itself is served at
 * `/calendar/v1/<token>.ics` to whoever holds the address. A person's own, never an agent's (the address is a secret):
 * not over MCP. The tenant's switch `calendar`.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CALENDAR_FEED_ID_PATTERN, CALENDAR_KINDS, FEED_STATES } from '../../calendar.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const KINDS = arr(oneOf([...CALENDAR_KINDS]), { minItems: 1, maxItems: CALENDAR_KINDS.length });
const PEOPLE = ['admin', 'teacher', 'learner', 'guardian'] as const;

const feed = obj(
  {
    tenantId: TENANT_ID,
    state: oneOf([...FEED_STATES]),
    feedId: str({ pattern: CALENDAR_FEED_ID_PATTERN }),
    url: str({ pattern: '^https?://\\S+\\.ics$' }),
    webcalUrl: str({ pattern: '^webcal://\\S+\\.ics$' }),
    kinds: KINDS,
    version: int({ minimum: 1 }),
    createdAt: WHEN,
    lastReadAt: WHEN,
    disconnectedAt: WHEN,
  },
  ['tenantId', 'state'],
);

export const CALENDAR_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'integ.connect_calendar',
    context: 'C20',
    summary:
      'Make the signed-in person’s calendar feed in a tenant, or change it: a secret address (url, webcalUrl) to subscribe to in a calendar app (Google, Apple, Outlook), which keeps their lessons, the days of their syllabus, when content opens, due times and the school’s calendar up to date — as they may read them; a guardian’s holds their wards’ lessons, due times and school calendar too. kinds chooses what it holds (all by default). reset: a new address, and the old one stops working at once. A disconnected feed comes back with a new address. The address is a secret: keep it like a password.',
    audiences: [...PEOPLE],
    input: obj({ tenantId: TENANT_ID, kinds: KINDS, reset: bool() }, ['tenantId']),
    output: feed,
    errors: ['state.not_found', 'state.stale_revision', 'input.constraint'],
    emits: ['CalendarConnected'],
    idempotent: false,
    examples: [
      { title: 'My calendar in my phone', audience: 'learner', input: { tenantId: 'tn_abc123' } },
      { title: 'Lessons and due dates only', audience: 'teacher', input: { tenantId: 'tn_abc123', kinds: ['lessons', 'assignments'] } },
      { title: 'Someone saw my address: a new one', audience: 'guardian', input: { tenantId: 'tn_abc123', reset: true } },
    ],
    nextActions: ['integ.get_feed_url', 'integ.disconnect_calendar'],
    runs: 'server',
  }),
  query({
    name: 'integ.get_feed_url',
    context: 'C20',
    summary:
      'The signed-in person’s calendar feed in a tenant: whether it is connected, its address (url, webcalUrl) to subscribe to, what it holds and when a calendar app last fetched it (null: not set up in one yet). state none: never made; disconnected; key_changed: the server’s key changed and the address no longer works (integ.connect_calendar makes a new one).',
    audiences: [...PEOPLE],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: feed,
    errors: ['state.not_found'],
    examples: [{ title: 'My calendar address', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['integ.connect_calendar'],
    runs: 'server',
  }),
  command({
    name: 'integ.disconnect_calendar',
    context: 'C20',
    summary:
      'Stop the signed-in person’s calendar feed in a tenant: its address answers nothing from now on (a calendar app that subscribed keeps what it had, and gets nothing new). integ.connect_calendar makes a new address.',
    audiences: [...PEOPLE],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: feed,
    errors: ['state.not_found', 'state.stale_revision', 'input.constraint'],
    emits: ['CalendarDisconnected'],
    examples: [{ title: 'No more calendar feed', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['integ.connect_calendar'],
    runs: 'server',
  }),
];
