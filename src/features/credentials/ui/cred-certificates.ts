/**
 * #/inst/cred/certificates — issuing certificates: the PDF with its QR code and the signed digital credential (docs/adr/104,
 * 105, 103). The owner chose Preview, then issue (A: the certificate as it prints for one learner; Issue signs it and sends
 * it) and asked for all three: Template and batch (B: what it is for and the learners, issued at once; who does not
 * qualify is skipped with the reason) and PDF and digital together (C: one learner, the formats ticked, and the offer to
 * their wallet made at once).
 *
 * The learner is found by name, a page at a time (review 2 S2-R2-09): one for A and C; for B, the learners found are added
 * to the batch one by one, or, for a micro-credential, everyone who meets it at once (its candidates, every page).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CredIssueCertificateInput } from '../../../contracts/generated/ops-sdk.ts';
import { TRANSCRIPT_LANGUAGES, type TranscriptLanguage } from '../../../contracts/graduation.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { saveFile } from '../../../ui/screens/inst/p5-kit.ts';
import {
  candidatePages,
  CredScreen,
  LearnerFinder,
  loadCredCatalogue,
  type Achievement,
  type CredCatalogue,
  type Credential,
  type Micro,
  type Offer,
} from './cred-kit.ts';

type Kind = 'course' | 'programme' | 'micro' | 'named';
/** pages of candidates read for a batch's Ready (100 learners a page) */
const READY_PAGES = 100;
type Format = 'pdf' | 'ob3' | 'edc';
interface For {
  kind: Kind;
  id: string;
  name: string;
  criteria: string;
}
interface Preview {
  readonly key: string;
  readonly pdf?: string;
  readonly holder?: string;
  readonly achievement?: Achievement;
  readonly error?: unknown;
}

export class CredCertificates extends CredScreen {
  #cmd = new InstCommand(this);
  #for: For = { kind: 'course', id: '', name: '', criteria: '' };
  #person = '';
  #lang: TranscriptLanguage = 'en';
  #picked = new Set<string>();
  #finder = new LearnerFinder(this);
  #batchFinder = new LearnerFinder(this);
  #formats = new Set<Format>(['pdf', 'ob3']);
  #wallet = true;
  #preview: Preview | null = null;
  #done: { credential: Credential; offer?: Offer } | null = null;
  /** the learners who meet a micro-credential (the batch's Ready), for the one they were read for */
  #ready = new Set<string>();
  #readyFor = '';
  #data = new InstLoad(this, async ctx => {
    const [cat, micros] = await Promise.all([
      loadCredCatalogue(ctx, this.t('inst.person.unnamed')),
      ctx.ops.credListMicro({ tenantId: ctx.tenant.id, status: 'active' }),
    ]);
    const l = this.i18n.locale().split('-')[0] ?? 'en';
    this.#lang = (TRANSCRIPT_LANGUAGES as readonly string[]).includes(l) ? (l as TranscriptLanguage) : 'en';
    const q = ctx.query;
    const want = typeof q['for'] === 'string' ? q['for'] : '';
    const [k, id] = want.split(':');
    if ((k === 'course' || k === 'programme' || k === 'micro') && id) this.#for = { ...this.#for, kind: k, id };
    else this.#for = { ...this.#for, id: [...cat.courses.values()][0]?.id ?? '' };
    this.#person = typeof q['person'] === 'string' ? q['person'] : '';
    if (this.#person) await ctx.people.load([this.#person]);
    return { cat, micros: micros.micros };
  });

  /** what it is for, as the issue's and the draft's input */
  #what(): Pick<CredIssueCertificateInput, 'courseId' | 'programmeId' | 'microId' | 'name' | 'criteria'> {
    const f = this.#for;
    if (f.kind === 'named') return { name: f.name.trim(), ...(f.criteria.trim() ? { criteria: f.criteria.trim() } : {}) };
    return f.kind === 'course' ? { courseId: f.id } : f.kind === 'programme' ? { programmeId: f.id } : { microId: f.id };
  }

  #key(): string {
    return JSON.stringify([this.#what(), this.#person, this.#lang]);
  }

  async #loadPreview(ctx: InstContext): Promise<void> {
    const key = this.#key();
    this.#preview = { key };
    this.requestUpdate();
    if (this.#for.kind === 'named' && !this.#for.name.trim()) return;
    try {
      const r = await ctx.ops.credVerifyCertificate({
        tenantId: ctx.tenant.id,
        draft: { ...this.#what(), personId: this.#person, language: this.#lang },
      });
      if (this.#preview.key === key)
        this.#preview = {
          key,
          ...(r.preview?.pdf ? { pdf: r.preview.pdf } : {}),
          ...(r.preview?.holderName ? { holder: r.preview.holderName } : {}),
          ...(r.preview?.achievement ? { achievement: r.preview.achievement } : {}),
        };
    } catch (error) {
      if (this.#preview.key === key) this.#preview = { key, error };
    }
    this.requestUpdate();
  }

  /** who meets the micro-credential: its candidates, every page (100 learners each, at most READY_PAGES) */
  async #loadReady(ctx: InstContext, microId: string): Promise<void> {
    this.#readyFor = microId;
    try {
      const r = await candidatePages(ctx, microId, undefined, READY_PAGES);
      if (this.#readyFor === microId) this.#ready = new Set(r.candidates.filter(x => x.met).map(x => x.personId));
    } catch {
      this.#ready = new Set(); // no Ready marks: issuing still skips who does not qualify, with the reason
    }
    this.requestUpdate();
  }

  override updated(): void {
    const c = this.ctx;
    if (!c || !this.#data.value) return;
    if (this.view === 'batch') {
      const want = this.#for.kind === 'micro' ? this.#for.id : '';
      if (want !== this.#readyFor) {
        this.#ready = new Set();
        if (want) void this.#loadReady(c, want);
        else this.#readyFor = '';
      }
      return;
    }
    if (!this.#person) return;
    if (this.#preview?.key !== this.#key()) void this.#loadPreview(c);
  }

  async #issue(ctx: InstContext, people: readonly string[], formats: readonly Format[], wallet: boolean): Promise<void> {
    if (!people.length) return;
    const input: CredIssueCertificateInput = {
      tenantId: ctx.tenant.id,
      personIds: [...people],
      language: this.#lang,
      formats: [...new Set<Format>(['ob3', ...formats])],
      ...this.#what(),
    };
    const r = await this.#cmd.run('issue', input, key => ctx.ops.credIssueCertificate(input, { idempotencyKey: key }), this.explain);
    if (!r) return;
    ctx.toast(this.w('cert.issued', { n: r.credentials.length }));
    if (r.skipped.length)
      this.#cmd.fail(
        'issue',
        r.skipped.map(s => `${ctx.people.name(s.personId) ?? this.t('inst.person.unnamed')}: ${this.#why(s.rule)}`).join(' · '),
      );
    const one = r.credentials.length === 1 ? r.credentials[0] : undefined;
    this.#done = one ? { credential: one } : null;
    if (one && wallet) {
      const o = { tenantId: ctx.tenant.id, credentialId: one.id, txCode: true };
      const offer = await this.#cmd.run('offer', o, key => ctx.ops.credOfferToWallet(o, { idempotencyKey: key }), this.explain);
      if (offer) this.#done = { credential: one, offer };
    }
    this.requestUpdate();
  }

  #why(rule: string): string {
    const k = 'inst.cred.problem.' + rule;
    return this.i18n.has(k) ? this.t(k) : rule;
  }

  /* ---------- the pickers ---------- */

  #forPicker(cat: CredCatalogue, micros: readonly Micro[]): TemplateResult {
    const f = this.#for;
    const set = (p: Partial<For>): void => {
      this.#for = { ...f, ...p };
      this.#done = null;
      this.requestUpdate();
    };
    const first = (k: Kind): string =>
      k === 'course'
        ? ([...cat.courses.values()][0]?.id ?? '')
        : k === 'programme'
          ? (cat.programmes[0]?.id ?? '')
          : k === 'micro'
            ? (micros[0]?.id ?? '')
            : '';
    const options =
      f.kind === 'course'
        ? [...cat.courses.values()].map(c => [c.id, `${c.code} ${c.title}`] as const)
        : f.kind === 'programme'
          ? cat.programmes.map(p => [p.id, `${p.code} · ${p.name}`] as const)
          : micros.map(m => [m.id, m.name] as const);
    return html`<div class="p5-cols">
        <div class="ia-field">
          <label for="cc-kind">${this.w('cert.template')} ${instTip(k => this.t(k), this.w('cert.templateTip'))}</label>
          <select
            id="cc-kind"
            @change=${(e: Event) => {
              const k = (e.target as HTMLSelectElement).value as Kind;
              set({ kind: k, id: first(k) });
            }}
          >
            ${(['course', 'programme', 'micro', 'named'] as const).map(
              k => html`<option value=${k} ?selected=${f.kind === k}>${this.micro('cert.kind.' + k)}</option>`,
            )}
          </select>
        </div>
        ${
          f.kind === 'named'
            ? html`<div class="ia-field">
                <label for="cc-name">${this.w('cert.name')}</label>
                <input
                  id="cc-name"
                  .value=${f.name}
                  @change=${(e: Event) => {
                    set({ name: (e.target as HTMLInputElement).value });
                  }}
                />
              </div>`
            : html`<div class="ia-field">
                <label for="cc-for">${this.w('cert.for')}</label>
                <select
                  id="cc-for"
                  @change=${(e: Event) => {
                    set({ id: (e.target as HTMLSelectElement).value });
                  }}
                >
                  ${options.map(([id, label]) => html`<option value=${id} ?selected=${id === f.id}>${label}</option>`)}
                </select>
              </div>`
        }
      </div>
      ${
        f.kind === 'named'
          ? html`<div class="ia-field">
              <label for="cc-criteria">${this.w('cert.criteria')}</label>
              <textarea
                id="cc-criteria"
                rows="2"
                .value=${f.criteria}
                @change=${(e: Event) => {
                  set({ criteria: (e.target as HTMLTextAreaElement).value });
                }}
              ></textarea>
            </div>`
          : nothing
      }`;
  }

  #personPicker(ctx: InstContext): TemplateResult {
    return this.#finder.render(this, ctx, {
      id: 'cc-person',
      label: this.w('cert.learner'),
      picked: id => id === this.#person,
      pick: p => {
        this.#person = p.id;
        this.#done = null;
        this.requestUpdate();
      },
    });
  }

  #langPicker(): TemplateResult {
    return html`<div class="ia-field">
      <label for="cc-lang">${this.w('cert.language')} ${instTip(k => this.t(k), this.w('cert.languageTip'))}</label>
      <select
        id="cc-lang"
        @change=${(e: Event) => {
          this.#lang = (e.target as HTMLSelectElement).value as TranscriptLanguage;
          this.requestUpdate();
        }}
      >
        ${TRANSCRIPT_LANGUAGES.map(l => html`<option value=${l} ?selected=${l === this.#lang}>${this.i18n.format.language(l)}</option>`)}
      </select>
    </div>`;
  }

  #previewDoc(ctx: InstContext): TemplateResult {
    const p = this.#preview;
    if (this.#for.kind === 'named' && !this.#for.name.trim()) return html`<p class="ia-muted">${this.w('cert.nameFirst')}</p>`;
    if (!this.#person) return html`<p class="ia-muted cc-find-first">${this.w('cert.findFirst')}</p>`;
    if (!p || (!p.achievement && !p.error)) return html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`;
    if (p.error) return html`<p class="ia-err" role="alert">${this.explain(p.error)}</p>`;
    return p.achievement
      ? this.certificateDoc(
          { institution: ctx.tenant.name, holder: p.holder ?? this.t('inst.person.unnamed'), achievement: p.achievement },
          true,
        )
      : html``;
  }

  /** what was just issued: its card, its page, and the wallet's offer when one was made */
  #issued(ctx: InstContext): TemplateResult | typeof nothing {
    const d = this.#done;
    if (!d) return nothing;
    return html`<div class="cc-done" role="status">
      ${this.credCard(
        d.credential,
        html`<a class="ia-btn cc-open" href=${ctx.href('cred.credential', { credentialId: d.credential.id })}
          >${icon('forward')}<span>${this.w('cert.open')}</span></a
        >`,
      )}
      ${
        d.offer
          ? html`<p class="ia-muted">${this.w('cert.offerMade')}</p>
              ${this.offerBlock(d.offer)}`
          : nothing
      }
    </div>`;
  }

  /* ---------- the views ---------- */

  #previewView(ctx: InstContext, cat: CredCatalogue, micros: readonly Micro[]): TemplateResult {
    const pdf = this.#preview?.pdf;
    return html`<div class="p5-form">${this.#forPicker(cat, micros)} ${this.#personPicker(ctx)} ${this.#langPicker()}</div>
      ${this.#previewDoc(ctx)}
      <div class="ia-actions">
        ${this.btn('cc-issue', 'lock', this.w('cert.issueSign'), () => void this.#issue(ctx, [this.#person], [...this.#formats], false), {
          main: true,
          disabled: !this.#person,
        })}
        ${this.btn(
          'cc-pdf',
          'download',
          this.w('cert.previewPdf'),
          () => {
            if (pdf) saveFile(this.ownerDocument, pdf, 'certificate-preview.pdf');
          },
          { disabled: !pdf },
        )}
      </div>
      ${this.#cmd.failure()} ${this.#issued(ctx)}`;
  }

  #batchView(ctx: InstContext, cat: CredCatalogue, micros: readonly Micro[]): TemplateResult {
    const picked = [...this.#picked];
    const name = (id: string): string => ctx.people.name(id) ?? this.t('inst.person.unnamed');
    const ready = (id: string) => (this.#ready.has(id) ? html`<span class="ia-pill p5-ok">${this.w('cert.ready')}</span>` : nothing);
    const toAdd = [...this.#ready].filter(id => !this.#picked.has(id));
    return html`<div class="p5-form">${this.#forPicker(cat, micros)} ${this.#langPicker()}</div>
      <fieldset class="cc-people">
        <legend>${this.w('cert.recipients')} ${instTip(k => this.t(k), this.w('cert.recipientsTip'))}</legend>
        ${
          this.#for.kind === 'micro' && toAdd.length
            ? this.btn('cc-add-ready', 'people', this.w('cert.addReady', { n: toAdd.length }), () => {
                for (const id of toAdd) this.#picked.add(id);
                void ctx.people.load(toAdd).then(() => {
                  this.requestUpdate();
                });
                this.requestUpdate();
              })
            : nothing
        }
        ${this.#batchFinder.render(this, ctx, {
          id: 'cc-find',
          label: this.w('cert.addLearner'),
          picked: id => this.#picked.has(id),
          pick: p => {
            if (this.#picked.has(p.id)) this.#picked.delete(p.id);
            else this.#picked.add(p.id);
            this.requestUpdate();
          },
          extra: ready,
        })}
        <h3 class="p5-h">${this.w('cert.inBatch', { n: picked.length })}</h3>
        ${
          picked.length
            ? html`<ul class="ia-list cc-batch">
                ${picked.map(
                  id =>
                    html`<li class="ia-item ia-row p5-split" data-person=${id}>
                      <span>${name(id)}</span>${ready(id)}
                      <button
                        type="button"
                        class="ia-btn cc-drop"
                        aria-label=${this.w('cert.dropOf', { name: name(id) })}
                        @click=${() => {
                          this.#picked.delete(id);
                          this.requestUpdate();
                        }}
                      >
                        ${icon('close')}
                      </button>
                    </li>`,
                )}
              </ul>`
            : html`<p class="ia-muted">${this.w('cert.batchEmpty')}</p>`
        }
      </fieldset>
      <div class="ia-actions">
        ${this.btn(
          'cc-issue-all',
          'lock',
          this.w('cert.issueN', { n: picked.length }),
          () => void this.#issue(ctx, picked, [...this.#formats], false),
          {
            main: true,
            disabled: !picked.length,
          },
        )}
      </div>
      ${this.#cmd.failure()}`;
  }

  #togetherView(ctx: InstContext, cat: CredCatalogue, micros: readonly Micro[]): TemplateResult {
    const p = this.#preview;
    const box = (f: Format, label: string, tip?: string) =>
      html`<label class="p5-chk"
          ><input
            type="checkbox"
            name="cc-format"
            value=${f}
            .checked=${this.#formats.has(f)}
            @change=${(e: Event) => {
              if ((e.target as HTMLInputElement).checked) this.#formats.add(f);
              else this.#formats.delete(f);
              this.requestUpdate();
            }}
          /><span>${label}</span></label
        >${tip ? instTip(k => this.t(k), tip) : nothing}`;
    return html`<div class="p5-form">${this.#forPicker(cat, micros)} ${this.#personPicker(ctx)} ${this.#langPicker()}</div>
      ${
        p?.achievement
          ? html`<div class="ia-card p5-cred">
              <span class="p5-medal" aria-hidden="true">${icon(this.#for.kind === 'micro' ? 'star' : 'doc')}</span>
              <span class="p5-cred-body"
                ><b>${p.achievement.name}</b
                ><span class="ia-muted"
                  >${[p.holder ?? '', p.achievement.ects ? this.w('ects', { n: this.num(p.achievement.ects) }) : ''].filter(Boolean).join(' · ')}</span
                ></span
              >
            </div>`
          : this.#previewDoc(ctx)
      }
      <fieldset class="cc-give">
        <legend>${this.w('cert.give')}</legend>
        <div class="p5-chk-row">${box('pdf', this.w('cert.givePdf'))}</div>
        <div class="p5-chk-row">
          <label class="p5-chk"
            ><input
              type="checkbox"
              name="cc-wallet"
              .checked=${this.#wallet}
              @change=${(e: Event) => {
                this.#wallet = (e.target as HTMLInputElement).checked;
                this.requestUpdate();
              }}
            /><span>${this.w('cert.giveWallet')}</span></label
          >${instTip(k => this.t(k), this.w('cert.giveWalletTip'))}
        </div>
        <div class="p5-chk-row">${box('edc', this.w('cert.giveEdc'), this.w('cert.giveEdcTip'))}</div>
      </fieldset>
      <div class="ia-actions">
        ${this.btn(
          'cc-issue-together',
          'lock',
          this.w('cert.issue'),
          () => void this.#issue(ctx, [this.#person], [...this.#formats], this.#wallet),
          {
            main: true,
            disabled: !this.#person,
          },
        )}
      </div>
      ${this.#cmd.failure()} ${this.#issued(ctx)}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-p5 cr-certificates">
      <div class="ia-head"><h1>${this.w('certificates.title')}</h1></div>
      ${this.#data.render(this.i18n, ({ cat, micros }) => {
        return html`${this.views('cred.certificates', [
          { key: 'preview', label: this.w('view.preview'), icon: 'doc' },
          { key: 'batch', label: this.w('view.batch'), icon: 'people' },
          { key: 'together', label: this.w('view.together'), icon: 'link' },
        ])}
        ${
          this.view === 'batch'
            ? this.#batchView(c, cat, micros)
            : this.view === 'together'
              ? this.#togetherView(c, cat, micros)
              : this.#previewView(c, cat, micros)
        }`;
      })}
    </section>`;
  }
}
