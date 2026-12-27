/**
 * #/inst/grad/transcript — the learner's transcript (docs/adr/102, 103). The owner chose The document (A): the transcript as
 * it prints; download the signed PDF (or, before one was issued, a copy marked as a preview), share the address where
 * anyone checks it.
 *
 * Review 2 S2-R2-04: everything on the page is of the programme shown — a learner in two picks which (?programme=) — and
 * the PDF and the link are of its newest transcript still valid; a revoked one is never offered, and is listed as such
 * with its reason and, when replaced, the one that replaces it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CredPreviewTranscriptOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { checkAddress, copyText, saveFile } from '../../../ui/screens/inst/p5-kit.ts';
import { GradScreen, loadGradCatalogue } from './grad-kit.ts';

type Issued = NonNullable<CredPreviewTranscriptOutput['issued']>[number];

export class GradTranscript extends GradScreen {
  #cmd = new InstCommand(this);
  #data = new InstLoad(this, async ctx => {
    const [cat, audit] = await Promise.all([loadGradCatalogue(ctx), ctx.ops.credCheckProgress({ tenantId: ctx.tenant.id })]);
    const mine = audit.audits.map(a => a.programmeId);
    const want = typeof ctx.query['programme'] === 'string' ? ctx.query['programme'] : '';
    const programmeId = mine.includes(want) ? want : (mine[0] ?? '');
    const r = await ctx.ops.credPreviewTranscript({
      tenantId: ctx.tenant.id,
      ...(programmeId ? { programmeId } : {}),
      language: this.#lang(),
    });
    const issued = (r.issued ?? []).filter(x => x.programmeId === programmeId).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
    return { cat, mine, programmeId, transcript: r.transcript, issued };
  });

  #lang(): 'en' | 'el' | 'ru' | 'de' | 'fr' {
    const l = this.i18n.locale().split('-')[0] ?? 'en';
    return l === 'el' || l === 'ru' || l === 'de' || l === 'fr' ? l : 'en';
  }

  async #pdf(transcriptId: string | undefined, programmeId: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const r = await this.#cmd.run(
      'pdf',
      transcriptId ?? programmeId,
      () =>
        c.ops.credPreviewTranscript({
          tenantId: c.tenant.id,
          ...(transcriptId ? { transcriptId } : { language: this.#lang(), ...(programmeId ? { programmeId } : {}) }),
          pdf: true,
        }),
      this.explain,
    );
    const pdf = r?.transcript?.pdf;
    if (pdf) saveFile(this.ownerDocument, pdf, `${transcriptId ?? 'transcript-preview'}.pdf`);
  }

  /** the transcripts of this programme that no longer hold: when, why, and the one that replaces it */
  #revoked(list: readonly Issued[]): TemplateResult | typeof nothing {
    const gone = list.filter(x => x.revokedAt);
    if (!gone.length) return nothing;
    const day = (id: string | undefined): string => {
      const t = list.find(x => x.id === id);
      return t ? this.day(t.issuedAt) : '';
    };
    return html`<h2 class="p5-h">${this.w('mine.revokedTitle')}</h2>
      <ul class="ia-list gm-revoked">
        ${gone.map(
          x =>
            html`<li class="ia-item" data-transcript=${x.id}>
              <span class="ia-row p5-split"
                ><b>${this.w('mine.of', { date: this.day(x.issuedAt) })}</b
                ><span class="ia-pill p5-bad">${this.t('inst.creds.status.revoked')}</span></span
              >
              <span class="ia-muted"
                >${
                  x.supersededBy
                    ? this.w('mine.replacedBy', { date: day(x.supersededBy) })
                    : this.w('mine.revokedOn', {
                        date: this.day(x.revokedAt ?? x.issuedAt),
                        reason: this.t('inst.creds.reason.' + (x.revokeReason ?? 'other')),
                      })
                }</span
              >
            </li>`,
        )}
      </ul>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-p5 gr-transcript">
      <div class="ia-head"><h1>${this.w('transcript.title')}</h1></div>
      ${this.#data.render(this.i18n, ({ cat, mine, programmeId, transcript, issued }) => {
        const last = issued.find(x => !x.revokedAt);
        const lastRevoked = !last && issued[0]?.revokedAt ? issued[0] : undefined;
        return html`${
            mine.length > 1
              ? html`<div class="ia-field">
                  <label for="gm-prog">${this.w('rules.programme')}</label>
                  <select
                    id="gm-prog"
                    @change=${(e: Event) => {
                      c.go(c.href('grad.transcript', {}, { programme: (e.target as HTMLSelectElement).value }));
                    }}
                  >
                    ${mine.map(id => html`<option value=${id} ?selected=${id === programmeId}>${this.programmeName(cat, id)}</option>`)}
                  </select>
                </div>`
              : nothing
          }
          ${transcript ? this.transcriptDoc(transcript) : html`<p class="ia-muted">${this.w('mine.none')}</p>`}
          ${
            lastRevoked
              ? html`<p class="ia-err gm-was" role="status">
                  ${this.w('mine.lastRevoked', {
                    date: this.day(lastRevoked.issuedAt),
                    reason: this.t('inst.creds.reason.' + (lastRevoked.revokeReason ?? 'other')),
                  })}
                </p>`
              : nothing
          }
          <div class="ia-actions">
            ${
              last
                ? html`${this.btn('gm-pdf', 'download', this.w('mine.pdf'), () => void this.#pdf(last.id, programmeId), { main: true })}
                  ${this.btn('gm-share', 'share', this.w('mine.share'), () => {
                    void copyText(checkAddress(last.id)).then(ok => {
                      c.toast(ok ? this.w('mine.copied') : checkAddress(last.id));
                    });
                  })}`
                : html`${this.btn('gm-copy', 'download', this.w('mine.copy'), () => void this.#pdf(undefined, programmeId))}${instTip(
                    k => this.t(k),
                    this.w('mine.copyTip'),
                  )}`
            }
          </div>
          ${this.#cmd.failure()}
          ${last ? html`<p class="ia-muted gm-signed" data-transcript=${last.id}>${this.w('mine.signed', { date: this.day(last.issuedAt) })}</p>` : nothing}
          ${this.#revoked(issued)}`;
      })}
    </section>`;
  }
}
