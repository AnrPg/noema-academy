/**
 * #/inst/exams/:examId/analysis — item analysis after an exam (docs/adr/089; the owner's choice A "Table with flags", with B
 * and C built): table — each question with the share who got it right (p), how well it separates stronger from weaker
 * learners (point-biserial) and its flags; cards — only the questions that need something, each with its reason and a
 * decision on its flag (assess.review_item_flag: accepted or dismissed — never a change to the item), the rest folded;
 * choices — one question's options as bars, overall and by the stronger and weaker groups. Fewer than five scripts: hidden.
 * Run (again) after the marks are final: assess.compute_item_analysis.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { ExamScreen, pill, table } from './inst-common.ts';
import { needsAction, optionShare, pickView, thousandths, VIEWS, type ItemStat } from './inst-view.ts';

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    examId = ctx.params['examId'] ?? '';
  const got = await ctx.ops.assessGet({ tenantId, examId });
  const ia = await ctx.ops.assessGetItemAnalysis({ tenantId, examId }).catch(() => null);
  const bank =
    ia?.items?.length && got.exam.classId
      ? await ctx.ops.assessListItems({ tenantId, classId: got.exam.classId }).then(
          r => r.items,
          () => [],
        )
      : [];
  return { exam: got.exam, ia, stems: new Map(bank.map(i => [i.id, i.stem])) };
}

export class ExamAnalysis extends ExamScreen {
  static override properties = { ...ExamScreen.properties, item: { state: true } };
  declare item: string;
  #data = new InstLoad(this, load);

  constructor() {
    super();
    this.item = '';
  }

  #compute(): void {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, examId: this.examId };
    void this.act('compute', input, key => c.ops.assessComputeItemAnalysis(input, { idempotencyKey: key })).then(r => {
      if (r) void this.#data.reload();
    });
  }

  #review(i: ItemStat, flag: ItemStat['flags'][number], decision: 'accepted' | 'dismissed'): void {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, itemId: i.itemId, version: i.version, examId: this.examId, flag, decision };
    void this.act('flag', input, key => c.ops.assessReviewItemFlag(input, { idempotencyKey: key })).then(r => {
      if (!r) return;
      c.toast(this.x(decision === 'accepted' ? 'analysis.accepted' : 'analysis.dismissed'));
      void this.#data.reload();
    });
  }

  #flags(i: ItemStat): TemplateResult | string {
    if (i.suppressed) return pill(this.x('analysis.hidden'), 'mute');
    if (!i.flags.length) return '—';
    return html`${i.flags.map(f => pill(this.t('inst.exam.marking.flag.' + f), f === 'negative_discrimination' ? 'bad' : 'warn'))}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const view = pickView(c.query, VIEWS.analysis);
    return html`<section class="ia-page ia-exam ex-analysis">
      ${this.#data.render(this.i18n, d => {
        const items = d.ia?.items ?? [];
        const q = (i: ItemStat) => this.x('marking.q', { n: items.indexOf(i) + 1 });
        const head = this.examHead(
          d.exam,
          this.x('analysis.title'),
          html`<button
            type="button"
            class="ia-btn ex-compute"
            ?disabled=${!!this.busy}
            @click=${() => {
              this.#compute();
            }}
          >
            ${icon('regenerate')}<span>${this.x(d.ia ? 'analysis.again' : 'analysis.run')}</span>
          </button>`,
        );
        if (!d.ia || !items.length)
          return html`${head}${this.failure()}
            <p class="ia-state ia-empty">${this.x('analysis.none')}</p>`;
        if (d.ia.suppressed)
          return html`${head}
            <p class="ia-state ia-empty">${this.t('inst.exam.marking.suppressed')}</p>`;
        const body =
          view === 'cards' ? this.#cards(items, q, d.stems) : view === 'choices' ? this.#choices(items, q) : this.#table(items, q);
        return html`${head}${this.views('exam.analysis', view, VIEWS.analysis)}${this.failure()}${body}
          <p class="ia-muted">${this.x('analysis.scripts', { n: d.ia.scripts })} ${this.tip(this.x('analysis.about'))}</p>`;
      })}
    </section>`;
  }

  #table(items: readonly ItemStat[], q: (i: ItemStat) => string): TemplateResult {
    return table(
      [this.x('analysis.col.q'), this.x('analysis.col.correct'), this.x('analysis.col.separates'), this.x('analysis.col.flag')],
      items.map(i => ({
        key: i.itemId,
        cells: [
          q(i),
          i.suppressed ? '—' : this.pct(thousandths(i.p)),
          i.suppressed || i.pointBiserial === undefined
            ? '—'
            : this.i18n.format.number(i.pointBiserial / 1000, { maximumFractionDigits: 2 }),
          this.#flags(i),
        ],
      })),
      'ex-ia',
    );
  }

  #cards(items: readonly ItemStat[], q: (i: ItemStat) => string, stems: ReadonlyMap<string, string>): TemplateResult {
    const { act, fine } = needsAction(items);
    return html`<h2>${this.x('analysis.toLook', { n: act.length })}</h2>
      ${act.map(i => {
        const open = i.flags.filter(f => (i.review?.find(r => r.flag === f)?.status ?? 'open') === 'open');
        return html`<div class="ia-card ex-flagged" data-item=${i.itemId}>
          <b>${q(i)}</b>
          ${stems.get(i.itemId) ? html`<span class="ia-muted">${stems.get(i.itemId)}</span>` : nothing}
          ${open.map(
            f =>
              html`<span>${this.x('analysis.why.' + f)}</span>
                <div class="ia-actions">
                  <button
                    type="button"
                    class="ia-btn ex-accept"
                    @click=${() => {
                      this.#review(i, f, 'accepted');
                    }}
                  >
                    ${icon('edit')}<span>${this.x('analysis.accept')}</span>
                  </button>
                  <button
                    type="button"
                    class="ia-btn ex-dismiss"
                    @click=${() => {
                      this.#review(i, f, 'dismissed');
                    }}
                  >
                    ${icon('close')}<span>${this.x('analysis.dismiss')}</span>
                  </button>
                </div>`,
          )}
        </div>`;
      })}
      ${
        fine.length
          ? html`<details class="ia-card">
              <summary>${this.x('analysis.fine', { n: fine.length })}</summary>
              <p class="ia-muted">${fine.map(q).join(', ')}</p>
            </details>`
          : nothing
      }`;
  }

  #choices(items: readonly ItemStat[], q: (i: ItemStat) => string): TemplateResult {
    const choice = items.filter(i => i.kind === 'choice' && !i.suppressed);
    if (!choice.length) return html`<p class="ia-state ia-empty">${this.x('analysis.noChoice')}</p>`;
    const i = choice.find(x => x.itemId === this.item) ?? choice[0];
    if (!i) return html``;
    const letter = (n: number) => String.fromCharCode(65 + n);
    const bar = (label: string, share: number, extra: string) =>
      html`<div class="ex-bar">
        <span class="ex-split"><span>${label}</span><span class="ia-muted">${extra}</span></span
        ><span><i style=${styleMap({ inlineSize: `${Math.round(share * 100)}%` })}></i></span>
      </div>`;
    const unused = (i.options ?? []).filter(o => !o.key && o.chosen === 0);
    return html`<div class="ex-field">
        <label for="ex-qi">${this.x('analysis.question')}</label>
        <select id="ex-qi" @change=${(e: Event) => (this.item = (e.target as HTMLSelectElement).value)}>
          ${choice.map(x => html`<option value=${x.itemId} ?selected=${x === i}>${q(x)}</option>`)}
        </select>
      </div>
      ${(i.options ?? []).map(o =>
        bar(
          o.key ? this.x('analysis.correctOption', { o: letter(o.option) }) : letter(o.option),
          optionShare(o.chosen, i.n),
          this.x('analysis.split', { pct: this.pct(optionShare(o.chosen, i.n)), upper: o.upper, lower: o.lower }),
        ),
      )}
      ${unused.length ? html`<p class="ex-note">${icon('info')}<span>${this.x('analysis.unused', { o: unused.map(o => letter(o.option)).join(', ') })}</span></p>` : nothing}`;
  }
}
