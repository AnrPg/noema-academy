/**
 * #/inst/tutor/client/:clientId/report/:reportId? — a progress report (docs/adr/044). Without a report: the tutor names
 * the period and a message and previews it (a draft only they read). With one: its figures as the server worked them out
 * (lessons held and their minutes, cancellings and the late ones, lessons to come, what is owed); a draft is sent as it
 * is to the learner and the paying guardian. When the lessons or the money changed since the preview the server refuses
 * it (stale): the screen says so and previews it again in one step.
 * #/inst/tutor/lessons/:clientId/report/:reportId — the sent report as its learner or guardian reads it (TutorLessonReport).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { DATE, dateValue, field, ico, iso, TutorScreen, values, WHEN } from './inst-kit.ts';

const DAY = 86_400_000;

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id,
    reportId = ctx.params['reportId'];
  if (!reportId) return { report: undefined };
  return { report: (await ctx.ops.tutorGetReport({ tenantId, reportId })).report };
}

type Report = NonNullable<Awaited<ReturnType<typeof load>>['report']>;

export class TutorReport extends TutorScreen {
  #data = new InstLoad(this, load);
  protected own = 'tutor.report';

  async #preview(input: { from: string; to: string; message?: string }): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const full = { tenantId: c.tenant.id, clientId: c.params['clientId'] ?? '', ...input };
    const out = await this.command('preview', full, key => c.ops.tutorPreviewProgressReport(full, { idempotencyKey: key }));
    if (out) c.go(c.href(this.own, { clientId: full.clientId, reportId: out.id }));
  }

  async #send(r: Report): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, reportId: r.id };
    if (
      await this.command(
        'send',
        input,
        key => c.ops.tutorSendProgressReport(input, { idempotencyKey: key }),
        this.t('inst.tutor.report.sentDone'),
      )
    )
      await this.#data.reload();
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-tutor">
      <h1>${this.t('inst.tutor.report.title')}</h1>
      ${c.params['reportId'] ? this.#data.render(this.i18n, d => (d.report ? this.#report(c, d.report) : html``)) : this.#form()}
    </section>`;
  }

  #form(): TemplateResult {
    const now = Date.now();
    return html`<form
      @submit=${(e: Event) => {
        const v = values(e);
        const from = new Date((v['from'] ?? '') + 'T00:00:00').getTime(),
          to = new Date((v['to'] ?? '') + 'T23:59:59').getTime();
        if (!Number.isFinite(from) || !Number.isFinite(to)) return;
        void this.#preview({ from: iso(from), to: iso(to), ...(v['message'] ? { message: v['message'] } : {}) });
      }}
    >
      <p class="ia-muted">${this.t('inst.tutor.report.lead')}</p>
      <div class="tt-fields">
        ${field(this.t('inst.tutor.report.from'), html`<input type="date" name="from" required value=${dateValue(now - 30 * DAY)} />`)}
        ${field(this.t('inst.tutor.report.to'), html`<input type="date" name="to" required value=${dateValue(now)} />`)}
      </div>
      ${field(this.t('inst.tutor.report.message'), html`<textarea name="message" maxlength="4000"></textarea>`, this.t('inst.tutor.report.messageTip'))}
      ${this.said('preview')} ${this.submit('preview', this.t('inst.tutor.report.preview'), 'eye')}
    </form>`;
  }

  #report(c: InstContext, r: Report): TemplateResult {
    const f = r.figures;
    const fig = (key: string, v: number): TemplateResult => this.fig(this.t(key), this.i18n.format.number(v));
    const stale = this.#stale;
    return html`<div class="tt-split">
        <span>${this.i18n.format.date(r.from, DATE)} – ${this.i18n.format.date(r.to, DATE)}</span>
        <span class="ia-pill">${this.t('inst.tutor.report.' + r.status)}</span>
      </div>
      <div class="tt-figs">
        ${fig('inst.tutor.report.lessons', f.lessons)} ${fig('inst.tutor.report.minutes', f.minutes)}
        ${fig('inst.tutor.report.cancelled', f.cancelled)} ${fig('inst.tutor.report.late', f.lateCancelled)}
        ${fig('inst.tutor.report.upcoming', f.upcoming)}
      </div>
      ${this.money(f.balances)}
      ${
        r.message
          ? html`<div class="ia-card">
              <span class="ia-muted">${this.t('inst.tutor.report.message')}</span>
              <p>${r.message}</p>
            </div>`
          : nothing
      }
      ${
        r.status === 'sent' && r.sentAt
          ? html`<p class="ia-muted">${this.t('inst.tutor.report.sentAt', { date: this.i18n.format.date(r.sentAt, WHEN) })}</p>`
          : nothing
      }
      ${
        r.status === 'draft' && r.tutorId === c.person
          ? html`<p class="ia-muted">${this.t('inst.tutor.report.draftNote')}</p>
              ${this.said('send')}
              <div class="ia-actions">
                <button class="ia-btn tt-main" ?disabled=${this.busy === 'send'} @click=${() => void this.#send(r)}>
                  ${ico('send', this.t('inst.tutor.report.send'))}
                </button>
                ${
                  stale
                    ? html`<button
                        class="ia-btn"
                        @click=${() => void this.#preview({ from: r.from, to: r.to, ...(r.message ? { message: r.message } : {}) })}
                      >
                        ${ico('regenerate', this.t('inst.tutor.report.again'))}
                      </button>`
                    : nothing
                }
              </div>`
          : nothing
      }`;
  }

  get #stale(): boolean {
    return this.problem?.at === 'send' && this.problem.text === this.t('inst.tutor.err.stale');
  }
}

/** a sent report as its learner or guardian reads it */
export class TutorLessonReport extends TutorReport {
  protected override own = 'tutor.lessonReport';
}
