/* noema-academy — the page side of the service worker (build/pwa.js, loaded by index.html on the site and on npm run dev).
   Registers /sw.js (scope /): the app shell offline after the first visit, the Python files of py-module@1 (src/composition/sw.ts).
   A press on a notification moves this tab to its address by its hash (the worker's message "noema-open").
   When a newer build's worker takes over a tab that was opened with an older one, a small note says so, with "Reload"
   (its words: the UI catalogs, i18n/loader/*.arb, keys loader.pwa.*). */

interface I18n {
  t(key: string, vars?: Readonly<Record<string, unknown>>): string;
}
interface PwaWindow {
  NoemaCore?: {
    i18nRuntime?: I18n;
    cloud?: { session?: () => { access_token?: string } | null };
  };
  NOEMA_CONFIG?: { pwa?: boolean; apiUrl?: unknown };
}

const W = window as Window & PwaWindow;
const SW_URL = '/sw.js';
const t = (key: string): string => W.NoemaCore?.i18nRuntime?.t(key) ?? key;

function showUpdateReady(): void {
  if (document.getElementById('noema-pwa-update')) return;
  const box = document.createElement('div');
  box.id = 'noema-pwa-update';
  box.setAttribute('role', 'status');
  box.style.cssText =
    'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:200;display:flex;flex-wrap:wrap;align-items:center;gap:10px;' +
    'max-width:calc(100vw - 32px);box-sizing:border-box;padding:10px 14px;border-radius:14px;background:var(--card,#fff);color:var(--ink,#2f2a24);' +
    'border:1px solid var(--line,#ece5d8);box-shadow:0 10px 30px -12px rgba(0,0,0,.25);font-size:14px';
  const text = document.createElement('span');
  text.textContent = t('loader.pwa.updateReady');
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'btn small';
  reload.textContent = t('loader.pwa.reload');
  reload.addEventListener('click', () => {
    location.reload();
  });
  const later = document.createElement('button');
  later.type = 'button';
  later.className = 'btn small ghost';
  later.textContent = t('loader.pwa.later');
  later.addEventListener('click', () => {
    box.remove();
  });
  box.append(text, reload, later);
  document.body.append(box);
}

const reg_ = (): Promise<ServiceWorkerRegistration | undefined> => navigator.serviceWorker.getRegistration();

/** the device's note of whose push subscription it holds (src/features/communication/ui/inst-push.ts PUSH_NOTE) */
const PUSH_NOTE = 'noema-inst:push';
const OUTBOX = 'noema-inst:outbox:';
const TUS = 'noema-inst:tus:';

/**
 * what signing `person` out drops on this device: only that account's unsent hand-ins (noema-inst:outbox:<person>) and
 * the resumable uploads of their parts (noema-inst:tus:<part>) — another account's stay; and, when the device's push
 * subscription is theirs, the subscription: the server is told first (comm.unsubscribe_push, with the session that is
 * still valid while noema:signout runs), then the browser's is dropped
 */
export function forgetAccount(person: string, store: Storage | null = safeStorage(), w: Window & PwaWindow = W): void {
  try {
    const raw = store?.getItem(OUTBOX + person) ?? null;
    const list: unknown = JSON.parse(raw ?? '[]');
    const parts = Array.isArray(list)
      ? list.flatMap(h =>
          h && typeof h === 'object' && Array.isArray((h as { partIds?: unknown }).partIds) ? (h as { partIds: unknown[] }).partIds : [],
        )
      : [];
    store?.removeItem(OUTBOX + person);
    for (const p of parts) if (typeof p === 'string') store?.removeItem(TUS + p);
  } catch (e) {
    console.info('[noema] sign-out: the device storage was not cleared', e);
  }
  const note = readNote(store);
  if (note?.person !== person) return; // the subscription is another account's (or none): it stays
  try {
    store?.removeItem(PUSH_NOTE);
  } catch (e) {
    console.info('[noema] sign-out: the push note was not cleared', e);
  }
  const api = typeof w.NOEMA_CONFIG?.apiUrl === 'string' ? w.NOEMA_CONFIG.apiUrl.replace(/\/+$/, '') : '';
  const token = w.NoemaCore?.cloud?.session?.()?.access_token ?? null;
  const endpoint = typeof note.endpoint === 'string' ? note.endpoint : '';
  const told =
    api && token && endpoint
      ? fetch(api + '/v1/comm/unsubscribe-push', {
          method: 'POST',
          keepalive: true,
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer ' + token,
            'idempotency-key': 'signout-' + w.crypto.randomUUID(),
          },
          body: JSON.stringify({ endpoint }),
        }).catch(() => undefined) // best effort: the server drops a dead endpoint at its next send
      : Promise.resolve();
  void told
    .then(() => ('serviceWorker' in navigator ? reg_() : undefined))
    .then(r => r?.pushManager.getSubscription())
    .then(
      s => s?.unsubscribe(),
      () => undefined,
    );
}

function readNote(store: Storage | null): { readonly person?: unknown; readonly endpoint?: unknown } | null {
  try {
    const v: unknown = JSON.parse(store?.getItem(PUSH_NOTE) ?? 'null');
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

function safeStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

async function register(): Promise<void> {
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (hadController) showUpdateReady();
  }); // a newer build took over this tab
  // signing out (NoemaCore.cloud signOut, src/composition/cloud.ts; noema:signout): this device stops receiving the account's notifications and
  // keeps none of its unsent hand-ins — a shared or school device (S3-06, S3-24, R2-S3-10)
  window.addEventListener('noema:signout', (e: Event) => {
    const person = (e as CustomEvent<{ person?: unknown } | null>).detail?.person;
    if (typeof person === 'string' && person) forgetAccount(person);
  });
  // a press on a notification: the worker sends the address's hash, so the app moves there without a reload (S3-23)
  sw.addEventListener('message', (e: MessageEvent<unknown>) => {
    const d = e.data as { type?: unknown; hash?: unknown } | null;
    if (d?.type === 'noema-open' && typeof d.hash === 'string' && d.hash.startsWith('#/')) location.hash = d.hash;
  });
  const reg = await sw.register(SW_URL, { scope: '/' });
  // a tab left open for days: look for a newer build when it comes back to the front (sw.js is small and never cached)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible')
      reg.update().catch((e: unknown) => {
        console.info('[noema] service worker: no update check (offline?)', e);
      });
  });
}

const usable = (): boolean =>
  'serviceWorker' in navigator && window.isSecureContext && /^https?:$/.test(location.protocol) && W.NOEMA_CONFIG?.pwa !== false;
if (usable()) {
  const start = (): void => {
    register().catch((e: unknown) => {
      console.warn('[noema] service worker not registered', e);
    });
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
