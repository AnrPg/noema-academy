/**
 * #/inst/admin/start — "Start teaching" (docs/adr/107): any signed-in person, a learner too, opens their own tutoring
 * practice (org.create_tenant, kind `tutor`: self-serve, up to 30 people, docs/adr/014 Δ11) and becomes its owner. The
 * person's other memberships stay as they are: one account learns in a school and teaches in its own practice, and the
 * space switcher moves between them (docs/adr/073). After the practice is made, the area reads the memberships again,
 * chooses the new practice and opens its setup checklist.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { AdminScreen, field, formValues } from './inst-admin-kit.ts';

/** the ISO 3166-1 codes the browser names (A–Z × A–Z, without the groupings and private-use codes) */
const NOT_COUNTRIES = new Set(['EU', 'EZ', 'UN', 'QO', 'ZZ', 'XA', 'XB']);
function countries(locale: string): readonly { readonly code: string; readonly name: string }[] {
  let names: Intl.DisplayNames;
  try {
    names = new Intl.DisplayNames([locale, 'en'], { type: 'region', fallback: 'none' });
  } catch {
    return [];
  }
  const out: { code: string; name: string }[] = [];
  const A = 65;
  for (let i = 0; i < 26; i++)
    for (let j = 0; j < 26; j++) {
      const code = String.fromCharCode(A + i, A + j);
      if (NOT_COUNTRIES.has(code)) continue;
      const name = names.of(code);
      if (name && name !== code) out.push({ code, name });
    }
  return out.sort((a, b) => a.name.localeCompare(b.name, locale));
}

/** the region of a language tag ("el" → GR), null when it is not a tag or names none */
function regionOf(tag: string): string | null {
  if (!/^[A-Za-z]{2,3}([-_][A-Za-z0-9]{2,8})*$/.test(tag)) return null;
  const r = new Intl.Locale(tag.replace(/_/g, '-')).maximize().region;
  return r && /^[A-Z]{2}$/.test(r) ? r : null;
}

/** the country of the interface language or the browser ("el-GR" → GR), else Greece */
export function guessCountry(tags: readonly string[]): string {
  for (const t of tags) {
    const r = regionOf(t);
    if (r) return r;
  }
  return 'GR';
}

export class AdminStart extends AdminScreen {
  async #start(e: Event): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const v = formValues(e);
    const input = { kind: 'tutor' as const, name: v['name'] ?? '', country: (v['country'] ?? '').toUpperCase() };
    const made = await this.act('start', input, idempotencyKey => c.ops.orgCreateTenant(input, { idempotencyKey }));
    if (!made) return;
    this.toast('inst.admin.start.done', { name: made.name });
    await c.refresh(made.id);
    c.go(c.href('admin.setup'));
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const locale = this.i18n.locale();
    const nav = this.ownerDocument.defaultView?.navigator;
    const guess = guessCountry([locale, ...(nav?.languages ?? [])]);
    const list = countries(locale);
    const teaching = c.tenants.filter(t => t.kind === 'tutor' && t.roles.some(r => r === 'owner' || r === 'admin' || r === 'teacher'));
    return html`<section class="ia-page ia-admin">
      <h1>${this.t('inst.admin.start.title')}</h1>
      <p class="ia-muted">${this.t('inst.admin.start.lead')}</p>
      ${
        teaching.length
          ? html`<p class="ia-card">${this.t('inst.admin.start.already', { names: teaching.map(t => t.name).join(', ') })}</p>`
          : nothing
      }
      <form class="ia-card" @submit=${(e: Event) => void this.#start(e)}>
        ${field(
          'st-name',
          this.t('inst.admin.start.name'),
          html`<input id="st-name" name="name" maxlength="120" required autocomplete="organization" />`,
          this.t('inst.admin.start.nameTip'),
        )}
        ${field(
          'st-country',
          this.t('inst.admin.start.country'),
          list.length
            ? html`<select id="st-country" name="country" required>
                ${list.map(x => html`<option value=${x.code} ?selected=${x.code === guess}>${x.name}</option>`)}
              </select>`
            : html`<input id="st-country" name="country" required maxlength="2" pattern="[A-Za-z]{2}" .value=${guess} />`,
          this.t('inst.admin.start.countryTip'),
        )}
        <p class="ia-muted">${this.t('inst.admin.start.roles')}</p>
        ${this.failed('start')}
        <div class="ia-actions">
          <button type="submit" class="ia-btn ia-main" ?disabled=${!!this.busy}>
            ${icon('forward')}<span>${this.t('inst.admin.start.go')}</span>
          </button>
        </div>
      </form>
    </section>`;
  }
}
