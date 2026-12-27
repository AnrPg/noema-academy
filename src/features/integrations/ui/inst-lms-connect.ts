/**
 * #/inst/lms/connect[?platform=] — register a learning platform, or change one (docs/adr/103, the owner's choice B · Steps
 * in the LMS's own words, "can move and jump to any step any time"): which LMS; what to copy into it (the tool's addresses,
 * and where to click in that LMS); what to paste back, each field named as that LMS names it (ⓘ says what it is); then
 * save (integ.register_lti_platform). The first launch from the LMS tests sign-in, grades and class lists.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { IntegListLtiPlatformsOutput, IntegRegisterLtiPlatformOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { kindOfIssuer, LMS_KINDS, LmsScreen, PLATFORM_FIELDS, usualAddresses, type LmsKind, type PlatformField } from './inst-lms-kit.ts';

type Data = IntegListLtiPlatformsOutput;
const STEPS = ['kind', 'copy', 'paste', 'save'] as const;
type Values = Record<PlatformField, string>;

export class LmsConnect extends LmsScreen {
  static override properties = { ...LmsScreen.properties, step: { state: true }, kind: { state: true } };
  declare step: number;
  declare kind: LmsKind;
  #values: Values = { issuer: '', clientId: '', deploymentIds: '', authLoginUrl: '', authTokenUrl: '', jwksUrl: '' };
  #on = true;
  /** the platform changed (its id and the revision read), null for a new one */
  #was: { readonly platformId: string; readonly revision: number } | null = null;
  #saved: IntegRegisterLtiPlatformOutput | null = null;
  #cmd = new InstCommand(this);
  #data = new InstLoad(this, async ctx => {
    const d = await ctx.ops.integListLtiPlatforms({ tenantId: ctx.tenant.id });
    const id = ctx.query['platform'];
    const was = id ? (d.platforms.find(p => p.platformId === id) ?? null) : null;
    this.#was = was && { platformId: was.platformId, revision: was.revision };
    if (was) {
      this.#values = {
        issuer: was.issuer,
        clientId: was.clientId,
        deploymentIds: was.deploymentIds.join(', '),
        authLoginUrl: was.authLoginUrl ?? '',
        authTokenUrl: was.authTokenUrl ?? '',
        jwksUrl: was.jwksUrl ?? '',
      };
      this.#on = was.status === 'active';
      this.kind = kindOfIssuer(was.issuer);
      this.step = 2;
    }
    return d;
  });

  constructor() {
    super();
    this.step = 0;
    this.kind = 'moodle';
  }

  #go(i: number): void {
    this.step = Math.max(0, Math.min(STEPS.length - 1, i));
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('.lm-step h2')?.focus());
  }

  /**
   * a field's name: the platform's own (inst.lms.field.<kind>.<f>, the words of its English screens) in English, else
   * ours in the person's language, since a platform's localised screens use words we cannot know (review 1 S2-18)
   */
  #label(f: PlatformField): string {
    const own = this.#own(f);
    return own && this.#english() ? own : this.w('field.' + f);
  }

  /** the platform's own English name of a field, beside ours when the interface is in another language */
  #ownHint(f: PlatformField): TemplateResult | typeof nothing {
    const own = this.#own(f);
    return own && !this.#english()
      ? html`<span class="ia-muted lm-own">${this.w('kind.' + this.kind)} · <span lang="en">${own}</span></span>`
      : nothing;
  }

  #own(f: PlatformField): string {
    const key = `inst.lms.field.${this.kind}.${f}`;
    return this.i18n.has(key) ? this.t(key) : '';
  }

  #english(): boolean {
    return this.i18n.locale().split('-')[0] === 'en';
  }

  #missing(): PlatformField[] {
    const v = this.#values;
    return PLATFORM_FIELDS.filter(
      f => !v[f].trim() || (f !== 'clientId' && f !== 'deploymentIds' && f !== 'issuer' && !/^https:\/\/\S+$/.test(v[f].trim())),
    );
  }

  async #save(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const v = this.#values;
    const missing = this.#missing();
    if (missing.length) {
      this.#cmd.fail('save', this.w('save.missing', { fields: this.i18n.format.list(missing.map(f => this.#label(f))) }));
      return;
    }
    const input = {
      tenantId: c.tenant.id,
      ...(this.#was ? { platformId: this.#was.platformId, revision: this.#was.revision } : {}),
      issuer: v.issuer.trim(),
      clientId: v.clientId.trim(),
      authLoginUrl: v.authLoginUrl.trim(),
      authTokenUrl: v.authTokenUrl.trim(),
      jwksUrl: v.jwksUrl.trim(),
      deploymentIds: [
        ...new Set(
          v.deploymentIds
            .split(/[\s,]+/)
            .map(x => x.trim())
            .filter(Boolean),
        ),
      ],
      status: this.#on ? ('active' as const) : ('disabled' as const),
    };
    const r = await this.#cmd.run('save', input, key => c.ops.integRegisterLtiPlatform(input, { idempotencyKey: key }), this.explain);
    if (r) {
      this.#saved = r;
      this.#was = { platformId: r.platformId, revision: r.revision };
      this.requestUpdate();
    }
  }

  #stepNav(): TemplateResult {
    return html`<nav aria-label=${this.w('steps.label')}>
      <ol class="lm-steps">
        ${STEPS.map(
          (s, i) =>
            html`<li>
              <button
                type="button"
                class="ia-btn"
                data-step=${s}
                aria-current=${i === this.step ? 'step' : nothing}
                @click=${() => {
                  this.#go(i);
                }}
              >
                <span aria-hidden="true">${i + 1}</span><span>${this.w('steps.' + s)}</span>
              </button>
            </li>`,
        )}
      </ol>
    </nav>`;
  }

  #nav(back: boolean, next: string | null, run?: () => void): TemplateResult {
    return html`<div class="ia-actions">
      ${
        back
          ? html`<button
              type="button"
              class="ia-btn"
              @click=${() => {
                this.#go(this.step - 1);
              }}
            >
              ${icon('back')}<span>${this.w('steps.back')}</span>
            </button>`
          : nothing
      }
      ${
        next
          ? html`<button
              type="button"
              class="ia-btn"
              @click=${() => {
                if (run) run();
                else this.#go(this.step + 1);
              }}
            >
              <span>${next}</span>${icon('forward')}
            </button>`
          : nothing
      }
    </div>`;
  }

  #kindStep(): TemplateResult {
    return html`<h2 tabindex="-1">${this.w('kind.title')}</h2>
      <div class="lm-tiles" role="group" aria-label=${this.w('kind.title')}>
        ${LMS_KINDS.map(
          k =>
            html`<button
              type="button"
              class="ia-btn"
              data-kind=${k}
              aria-pressed=${k === this.kind ? 'true' : 'false'}
              @click=${() => {
                if (k !== this.kind) this.#saved = null;
                this.kind = k;
                this.#go(1);
              }}
            >
              ${this.w('kind.' + k)}
            </button>`,
        )}
      </div>`;
  }

  #copyStep(d: Data): TemplateResult {
    const t = d.tool;
    const lms = this.w('kind.' + this.kind);
    return html`<h2 tabindex="-1">${this.w('copy.title', { lms })}</h2>
      <p class="ia-muted">${this.w('where.' + this.kind)}</p>
      ${this.copyField('lm-c-login', this.w('tool.login'), t.loginUrl, this.w('tool.loginTip'))}
      ${this.copyField('lm-c-launch', this.w('tool.launch'), t.launchUrl, this.w('tool.launchTip'))}
      ${this.copyField('lm-c-deep', this.w('tool.deepLink'), t.deepLinkUrl, this.w('tool.deepLinkTip'))}
      ${this.copyField('lm-c-jwks', this.w('tool.jwks'), t.jwksUrl, this.w('tool.jwksTip'))} ${this.#nav(true, this.w('steps.done'))}`;
  }

  #pasteStep(): TemplateResult {
    const lms = this.w('kind.' + this.kind);
    const usual = usualAddresses(this.kind, this.#values.issuer);
    return html`<h2 tabindex="-1">${this.w('paste.title', { lms })}</h2>
      <form
        class="ia-list"
        @submit=${(e: Event) => {
          e.preventDefault();
          this.#go(3);
        }}
        @input=${(e: Event) => {
          const el = e.target as HTMLInputElement;
          const f = el.name as PlatformField;
          if ((PLATFORM_FIELDS as readonly string[]).includes(f)) this.#values[f] = el.value;
          if (f === 'issuer') this.requestUpdate(); // the usual addresses follow the issuer
          if (el.name === 'on') this.#on = el.checked;
          this.#cmd.clear();
          this.#saved = null; // a change after a save is saved again (review 1 S2-14)
        }}
      >
        ${PLATFORM_FIELDS.map(
          f =>
            html`<div class="ia-field">
              <span class="ia-row"><label for=${'lm-f-' + f}>${this.#label(f)}</label>${instTip(k => this.t(k), this.w('tip.' + f))}</span>
              ${this.#ownHint(f)}
              <input
                id=${'lm-f-' + f}
                name=${f}
                .value=${this.#values[f]}
                autocomplete="off"
                spellcheck="false"
                inputmode=${f === 'clientId' || f === 'deploymentIds' ? 'text' : 'url'}
              />
            </div>`,
        )}
        ${
          usual
            ? html`<button
                type="button"
                class="ia-btn"
                @click=${() => {
                  Object.assign(this.#values, usual);
                  this.requestUpdate();
                }}
              >
                ${icon('spark')}<span>${this.w('paste.usual', { lms })}</span>
              </button>`
            : nothing
        }
        ${
          this.#was
            ? html`<label class="lm-check"
                ><input type="checkbox" name="on" .checked=${this.#on} /><span>${this.w('paste.on')}</span></label
              >`
            : nothing
        }
        ${this.#nav(true, this.w('steps.next'), () => {
          this.#go(3);
        })}
      </form>`;
  }

  #saveStep(): TemplateResult {
    const c = this.ctx;
    const lms = this.w('kind.' + this.kind);
    const missing = this.#missing();
    if (this.#saved && c)
      return html`<h2 tabindex="-1">${this.w('saved.title')}</h2>
        <ul class="ia-list">
          <li class="ia-item">
            <span class="ia-row">${icon('check')}<b>${this.w('saved.registered', { lms })}</b></span>
          </li>
          <li class="ia-item">
            <span class="ia-row">${icon('info')}<b>${this.w('saved.next', { lms })}</b></span>
            <span class="ia-muted">${this.w('saved.nextDetail')}</span>
          </li>
        </ul>
        <div class="ia-actions">
          <a class="ia-btn" href=${c.href('lms.home')}>${icon('forward')}<span>${this.w('saved.toHome')}</span></a>
        </div>`;
    return html`<h2 tabindex="-1">${this.w('save.title')}</h2>
      <ul class="ia-list">
        ${PLATFORM_FIELDS.map(f => {
          const bad = missing.includes(f);
          return html`<li class="ia-item">
            <span class="ia-row"
              >${icon(bad ? 'alert' : 'check')}<b>${this.#label(f)}</b>${bad ? html`<span class="ia-pill lm-warn">${this.w('save.missingOne')}</span>` : nothing}</span
            >
            ${bad ? nothing : html`<span class="ia-muted">${this.#values[f]}</span>`}
          </li>`;
        })}
      </ul>
      ${this.#cmd.failure('save')}
      <div class="ia-actions">
        <button
          type="button"
          class="ia-btn"
          @click=${() => {
            this.#go(2);
          }}
        >
          ${icon('back')}<span>${this.w('steps.back')}</span>
        </button>
        <button
          type="button"
          class="ia-btn lm-save"
          ?disabled=${!!this.#cmd.busy}
          @click=${() => {
            void this.#save();
          }}
        >
          ${icon('check')}<span>${this.w(this.#was ? 'save.change' : 'save.button', { lms })}</span>
        </button>
      </div>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-lms lm-connect">
      <div class="ia-head"><h1>${this.w(this.#was ? 'connect.editTitle' : 'connect.title')}</h1></div>
      ${this.#data.render(
        this.i18n,
        d =>
          html`${this.#stepNav()}
            <div class="ia-card lm-step" data-step=${STEPS[this.step]}>
              ${
                this.step === 0
                  ? this.#kindStep()
                  : this.step === 1
                    ? this.#copyStep(d)
                    : this.step === 2
                      ? this.#pasteStep()
                      : this.#saveStep()
              }
            </div>`,
      )}
    </section>`;
  }
}
