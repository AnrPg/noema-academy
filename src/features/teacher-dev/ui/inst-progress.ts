/**
 * #/inst/teaching/training/progress — the teacher's progress per training unit and their spaced reviews (docs/adr/100,
 * tdev.get_progress, tdev.record_study): each unit (a catalogue term) learned, practised (counted runs), applied (their
 * published plans) and reviewed (of five steps, 1, 3, 7, 16 and 35 days after learning); the units due for review; how
 * each record was computed (the engine, when, from what) behind its ⓘ. Never a score; nobody else reads it.
 *
 * The owner's layout (phase 6 choices, "A · Due first, then a table", note: the table sorts by a click on a column's
 * name): the reviews due, each with "I reviewed it" and its page in the catalogue; then the table — Unit, Progress (four
 * marks), Reviews (the ladder), Next review — whose column names are buttons that sort it (aria-sort on the column;
 * again: the other way). Under 600 px the rows become cards and the column names stay above them as the sort buttons.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TdevGetProgressOutput } from '../../../contracts/generated/ops-sdk.ts';
import { REVIEW_DAYS } from '../../../contracts/tdev-community.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, linkBtn, muted, row } from './inst-base.ts';
import { Train6Screen } from './inst-home-kit.ts';

type Unit = TdevGetProgressOutput['units'][number];
type SortKey = 'unit' | 'progress' | 'reviews' | 'next';
const KEYS: readonly SortKey[] = ['unit', 'progress', 'reviews', 'next'];

/** the four marks of a unit: learned, practised, applied, reviewed */
export const marksOf = (u: Unit): readonly [boolean, boolean, boolean, boolean] => [
  !!u.learnedAt,
  u.practised > 0,
  u.applied > 0,
  u.reviewed > 0,
];

/** the units in the order asked (`dir` 1: ascending); ties by name */
export function sortUnits(units: readonly Unit[], key: SortKey, dir: 1 | -1, compare: (a: string, b: string) => number): Unit[] {
  const v = (u: Unit): number | string => {
    switch (key) {
      case 'unit':
        return u.name;
      case 'progress':
        return marksOf(u).filter(Boolean).length;
      case 'reviews':
        return u.reviewed;
      case 'next':
        // the units with no next review last, either way
        return u.nextReviewAt ? Date.parse(u.nextReviewAt) : dir * Number.MAX_SAFE_INTEGER;
    }
  };
  return [...units].sort((a, b) => {
    const x = v(a),
      y = v(b);
    const c = typeof x === 'string' && typeof y === 'string' ? compare(x, y) : (x as number) - (y as number);
    return c * dir || compare(a.name, b.name);
  });
}

export class TrainingProgress extends Train6Screen {
  #data = new InstLoad(this, ctx => ctx.ops.tdevGetProgress({ tenantId: ctx.tenant.id, locale: this.locale }));
  #sort: { key: SortKey; dir: 1 | -1 } = { key: 'next', dir: 1 };

  protected override reloadData(): void {
    void this.#data.reload();
  }

  async #study(c: InstContext, unit: string, kind: 'learned' | 'reviewed'): Promise<void> {
    const input = { tenantId: c.tenant.id, unit, kind, locale: this.locale };
    const r = await this.run(
      kind + ':' + unit,
      input,
      idempotencyKey => c.ops.tdevRecordStudy(input, { idempotencyKey }),
      () => void this.#study(c, unit, kind),
    );
    if (!r) return;
    c.toast(this.t(r.badge ? 'inst.tdev.t6home.progress.badgeEarned' : 'inst.tdev.t6home.progress.saved', { name: r.unit.name }));
    await this.#data.reload();
  }

  #due(c: InstContext, d: TdevGetProgressOutput): TemplateResult {
    return html`<section class="it6-card it6-due-card" aria-labelledby="it6-due-h">
      <h2 id="it6-due-h">${this.t('inst.tdev.t6home.progress.due', { n: d.due.length })}</h2>
      ${
        d.due.length
          ? html`<ul class="ia-list">
              ${d.due.map(
                x =>
                  html`<li class="ia-item it6-due" data-unit=${x.unit}>
                    <span class="ia-row it-split"
                      ><b>${x.name}</b
                      ><span class="ia-pill">${this.t('inst.tdev.t6home.progress.dueSince', { date: this.day(x.dueAt) })}</span></span
                    >
                    ${row(
                      btn(this.t('inst.tdev.study.kind.reviewed'), 'check', () => void this.#study(c, x.unit, 'reviewed'), {
                        main: true,
                        off: !!this.busy,
                        cls: 'it-sm it6-reviewed',
                      }),
                      linkBtn(this.t('inst.tdev.t6home.progress.reread'), 'book', c.href('catalog.term', { term: x.unit })),
                    )}
                    ${this.failure('reviewed:' + x.unit)}
                  </li>`,
              )}
            </ul>`
          : muted(this.t('inst.tdev.progress.dueNone'))
      }
    </section>`;
  }

  #marks(u: Unit): TemplateResult {
    const m = marksOf(u);
    const words = ['learned', 'practised', 'applied', 'reviewed']
      .filter((_, i) => m[i])
      .map(k => this.t('inst.tdev.t6home.progress.mark.' + k));
    return html`<span
      class="it6-marks"
      role="img"
      aria-label=${words.length ? this.i18n.format.list(words) : this.t('inst.tdev.t6home.progress.notStarted')}
      >${m.map(on => html`<i class=${on ? 'it6-on' : ''}></i>`)}</span
    >`;
  }

  #ladder(u: Unit): TemplateResult {
    return html`<span class="it6-ladder" role="img" aria-label=${this.t('inst.tdev.progress.reviewed', { done: u.reviewed })}
      >${REVIEW_DAYS.map((day, i) => html`<i class=${i < u.reviewed ? 'it6-on' : i === u.reviewed && u.due ? 'it6-now' : ''}>${day}</i>`)}</span
    >`;
  }

  #next(u: Unit): string {
    if (u.due) return this.t('inst.tdev.progress.due');
    if (u.nextReviewAt) return this.day(u.nextReviewAt);
    if (u.reviewed >= REVIEW_DAYS.length) return this.t('inst.tdev.t6home.progress.allDone');
    return u.learnedAt ? '—' : this.t('inst.tdev.t6home.progress.notLearned');
  }

  #head(key: SortKey, label: string): TemplateResult {
    const on = this.#sort.key === key;
    return html`<th scope="col" aria-sort=${on ? (this.#sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        class="it6-sort"
        data-sort=${key}
        @click=${() => {
          this.#sort = { key, dir: on ? (this.#sort.dir === 1 ? -1 : 1) : 1 };
          this.requestUpdate();
        }}
      >
        ${label}${on ? icon(this.#sort.dir === 1 ? 'up' : 'down') : nothing}
      </button>
    </th>`;
  }

  #table(c: InstContext, d: TdevGetProgressOutput): TemplateResult {
    if (!d.units.length)
      return html`${muted(this.t('inst.tdev.t6home.progress.empty'))}
      ${row(linkBtn(this.t('inst.tdev.advisor.title'), 'spark', c.href('training.advisor'), true))}`;
    const label = (k: SortKey): string => this.t('inst.tdev.t6home.progress.col.' + k);
    const units = sortUnits(d.units, this.#sort.key, this.#sort.dir, (a, b) => this.i18n.format.compare(a, b));
    return html`<p class="ia-muted">${this.t('inst.tdev.t6home.progress.key')}</p>
      <table class="it-table it6-sortable it6-progress-table">
        <thead>
          <tr>
            ${KEYS.map(k => this.#head(k, label(k)))}
          </tr>
        </thead>
        <tbody>
          ${units.map(u => {
            const tip = html`${this.t('inst.tdev.progress.practised', { runs: u.practised })}<br />${this.t('inst.tdev.progress.applied', {
                plans: u.applied,
              })}<br />${this.t('inst.tdev.progress.record', { engine: u.engine, date: this.day(u.computedAt, true) })}`;
            return html`<tr data-unit=${u.unit}>
              <td data-label=${label('unit')}>
                <a href=${c.href('catalog.term', { term: u.unit })}>${u.name}</a> ${instTip(this.t.bind(this), tip)}
                ${
                  u.learnedAt
                    ? nothing
                    : html`<br />${btn(this.t('inst.tdev.study.kind.learned'), 'check', () => void this.#study(c, u.unit, 'learned'), {
                          off: !!this.busy,
                          cls: 'it-sm it6-learn',
                        })}${this.failure('learned:' + u.unit)}`
                }
              </td>
              <td data-label=${label('progress')}>${this.#marks(u)}</td>
              <td data-label=${label('reviews')}>${this.#ladder(u)}</td>
              <td data-label=${label('next')}>${this.#next(u)}</td>
            </tr>`;
          })}
        </tbody>
      </table>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it6 it6-progress">
      ${this.head(this.t('inst.tdev.progress.title'))}
      ${this.show(this.#data, d => html`${this.#due(c, d)} ${this.#table(c, d)} ${muted(this.t('inst.tdev.progress.noScore'))}`)}
    </section>`;
  }
}
