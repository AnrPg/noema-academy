/**
 * #/inst/prog/window — the registration window and what a full section does (docs/adr/094, 103). The owner chose One form
 * (A) and asked for the Rules as sentences (C) as another view: the same rules read as sentences, their fields inside
 * them, and the exceptions a programme or a section has. Both save through enrol.set_registration_setting.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { EnrolGetRegistrationSettingsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { loadCatalogue, ProgScreen, type Catalogue } from './inst-prog-kit.ts';

type Settings = EnrolGetRegistrationSettingsOutput;
type Policy = Settings['effective']['policy'];
const POLICIES: readonly Policy[] = ['waitlist', 'hard', 'overbook_percent'];
interface Form {
  opens: string;
  closes: string;
  dropUntil: string;
  policy: Policy;
  percent: number;
}

export class ProgWindow extends ProgScreen {
  #cmd = new InstCommand(this);
  #form: Form | null = null;
  #data = new InstLoad(this, async ctx => {
    const [s, cat] = await Promise.all([ctx.ops.enrolGetRegistrationSettings({ tenantId: ctx.tenant.id }), loadCatalogue(ctx)]);
    const w = s.effective.window;
    this.#form = {
      opens: w?.opens ?? '',
      closes: w?.closes ?? '',
      dropUntil: w?.dropUntil ?? '',
      policy: s.effective.policy,
      percent: s.effective.overbookPercent,
    };
    return { s, cat };
  });

  #set(change: Partial<Form>): void {
    if (!this.#form) return;
    this.#form = { ...this.#form, ...change };
    this.#cmd.clear();
    this.requestUpdate();
  }

  async #save(): Promise<void> {
    const c = this.ctx,
      f = this.#form,
      was = this.#data.value?.s;
    if (!c || !f || !was) return;
    if (!f.opens || !f.closes) {
      this.#cmd.fail('save', this.p('window.need'));
      return;
    }
    const tenantId = c.tenant.id;
    const window = { opens: f.opens, closes: f.closes, ...(f.dropUntil ? { dropUntil: f.dropUntil } : {}) };
    const all = { window, policy: f.policy, percent: f.percent };
    const ok = await this.#cmd.run('save', all, async () => {
      const w = was.effective.window;
      if (!w || w.opens !== f.opens || w.closes !== f.closes || (w.dropUntil ?? '') !== f.dropUntil)
        await c.ops.enrolSetRegistrationSetting(
          { tenantId, key: 'enrolment.window', level: 'tenant', value: window },
          { idempotencyKey: crypto.randomUUID() },
        );
      if (was.effective.policy !== f.policy)
        await c.ops.enrolSetRegistrationSetting(
          { tenantId, key: 'enrolment.capacity_policy', level: 'tenant', value: f.policy },
          { idempotencyKey: crypto.randomUUID() },
        );
      if (f.policy === 'overbook_percent' && was.effective.overbookPercent !== f.percent)
        await c.ops.enrolSetRegistrationSetting(
          { tenantId, key: 'enrolment.overbook_percent', level: 'tenant', value: f.percent },
          { idempotencyKey: crypto.randomUUID() },
        );
      return true;
    });
    if (ok) {
      c.toast(this.p('window.saved'));
      void this.#data.reload();
    }
  }

  #date(id: string, key: 'opens' | 'closes' | 'dropUntil', label: string, f: Form, inline = false): TemplateResult {
    return inline
      ? html`<input
          id=${id}
          type="date"
          aria-label=${label}
          .value=${f[key]}
          @change=${(e: Event) => {
            this.#set({ [key]: (e.target as HTMLInputElement).value });
          }}
        />`
      : html`<div class="ia-field">
          <label for=${id}>${label}</label>
          <input
            id=${id}
            type="date"
            .value=${f[key]}
            @change=${(e: Event) => {
              this.#set({ [key]: (e.target as HTMLInputElement).value });
            }}
          />
        </div>`;
  }

  #policy(id: string, f: Form, inline = false): TemplateResult {
    const sel = html`<select
      id=${id}
      aria-label=${inline ? this.p('window.policy') : nothing}
      @change=${(e: Event) => {
        this.#set({ policy: (e.target as HTMLSelectElement).value as Policy });
      }}
    >
      ${POLICIES.map(p => html`<option value=${p} ?selected=${p === f.policy}>${this.p((inline ? 'window.policyIn.' : 'window.policy.') + p)}</option>`)}
    </select>`;
    return inline
      ? sel
      : html`<div class="ia-field">
          <span class="ia-row"
            ><label for=${id}>${this.p('window.policy')}</label>${instTip(k => this.t(k), this.p('window.policyTip'))}</span
          >
          ${sel}
        </div>`;
  }

  #percent(id: string, f: Form, inline = false): TemplateResult {
    const input = html`<input
      id=${id}
      type="number"
      min="0"
      max="100"
      inputmode="numeric"
      aria-label=${inline ? this.p('window.percent') : nothing}
      .value=${String(f.percent)}
      @change=${(e: Event) => {
        const n = Math.round(Number((e.target as HTMLInputElement).value));
        this.#set({ percent: Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : f.percent });
      }}
    />`;
    return inline
      ? input
      : html`<div class="ia-field">
          <label for=${id}>${this.p('window.percent')}</label>
          ${input}
        </div>`;
  }

  #actions(): TemplateResult {
    return html`${this.#cmd.failure('save')}
      <div class="ia-actions">
        <button
          type="button"
          class="ia-btn pg-save"
          ?disabled=${!!this.#cmd.busy}
          @click=${() => {
            void this.#save();
          }}
        >
          ${icon('check')}<span>${this.p('window.save')}</span>
        </button>
      </div>`;
  }

  #formView(f: Form): TemplateResult {
    return html`<div class="ia-card ia-list">
      <div class="pg-bar">
        ${this.#date('pg-opens', 'opens', this.p('window.opens'), f)} ${this.#date('pg-closes', 'closes', this.p('window.closes'), f)}
        ${this.#date('pg-drop', 'dropUntil', this.p('window.dropUntil'), f)}
      </div>
      <div class="pg-bar">${this.#policy('pg-policy', f)} ${f.policy === 'overbook_percent' ? this.#percent('pg-pct', f) : nothing}</div>
      ${this.#actions()}
    </div>`;
  }

  /** an exception of a programme or a section, as a sentence */
  #exception(cat: Catalogue, row: Settings['settings'][number]): TemplateResult {
    const where =
      row.level === 'programme'
        ? (cat.programmes.find(p => p.id === row.target)?.name ?? '')
        : (cat.sections.find(s => s.classId === row.target)?.title ?? '');
    const v = row.value;
    const what =
      row.key === 'enrolment.window' && v && typeof v === 'object'
        ? this.p('window.ex.window', {
            opens: this.i18n.format.date((v as { opens: string }).opens, { dateStyle: 'medium' }),
            closes: this.i18n.format.date((v as { closes: string }).closes, { dateStyle: 'medium' }),
          })
        : row.key === 'enrolment.capacity_policy' && typeof v === 'string'
          ? this.p('window.ex.policy', { policy: this.p('window.policyIn.' + v) })
          : row.key === 'enrolment.overbook_percent' && typeof v === 'number'
            ? this.p('window.ex.percent', { n: v })
            : this.p('window.ex.cleared');
    return html`<li class="ia-item pg-sentence">
      ${this.p('window.ex.for', { where })} ${what}${row.lock ? html` <span class="ia-pill">${this.p('window.locked')}</span>` : nothing}
    </li>`;
  }

  #sentences(f: Form, s: Settings, cat: Catalogue): TemplateResult {
    const exceptions = s.settings.filter(r => r.level !== 'tenant');
    return html`<div class="ia-card ia-list">
        <p class="pg-sentence">
          ${this.p('window.s.opens')} ${this.#date('pg-s-opens', 'opens', this.p('window.opens'), f, true)} ${this.p('window.s.closes')}
          ${this.#date('pg-s-closes', 'closes', this.p('window.closes'), f, true)}.
        </p>
        <p class="pg-sentence">${this.p('window.s.drop')} ${this.#date('pg-s-drop', 'dropUntil', this.p('window.dropUntil'), f, true)}.</p>
        <p class="pg-sentence">
          ${this.p('window.s.full')}
          ${this.#policy('pg-s-policy', f, true)}${
            f.policy === 'overbook_percent' ? html` ${this.p('window.s.by')} ${this.#percent('pg-s-pct', f, true)} %` : nothing
          }.
        </p>
        ${this.#actions()}
      </div>
      <h2>${this.p('window.exceptions')}</h2>
      ${
        exceptions.length
          ? html`<ul class="ia-list">
              ${exceptions.map(r => this.#exception(cat, r))}
            </ul>`
          : html`<p class="ia-muted">${this.p('window.noExceptions')}</p>`
      }`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-prog pg-window">
      <div class="ia-head"><h1>${this.p('window.title')}</h1></div>
      ${this.#data.render(this.i18n, ({ s, cat }) => {
        const f = this.#form;
        if (!f) return html``;
        const w = s.effective.window;
        return html`<p class="ia-muted" role="status">
            ${w ? this.p('window.now', { opens: this.i18n.format.date(w.opens, { dateStyle: 'medium' }), closes: this.i18n.format.date(w.closes, { dateStyle: 'medium' }) }) : this.p('window.unset')}
          </p>
          ${this.views('prog.window', [
            { key: 'form', label: this.p('view.form'), icon: 'edit' },
            { key: 'sentences', label: this.p('view.sentences'), icon: 'doc' },
          ])}
          <div class="pg-view" data-view=${this.view}>${this.view === 'sentences' ? this.#sentences(f, s, cat) : this.#formView(f)}</div>`;
      })}
    </section>`;
  }
}
