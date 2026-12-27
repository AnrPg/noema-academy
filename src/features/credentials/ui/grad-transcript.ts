/**
 * #/inst/grad/transcript — the learner's transcript (docs/adr/102, 103). The owner chose The document (A): the transcript as
 * it prints; download the signed PDF (or, before one was issued, a copy marked as a preview), share the address where
 * anyone checks it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { checkAddress, copyText, saveFile } from '../../../ui/screens/inst/p5-kit.ts';
import { GradScreen } from './grad-kit.ts';

export class GradTranscript extends GradScreen {
  #cmd = new InstCommand(this);
  #data = new InstLoad(this, ctx => ctx.ops.credPreviewTranscript({ tenantId: ctx.tenant.id, language: this.#lang() }));

  #lang(): 'en' | 'el' | 'ru' | 'de' | 'fr' {
    const l = this.i18n.locale().split('-')[0] ?? 'en';
    return l === 'el' || l === 'ru' || l === 'de' || l === 'fr' ? l : 'en';
  }

  async #pdf(transcriptId: string | undefined): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const r = await this.#cmd.run(
      'pdf',
      transcriptId ?? '',
      () =>
        c.ops.credPreviewTranscript({
          tenantId: c.tenant.id,
          ...(transcriptId ? { transcriptId } : { language: this.#lang() }),
          pdf: true,
        }),
      this.explain,
    );
    const pdf = r?.transcript?.pdf;
    if (pdf) saveFile(this.ownerDocument, pdf, `${transcriptId ?? 'transcript-preview'}.pdf`);
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-p5 gr-transcript">
      <div class="ia-head"><h1>${this.w('transcript.title')}</h1></div>
      ${this.#data.render(this.i18n, r => {
        const last = [...(r.issued ?? [])].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))[0];
        return html`${r.transcript ? this.transcriptDoc(r.transcript) : html`<p class="ia-muted">${this.w('mine.none')}</p>`}
          <div class="ia-actions">
            ${
              last
                ? html`${this.btn('gm-pdf', 'download', this.w('mine.pdf'), () => void this.#pdf(last.id), { main: true })}
                  ${this.btn('gm-share', 'share', this.w('mine.share'), () => {
                    void copyText(checkAddress(last.id)).then(ok => {
                      c.toast(ok ? this.w('mine.copied') : checkAddress(last.id));
                    });
                  })}`
                : html`${this.btn('gm-copy', 'download', this.w('mine.copy'), () => void this.#pdf(undefined))}${instTip(k => this.t(k), this.w('mine.copyTip'))}`
            }
          </div>
          ${this.#cmd.failure()}
          ${last ? html`<p class="ia-muted">${this.w('mine.signed', { date: this.day(last.issuedAt) })}</p>` : nothing}`;
      })}
    </section>`;
  }
}
