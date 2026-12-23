/**
 * Web Push (RFC 8030, 8291, 8292): one encrypted push to one device, signed with the server's VAPID key. The adapter is
 * src/adapters/webpush/webpush.ts.
 */
import type { PushTarget } from './notify.ts';

export interface Push {
  /** what the device's service worker shows (JSON) */
  readonly payload: string;
  /** seconds the push service keeps it for a device that is off */
  readonly ttl: number;
  readonly urgency?: 'very-low' | 'low' | 'normal' | 'high';
}

export interface Pusher {
  /** The push service's HTTP status, or an error when it could not be reached in time. */
  send(
    target: PushTarget,
    push: Push,
  ): Promise<{ readonly status: number } | { readonly error: 'unreachable' | 'timeout' | 'not_push_service' }>;
}
