/**
 * #/inst/teaching/training/observe — peer observations (docs/adr/100, UI-6): what is asked of you to observe, what you
 * received, and what you asked (tdev.list_observations). Only the two people of an observation read it: nobody else, no
 * manager, no report. Ask for an observation is the main action; the practice groups are the pool of observers.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { linkBtn, muted, row, TrainScreen } from './inst-base.ts';
import { aboutText, otherName, PEERS_CSS, type Observation } from './inst-peers-kit.ts';
import { adoptInstCss } from '../../../ui/screens/inst/kit.ts';

export class TrainingObserve extends TrainScreen {
  #data = new InstLoad(this, ctx => ctx.ops.tdevListObservations({ tenantId: ctx.tenant.id, locale: this.locale }));

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-training-peers', PEERS_CSS);
  }

  protected override reloadData(): void {
    void this.#data.reload();
  }

  #date = (iso: string): string =>
    this.i18n.format.date(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  #item(c: InstContext, o: Observation, line: string): TemplateResult {
    return html`<li>
      <a class="ia-item pr-obs" data-obs=${o.id} href=${c.href('training.observation', { observationId: o.id })}>
        <span class="ia-row it-split"><b>${line}</b><span class="ia-pill">${this.t('inst.tdev.obs.status.' + o.status)}</span></span>
        <span class="ia-muted">${aboutText(this.t.bind(this), this.#date, o)}</span>
        <span class="ia-muted">${o.focus.map(f => f.label).join(' · ')}</span>
      </a>
    </li>`;
  }

  #section(id: string, title: string, items: readonly TemplateResult[], empty: string): TemplateResult {
    return html`<section aria-labelledby=${id}>
      <h2 id=${id}>${title}</h2>
      ${
        items.length
          ? html`<ul class="ia-list">
              ${items}
            </ul>`
          : muted(empty)
      }
    </section>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-observe">
      <div class="ia-head">
        <h1>${this.t('inst.tdev.obs.title')}</h1>
        <span class="ia-pill it-private" title=${this.t('inst.tdev.obs.private')}>${this.t('inst.tdev.t6peer.pairs')}</span>
      </div>
      ${row(
        linkBtn(this.t('inst.tdev.obs.request'), 'eye', c.href('training.observe-ask'), true),
        linkBtn(this.t('inst.tdev.group.title'), 'people', c.href('training.groups')),
      )}
      ${this.show(this.#data, d => {
        const t = this.t.bind(this);
        const toDo = d.askedOfMe.filter(o => o.status === 'requested');
        const done = d.askedOfMe.filter(o => o.status !== 'requested');
        const received = d.asked.filter(o => o.status === 'submitted');
        const open = d.asked.filter(o => o.status !== 'submitted');
        return html`${this.#section(
            'pr-todo',
            this.t('inst.tdev.t6peer.toObserve', { n: toDo.length }),
            toDo.map(o => this.#item(c, o, this.t('inst.tdev.t6peer.observeWho', { name: otherName(t, o) }))),
            this.t('inst.tdev.t6peer.noneToObserve'),
          )}
          ${this.#section(
            'pr-received',
            this.t('inst.tdev.t6peer.received', { n: received.length }),
            received.map(o => this.#item(c, o, this.t('inst.tdev.t6peer.byWho', { name: otherName(t, o) }))),
            this.t('inst.tdev.t6peer.noneReceived'),
          )}
          ${this.#section(
            'pr-asked',
            this.t('inst.tdev.t6peer.askedOpen', { n: open.length }),
            open.map(o => this.#item(c, o, this.t('inst.tdev.t6peer.askedWho', { name: otherName(t, o) }))),
            this.t('inst.tdev.t6peer.noneAsked'),
          )}
          ${
            done.length
              ? html`<details class="pr-done">
                  <summary>${this.t('inst.tdev.t6peer.answered', { n: done.length })}</summary>
                  <ul class="ia-list">
                    ${done.map(o => this.#item(c, o, this.t('inst.tdev.t6peer.observeWho', { name: otherName(t, o) })))}
                  </ul>
                </details>`
              : nothing
          }
          <p class="ia-muted">${this.t('inst.tdev.obs.noScore')} ${instTip(t, this.t('inst.tdev.obs.private'))}</p>`;
      })}
    </section>`;
  }
}
