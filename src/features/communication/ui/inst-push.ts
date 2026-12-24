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
 * Since the second review, the server says whose an endpoint is (comm.get_push_state) where it can, and reading the state
 * never writes: a renewed endpoint is told by pushRenew, a command of its own whose failure is only a note (R2-S3-18);
 * signing out tells the server too (comm.unsubscribe_push).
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

/** comm.get_push_state (agreed in the second review): whether this endpoint is subscribed, and to this account */
export interface PushStateOps {
  commGetPushState?(input: {
    readonly tenantId: string;
    readonly endpoint: string;
  }): Promise<{ readonly subscribed: boolean; readonly accountMatches: boolean }>;
}

/** the server's answer for this endpoint, or null where it cannot give one (an older server: the device's note decides) */
async function serverState(
  client: NoemaOpsClient,
  tenantId: string,
  endpoint: string,
): Promise<{ readonly subscribed: boolean; readonly accountMatches: boolean } | null> {
  const ops = client as NoemaOpsClient & PushStateOps;
  if (!tenantId || typeof ops.commGetPushState !== 'function') return null;
  try {
    return await ops.commGetPushState({ tenantId, endpoint });
  } catch (e) {
    if ((e as { code?: unknown }).code === 'ops.unknown') return null;
    throw e;
  }
}

/**
 * where this device stands for this person — a read, it changes nothing (R2-S3-18): 'on' only when the browser's
 * subscription is theirs and made with the server's key. The server says whose it is (comm.get_push_state); without its
 * answer the device's note does. `moved`: the browser renewed the subscription (a new endpoint) and the server does not
 * know it yet — pushRenew tells it.
 */
export async function pushState(
  env: PushEnv | null,
  ops: NoemaOpsClient,
  person = '',
  tenantId = '',
): Promise<{ readonly state: PushState; readonly moved: PushSub | null }> {
  const at = (state: PushState, moved: PushSub | null = null) => ({ state, moved });
  if (!env) return at('unsupported');
  const m = await env.manager();
  if (!m) return at('unsupported');
  const key = await ops.commGetPushKey({});
  if (!key.available || !key.publicKey) return at('unavailable');
  if (env.permission() === 'denied') return at('blocked');
  const sub = await m.getSubscription();
  if (!sub || env.permission() !== 'granted' || !sameKey(sub, keyBytes(key.publicKey))) return at('off');
  const told = await serverState(ops, tenantId, sub.endpoint);
  const n = note(env);
  if (told) {
    if (told.subscribed) return at(told.accountMatches ? 'on' : 'off');
    // the server does not know this endpoint: renewed by the browser for this account (the note), else off
    return n?.person === person ? at('on', sub) : at('off');
  }
  if (!env.store) return at('on');
  if (!n || n.person !== person) return at('off');
  return at('on', n.endpoint !== sub.endpoint ? sub : null);
}

/** tells the server of a subscription the browser renewed (best effort, its own kept key) and notes it */
export async function pushRenew(env: PushEnv, ops: NoemaOpsClient, sub: PushSub, idempotencyKey: string, person = ''): Promise<void> {
  await tell(ops, sub, idempotencyKey);
  setNote(env, { person, endpoint: sub.endpoint });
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
