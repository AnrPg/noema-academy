/**
 * What the notify screens of the institutions area compute from the server's answers (docs/adr/033, 034): no words here,
 * only keys and plain values, so the unit tests check them without a page.
 */
import type {
  CommGetNotificationsOutput,
  CommGetPreferencesOutput,
  CommSetPreferencesInput,
  HooksListOutput,
  HooksSubscribeInput,
} from '../../../contracts/generated/ops-sdk.ts';
import { DEFAULT_CHANNELS, NOTIFY_CHANNELS, NOTIFY_KINDS, type NotifyChannel, type NotifyKind } from '../../../contracts/notify.ts';

export type InstNotification = CommGetNotificationsOutput['notifications'][number];
export type InstDelivery = NonNullable<InstNotification['deliveries']>[number];
export type InstHook = HooksListOutput['subscriptions'][number];

/** the languages an e-mail may be written in (the interface languages with reviewed or drafted e-mails) */
export const MAIL_LOCALES = ['en', 'el', 'ru', 'de', 'fr'] as const;

/** the editable form of a person's choices */
export interface PrefsDraft {
  readonly channels: Readonly<Record<NotifyKind, readonly NotifyChannel[]>>;
  readonly quietOn: boolean;
  readonly from: string;
  readonly to: string;
  readonly timeZone: string;
  readonly locale: string;
}

/** The server's choices as a form: a kind the person never chose shows its default channels; quiet hours 22:00–07:00 until set. */
export function prefsDraft(p: CommGetPreferencesOutput): PrefsDraft {
  const channels = {} as Record<NotifyKind, readonly NotifyChannel[]>;
  for (const k of NOTIFY_KINDS) channels[k] = NOTIFY_CHANNELS.filter(c => (p.channels[k] ?? DEFAULT_CHANNELS[k]).includes(c));
  return {
    channels,
    quietOn: !!p.quiet,
    from: p.quiet?.from ?? '22:00',
    to: p.quiet?.to ?? '07:00',
    timeZone: p.timeZone,
    locale: p.locale,
  };
}

/** one channel of one kind switched on or off */
export function toggleChannel(d: PrefsDraft, kind: NotifyKind, channel: NotifyChannel, on: boolean): PrefsDraft {
  const now = d.channels[kind].filter(c => c !== channel);
  const next = NOTIFY_CHANNELS.filter(c => (c === channel ? on : now.includes(c)));
  return { ...d, channels: { ...d.channels, [kind]: next } };
}

/** what comm.set_preferences gets: every kind's channels, the quiet hours or none, the time zone and the e-mails' language */
export function prefsInput(d: PrefsDraft): CommSetPreferencesInput {
  const channels: Partial<Record<NotifyKind, NotifyChannel[]>> = {};
  for (const k of NOTIFY_KINDS) channels[k] = [...d.channels[k]];
  return {
    channels,
    ...(d.quietOn ? { quiet: { from: d.from, to: d.to } } : { noQuiet: true }),
    timeZone: d.timeZone,
    locale: d.locale,
  };
}

/** true when some kind sends pushes (the device's switch then matters) */
export const usesPush = (d: PrefsDraft): boolean => NOTIFY_KINDS.some(k => d.channels[k].includes('push'));

/** the IANA time zones the browser knows, with the person's own first when it is missing */
export function timeZones(current: string): readonly string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: 'timeZone') => string[] };
  const all = typeof intl.supportedValuesOf === 'function' ? intl.supportedValuesOf('timeZone') : [];
  const list = all.includes('UTC') ? all : ['UTC', ...all];
  return list.includes(current) ? list : [current, ...list];
}

/** the browser's own time zone ('UTC' when it does not say) */
export const deviceTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** the key of a delivery's line (inst.notify.delivery.<channel>.<status>); a planned one that waits (more than a few
 *  minutes, so a device's clock a little off does not say so) is "later" */
export function deliveryKey(d: InstDelivery, now: number): string {
  const status = d.status === 'pending' && Date.parse(d.dueAt) > now + 300_000 ? 'later' : d.status;
  return `inst.notify.delivery.${d.channel}.${status}`;
}

/** the event kinds whose name holds every word of the filter (case ignored), in their order */
export function filterEvents(events: readonly string[], filter: string): readonly string[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? events.filter(e => words.every(w => e.toLowerCase().includes(w))) : events;
}

/** a new subscription like this one (its endpoint, kinds and description): a new secret, the old one then stopped */
export function renewInput(h: InstHook['subscription']): HooksSubscribeInput {
  return {
    tenantId: h.tenantId,
    url: h.url,
    events: [...h.events] as HooksSubscribeInput['events'],
    ...(h.description ? { description: h.description } : {}),
  };
}

/** a delivery that did not reach the endpoint (failed, or tried again and still waiting) */
export const deliveryTrouble = (d: InstHook['deliveries'][number]): boolean =>
  d.status === 'failed' || (d.status === 'pending' && d.attempts > 0);

/** a url the server may accept: https with a host name (the server checks the rest) */
export function plausibleUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password;
  } catch {
    return false;
  }
}

/**
 * What a notification is about, when the server says it (comm.get_notifications `subject`: a short title with no
 * personal free text) and where it leads (`link`, a #/inst address); both optional (R2-S3-06).
 */
export type InstNotice = InstNotification & { readonly subject?: string; readonly link?: string };

/** the screen a notification opens, by its kind and its ids (params), for a person with these roles; null: none */
export function noticeTarget(
  n: Pick<InstNotification, 'kind' | 'params'>,
  roles: readonly string[],
): { readonly screen: string; readonly params: Readonly<Record<string, string>> } | null {
  const p = n.params as Readonly<Record<string, unknown>>;
  const id = (k: string): string | null => (typeof p[k] === 'string' && p[k] ? p[k] : null);
  const staff = roles.some(r => r === 'owner' || r === 'admin' || r === 'teacher' || r === 'staff');
  const learner = roles.includes('learner') || roles.includes('guardian');
  const assignment = id('assignmentId'),
    klass = id('classId'),
    client = id('clientId'),
    report = id('reportId'),
    contract = id('contractId');
  switch (n.kind) {
    case 'assign.published':
    case 'assign.graded':
    case 'assign.resubmit':
    case 'assign.peer_review':
      if (assignment && roles.includes('learner')) return { screen: 'assign.do', params: { assignmentId: assignment } };
      if (assignment && klass && staff) return { screen: 'assign.item', params: { classId: klass, assignmentId: assignment } };
      return klass ? { screen: 'class.space', params: { classId: klass } } : null;
    case 'class.posted':
      return klass ? { screen: 'class.space', params: { classId: klass } } : null;
    case 'tutor.report':
      if (client && report && learner) return { screen: 'tutor.lessonReport', params: { clientId: client, reportId: report } };
      if (client && report && staff) return { screen: 'tutor.report', params: { clientId: client, reportId: report } };
      return null;
    case 'tutor.reminder':
      if (client && learner) return { screen: 'tutor.lessons', params: { clientId: client } };
      if (client && staff) return { screen: 'tutor.client', params: { clientId: client } };
      return null;
    // a school's announcements and conversations (docs/adr/087): their screens come with UI-4; until then the inbox
    // is the place
    case 'comm.announcement':
    case 'comm.message':
      return null;
    case 'share.proposed':
    case 'share.ended':
      return contract && roles.includes('learner') ? { screen: 'class.contract', params: { contractId: contract } } : null;
    default:
      return null;
  }
}
