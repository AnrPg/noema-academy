/**
 * The marks of grades sent back to a learning platform, in the gradebook (docs/adr/103, the owner's choice C · Marks in
 * the gradebook): beside each learner, how their grades went (sent, waiting, refused); under the table, each column the
 * platform keeps with its counts and Send again for the refused ones (integ.lti_post_score). From integ.lti_class_status.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import type { IntegLtiClassStatusOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, InstCommand, instTip, type InstScreen } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { kindOfIssuer } from './inst-lms-kit.ts';

type Status = IntegLtiClassStatusOutput;
type Score = NonNullable<Status['scores']>[number];
type Mark = 'sent' | 'waiting' | 'failed';

const markOf = (s: Score): Mark => (s.status === 'sent' ? 'sent' : s.status === 'failed' ? 'failed' : 'waiting');
const RANK: Record<Mark, number> = { failed: 2, waiting: 1, sent: 0 };

/** a class's status with the platform, or null when it has none (not linked, or not this person's to read) */
export async function ltiStatus(ctx: InstContext, classId: string): Promise<Status | null> {
  const s = await ctx.ops.integLtiClassStatus({ tenantId: ctx.tenant.id, classId }).catch((e: unknown) => {
    if (typeof e === 'object' && e !== null && 'code' in e) return null; // refused: the gradebook shows no marks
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

  /** a learner's mark beside their final grade: the worst of their grades sent back, nothing when none was */
  learner(s: Status | null, learnerId: string): TemplateResult | typeof nothing {
    const mine = (s?.scores ?? []).filter(x => x.learnerId === learnerId).map(markOf);
    if (!s || !mine.length) return nothing;
    const worst = mine.reduce((a, b) => (RANK[b] > RANK[a] ? b : a));
    const n = mine.filter(m => m === worst).length;
    return html`<span class="ia-pill lm-mark lm-mark-${worst}" data-mark=${worst} title=${this.#t('tip.' + worst, { lms: this.#lms(s) })}
      >${icon(worst === 'sent' ? 'check' : worst === 'failed' ? 'alert' : 'send')}<span>${this.#t(worst, { n })}</span></span
    >`;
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
