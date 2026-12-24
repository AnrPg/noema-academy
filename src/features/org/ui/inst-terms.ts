/**
 * #/inst/admin/terms — "Edit Ontology terms" (docs/adr/073 §Words): the words the app uses for this institution. Left
 * alone they follow its kind (a school's class, a centre's group, a university's course); here a manager names its own
 * word for any term, in each of the app's languages. One language at a time: a row per term with the kind's word as the
 * hint; Save sends the whole list (the other languages' words kept), "Use the defaults" clears this language's.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { INST_TERMS_EVENT } from '../../../ui/screens/inst/registry.ts';
import { termWord } from '../../../ui/screens/inst/spaces.ts';
import type { OrgGetSettingsOutput, OrgUpdateSettingsInput } from '../../../contracts/generated/ops-sdk.ts';
import { ORG_LIMITS, ORG_LOCALES, ORG_TERMS, type OrgLocale, type OrgTerm } from '../../../contracts/org.ts';
import { AdminScreen, formValues } from './inst-admin-kit.ts';

type Override = OrgGetSettingsOutput['terms'][number];

/**
 * The whole list a form asks for: every other language's words as they were, then this language's words that are not
 * empty and not the kind's own (`kindWord`: the word the term has anyway; null: none known in this language).
 */
export function termsChange(
  kept: readonly Override[],
  locale: OrgLocale,
  values: Readonly<Record<string, string>>,
  kindWord: (term: OrgTerm) => string | null,
): Override[] {
  const others = kept.filter(t => t.locale !== locale);
  const mine: Override[] = [];
  for (const term of ORG_TERMS) {
    const word = (values[term] ?? '').trim().slice(0, ORG_LIMITS.maxTermLength);
    if (!word || word === kindWord(term)) continue;
    mine.push({ term, locale, word });
  }
  return [...others, ...mine];
}

export class AdminTerms extends AdminScreen {
  static override properties = { ...AdminScreen.properties, locale: { state: true } };
  /** the language being edited */
  declare locale: OrgLocale;
  #data = new InstLoad(this, ctx => ctx.ops.orgGetSettings({ tenantId: ctx.tenant.id }));

  constructor() {
    super();
    const ui = this.i18n.locale().split('-')[0] ?? 'en';
    this.locale = ORG_LOCALES.find(l => l === ui) ?? 'en';
  }

  /** the word a term has without this institution's own (in the interface's language only: the others are not loaded) */
  #kindWord(term: OrgTerm): string | null {
    const ui = this.i18n.locale().split('-')[0] ?? 'en';
    if (ui !== this.locale) return null;
    return termWord(this.i18n, term, this.ctx?.tenant.kind ?? null, this.locale, []);
  }

  async #save(e: Event, s: OrgGetSettingsOutput, clear: boolean): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const terms = clear
      ? s.terms.filter(t => t.locale !== this.locale)
      : termsChange(s.terms, this.locale, formValues(e), t => this.#kindWord(t));
    const input: OrgUpdateSettingsInput = { tenantId: s.tenantId, revision: s.revision, terms };
    const r = await this.act(clear ? 'clear' : 'save', input, key => c.ops.orgUpdateSettings(input, { idempotencyKey: key }));
    if (r) {
      this.toast(clear ? 'inst.admin.terms.cleared' : 'inst.admin.terms.saved');
      this.dispatchEvent(new CustomEvent(INST_TERMS_EVENT, { bubbles: true, composed: true }));
    }
    if (r || (this.failure as { code?: string } | null)?.code === 'state.stale_revision') await this.#data.reload();
  }

  #form(s: OrgGetSettingsOutput): TemplateResult {
    const own = new Map(s.terms.filter(t => t.locale === this.locale).map(t => [t.term, t.word] as const));
    return html`<form class="at-form" @submit=${(e: Event) => void this.#save(e, s, false)} novalidate>
      <ul class="ia-list at-rows">
        ${ORG_TERMS.map(term => {
          const id = 'at-' + term;
          const hint = this.#kindWord(term);
          return html`<li class="ia-item at-row">
            <label for=${id}>${this.t('inst.admin.terms.term.' + term)}</label>
            <input
              id=${id}
              name=${term}
              .value=${own.get(term) ?? ''}
              placeholder=${hint ?? ''}
              maxlength=${ORG_LIMITS.maxTermLength}
              autocomplete="off"
              lang=${this.locale}
            />
          </li>`;
        })}
      </ul>
      ${this.failed('save', 'clear')}
      <div class="ia-actions">
        <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
          ${icon('check')}<span>${this.t('inst.admin.terms.save')}</span>
        </button>
        ${
          own.size
            ? html`<button class="ia-btn" type="button" ?disabled=${!!this.busy} @click=${(e: Event) => void this.#save(e, s, true)}>
                ${icon('undo')}<span>${this.t('inst.admin.terms.clear')}</span>
              </button>`
            : nothing
        }
      </div>
    </form>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin">
      <span class="ia-row">
        <h1>${this.t('inst.admin.terms.title')}</h1>
        <noema-tip topic=${this.t('inst.admin.terms.title')}>${this.t('inst.admin.terms.tip')}</noema-tip>
      </span>
      <div class="ia-field at-lang">
        <label for="at-locale">${this.t('inst.admin.terms.language')}</label>
        <select
          id="at-locale"
          @change=${(e: Event) => {
            const v = (e.target as HTMLSelectElement).value;
            this.locale = ORG_LOCALES.find(l => l === v) ?? this.locale;
          }}
        >
          ${ORG_LOCALES.map(l => html`<option value=${l} ?selected=${l === this.locale}>${this.t('inst.admin.lang.' + l)}</option>`)}
        </select>
      </div>
      ${this.#data.render(this.i18n, s => this.#form(s))}
    </section>`;
  }
}
