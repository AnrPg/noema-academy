/**
 * #/inst/grades — the grades area's home for every role (docs/adr/051): report.get_dashboard in its parts — the classes
 * the person learns in (own), each ward's classes (a guardian's), the classes they teach (teaching) and the whole tenant
 * (a manager's). Every tile is a number that opens its source; a tile about fewer than five learners says "hidden".
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { classTitles, GradesScreen, isStaff, linkBtn, tileView } from './inst-common.ts';
import type { Tile } from './inst-view.ts';

export class GradesDashboard extends GradesScreen {
  #data = new InstLoad(this, async ctx => {
    const [dash, titles] = await Promise.all([ctx.ops.reportGetDashboard({ tenantId: ctx.tenant.id }), classTitles(ctx)]);
    return { dash, titles };
  });

  #tiles(tiles: readonly Tile[]): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<ul class="gr-tiles">
      ${tiles.map(tile => tileView((k, p) => this.t(k, p), this.i18n, c, tile))}
    </ul>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const staff = isStaff(c);
    return html`<section class="ia-page ia-grades gr-dash">
      <div class="ia-head">
        <h1>${this.g('dash.title')}</h1>
        <span class="ia-actions gr-links">
          ${linkBtn(c.href('grades.board'), 'list', this.g('board.title'))}
          ${staff ? linkBtn(c.href('grades.quality'), 'flag', this.g('quality.title')) : nothing}
        </span>
      </div>
      ${this.#data.render(
        this.i18n,
        ({ dash: d, titles }) => html`
          ${
            d.tenant
              ? html`<section class="gr-sec gr-tenant">
                  <h2>${this.g('dash.tenant')}</h2>
                  ${this.#tiles(d.tenant.tiles)}
                </section>`
              : nothing
          }
          ${
            d.teaching.length
              ? html`<section class="gr-sec gr-teaching">
                  <h2>${this.g('dash.teaching')}</h2>
                  ${d.teaching.map(
                    k =>
                      html`<article class="ia-card gr-sec" data-class=${k.classId}>
                        <div class="ia-head">
                          <h3>${this.classTitle(titles, k.classId)}</h3>
                          <span class="ia-actions gr-links">
                            ${linkBtn(c.href('grades.book', { classId: k.classId }), 'book', this.g('book.short'))}
                            ${linkBtn(c.href('grades.outcomes', { classId: k.classId }), 'target', this.g('outcomes.short'))}
                          </span>
                        </div>
                        ${this.#tiles(k.tiles)}
                      </article>`,
                  )}
                </section>`
              : nothing
          }
          ${
            d.own.length
              ? html`<section class="gr-sec gr-own">
                  <h2>${this.g('dash.own')}</h2>
                  ${d.own.map(
                    k =>
                      html`<article class="ia-card gr-sec" data-class=${k.classId}>
                        <h3>${this.classTitle(titles, k.classId)}</h3>
                        ${this.#tiles(k.tiles)}
                      </article>`,
                  )}
                </section>`
              : nothing
          }
          ${d.wards.map(
            w =>
              html`<section class="gr-sec gr-ward" data-learner=${w.learnerId}>
                <h2>${this.g('dash.ward', { learner: w.learnerId })}</h2>
                ${
                  w.classes.length
                    ? w.classes.map(
                        k =>
                          html`<article class="ia-card gr-sec" data-class=${k.classId}>
                            <h3>${this.classTitle(titles, k.classId)}</h3>
                            ${this.#tiles(k.tiles)}
                          </article>`,
                      )
                    : html`<p class="ia-muted">${this.g('dash.wardEmpty')}</p>`
                }
              </section>`,
          )}
        `,
        {
          when: ({ dash: d }) => !d.tenant && !d.teaching.length && !d.own.length && !d.wards.length,
          text: this.g('dash.empty'),
        },
      )}
    </section>`;
  }
}
