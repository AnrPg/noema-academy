/**
 * #/inst/cred/issued — the credentials the institution issued, of one learner or of one micro-credential (the office reads
 * them so, cred.verify_certificate; docs/adr/104, 103); revoked ones marked; each opens its page, where it is revoked.
 * The learner is found by name, a page at a time (review 2 S2-R2-09).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { CredScreen, LearnerFinder, type Credential } from './cred-kit.ts';

export class CredIssued extends CredScreen {
  static override properties = { ...CredScreen.properties, by: { state: true }, pick: { state: true } };
  declare by: 'learner' | 'micro';
  declare pick: string;
  #list: { key: string; items: readonly Credential[] | null; error?: unknown } | null = null;
  #finder = new LearnerFinder(this);
  #data = new InstLoad(this, async ctx => {
    const micros = await ctx.ops.credListMicro({ tenantId: ctx.tenant.id });
    const q = ctx.query;
    if (typeof q['micro'] === 'string' && q['micro']) {
      this.by = 'micro';
      this.pick = q['micro'];
    } else if (typeof q['person'] === 'string' && q['person']) {
      this.by = 'learner';
      this.pick = q['person'];
      await ctx.people.load([this.pick]);
    }
    return { micros: micros.micros };
  });

  constructor() {
    super();
    this.by = 'learner';
    this.pick = '';
  }

  async #load(ctx: InstContext, key: string): Promise<void> {
    this.#list = { key, items: null };
    this.requestUpdate();
    try {
      const r = await ctx.ops.credVerifyCertificate({
        tenantId: ctx.tenant.id,
        ...(this.by === 'micro' ? { microId: this.pick } : { personId: this.pick }),
      });
      if (this.#list.key === key)
        this.#list = { key, items: [...(r.credentials ?? [])].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)) };
    } catch (error) {
      if (this.#list.key === key) this.#list = { key, items: null, error };
    }
    this.requestUpdate();
  }

  override updated(): void {
    const c = this.ctx;
    const v = this.#data.value;
    if (!c || !v) return;
    if (!this.pick) {
      if (this.by === 'micro' && v.micros[0]) this.pick = v.micros[0].id;
      return;
    }
    const key = this.by + ':' + this.pick;
    if (this.#list?.key !== key) void this.#load(c, key);
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-p5 cr-issued">
      <div class="ia-head"><h1>${this.w('issued.title')}</h1></div>
      ${this.#data.render(this.i18n, ({ micros }) => {
        const l = this.#list;
        return html`<div class="p5-cols">
            <div class="ia-field">
              <label for="ci-by">${this.w('issued.by')}</label>
              <select
                id="ci-by"
                @change=${(e: Event) => {
                  this.by = (e.target as HTMLSelectElement).value as 'learner' | 'micro';
                  this.pick = '';
                }}
              >
                <option value="learner" ?selected=${this.by === 'learner'}>${this.w('issued.byLearner')}</option>
                <option value="micro" ?selected=${this.by === 'micro'}>${this.micro('issued.byMicro')}</option>
              </select>
            </div>
            ${
              this.by === 'micro'
                ? html`<div class="ia-field">
                    <label for="ci-pick">${this.micro('issued.micro')}</label>
                    <select
                      id="ci-pick"
                      @change=${(e: Event) => {
                        this.pick = (e.target as HTMLSelectElement).value;
                      }}
                    >
                      ${micros.map(m => html`<option value=${m.id} ?selected=${m.id === this.pick}>${m.name}</option>`)}
                    </select>
                  </div>`
                : nothing
            }
          </div>
          ${
            this.by === 'learner'
              ? this.#finder.render(this, c, {
                  id: 'ci-pick',
                  label: this.w('issued.learner'),
                  picked: id => id === this.pick,
                  pick: p => {
                    this.pick = p.id;
                  },
                })
              : nothing
          }
          ${
            this.by === 'learner' && this.pick
              ? html`<h2 class="p5-h ci-of">${c.people.name(this.pick) ?? this.t('inst.person.unnamed')}</h2>`
              : nothing
          }
          ${
            !this.pick
              ? html`<p class="ia-muted">${this.by === 'learner' ? this.w('cert.findFirst') : this.w('issued.none')}</p>`
              : !l || (!l.items && !l.error)
                ? html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`
                : l.error
                  ? html`<p class="ia-err" role="alert">${this.explain(l.error)}</p>`
                  : l.items?.length
                    ? html`<ul class="ia-list cr-issued-list">
                        ${l.items.map(
                          x =>
                            html`<li>
                              <a class="ia-item cr-cred" href=${c.href('cred.credential', { credentialId: x.id })} data-credential=${x.id}>
                                <span class="ia-row p5-split"
                                  ><b>${x.achievement.name}</b>${x.status === 'valid' ? nothing : this.status(x.status)}</span
                                >
                                <span class="ia-muted"
                                  >${[x.holderName ?? '', this.micro('kind.' + x.kind), this.day(x.issuedAt)].filter(Boolean).join(' · ')}</span
                                >
                              </a>
                            </li>`,
                        )}
                      </ul>`
                    : html`<p class="ia-muted">${this.w('issued.none')}</p>`
          }
          <p class="ia-muted ia-row">${icon('doc')}<a href=${c.href('cred.certificates')}>${this.w('issued.issueMore')}</a></p>`;
      })}
    </section>`;
  }
}
