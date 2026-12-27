/**
 * #/inst/grades — the grades area's home for every role (docs/adr/051): report.get_dashboard in its parts — the classes
 * the person learns in (own), each ward's classes (a guardian's), the classes they teach (teaching) and the whole tenant
 * (a manager's). Every tile is a number that opens its source; a tile about fewer than five learners says "hidden"; a
 * tile out of nothing (0 of 0) is left out; a final grade is written in its class's scale, as the gradebook writes it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { ReportGetDashboardOutput } from '../../../contracts/generated/ops-sdk.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { classTitles, GradesScreen, isStaff, linkBtn, tileView, type ScaleDef } from './inst-common.ts';
import { IN_SCALE, type Tile } from './inst-view.ts';

type Scales = ReadonlyMap<string, ScaleDef>;

/**
 * each class's scale, for the tiles that are a grade (the gradebook the tile opens says it), and its title as the book
 * names it (a class the person left is not listed, review 1 S2-17); a class it fails for keeps percent
 */
async function scalesOf(ctx: InstContext, dash: ReportGetDashboardOutput, titles: Map<string, string>): Promise<Scales> {
  const all = [...dash.own, ...dash.teaching, ...dash.wards.flatMap(w => w.classes)].flatMap(k => k.tiles);
  const inputs = new Map<string, Tile['source']['input']>();
  for (const t of all) {
    const classId = t.source.input.classId;
    if (classId && IN_SCALE.has(t.key) && t.source.op === 'grade.get_gradebook' && !inputs.has(classId))
      inputs.set(classId, t.source.input);
  }
  const out = new Map<string, ScaleDef>();
  await Promise.all(
    [...inputs].map(async ([classId, input]) => {
      // no scale (the read fails): the tile shows its share of the whole
      const book = await ctx.ops.gradeGetGradebook({ ...input, tenantId: ctx.tenant.id, classId }).catch(() => null);
      if (book?.scale) out.set(classId, book.scale.def as ScaleDef);
      if (book?.classTitle && !titles.has(classId)) titles.set(classId, book.classTitle);
    }),
  );
  return out;
}

export class GradesDashboard extends GradesScreen {
  #data = new InstLoad(this, async ctx => {
    const [dash, listed] = await Promise.all([ctx.ops.reportGetDashboard({ tenantId: ctx.tenant.id }), classTitles(ctx)]);
    await ctx.people.load(dash.wards.map(w => w.learnerId));
    const titles = new Map(listed);
    return { dash, titles, scales: await scalesOf(ctx, dash, titles) };
  });

  /** a set of tiles; `mine`: a learner's or a guardian's (their words for the work); a grade in its class's scale (S3-11) */
  #tiles(tiles: readonly Tile[], scales: Scales, mine = false): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<ul class="gr-tiles">
      ${tiles
        .filter(tile => tile.of !== 0)
        .map(tile => tileView((k, p) => this.t(k, p), this.i18n, c, tile, { mine, scale: scales.get(tile.source.input.classId ?? '') }))}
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
        ({ dash: d, titles, scales }) => html`
          ${
            d.tenant
              ? html`<section class="gr-sec gr-tenant">
                  <h2>${this.g('dash.tenant')}</h2>
                  ${this.#tiles(d.tenant.tiles, scales)}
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
                          <h3>${this.classTitle(titles, k.classId, k.title)}</h3>
                          <span class="ia-actions gr-links">
                            ${linkBtn(c.href('grades.book', { classId: k.classId }), 'book', this.g('book.short'))}
                            ${linkBtn(c.href('grades.outcomes', { classId: k.classId }), 'target', this.g('outcomes.short'))}
                          </span>
                        </div>
                        ${this.#tiles(k.tiles, scales)}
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
                        <h3>${this.classTitle(titles, k.classId, k.title)}</h3>
                        ${this.#tiles(k.tiles, scales, true)}
                      </article>`,
                  )}
                </section>`
              : nothing
          }
          ${d.wards.map(
            w =>
              html`<section class="gr-sec gr-ward" data-learner=${w.learnerId}>
                <h2>${this.g('dash.ward', { learner: this.who(w.learnerId) })}</h2>
                ${
                  w.classes.length
                    ? w.classes.map(
                        k =>
                          html`<article class="ia-card gr-sec" data-class=${k.classId}>
                            <h3>${this.classTitle(titles, k.classId, k.title)}</h3>
                            ${this.#tiles(k.tiles, scales, true)}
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
