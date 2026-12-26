/**
 * #/inst/school/branding — "Branding and domain" (the owner's choice C: three steps; docs/adr/075). 1 · Look: the logo
 * (a file of the vault or an https address) and one accent colour, its contrast shown as it is picked (the server refuses
 * an accent under 4.5:1 and suggests a darker one). 2 · Address (optional): the school's own web address and the DNS
 * record that proves it, checked on request — the school's IT or the Noema Academy team can add it; Skip goes on.
 * 3 · Preview: the name and a button in the accent beside the note that each person's character and theme stay theirs.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { PlatformGetBrandingOutput } from '../../../contracts/generated/ops-sdk.ts';
import { field, pill, SchoolScreen, stepList } from './school-kit.ts';

type Branding = PlatformGetBrandingOutput;

/** the relative luminance of a colour '#rrggbb' (WCAG 2.1) */
const lum = (hex: string): number => {
  const ch = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = ch.map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** the contrast of two colours, 1 to 21 */
export const contrast = (a: string, b: string): number => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

export class SchoolBrand extends SchoolScreen {
  static override properties = { ...SchoolScreen.properties, step: { state: true }, accent: { state: true }, logo: { state: true } };
  declare step: number;
  declare accent: string;
  declare logo: string;
  #for = -1;
  #data = new InstLoad(this, ctx => ctx.ops.platformGetBranding({ tenantId: ctx.tenant.id }));

  constructor() {
    super();
    this.step = 0;
    this.accent = '#1f6f8b';
    this.logo = '';
  }

  #sync(b: Branding): void {
    if (this.#for === b.revision) return;
    this.#for = b.revision;
    if (b.accent) this.accent = b.accent;
    this.logo = b.logo ?? '';
  }

  async #saveLook(e: Event, c: InstContext, b: Branding): Promise<void> {
    e.preventDefault();
    const input = {
      tenantId: c.tenant.id,
      revision: b.revision,
      accent: this.accent,
      ...(this.logo.trim() ? { logo: this.logo.trim() } : {}),
      ...(!this.logo.trim() && b.logo ? { clear: ['logo' as const] } : {}),
    };
    const r = await this.act('look', input, key => c.ops.platformSetBranding(input, { idempotencyKey: key }));
    if (r) {
      await this.#data.reload();
      this.step = 1;
    }
  }

  async #saveDomain(e: Event, c: InstContext, b: Branding): Promise<void> {
    e.preventDefault();
    const raw = new FormData(e.target as HTMLFormElement).get('domain');
    const domain = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (!domain) {
      this.step = 2;
      return;
    }
    const input = { tenantId: c.tenant.id, revision: b.revision, domain };
    const r = await this.act('domain', input, key => c.ops.platformSetBranding(input, { idempotencyKey: key }));
    if (r) await this.#data.reload();
  }

  async #verify(c: InstContext): Promise<void> {
    const input = { tenantId: c.tenant.id };
    const r = await this.act('verify', input, key => c.ops.platformVerifyDomain(input, { idempotencyKey: key }));
    if (r) {
      this.toast(r.domainStatus === 'verified' ? 'inst.school.brand.verified' : 'inst.school.brand.notYet');
      await this.#data.reload();
    }
  }

  #look(c: InstContext, b: Branding): TemplateResult {
    const onAccent = contrast(this.accent, '#ffffff');
    const fmt = (n: number): string => this.i18n.format.number(n, { maximumFractionDigits: 1 });
    return html`<form @submit=${(e: Event) => void this.#saveLook(e, c, b)} novalidate>
      <h2>${this.t('inst.school.brand.lookTitle')}</h2>
      <div class="sc-two">
        ${field(
          'sb-logo',
          this.t('inst.school.brand.logo'),
          html`<input
            id="sb-logo"
            name="logo"
            type="url"
            inputmode="url"
            placeholder="https://"
            .value=${this.logo}
            @input=${(e: Event) => {
              this.logo = (e.target as HTMLInputElement).value;
            }}
          />`,
          this.t('inst.school.brand.logoTip'),
        )}
        ${field(
          'sb-accent',
          this.t('inst.school.brand.accent'),
          html`<input
            id="sb-accent"
            class="sb-accent"
            name="accent"
            type="color"
            .value=${this.accent}
            @input=${(e: Event) => {
              this.accent = (e.target as HTMLInputElement).value;
              this.forget();
            }}
          />`,
          this.t('inst.school.brand.accentTip'),
        )}
      </div>
      <p class="sc-note sb-contrast">
        ${onAccent >= 4.5 ? pill(this.t('inst.school.brand.contrastOk', { ratio: fmt(onAccent) }), 'ok') : pill(this.t('inst.school.brand.contrastLow', { ratio: fmt(onAccent) }), 'warn')}
      </p>
      ${this.failed('look')}
      <div class="ia-actions">
        <button type="submit" class="ia-btn ia-main sb-next" ?disabled=${!!this.busy}>
          ${icon('forward')}<span>${this.t('inst.school.brand.next')}</span>
        </button>
      </div>
    </form>`;
  }

  #address(c: InstContext, b: Branding): TemplateResult {
    const st = b.domainStatus;
    return html`<form @submit=${(e: Event) => void this.#saveDomain(e, c, b)} novalidate>
      <h2>${this.t('inst.school.brand.addressTitle')} <span class="ia-muted">${this.t('inst.school.brand.optional')}</span></h2>
      <p class="sc-note">${icon('info')}<span>${this.t('inst.sso.domain.ask_it')}</span></p>
      ${field('sb-domain', this.t('inst.school.brand.domain'), html`<input id="sb-domain" name="domain" .value=${b.domain ?? ''} placeholder="learn.school.example" autocomplete="off" />`)}
      ${
        b.domain && b.record
          ? html`<div class="ia-card sb-record">
              <span class="as-split"
                ><b>${b.domain}</b
                >${pill(this.t('inst.school.brand.status.' + st), st === 'verified' ? 'ok' : st === 'pending' ? 'warn' : '')}</span
              >
              ${
                st === 'verified'
                  ? nothing
                  : html`<p class="ia-muted">${this.t('inst.school.brand.recordLead')}</p>
                      <div class="sc-code">${b.record.type} ${b.record.name} → ${b.record.value}</div>
                      <div class="ia-actions">
                        <button type="button" class="ia-btn sb-check" ?disabled=${!!this.busy} @click=${() => void this.#verify(c)}>
                          ${icon('regenerate')}<span>${this.t('inst.school.brand.check')}</span>
                        </button>
                      </div>`
              }
            </div>`
          : nothing
      }
      ${this.failed('domain', 'verify')}
      <div class="ia-actions">
        <button type="button" class="ia-btn" @click=${() => (this.step = 0)}>
          ${icon('prev')}<span>${this.t('inst.school.brand.back')}</span>
        </button>
        <button type="submit" class="ia-btn sb-savedomain" ?disabled=${!!this.busy}>
          ${icon('check')}<span>${this.t('inst.school.brand.saveDomain')}</span>
        </button>
        <button type="button" class="ia-btn ia-main sb-skip" @click=${() => (this.step = 2)}>
          ${icon('forward')}<span>${this.t(b.domain ? 'inst.school.brand.next' : 'inst.school.brand.skip')}</span>
        </button>
      </div>
    </form>`;
  }

  #preview(c: InstContext, b: Branding): TemplateResult {
    const acc = b.accent ?? this.accent;
    return html`<h2>${this.t('inst.school.brand.previewTitle')}</h2>
      <div class="ia-card sb-preview">
        <span class="ia-row">
          ${b.logo && /^https:/.test(b.logo) ? html`<img class="sb-logo" src=${b.logo} alt=${this.t('inst.school.brand.logoAlt', { name: c.tenant.name })} />` : html`<span class="sc-ico">${icon('school')}</span>`}
          <b class="sb-name" style="color:${acc}">${c.tenant.name}</b>
        </span>
        <span><span class="sb-btn" style="background:${acc}">${this.t('inst.school.brand.sampleButton')}</span></span>
        ${b.domain ? html`<span class="ia-muted">${b.domain} · ${this.t('inst.school.brand.status.' + b.domainStatus)}</span>` : nothing}
      </div>
      <p class="sc-note">${icon('info')}<span>${this.t('inst.school.branding.own_theme')}</span></p>
      <div class="ia-actions">
        <button type="button" class="ia-btn" @click=${() => (this.step = 1)}>
          ${icon('prev')}<span>${this.t('inst.school.brand.back')}</span>
        </button>
        <button
          type="button"
          class="ia-btn ia-main sb-done"
          @click=${() => {
            this.toast('inst.school.brand.done');
            this.step = 0;
          }}
        >
          ${icon('check')}<span>${this.t('inst.school.brand.finish')}</span>
        </button>
      </div>`;
  }

  #page(c: InstContext, b: Branding): TemplateResult {
    this.#sync(b);
    const names = [this.t('inst.school.brand.stepLook'), this.t('inst.school.brand.stepAddress'), this.t('inst.school.brand.stepPreview')];
    return html`<div class="ia-head">
        <span class="ia-row"
          ><h1 tabindex="-1">${this.t('inst.school.brand.title')}</h1>
          ${instTip(this.t.bind(this), this.t('inst.school.brand.tip'))}</span
        >
      </div>
      ${stepList(this.t('inst.school.brand.steps'), names, this.step)}
      <div class="sb-step" data-step=${this.step}>
        ${this.step === 0 ? this.#look(c, b) : this.step === 1 ? this.#address(c, b) : this.#preview(c, b)}
      </div>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin sc-page sb-page">${this.#data.render(this.i18n, b => this.#page(c, b))}</section>`;
  }
}
