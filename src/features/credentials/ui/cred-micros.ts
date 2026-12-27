/**
 * #/inst/cred — the micro-credentials (a school's or a centre's "badges"; docs/adr/104, 103): each with how it is
 * awarded, how many were issued and wait for review; open one to define it, award it from there; New starts a definition.
 * Retired ones in a fold.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { CredScreen, type Micro } from './cred-kit.ts';

export class CredMicros extends CredScreen {
  #data = new InstLoad(this, ctx => ctx.ops.credListMicro({ tenantId: ctx.tenant.id }));

  #item(m: Micro): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const line = [
      this.w('mode.' + m.awardMode),
      m.ects ? this.w('ects', { n: this.num(m.ects) }) : '',
      this.w('micros.issued', { n: m.issued ?? 0 }),
    ].filter(Boolean);
    return html`<li>
      <a class="ia-item cr-micro" href=${c.href('cred.micro', { microId: m.id })} data-micro=${m.id}>
        <span class="ia-row p5-split">
          <b>${m.name}</b>
          ${m.held ? html`<span class="ia-pill p5-warn">${this.w('micros.held', { n: m.held })}</span>` : nothing}
        </span>
        <span class="ia-muted">${line.join(' · ')}</span>
      </a>
    </li>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-p5 cr-micros">
      <div class="ia-head">
        <h1>${this.micro('micros.title')}</h1>
        <a class="ia-btn p5-main cr-new" href=${c.href('cred.micro', { microId: 'new' })}
          >${icon('plus')}<span>${this.w('micros.new')}</span></a
        >
      </div>
      <p class="ia-muted">${this.micro('micros.lead')}</p>
      ${this.#data.render(
        this.i18n,
        r => {
          const live = r.micros.filter(m => m.status === 'active');
          const retired = r.micros.filter(m => m.status === 'retired');
          return html`<ul class="ia-list">
              ${live.map(m => this.#item(m))}
            </ul>
            ${
              retired.length
                ? html`<details>
                    <summary>${this.w('micros.retired', { n: retired.length })}</summary>
                    <ul class="ia-list">
                      ${retired.map(m => this.#item(m))}
                    </ul>
                  </details>`
                : nothing
            }`;
        },
        { when: r => !r.micros.length, text: this.micro('micros.none') },
      )}
    </section>`;
  }
}
