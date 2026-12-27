/**
 * #/inst/exams/:examId/blueprint — the blueprint and the item bank (docs/adr/087; the owner's choice A "Grid with gaps
 * marked"): outcomes as rows, levels as columns, each cell "needed / in the bank" (assess.check_blueprint, enough families
 * for a variant per learner); a short cell is marked, and "Add an item for this gap" adds one to the bank for that cell
 * (assess.add_items, a person's own item).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { ExamScreen, field, pill, table } from './inst-common.ts';
import { blueprintGrid, marksMix, type Cell } from './inst-view.ts';

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    examId = ctx.params['examId'] ?? '';
  const [got, check] = await Promise.all([ctx.ops.assessGet({ tenantId, examId }), ctx.ops.assessCheckBlueprint({ tenantId, examId })]);
  return { exam: got.exam, unitId: got.blueprint?.unitId ?? got.exam.unitId, check };
}

export class ExamBlueprint extends ExamScreen {
  static override properties = { ...ExamScreen.properties, gap: { state: true } };
  declare gap: Cell | null;
  #data = new InstLoad(this, load);

  constructor() {
    super();
    this.gap = null;
  }

  #add(ev: SubmitEvent, gap: Cell, unitId: string | undefined): void {
    ev.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = new FormData(ev.currentTarget as HTMLFormElement);
    const stem = field(f, 'stem').trim(),
      key = field(f, 'key').trim();
    if (!stem) {
      this.fail('add', this.x('blueprint.stemMissing'));
      return;
    }
    const input = {
      tenantId: c.tenant.id,
      ...(unitId ? { unitId } : {}),
      items: [
        {
          kind: field(f, 'kind', 'open') as 'open' | 'short',
          stem,
          ...(key ? { key } : {}),
          points: Math.max(1, Number(f.get('points') ?? 2) || 2),
          outcomes: [gap.outcomeId],
          levels: [{ dimension: 'cognitive-process', value: gap.level }],
          difficulty: Math.min(5, Math.max(1, Number(f.get('difficulty') ?? 3) || 3)),
        },
      ],
    };
    void this.act('add', input, k => c.ops.assessAddItems(input, { idempotencyKey: k })).then(r => {
      if (!r) return;
      c.toast(this.x('blueprint.added'));
      this.gap = null;
      void this.#data.reload();
    });
  }

  #level(l: string): string {
    const k = 'blueprint.level.' + l;
    return this.i18n.has('inst.exam.ui.' + k) ? this.x(k) : l;
  }

  #cell(cell: Cell): TemplateResult | string {
    const text = this.x('blueprint.cell', { need: cell.needed, have: cell.available });
    return cell.short > 0 ? html`<span class="ex-warnt ex-gap">${icon('alert')}${text}</span>` : text;
  }

  /** the cell's share of the marks every variant carries (S2-R2-03): "2 × 1 pt · 1 × 3 pt" */
  #mix(cell: Cell): TemplateResult | typeof nothing {
    const mix = marksMix(cell);
    if (!mix.length) return nothing;
    return html`<span class="ia-muted ex-mix"
      >${mix.map(m => this.x('blueprint.share', { count: m.count, points: m.points })).join(' · ')}</span
    >`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-exam ex-blueprint">
      ${this.#data.render(this.i18n, d => {
        const g = blueprintGrid(d.check);
        const name = (id: string) => g.rows.find(r => r.outcomeId === id)?.text || this.x('blueprint.outcome');
        return html`${this.examHead(
          d.exam,
          this.x('blueprint.title'),
          g.gaps.length ? pill(this.x('blueprint.gaps', { n: g.gaps.length }), 'warn') : pill(this.x('blueprint.full'), 'ok'),
        )}
        ${
          g.rows.length
            ? html`${table(
                  [this.x('blueprint.outcome'), ...g.levels.map(l => this.#level(l))],
                  g.rows.map(r => ({
                    key: r.outcomeId,
                    cells: [
                      r.code ? `${r.code} · ${r.text}` : r.text,
                      ...r.cells.map(cell => (!cell ? '—' : html`${this.#cell(cell)}${this.#mix(cell)}`)),
                    ],
                  })),
                )}
                <p class="ia-muted">${this.x('blueprint.legend', { n: d.check.variants })} ${this.tip(this.x('blueprint.about'))}</p>
                ${
                  d.check.total !== undefined
                    ? html`<p class="ex-note ex-total">
                        <span>${this.x('blueprint.total', { n: d.check.total })}</span> ${this.tip(this.x('blueprint.mixAbout'))}
                      </p>`
                    : nothing
                }
                ${
                  this.gap
                    ? this.#form(this.gap, name(this.gap.outcomeId), d.unitId)
                    : html`<div class="ia-actions">
                        ${g.gaps.map(
                          gap =>
                            html`<button type="button" class="ia-btn ex-main ex-fill" @click=${() => (this.gap = gap)}>
                              ${icon('plus')}<span
                                >${this.x('blueprint.addFor', { outcome: name(gap.outcomeId), level: this.#level(gap.level) })}</span
                              >
                            </button>`,
                        )}
                      </div>`
                }`
            : html`<p class="ia-state ia-empty">${this.x('blueprint.none')}</p>`
        }`;
      })}
    </section>`;
  }

  #form(gap: Cell, outcome: string, unitId: string | undefined): TemplateResult {
    return html`<form
      class="ia-card ex-form ex-item"
      novalidate
      @submit=${(e: SubmitEvent) => {
        this.#add(e, gap, unitId);
      }}
      @input=${() => {
        this.clearFail();
      }}
    >
      <h2>${this.x('blueprint.newItem')}</h2>
      <p class="ia-muted">${outcome} · ${this.#level(gap.level)}</p>
      <div class="ex-field">
        <label for="ex-stem">${this.x('blueprint.stem')}</label><textarea id="ex-stem" name="stem" rows="3" required></textarea>
      </div>
      <div class="ex-field">
        <label for="ex-ikind">${this.x('blueprint.kind')}</label>
        <select id="ex-ikind" name="kind">
          <option value="open">${this.t('inst.exam.item.open')}</option>
          <option value="short">${this.t('inst.exam.item.short')}</option>
        </select>
      </div>
      <div class="ex-field"><label for="ex-key">${this.x('blueprint.key')}</label><input id="ex-key" name="key" /></div>
      <div class="ex-two">
        <div class="ex-field">
          <label for="ex-pts">${this.x('blueprint.points')}</label
          ><input id="ex-pts" name="points" type="number" min="1" max="100" value="2" />
        </div>
        <div class="ex-field">
          <label for="ex-diff">${this.x('blueprint.difficulty')}</label
          ><input id="ex-diff" name="difficulty" type="number" min="1" max="5" value="3" />
        </div>
      </div>
      ${this.failure('add')}
      <div class="ia-actions">
        <button type="submit" class="ia-btn ex-main" ?disabled=${!!this.busy}>
          ${icon('plus')}<span>${this.x('blueprint.add')}</span>
        </button>
        <button type="button" class="ia-btn" @click=${() => (this.gap = null)}>${this.x('cancel')}</button>
      </div>
      ${nothing}
    </form>`;
  }
}
