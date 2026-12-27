/**
 * #/check/<code> — the public check of a certificate, a credential or a transcript, for anyone, signed in or not
 * (cred.public_verify, anonymous; docs/adr/104, 103). The owner chose The answer first (A: one big answer — valid, revoked
 * with when and why, expired, not found, not genuine — and four facts, only the holder's initials) and asked for Check any
 * credential (C) too: by its code, or by its file (the PDF, or the credential's JSON or VC-JWT), with a name to compare.
 * The page follows the reader's language; the credential's own text stays in the language it was issued in.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CredPublicVerifyInput, CredPublicVerifyOutput, NoemaOpsClient } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instTip } from '../../../ui/screens/inst/kit.ts';
import { fileBase64 } from '../../../ui/screens/inst/p5-kit.ts';
import { CredScreen } from './cred-kit.ts';

type Answer = CredPublicVerifyOutput;

export class CredCheck extends CredScreen {
  static override properties = {
    ...CredScreen.properties,
    ops: { attribute: false },
    code: { attribute: false },
    answer: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  declare ops: NoemaOpsClient | null;
  /** the code in the address (the QR), '' for the page that checks any credential */
  declare code: string;
  declare answer: Answer | null;
  declare busy: boolean;
  declare error: string;
  #asked = '';
  #name = '';
  #file: File | null = null;

  constructor() {
    super();
    this.ops = null;
    this.code = '';
    this.answer = null;
    this.busy = false;
    this.error = '';
  }

  async #check(input: CredPublicVerifyInput): Promise<void> {
    const ops = this.ops;
    if (!ops) {
      this.error = this.t('inst.state.noApi');
      return;
    }
    this.busy = true;
    this.error = '';
    try {
      this.answer = await ops.credPublicVerify(input);
      await this.updateComplete;
      this.querySelector<HTMLElement>('.p5-verdict')?.focus();
    } catch (e) {
      this.answer = null;
      this.error = this.explain(e);
    }
    this.busy = false;
  }

  override updated(): void {
    if (this.code && this.ops && this.#asked !== this.code) {
      this.#asked = this.code;
      this.view = 'answer'; // the answer first, whatever view this device kept
      void this.#check({ code: this.code });
    }
  }

  async #submit(e: Event): Promise<void> {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const code = (form.querySelector<HTMLInputElement>('#ck-code')?.value ?? '').trim();
    const name = this.#name.trim();
    const f = this.#file;
    if (f) {
      if (f.size > 2_000_000) {
        this.error = this.w('check.tooBig');
        return;
      }
      const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
      const body = isPdf ? { pdf: await fileBase64(f) } : { credential: await f.text() };
      await this.#check({ ...body, ...(name ? { name } : {}) });
      return;
    }
    const pasted = code.startsWith('{') || code.split('.').length === 3;
    if (!code) {
      this.error = this.w('check.needSomething');
      return;
    }
    await this.#check({ ...(pasted ? { credential: code } : { code: code.replace(/^.*#\/check\//, '') }), ...(name ? { name } : {}) });
  }

  #verdict(a: Answer): TemplateResult {
    const tone = a.status === 'valid' ? 'p5-ok' : a.status === 'expired' || a.status === 'not_found' ? 'p5-warn' : 'p5-bad';
    const sub =
      a.status === 'valid'
        ? this.w('check.validSub', { issuer: a.issuer ?? '' })
        : a.status === 'revoked'
          ? this.w('check.revokedSub', {
              date: a.revokedOn ? this.day(a.revokedOn) : '',
              reason: this.w('reason.' + (a.revokeReason ?? 'other')),
            })
          : a.status === 'expired'
            ? this.w('check.expiredSub', { date: a.validUntil ? this.day(a.validUntil) : '' })
            : this.w('check.' + a.status + 'Sub');
    // a transcript replaced by a later one leads to it (review 2 S2-R2-10, S1-R2-06)
    const next = a.status === 'revoked' && a.supersededBy ? a.supersededBy : '';
    return html`<div class="p5-verdict ${tone} ck-verdict" data-status=${a.status} role="status" tabindex="-1">
        <b>${icon(a.status === 'valid' ? 'check' : 'alert')}${this.w('check.status.' + a.status)}</b>
        <span>${sub}</span>
        ${next ? html`<span>${this.w('check.replacedSub')}</span>` : nothing}
      </div>
      ${
        next
          ? html`<p class="ia-row ck-replaced">
              ${icon('forward')}<a href=${'#/check/' + encodeURIComponent(next)}>${this.w('check.replacement')}</a>
            </p>`
          : nothing
      }`;
  }

  #facts(a: Answer): TemplateResult | typeof nothing {
    if (a.status === 'not_found') return nothing;
    const row = (k: string, v: string | undefined | TemplateResult) =>
      v
        ? html`<div>
            <dt>${this.w(k)}</dt>
            <dd>${v}</dd>
          </div>`
        : nothing;
    return html`<dl class="p5-facts ck-facts">
      ${row('check.holder', a.holderInitials)} ${row('check.what', a.title)} ${row('check.issued', a.issuedOn ? this.day(a.issuedOn) : '')}
      ${row('check.issuer', a.issuer)} ${row('check.until', a.validUntil ? this.day(a.validUntil) : '')}
      ${
        a.nameMatches === undefined
          ? nothing
          : row(
              'check.name',
              html`<span class="ia-pill ${a.nameMatches ? 'p5-ok' : 'p5-bad'}"
                >${this.w(a.nameMatches ? 'check.nameYes' : 'check.nameNo')}</span
              >`,
            )
      }
      ${a.matchesIssued === undefined ? nothing : row('check.file', this.w(a.matchesIssued ? 'check.fileSame' : 'check.fileChanged'))}
    </dl>`;
  }

  #answer(a: Answer): TemplateResult {
    return html`${this.#verdict(a)} ${this.#facts(a)}
      <p class="ia-muted ia-row ck-when">
        <span>${this.w('check.checkedAt', { time: this.i18n.format.date(a.checkedAt, { dateStyle: 'medium', timeStyle: 'short' }) })}</span
        >${instTip(k => this.t(k), this.w('check.whenTip'))}
      </p>`;
  }

  #form(): TemplateResult {
    return html`<form class="p5-form ck-form" @submit=${(e: Event) => void this.#submit(e)}>
      <div class="ia-field">
        <label for="ck-code">${this.w('check.code')}</label>
        <input id="ck-code" autocomplete="off" spellcheck="false" .value=${this.code} />
      </div>
      <div class="ia-field">
        <label for="ck-file">${this.w('check.fileLabel')} ${instTip(k => this.t(k), this.w('check.fileTip'))}</label>
        <input
          id="ck-file"
          type="file"
          accept="application/pdf,.pdf,application/json,.json,.jwt,text/plain"
          @change=${(e: Event) => {
            this.#file = (e.target as HTMLInputElement).files?.[0] ?? null;
          }}
        />
      </div>
      <div class="ia-field">
        <label for="ck-name">${this.w('check.nameLabel')} ${instTip(k => this.t(k), this.w('check.nameTip'))}</label>
        <input
          id="ck-name"
          autocomplete="off"
          @input=${(e: Event) => {
            this.#name = (e.target as HTMLInputElement).value;
          }}
        />
      </div>
      <div class="ia-actions">
        <button type="submit" class="ia-btn p5-main ck-go" ?disabled=${this.busy}>
          ${icon('check')}<span>${this.w('check.go')}</span>
        </button>
      </div>
    </form>`;
  }

  override render(): TemplateResult {
    const a = this.answer;
    const views = this.code
      ? this.views('check', [
          { key: 'answer', label: this.w('view.answer'), icon: 'check' },
          { key: 'any', label: this.w('view.any'), icon: 'search' },
        ])
      : nothing;
    const any = !this.code || this.view === 'any';
    return html`<section class="ia-page ia-p5 cr-check">
      <div class="ia-head"><h1>${this.w(any ? 'check.anyTitle' : 'check.title')}</h1></div>
      ${views} ${any ? this.#form() : nothing}
      ${this.busy && !a ? html`<p class="ia-muted" role="status">${this.w('check.checking')}</p>` : nothing}
      ${this.error ? html`<p class="ia-err" role="alert">${this.error}</p>` : nothing} ${a ? this.#answer(a) : nothing}
    </section>`;
  }
}
