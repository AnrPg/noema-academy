/**
 * #/inst/exams/:examId/variants — the variants of an exam (docs/adr/087; the owner's choice A "Two variants side by side",
 * with B and C built): pair — two variants' items for one cell of the blueprint next to each other with why they are
 * equivalent (assess.compare_variants), another pair, the previous and next cell; proof — how the variants differ
 * (assess.configure_delivery) with the table that proves each fills the blueprint with the same points (get_variant_report)
 * and Make variants (generate_variants); preview — the paper as one learner gets it (preview_variant).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { AssessCompareVariantsOutput, AssessPreviewVariantOutput } from '../../../contracts/generated/ops-sdk.ts';
import { ExamScreen, pill, table } from './inst-common.ts';
import { pickView, VIEWS } from './inst-view.ts';

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    examId = ctx.params['examId'] ?? '';
  const [got, report] = await Promise.all([ctx.ops.assessGet({ tenantId, examId }), ctx.ops.assessGetVariantReport({ tenantId, examId })]);
  await ctx.people.load(got.sittings.map(s => s.learnerId));
  return { got, report };
}

type Item = AssessPreviewVariantOutput['items'][number];

export class ExamVariants extends ExamScreen {
  static override properties = {
    ...ExamScreen.properties,
    pair: { state: true },
    cell: { state: true },
    second: { state: true },
    paper: { state: true },
    learner: { state: true },
  };
  declare pair: AssessCompareVariantsOutput | null;
  declare cell: number;
  declare second: number;
  declare paper: AssessPreviewVariantOutput | null;
  declare learner: string;
  #data = new InstLoad(this, load);
  #asked = '';

  constructor() {
    super();
    this.pair = null;
    this.cell = 0;
    this.second = 1;
    this.paper = null;
    this.learner = '';
  }

  async #compare(ids: readonly string[]): Promise<void> {
    const c = this.ctx;
    const a = ids[0],
      b = ids[this.second % ids.length];
    if (!c || !a || !b || a === b) return;
    const key = a + b;
    if (this.#asked === key) return;
    this.#asked = key;
    this.pair = await c.ops.assessCompareVariants({ tenantId: c.tenant.id, examId: this.examId, a, b }).catch(() => null);
  }

  async #preview(learnerId: string): Promise<void> {
    const c = this.ctx;
    if (!c || !learnerId) return;
    this.learner = learnerId;
    this.paper = await c.ops.assessPreviewVariant({ tenantId: c.tenant.id, examId: this.examId, learnerId }).catch(() => null);
  }

  #make(ev: SubmitEvent, revision: number): void {
    ev.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = new FormData(ev.currentTarget as HTMLFormElement);
    const delivery = {
      mode: f.get('parametric') ? ('parametric' as const) : ('selection' as const),
      shuffleItems: !!f.get('shuffleItems'),
      shuffleOptions: !!f.get('shuffleOptions'),
    };
    const input = { tenantId: c.tenant.id, examId: this.examId, revision, delivery };
    void this.act('make', input, async key => {
      const d = await c.ops.assessConfigureDelivery(input, { idempotencyKey: key });
      return c.ops.assessGenerateVariants(
        { tenantId: c.tenant.id, examId: this.examId, revision: d.revision },
        { idempotencyKey: key + '-g' },
      );
    }).then(r => {
      if (!r) return;
      c.toast(this.x('variants.made', { n: r.report.variants.length }));
      this.#asked = '';
      void this.#data.reload();
    });
  }

  #item(i: Item | undefined): TemplateResult {
    if (!i) return html`<span class="ia-muted">—</span>`;
    return html`<b>${i.stem ?? ''}</b>${i.options?.length ? html`<span class="ia-muted">${i.options.join(' · ')}</span>` : nothing}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = pickView(c.query, VIEWS.variants);
    return html`<section class="ia-page ia-exam ex-variants">
      ${this.#data.render(this.i18n, ({ got, report }) => {
        const ok = report.variants.length > 0 && report.comparable && report.cellsMatch;
        const head = this.examHead(
          got.exam,
          this.x('variants.title'),
          report.variants.length ? pill(this.x(ok ? 'variants.match' : 'variants.noMatch'), ok ? 'ok' : 'warn') : nothing,
        );
        const body =
          view === 'proof'
            ? this.#proof(got.delivery ?? {}, got.planRevision ?? 1, report)
            : view === 'preview'
              ? this.#previewView(got.sittings.map(s => s.learnerId))
              : this.#pairView(report.variants.map(v => v.id));
        return html`${head}${this.views('exam.variants', view, VIEWS.variants)}${body}`;
      })}
    </section>`;
  }

  #pairView(ids: readonly string[]): TemplateResult {
    if (ids.length < 2) return html`<p class="ia-state ia-empty">${this.x('variants.needTwo')}</p>`;
    void this.#compare(ids);
    const p = this.pair;
    if (!p) return html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`;
    const n = p.cells.length;
    const i = Math.min(this.cell, n - 1);
    const cell = p.cells[i];
    return html`<p class="ia-muted">${this.x('variants.cellOf', { n: i + 1, of: n })}</p>
      <div class="ex-two">
        <div class="ia-card ex-va">
          <span class="ia-muted">${this.x('variants.variant', { n: p.a.number })}</span>${this.#item(cell?.a[0])}
        </div>
        <div class="ia-card ex-vb">
          <span class="ia-muted">${this.x('variants.variant', { n: p.b.number })}</span>${this.#item(cell?.b[0])}
        </div>
      </div>
      <p class="ex-note">
        ${icon('info')}<span>${this.x(p.comparable ? 'variants.why' : 'variants.whyNot', { d: p.difference, t: p.tolerance })}</span>
      </p>
      <div class="ia-actions">
        <button
          type="button"
          class="ia-btn ex-another"
          @click=${() => {
            this.second = (this.second % (ids.length - 1)) + 1;
            this.cell = 0;
          }}
        >
          ${icon('regenerate')}<span>${this.x('variants.another')}</span>
        </button>
        <button type="button" class="ia-btn" ?disabled=${i === 0} @click=${() => (this.cell = i - 1)}>
          ${icon('prev')}<span>${this.x('prev')}</span>
        </button>
        <button type="button" class="ia-btn ex-next" ?disabled=${i >= n - 1} @click=${() => (this.cell = i + 1)}>
          ${icon('forward')}<span>${this.x('next')}</span>
        </button>
      </div>`;
  }

  #proof(
    delivery: { mode?: string; shuffleItems?: boolean; shuffleOptions?: boolean },
    revision: number,
    report: { variants: readonly { id: string; number: number; items: number; difficulty: number; points: number; cellsMatch: boolean }[] },
  ): TemplateResult {
    const check = (name: string, on: boolean | undefined, label: string) =>
      html`<label class="ex-check"><input type="checkbox" name=${name} ?checked=${!!on} />${label}</label>`;
    return html`<form
        class="ex-form ex-delivery"
        @submit=${(e: SubmitEvent) => {
          this.#make(e, revision);
        }}
      >
        ${check('parametric', delivery.mode === 'parametric', this.x('variants.parametric'))}
        ${check('shuffleItems', delivery.shuffleItems, this.x('variants.shuffleItems'))}
        ${check('shuffleOptions', delivery.shuffleOptions, this.x('variants.shuffleOptions'))} ${this.failure('make')}
        <div class="ia-actions">
          <button type="submit" class="ia-btn ex-main" ?disabled=${!!this.busy}>
            ${icon('check')}<span>${this.x('variants.make')}</span>
          </button>
        </div>
      </form>
      ${
        report.variants.length
          ? table(
              [
                this.x('variants.col.variant'),
                this.x('variants.col.items'),
                this.x('variants.col.difficulty'),
                this.x('variants.col.points'),
                this.x('variants.col.fills'),
              ],
              report.variants.map(v => ({
                key: v.id,
                cells: [
                  String(v.number),
                  String(v.items),
                  this.i18n.format.number(v.difficulty / 100, { maximumFractionDigits: 2 }),
                  this.i18n.format.number(v.points),
                  v.cellsMatch ? pill(this.x('yes'), 'ok') : pill(this.x('no'), 'warn'),
                ],
              })),
            )
          : html`<p class="ia-state ia-empty">${this.x('variants.none')}</p>`
      }`;
  }

  #previewView(learners: readonly string[]): TemplateResult {
    const chosen = this.learner || learners[0] || '';
    if (chosen && !this.paper && !this.learner) void this.#preview(chosen);
    const p = this.paper;
    return html`<div class="ex-field">
        <label for="ex-learner">${this.x('variants.learner')}</label>
        <select id="ex-learner" @change=${(e: Event) => void this.#preview((e.target as HTMLSelectElement).value)}>
          ${learners.map(l => html`<option value=${l} ?selected=${l === chosen}>${this.who(l)}</option>`)}
        </select>
      </div>
      ${
        p
          ? html`<p class="ia-muted">
                ${this.x('variants.variant', { n: p.variant.number })} · ${this.x('variants.points', { n: p.variant.points })}
              </p>
              <ol class="ia-list ex-paper">
                ${p.items.map(i => html`<li class="ia-card">${this.#item(i)}</li>`)}
              </ol>`
          : nothing
      }`;
  }
}
