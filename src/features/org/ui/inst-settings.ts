/**
 * #/inst/admin/settings — the practice's settings (docs/adr/049): time zone, language, currency, lesson length, free
 * cancellation, week start, subjects. Saved from the revision read (a newer one on the server: read again and retry).
 * The owner's design (phase 2 screens, B): each setting is a read-only row with its value; Edit opens that row alone, whose
 * Save sends only that setting. Defaults never saved yet are kept with one press ("Keep these", the setup's first step).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { OrgGetSettingsOutput, OrgUpdateSettingsInput } from '../../../contracts/generated/ops-sdk.ts';
import { cleanSubjects, ORG_LIMITS, ORG_LOCALES, settingsProblem } from '../domain/settings.ts';
import { AdminScreen, field, formValues } from './inst-admin-kit.ts';

/** the settings, one row each, in the order of the screen */
export const SETTING_ROWS = ['timeZone', 'locale', 'currency', 'lessonMinutes', 'freeCancelHours', 'weekStart', 'subjects'] as const;
export type SettingRow = (typeof SETTING_ROWS)[number];

/** the change a form asks for, or the rule it breaks (checked here before the server checks it again) */
export function settingsChange(
  s: Pick<OrgGetSettingsOutput, 'tenantId' | 'revision'>,
  v: Readonly<Record<string, string>>,
): { readonly input: OrgUpdateSettingsInput } | { readonly problem: string } {
  const weekStart = v['weekStart'] === '7' ? 7 : 1;
  const locale = ORG_LOCALES.find(l => l === v['locale']) ?? 'en';
  const input = {
    tenantId: s.tenantId,
    revision: s.revision,
    timeZone: v['timeZone'] ?? '',
    locale,
    currency: (v['currency'] ?? '').toUpperCase(),
    lessonMinutes: Number(v['lessonMinutes']),
    freeCancelHours: Number(v['freeCancelHours']),
    weekStart,
    subjects: cleanSubjects((v['subjects'] ?? '').split('\n')),
  } satisfies OrgUpdateSettingsInput;
  const problem = settingsProblem(input);
  return problem ? { problem } : { input };
}

/** the change one row asks for (that setting only, at the revision read), or the rule it breaks */
export function settingChange(
  s: Pick<OrgGetSettingsOutput, 'tenantId' | 'revision'>,
  row: SettingRow,
  raw: string,
): { readonly input: OrgUpdateSettingsInput } | { readonly problem: string } {
  const v = raw.trim();
  const base = { tenantId: s.tenantId, revision: s.revision };
  const input: OrgUpdateSettingsInput =
    row === 'locale'
      ? { ...base, locale: ORG_LOCALES.find(l => l === v) ?? 'en' }
      : row === 'currency'
        ? { ...base, currency: v.toUpperCase() }
        : row === 'lessonMinutes'
          ? { ...base, lessonMinutes: Number(v) }
          : row === 'freeCancelHours'
            ? { ...base, freeCancelHours: Number(v) }
            : row === 'weekStart'
              ? { ...base, weekStart: v === '7' ? 7 : 1 }
              : row === 'subjects'
                ? { ...base, subjects: cleanSubjects(raw.split('\n')) }
                : { ...base, timeZone: v };
  const problem = settingsProblem(input);
  return problem ? { problem } : { input };
}

export class AdminSettings extends AdminScreen {
  static override properties = { ...AdminScreen.properties, problem: { state: true }, editing: { state: true } };
  declare problem: string;
  /** the row open for editing ('' none) */
  declare editing: SettingRow | '';
  #data = new InstLoad(this, ctx => ctx.ops.orgGetSettings({ tenantId: ctx.tenant.id }));

  constructor() {
    super();
    this.problem = '';
    this.editing = '';
  }

  async #open(row: SettingRow | '', back?: SettingRow): Promise<void> {
    this.editing = row;
    this.problem = '';
    this.failure = null;
    await this.updateComplete;
    const to = row ? this.querySelector<HTMLElement>(`#as-${row}`) : back ? this.querySelector<HTMLElement>(`#as-edit-${back}`) : null;
    to?.focus();
  }

  /** one row's Save: that setting alone */
  async #saveRow(e: Event, s: OrgGetSettingsOutput, row: SettingRow): Promise<void> {
    const c = this.ctx;
    const ch = settingChange(s, row, formValues(e)['value'] ?? '');
    this.problem = 'problem' in ch ? ch.problem : '';
    if (!c || 'problem' in ch) return;
    const r = await this.act('save', ch.input, key => c.ops.orgUpdateSettings(ch.input, { idempotencyKey: key }));
    if (r) {
      this.toast('inst.admin.settings.saved');
      this.editing = '';
    }
    if (r || (this.failure as { code?: string } | null)?.code === 'state.stale_revision') await this.#data.reload();
    if (r) await this.#open('', row);
  }

  /** the defaults, kept as they are (the first save marks the setup's step done) */
  async #keep(s: OrgGetSettingsOutput): Promise<void> {
    const c = this.ctx;
    const ch = settingsChange(s, {
      timeZone: s.timeZone,
      locale: s.locale,
      currency: s.currency,
      lessonMinutes: String(s.lessonMinutes),
      freeCancelHours: String(s.freeCancelHours),
      weekStart: String(s.weekStart),
      subjects: s.subjects.join('\n'),
    });
    this.problem = 'problem' in ch ? ch.problem : '';
    if (!c || 'problem' in ch) return;
    const r = await this.act('keep', ch.input, key => c.ops.orgUpdateSettings(ch.input, { idempotencyKey: key }));
    if (r) this.toast('inst.admin.settings.saved');
    if (r || (this.failure as { code?: string } | null)?.code === 'state.stale_revision') await this.#data.reload();
  }

  /** a setting's value, in words */
  #value(s: OrgGetSettingsOutput, row: SettingRow): string {
    switch (row) {
      case 'locale':
        return this.t('inst.admin.lang.' + s.locale);
      case 'lessonMinutes':
        return this.t('inst.admin.settings.minutes', { n: s.lessonMinutes });
      case 'freeCancelHours':
        return this.t('inst.admin.settings.hoursBefore', { n: s.freeCancelHours });
      case 'weekStart':
        return this.t(s.weekStart === 7 ? 'inst.admin.settings.sunday' : 'inst.admin.settings.monday');
      case 'subjects':
        return s.subjects.length ? this.i18n.format.list(s.subjects) : this.t('inst.admin.settings.noSubjects');
      default:
        return s[row];
    }
  }

  /** the one control of a row's form (id as-<row>, name value) */
  #control(s: OrgGetSettingsOutput, row: SettingRow): TemplateResult {
    const id = 'as-' + row;
    const label = this.t('inst.admin.settings.' + row);
    switch (row) {
      case 'timeZone': {
        const zones = (Intl as unknown as { supportedValuesOf?(k: string): string[] }).supportedValuesOf?.('timeZone') ?? [];
        return field(
          id,
          label,
          html`<input id=${id} name="value" list="as-tzs" .value=${s.timeZone} autocomplete="off" required /><datalist id="as-tzs">
              ${zones.map(z => html`<option value=${z}></option>`)}
            </datalist>`,
        );
      }
      case 'locale':
        return field(
          id,
          label,
          html`<select id=${id} name="value">
            ${ORG_LOCALES.map(l => html`<option value=${l} ?selected=${l === s.locale}>${this.t('inst.admin.lang.' + l)}</option>`)}
          </select>`,
          this.t('inst.admin.settings.localeTip'),
        );
      case 'currency':
        return field(
          id,
          label,
          html`<input id=${id} name="value" .value=${s.currency} maxlength="3" autocomplete="off" required />`,
          this.t('inst.admin.settings.currencyTip'),
        );
      case 'lessonMinutes':
        return field(
          id,
          label,
          html`<input
            id=${id}
            name="value"
            type="number"
            inputmode="numeric"
            min=${ORG_LIMITS.minLessonMinutes}
            max=${ORG_LIMITS.maxLessonMinutes}
            .value=${String(s.lessonMinutes)}
          />`,
        );
      case 'freeCancelHours':
        return field(
          id,
          label,
          html`<input
            id=${id}
            name="value"
            type="number"
            inputmode="numeric"
            min="0"
            max=${ORG_LIMITS.maxCancelHours}
            .value=${String(s.freeCancelHours)}
          />`,
          this.t('inst.admin.settings.freeCancelTip'),
        );
      case 'weekStart':
        return field(
          id,
          label,
          html`<select id=${id} name="value">
            <option value="1" ?selected=${s.weekStart === 1}>${this.t('inst.admin.settings.monday')}</option>
            <option value="7" ?selected=${s.weekStart === 7}>${this.t('inst.admin.settings.sunday')}</option>
          </select>`,
        );
      case 'subjects':
        return field(
          id,
          label,
          html`<textarea id=${id} name="value" .value=${s.subjects.join('\n')}></textarea>`,
          this.t('inst.admin.settings.subjectsTip', { max: ORG_LIMITS.maxSubjects }),
        );
    }
  }

  #row(s: OrgGetSettingsOutput, row: SettingRow): TemplateResult {
    const open = this.editing === row;
    const label = this.t('inst.admin.settings.' + row);
    return html`<li class="ia-item as-row">
      <span class="as-split">
        <span class="as-kv"><span class="ia-muted" id=${'as-k-' + row}>${label}</span><b>${this.#value(s, row)}</b></span>
        ${
          open
            ? nothing
            : html`<button
                class="ia-btn as-edit"
                id=${'as-edit-' + row}
                type="button"
                aria-describedby=${'as-k-' + row}
                aria-expanded="false"
                ?disabled=${!!this.busy}
                @click=${() => void this.#open(row)}
              >
                ${icon('edit')}<span>${this.t('inst.admin.settings.edit')}</span>
              </button>`
        }
      </span>
      ${
        open
          ? html`<form @submit=${(e: Event) => void this.#saveRow(e, s, row)} novalidate>
              ${this.#control(s, row)}
              ${this.problem ? html`<p class="ia-err" role="alert">${this.t('inst.admin.settings.problem.' + this.problem)}</p>` : nothing}
              ${this.failed('save')}
              <div class="ia-actions">
                <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
                  ${icon('check')}<span>${this.t('inst.admin.settings.save')}</span>
                </button>
                <button class="ia-btn" type="button" @click=${() => void this.#open('', row)}>
                  ${icon('close')}<span>${this.t('inst.admin.settings.cancel')}</span>
                </button>
              </div>
            </form>`
          : nothing
      }
    </li>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin">
      <h1>${this.t('inst.admin.settings.title')}</h1>
      ${this.#data.render(
        this.i18n,
        s =>
          html`${
              s.saved
                ? nothing
                : html`<div class="ia-card as-keep">
                    <p class="ia-muted">${this.t('inst.admin.settings.defaults')}</p>
                    ${this.editing ? nothing : this.failed('keep')}
                    ${!this.editing && this.problem ? html`<p class="ia-err" role="alert">${this.t('inst.admin.settings.problem.' + this.problem)}</p>` : nothing}
                    <div class="ia-actions">
                      <button class="ia-btn ia-main" type="button" ?disabled=${!!this.busy} @click=${() => void this.#keep(s)}>
                        ${icon('check')}<span>${this.t('inst.admin.settings.keep')}</span>
                      </button>
                    </div>
                  </div>`
            }
            <ul class="ia-list as-rows">
              ${SETTING_ROWS.map(row => this.#row(s, row))}
            </ul>
            <div class="ia-actions as-terms">
              <a class="ia-btn" href=${c.href('admin.terms')}>${icon('edit')}<span>${this.t('inst.admin.terms.open')}</span></a>
              <span class="ia-muted"
                >${s.terms.length ? this.t('inst.admin.terms.count', { n: s.terms.length }) : this.t('inst.admin.terms.none')}</span
              >
            </div>`,
      )}
    </section>`;
  }
}
