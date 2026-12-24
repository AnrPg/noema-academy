/**
 * Web Push on this device (docs/adr/033 "Web Push"): the page side. The site's service worker (/sw.js,
 * src/composition/sw.ts) shows a push; here the browser is asked for a subscription with the server's VAPID key
 * (comm.get_push_key) and the server is told of it (comm.subscribe_push), or both are undone (comm.unsubscribe_push).
 * The browser's objects come in as `PushEnv`, so the tests give a stand-in.
 *
 * A subscription belongs to the browser, not to the account (S3-06): the device keeps a note of the account it was given
 * to and its endpoint (localStorage noema-inst:push), so another account on the same browser reads "off" and turning it on
 * makes a new subscription (the old endpoint dies with it, and the server drops it at its next send). A subscription made
 * with another server key is made again; one the browser renewed (the worker's pushsubscriptionchange, src/composition/sw.ts)
 * is told to the server the next time the person opens their settings. Signing out drops the subscription
 * (src/composition/pwa.ts, on noema:signout).
 */
import type { NoemaOpsClient } from '../../../contracts/generated/ops-sdk.ts';

/** what this device can do: no push in this browser · the server has no key · the person blocked it · off · on */
export type PushState = 'unsupported' | 'unavailable' | 'blocked' | 'off' | 'on';

export interface PushSub {
  readonly endpoint: string;
  /** the server key it was made with (the browser's PushSubscriptionOptions) */
  readonly options?: { readonly applicationServerKey?: ArrayBuffer | null };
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
  /** where the device keeps the note of whose subscription it is (null: no note: the subscription counts as anyone's) */
  readonly store?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
}

/** the device's note: the account the subscription was given to, and its endpoint */
export const PUSH_NOTE = 'noema-inst:push';
interface Note {
  readonly person: string;
  readonly endpoint: string;
}
function note(env: PushEnv): Note | null {
  try {
    const n = JSON.parse(env.store?.getItem(PUSH_NOTE) ?? 'null') as Partial<Note> | null;
    return n && typeof n.person === 'string' && typeof n.endpoint === 'string' ? { person: n.person, endpoint: n.endpoint } : null;
  } catch {
    return null;
  }
}
function setNote(env: PushEnv, n: Note | null): void {
  try {
    if (n) env.store?.setItem(PUSH_NOTE, JSON.stringify(n));
    else env.store?.removeItem(PUSH_NOTE);
  } catch {
    return; // no storage: no note, as on a device without one
  }
}
/** whether a subscription was made with this server key (unknown: yes) */
function sameKey(sub: PushSub, key: Uint8Array): boolean {
  const k = sub.options?.applicationServerKey;
  if (!k) return true;
  const a = new Uint8Array(k);
  return a.length === key.length && a.every((x, i) => x === key[i]);
}
async function tell(ops: NoemaOpsClient, sub: PushSub, idempotencyKey: string): Promise<void> {
  const keys = sub.toJSON().keys ?? {};
  await ops.commSubscribePush(
    { endpoint: sub.endpoint, keys: { p256dh: keys['p256dh'] ?? '', auth: keys['auth'] ?? '' } },
    { idempotencyKey },
  );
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
    store: (() => {
      try {
        return w.localStorage;
      } catch {
        return null;
      }
    })(),
  };
}

/** base64url → bytes (the VAPID key) */
export function keyBytes(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

/**
 * where this device stands for this person: 'on' only when the browser's subscription is theirs (the device's note) and
 * made with the server's key; a subscription the browser renewed for them is told to the server here
 */
export async function pushState(env: PushEnv | null, ops: NoemaOpsClient, person = ''): Promise<PushState> {
  if (!env) return 'unsupported';
  const m = await env.manager();
  if (!m) return 'unsupported';
  const key = await ops.commGetPushKey({});
  if (!key.available || !key.publicKey) return 'unavailable';
  if (env.permission() === 'denied') return 'blocked';
  const sub = await m.getSubscription();
  if (!sub || env.permission() !== 'granted' || !sameKey(sub, keyBytes(key.publicKey))) return 'off';
  if (!env.store) return 'on';
  const n = note(env);
  if (!n || n.person !== person) return 'off';
  if (n.endpoint !== sub.endpoint) {
    await tell(ops, sub, crypto.randomUUID());
    setNote(env, { person, endpoint: sub.endpoint });
  }
  return 'on';
}

/** asks the browser (the person's permission) and tells the server; → the new state */
export async function pushOn(env: PushEnv | null, ops: NoemaOpsClient, idempotencyKey: string, person = ''): Promise<PushState> {
  const m = await env?.manager();
  if (!env || !m) return 'unsupported';
  const key = await ops.commGetPushKey({});
  if (!key.available || !key.publicKey) return 'unavailable';
  const allowed = env.permission() === 'granted' ? 'granted' : await env.requestPermission();
  if (allowed !== 'granted') return allowed === 'denied' ? 'blocked' : 'off';
  const bytes = keyBytes(key.publicKey);
  let sub = await m.getSubscription();
  // another account's subscription, or one made with an old key: a new one (the old endpoint dies with it)
  const n = note(env);
  if (sub && (!sameKey(sub, bytes) || (env.store && n && n.person !== person))) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await m.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
  await tell(ops, sub, idempotencyKey);
  setNote(env, { person, endpoint: sub.endpoint });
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
  setNote(env, null);
  return 'off';
}
