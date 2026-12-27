/**
 * What the second part of the phase-5 screens shares (docs/adr/103: "grad", "cred", "qa", the public check and My
 * learning's credentials): a base with the area's words (a prefix per area, words that follow the tenant's kind), the view
 * switch kept per page, a refusal's words (inst.cred.problem.<rule>, inst.qa.problem.<rule>), numbers and dates in the
 * interface's format, a file handed to the person (a PDF from base64), a copied link; and one sheet of classes under
 * .ia-p5 — bars and a ring of progress, a document as it prints, tiles, steps, a timeline, nested blocks, two columns
 * that become one, tables that become cards at 640 px, the answer of a check.
 */
import { css, html, nothing, svg, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, InstScreen, instViews, keepView, keptView, type InstView } from '../../../ui/screens/inst/kit.ts';
import type { I18n } from '../../../ports/i18n.ts';

export type Params = Readonly<Record<string, string | number>>;

/** a refusal's words: the rule's own (graduation, credentials, QA), else the area's general words */
export function explainError(i18n: I18n, e: unknown): string {
  const o = typeof e === 'object' && e !== null ? (e as { code?: unknown; params?: unknown }) : {};
  const params = typeof o.params === 'object' && o.params !== null ? (o.params as Record<string, string | number>) : {};
  const rule = typeof params['rule'] === 'string' ? params['rule'] : '';
  if (rule)
    for (const k of ['inst.cred.problem.' + rule, 'inst.qa.problem.' + rule, 'inst.err.input.constraint.' + rule])
      if (i18n.has(k)) return i18n.t(k, params);
  return errorText(i18n, e);
}

/** hands the person a file made from base64 (a PDF): a download, the link revoked after */
export function saveFile(doc: Document, base64: string, name: string, type = 'application/pdf'): void {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = doc.createElement('a');
  a.href = url;
  a.download = name;
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 30_000);
}

/** text a file holds as base64 (a PDF or a credential's file chosen by the person) */
export async function fileBase64(f: File): Promise<string> {
  const buf = new Uint8Array(await f.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/** copies a text to the clipboard; false where the page may not */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** the app's own address of a check (#/check/<code>), on this site */
export const checkAddress = (code: string): string => `${location.origin}${location.pathname}#/check/${encodeURIComponent(code)}`;

/** a ring of progress (basis points), its words beside for screen readers */
export const ring = (bp: number, label: string): TemplateResult => {
  const r = 26,
    c = 2 * Math.PI * r,
    p = Math.max(0, Math.min(10_000, bp)) / 10_000;
  return html`<span class="p5-ring" role="img" aria-label=${label}
    >${svg`<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r=${r} class="p5-ring-bg"></circle><circle cx="32" cy="32" r=${r} class="p5-ring-fg" stroke-dasharray=${`${String(c * p)} ${String(c)}`}></circle></svg>`}<b
      aria-hidden="true"
      >${Math.round(p * 100)}%</b
    ></span
  >`;
};

/** a bar of progress with its name and words */
export const bar = (
  name: string,
  bp: number,
  words: string,
  met: boolean,
  extra: TemplateResult | typeof nothing = nothing,
): TemplateResult =>
  html`<div class="p5-bar ${met ? 'p5-met' : ''}">
    <span class="ia-row p5-split"><b>${met ? icon('check') : nothing}${name}</b><span class="ia-muted">${words}</span></span>
    <span class="p5-track" role="progressbar" aria-label=${name} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(bp / 100)}
      ><i style=${`inline-size:${String(Math.max(0, Math.min(100, bp / 100)))}%`}></i
    ></span>
    ${extra}
  </div>`;

/** the base of the screens of "grad", "cred" and "qa": their words, their sheet, their views */
export class P5Screen extends InstScreen {
  static override properties = { ...InstScreen.properties, view: { state: true } };
  declare view: string;
  /** the area's words: 'inst.grad.', 'inst.creds.', 'inst.quality.' */
  protected wordsAt = 'inst.grad.';

  constructor() {
    super();
    this.view = '';
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-p5', P5_CSS);
  }

  /** a word of the area */
  w(key: string, params?: Params): string {
    return this.t(this.wordsAt + key, params);
  }

  /** a word that follows the tenant's kind: `<key>.<kind>` when the area has it, else `<key>` */
  kw(key: string, params?: Params): string {
    const kind = this.ctx?.tenant.kind;
    const own = kind ? `${this.wordsAt}${key}.${kind}` : '';
    return own && this.i18n.has(own) ? this.t(own, params) : this.w(key, params);
  }

  explain = (e: unknown): string => explainError(this.i18n, e);

  num(n: number, digits = 1): string {
    return this.i18n.format.number(n, { maximumFractionDigits: digits });
  }

  day(when: string | number): string {
    return this.i18n.format.date(when, { dateStyle: 'medium' });
  }

  /** the page's views: the one kept on this device, a switch to the others (docs/adr/103) */
  views(page: string, views: readonly InstView[]): TemplateResult {
    if (!this.view || !views.some(v => v.key === this.view))
      this.view = keptView(
        page,
        views.map(v => v.key),
        views[0]?.key ?? '',
      );
    return instViews(this.t('inst.p5.views'), views, this.view, k => {
      this.view = k;
      keepView(page, k);
    });
  }

  /** a button with a line icon and its words */
  btn(
    cls: string,
    ico: Parameters<typeof icon>[0],
    label: string,
    run: () => void,
    o: { main?: boolean; disabled?: boolean } = {},
  ): TemplateResult {
    return html`<button type="button" class="ia-btn ${o.main ? 'p5-main' : ''} ${cls}" ?disabled=${!!o.disabled} @click=${run}>
      ${icon(ico)}<span>${label}</span>
    </button>`;
  }
}

export const P5_CSS = css`
  .ia-page.ia-p5,
  .ia-p5 .ia-field {
    grid-template-columns: minmax(0, 1fr);
  }
  .ia-p5 select,
  .ia-p5 input:not([type='checkbox']):not([type='radio']) {
    max-inline-size: 100%;
    min-inline-size: 0;
  }
  .ia-p5 select,
  .ia-p5 input:is([type='text'], [type='number'], [type='search'], [type='url'], :not([type])),
  .ia-p5 textarea {
    min-block-size: 44px;
    padding: 6px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-p5 .ia-list > li .ia-btn {
    flex: none;
  }
  .ia-p5 .p5-main {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
    font-weight: 600;
  }
  .ia-p5 .ia-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .ia-p5 .p5-split {
    justify-content: space-between;
  }
  .ia-p5 .ia-row > svg,
  .ia-p5 h2 > svg,
  .ia-p5 b > svg,
  .ia-p5 .ia-pill > svg {
    flex: none;
    width: 16px;
    height: 16px;
    margin-inline-end: 4px;
    vertical-align: -3px;
    fill: none;
    stroke: currentColor;
    stroke-width: var(--sw, 1.8);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ia-p5 .p5-bar {
    display: grid;
    gap: 4px;
    padding: 10px 12px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
  }
  .ia-p5 .p5-track {
    display: block;
    block-size: 8px;
    border-radius: 999px;
    background: var(--ia-line);
    overflow: hidden;
  }
  .ia-p5 .p5-track > i {
    display: block;
    block-size: 100%;
    border-radius: 999px;
    background: var(--ia-acc);
  }
  .ia-p5 .p5-met .p5-track > i {
    background: var(--ok-text, #2c7a4b);
  }
  .ia-p5 .p5-ring {
    position: relative;
    display: inline-grid;
    place-items: center;
    inline-size: 72px;
    block-size: 72px;
  }
  .ia-p5 .p5-ring svg {
    position: absolute;
    inset: 0;
    transform: rotate(-90deg);
  }
  .ia-p5 .p5-ring circle {
    fill: none;
    stroke-width: 6;
  }
  .ia-p5 .p5-ring-bg {
    stroke: var(--ia-line);
  }
  .ia-p5 .p5-ring-fg {
    stroke: var(--ia-acc);
    stroke-linecap: round;
  }
  .ia-p5 .p5-ok {
    background: var(--ok-soft, #e6f4ea);
    color: var(--ok-text, #2c7a4b);
  }
  .ia-p5 .p5-warn {
    background: var(--warn-soft, #fdf3dc);
    color: var(--warn-text, #8a5a00);
  }
  .ia-p5 .p5-bad {
    background: var(--bad-soft, #fbe7e6);
    color: var(--bad-text, #a3251f);
  }
  .ia-p5 .p5-bar-row,
  .ia-p5 .p5-bar-wrap {
    display: grid;
    gap: 8px;
  }
  .ia-p5 .p5-two {
    display: grid;
    grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
    gap: 12px;
    align-items: start;
  }
  .ia-p5 .p5-cols {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    gap: 10px;
  }
  @media (max-width: 760px) {
    .ia-p5 .p5-two {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .ia-p5 .p5-doc {
    display: grid;
    gap: 10px;
    padding: 18px;
    border: 1px solid var(--ia-line);
    border-radius: 6px;
    background: #fff;
    color: #1f2330;
    box-shadow: 0 2px 10px rgb(0 0 0 / 6%);
    font-size: 0.92rem;
  }
  .ia-p5 .p5-doc h2 {
    font-size: 1.05rem;
    text-align: center;
  }
  .ia-p5 .p5-doc .p5-dsm {
    color: #5b6172;
    font-size: 0.8rem;
    text-align: center;
  }
  .ia-p5 .p5-doc table {
    inline-size: 100%;
    border-collapse: collapse;
  }
  .ia-p5 .p5-doc th,
  .ia-p5 .p5-doc td {
    padding: 4px 6px;
    border-block-end: 1px solid #ebe7dd;
    text-align: start;
    font-size: 0.85rem;
  }
  .ia-p5 .p5-doc th,
  .ia-p5 .p5-doc td:first-child,
  .ia-p5 .p5-doc td.p5-n {
    white-space: nowrap;
  }
  @media (max-width: 480px) {
    .ia-p5 .p5-doc {
      padding: 12px 10px;
    }
    .ia-p5 .p5-doc th,
    .ia-p5 .p5-doc td {
      padding: 4px 3px;
      font-size: 0.78rem;
    }
  }
  .ia-p5 .p5-doc td.p5-n,
  .ia-p5 .p5-doc th.p5-n {
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
  .ia-p5 .p5-dft {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: end;
    gap: 8px;
    color: #5b6172;
    font-size: 0.8rem;
  }
  .ia-p5 .p5-qr {
    display: block;
    inline-size: 112px;
    block-size: 112px;
    background: #fff;
  }
  .ia-p5 .p5-qr.p5-big {
    inline-size: 200px;
    block-size: 200px;
  }
  .ia-p5 .p5-tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
    gap: 10px;
  }
  .ia-p5 .p5-tile {
    display: grid;
    gap: 4px;
    align-content: start;
    min-width: 0;
    padding: 14px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    background: var(--ia-paper);
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .ia-p5 .p5-tile[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
  }
  .ia-p5 .p5-tile:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-p5 .p5-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-p5 .p5-steps button {
    min-height: 36px;
    padding: 4px 12px;
    border: 1px solid var(--ia-line);
    border-radius: 999px;
    background: transparent;
    color: var(--ia-ink2);
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
  }
  .ia-p5 .p5-steps button[aria-current='step'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-p5 .p5-tl {
    display: grid;
    gap: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-p5 .p5-tl > li {
    display: grid;
    gap: 2px;
    padding: 8px 0 10px 16px;
    border-inline-start: 2px solid var(--ia-line);
    position: relative;
  }
  .ia-p5 .p5-tl > li::before {
    content: '';
    position: absolute;
    inset-inline-start: -6px;
    inset-block-start: 12px;
    inline-size: 10px;
    block-size: 10px;
    border-radius: 50%;
    background: var(--ia-paper);
    border: 2px solid var(--ia-acc);
  }
  .ia-p5 .p5-block {
    display: grid;
    gap: 6px;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-inline-start: 3px solid var(--ia-acc);
    border-radius: 10px;
    background: var(--ia-paper);
    min-width: 0;
  }
  .ia-p5 .p5-block.p5-any {
    border-inline-start-color: var(--warn-text, #8a5a00);
  }
  .ia-p5 .p5-cond {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 8px;
    border-radius: 8px;
    background: var(--bg, #f6f4ef);
    min-width: 0;
  }
  .ia-p5 .p5-icon {
    display: inline-grid;
    place-items: center;
    width: 40px;
    min-height: 40px;
    padding: 0;
    justify-content: center;
  }
  .ia-p5 .p5-form {
    display: grid;
    gap: 10px;
  }
  .ia-p5 .p5-form .ia-field input,
  .ia-p5 .p5-form .ia-field select,
  .ia-p5 .p5-form .ia-field textarea {
    inline-size: 100%;
  }
  .ia-p5 textarea {
    min-height: 80px;
    padding: 6px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-p5 fieldset {
    display: grid;
    gap: 6px;
    min-width: 0;
    margin: 0;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
  }
  .ia-p5 legend {
    padding: 0 4px;
    color: var(--ia-ink2);
    font-size: 0.85rem;
  }
  .ia-p5 .p5-chk {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
  }
  .ia-p5 .p5-chk input {
    inline-size: 20px;
    block-size: 20px;
    flex: none;
  }
  .ia-p5 .p5-table {
    inline-size: 100%;
    border-collapse: collapse;
  }
  .ia-p5 .p5-table th,
  .ia-p5 .p5-table td {
    padding: 8px 6px;
    border-block-end: 1px solid var(--ia-line);
    text-align: start;
    vertical-align: top;
  }
  .ia-p5 .p5-table th[scope='col'] {
    color: var(--ia-ink2);
    font-size: 0.85rem;
    font-weight: 600;
  }
  .ia-p5 .p5-hash {
    font-family: ui-monospace, monospace;
    font-size: 0.8rem;
  }
  @media (max-width: 640px) {
    .ia-p5 .p5-table thead {
      display: none;
    }
    .ia-p5 .p5-table,
    .ia-p5 .p5-table tbody,
    .ia-p5 .p5-table tr,
    .ia-p5 .p5-table td,
    .ia-p5 .p5-table th[scope='row'] {
      display: block;
      inline-size: auto;
    }
    .ia-p5 .p5-table tr {
      margin-block-end: 8px;
      padding: 8px 10px;
      border: 1px solid var(--ia-line);
      border-radius: 12px;
    }
    .ia-p5 .p5-table td,
    .ia-p5 .p5-table th[scope='row'] {
      padding: 2px 0;
      border: 0;
    }
    .ia-p5 .p5-table td[data-label]::before {
      content: attr(data-label) ': ';
      color: var(--ia-ink2);
    }
  }
  .ia-p5 .p5-verdict {
    display: grid;
    gap: 4px;
    padding: 18px;
    border-radius: 14px;
    text-align: center;
  }
  .ia-p5 .p5-verdict b {
    font-size: 1.5rem;
  }
  .ia-p5 .p5-verdict b > svg {
    width: 24px;
    height: 24px;
  }
  .ia-p5 .p5-facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
    gap: 8px;
    margin: 0;
  }
  .ia-p5 .p5-facts > div {
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
  }
  .ia-p5 .p5-facts dt {
    color: var(--ia-ink2);
    font-size: 0.8rem;
  }
  .ia-p5 .p5-facts dd {
    margin: 0;
    font-weight: 600;
    overflow-wrap: break-word;
    word-break: normal;
    hyphens: auto;
  }
  .ia-p5 .p5-badge {
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 14px;
    border: 1px solid var(--ia-line);
    border-radius: 14px;
    background: var(--ia-paper);
    min-width: 0;
  }
  .ia-p5 .p5-medal {
    display: grid;
    place-items: center;
    flex: none;
    inline-size: 48px;
    block-size: 48px;
    border-radius: 50%;
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-p5 .p5-medal svg {
    width: 24px;
    height: 24px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
  }
  .ia-p5 .p5-sem {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 150px), 1fr));
    gap: 8px;
  }
  .ia-p5 .p5-sem > div {
    display: grid;
    align-content: start;
    gap: 6px;
    padding: 10px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    min-width: 0;
  }
  .ia-p5 .p5-chip {
    display: block;
    padding: 4px 8px;
    border-radius: 8px;
    background: var(--bg, #f6f4ef);
    font-size: 0.85rem;
  }
  .ia-p5 .p5-chip.p5-ok,
  .ia-p5 .p5-chip.p5-warn {
    font-weight: 500;
  }
  .ia-p5 .p5-chip.p5-now {
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-p5 details > summary {
    min-height: 40px;
    padding: 8px 0;
    cursor: pointer;
  }
  .ia-p5 .p5-h {
    margin-block: 8px 0;
    font-size: 1.05rem;
  }
  .ia-p5 .p5-sub {
    margin-block-start: 6px;
    font-size: 0.85rem;
  }
  .ia-p5 .p5-chks {
    display: flex;
    flex-wrap: wrap;
    gap: 0 16px;
  }
  .ia-p5 .p5-chk-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
  }
  .ia-p5 .p5-chk-row > .p5-chk {
    flex: 1 1 220px;
    min-width: 0;
  }
  .ia-p5 .p5-cred {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }
  .ia-p5 .p5-cred-body {
    display: grid;
    gap: 2px;
    flex: 1 1 180px;
    min-width: 0;
  }
  .ia-p5 .p5-outs {
    margin: 0;
    padding-inline-start: 18px;
    display: grid;
    gap: 2px;
  }
  .ia-p5 .p5-center {
    text-align: center;
  }
  .ia-p5 .p5-holder {
    font-size: 1.15rem;
  }
  .ia-p5 .p5-stamp {
    color: #8a5a00;
    letter-spacing: 0.04em;
  }
  .ia-p5 .p5-qr-empty {
    inline-size: 72px;
    block-size: 72px;
    border: 1px dashed #c9c4b8;
    border-radius: 4px;
  }
  .ia-p5 .p5-offer {
    display: grid;
    gap: 10px;
  }
  .ia-p5 .p5-danger.p5-main {
    background: var(--bad-bg, #fbeceb);
    border-color: var(--bad-text, #a3251f);
    color: var(--bad-text, #a3251f);
  }
  .ia-p5 .p5-switch {
    position: relative;
    flex: none;
    inline-size: 52px;
    block-size: 44px;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
  }
  .ia-p5 .p5-switch > i {
    position: absolute;
    inset: 10px 0;
    border-radius: 12px;
    background: #d6d3cc;
    transition: background 0.15s;
  }
  .ia-p5 .p5-switch > i::after {
    content: '';
    position: absolute;
    inset-block-start: 2px;
    inset-inline-start: 2px;
    inline-size: 20px;
    block-size: 20px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 2px rgb(0 0 0 / 20%);
    transition: inset-inline-start 0.15s;
  }
  .ia-p5 .p5-switch[aria-checked='true'] > i {
    background: var(--ia-acc);
  }
  .ia-p5 .p5-switch[aria-checked='true'] > i::after {
    inset-inline-start: 30px;
  }
  .ia-p5 .p5-switch:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
    border-radius: 12px;
  }
`;
