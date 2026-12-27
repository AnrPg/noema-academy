/**
 * The holder's own credentials (docs/adr/104, 105, 103): one credential in the institution's space (#/inst/grades/
 * credentials/<id>, where the notification links) and every credential "in My learning, for life" (#/credentials, outside
 * any institution: grouped by issuer, kept after leaving). The owner chose In My learning, for life (C). Each credential:
 * Add to wallet (OID4VCI 1.0: a QR to scan with the wallet app, the link for a wallet on this phone, the code to type),
 * Share (its check address copied), the PDF. The person's transcripts of records sit beside them, each institution's under
 * its name (the owner's choice, docs/adr/102): the signed PDF and Share while it holds, its status once revoked.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CredPreviewTranscriptOutput, NoemaOpsClient } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad } from '../../../ui/screens/inst/kit.ts';
import { checkAddress, copyText, saveFile } from '../../../ui/screens/inst/p5-kit.ts';
import { CredScreen, type Credential, type Offer } from './cred-kit.ts';

/** one of the person's transcripts, with whose it is (mine) */
type MyTranscript = NonNullable<CredPreviewTranscriptOutput['issued']>[number];

/** a holder's screen: the wallet's offer per credential, the PDF, the shared link */
class HolderScreen extends CredScreen {
  protected cmd = new InstCommand(this);
  protected offers = new Map<string, Offer>();

  async addToWallet(ops: NoemaOpsClient, c: Credential): Promise<void> {
    const input = { tenantId: c.tenantId, credentialId: c.id, txCode: true };
    const r = await this.cmd.run('wallet', input, key => ops.credOfferToWallet(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    this.offers.set(c.id, r);
    this.requestUpdate();
    await this.updateComplete;
    this.querySelector<HTMLElement>(`[data-offer="${c.id}"] .cr-wallet-open`)?.focus();
  }

  /**
   * the credential's PDF: the holder's own through the path that needs no membership (mine: kept after leaving, review
   * 2 S2-R2-01), a guardian's of their learner's through the institution
   */
  async pdf(ops: NoemaOpsClient, c: Credential, me: string): Promise<void> {
    const input =
      c.personId === me ? { mine: true, credentialId: c.id, pdf: true } : { tenantId: c.tenantId, credentialId: c.id, pdf: true };
    const r = await this.cmd.run('pdf', c.id, () => ops.credVerifyCertificate(input), this.explain);
    const pdf = r?.credential?.pdf;
    if (pdf) saveFile(this.ownerDocument, pdf, `${c.id}.pdf`);
  }

  share(c: Credential, toast: (t: string) => void): void {
    const at = checkAddress(c.id);
    void copyText(at).then(ok => {
      toast(ok ? this.w('mine.copied') : at);
    });
  }

  /** the actions of one credential, in one row, and its offer under it once asked */
  actions(ops: NoemaOpsClient, c: Credential, toast: (t: string) => void, main: boolean, me: string): TemplateResult {
    const offer = this.offers.get(c.id);
    const valid = c.status === 'valid';
    return html`<span class="ia-actions">
        ${valid ? this.btn('cr-add-wallet', 'download', this.w('mine.wallet'), () => void this.addToWallet(ops, c), { main }) : nothing}
        ${
          valid
            ? html`<button
                type="button"
                class="ia-btn cr-share"
                aria-label=${this.w('mine.shareOf', { what: c.achievement.name })}
                @click=${() => {
                  this.share(c, toast);
                }}
              >
                ${icon('share')}<span>${this.w('mine.share')}</span>
              </button>`
            : nothing
        }
        ${
          c.formats.includes('pdf')
            ? html`<button
                type="button"
                class="ia-btn cr-mine-pdf"
                aria-label=${this.w('mine.pdfOf', { what: c.achievement.name })}
                @click=${() => void this.pdf(ops, c, me)}
              >
                ${icon('doc')}<span>${this.w('mine.pdf')}</span>
              </button>`
            : nothing
        }
      </span>
      ${offer ? html`<div data-offer=${c.id}>${this.offerBlock(offer)}</div>` : nothing}`;
  }
}

/** #/inst/grades/credentials/<id>: one of the holder's credentials, in the institution's space */
export class CredMine extends HolderScreen {
  #data = new InstLoad(this, ctx =>
    ctx.ops.credVerifyCertificate({ tenantId: ctx.tenant.id, credentialId: ctx.params['credentialId'] ?? '' }),
  );

  override render(): TemplateResult {
    const ctx = this.ctx;
    if (!ctx) return html``;
    return html`<section class="ia-page ia-p5 cr-mine">
      ${this.#data.render(this.i18n, r => {
        const c = r.credential;
        if (!c)
          return html`${this.failedHead()}
            <p class="ia-muted">${this.t('inst.state.notFound')}</p>`;
        return html`<div class="ia-head"><h1>${c.achievement.name}</h1></div>
          ${this.credCard(c)}
          ${
            c.revoked
              ? html`<p class="ia-err" role="status">
                  ${this.w('revoke.on', { date: this.day(c.revoked.at), reason: this.w('reason.' + c.revoked.reason) })}
                </p>`
              : nothing
          }
          ${
            c.achievement.outcomes?.length
              ? html`<ul class="p5-outs">
                  ${c.achievement.outcomes.map(o => html`<li>${o.code ? html`<b>${o.code}</b> ` : nothing}${o.text}</li>`)}
                </ul>`
              : nothing
          }
          ${this.actions(
            ctx.ops,
            c,
            t => {
              ctx.toast(t);
            },
            true,
            ctx.person,
          )}
          ${this.cmd.failure()}
          <p class="ia-muted ia-row">${icon('lock')}<a class="cr-all" href="#/credentials">${this.w('mine.all')}</a></p>`;
      })}
    </section>`;
  }
}

/** #/credentials: every credential of the person, from every institution, for life (My learning › Progress) */
export class CredWallet extends HolderScreen {
  static override properties = {
    ...HolderScreen.properties,
    ops: { attribute: false },
    signIn: { attribute: false },
    say: { attribute: false },
  };
  declare ops: NoemaOpsClient | null;
  declare signIn: (() => void) | null;
  /** a short message at the foot of the page (the frame's toast) */
  declare say: ((text: string) => void) | null;
  #list: { items: readonly Credential[] | null; transcripts: readonly MyTranscript[]; error?: unknown } | null = null;

  constructor() {
    super();
    this.ops = null;
    this.signIn = null;
    this.say = null;
  }

  async #load(ops: NoemaOpsClient): Promise<void> {
    this.#list = { items: null, transcripts: [] };
    this.requestUpdate();
    try {
      const [r, t] = await Promise.all([ops.credVerifyCertificate({ mine: true }), ops.credPreviewTranscript({ mine: true })]);
      this.#list = {
        items: [...(r.credentials ?? [])].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
        transcripts: [...(t.issued ?? [])].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
      };
    } catch (error) {
      this.#list = { items: null, transcripts: [], error };
    }
    this.requestUpdate();
  }

  override updated(): void {
    if (this.ops && !this.#list) void this.#load(this.ops);
  }

  #toast = (t: string): void => {
    this.say?.(t);
  };

  /** a transcript's signed PDF, made again (the same bytes as issued) through the path that needs no membership */
  async #transcriptPdf(ops: NoemaOpsClient, t: MyTranscript): Promise<void> {
    const r = await this.cmd.run('pdf', t.id, () => ops.credPreviewTranscript({ mine: true, transcriptId: t.id, pdf: true }), this.explain);
    const pdf = r?.transcript?.pdf;
    if (pdf) saveFile(this.ownerDocument, pdf, `${t.id}.pdf`);
  }

  /** one transcript: its programme, the day it was signed, its status; the PDF and Share while it holds */
  #transcript(ops: NoemaOpsClient, t: MyTranscript): TemplateResult {
    const what = this.w('wallet.transcript', { programme: t.programmeName ?? t.programmeId });
    return html`<li>
      <div class="ia-card p5-cred" data-transcript=${t.id}>
        <span class="p5-medal" aria-hidden="true">${icon('doc')}</span>
        <span class="p5-cred-body">
          <b>${what}</b>
          <span class="ia-muted">${this.w('wallet.signed', { date: this.day(t.issuedAt) })}</span>
          ${t.revokedAt ? this.status('revoked') : nothing}
        </span>
      </div>
      ${
        t.revokedAt
          ? nothing
          : html`<span class="ia-actions">
              <button
                type="button"
                class="ia-btn cr-share"
                aria-label=${this.w('mine.shareOf', { what })}
                @click=${() => {
                  const at = checkAddress(t.id);
                  void copyText(at).then(ok => {
                    this.#toast(ok ? this.w('mine.copied') : at);
                  });
                }}
              >
                ${icon('share')}<span>${this.w('mine.share')}</span>
              </button>
              <button
                type="button"
                class="ia-btn cr-mine-pdf"
                aria-label=${this.w('mine.pdfOf', { what })}
                @click=${() => void this.#transcriptPdf(ops, t)}
              >
                ${icon('doc')}<span>${this.w('mine.pdf')}</span>
              </button>
            </span>`
      }
    </li>`;
  }

  override render(): TemplateResult {
    const ops = this.ops;
    const l = this.#list;
    const head = html`<div class="ia-head"><h1>${this.w('wallet.pageTitle')}</h1></div>
      <p class="ia-muted">${this.w('wallet.lead')}</p>`;
    if (!ops)
      return html`<section class="ia-page ia-p5 cr-wallet">
        ${head}
        <p class="ia-muted">${this.w('wallet.signedOut')}</p>
        ${
          this.signIn
            ? this.btn('cr-signin', 'user', this.t('inst.state.signIn'), () => {
                this.signIn?.();
              })
            : nothing
        }
      </section>`;
    let body: TemplateResult;
    if (!l || (!l.items && !l.error)) body = html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`;
    else if (l.error)
      body = html`<p class="ia-err" role="alert">${this.explain(l.error)}</p>
        ${this.btn('cr-retry', 'regenerate', this.t('inst.state.retry'), () => void this.#load(ops))}`;
    else if (!l.items?.length && !l.transcripts.length) body = html`<p class="ia-muted">${this.w('wallet.none')}</p>`;
    else {
      const items = l.items ?? [];
      const issuers = [...new Set([...items.map(c => c.institution ?? ''), ...l.transcripts.map(t => t.institution ?? '')])];
      body = html`${issuers.map(
        i =>
          html`<h2 class="p5-h">${i || this.w('wallet.someIssuer')}</h2>
            <ul class="ia-list cr-wallet-list">
              ${l.transcripts.filter(t => (t.institution ?? '') === i).map(t => this.#transcript(ops, t))}
              ${items
                .filter(c => (c.institution ?? '') === i)
                .map(c => html`<li>${this.credCard(c, nothing)} ${this.actions(ops, c, this.#toast, false, c.personId)}</li>`)}
            </ul>`,
      )}
      ${this.cmd.failure()}`;
    }
    return html`<section class="ia-page ia-p5 cr-wallet">${head} ${body}</section>`;
  }
}
