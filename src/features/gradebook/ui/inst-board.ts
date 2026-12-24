/**
 * #/inst/grades/board[?classId=] — the pending-work board (docs/adr/046): report.get_pending_work, one part per way the
 * person stands — the classes they teach (to grade, open, late, missing), their own work and peer reviews, each ward's.
 * Shows only what the server returns (a guardian gets titles, due times and where the work stands).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ReportGetPendingWorkOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { classTitles, GradesScreen } from './inst-common.ts';

type Part = ReportGetPendingWorkOutput['own'];
type Item = Part['items'][number];
type Counts = Part['counts'];

const KINDS = ['toGrade', 'open', 'late', 'missing'] as const;

export class GradesBoard extends GradesScreen {
  #data = new InstLoad(this, async ctx => {
    const classId = ctx.query['classId'];
    const [board, titles] = await Promise.all([
      ctx.ops.reportGetPendingWork(classId ? { tenantId: ctx.tenant.id, classId } : { tenantId: ctx.tenant.id }),
      classTitles(ctx),
    ]);
    const all = new Map(titles);
    for (const w of board.wards) for (const k of w.classes) if (k.title) all.set(k.classId, k.title);
    const items = [...board.teaching.flatMap(k => k.items), ...board.own.items, ...board.wards.flatMap(w => w.items)];
    await ctx.people.load([...board.wards.map(w => w.learnerId), ...items.flatMap(i => i.learners ?? [])]);
    return { board, titles: all };
  });

  /** the counts in a teacher's words, or (mine) in a learner's and a guardian's: "waiting for a grade", "due", "not handed in" */
  #counts(n: Counts, mine = false): TemplateResult {
    const words = mine ? 'board.mine.' : 'board.count.';
    return html`<p class="ia-row gr-counts">
      ${KINDS.map(k => html`<span class="ia-pill" data-kind=${k}>${this.g(words + k, { n: n[k] })}</span>`)}
    </p>`;
  }

  #items(items: readonly Item[], titles: ReadonlyMap<string, string>, withClass: boolean, mine = false): TemplateResult {
    if (!items.length) return html`<p class="ia-muted">${this.g('board.none')}</p>`;
    const f = this.i18n.format;
    return html`<ul class="ia-list">
      ${items.map(
        i =>
          html`<li class="ia-item" data-kind=${i.kind}>
            <span class="ia-row"
              >${
                // excused from it (ADR 045/046, `excused` in the agreed output): neither late nor missing
                (i as { excused?: unknown }).excused === true
                  ? html`<span class="ia-pill gr-excused">${this.g('board.excused')}</span>`
                  : html`<span class=${i.kind === 'missing' || i.kind === 'late' ? 'ia-pill gr-warn' : 'ia-pill'}
                      >${this.g((mine ? 'board.mineKind.' : 'board.kind.') + i.kind)}</span
                    >`
              }<b>${i.title}</b></span
            >
            <span class="ia-muted"
              >${withClass ? html`${this.classTitle(titles, i.classId)} · ` : nothing}${
                i.submittedAt
                  ? this.g('board.handedIn', { when: this.date(i.submittedAt) })
                  : i.dueAt
                    ? this.g('board.due', { when: this.date(i.dueAt) })
                    : this.g('board.noDue')
              }</span
            >
            ${i.learners?.length ? html`<span class="ia-muted">${f.list(i.learners.map(x => this.who(x)))}</span>` : nothing}
          </li>`,
      )}
    </ul>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-grades gr-board">
      <div class="ia-head">
        <h1>${this.g('board.title')}</h1>
        ${c.query['classId'] ? html`<a class="ia-btn" href=${c.href('grades.board')}>${this.g('board.all')}</a>` : nothing}
      </div>
      ${this.#data.render(
        this.i18n,
        ({ board: b, titles }) => html`
          ${b.teaching.map(
            k =>
              html`<section class="ia-card gr-sec gr-teaching" data-class=${k.classId}>
                <h2>${this.classTitle(titles, k.classId)}</h2>
                ${this.#counts(k.counts)} ${this.#items(k.items, titles, false)}
              </section>`,
          )}
          ${
            b.own.items.length || b.own.reviews.length
              ? html`<section class="gr-sec gr-own">
                  <h2>${this.g('board.own')}</h2>
                  ${this.#counts(b.own.counts, true)} ${this.#items(b.own.items, titles, true, true)}
                  ${
                    b.own.reviews.length
                      ? html`<h3>${this.g('board.reviews')}</h3>
                          <ul class="ia-list">
                            ${b.own.reviews.map(
                              r =>
                                html`<li class="ia-item">
                                  <b>${r.title}</b><span class="ia-muted">${this.classTitle(titles, r.classId)}</span>
                                </li>`,
                            )}
                          </ul>`
                      : nothing
                  }
                </section>`
              : nothing
          }
          ${b.wards.map(
            w =>
              html`<section class="gr-sec gr-ward" data-learner=${w.learnerId}>
                <h2>${this.g('dash.ward', { learner: this.who(w.learnerId) })}</h2>
                ${this.#counts(w.counts, true)} ${this.#items(w.items, titles, true, true)}
              </section>`,
          )}
        `,
        {
          when: ({ board: b }) => !b.teaching.length && !b.own.items.length && !b.own.reviews.length && !b.wards.length,
          text: this.g('board.empty'),
        },
      )}
    </section>`;
  }
}
