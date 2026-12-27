/**
 * #/inst/grad/transcripts — the office previews and issues transcripts of records (docs/adr/102, 103). The owner chose
 * Preview and sign (A: the document as it will print, its language and signer beside; Issue signs it) and asked for the
 * Batch for graduates (B: the programme's learners ready or not, ticked and issued at once) as another view, where
 * clicking one shows its preview.
 *
 * Review 2 S2-R2-03 / S1-R2-06: each transcript issued before shows whether it holds — valid, revoked (why) or replaced
 * (by which) — and a valid one is revoked from its row (A · From the credential: a reason, a note, and for "replaced" the
 * later one of the same programme that replaces it; cred.revoke_transcript). Issuing again for a learner who has a valid
 * one offers "Replaces the transcript of <date>", which revokes it as replaced by the new one.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CredPreviewTranscriptOutput } from '../../../contracts/generated/ops-sdk.ts';
import { TRANSCRIPT_LANGUAGES, type TranscriptLanguage } from '../../../contracts/graduation.ts';
import { REVOKE_REASONS, type RevokeReason } from '../../../contracts/credentials.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { saveFile } from '../../../ui/screens/inst/p5-kit.ts';
import { GradScreen, loadGradCatalogue, type Transcript } from './grad-kit.ts';

type Row = NonNullable<CredPreviewTranscriptOutput['batch']>[number];
type Issued = NonNullable<CredPreviewTranscriptOutput['issued']>[number];
interface Revoking {
  readonly id: string;
  readonly reason: RevokeReason;
  readonly note: string;
  readonly by: string;
}

export class GradTranscripts extends GradScreen {
  static override properties = { ...GradScreen.properties, dialog: { state: true } };
  /** the graduate whose preview is open over the batch */
  declare dialog: string | null;
  #cmd = new InstCommand(this);
  #programme = '';
  #person = '';
  #lang: TranscriptLanguage = 'en';
  #picked = new Set<string>();
  /** issuing replaces the learner's valid transcript of the programme (revoked as replaced by the new one) */
  #replaces = true;
  /** the transcript whose Revoke form is open, and the form */
  #revoking: Revoking | null = null;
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

  /** the learner's valid transcript of the programme shown, newest first (what issuing again replaces) */
  #valid(person: string): Issued | undefined {
    const pv = this.#preview;
    if (pv?.person !== person) return undefined;
    return pv.issued.filter(x => x.programmeId === this.#programme && !x.revokedAt).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))[0];
  }

  async #issue(ids: readonly string[], replaces?: Issued): Promise<void> {
    const c = this.ctx;
    if (!c || !ids.length) return;
    const input = { tenantId: c.tenant.id, programmeId: this.#programme, personIds: [...ids], language: this.#lang, onlyMet: true };
    const r = await this.#cmd.run('issue', input, key => c.ops.credIssueTranscript(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    c.toast(this.w('tr.issued', { n: r.transcripts.length }));
    if (r.skipped.length) this.#cmd.fail('issue', this.w('tr.skipped', { n: r.skipped.length }));
    const made = replaces ? r.transcripts.find(t => t.personId === replaces.personId) : undefined;
    if (replaces && made) await this.#revoke(replaces.id, 'replaced', '', made.id);
    this.#preview = null;
    await this.#data.reload();
  }

  async #revoke(id: string, reason: RevokeReason, note: string, by: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = {
      tenantId: c.tenant.id,
      transcriptId: id,
      reason,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(by ? { supersededBy: by } : {}),
    };
    const r = await this.#cmd.run('revoke', input, key => c.ops.credRevokeTranscript(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    c.toast(this.w('tr.revoked'));
    this.#revoking = null;
    this.#preview = null;
    this.requestUpdate();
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

  /** the transcripts issued to the learner: each with whether it holds, its PDF, and Revoke for a valid one */
  #issuedList(person: string): TemplateResult | typeof nothing {
    const list = this.#preview?.person === person ? [...this.#preview.issued].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)) : [];
    if (!list.length) return nothing;
    const day = (id: string | undefined): string => {
      const t = list.find(x => x.id === id);
      return t ? this.day(t.issuedAt) : '';
    };
    return html`<h3>${this.w('tr.issuedBefore')}</h3>
      <ul class="ia-list gt-issued">
        ${list.map(x => {
          const open = this.#revoking?.id === x.id;
          return html`<li class="ia-item" data-transcript=${x.id} data-state=${x.revokedAt ? 'revoked' : 'valid'}>
            <span class="ia-row p5-split">
              <span>${this.day(x.issuedAt)} · ${this.i18n.format.language(x.language)}</span>
              ${
                x.revokedAt
                  ? html`<span class="ia-pill p5-bad"
                      >${x.supersededBy ? this.w('tr.replaced') : this.t('inst.creds.status.revoked')}</span
                    >`
                  : html`<span class="ia-pill p5-ok">${this.t('inst.creds.status.valid')}</span>`
              }
            </span>
            ${
              x.revokedAt
                ? html`<span class="ia-muted"
                    >${
                      x.supersededBy
                        ? this.w('tr.replacedBy', { date: day(x.supersededBy) })
                        : this.w('tr.revokedWhy', {
                            date: this.day(x.revokedAt),
                            reason: this.t('inst.creds.reason.' + (x.revokeReason ?? 'other')),
                          })
                    }</span
                  >`
                : nothing
            }
            <span class="ia-actions">
              ${this.btn('gt-pdf', 'download', this.w('tr.pdf'), () => void this.#pdf(x.id, person))}
              ${
                x.revokedAt || open
                  ? nothing
                  : this.btn('gt-revoke', 'stop', this.t('inst.creds.revoke.open'), () => {
                      this.#revoking = { id: x.id, reason: 'issued_in_error', note: '', by: '' };
                      this.#cmd.clear();
                      this.requestUpdate();
                    })
              }
            </span>
            ${open ? this.#revokeForm(x, list) : nothing}
          </li>`;
        })}
      </ul>`;
  }

  /** Revoke, from the transcript's row: a reason, a note, and for "replaced" the later valid one that replaces it */
  #revokeForm(x: Issued, list: readonly Issued[]): TemplateResult {
    const f = this.#revoking;
    if (!f) return html``;
    const later = list.filter(y => y.id !== x.id && !y.revokedAt && y.programmeId === x.programmeId && y.issuedAt >= x.issuedAt);
    const set = (p: Partial<Revoking>): void => {
      if (this.#revoking) this.#revoking = { ...this.#revoking, ...p };
      this.requestUpdate();
    };
    return html`<div class="p5-form gt-revoke-form">
      <div class="ia-field">
        <label for="gt-reason">${this.t('inst.creds.revoke.reason')}</label>
        <select
          id="gt-reason"
          @change=${(e: Event) => {
            set({ reason: (e.target as HTMLSelectElement).value as RevokeReason });
          }}
        >
          ${REVOKE_REASONS.map(r => html`<option value=${r} ?selected=${r === f.reason}>${this.t('inst.creds.reason.' + r)}</option>`)}
        </select>
      </div>
      ${
        f.reason === 'replaced'
          ? html`<div class="ia-field">
              <label for="gt-by">${this.w('tr.replacedByLabel')}</label>
              <select
                id="gt-by"
                @change=${(e: Event) => {
                  set({ by: (e.target as HTMLSelectElement).value });
                }}
              >
                <option value="" ?selected=${!f.by}>${this.w('tr.replacedByNone')}</option>
                ${later.map(y => html`<option value=${y.id} ?selected=${y.id === f.by}>${this.w('tr.of', { date: this.day(y.issuedAt) })}</option>`)}
              </select>
            </div>`
          : nothing
      }
      <div class="ia-field">
        <label for="gt-note">${this.t('inst.creds.revoke.note')}</label>
        <textarea
          id="gt-note"
          rows="2"
          maxlength="500"
          .value=${f.note}
          @input=${(e: Event) => {
            if (this.#revoking) this.#revoking = { ...this.#revoking, note: (e.target as HTMLTextAreaElement).value };
          }}
        ></textarea>
      </div>
      <p class="ia-muted ia-row">${icon('bell')}<span>${this.t('inst.creds.revoke.told')}</span></p>
      <div class="ia-actions">
        ${this.btn(
          'gt-revoke-go p5-danger',
          'stop',
          this.t('inst.creds.revoke.go'),
          () => void this.#revoke(x.id, f.reason, f.note, f.reason === 'replaced' ? f.by : ''),
          {
            main: true,
            disabled: !!this.#cmd.busy,
          },
        )}
        ${this.btn('gt-revoke-cancel', 'close', this.t('inst.p5.cancel'), () => {
          this.#revoking = null;
          this.requestUpdate();
        })}
      </div>
      ${this.#cmd.failure('revoke')}
    </div>`;
  }

  #sign(batch: readonly Row[]): TemplateResult {
    const row = batch.find(r => r.personId === this.#person);
    const valid = this.#valid(this.#person);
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
        ${
          valid
            ? html`<label class="p5-chk gt-replaces"
                ><input
                  type="checkbox"
                  .checked=${this.#replaces}
                  @change=${(e: Event) => {
                    this.#replaces = (e.target as HTMLInputElement).checked;
                    this.requestUpdate();
                  }}
                /><span>${this.w('tr.replaces', { date: this.day(valid.issuedAt) })}</span></label
              >`
            : nothing
        }
        <div class="ia-actions">
          ${this.btn(
            'gt-issue',
            'check',
            this.w('tr.issue'),
            () => void this.#issue([this.#person], valid && this.#replaces ? valid : undefined),
            {
              main: true,
              disabled: !row?.met || !!this.#cmd.busy,
            },
          )}
          ${this.btn('gt-preview-pdf', 'download', this.w('tr.previewPdf'), () => void this.#pdf(null, this.#person), { disabled: !!this.#cmd.busy })}
        </div>
        ${this.#cmd.failure('issue', 'pdf')} ${this.#issuedList(this.#person)}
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
