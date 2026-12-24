/* noema-academy — the page side of the service worker (build/pwa.js, loaded by index.html on the site and on npm run dev).
   Registers /sw.js (scope /): the app shell offline after the first visit, the Python files of py-module@1 (src/composition/sw.ts).
   A press on a notification moves this tab to its address by its hash (the worker's message "noema-open").
   When a newer build's worker takes over a tab that was opened with an older one, a small note says so, with "Reload"
   (its words: the UI catalogs, i18n/loader/*.arb, keys loader.pwa.*). */

interface I18n {
  t(key: string, vars?: Readonly<Record<string, unknown>>): string;
}
interface PwaWindow {
  NoemaI18n?: I18n;
  NOEMA_CONFIG?: { pwa?: boolean };
}

const W = window as Window & PwaWindow;
const SW_URL = '/sw.js';
const t = (key: string): string => W.NoemaI18n?.t(key) ?? key;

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

async function register(): Promise<void> {
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (hadController) showUpdateReady();
  }); // a newer build took over this tab
  // signing out (engine/cloud.js signOut, noema:signout): this device stops receiving the account's notifications (its
  // push subscription is dropped: the server drops the dead endpoint at its next send) and keeps none of its unsent
  // hand-ins (noema-inst:outbox:<person>, noema-inst:tus:*) — a shared or school device (S3-06, S3-24)
  window.addEventListener('noema:signout', () => {
    void reg_()
      .then(r => r?.pushManager.getSubscription())
      .then(
        s => s?.unsubscribe(),
        () => undefined,
      );
    try {
      for (const k of Object.keys(localStorage))
        if (k.startsWith('noema-inst:outbox:') || k.startsWith('noema-inst:tus:') || k === 'noema-inst:push') localStorage.removeItem(k);
    } catch (e) {
      console.info('[noema] sign-out: the device storage was not cleared', e);
    }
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
