/**
 * NotifyStore and DeliveryQueue (plan TH1-NOT, docs/adr/033). NotifyStore runs inside a tenancy unit of work
 * (src/ports/tenancy.ts), as the person named there, under row-level security: a person reads and marks their own
 * notifications and sets their own choices; a member of a tenant tells another member, in their own name. The deliveries
 * a notification gets (e-mail, push) are planned by the store from the recipient's choices, which the teller cannot read.
 * DeliveryQueue is the worker's: it claims what is due and records what became of it.
 */
import type {
  Delivery,
  DeliveryStatus,
  Notification,
  NotifyChannel,
  NotifyKind,
  NotifyPrefs,
  PushSubscription,
} from '../contracts/notify.ts';

export interface NotificationCursor {
  readonly createdAt: number;
  readonly id: string;
}

export interface NotifyStore {
  /** Tell people (each once per person, kind and source). Refused unless the teller is an active member of the
   *  notification's tenant; one to someone who is not (any more) a member is dropped. The teller learns nothing back:
   *  a notification is its recipient's alone. */
  tell(notifications: readonly Notification[]): Promise<void>;
  /** The person's own, newest first, after `before`. */
  mine(before: NotificationCursor | null, limit: number, unreadOnly: boolean): Promise<readonly Notification[]>;
  /** How many of the person's own are unread. */
  unread(): Promise<number>;
  /** Mark the person's own read (those named, or all); the number newly read. */
  markRead(ids: readonly string[] | 'all', at: number): Promise<number>;
  /** The person's own choices (the defaults when they have made none). */
  prefs(): Promise<NotifyPrefs>;
  setPrefs(p: NotifyPrefs): Promise<void>;
  /** The deliveries of the person's own notifications among `notificationIds` (one statement for a whole page). */
  deliveries(notificationIds: readonly string[]): Promise<readonly Delivery[]>;
  /** The person's devices for Web Push, newest first. */
  pushSubscriptions(): Promise<readonly PushSubscription[]>;
  /** A device subscribes for the person (whoever had its endpoint before loses it); the newest `max` are kept. */
  subscribePush(s: Omit<PushSubscription, 'personId'>, max: number): Promise<void>;
  /** One of the person's devices stops; false when it was not theirs. */
  unsubscribePush(endpoint: string): Promise<boolean>;
  /**
   * Whether a device's endpoint gets pushes at all (`subscribed`, whoever's) and whether it gets them for the person
   * (`mine`): a browser another account subscribed last is not the person's (comm.get_push_state, R2-S3-06).
   */
  pushState(endpoint: string): Promise<{ readonly subscribed: boolean; readonly mine: boolean }>;
}

/** A device to push to (the worker's). */
export interface PushTarget {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

/** A delivery the worker claimed, with what sending it needs. */
export interface DeliveryWork {
  readonly notificationId: string;
  readonly channel: NotifyChannel;
  readonly personId: string;
  readonly tenantId: string;
  readonly kind: NotifyKind;
  readonly params: Readonly<Record<string, string>>;
  /** this try's number, from 1 */
  readonly attempts: number;
  /** the person's language */
  readonly locale: string;
  /** their e-mail address (e-mail deliveries, when the platform knows it) */
  readonly email: string | null;
}

export interface DeliveryQueue {
  /** The person's devices for Web Push, newest first. */
  pushTargets(personId: string): Promise<readonly PushTarget[]>;
  /** The push service says the device is gone (404, 410): it goes. */
  dropPushTarget(endpoint: string): Promise<void>;
  /** Claim up to `limit` deliveries that are due (and those a stopped worker left claimed for 10 minutes); one that falls
   *  inside the person's quiet hours as they are now waits for their end instead. */
  claim(now: number, limit: number): Promise<readonly DeliveryWork[]>;
  /** Record what became of a claimed delivery: sent, skipped (nothing to send it with), failed for good, or pending again
   *  at `retryAt`. `attempt` (the claimed try's number) names the claim. False when it is not claimed (any more) by it.
   *  Pending with the error 'deferred': the try never started (the pass ran out of time), so it gives its attempt back
   *  (phase-2 review S1-29). */
  finish(
    notificationId: string,
    channel: NotifyChannel,
    attempt: number,
    status: Exclude<DeliveryStatus, 'sending'>,
    at: number,
    retryAt: number | null,
    error: string | null,
  ): Promise<boolean>;
}
