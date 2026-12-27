/**
 * The marks of grades sent back to a learning platform, in the gradebook (docs/adr/103, the owner's choice C · Marks in
 * the gradebook: "each cell shows sent, waiting or failed; tap a failed one"): a column per piece of work the platform
 * keeps a grade column for, each learner's cell with the grade sent and its mark; a refused one opens to the platform's
 * answer and Send again for that learner (integ.lti_post_score). Under the table, each column with its counts and Send
 * again for all its refused grades. From integ.lti_class_status.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import type { IntegLtiClassStatusOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, InstCommand, instTip, type InstScreen } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { kindOfIssuer } from './inst-lms-kit.ts';

type Status = IntegLtiClassStatusOutput;
type Score = NonNullable<Status['scores']>[number];
type Item = NonNullable<Status['lineItems']>[number];
type Mark = 'sent' | 'waiting' | 'failed';

const markOf = (s: Score): Mark => (s.status === 'sent' ? 'sent' : s.status === 'failed' ? 'failed' : 'waiting');

/** the answers that mean "no marks here", not a failure: not this person's to read, or no such link */
const NO_MARKS = new Set(['auth.forbidden', 'state.not_found']);

/**
 * a class's status with the platform, or null when it has none (not linked, or not this person's to read); any other
 * failure is thrown, so the gradebook says it could not read the marks (review 1 S2-20)
 */
export async function ltiStatus(ctx: InstContext, classId: string): Promise<Status | null> {
  const s = await ctx.ops.integLtiClassStatus({ tenantId: ctx.tenant.id, classId }).catch((e: unknown) => {
    if (typeof e === 'object' && e !== null && NO_MARKS.has(String((e as { code?: unknown }).code))) return null;
    throw e;
  });
  return s?.linked && s.grades !== false ? s : null;
}

const MARKS_CSS = css`
  .lm-mark {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .lm-mark svg {
    width: 14px;
    height: 14px;
  }
  .ia-pill.lm-mark-sent {
    background: var(--ok-soft, #e6f4ea);
    color: var(--ok-text, #1e6b37);
  }
  .ia-pill.lm-mark-waiting {
    background: var(--warn-soft, #fdf1dc);
    color: var(--warn-text, #7a4a00);
  }
  .ia-pill.lm-mark-failed {
    background: var(--bad-soft, #fbe7e6);
    color: var(--bad-text, #a3251f);
  }
  .lm-marks {
    display: grid;
    gap: 8px;
    margin-block-start: 16px;
  }
  .lm-marks h2 > svg {
    flex: none;
    width: 18px;
    height: 18px;
  }
  .lm-colhead svg {
    flex: none;
    width: 14px;
    height: 14px;
  }
  .lm-failed summary {
    cursor: pointer;
    list-style: none;
    display: inline-flex;
    min-height: 44px;
    align-items: center;
  }
  .lm-failed summary::-webkit-details-marker {
    display: none;
  }
  .lm-failed[open] {
    display: grid;
    gap: 6px;
  }
  .lm-answer {
    margin: 0;
    font-size: 0.9rem;
  }
  .lm-marks h2 {
    margin: 0;
    font-size: 1rem;
  }
`;

export class LtiMarks {
  #host: InstScreen;
  #cmd: InstCommand;

  constructor(host: InstScreen) {
    this.#host = host;
    this.#cmd = new InstCommand(host);
    adoptInstCss(host.ownerDocument, 'inst-lms-marks', MARKS_CSS);
  }

  #t(key: string, params?: Readonly<Record<string, string | number>>): string {
    return this.#host.words.t('inst.lms.marks.' + key, params);
  }

  /** the platform's kind in a sentence ("Moodle") */
  #lms(s: Status): string {
    return this.#host.words.t('inst.lms.kind.' + kindOfIssuer(s.issuer ?? ''));
  }

  /** the columns the platform keeps (one per piece of work sent back), for the gradebook's header */
  columns(s: Status | null): readonly Item[] {
    return s?.lineItems ?? [];
  }

  /** a column's header: the work's name and where its grades go */
  head(s: Status, li: Item): TemplateResult {
    return html`<th scope="col" data-lti=${li.assignmentId}>
      <span class="ia-row lm-colhead">${icon('send')}<span>${this.#t('column', { work: li.label, lms: this.#lms(s) })}</span></span>
    </th>`;
  }

  /**
   * a learner's cell of a column the platform keeps: the grade sent and its mark (review 1 S2-05); a refused one opens
   * to the platform's answer and Send again for this learner only
   */
  cell(ctx: InstContext, s: Status, li: Item, learnerId: string, classId: string, done: () => void): TemplateResult {
    const label = this.#t('column', { work: li.label, lms: this.#lms(s) });
    const x = (s.scores ?? []).find(v => v.assignmentId === li.assignmentId && v.learnerId === learnerId);
    if (!x) return html`<td data-label=${label} data-lti=${li.assignmentId}><span class="ia-muted">—</span></td>`;
    const m = markOf(x);
    const grade = this.#host.words.format.number(Math.round((x.score / 10_000) * li.scoreMaximum * 10) / 10);
    const pill = html`<span class="ia-pill lm-mark lm-mark-${m}" data-mark=${m}
      >${icon(m === 'sent' ? 'check' : m === 'failed' ? 'alert' : 'send')}<span>${this.#t('cell.' + m)}</span></span
    >`;
    const what = 'resend:' + li.assignmentId + ':' + learnerId;
    return html`<td data-label=${label} data-lti=${li.assignmentId}>
      <span class="ia-row"
        ><span>${this.#t('score', { grade, max: li.scoreMaximum })}</span>${
          m === 'failed'
            ? html`<details class="lm-failed">
                <summary title=${this.#t('tip.failed', { lms: this.#lms(s) })}>${pill}</summary>
                <p class="lm-answer">${this.#answer(s, x)}</p>
                <button
                  type="button"
                  class="ia-btn lm-resend-one"
                  ?disabled=${!!this.#cmd.busy}
                  @click=${() => {
                    const input = { tenantId: ctx.tenant.id, classId, assignmentId: li.assignmentId, learnerIds: [learnerId] };
                    void this.#cmd
                      .run(
                        what,
                        input,
                        key => ctx.ops.integLtiPostScore(input, { idempotencyKey: key }),
                        e => errorText(this.#host.words, e),
                      )
                      .then(r => {
                        if (!r) return;
                        ctx.toast(this.#t('queued', { n: r.queued }));
                        done();
                      });
                  }}
                >
                  ${icon('regenerate')}<span>${this.#t('resend')}</span>
                </button>
                ${this.#cmd.failure(what)}
              </details>`
            : html`<span title=${this.#t('tip.' + m, { lms: this.#lms(s) })}>${pill}</span>`
        }</span
      >
    </td>`;
  }

  /** the platform's answer to a refused grade, in words: its HTTP status and what it said */
  #answer(s: Status, x: Score): string {
    const lms = this.#lms(s);
    const said = x.error ? (this.#host.words.has('inst.lms.marks.error.' + x.error) ? this.#t('error.' + x.error) : x.error) : '';
    return x.httpStatus
      ? this.#t('answer', { lms, status: x.httpStatus, said: said || this.#t('error.none') })
      : this.#t('answerNone', { lms, said: said || this.#t('error.none') });
  }

  /** the marks could not be read (an outage, not "not linked"): said, with Try again */
  unread(retry: () => void): TemplateResult {
    return html`<p class="ia-row lm-unread" role="status">
      ${icon('alert')}<span>${this.#t('unread')}</span>
      <button type="button" class="ia-btn" @click=${retry}>
        ${icon('regenerate')}<span>${this.#host.words.t('inst.state.retry')}</span>
      </button>
    </p>`;
  }

  /** under the table: each column kept on the platform, its counts and Send again for the refused grades */
  section(ctx: InstContext, s: Status | null, classId: string, done: () => void): TemplateResult | typeof nothing {
    if (!s) return nothing;
    const items = s.lineItems ?? [];
    const lms = this.#lms(s);
    const scores = s.scores ?? [];
    return html`<section class="lm-marks" aria-labelledby="lm-marks-h">
      <h2 id="lm-marks-h" class="ia-row">
        ${icon('send')}<span>${this.#t('title', { lms })}</span>${instTip(k => this.#host.words.t(k), this.#t('titleTip', { lms }))}
      </h2>
      ${
        items.length
          ? html`<ul class="ia-list">
              ${items.map(li => {
                const mine = scores.filter(x => x.assignmentId === li.assignmentId);
                const count = (m: Mark): number => mine.filter(x => markOf(x) === m).length;
                const failed = mine.filter(x => markOf(x) === 'failed').map(x => x.learnerId);
                return html`<li class="ia-item" data-assignment=${li.assignmentId}>
                  <span class="ia-row"><b>${li.label}</b><span class="ia-muted">${this.#t('outOf', { n: li.scoreMaximum })}</span></span>
                  <span class="ia-row">
                    ${(['sent', 'waiting', 'failed'] as const).map(m =>
                      count(m) ? html`<span class="ia-pill lm-mark lm-mark-${m}">${this.#t(m, { n: count(m) })}</span>` : nothing,
                    )}
                    ${mine.length ? nothing : html`<span class="ia-muted">${this.#t('none')}</span>`}
                    ${
                      failed.length
                        ? html`<button
                            type="button"
                            class="ia-btn lm-resend"
                            ?disabled=${!!this.#cmd.busy}
                            @click=${() => {
                              const input = { tenantId: ctx.tenant.id, classId, assignmentId: li.assignmentId, learnerIds: failed };
                              void this.#cmd
                                .run('resend', input, key => ctx.ops.integLtiPostScore(input, { idempotencyKey: key }))
                                .then(r => {
                                  if (!r) return;
                                  ctx.toast(this.#t('queued', { n: r.queued }));
                                  done();
                                });
                            }}
                          >
                            ${icon('regenerate')}<span>${this.#t('resend')}</span>
                          </button>`
                        : nothing
                    }
                  </span>
                </li>`;
              })}
            </ul>`
          : html`<p class="ia-muted">${this.#t('noColumns', { lms })}</p>`
      }
      ${this.#cmd.failure('resend')}
    </section>`;
  }
}
