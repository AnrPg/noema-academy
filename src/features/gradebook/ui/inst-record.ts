/**
 * #/inst/grades/class/:classId/record[?learnerId=&replaces=] — record a grade, or correct one (docs/adr/045): grade.record
 * in the class's scale, with its date, its learning outcomes and, for a correction or work dated in a locked period, a
 * reason (a code and a note). An entry is never changed: a correction is a new entry that replaces it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { bookAndTitles, field, GradesScreen, linkBtn } from './inst-common.ts';
import { dayStart, parseOutcomes, reasonText, REASONS, type ReasonCode } from './inst-view.ts';

export class GradesRecord extends GradesScreen {
  #data = new InstLoad(this, ctx => bookAndTitles(ctx));

  #submit(ev: SubmitEvent): void {
    ev.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const form = ev.currentTarget as HTMLFormElement;
    const v = (name: string): string => (form.elements.namedItem(name) as HTMLInputElement | null)?.value.trim() ?? '';
    const classId = c.params['classId'] ?? '',
      replaces = c.query['replaces'],
      learnerId = v('learner'),
      takenAt = dayStart(v('taken')),
      // the outcomes already used in this class, ticked, and new ones typed (S3-18: no code typed again by hand)
      ticked = [...form.querySelectorAll<HTMLInputElement>('input[name=known]:checked')].map(x => x.value),
      outcomes = [...new Set([...ticked, ...parseOutcomes(v('outcomes'))])],
      code = v('reason') as ReasonCode | '';
    const reason = code ? reasonText(code, v('note')) : '';
    void this.command(async idempotencyKey => {
      await c.ops.gradeRecord(
        {
          tenantId: c.tenant.id,
          classId,
          learnerId,
          category: v('category'),
          value: v('value'),
          ...(takenAt ? { takenAt } : {}),
          ...(outcomes.length ? { outcomes } : {}),
          ...(replaces ? { replaces } : {}),
          ...(reason ? { reason } : {}),
        },
        { idempotencyKey },
      );
      c.toast(this.g('record.done'));
      c.go(c.href('grades.learner', { classId, learnerId }));
    });
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const classId = c.params['classId'] ?? '',
      replaces = c.query['replaces'],
      want = c.query['learnerId'] ?? '';
    const t = (k: string, p?: Record<string, string>): string => this.g('record.' + k, p);
    return html`<section class="ia-page ia-grades gr-record">
      ${this.#data.render(this.i18n, ({ book: b, titles }) => {
        const g = b.gradebook;
        const old = replaces ? b.learners.flatMap(l => l.entries).find(e => e.id === replaces) : undefined;
        const title = t(replaces ? 'correctTitle' : 'title');
        const known = [...new Set(b.learners.flatMap(l => l.entries).flatMap(e => e.outcomes))].sort();
        if (!g)
          return html`<h1>${title}</h1>
            <p class="ia-muted">${this.g('book.none')}</p>
            ${linkBtn(c.href('grades.setup', { classId }), 'settings', this.g('setup.title'))}`;
        // a correction keeps the learner and the category of the entry it replaces
        const pick = (name: string, options: TemplateResult[]): TemplateResult =>
          html`<select id=${'gr-' + name} name=${old ? name + '-shown' : name} ?disabled=${!!old}>
              ${options}</select
            >${old ? html`<input type="hidden" name=${name} value=${name === 'learner' ? old.learnerId : old.category} />` : nothing}`;
        return html`<div class="ia-head">
            <h1>${title}</h1>
            <span class="ia-muted">${this.classTitle(titles, classId)}</span>
          </div>
          ${old ? html`<p class="ia-card">${t('replacing', { grade: old.raw, when: this.date(old.takenAt) })}</p>` : nothing}
          <form
            class="gr-form"
            novalidate
            @submit=${(e: SubmitEvent) => {
              this.#submit(e);
            }}
            @input=${() => {
              this.changed();
            }}
          >
            ${field(
              'gr-learner',
              this.g('book.learner'),
              pick(
                'learner',
                b.learners.map(
                  l =>
                    html`<option value=${l.learnerId} ?selected=${l.learnerId === (old?.learnerId ?? want)}>
                      ${this.who(l.learnerId)}
                    </option>`,
                ),
              ),
            )}
            ${field(
              'gr-category',
              t('category'),
              pick(
                'category',
                g.categories.map(k => html`<option value=${k.key} ?selected=${k.key === old?.category}>${k.name}</option>`),
              ),
            )}
            ${field(
              'gr-value',
              t('value'),
              html`<input id="gr-value" name="value" required maxlength="40" autocomplete="off" aria-describedby="gr-value-h" />`,
              t('valueHint', { scale: b.scale?.name ?? g.scale }),
            )}
            ${field('gr-taken', t('taken'), html`<input id="gr-taken" name="taken" type="date" />`)}
            ${
              known.length
                ? html`<fieldset class="gr-known">
                    <legend>${t('outcomesKnown')}</legend>
                    ${known.map(
                      o =>
                        html`<label class="gr-check"
                          ><input type="checkbox" name="known" .value=${o} ?checked=${!!old?.outcomes.includes(o)} />${o}</label
                        >`,
                    )}
                  </fieldset>`
                : nothing
            }
            ${field(
              'gr-outcomes',
              t(known.length ? 'outcomesNew' : 'outcomes'),
              html`<input
                id="gr-outcomes"
                name="outcomes"
                autocomplete="off"
                aria-describedby="gr-outcomes-h"
                .value=${old?.outcomes.filter(o => !known.includes(o)).join(', ') ?? ''}
              />`,
              t('outcomesHint'),
            )}
            ${field(
              'gr-reason',
              t('reason'),
              html`<select id="gr-reason" name="reason" aria-describedby="gr-reason-h">
                <option value="">${t('noReason')}</option>
                ${REASONS.map(r => html`<option value=${r}>${this.g('reason.' + r)}</option>`)}
              </select>`,
              t(old ? 'reasonNeeded' : 'reasonHint'),
            )}
            ${field('gr-note', t('note'), html`<textarea id="gr-note" name="note" rows="2" maxlength="400"></textarea>`)}
            ${this.errorView()}
            <div class="ia-actions">
              <button type="submit" class="ia-btn gr-primary" ?disabled=${this.busy}>
                ${icon('check')}<span>${t(old ? 'saveCorrection' : 'save')}</span>
              </button>
              <a class="ia-btn" href=${c.href('grades.book', { classId })}>${this.g('cancel')}</a>
            </div>
          </form>`;
      })}
    </section>`;
  }
}
