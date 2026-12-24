/**
 * The base of the account pages (src/features/account/ui): a kit element in the page's own DOM (light DOM: the frame's
 * and the engine's styles, .accsec, .subrow, .pill, .callout…, address them by class), its environment (env.ts), the
 * collapsible section every page is made of, and the sizes and moments in the language of the menus.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { NoemaElement } from '../../../ui/core/element.ts';
import { byteSize } from '../domain/account.ts';
import type { AccountEnv } from './env.ts';

export interface SectionOptions {
  /** a pill after the title: green (ok) or the warning colour */
  readonly status?: { readonly ok: boolean; readonly text: string } | null;
  /** the ⓘ that describes the section */
  readonly info?: string | null;
  readonly open?: boolean;
  /** the section was opened or closed */
  readonly onToggle?: (d: HTMLDetailsElement) => void;
}

const WHEN_DAY: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'numeric', day: 'numeric' };
const WHEN_TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit', second: '2-digit' };

export class AccountElement extends NoemaElement {
  static override properties = { env: { attribute: false } };
  declare env: AccountEnv | undefined;

  protected override createRenderRoot(): HTMLElement {
    return this;
  }
  protected get E(): AccountEnv {
    if (!this.env) throw new Error('an account page needs its environment'); // i18n-ignore (a programming error)
    return this.env;
  }
  /** Collapsible section (closed by default) with an optional status pill and ⓘ. icon: an emoji, or { line } — a line
      icon of the frame (no emoji on the newer headers). The summary is the control: the ⓘ describes it. */
  protected section(icon: string | { readonly line: string }, title: string, body: unknown, o: SectionOptions = {}): TemplateResult {
    const head =
      typeof icon === 'object'
        ? html`<span class="ns-svg accico">${unsafeHTML(this.E.art(icon.line))}</span> ${title}`
        : html`${icon} ${title}`;
    const ti = o.info ? this.E.tip(o.info, true) : null;
    return html`<details
      class="accsec"
      ?open=${!!o.open}
      @toggle=${
        o.onToggle
          ? (e: Event) => {
              o.onToggle?.(e.currentTarget as HTMLDetailsElement);
            }
          : nothing
      }
    >
      <summary aria-describedby=${ti?.dataset['box'] ?? nothing}>
        <span class="chev">▸</span><span class="grow">${head}</span>${ti ?? nothing}${
          o.status ? html`<span class=${'pill ' + (o.status.ok ? 'c' : 'warnpill')}>${o.status.text}</span>` : nothing
        }
      </summary>
      <div class="accsecbody">${body}</div>
    </details>`;
  }
  /** a ⓘ tip of the page */
  protected tip(text: string): HTMLElement {
    return this.E.tip(text);
  }
  protected nf(n: number): string {
    return this.i18n.format.number(n);
  }
  protected bytes(n: number): string {
    const b = byteSize(n);
    if (b.unit === 'MB')
      return this.t('engine.common.sizeMB', {
        size: this.i18n.format.number(b.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
      });
    return this.t(b.unit === 'KB' ? 'engine.common.sizeKB' : 'engine.common.sizeB', { size: this.nf(b.value) });
  }
  /** a moment (day and time); '—' for none */
  protected when(t: number | string | null | undefined): string {
    return t ? this.i18n.format.date(t, { ...WHEN_DAY, ...WHEN_TIME }) : '—';
  }
  protected day(t: number): string {
    return this.i18n.format.date(t, WHEN_DAY);
  }
  protected time(t: number): string {
    return this.i18n.format.time(t, WHEN_TIME);
  }
  /** an error's words */
  protected errText(e: unknown): string {
    return this.i18n.err(e);
  }
  /** A button's action: a failure is reported and told to the learner (⚠️ and its words), never a silent no-op or an
      unhandled rejection. */
  protected guard(where: string, fn: () => unknown): () => Promise<void> {
    return async () => {
      try {
        await fn();
      } catch (e) {
        this.E.report(e, where);
        this.E.toast('⚠️ ' + this.errText(e), 4000);
      }
    };
  }
}
