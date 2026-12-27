/**
 * Notifications (plan TH1-NOT, docs/adr/033): what a person is told, on which channels, and when. A notification names
 * its kind and the ids it is about; the app and the e-mail say it in the person's language (docs/i18n.md: codes and
 * params, never words). Every kind reaches the app (`in_app`); a person chooses the other channels per kind, and quiet
 * hours in their own time zone hold e-mail and push until the quiet hours end.
 */
export const NOTIFY_KINDS = [
  'share.proposed',
  'share.ended',
  'class.posted',
  'enrol.joined',
  'assign.published',
  'assign.graded',
  'assign.resubmit',
  'assign.peer_review',
  'tutor.report',
  'tutor.reminder',
  // a school's announcements and conversations (TH1-COMM, docs/adr/082)
  'comm.announcement',
  'comm.message',
  // office hours (S1-OFF, docs/adr/088): a booking made or moved, a booking cancelled, a reminder the day before
  'office.booked',
  'office.cancelled',
  'office.reminder',
  // a progress report sent to a learner and their guardians (S1-GRD, docs/adr/091)
  'grades.report',
  // a peer observation asked of the person, or answered or declined for them (TD1-SIM, docs/adr/100); params
  // { observationId, event: OBSERVATION_EVENTS }
  'tdev.observation',
  // wellbeing alerts (S1-LRS, docs/adr/097): an alert handed to the counsellors; a counsellor's invitation to talk (no signal,
  // no note: only who would like to talk, and about whom)
  'wellbeing.escalated',
  'wellbeing.contact',
  // a wellbeing role (counsellor, wellbeing alert reviewer) given or ended, told to the school's counsellors, or its owners
  // when it has none (phase-4 review S1-01); params { event: WELLBEING_ROLE_EVENTS, role, personId, unitId, by,
  // opens: the screen the reader opens — roles (a manager), alerts (a counsellor, the holder of one given), none }
  'wellbeing.role',
  // children's sign-in held for everyone (phase-4 review S1-R2-03): a child's card locked or the class's page paused, told
  // to the class's teachers; params { event: SIGN_IN_HELD_EVENTS, classId, personId (the card's child), until }
  'sso.sign_in_held',
  // a roster source that needs a manager (phase-4 review S1-R2-04): its scheduled syncs started failing, failures in a row
  // paused it, or the manager it syncs as left; told to the tenant's managers; params { sourceId, reason: ROSTER_ATTENTION }
  'roster.attention',
  // a scheduled announcement not sent because it came due too late (the switch `comm` was off meanwhile; phase-4 review
  // S1-R2-14), told to its author; params { announcementId, sendAt }
  'comm.announcement_missed',
  // credentials (C1-CRED, docs/adr/104, 105): a credential issued to the reader, and one of theirs revoked (with its reason)
  'cred.issued',
  'cred.revoked',
  // a learning platform registered or changed (U1-LTI, docs/adr/092; phase-5 review S1-13): the tenant's other owners
  // are told, since its launches sign people in; params { platformId, change: registered | changed }
  'integ.lti_platform',
] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];
/** What happened to a peer observation, the `event` of a notification of kind tdev.observation (its words choose by it). */
export const OBSERVATION_EVENTS = ['requested', 'submitted', 'declined'] as const;
export type ObservationEvent = (typeof OBSERVATION_EVENTS)[number];
/** What happened to a wellbeing role, the `event` of a notification of kind wellbeing.role. */
export const WELLBEING_ROLE_EVENTS = ['given', 'ended'] as const;
export type WellbeingRoleEvent = (typeof WELLBEING_ROLE_EVENTS)[number];
/** What held a class's sign-in, the `event` of a notification of kind sso.sign_in_held. */
export const SIGN_IN_HELD_EVENTS = ['card_locked', 'page_paused'] as const;
export type SignInHeldEvent = (typeof SIGN_IN_HELD_EVENTS)[number];
export const isNotifyKind = (k: string): k is NotifyKind => (NOTIFY_KINDS as readonly string[]).includes(k);

/** Channels besides the app itself, which always gets every notification. */
export const NOTIFY_CHANNELS = ['email', 'push'] as const;
export type NotifyChannel = (typeof NOTIFY_CHANNELS)[number];

/** Before a person chooses: e-mail for what asks them to act, the app alone for the rest. */
export const DEFAULT_CHANNELS: Readonly<Record<NotifyKind, readonly NotifyChannel[]>> = Object.freeze({
  'share.proposed': ['email'],
  'share.ended': [],
  'class.posted': [],
  'enrol.joined': ['email'],
  'assign.published': ['email'],
  'assign.graded': ['email'],
  'assign.resubmit': ['email'],
  'assign.peer_review': ['email'],
  'tutor.report': ['email'],
  'tutor.reminder': ['email'],
  'comm.announcement': ['email'],
  'comm.message': ['email'],
  'office.booked': ['email'],
  'office.cancelled': ['email'],
  'office.reminder': ['email'],
  'grades.report': ['email'],
  'tdev.observation': ['email'],
  'wellbeing.escalated': ['email'],
  'wellbeing.contact': ['email'],
  'wellbeing.role': ['email'],
  'sso.sign_in_held': [],
  'roster.attention': ['email'],
  'comm.announcement_missed': ['email'],
  'cred.issued': ['email'],
  'cred.revoked': ['email'],
  'integ.lti_platform': ['email'],
});

export const NOTIFICATION_ID_PATTERN = '^nt_[A-Za-z0-9_-]{6,64}$';
/** "HH:MM", 24 hours */
export const CLOCK_PATTERN = '^([01]\\d|2[0-3]):[0-5]\\d$';

export interface QuietHours {
  /** minutes after local midnight when they start, and when they end (they may cross midnight) */
  readonly from: number;
  readonly to: number;
}

export interface NotifyPrefs {
  readonly personId: string;
  /** per kind, the channels besides the app (a kind not named keeps DEFAULT_CHANNELS) */
  readonly channels: Readonly<Partial<Record<NotifyKind, readonly NotifyChannel[]>>>;
  readonly quiet: QuietHours | null;
  /** IANA time zone, e.g. Europe/Athens */
  readonly timeZone: string;
  /** BCP 47 tag of the person's UI language (the e-mail's language) */
  readonly locale: string;
  readonly updatedAt: number;
}

export const defaultPrefs = (personId: string): NotifyPrefs => ({
  personId,
  channels: {},
  quiet: null,
  timeZone: 'UTC',
  locale: 'en',
  updatedAt: 0,
});

export const channelsFor = (p: NotifyPrefs, kind: NotifyKind): readonly NotifyChannel[] => p.channels[kind] ?? DEFAULT_CHANNELS[kind];

export interface Notification {
  readonly id: string;
  readonly personId: string;
  readonly tenantId: string;
  readonly kind: NotifyKind;
  /** ids only: what the notification is about (a contract, a class and a post, an invitation) */
  readonly params: Readonly<Record<string, string>>;
  /** what caused it (an event, a post): one notification of a kind per person and cause */
  readonly source: string;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly readAt: number | null;
}

export type DeliveryStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';

export interface Delivery {
  readonly notificationId: string;
  readonly channel: NotifyChannel;
  readonly personId: string;
  /** epoch ms: not before (quiet hours) */
  readonly dueAt: number;
  readonly status: DeliveryStatus;
  readonly attempts: number;
  readonly sentAt: number | null;
}

/** At most this many tries per delivery; the waits between them. */
export const MAX_ATTEMPTS = 5;
export const RETRY_MS: readonly number[] = [60_000, 300_000, 1_800_000, 7_200_000];

export const minutesOf = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const clockOf = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

interface Wall {
  readonly y: number;
  readonly mo: number;
  readonly d: number;
  readonly min: number;
}
/** the local date and minute of the day at an instant */
function wall(t: number, tz: string): Wall {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(t);
  const n = (type: string): number => Number(parts.find(p => p.type === type)?.value ?? 'NaN');
  return { y: n('year'), mo: n('month'), d: n('day'), min: n('hour') * 60 + n('minute') };
}
/** the instant a local date and minute names in a time zone. A minute that happens twice (the clocks put back) is read
 *  as the later one, and a minute that does not exist (the clocks put forward) with the offset after the change
 *  (02:30 → 03:30): both as PostgreSQL reads `timestamp at time zone` (inst.quiet_end). */
function instant(y: number, mo: number, d: number, min: number, tz: string): number {
  const naive = Date.UTC(y, mo - 1, d, Math.floor(min / 60), min % 60);
  const offset = (t: number): number => {
    const w = wall(t, tz);
    return Date.UTC(w.y, w.mo - 1, w.d, Math.floor(w.min / 60), w.min % 60) - Math.floor(t / 60_000) * 60_000;
  };
  // the offsets in force a day either side: each gives a reading; the ones that name that minute are real
  const readings = [naive - offset(naive - 86_400_000), naive - offset(naive + 86_400_000)];
  const real = readings.filter(t => {
    const w = wall(t, tz);
    return w.y === y && w.mo === mo && w.d === d && w.min === min;
  });
  return Math.max(...(real.length > 0 ? real : readings));
}

/** When something that happens at `now` may reach a person outside the app: `now`, or the end of their quiet hours. */
export function quietEnd(now: number, quiet: QuietHours | null, tz: string): number {
  if (!quiet || quiet.from === quiet.to) return now;
  const w = wall(now, tz);
  const inside = quiet.from < quiet.to ? w.min >= quiet.from && w.min < quiet.to : w.min >= quiet.from || w.min < quiet.to;
  if (!inside) return now;
  // the end is today, or tomorrow when the quiet hours started today and cross midnight
  const tomorrow = quiet.from > quiet.to && w.min >= quiet.from;
  const day = new Date(Date.UTC(w.y, w.mo - 1, w.d + (tomorrow ? 1 : 0)));
  return instant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), quiet.to, tz);
}

/**
 * Web Push (RFC 8030, 8291, 8292): a person's devices each give the app a push subscription (the push service's
 * endpoint and the device's keys); the worker encrypts each push for the device, signs it with the server's VAPID key,
 * and posts it to the endpoint. Only the push services of the browsers are called (PUSH_SERVICES), never another host.
 */
export interface PushSubscription {
  readonly personId: string;
  /** the push service's address for this device */
  readonly endpoint: string;
  /** the device's P-256 public key and auth secret (base64url) */
  readonly p256dh: string;
  readonly auth: string;
  readonly createdAt: number;
}
/** a person keeps at most this many devices; the oldest goes */
export const MAX_PUSH_DEVICES = 10;
/** the push services of the browsers (host names, and the domains whose hosts are theirs) */
export const PUSH_SERVICES: readonly string[] = Object.freeze([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
  'notify.windows.com',
]);
export const P256DH_PATTERN = '^[A-Za-z0-9_-]{86,88}={0,2}$';
export const PUSH_AUTH_PATTERN = '^[A-Za-z0-9_-]{21,24}={0,2}$';

/** Why an endpoint is not a browser's push service (null: it is). It must be written as browsers write it (the URL's own
 *  form, no fragment), so one device has one key: an alias such as `…#x` would reach the same device under another. */
export function pushEndpointProblem(raw: string): 'not_url' | 'not_https' | 'not_canonical' | 'not_push_service' | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'not_url';
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return 'not_https';
  if (raw.includes('#') || u.href !== raw) return 'not_canonical';
  const host = u.hostname.toLowerCase();
  return PUSH_SERVICES.some(s => host === s || host.endsWith(`.${s}`)) ? null : 'not_push_service';
}
