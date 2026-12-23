/**
 * Web Push on this device (docs/adr/033 "Web Push"): the page side. The site's service worker (/sw.js,
 * src/composition/sw.ts) shows a push; here the browser is asked for a subscription with the server's VAPID key
 * (comm.get_push_key) and the server is told of it (comm.subscribe_push), or both are undone (comm.unsubscribe_push).
 * The browser's objects come in as `PushEnv`, so the tests give a stand-in.
 */
import type { NoemaOpsClient } from '../../../contracts/generated/ops-sdk.ts';

/** what this device can do: no push in this browser · the server has no key · the person blocked it · off · on */
export type PushState = 'unsupported' | 'unavailable' | 'blocked' | 'off' | 'on';

export interface PushSub {
  readonly endpoint: string;
  toJSON(): { readonly keys?: Readonly<Record<string, string>> };
  unsubscribe(): Promise<boolean>;
}

export interface PushEnv {
  /** the service worker's push manager, or null where the browser has none (or no service worker) */
  manager(): Promise<{
    getSubscription(): Promise<PushSub | null>;
    subscribe(o: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }): Promise<PushSub>;
  } | null>;
  permission(): NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
}

/** the browser's own push (null when it has none) */
export function browserPush(w: Window = window): PushEnv | null {
  const nav = w.navigator as Navigator | undefined;
  const N = (w as Window & { Notification?: typeof Notification }).Notification;
  if (!nav || !('serviceWorker' in nav) || !('PushManager' in w) || !N) return null;
  return {
    manager: async () => {
      const reg = await nav.serviceWorker.getRegistration();
      return reg ? (reg.pushManager as unknown as Awaited<ReturnType<PushEnv['manager']>>) : null;
    },
    permission: () => N.permission,
    requestPermission: () => N.requestPermission(),
  };
}

/** base64url → bytes (the VAPID key) */
export function keyBytes(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

/** where this device stands */
export async function pushState(env: PushEnv | null, ops: NoemaOpsClient): Promise<PushState> {
  if (!env) return 'unsupported';
  const m = await env.manager();
  if (!m) return 'unsupported';
  const key = await ops.commGetPushKey({});
  if (!key.available || !key.publicKey) return 'unavailable';
  if (env.permission() === 'denied') return 'blocked';
  return (await m.getSubscription()) && env.permission() === 'granted' ? 'on' : 'off';
}

/** asks the browser (the person's permission) and tells the server; → the new state */
export async function pushOn(env: PushEnv | null, ops: NoemaOpsClient, idempotencyKey: string): Promise<PushState> {
  const m = await env?.manager();
  if (!env || !m) return 'unsupported';
  const key = await ops.commGetPushKey({});
  if (!key.available || !key.publicKey) return 'unavailable';
  const allowed = env.permission() === 'granted' ? 'granted' : await env.requestPermission();
  if (allowed !== 'granted') return allowed === 'denied' ? 'blocked' : 'off';
  const sub = (await m.getSubscription()) ?? (await m.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key.publicKey) }));
  const keys = sub.toJSON().keys ?? {};
  await ops.commSubscribePush(
    { endpoint: sub.endpoint, keys: { p256dh: keys['p256dh'] ?? '', auth: keys['auth'] ?? '' } },
    { idempotencyKey },
  );
  return 'on';
}

/** tells the server to stop, then drops the browser's subscription; → the new state */
export async function pushOff(env: PushEnv | null, ops: NoemaOpsClient, idempotencyKey: string): Promise<PushState> {
  const m = await env?.manager();
  if (!env || !m) return 'unsupported';
  const sub = await m.getSubscription();
  if (sub) {
    await ops.commUnsubscribePush({ endpoint: sub.endpoint }, { idempotencyKey });
    await sub.unsubscribe();
  }
  return 'off';
}
