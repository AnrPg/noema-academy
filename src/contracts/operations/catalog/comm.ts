/**
 * Notifications (plan TH1-NOT, docs/adr/033), context C11, on the server (noema-api). A person's notifications and
 * choices are their own business, so none of these is served to agents over MCP.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, open, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import {
  CLOCK_PATTERN,
  MAX_PUSH_DEVICES,
  NOTIFICATION_ID_PATTERN,
  NOTIFY_CHANNELS,
  NOTIFY_KINDS,
  P256DH_PATTERN,
  PUSH_AUTH_PATTERN,
} from '../../notify.ts';

const NOTIFICATION_ID = str({ pattern: NOTIFICATION_ID_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const CLOCK = str({ pattern: CLOCK_PATTERN });
const kind = oneOf([...NOTIFY_KINDS]);
const channel = oneOf([...NOTIFY_CHANNELS]);
const CURSOR = str({ maxLength: 120 });

const notification = obj(
  {
    id: NOTIFICATION_ID,
    tenantId: str(),
    kind,
    params: open('the ids the notification is about (a contract, a class and a post, an invitation)'),
    // what it is about and where it leads (phase-2 review R2-S3-06): the title of the assignment or class it names, as
    // the reader may read it (never a person's name or free text), and the screen that shows the item
    subject: str({ minLength: 1, maxLength: 120 }),
    link: str({ pattern: '^#/inst/[A-Za-z0-9_/-]{0,200}$' }),
    createdAt: WHEN,
    readAt: WHEN,
    deliveries: arr(
      obj({ channel, status: oneOf(['pending', 'sending', 'sent', 'failed', 'skipped']), dueAt: WHEN, sentAt: WHEN }, [
        'channel',
        'status',
        'dueAt',
      ]),
    ),
  },
  ['id', 'tenantId', 'kind', 'params', 'createdAt'],
);
const channelsByKind = obj(Object.fromEntries(NOTIFY_KINDS.map(k => [k, arr(channel, { maxItems: NOTIFY_CHANNELS.length })])), []);
const prefs = obj(
  {
    channels: channelsByKind,
    quiet: obj({ from: CLOCK, to: CLOCK }, ['from', 'to']),
    timeZone: str({ minLength: 1, maxLength: 64 }),
    locale: str({ pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$' }),
  },
  ['channels', 'timeZone', 'locale'],
);

export const COMM_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'comm.get_notifications',
    context: 'C11',
    summary:
      'Your notifications, newest first, in pages, with how many are unread and what became of their e-mails: each names its kind and the ids it is about; the app says it in your language.',
    audiences: ['admin', 'teacher', 'learner', 'guardian'],
    input: obj({ unreadOnly: bool(), cursor: CURSOR, limit: int({ minimum: 1, maximum: 100 }) }, []),
    output: obj({ notifications: arr(notification), unread: int({ minimum: 0 }), next: CURSOR }, ['notifications', 'unread']),
    errors: [],
    examples: [{ title: 'What is new', audience: 'learner', input: { unreadOnly: true } }],
    runs: 'server',
  }),
  command({
    name: 'comm.mark_read',
    context: 'C11',
    summary: 'Mark your notifications read: those named, or all of them.',
    audiences: ['admin', 'teacher', 'learner', 'guardian'],
    input: obj({ ids: arr(NOTIFICATION_ID, { minItems: 1, maxItems: 100 }), all: bool() }, []),
    output: obj({ read: int({ minimum: 0 }), unread: int({ minimum: 0 }) }, ['read', 'unread']),
    errors: ['input.invalid'],
    emits: ['NotificationsRead'],
    idempotent: true,
    examples: [{ title: 'All read', audience: 'learner', input: { all: true } }],
    runs: 'server',
  }),
  query({
    name: 'comm.get_preferences',
    context: 'C11',
    summary: 'Your choices: per kind, the channels besides the app; your quiet hours and time zone; the language of your e-mails.',
    audiences: ['admin', 'teacher', 'learner', 'guardian'],
    input: obj({}, []),
    output: prefs,
    errors: [],
    examples: [{ title: 'My choices', audience: 'learner', input: {} }],
    runs: 'server',
  }),
  command({
    name: 'comm.set_preferences',
    context: 'C11',
    summary:
      'Choose, per kind, the channels besides the app (every notification reaches the app), quiet hours in your time zone (e-mail and push wait until they end) and the language of your e-mails. What you leave out stays as it was.',
    audiences: ['admin', 'teacher', 'learner', 'guardian'],
    input: obj(
      {
        channels: channelsByKind,
        quiet: obj({ from: CLOCK, to: CLOCK }, ['from', 'to']),
        noQuiet: bool(),
        timeZone: str({ minLength: 1, maxLength: 64 }),
        locale: str({ pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$' }),
      },
      [],
    ),
    output: prefs,
    errors: ['input.invalid'],
    emits: ['NotificationPreferencesSet'],
    idempotent: true,
    examples: [
      {
        title: 'Quiet at night, in Athens',
        audience: 'learner',
        input: { quiet: { from: '22:00', to: '07:00' }, timeZone: 'Europe/Athens', channels: { 'class.posted': ['email'] } },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'comm.get_push_key',
    context: 'C11',
    summary:
      "The server's Web Push key (VAPID, base64url), for the browser's pushManager.subscribe(); available is false when push is not set up.",
    audiences: ['admin', 'teacher', 'learner', 'guardian'],
    input: obj({}, []),
    output: obj({ available: bool(), publicKey: str({ pattern: '^[A-Za-z0-9_-]{86,88}$' }) }, ['available']),
    errors: [],
    examples: [{ title: 'The key', audience: 'learner', input: {} }],
    runs: 'server',
  }),
  command({
    name: 'comm.subscribe_push',
    context: 'C11',
    summary: `Get your notifications as pushes on this device too (the browser's push subscription: its endpoint and keys). You keep your ${String(MAX_PUSH_DEVICES)} newest devices; push goes only where your choices name it.`,
    audiences: ['admin', 'teacher', 'learner', 'guardian'],
    input: obj(
      {
        endpoint: str({ minLength: 9, maxLength: 1000, pattern: '^https://' }),
        keys: obj({ p256dh: str({ pattern: P256DH_PATTERN }), auth: str({ pattern: PUSH_AUTH_PATTERN }) }, ['p256dh', 'auth']),
      },
      ['endpoint', 'keys'],
    ),
    output: obj({ devices: int({ minimum: 0 }) }, ['devices']),
    errors: ['input.invalid'],
    emits: ['PushSubscribed'],
    idempotent: true,
    examples: [
      {
        title: 'This browser',
        audience: 'learner',
        input: {
          endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
          keys: {
            p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
            auth: 'tBHItJI5svbpez7KI4CCXg',
          },
        },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'comm.get_push_state',
    context: 'C11',
    summary:
      'Whether this device gets pushes (its endpoint is subscribed on the server) and whether it gets them for you, not for another account that signed in on it before. The tenant names the screen asking; pushes are per person and device.',
    audiences: ['admin', 'teacher', 'learner', 'guardian'],
    input: obj({ tenantId: str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' }), endpoint: str({ minLength: 9, maxLength: 1000 }) }, ['endpoint']),
    output: obj({ subscribed: bool(), accountMatches: bool() }, ['subscribed', 'accountMatches']),
    errors: [],
    sensitiveInput: true,
    examples: [{ title: 'Is this browser mine?', audience: 'learner', input: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123' } }],
    runs: 'server',
  }),
  command({
    name: 'comm.unsubscribe_push',
    context: 'C11',
    summary: 'Stop pushes to one of your devices (its endpoint).',
    audiences: ['admin', 'teacher', 'learner', 'guardian'],
    input: obj({ endpoint: str({ minLength: 9, maxLength: 1000 }) }, ['endpoint']),
    output: obj({ removed: bool(), devices: int({ minimum: 0 }) }, ['removed', 'devices']),
    errors: [],
    emits: ['PushUnsubscribed'],
    idempotent: true,
    examples: [{ title: 'Not on this browser', audience: 'learner', input: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123' } }],
    runs: 'server',
  }),
];
