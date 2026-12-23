/**
 * #/inst — the area's home (docs/adr/054): the tenant now chosen, the person's roles in it, and what is there for those
 * roles (the nav entries of the registry with their one line). Until an area has screens, a line per role says what
 * will be there.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { Role } from '../../../contracts/tenancy.ts';
import { icon } from '../../kit/icons.ts';
import { instEmpty, InstScreen } from './kit.ts';
import type { InstScreenDef } from './registry.ts';

export class NoemaInstHome extends InstScreen {
  static override properties = { ...InstScreen.properties, entries: { attribute: false } };
  /** the nav entries the person sees (the area sets them) */
  declare entries: readonly InstScreenDef[];

  constructor() {
    super();
    this.entries = [];
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const own = this.entries.filter(e => e.area !== 'home');
    const roles: readonly Role[] = c.tenant.roles;
    return html`<section class="ia-page ia-home">
      <div class="ia-head">
        <h1>${c.tenant.name}</h1>
        <span class="ia-row"
          >${c.tenant.kind ? html`<span class="ia-pill ia-kind">${this.t('inst.kind.' + c.tenant.kind)}</span>` : nothing}${roles.map(
            r => html`<span class="ia-pill ia-role">${this.t('inst.role.' + r)}</span>`,
          )}</span
        >
      </div>
      ${
        own.length
          ? html`<h2>${this.t('inst.home.lead')}</h2>
              <ul class="ia-list">
                ${own.map(
                  e =>
                    html`<li>
                      <a class="ia-item" href=${c.href(e.id)}
                        ><span class="ia-row"
                          ><span class="ia-ico" aria-hidden="true">${icon(e.nav?.icon ?? 'forward')}</span
                          ><b>${this.t(e.nav?.label ?? e.title)}</b></span
                        >${e.nav?.sub ? html`<span class="ia-muted">${this.t(e.nav.sub)}</span>` : nothing}</a
                      >
                    </li>`,
                )}
              </ul>`
          : html`${instEmpty(this.t('inst.home.soon'))}
              <ul class="ia-list">
                ${roles.map(r => html`<li class="ia-card ia-muted">${this.t('inst.home.role.' + r)}</li>`)}
              </ul>`
      }
    </section>`;
  }
}
