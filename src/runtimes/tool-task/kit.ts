/* The small parts tool-task@1's screens share (the task in full screen, the linking helper, Settings › Accounts): the tools'
   names and tiles, a tooltip that stays on the screen, the "kept on this device" line, a button with a line icon, a spinner.
   Plain DOM on the app's tokens (tool-task.css); every word comes through the host's t() (i18n/engine: engine.act.tool.*). */
import { h, type Child } from '../dom.ts';
import { icon, TOOL_ICON } from './icons.ts';

export type T = (key: string, vars?: Readonly<Record<string, string | number>>) => string;

/* i18n-ignore-start */ // the products' own names, the same in every language
export const TOOL_NAMES: Readonly<Record<string, string>> = {
  'aws@1': 'AWS',
  'databricks@1': 'Databricks',
  'fabric@1': 'Microsoft Fabric',
  'foundry@1': 'Palantir Foundry',
  'terminal@1': 'Bash',
  'blender@1': 'Blender',
  'wireshark@1': 'Wireshark',
  'fusion@1': 'Fusion',
};
/** the tools a learner may link, in the order Settings lists them */
export const LINKABLE = ['aws@1', 'databricks@1', 'fabric@1', 'foundry@1'] as const;
const TILE_CLASS: Readonly<Record<string, string>> = {
  'aws@1': 'aws',
  'databricks@1': 'dbx',
  'fabric@1': 'fab',
  'foundry@1': 'fdy',
  'terminal@1': 'term',
  'desktop@1': 'desk',
  'blender@1': 'desk',
  'wireshark@1': 'desk',
  'fusion@1': 'desk',
};
/* i18n-ignore-end */

export const toolName = (tool: string): string => TOOL_NAMES[tool] ?? tool;

/** the tool's tile (decorative) */
export const tile = (tool: string): HTMLElement =>
  h('span', { class: 'tt-tile ' + (TILE_CLASS[tool] ?? ''), 'aria-hidden': 'true' }, icon(document, TOOL_ICON[tool] ?? 'server'));

/** a button: its words, an optional line icon before them; an icon-only one gets its words as its name and tooltip */
export function btn(
  label: string,
  o: { readonly cls?: string; readonly ico?: string; readonly iconOnly?: boolean; readonly tip?: string; readonly on?: () => void } = {},
): HTMLButtonElement {
  const b = h(
    'button',
    { type: 'button', class: 'tt-btn ' + (o.cls ?? '') + (o.iconOnly ? ' ico' : '') },
    o.ico ? icon(document, o.ico) : null,
    o.iconOnly ? null : label,
  );
  if (o.iconOnly) b.setAttribute('aria-label', label);
  const tipText = o.tip ?? (o.iconOnly ? label : '');
  if (tipText) b.dataset.tip = tipText;
  if (o.on) b.addEventListener('click', o.on);
  return b;
}

/** a small ⓘ that says more (a tooltip; its words are its accessible name too) */
export const info = (text: string): HTMLButtonElement =>
  h('button', { type: 'button', class: 'tt-infob', 'aria-label': text, 'data-tip': text }, icon(document, 'info'));

export const chip = (text: string, o: { readonly cls?: string; readonly ico?: string; readonly tip?: string } = {}): HTMLElement => {
  const c = h('span', { class: 'tt-chip ' + (o.cls ?? '') }, o.ico ? icon(document, o.ico) : null, h('span', { class: 'tx' }, text));
  if (o.tip) {
    c.dataset.tip = o.tip;
    c.tabIndex = 0;
    c.setAttribute('aria-label', `${text}. ${o.tip}`);
  }
  return c;
};

export const spinner = (): HTMLElement => h('span', { class: 'tt-spin', 'aria-hidden': 'true' });

/** "Stays on this device, encrypted…" with the full story in its ⓘ */
export const lockLine = (t: T, short = false): HTMLElement =>
  h(
    'div',
    { class: 'tt-lock' },
    icon(document, 'lock'),
    h('span', {}, t(short ? 'engine.act.tool.link.keptShort' : 'engine.act.tool.link.kept'), ' ', info(t('engine.act.tool.link.keptTip'))),
  );

/** one tooltip for a whole screen: shown on hover and on keyboard focus of any [data-tip] under root, kept inside the window */
export function tooltips(root: HTMLElement): () => void {
  const tipEl = h('div', { class: 'tt-tip', role: 'tooltip', hidden: true });
  root.append(tipEl);
  let on: HTMLElement | null = null;
  const show = (el: HTMLElement): void => {
    const text = el.dataset.tip;
    if (!text) return;
    on = el;
    tipEl.textContent = text;
    tipEl.hidden = false;
    const r = el.getBoundingClientRect(),
      w = Math.min(280, window.innerWidth - 16);
    tipEl.style.maxWidth = `${String(w)}px`;
    const tw = tipEl.offsetWidth,
      th = tipEl.offsetHeight;
    const x = Math.max(8, Math.min(window.innerWidth - tw - 8, r.left + r.width / 2 - tw / 2));
    const below = r.bottom + 6 + th < window.innerHeight;
    tipEl.style.left = `${String(Math.round(x))}px`;
    tipEl.style.top = `${String(Math.round(below ? r.bottom + 6 : Math.max(8, r.top - th - 6)))}px`;
  };
  const hide = (): void => {
    on = null;
    tipEl.hidden = true;
  };
  const target = (e: Event): HTMLElement | null => {
    const t = e.target;
    return t instanceof Element ? t.closest<HTMLElement>('[data-tip]') : null;
  };
  const over = (e: Event): void => {
    const el = target(e);
    if (el && root.contains(el)) show(el);
  };
  const out = (e: Event): void => {
    const el = target(e);
    if (el && el === on) hide();
  };
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && on) hide();
  };
  root.addEventListener('pointerover', over);
  root.addEventListener('pointerout', out);
  root.addEventListener('focusin', over);
  root.addEventListener('focusout', out);
  root.addEventListener('keydown', key);
  return () => {
    tipEl.remove();
  };
}

/** the attributes that keep password managers from offering to save or fill a field (review T11): browsers ignore
    autocomplete="off" on a password field, so a key is never one — a text field drawn as dots (CSS -webkit-text-security,
    .tt-secret), outside any <form>, with the opt-outs 1Password, LastPass, Bitwarden and Dashlane read */
export const NO_PASSWORD_MANAGER: Readonly<Record<string, string>> = {
  autocomplete: 'off',
  'data-1p-ignore': 'true',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
};

/** does this browser draw a text field as dots (CSS -webkit-text-security)? Where it does not (older Firefox), a key would show in
    clear: the field is then a password field instead, still outside any <form>, with the managers' opt-outs (review 2 U9) */
export function masksText(): boolean {
  try {
    const c = (globalThis as { CSS?: { supports?(p: string, v: string): boolean } }).CSS;
    return typeof c?.supports === 'function' && c.supports('-webkit-text-security', 'disc');
  } catch {
    return false;
  }
}

/** a labelled text field (its own id, the label tied to it); `secret`: drawn as dots, with a Show / Hide button. Not a password
    field where the browser can draw dots, and never in a form: a key must not land in the browser's password manager (synced to
    the learner's cloud). While hidden, the field's name says so ("…, hidden"), and it cannot be copied or cut (review 2 U9) */
export function field(
  t: T,
  o: { readonly id: string; readonly label: string; readonly placeholder?: string; readonly secret?: boolean; readonly hint?: Child },
): { readonly el: HTMLElement; readonly input: HTMLInputElement } {
  const dots = !o.secret || masksText();
  const input = h('input', {
    id: o.id,
    class: 'tt-input' + (o.secret && dots ? ' tt-secret' : ''),
    type: dots ? 'text' : 'password',
    ...NO_PASSWORD_MANAGER,
    spellcheck: 'false',
    autocapitalize: 'off',
    autocorrect: 'off',
    placeholder: o.placeholder ?? null,
  });
  const wrap = h('div', { class: 'tt-in' }, input);
  if (o.secret) {
    let hidden = true;
    const name = (): void => {
      if (hidden) input.setAttribute('aria-label', t('engine.act.tool.link.hiddenField', { label: o.label }));
      else input.removeAttribute('aria-label');
    };
    name();
    // a hidden key is not copied or cut out of the field (it can be pasted in)
    const guard = (e: Event): void => {
      if (hidden) e.preventDefault();
    };
    input.addEventListener('copy', guard);
    input.addEventListener('cut', guard);
    input.addEventListener('dragstart', guard);
    const toggle = btn(t('engine.act.tool.link.show'), { cls: 'ghost', ico: 'eye', iconOnly: true });
    toggle.setAttribute('aria-pressed', 'false');
    toggle.addEventListener('click', () => {
      hidden = !hidden;
      if (dots) input.classList.toggle('tt-secret', hidden);
      else input.type = hidden ? 'password' : 'text';
      name();
      toggle.replaceChildren(icon(document, hidden ? 'eye' : 'eyeoff'));
      toggle.setAttribute('aria-pressed', String(!hidden));
      const words = t(hidden ? 'engine.act.tool.link.show' : 'engine.act.tool.link.hide');
      toggle.setAttribute('aria-label', words);
      toggle.dataset.tip = words;
    });
    wrap.append(toggle);
  }
  const hintId = o.hint ? o.id + '-d' : null;
  if (hintId) input.setAttribute('aria-describedby', hintId);
  return {
    el: h(
      'div',
      { class: 'tt-field' },
      h('label', { for: o.id }, o.label),
      wrap,
      o.hint ? h('div', { class: 'tt-ctx', id: hintId }, o.hint) : null,
    ),
    input,
  };
}

/** a time as its date and its time of day apart, and whether it is today (review 2 Q8: a sentence that says "at {time}" on
    another day says "on {date} at {time}" instead) */
export function dayAndTime(
  ms: number,
  now: number,
  lang?: string,
): { readonly today: boolean; readonly date: string; readonly time: string } {
  const d = new Date(ms);
  const today = new Date(now).toDateString() === d.toDateString();
  const loc = lang || (typeof document !== 'undefined' ? document.documentElement.lang : '') || undefined;
  try {
    return {
      today,
      date: new Intl.DateTimeFormat(loc, { dateStyle: 'medium' }).format(d),
      time: new Intl.DateTimeFormat(loc, { timeStyle: 'short' }).format(d),
    };
  } catch {
    const iso = d.toISOString();
    return { today, date: iso.slice(0, 10), time: iso.slice(11, 16) };
  }
}

/** a time in the learner's interface language (the page's lang), with the day when it is not today (review T17) */
export function timeText(ms: number, now: number, lang?: string): string {
  const d = new Date(ms);
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const sameDay = new Date(now).toDateString() === d.toDateString();
  const loc = lang || (typeof document !== 'undefined' ? document.documentElement.lang : '') || undefined;
  try {
    return new Intl.DateTimeFormat(loc, sameDay ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

/** a ⋮ menu of a task's top bar (the streamed program's and the program on the learner's computer: the place of the course's
    tasks, Pop out, Devices); its items each close it and run; Esc closes it, ↑ ↓ move between its items */
export function menuButton(
  t: T,
  items: readonly { readonly k: string; readonly ico: string; readonly words: string; readonly run: () => void }[],
): HTMLElement {
  const wrap = h('div', { class: 'tt-menuwrap' });
  const b = btn(t('engine.act.tool.more'), { cls: 'ghost', ico: 'dots', iconOnly: true });
  b.dataset.k = 'top-menu';
  b.setAttribute('aria-haspopup', 'menu');
  b.setAttribute('aria-expanded', 'false');
  const list = h('div', { class: 'tt-menu', role: 'menu', hidden: true });
  const close = (): void => {
    list.hidden = true;
    b.setAttribute('aria-expanded', 'false');
  };
  for (const it of items) {
    const i = h('button', { type: 'button', role: 'menuitem', class: 'tt-mi', 'data-k': it.k }, icon(document, it.ico), it.words);
    i.addEventListener('click', () => {
      close();
      it.run();
    });
    list.append(i);
  }
  b.addEventListener('click', () => {
    if (list.hidden) {
      list.hidden = false;
      b.setAttribute('aria-expanded', 'true');
      list.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    } else close();
  });
  list.addEventListener('keydown', e => {
    const all = [...list.querySelectorAll<HTMLElement>('[role=menuitem]')];
    const at = all.indexOf(e.target as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      b.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      all[(at + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
    }
  });
  wrap.addEventListener('focusout', e => {
    if (!(e.relatedTarget instanceof Node && wrap.contains(e.relatedTarget))) close();
  });
  wrap.append(b, list);
  return wrap;
}
