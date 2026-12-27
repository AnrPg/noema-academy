/**
 * #/inst/grad/transcripts — the office previews and issues transcripts of records (docs/adr/102, 103). The owner chose
 * Preview and sign (A: the document as it will print, its language and signer beside; Issue signs it) and asked for the
 * Batch for graduates (B: the programme's learners ready or not, ticked and issued at once) as another view, where
 * clicking one shows its preview.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CredPreviewTranscriptOutput } from '../../../contracts/generated/ops-sdk.ts';
import { TRANSCRIPT_LANGUAGES, type TranscriptLanguage } from '../../../contracts/graduation.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { saveFile } from '../../../ui/screens/inst/p5-kit.ts';
import { GradScreen, loadGradCatalogue, type Transcript } from './grad-kit.ts';

type Row = NonNullable<CredPreviewTranscriptOutput['batch']>[number];
type Issued = NonNullable<CredPreviewTranscriptOutput['issued']>[number];

export class GradTranscripts extends GradScreen {
  static override properties = { ...GradScreen.properties, dialog: { state: true } };
  /** the graduate whose preview is open over the batch */
  declare dialog: string | null;
  #cmd = new InstCommand(this);
  #programme = '';
  #person = '';
  #lang: TranscriptLanguage = 'en';
  #picked = new Set<string>();
  #preview: { person: string; lang: string; t: Transcript | null; issued: readonly Issued[]; error?: unknown } | null = null;
  #data = new InstLoad(this, async ctx => {
    const cat = await loadGradCatalogue(ctx);
    const p = cat.programmes.find(x => x.id === this.#programme) ?? cat.programmes[0];
    this.#programme = p?.id ?? '';
    const batch = p ? ((await ctx.ops.credPreviewTranscript({ tenantId: ctx.tenant.id, programmeId: p.id, batch: true })).batch ?? []) : [];
    if (!batch.some(r => r.personId === this.#person)) this.#person = batch.find(r => r.met)?.personId ?? batch[0]?.personId ?? '';
    this.#picked = new Set(batch.filter(r => r.met).map(r => r.personId));
    this.#preview = null;
    await ctx.people.load(batch.map(r => r.personId));
    return { cat, p, batch };
  });

  constructor() {
    super();
    this.dialog = null;
  }

  #name(r: Row): string {
    return r.name ?? this.ctx?.people.name(r.personId) ?? this.t('inst.person.unnamed');
  }

  async #load(person: string): Promise<void> {
    const c = this.ctx;
    if (!c || !person) return;
    const lang = this.#lang;
    this.#preview = { person, lang, t: null, issued: [] };
    this.requestUpdate();
    try {
      const r = await c.ops.credPreviewTranscript({
        tenantId: c.tenant.id,
        personId: person,
        programmeId: this.#programme,
        language: lang,
      });
      if (this.#preview.person === person) this.#preview = { person, lang, t: r.transcript ?? null, issued: r.issued ?? [] };
    } catch (error) {
      this.#preview = { person, lang, t: null, issued: [], error };
    }
    this.requestUpdate();
  }

  override updated(): void {
    const want = this.view === 'batch' ? this.dialog : this.#person;
    if (this.#data.value && want && (this.#preview?.person !== want || this.#preview.lang !== this.#lang)) void this.#load(want);
  }

  async #issue(ids: readonly string[]): Promise<void> {
    const c = this.ctx;
    if (!c || !ids.length) return;
    const input = { tenantId: c.tenant.id, programmeId: this.#programme, personIds: [...ids], language: this.#lang, onlyMet: true };
    const r = await this.#cmd.run('issue', input, key => c.ops.credIssueTranscript(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    c.toast(this.w('tr.issued', { n: r.transcripts.length }));
    if (r.skipped.length) this.#cmd.fail('issue', this.w('tr.skipped', { n: r.skipped.length }));
    this.#preview = null;
    await this.#data.reload();
  }

  async #pdf(transcriptId: string | null, person: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const r = await this.#cmd.run(
      'pdf',
      [transcriptId, person],
      () =>
        c.ops.credPreviewTranscript({
          tenantId: c.tenant.id,
          ...(transcriptId ? { transcriptId } : { personId: person, programmeId: this.#programme, language: this.#lang }),
          pdf: true,
        }),
      this.explain,
    );
    const pdf = r?.transcript?.pdf;
    if (pdf) saveFile(this.ownerDocument, pdf, `${transcriptId ?? 'transcript-preview'}.pdf`);
  }

  #langSelect(id: string): TemplateResult {
    return html`<div class="ia-field">
      <label for=${id}>${this.w('tr.language')}</label>
      <select
        id=${id}
        @change=${(e: Event) => {
          this.#lang = (e.target as HTMLSelectElement).value as TranscriptLanguage;
          this.requestUpdate();
        }}
      >
        ${TRANSCRIPT_LANGUAGES.map(l => html`<option value=${l} ?selected=${l === this.#lang}>${this.i18n.format.language(l)}</option>`)}
      </select>
    </div>`;
  }

  #doc(): TemplateResult | typeof nothing {
    const pv = this.#preview;
    if (!pv || (!pv.t && !pv.error)) return html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`;
    if (pv.error) return html`<p class="ia-err" role="alert">${this.explain(pv.error)}</p>`;
    return pv.t ? this.transcriptDoc(pv.t) : nothing;
  }

  #issuedList(person: string): TemplateResult | typeof nothing {
    const list = this.#preview?.person === person ? this.#preview.issued : [];
    if (!list.length) return nothing;
    return html`<h3>${this.w('tr.issuedBefore')}</h3>
      <ul class="ia-list gt-issued">
        ${list.map(
          x =>
            html`<li class="ia-item ia-row p5-split">
              <span>${this.day(x.issuedAt)} · ${this.i18n.format.language(x.language)}</span>
              ${this.btn('gt-pdf', 'download', this.w('tr.pdf'), () => void this.#pdf(x.id, person))}
            </li>`,
        )}
      </ul>`;
  }

  #sign(batch: readonly Row[]): TemplateResult {
    const row = batch.find(r => r.personId === this.#person);
    return html`<div class="p5-two gt-sign">
      <div>${this.#doc()}</div>
      <div class="ia-card p5-form">
        <div class="ia-field">
          <label for="gt-person">${this.w('tr.learner')}</label>
          <select
            id="gt-person"
            @change=${(e: Event) => {
              this.#person = (e.target as HTMLSelectElement).value;
              this.#cmd.clear();
              this.requestUpdate();
            }}
          >
            ${batch.map(r => html`<option value=${r.personId} ?selected=${r.personId === this.#person}>${this.#name(r)}${r.met ? '' : ' · ' + this.w('tr.notReady')}</option>`)}
          </select>
        </div>
        ${this.#langSelect('gt-lang')}
        <p class="ia-row ia-muted">${icon('lock')}<span>${this.w('tr.signer')}</span>${instTip(k => this.t(k), this.w('tr.signerTip'))}</p>
        ${row && !row.met ? html`<p class="ia-muted">${this.w('tr.notMet', { n: this.num(row.ectsLeft ?? 0) })}</p>` : nothing}
        <div class="ia-actions">
          ${this.btn('gt-issue', 'check', this.w('tr.issue'), () => void this.#issue([this.#person]), { main: true, disabled: !row?.met || !!this.#cmd.busy })}
          ${this.btn('gt-preview-pdf', 'download', this.w('tr.previewPdf'), () => void this.#pdf(null, this.#person), { disabled: !!this.#cmd.busy })}
        </div>
        ${this.#cmd.failure()} ${this.#issuedList(this.#person)}
      </div>
    </div>`;
  }

  #batch(batch: readonly Row[]): TemplateResult {
    const ready = batch.filter(r => r.met);
    const n = ready.filter(r => this.#picked.has(r.personId)).length;
    const open = batch.find(r => r.personId === this.dialog);
    return html`<p class="ia-muted">${this.w('tr.readyCount', { n: ready.length, of: batch.length })}</p>
      <ul class="ia-list gt-batch">
        ${batch.map(
          r =>
            html`<li class="ia-item ia-row p5-split" data-person=${r.personId}>
              <span class="ia-row">
                <input
                  type="checkbox"
                  id=${'gt-c-' + r.personId}
                  aria-label=${this.w('tr.pick', { name: this.#name(r) })}
                  ?disabled=${!r.met}
                  .checked=${this.#picked.has(r.personId)}
                  @change=${(e: Event) => {
                    if ((e.target as HTMLInputElement).checked) this.#picked.add(r.personId);
                    else this.#picked.delete(r.personId);
                    this.requestUpdate();
                  }}
                />
                <button
                  type="button"
                  class="ia-btn gt-open"
                  @click=${() => {
                    this.dialog = r.personId;
                  }}
                >
                  ${this.#name(r)}
                </button>
              </span>
              <span class="ia-pill ${r.met ? 'p5-ok' : 'p5-warn'}"
                >${r.met ? this.w('tr.ready') : r.unavailable ? this.w('audit.' + r.unavailable) : this.w('tr.missing', { n: this.num(r.ectsLeft ?? 0) })}</span
              >
              ${r.lastIssued ? html`<span class="ia-muted">${this.w('tr.last', { date: this.day(r.lastIssued) })}</span>` : nothing}
            </li>`,
        )}
      </ul>
      ${this.#langSelect('gt-blang')}
      <div class="ia-actions">
        ${this.btn('gt-issue-all', 'check', this.w('tr.issueN', { n }), () => void this.#issue(ready.filter(r => this.#picked.has(r.personId)).map(r => r.personId)), { main: true, disabled: !n || !!this.#cmd.busy })}
      </div>
      ${this.#cmd.failure()}
      ${
        open
          ? html`<noema-dialog
              open
              wide
              class="ia-p5 gt-dialog"
              heading=${this.#name(open)}
              @noema-close=${() => {
                this.dialog = null;
              }}
            >
              <div class="ia-p5 p5-form">${this.#doc()} ${this.#issuedList(open.personId)}</div>
            </noema-dialog>`
          : nothing
      }`;
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-p5 gr-transcripts">
      <div class="ia-head"><h1>${this.w('transcripts.title')}</h1></div>
      ${this.#data.render(
        this.i18n,
        ({ cat, p, batch }) =>
          html`<div class="ia-field">
              <label for="gt-prog">${this.w('rules.programme')}</label>
              <select
                id="gt-prog"
                @change=${(e: Event) => {
                  this.#programme = (e.target as HTMLSelectElement).value;
                  void this.#data.reload();
                }}
              >
                ${cat.programmes.map(x => html`<option value=${x.id} ?selected=${x.id === p?.id}>${x.code} · ${x.name}</option>`)}
              </select>
            </div>
            ${this.views('grad.transcripts', [
              { key: 'sign', label: this.w('view.sign'), icon: 'doc' },
              { key: 'batch', label: this.w('view.batch'), icon: 'people' },
            ])}
            <div class="gt-view" data-view=${this.view}>
              ${batch.length ? (this.view === 'batch' ? this.#batch(batch) : this.#sign(batch)) : html`<p class="ia-muted">${this.w('tr.noLearners')}</p>`}
            </div>`,
        { when: v => !v.cat.programmes.length, text: this.w('rules.noProgrammes') },
      )}
    </section>`;
  }
}
