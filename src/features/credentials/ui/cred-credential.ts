/**
 * #/inst/cred/credential/<id> — one credential, the office's (docs/adr/104, 103): its facts, its signature checked again,
 * its PDF, its public check; the owner chose Revoke from the credential (A): Revoke opens a short form — the reason, a note
 * for the staff — and the public page and wallets see it within five minutes; the holder is told.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { REVOKE_REASONS, type RevokeReason } from '../../../contracts/credentials.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { checkAddress, copyText, saveFile } from '../../../ui/screens/inst/p5-kit.ts';
import { CredScreen, type Credential } from './cred-kit.ts';

export class CredCredential extends CredScreen {
  static override properties = { ...CredScreen.properties, revoking: { state: true } };
  declare revoking: boolean;
  #cmd = new InstCommand(this);
  #reason: RevokeReason = 'issued_in_error';
  #note = '';
  #data = new InstLoad(this, ctx =>
    ctx.ops.credVerifyCertificate({ tenantId: ctx.tenant.id, credentialId: ctx.params['credentialId'] ?? '' }),
  );

  constructor() {
    super();
    this.revoking = false;
  }

  async #pdf(ctx: InstContext, c: Credential): Promise<void> {
    const r = await this.#cmd.run(
      'pdf',
      c.id,
      () => ctx.ops.credVerifyCertificate({ tenantId: ctx.tenant.id, credentialId: c.id, pdf: true }),
      this.explain,
    );
    const pdf = r?.credential?.pdf;
    if (pdf) saveFile(this.ownerDocument, pdf, `${c.id}.pdf`);
  }

  async #revoke(ctx: InstContext, c: Credential): Promise<void> {
    const input = {
      tenantId: ctx.tenant.id,
      credentialId: c.id,
      reason: this.#reason,
      ...(this.#note.trim() ? { note: this.#note.trim() } : {}),
    };
    const r = await this.#cmd.run('revoke', input, key => ctx.ops.credRevoke(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    ctx.toast(this.w('revoke.done', { time: this.i18n.format.date(r.visibleBy, { timeStyle: 'short' }) }));
    this.revoking = false;
    await this.#data.reload();
  }

  #facts(c: Credential): TemplateResult {
    const row = (k: string, v: string | TemplateResult) =>
      html`<div>
        <dt>${this.w(k)}</dt>
        <dd>${v}</dd>
      </div>`;
    return html`<dl class="p5-facts">
      ${row('facts.holder', c.holderName ?? this.t('inst.person.unnamed'))} ${row('facts.kind', this.micro('kind.' + c.kind))}
      ${row('facts.issued', this.day(c.issuedAt))} ${c.validUntil ? row('facts.until', this.day(c.validUntil)) : nothing}
      ${row('facts.formats', c.formats.map(f => this.w('format.' + f)).join(', '))}
      ${row(
        'facts.signature',
        html`${c.signatureValid ? this.w('facts.sigOk') : this.w('facts.sigBad')}${instTip(k => this.t(k), this.w('facts.sigTip'))}`,
      )}
      ${row('facts.code', html`<span class="p5-hash">${c.id}</span>`)}
    </dl>`;
  }

  #form(ctx: InstContext, c: Credential): TemplateResult {
    return html`<form
      class="ia-card p5-form cr-revoke-form"
      @submit=${(e: Event) => {
        e.preventDefault();
        void this.#revoke(ctx, c);
      }}
    >
      <div class="ia-field">
        <label for="cr-reason">${this.w('revoke.reason')}</label>
        <select
          id="cr-reason"
          @change=${(e: Event) => {
            this.#reason = (e.target as HTMLSelectElement).value as RevokeReason;
          }}
        >
          ${REVOKE_REASONS.map(r => html`<option value=${r} ?selected=${r === this.#reason}>${this.w('reason.' + r)}</option>`)}
        </select>
      </div>
      <div class="ia-field">
        <label for="cr-note">${this.w('revoke.note')}</label>
        <textarea
          id="cr-note"
          rows="2"
          maxlength="500"
          .value=${this.#note}
          @input=${(e: Event) => {
            this.#note = (e.target as HTMLTextAreaElement).value;
          }}
        ></textarea>
      </div>
      <p class="ia-muted ia-row">${icon('bell')}<span>${this.w('revoke.told')}</span>${instTip(k => this.t(k), this.w('revoke.tip'))}</p>
      <div class="ia-actions">
        <button type="submit" class="ia-btn p5-main p5-danger cr-revoke-go">${icon('stop')}<span>${this.w('revoke.go')}</span></button>
        ${this.btn('cr-revoke-cancel', 'close', this.t('inst.p5.cancel'), () => {
          this.revoking = false;
        })}
      </div>
      ${this.#cmd.failure()}
    </form>`;
  }

  override render(): TemplateResult {
    const ctx = this.ctx;
    if (!ctx) return html``;
    return html`<section class="ia-page ia-p5 cr-credential">
      ${this.#data.render(this.i18n, r => {
        const c = r.credential;
        if (!c)
          return html`${this.failedHead()}
            <p class="ia-muted">${this.t('inst.state.notFound')}</p>`;
        return html`<div class="ia-head">
            <h1>${c.achievement.name}</h1>
            ${this.status(c.status)}
          </div>
          ${
            c.revoked
              ? html`<div class="p5-verdict p5-bad" role="status">
                  <b>${icon('stop')}${this.w('status.revoked')}</b>
                  <span
                    >${this.w('revoke.on', { date: this.day(c.revoked.at), reason: this.w('reason.' + c.revoked.reason) })}${
                      c.revoked.note ? ` · ${c.revoked.note}` : ''
                    }</span
                  >
                </div>`
              : nothing
          }
          ${this.credCard(c)} ${this.#facts(c)}
          <div class="ia-actions">
            ${this.btn('cr-pdf', 'download', this.w('cred.pdf'), () => void this.#pdf(ctx, c))}
            ${this.btn('cr-copy', 'copy', this.w('cred.copyCheck'), () => {
              void copyText(checkAddress(c.id)).then(ok => {
                ctx.toast(ok ? this.w('cred.copied') : checkAddress(c.id));
              });
            })}
            ${
              c.status === 'revoked' || this.revoking
                ? nothing
                : this.btn('cr-revoke', 'stop', this.w('revoke.open'), () => {
                    this.revoking = true;
                  })
            }
          </div>
          ${this.revoking ? this.#form(ctx, c) : this.#cmd.failure()}`;
      })}
    </section>`;
  }
}
