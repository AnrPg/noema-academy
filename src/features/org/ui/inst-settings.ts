/**
 * #/inst/admin/settings — the practice's settings (docs/adr/049): time zone, language, currency, lesson length, free
 * cancellation, week start, subjects. Saved from the revision read (a newer one on the server: read again and retry).
 */
import { html, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { OrgGetSettingsOutput, OrgUpdateSettingsInput } from '../../../contracts/generated/ops-sdk.ts';
import { cleanSubjects, ORG_LIMITS, ORG_LOCALES, settingsProblem } from '../domain/settings.ts';
import { AdminScreen, field, formValues } from './inst-admin-kit.ts';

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

export class AdminSettings extends AdminScreen {
  static override properties = { ...AdminScreen.properties, problem: { state: true } };
  declare problem: string;
  #data = new InstLoad(this, ctx => ctx.ops.orgGetSettings({ tenantId: ctx.tenant.id }));

  constructor() {
    super();
    this.problem = '';
  }

  async #save(e: Event, s: OrgGetSettingsOutput): Promise<void> {
    const c = this.ctx;
    const ch = settingsChange(s, formValues(e));
    this.problem = 'problem' in ch ? ch.problem : '';
    if (!c || 'problem' in ch) return;
    const r = await this.act('save', ch.input, key => c.ops.orgUpdateSettings(ch.input, { idempotencyKey: key }));
    if (r) this.toast('inst.admin.settings.saved');
    if (r || (this.failure as { code?: string } | null)?.code === 'state.stale_revision') await this.#data.reload();
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const zones = (Intl as unknown as { supportedValuesOf?(k: string): string[] }).supportedValuesOf?.('timeZone') ?? [];
    return html`<section class="ia-page ia-admin">
      <h1>${this.t('inst.admin.settings.title')}</h1>
      ${this.#data.render(
        this.i18n,
        s =>
          html`<form @submit=${(e: Event) => void this.#save(e, s)} novalidate>
            <p class="ia-muted">${this.t(s.saved ? 'inst.admin.settings.lead' : 'inst.admin.settings.defaults')}</p>
            <div class="ia-grid">
              ${field(
                'as-tz',
                this.t('inst.admin.settings.timeZone'),
                html`<input id="as-tz" name="timeZone" list="as-tzs" .value=${s.timeZone} autocomplete="off" required /><datalist
                    id="as-tzs"
                  >
                    ${zones.map(z => html`<option value=${z}></option>`)}
                  </datalist>`,
              )}
              ${field(
                'as-locale',
                this.t('inst.admin.settings.locale'),
                html`<select id="as-locale" name="locale">
                  ${ORG_LOCALES.map(l => html`<option value=${l} ?selected=${l === s.locale}>${this.t('inst.admin.lang.' + l)}</option>`)}
                </select>`,
                this.t('inst.admin.settings.localeTip'),
              )}
              ${field(
                'as-cur',
                this.t('inst.admin.settings.currency'),
                html`<input id="as-cur" name="currency" .value=${s.currency} maxlength="3" autocomplete="off" />`,
                this.t('inst.admin.settings.currencyTip'),
              )}
              ${field(
                'as-min',
                this.t('inst.admin.settings.lessonMinutes'),
                html`<input
                  id="as-min"
                  name="lessonMinutes"
                  type="number"
                  inputmode="numeric"
                  min=${ORG_LIMITS.minLessonMinutes}
                  max=${ORG_LIMITS.maxLessonMinutes}
                  .value=${String(s.lessonMinutes)}
                />`,
              )}
              ${field(
                'as-cancel',
                this.t('inst.admin.settings.freeCancelHours'),
                html`<input
                  id="as-cancel"
                  name="freeCancelHours"
                  type="number"
                  inputmode="numeric"
                  min="0"
                  max=${ORG_LIMITS.maxCancelHours}
                  .value=${String(s.freeCancelHours)}
                />`,
                this.t('inst.admin.settings.freeCancelTip'),
              )}
              ${field(
                'as-week',
                this.t('inst.admin.settings.weekStart'),
                html`<select id="as-week" name="weekStart">
                  <option value="1" ?selected=${s.weekStart === 1}>${this.t('inst.admin.settings.monday')}</option>
                  <option value="7" ?selected=${s.weekStart === 7}>${this.t('inst.admin.settings.sunday')}</option>
                </select>`,
              )}
            </div>
            ${field(
              'as-subjects',
              this.t('inst.admin.settings.subjects'),
              html`<textarea id="as-subjects" name="subjects" .value=${s.subjects.join('\n')}></textarea>`,
              this.t('inst.admin.settings.subjectsTip', { max: ORG_LIMITS.maxSubjects }),
            )}
            ${this.problem ? html`<p class="ia-admin-err" role="alert">${this.t('inst.admin.settings.problem.' + this.problem)}</p>` : ''}
            ${this.failed()}
            <div class="ia-actions">
              <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
                ${icon('check')}<span>${this.t('inst.admin.settings.save')}</span>
              </button>
            </div>
          </form>`,
      )}
    </section>`;
  }
}
