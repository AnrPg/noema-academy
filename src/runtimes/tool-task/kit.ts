/* The small parts tool-task@1's screens share (the task in full screen, the linking helper, Settings › Linked tools): the tools'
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
};
/** the tools a learner may link, in the order Settings lists them */
export const LINKABLE = ['aws@1', 'databricks@1', 'fabric@1', 'foundry@1'] as const;
const TILE_CLASS: Readonly<Record<string, string>> = { 'aws@1': 'aws', 'databricks@1': 'dbx', 'fabric@1': 'fab', 'foundry@1': 'fdy' };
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

/** a labelled text field (its own id, the label tied to it); `secret`: hidden, with a Show / Hide button */
export function field(
  t: T,
  o: { readonly id: string; readonly label: string; readonly placeholder?: string; readonly secret?: boolean; readonly hint?: Child },
): { readonly el: HTMLElement; readonly input: HTMLInputElement } {
  const input = h('input', {
    id: o.id,
    class: 'tt-input',
    type: o.secret ? 'password' : 'text',
    autocomplete: 'off',
    spellcheck: 'false',
    autocapitalize: 'off',
    placeholder: o.placeholder ?? null,
  });
  const wrap = h('div', { class: 'tt-in' }, input);
  if (o.secret) {
    const toggle = btn(t('engine.act.tool.link.show'), { cls: 'ghost', ico: 'eye', iconOnly: true });
    toggle.addEventListener('click', () => {
      const hidden = input.type === 'password';
      input.type = hidden ? 'text' : 'password';
      toggle.replaceChildren(icon(document, hidden ? 'eyeoff' : 'eye'));
      const words = t(hidden ? 'engine.act.tool.link.hide' : 'engine.act.tool.link.show');
      toggle.setAttribute('aria-label', words);
      toggle.dataset.tip = words;
    });
    wrap.append(toggle);
  }
  return { el: h('div', { class: 'tt-field' }, h('label', { for: o.id }, o.label), wrap, o.hint ?? null), input };
}
