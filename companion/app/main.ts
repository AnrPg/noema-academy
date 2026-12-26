/* The Noema Helper's small windows (owner's mockup pick M6 B): one dialog per thing that waits for the learner (a pairing
   code, the Fusion add-in consent, a folder to choose: window `ask-<id>`), and the two lists the tray menu opens
   ("Sites and devices…": `sites`; "Folders…": `folders`). Everything else is in the tray menu (src-tauri/src/app.rs).
   A start by hand opens `welcome` (review D8): the Helper is running, and where to find it; without a tray, "Sites and
   devices" is the way in and has Quit.
   The window reads which one it is from its label. It talks only to the Rust commands of src-tauri/src/app.rs
   (capabilities/default.json allows nothing else). Origins, purposes and labels come from web pages: they are set with
   textContent, never as HTML.
   Screen readers (review C13): one status line (role=status) says what changed — a wrong code, the code's last minute and
   last half minute, the answer's result — never the per-second countdown; each dialog moves the focus to its heading.
   A button repeated in a list names its row to screen readers (review D12): "Unpair https://…", "Remove Blender tasks". */
import { isRtl, pickLocale, translator, type Messages, type Values } from './i18n';

type Pairing = { id: string; origin: string; code: string; deviceLabel?: string | null; createdAt: number; expiresAt: number; wrong: number };
type RequestKind = { type: 'addin'; update: boolean } | { type: 'grant'; purpose: string; suggest?: string | null };
type Request = { id: string; origin: string; deviceLabel?: string | null; kind: RequestKind; createdAt: number };
type Device = { id: string; origin: string; deviceLabel?: string | null; createdAt: number; lastUsedAt: number; grants: number };
type GrantView = { id: string; origin: string; path: string; label: string; purpose: string; createdAt: number };
type WindowState = {
  version: string; locale: string; secretsFallback: boolean; keyFingerprint: string; portTaken: boolean; keyKept: boolean;
  tray: boolean; purposes: string[]; port: number;
  pairings: Pairing[]; requests: Request[]; devices: Device[]; grants: GrantView[];
};
type Attention =
  | ({ kind: 'pair' } & Pairing)
  | { kind: 'wrongCode'; pairingId: string; triesLeft: number }
  | { kind: 'pairDone'; pairingId: string }
  | ({ kind: 'request' } & Request)
  | { kind: 'changed' };

type TauriGlobal = {
  core: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> };
  event: { listen<T>(name: string, cb: (e: { payload: T }) => void): Promise<() => void> };
  window?: { getCurrentWindow(): { label: string } };
};
const w = window as unknown as { __TAURI__: TauriGlobal; __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } };
const tauri = w.__TAURI__;
const invoke = <T>(cmd: string, args?: Record<string, unknown>) => tauri.core.invoke<T>(cmd, args);
const label = tauri.window?.getCurrentWindow().label ?? w.__TAURI_INTERNALS__?.metadata?.currentWindow?.label ?? 'sites';

let t: (key: string, values?: Values) => string = k => k;
let locale = 'en';
let busy = false;

async function loadWords(os: string) {
  locale = pickLocale(os);
  const get = async (l: string): Promise<Messages> => {
    try {
      const r = await fetch(`i18n/${l}.json`);
      return r.ok ? ((await r.json()) as Messages) : {};
    } catch {
      return {};
    }
  };
  const en = await get('en');
  const mine = locale === 'en' ? en : await get(locale);
  t = translator(locale, mine, en);
  document.documentElement.lang = locale;
  document.documentElement.dir = isRtl(locale) ? 'rtl' : 'ltr';
}

// --- a few DOM helpers (textContent only) -------------------------------------------------------------------------------
type Child = Node | string | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string | null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) if (k) e.append(typeof k === 'string' ? document.createTextNode(k) : k);
  return e;
}
/** `name`: the button's accessible name when its text alone would not say what it acts on (it starts with the text). */
function button(text: string, cls: string | null, onClick: () => Promise<unknown> | void, name?: string): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  if (name) b.setAttribute('aria-label', name);
  b.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    for (const x of document.querySelectorAll('button')) x.disabled = true;
    try {
      await onClick();
    } catch (e) {
      console.error(e);
    } finally {
      busy = false;
      for (const x of document.querySelectorAll('button')) x.disabled = false;
    }
  });
  return b;
}
/** A message with {origin} shown bold: the origin is the one thing the learner must check. */
function withOrigin(key: string, origin: string, values: Values = {}): HTMLElement {
  return marked(key, 'origin', origin, 'origin', values);
}
/** A message with one argument in its own isolated span (an origin, the key's fingerprint: left to right in any language). */
function marked(key: string, arg: string, value: string, cls: string, values: Values = {}, pcls: string | null = null): HTMLElement {
  const marker = '\u0000';
  const text = t(key, { ...values, [arg]: marker });
  const p = el('p', pcls);
  const parts = text.split(marker);
  parts.forEach((part, i) => {
    p.append(part);
    if (i < parts.length - 1) p.append(el('span', cls, value));
  });
  return p;
}
/** A heading the dialog moves the focus to (never to a button: Enter must not answer by accident). */
function heading(text: string | HTMLElement): HTMLElement {
  const h = typeof text === 'string' ? el('h1', null, text) : text;
  h.tabIndex = -1;
  return h;
}
const when = (ms: number) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms));
const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
/** A purpose the Helper knows (window_state's `purposes`: limits.rs GRANT_PURPOSES = COMPANION_GRANT_PURPOSES, compared in
    CI) is said in its own words (review C14); any other is shown as the page sent it. */
let knownPurposes: readonly string[] = [];
const purposeText = (p: string) => (knownPurposes.includes(p) ? t(`helper.grant.purpose.${p}`) : t('helper.grant.purposeOther', { purpose: p }));

const app = () => document.getElementById('app')!;
const statusLine = () => document.getElementById('status')!;
/** Say something on the status line (read by screen readers; shown too). */
function say(text: string, cls = '') {
  const s = statusLine();
  s.className = `status ${cls}`.trim();
  s.textContent = text;
}
const close = () => invoke('close_window');

// --- one dialog per request (`ask-<id>`) -------------------------------------------------------------------------------
const askId = label.startsWith('ask-') ? label.slice(4) : '';
/** What this dialog showed (to say what came of it once it is gone). */
let shown: { kind: 'pair'; p: Pairing } | { kind: 'request'; r: Request } | null = null;
let answered = false;
let closeTimer: number | undefined;
/** Announced thresholds of the countdown (seconds left), each once. */
const ANNOUNCE_AT = [60, 30];
const announced = new Set<number>();

function closeSoon(ms = 4000) {
  window.clearTimeout(closeTimer);
  closeTimer = window.setTimeout(() => void close(), ms);
}

/** The dialog after its answer: what came of it, a Close button. */
function finished(text: string, cls = '', autoClose = true) {
  answered = true;
  const h = heading(t('helper.title'));
  app().replaceChildren(h, el('div', 'row end', button(t('helper.close'), null, close)));
  say(text, cls);
  h.focus();
  if (autoClose) closeSoon();
}

function pairingDialog(p: Pairing, s: WindowState): HTMLElement[] {
  const digits = p.code.replace(/^(\d{3})(\d{3})$/, '$1 $2');
  const code = el('div', 'code');
  // read digit by digit ("4 8 2 9 1 3"), shown in two groups
  code.setAttribute('role', 'img');
  code.setAttribute('aria-label', t('helper.pair.codeLabel', { digits: p.code.split('').join(' ') }));
  code.textContent = digits;
  const countdown = el('p', 'muted countdown', t('helper.pair.expires', { time: mmss(p.expiresAt - Date.now()) }));
  countdown.dataset.expiresAt = String(p.expiresAt);
  return [
    heading(t('helper.pair.title')),
    withOrigin('helper.pair.body', p.origin),
    p.deviceLabel ? el('p', 'muted', t('helper.pair.device', { device: p.deviceLabel })) : null,
    code,
    countdown,
    marked('helper.pair.key', 'fingerprint', s.keyFingerprint, 'key'),
    el('p', 'muted', t('helper.pair.keyCheck')),
    el('p', 'muted', t('helper.pair.notYou')),
    el('div', 'row end', button(t('helper.pair.refuse'), 'danger', async () => {
      await invoke('refuse_pairing', { id: p.id });
      answered = true;
      await close();
    })),
  ].filter((x): x is HTMLElement => !!x);
}

function addinDialog(r: Request & { kind: { type: 'addin'; update: boolean } }): HTMLElement[] {
  const update = r.kind.update;
  return [
    heading(t(update ? 'helper.addin.titleUpdate' : 'helper.addin.title')),
    withOrigin('helper.addin.body', r.origin),
    el('p', 'muted', t('helper.addin.restart')),
    el('div', 'row end',
      button(t('helper.addin.deny'), null, async () => {
        await invoke('answer_addin', { id: r.id, allow: false });
        answered = true;
        await close();
      }),
      button(t(update ? 'helper.addin.allowUpdate' : 'helper.addin.allow'), 'primary', async () => {
        const outcome = await invoke<'allowed' | 'denied' | 'failed' | null>('answer_addin', { id: r.id, allow: true });
        if (outcome === 'allowed') finished(t('helper.addin.done'));
        else if (outcome === 'failed') finished(t('helper.addin.failed'), 'error', false);
        else await close();
      }),
    ),
  ];
}

function grantDialog(r: Request & { kind: { type: 'grant'; purpose: string; suggest?: string | null } }): HTMLElement[] {
  const k = r.kind;
  return [
    heading(t('helper.grant.title')),
    withOrigin('helper.grant.body', r.origin, { purpose: purposeText(k.purpose) }),
    el('p', 'muted', t('helper.grant.only')),
    k.suggest ? el('p', 'muted', t('helper.grant.suggest', { folder: k.suggest })) : null,
    el('div', 'row end',
      button(t('helper.grant.deny'), null, async () => {
        await invoke('deny_grant', { id: r.id });
        answered = true;
        await close();
      }),
      button(t('helper.grant.choose'), 'primary', async () => {
        const answer = await invoke<string>('choose_folder', { id: r.id });
        if (answer === 'granted') finished(t('helper.grant.done'));
        else if (answer === 'tooWide') say(t('helper.grant.tooWide'), 'error');
        else if (answer === 'gone') await close();
      }),
    ),
  ].filter((x): x is HTMLElement => !!x);
}

async function askRefresh() {
  if (answered) return;
  const s = await invoke<WindowState>('window_state');
  const p = s.pairings.find(x => x.id === askId && x.expiresAt > Date.now());
  const r = s.requests.find(x => x.id === askId);
  if (!shown) {
    // a dialog renders once (a later refresh never moves the focus); a stale one closes
    if (p) shown = { kind: 'pair', p };
    else if (r) shown = { kind: 'request', r };
    else return void close();
    const kids = p
      ? pairingDialog(p, s)
      : r!.kind.type === 'addin'
        ? addinDialog(r as Request & { kind: { type: 'addin'; update: boolean } })
        : grantDialog(r as Request & { kind: { type: 'grant'; purpose: string } });
    app().replaceChildren(...kids);
    (app().querySelector('h1') as HTMLElement | null)?.focus();
    return;
  }
  if (p || r) return;
  // what it asked about is over without an answer here
  if (shown.kind === 'pair') {
    const sp = shown.p;
    const paired = s.devices.some(d => d.origin === sp.origin && d.createdAt >= sp.createdAt);
    finished(paired ? t('helper.pair.done', { origin: sp.origin }) : t('helper.pair.over'), paired ? '' : 'muted');
  } else {
    await close();
  }
}

/** The countdown's text each second (not a live region); the status line says only the last minute and half minute. */
function tick() {
  if (answered) return;
  for (const p of document.querySelectorAll<HTMLElement>('.countdown')) {
    const left = Number(p.dataset.expiresAt) - Date.now();
    p.textContent = t('helper.pair.expires', { time: mmss(left) });
    for (const at of ANNOUNCE_AT) {
      if (left <= at * 1000 && left > (at - 5) * 1000 && !announced.has(at)) {
        announced.add(at);
        say(t('helper.pair.expires', { time: mmss(at * 1000) }));
      }
    }
    if (left <= 0) void askRefresh();
  }
}

// --- Sites and devices (`sites`) ---------------------------------------------------------------------------------------
/** The site whose Unpair waits for its confirmation. */
let confirming: string | null = null;

function sitesView(s: WindowState): HTMLElement[] {
  const list = el('ul', 'list');
  for (const d of s.devices) {
    const meta = [d.deviceLabel, t('helper.devices.lastUsed', { date: when(d.lastUsedAt) }), t('helper.devices.folders', { n: d.grants })]
      .filter(Boolean)
      .join(' · ');
    const acts = confirming === d.id
      ? el('div', 'row end confirm',
          withOrigin('helper.devices.confirm', d.origin),
          button(t('helper.devices.cancel'), null, () => {
            confirming = null;
            return sitesRefresh();
          }),
          button(t('helper.devices.forget'), 'danger', async () => {
            await invoke('unpair', { id: d.id });
            confirming = null;
            say(t('helper.devices.unpaired', { origin: d.origin }));
            await sitesRefresh();
          }, t('helper.devices.forgetSite', { origin: d.origin })))
      : el('div', 'row end', button(t('helper.devices.forget'), 'danger', () => {
          confirming = d.id;
          return sitesRefresh(true);
        }, t('helper.devices.forgetSite', { origin: d.origin })));
    list.append(el('li', 'item', el('div', null, el('div', 'origin', d.origin), el('div', 'muted', meta)), acts));
  }
  return [
    heading(t('helper.devices.title')),
    s.devices.length ? list : el('p', 'muted', t('helper.devices.none')),
    s.keyKept ? null : el('p', 'warn', t('helper.tray.keyNotKept')),
    s.portTaken ? el('p', 'warn', t('helper.tray.portTaken')) : null,
    s.secretsFallback ? el('p', 'warn', t('helper.settings.secretsFallback')) : null,
    marked('helper.devices.key', 'fingerprint', s.keyFingerprint, 'key', {}, 'muted'),
    el('footer', null,
      el('span', 'muted', t('helper.about.version', { version: s.version })),
      el('span', 'row',
        // where there is no tray, this window is the way out too
        s.tray ? null : button(t('helper.tray.quit'), null, () => invoke('quit_app')),
        button(t('helper.close'), null, close),
      ),
    ),
  ].filter((x): x is HTMLElement => !!x);
}

async function sitesRefresh(focusConfirm = false) {
  const s = await invoke<WindowState>('window_state');
  if (confirming && !s.devices.some(d => d.id === confirming)) confirming = null;
  const had = document.activeElement;
  app().replaceChildren(...sitesView(s));
  if (focusConfirm) (app().querySelector('.confirm button') as HTMLElement | null)?.focus();
  else if (!had || had === document.body || !app().contains(had)) (app().querySelector('h1') as HTMLElement | null)?.focus();
}

// --- Folders (`folders`) -----------------------------------------------------------------------------------------------
function foldersView(s: WindowState): HTMLElement[] {
  const list = el('ul', 'list');
  for (const g of s.grants) {
    list.append(el('li', 'item',
      el('div', null, el('div', 'path', g.path), el('div', 'muted', `${purposeText(g.purpose)} · `, el('span', 'origin', g.origin))),
      button(t('helper.folders.remove'), 'danger', async () => {
        await invoke('revoke_grant', { id: g.id });
        say(t('helper.folders.removed', { folder: g.label }));
        await foldersRefresh();
      }, t('helper.folders.removeFolder', { folder: g.label })),
    ));
  }
  return [
    heading(t('helper.folders.title')),
    s.grants.length ? list : el('p', 'muted', t('helper.folders.none')),
    el('footer', null, el('span', null), button(t('helper.close'), null, close)),
  ];
}

async function foldersRefresh() {
  const s = await invoke<WindowState>('window_state');
  app().replaceChildren(...foldersView(s));
  (app().querySelector('h1') as HTMLElement | null)?.focus();
}

// --- the welcome window (`welcome`): a start by hand (review D8) -------------------------------------------------------
function welcomeView(s: WindowState): HTMLElement[] {
  return [
    heading(t('helper.welcome.title')),
    el('p', null, t(s.tray ? 'helper.welcome.tray' : 'helper.welcome.noTray')),
    el('p', 'muted', t('helper.welcome.again')),
    el('div', 'row end',
      button(t('helper.tray.sites'), null, async () => {
        await invoke('open_sites');
        await close();
      }),
      button(t('helper.welcome.ok'), 'primary', close),
    ),
  ];
}

async function welcomeRefresh() {
  const s = await invoke<WindowState>('window_state');
  if (app().childElementCount) return;
  app().replaceChildren(...welcomeView(s));
  (app().querySelector('h1') as HTMLElement | null)?.focus();
}

// --- start -------------------------------------------------------------------------------------------------------------
async function start() {
  try {
    const s = await invoke<WindowState>('window_state');
    knownPurposes = s.purposes;
    await loadWords(s.locale);
  } catch (e) {
    console.error(e);
  }
  const refresh = askId
    ? askRefresh
    : label === 'folders'
      ? foldersRefresh
      : label === 'welcome'
        ? welcomeRefresh
        : () => sitesRefresh();
  await tauri.event.listen<Attention>('companion://attention', async e => {
    const a = e.payload;
    if (askId) {
      if (a.kind === 'wrongCode' && a.pairingId === askId) say(t('helper.pair.wrong', { left: a.triesLeft }), 'error');
      if (a.kind === 'pair' || a.kind === 'request') return;
    } else if (a.kind !== 'changed') {
      return;
    }
    if (!busy) await refresh().catch(console.error);
  });
  await refresh().catch(console.error);
  if (askId) setInterval(tick, 1000);
}

void start();
