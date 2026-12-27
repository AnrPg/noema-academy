/**
 * #/inst/wellbeing and #/inst/wellbeing/alert/:alertId — wellbeing alerts for the school counsellor and the wellbeing alert
 * reviewer (docs/adr/097, UI-4 "Wellbeing alerts", the owner's choice A: review cards). Only these two unit roles read
 * them (the nav entry asks the server: InstScreenDef.shows); an alert never reaches the learner, the family or the
 * teachers without a person's review, and what leaves is only an invitation to talk.
 *
 * Each card (agents.list_wellbeing_alerts, agents.get_wellbeing_alert): what was noticed in plain words, why (ⓘ: the
 * explanation and what it is not), and what the reader may do — acknowledge, dismiss or note (agents.review_wellbeing_alert),
 * hand to the counsellor, or, a counsellor after a review, invite someone to talk (agents.route_wellbeing_alert). "Look
 * for signs now" runs agents.scan_wellbeing over the reader's reach.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instMenu, instTip, type InstMenuItem } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { ReportsScreen } from './inst-base.ts';

type Alert = Awaited<ReturnType<InstContext['ops']['agentsGetWellbeingAlert']>>;
type Act = 'acknowledge' | 'dismiss' | 'note' | 'escalate' | 'contact' | 'reopen';
type Form = 'note' | 'contact' | 'dismiss';
const TARGETS = ['learner', 'guardians', 'teachers'] as const;

/** the alerts to show: the open ones (or the one asked for), and those dismissed here since the page opened (`kept`: they
    stay on the page, with Reopen, so a dismissal can be undone — phase-4 review round 2 S3-R2-03) */
async function load(ctx: InstContext, kept: readonly string[] = []): Promise<Alert[]> {
  const t = ctx.tenant.id;
  const one = ctx.params['alertId'];
  const open = one ? [one] : (await ctx.ops.agentsListWellbeingAlerts({ tenantId: t, limit: 20 })).alerts.map(a => a.id);
  const ids = one ? open : [...new Set([...open, ...kept])];
  const all = await Promise.all(ids.map(alertId => ctx.ops.agentsGetWellbeingAlert({ tenantId: t, alertId })));
  await ctx.people.load([...all.map(a => a.alert.learnerId), ...all.flatMap(a => a.history.map(h => h.reviewedBy))]);
  return all;
}

export class ReportsWellbeing extends ReportsScreen {
  /** the alerts dismissed on this page (S3-R2-03): they stay shown until the page is left, with Reopen */
  #kept = new Set<string>();
  #data = new InstLoad(this, (ctx: InstContext) => load(ctx, [...this.#kept]));
  #target = new Map<string, string>();
  /**
   * the form open on a card (S3-09: the note box only on demand): a private note, the counsellor's invitation, or a
   * dismissal, which asks why and is confirmed there (S3-R2-03: never one click in ⋮)
   */
  #form = new Map<string, Form>();
  /** the card whose dismissal was asked without a reason */
  #why = new Set<string>();

  #show(id: string, form: Form | null): void {
    this.#why.delete(id);
    if (form) this.#form.set(id, form);
    else this.#form.delete(id);
    this.requestUpdate();
    if (form) void this.updateComplete.then(() => this.querySelector<HTMLElement>(`#wb-n-${CSS.escape(id)}`)?.focus());
  }

  async #act(a: Alert, what: Act, card: HTMLElement): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const note = card.querySelector('textarea')?.value.trim() ?? '';
    // a dismissal says why (S3-R2-03): the reason is kept in the alert's history, beside who dismissed it
    if (what === 'dismiss' && !note) {
      this.#why.add(a.alert.id);
      this.requestUpdate();
      void this.updateComplete.then(() => card.querySelector<HTMLElement>('textarea')?.focus());
      return;
    }
    const base = { tenantId: c.tenant.id, alertId: a.alert.id, revision: a.alert.revision, ...(note ? { note } : {}) };
    const ok = await this.run(a.alert.id, async () => {
      if (what === 'escalate') await c.ops.agentsRouteWellbeingAlert({ ...base, to: 'counsellor' });
      else if (what === 'contact')
        await c.ops.agentsRouteWellbeingAlert({ ...base, to: (this.#target.get(a.alert.id) ?? 'learner') as (typeof TARGETS)[number] });
      // Reopen: the server takes an acknowledgement of a dismissed alert as its reopening (docs/adr/097)
      else await c.ops.agentsReviewWellbeingAlert({ ...base, decision: what === 'reopen' ? 'acknowledge' : what });
    });
    if (ok) {
      this.#form.delete(a.alert.id);
      this.#why.delete(a.alert.id);
      if (what === 'dismiss') this.#kept.add(a.alert.id);
      c.toast(this.r('wb.done.' + what));
      await this.#data.reload();
      if (what === 'dismiss' || what === 'reopen')
        void this.updateComplete.then(() =>
          this.querySelector<HTMLElement>(
            `[data-alert="${CSS.escape(a.alert.id)}"] [data-act="${what === 'dismiss' ? 'reopen' : 'acknowledge'}"]`,
          )?.focus(),
        );
    }
  }

  async #scan(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    let raised = 0;
    const ok = await this.run('scan', async () => {
      raised = (await c.ops.agentsScanWellbeing({ tenantId: c.tenant.id })).raised;
    });
    if (ok) {
      c.toast(this.r('wb.scanned', { n: raised }));
      await this.#data.reload();
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const one = !!c.params['alertId'];
    return html`<section class="ia-page ia-p4 ia-reports rp-wellbeing">
      <div class="ia-head">
        <h1>${this.r('wb.title')}</h1>
        <span class="ia-row"
          ><span class="ia-pill">${icon('lock')} ${this.r('wb.onlyYou')}</span>
          ${one ? nothing : html`<button type="button" class="ia-btn" data-act="scan" ?disabled=${!!this.cmd.busy} @click=${() => void this.#scan()}>${icon('search')}<span>${this.r('wb.scan')}</span></button>`}</span
        >
      </div>
      ${this.failure('scan')}
      ${this.#data.render(
        this.i18n,
        list =>
          html`<ul class="ia-list rp-alerts">
            ${list.map(a => this.#card(a, one))}
          </ul>`,
        {
          when: l => !l.length,
          text: this.r('wb.none'),
        },
      )}
      <p class="p4-note">${this.t('inst.wellbeing.explain_not')}</p>
    </section>`;
  }

  /**
   * One primary action on the card (S3-09: the mockup's short review cards): Acknowledge a new alert, else — the
   * counsellor — Invite to talk; Add a note, Hand to the counsellor (never offered to the counsellor: S3-05) and Dismiss
   * in ⋮. The note box (and the counsellor's choice of whom to invite) opens only when asked for.
   */
  #actions(a: Alert, btn: (what: Act, ico: Parameters<typeof icon>[0], main?: boolean) => TemplateResult): TemplateResult {
    const al = a.alert;
    const may = a.youMay;
    const form = this.#form.get(al.id);
    const invite = may.contact && al.status !== 'new' && al.status !== 'contacted';
    const menu: InstMenuItem[] = [
      ...(may.review && form !== 'note'
        ? [
            {
              label: this.t('inst.wellbeing.action.note'),
              icon: 'edit' as const,
              run: () => {
                this.#show(al.id, 'note');
              },
            },
          ]
        : []),
      ...(may.escalate && !may.contact && al.status !== 'escalated'
        ? [
            {
              label: this.t('inst.wellbeing.action.escalate'),
              icon: 'user' as const,
              cls: 'wb-escalate',
              run: () => void this.#act(a, 'escalate', this.#cardOf(al.id)),
            },
          ]
        : []),
      ...(may.review
        ? [
            {
              label: this.t('inst.wellbeing.action.dismiss'),
              icon: 'close' as const,
              cls: 'wb-dismiss',
              run: () => {
                this.#show(al.id, 'dismiss');
              },
            },
          ]
        : []),
    ];
    const cancel = html`<button
      type="button"
      class="ia-btn"
      data-act="cancel"
      @click=${() => {
        this.#show(al.id, null);
      }}
    >
      ${this.r('cancel')}
    </button>`;
    const why = this.#why.has(al.id);
    return html`${
        form
          ? html`<div class="p4-field">
                <label for=${'wb-n-' + al.id}>${this.r(form === 'dismiss' ? 'wb.why' : 'wb.note')}</label
                ><textarea
                  id=${'wb-n-' + al.id}
                  maxlength="2000"
                  ?required=${form === 'dismiss'}
                  aria-invalid=${why ? 'true' : nothing}
                  aria-describedby=${form === 'dismiss' ? 'wb-w-' + al.id : nothing}
                  @input=${() => {
                    this.changed();
                  }}
                ></textarea>
              </div>
              ${
                form === 'dismiss'
                  ? html`<p id=${'wb-w-' + al.id} class=${why ? 'ia-err' : 'ia-muted'} role=${why ? 'alert' : nothing}>
                      ${this.r(why ? 'wb.whyNeeded' : 'wb.dismissHint')}
                    </p>`
                  : nothing
              }
              ${
                form === 'contact'
                  ? html`<div class="p4-field">
                      <label for=${'wb-t-' + al.id}>${this.r('wb.inviteWho')}</label>
                      <select
                        id=${'wb-t-' + al.id}
                        @change=${(e: Event) => {
                          this.#target.set(al.id, (e.target as HTMLSelectElement).value);
                        }}
                      >
                        ${TARGETS.map(k => html`<option value=${k} ?selected=${k === (this.#target.get(al.id) ?? 'learner')}>${this.t('inst.wellbeing.target.' + k)}</option>`)}
                      </select>
                    </div>`
                  : nothing
              }`
          : nothing
      }
      ${this.failure(al.id)}
      <div class="ia-actions">
        ${
          form === 'note'
            ? html`${this.#confirm(a, 'note', 'wb.keepNote', 'check')} ${cancel}`
            : form === 'dismiss'
              ? html`${this.#confirm(a, 'dismiss', 'wb.dismissSure', 'close')} ${cancel}`
              : form === 'contact'
                ? html`${this.#confirm(a, 'contact', 'wb.sendInvite', 'chat')} ${cancel}`
                : may.review && al.status === 'new'
                  ? btn('acknowledge', 'check', true)
                  : invite
                    ? html`<button
                        type="button"
                        class="ia-btn rp-primary"
                        data-act="contact"
                        @click=${() => {
                          this.#show(al.id, 'contact');
                        }}
                      >
                        ${icon('chat')}<span>${this.t('inst.wellbeing.action.contact')}</span>
                      </button>`
                    : nothing
        }
        ${menu.length && !form ? instMenu(this.r('wb.more', { name: this.who(al.learnerId) }), menu, 'wb-more') : nothing}
      </div>`;
  }

  #cardOf(id: string): HTMLElement {
    return this.querySelector<HTMLElement>(`[data-alert="${CSS.escape(id)}"]`) ?? this;
  }

  #confirm(a: Alert, what: 'note' | 'contact' | 'dismiss', label: string, ico: Parameters<typeof icon>[0]): TemplateResult {
    return html`<button
      type="button"
      class="ia-btn rp-primary"
      data-act=${what}
      ?disabled=${!!this.cmd.busy}
      @click=${(e: Event) => void this.#act(a, what, (e.currentTarget as HTMLElement).closest('li') as HTMLElement)}
    >
      ${icon(ico)}<span>${this.r(label)}</span>
    </button>`;
  }

  #card(a: Alert, one: boolean): TemplateResult {
    const al = a.alert;
    const closed = al.status === 'dismissed';
    // an acknowledgement right after a dismissal reopened the alert (S3-R2-03): the history says so
    const steps = [...a.history].sort((x, y) => x.reviewedAt.localeCompare(y.reviewedAt));
    const reopened = new Set(steps.filter((h, i) => h.action === 'acknowledge' && steps[i - 1]?.action === 'dismiss'));
    const btn = (what: Act, ico: Parameters<typeof icon>[0], main = false): TemplateResult =>
      html`<button
        type="button"
        class="ia-btn ${main ? 'rp-primary' : ''}"
        data-act=${what}
        ?disabled=${!!this.cmd.busy}
        @click=${(e: Event) => void this.#act(a, what, (e.currentTarget as HTMLElement).closest('li') as HTMLElement)}
      >
        ${icon(ico)}<span>${this.t('inst.wellbeing.action.' + what)}</span>
      </button>`;
    return html`<li class="ia-card p4-sec" data-alert=${al.id} data-status=${al.status}>
      <span class="ia-row"
        ><b>${this.who(al.learnerId)}</b>
        <span class="ia-pill ${al.status === 'new' ? 'p4-warn' : al.status === 'dismissed' ? 'p4-plain' : 'p4-ok'}"
          >${this.t('inst.wellbeing.status.' + al.status)}</span
        >
        ${al.origin === 'agent' ? html`<span class="ia-pill p4-warn">${this.t('inst.wellbeing.origin.agent')}</span>` : nothing}</span
      >
      <ul class="rp-signals">
        ${al.signals.map(s => html`<li>${this.t(s.key, s.params as Record<string, number>)}</li>`)}
      </ul>
      <span class="ia-row ia-muted"
        >${this.r('wb.noticed', { when: this.date(al.raisedAt) })}${instTip(k => this.t(k), html`${this.t(a.explanation.key)} ${this.t(a.explanation.not)}`)}</span
      >
      ${
        closed
          ? html`${this.failure(al.id)}
              <div class="ia-actions">
                <button
                  type="button"
                  class="ia-btn"
                  data-act="reopen"
                  ?disabled=${!!this.cmd.busy}
                  @click=${(e: Event) => void this.#act(a, 'reopen', (e.currentTarget as HTMLElement).closest('li') as HTMLElement)}
                >
                  ${icon('undo')}<span>${this.r('wb.reopen')}</span>
                </button>
              </div>`
          : this.#actions(a, btn)
      }
      ${
        one || a.history.length
          ? html`<details class="p4-fold" ?open=${one}>
              <summary>${this.r('wb.history', { n: a.history.length })}</summary>
              <ul class="ia-list">
                ${a.history.map(h => html`<li class="ia-muted">${this.date(h.reviewedAt)} · ${this.who(h.reviewedBy)} · ${reopened.has(h) ? this.r('wb.reopen') : this.t('inst.wellbeing.action.' + h.action)}${h.routedTo ? ' → ' + this.t('inst.wellbeing.target.' + h.routedTo) : ''}${h.note ? html`<p class="p4-quote">${h.note}</p>` : nothing}</li>`)}
              </ul>
            </details>`
          : nothing
      }
    </li>`;
  }
}
