/**
 * What the tutor's screens share (docs/adr/042–044, docs/handoff/ui2-screens.md): their own sheet (every rule under
 * .ia-tutor), money in a currency's minor units, times for the browser's date and time inputs, the words of a refused
 * command (inst.tutor.err.<rule> for the server's input.constraint rules, else the area's), and TutorScreen — a screen
 * that runs commands with an idempotency key kept while the person retries the same action.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import type { I18n } from '../../../ports/i18n.ts';
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, InstScreen } from '../../../ui/screens/inst/kit.ts';

const DAY = 86_400_000;

interface Balance {
  readonly currency: string;
  readonly owed: number;
  readonly charged?: number;
  readonly paid?: number;
  readonly refunded?: number;
}
interface Package {
  readonly lessons: number;
  readonly left: number;
  readonly expiresAt?: string;
}

/** the digits after the point of a currency (EUR 2, JPY 0) — Intl's, never a table of our own */
export const digits = (currency: string): number => {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
};
/** minor units (cents) in the locale's way of writing money */
export const money = (i18n: I18n, minor: number, currency: string): string =>
  i18n.format.number(minor / 10 ** digits(currency), { style: 'currency', currency });
/** the parts of 12 345.6 written the locale's way ([] for a locale Intl does not know: the defaults then) */
const numberParts = (locale: string): Intl.NumberFormatPart[] => {
  try {
    return new Intl.NumberFormat(locale).formatToParts(12345.6);
  } catch {
    return [];
  }
};

/**
 * a typed amount → minor units; NaN when it is no amount. Written the locale's way ("1.234,50" in German, "1,234.50" in
 * English: its group separators are dropped), or with one "." or "," as the decimal mark ("25,5"); never more decimals
 * than the currency has (a JPY amount with cents, or a KWD one with four, is refused rather than rounded: S3-25).
 */
export const toMinor = (v: string, currency: string, locale = 'en'): number => {
  let group = ',',
    decimal = '.';
  for (const p of numberParts(locale)) {
    if (p.type === 'group') group = p.value;
    if (p.type === 'decimal') decimal = p.value;
  }
  let x = v.trim().replace(/[\s\u00a0\u202f']/g, '');
  if (x.includes(decimal) && decimal !== group) x = x.split(group).join('').replace(decimal, '.');
  else if ((x.match(/[.,]/g) ?? []).length === 1) x = x.replace(',', '.');
  else x = x.split(group).join('');
  if (!/^\d+(\.\d+)?$/.test(x)) return NaN;
  const n = digits(currency);
  if ((x.split('.')[1] ?? '').length > n) return NaN;
  return Math.round(Number(x) * 10 ** n);
};

const pad = (n: number): string => String(n).padStart(2, '0');
/** an instant as the value of <input type="date"> / "datetime-local" in the browser's zone */
export const dateValue = (t: number): string => {
  const d = new Date(t);
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const localValue = (t: number): string => {
  const d = new Date(t);
  return `${dateValue(t)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** the start of the local day of t, and of its week (Monday) */
export const dayStart = (t: number): number => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
export const weekStart = (t: number): number => {
  const d = new Date(dayStart(t));
  return dayStart(d.getTime() - ((d.getDay() + 6) % 7) * DAY + DAY / 2);
};
export const iso = (t: number): string => new Date(t).toISOString();

export const WHEN: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
export const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };

/** The words of an error of a tutor's command: the rule the server named, explained, else the area's text. */
export function tutorError(i18n: I18n, e: unknown): string {
  const o = typeof e === 'object' && e !== null ? (e as { code?: unknown; params?: { rule?: unknown } }) : {};
  const rule = o.code === 'input.constraint' && typeof o.params?.rule === 'string' ? 'inst.tutor.err.' + o.params.rule : '';
  return rule && i18n.has(rule) ? i18n.t(rule) : errorText(i18n, e);
}

/** a labelled field (label above, an ⓘ beside it when there is more to say) */
export const field = (label: string, control: TemplateResult, tip?: string): TemplateResult =>
  html`<label class="tt-field"
    ><span class="tt-label">${label}${tip ? html` <noema-tip topic=${label}>${tip}</noema-tip>` : nothing}</span>${control}</label
  >`;

export const ico = (name: IconName, label: string): TemplateResult =>
  html`<span class="ia-ico" aria-hidden="true">${icon(name)}</span><span>${label}</span>`;

/** A form's values by name (every control of a <form>). */
export const values = (e: Event): Record<string, string> => {
  e.preventDefault();
  const f = e.currentTarget as HTMLFormElement;
  return Object.fromEntries([...new FormData(f).entries()].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : '']));
};

/** The base of the tutor's screens: commands with a kept idempotency key, their error shown where they were asked. */
export class TutorScreen extends InstScreen {
  static override properties = { ...InstScreen.properties, busy: { state: true }, problem: { state: true } };
  declare busy: string;
  /** the action that failed and its words */
  declare problem: { readonly at: string; readonly text: string } | null;
  #keys = new Map<string, string>();

  constructor() {
    super();
    this.busy = '';
    this.problem = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-tutor', TUTOR_CSS);
  }

  /**
   * Runs a command once per action and input (`at` names it on the screen): its key is kept while the person retries the
   * same thing and forgotten on success; → its answer, or undefined when it was refused (the words show at `at`).
   */
  async command<T>(at: string, input: unknown, call: (key: string) => Promise<T>, done?: string): Promise<T | undefined> {
    if (this.busy) return undefined; // one command at a time: a second press while one runs does nothing (S3-15)
    const id = at + JSON.stringify(input);
    const key = this.#keys.get(id) ?? globalThis.crypto.randomUUID();
    this.#keys.set(id, key);
    this.busy = at;
    this.problem = null;
    try {
      const out = await call(key);
      this.#keys.delete(id);
      if (done) this.ctx?.toast(done);
      return out;
    } catch (e) {
      this.problem = { at, text: tutorError(this.i18n, e) };
      return undefined;
    } finally {
      this.busy = '';
    }
  }

  /** the refusal of the action `at`, where it was asked */
  said(at: string): TemplateResult | typeof nothing {
    return this.problem?.at === at ? html`<p class="ia-err tt-problem" role="alert">${this.problem.text}</p>` : nothing;
  }

  /** a figure: its label above, the value large */
  fig(label: string, value: string, more?: string): TemplateResult {
    return html`<div class="ia-card tt-fig">
      <span class="ia-muted">${label}</span><b>${value}</b>${more ? html`<span class="ia-muted">${more}</span>` : nothing}
    </div>`;
  }

  /** owed (or credit) per currency, with what was charged and paid when `sums`; the packages with lessons left */
  money(balances: readonly Balance[], packages: readonly Package[] = [], sums = false): TemplateResult {
    return html`<div class="tt-figs">
      ${balances.map(x =>
        this.fig(
          this.t(x.owed < 0 ? 'inst.tutor.balance.credit' : 'inst.tutor.balance.owed'),
          money(this.i18n, Math.abs(x.owed), x.currency),
          sums && x.charged !== undefined
            ? this.t('inst.tutor.ledger.sums', {
                charged: money(this.i18n, x.charged, x.currency),
                paid: money(this.i18n, (x.paid ?? 0) - (x.refunded ?? 0), x.currency),
              })
            : undefined,
        ),
      )}
      ${packages.map(p =>
        this.fig(
          this.t('inst.tutor.package.left'),
          this.t('inst.tutor.package.count', { n: p.left, of: p.lessons }),
          p.expiresAt ? this.t('inst.tutor.package.until', { date: this.i18n.format.date(p.expiresAt, DATE) }) : undefined,
        ),
      )}
    </div>`;
  }

  submit(at: string, label: string, i: IconName = 'check'): TemplateResult {
    return html`<button class="ia-btn tt-main" ?disabled=${this.busy === at}>${ico(i, label)}</button>`;
  }
}

/** Saves the iCalendar text as a file the browser downloads. */
export function download(doc: Document, ics: string, name: string): void {
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const a = doc.createElement('a');
  a.href = url;
  a.download = name;
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export const TUTOR_CSS = css`
  .ia-tutor section,
  .ia-tutor form,
  .tt-field,
  .tt-day {
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .tt-fields,
  .tt-figs {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
    gap: 10px;
    min-width: 0;
  }
  .tt-field {
    gap: 4px;
    font-size: 0.9rem;
  }
  .tt-label,
  .tt-gone {
    color: var(--ia-ink2);
  }
  .ia-tutor :is(input, select, textarea) {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 8px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-tutor :is(input, select, textarea, summary):focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-tutor details {
    border: 1px solid var(--ia-line);
    border-radius: 12px;
    padding: 4px 14px 14px;
    background: var(--ia-paper);
  }
  .ia-tutor details:not([open]) {
    padding-block-end: 4px;
  }
  .ia-tutor summary,
  .ia-tutor a.ia-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    cursor: pointer;
    color: var(--ia-acc);
    text-decoration: none;
  }
  .ia-tutor a.ia-btn {
    display: inline-flex;
    color: var(--ia-ink);
  }
  .ia-tutor .ia-btn[disabled] {
    opacity: 0.6;
  }
  .ia-tutor .tt-main {
    background: var(--ia-soft);
    color: var(--ia-acc);
    border-color: transparent;
    justify-self: start;
  }
  .tt-problem {
    color: var(--danger-text, #9b2c2c);
  }
  .tt-split,
  .tt-slots,
  .tt-win {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: end;
    gap: 6px 10px;
    min-width: 0;
  }
  .tt-slots {
    justify-content: start;
  }
  .tt-fig b {
    font-size: 1.15rem;
  }
  .tt-win .tt-field {
    flex: 1 1 110px;
  }
  .tt-gone {
    text-decoration: line-through;
  }
  .tt-day > .ia-btn {
    justify-self: start;
  }
`;
