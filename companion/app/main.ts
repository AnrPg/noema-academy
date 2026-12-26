/* The Companion's window (plan phase 6 §7, W4): what waits for the learner first (a pairing code, the Fusion add-in consent,
   a folder to choose), then what the Companion knows (connected browsers, folders, programs, settings).
   It talks only to the Rust commands of src-tauri/src/app.rs (capabilities/default.json allows nothing else).
   Origins, purposes and labels come from web pages: they are set with textContent, never as HTML.
   The layout is a placeholder until the owner picks mockup M6 (one window, a dialog per event, or the tray). */
import { isRtl, pickLocale, translator, type Messages, type Values } from './i18n';

type BridgeState = 'connected' | 'installed' | 'absent' | 'outdated';
interface Program { id: 'fusion' | 'blender'; found: boolean; version?: string; label?: string; bridge?: BridgeState }
interface Pairing { id: string; origin: string; code: string; deviceLabel?: string | null; createdAt: number; expiresAt: number; wrong: number }
type RequestKind = { type: 'addin'; update: boolean } | { type: 'grant'; purpose: string; suggest?: string | null };
interface Request { id: string; origin: string; deviceLabel?: string | null; kind: RequestKind; createdAt: number }
interface Device { id: string; origin: string; deviceLabel?: string | null; createdAt: number; lastUsedAt: number; grants: number }
interface GrantView { id: string; origin: string; path: string; label: string; purpose: string; createdAt: number }
interface WindowState {
  version: string; port: number; bridgePort: number; locale: string; secretsFallback: boolean; autostart: boolean;
  pairings: Pairing[]; requests: Request[]; devices: Device[]; grants: GrantView[]; programs: Program[];
}
type Attention =
  | ({ kind: 'pair' } & Pairing)
  | { kind: 'wrongCode'; pairingId: string; triesLeft: number }
  | { kind: 'pairDone'; pairingId: string }
  | ({ kind: 'request' } & Request)
  | { kind: 'changed' };

interface TauriGlobal {
  core: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> };
  event: { listen<T>(name: string, cb: (e: { payload: T }) => void): Promise<() => void> };
}
const tauri = (window as unknown as { __TAURI__: TauriGlobal }).__TAURI__;
const invoke = <T>(cmd: string, args?: Record<string, unknown>) => tauri.core.invoke<T>(cmd, args);

let t: (key: string, values?: Values) => string = k => k;
let locale = 'en';
let state: WindowState | null = null;
/** Per request: a note under it (a folder that was too wide, a Blender that was not one). */
const notes = new Map<string, string>();
/** Per pairing: the tries left after a wrong code. */
const wrong = new Map<string, number>();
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
  document.title = t('helper.title');
}

// --- a few DOM helpers (textContent only) -------------------------------------------------------------------------------
type Child = Node | string | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string | null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) if (k) e.append(typeof k === 'string' ? document.createTextNode(k) : k);
  return e;
}
function button(label: string, cls: string | null, onClick: () => Promise<unknown> | void): HTMLButtonElement {
  const b = el('button', cls, label);
  b.type = 'button';
  b.disabled = busy;
  b.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    try {
      await onClick();
    } catch (e) {
      console.error(e);
    } finally {
      busy = false;
      await refresh();
    }
  });
  return b;
}
/** A message with {origin} shown bold: the origin is the one thing the learner must check. */
function withOrigin(key: string, origin: string, values: Values = {}): HTMLElement {
  const marker = '\u0000';
  const text = t(key, { ...values, origin: marker });
  const p = el('p', null);
  const parts = text.split(marker);
  parts.forEach((part, i) => {
    p.append(part);
    if (i < parts.length - 1) p.append(el('span', 'origin', origin));
  });
  return p;
}
const when = (ms: number) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms));
const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The pairing code's countdown: only its text changes each second, so the focus stays where it is. */
function countdown(expiresAt: number): HTMLElement {
  const p = el('p', 'muted countdown', t('helper.pair.expires', { time: mmss(expiresAt - Date.now()) }));
  p.dataset.expiresAt = String(expiresAt);
  return p;
}
function tick() {
  let expired = false;
  for (const p of document.querySelectorAll<HTMLElement>('.countdown')) {
    const left = Number(p.dataset.expiresAt) - Date.now();
    if (left <= 0) expired = true;
    p.textContent = t('helper.pair.expires', { time: mmss(left) });
  }
  if (expired && !busy) void refresh();
}

// --- what waits for the learner -----------------------------------------------------------------------------------------
function pairingCard(p: Pairing): HTMLElement {
  const left = wrong.get(p.id);
  const card = el('section', 'card ask',
    el('h2', null, t('helper.pair.title')),
    withOrigin('helper.pair.body', p.origin),
    p.deviceLabel ? el('p', 'muted', t('helper.pair.device', { device: p.deviceLabel })) : null,
    el('div', 'code', p.code.replace(/^(\d{3})(\d{3})$/, '$1 $2')),
    countdown(p.expiresAt),
    left != null ? el('p', 'error', t('helper.pair.wrong', { left })) : null,
    el('p', 'muted', t('helper.pair.notYou')),
    el('div', 'row end', button(t('helper.pair.refuse'), 'danger', () => invoke('refuse_pairing', { id: p.id }))),
  );
  card.dataset.pairing = p.id;
  return card;
}

function requestCard(r: Request): HTMLElement {
  const note = notes.get(r.id);
  if (r.kind.type === 'addin') {
    return el('section', 'card ask',
      el('h2', null, t(r.kind.update ? 'helper.addin.titleUpdate' : 'helper.addin.title')),
      withOrigin('helper.addin.body', r.origin),
      el('p', 'muted', t('helper.addin.restart')),
      el('div', 'row end',
        button(t('helper.addin.deny'), null, () => invoke('answer_addin', { id: r.id, allow: false })),
        button(t(r.kind.update ? 'helper.addin.allowUpdate' : 'helper.addin.allow'), 'primary', () => invoke('answer_addin', { id: r.id, allow: true })),
      ),
    );
  }
  const k = r.kind;
  return el('section', 'card ask',
    el('h2', null, t('helper.grant.title')),
    withOrigin('helper.grant.body', r.origin, { purpose: k.purpose }),
    el('p', 'muted', t('helper.grant.only')),
    k.suggest ? el('p', 'muted', t('helper.grant.suggest', { folder: k.suggest })) : null,
    note ? el('p', 'error', note) : null,
    el('div', 'row end',
      button(t('helper.grant.deny'), null, () => invoke('deny_grant', { id: r.id })),
      button(t('helper.grant.choose'), 'primary', async () => {
        const answer = await invoke<string>('choose_folder', { id: r.id });
        if (answer === 'tooWide') notes.set(r.id, t('helper.grant.tooWide'));
        else notes.delete(r.id);
      }),
    ),
  );
}

// --- what the Companion knows ------------------------------------------------------------------------------------------
function devicesCard(s: WindowState): HTMLElement {
  const card = el('section', 'card', el('h2', null, t('helper.devices.title')));
  if (!s.devices.length) card.append(el('p', 'muted', t('helper.devices.none')));
  for (const d of s.devices) {
    card.append(el('div', 'item',
      el('div', null,
        el('div', 'origin', d.origin),
        el('div', 'muted', [d.deviceLabel, t('helper.devices.lastUsed', { date: when(d.lastUsedAt) }), t('helper.devices.folders', { n: d.grants })].filter(Boolean).join(' · ')),
      ),
      button(t('helper.devices.forget'), 'danger', () => invoke('unpair', { id: d.id })),
    ));
  }
  return card;
}

function foldersCard(s: WindowState): HTMLElement {
  const card = el('section', 'card', el('h2', null, t('helper.folders.title')));
  if (!s.grants.length) card.append(el('p', 'muted', t('helper.folders.none')));
  for (const g of s.grants) {
    card.append(el('div', 'item',
      el('div', null,
        el('div', 'path', g.path),
        el('div', 'muted', `${g.purpose} · ${g.origin}`),
      ),
      button(t('helper.folders.remove'), 'danger', () => invoke('revoke_grant', { id: g.id })),
    ));
  }
  return card;
}

function programsCard(s: WindowState): HTMLElement {
  const card = el('section', 'card', el('h2', null, t('helper.programs.title')));
  const note = notes.get('blender');
  for (const p of s.programs) {
    const name = p.id === 'fusion' ? 'Autodesk Fusion' : 'Blender';
    const line = p.found
      ? t('helper.programs.found', { program: name, version: p.version ?? '' })
      : t('helper.programs.missing', { program: name });
    const extra = p.id === 'fusion' && p.found && p.bridge ? t(`helper.programs.addin.${p.bridge}`) : null;
    const row = el('div', 'item', el('div', null, el('div', null, line), extra ? el('div', 'muted', extra) : null));
    if (p.id === 'blender') {
      row.append(button(t('helper.programs.chooseBlender'), null, async () => {
        const ok = await invoke<boolean>('choose_blender');
        if (ok) notes.delete('blender');
        else notes.set('blender', t('helper.programs.notBlender'));
      }));
    }
    card.append(row);
  }
  if (note) card.append(el('p', 'error', note));
  return card;
}

function settingsCard(s: WindowState): HTMLElement {
  const box = el('input', null);
  box.type = 'checkbox';
  box.checked = s.autostart;
  box.disabled = busy;
  box.addEventListener('change', async () => {
    busy = true;
    try {
      await invoke('set_autostart', { on: box.checked });
    } catch (e) {
      console.error(e);
    } finally {
      busy = false;
      await refresh();
    }
  });
  return el('section', 'card',
    el('label', 'switch', box, t('helper.settings.autostart')),
    s.secretsFallback ? el('p', 'warn', t('helper.settings.secretsFallback')) : null,
  );
}

function render(s: WindowState) {
  const app = document.getElementById('app')!;
  const now = Date.now();
  const asks: HTMLElement[] = [
    ...s.pairings.filter(p => p.expiresAt > now).map(pairingCard),
    ...s.requests.map(requestCard),
  ];
  app.replaceChildren(
    el('h1', null, t('helper.title')),
    el('p', 'muted', t(asks.length ? 'helper.status.waiting' : 'helper.status.running')),
    ...asks,
    devicesCard(s),
    foldersCard(s),
    programsCard(s),
    settingsCard(s),
    el('footer', null,
      el('span', 'muted', t('helper.about.version', { version: s.version })),
      button(t('helper.close'), null, () => invoke('hide_window')),
    ),
  );
}

async function refresh() {
  try {
    state = await invoke<WindowState>('window_state');
  } catch (e) {
    console.error(e);
    return;
  }
  for (const id of [...wrong.keys()]) if (!state.pairings.some(p => p.id === id)) wrong.delete(id);
  for (const id of [...notes.keys()]) if (id !== 'blender' && !state.requests.some(r => r.id === id)) notes.delete(id);
  render(state);
}

async function start() {
  try {
    state = await invoke<WindowState>('window_state');
    await loadWords(state.locale);
  } catch (e) {
    console.error(e);
  }
  await tauri.event.listen<Attention>('companion://attention', async e => {
    if (e.payload.kind === 'wrongCode') wrong.set(e.payload.pairingId, e.payload.triesLeft);
    await refresh();
  });
  await refresh();
  // the pairing code's countdown; the state itself comes with the events
  setInterval(tick, 1000);
}

void start();
