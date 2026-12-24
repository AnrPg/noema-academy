/**
 * The learner's side of the share contract (docs/adr/018 E1-SHARE): what their classes see of their learning.
 *
 *  #/inst/class/sharing — their contracts (learn.get_share_contract): those waiting for an answer, those sharing now
 *    (or paused while their consent is withdrawn), those over; and what the server holds of their learning here, which
 *    they can take with them (enrol.portability_preview, enrol.export_my_learning).
 *  #/inst/class/sharing/<contractId> — one contract, clearly, before they answer: the subjects, the kinds of events, each
 *    event or daily totals, from when and until when, what is never shared; Accept or Decline (learn.set_share_contract);
 *    once it shares, what the class has seen (the same totals and events its teachers read, learn.get_shared_events) and
 *    Stop sharing.
 *
 * The owner's layout of the list (phase 2 choices, "B · One card per class with a switch"): one card per agreement with
 * what the class sees; its switch starts sharing (Agree and share, or Decline, after the terms are shown) or stops it
 * (after "Stop sharing?"); "Details" opens the agreement's own page; "Your data here" folds below.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { LearnGetShareContractOutput, LearnGetSharedEventsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { instError, InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, ClassScreen, muted, part, row, ruleOf } from './inst-base.ts';
import { groupContracts } from './inst-model.ts';

type Contract = LearnGetShareContractOutput['contracts'][number];

const classTitles = async (ctx: InstContext): Promise<ReadonlyMap<string, string>> => {
  const out = await ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }).catch(() => ({ spaces: [] }));
  return new Map(out.spaces.map(s => [s.id, s.title]));
};

class ShareBase extends ClassScreen {
  protected where(k: Contract, titles: ReadonlyMap<string, string>): string {
    return (k.classId && titles.get(k.classId)) || this.t('inst.class.share.theInstitution');
  }
  protected state(k: Contract): TemplateResult {
    return html`<span class="ia-pill">${this.t('inst.class.share.state.' + k.state)}</span>`;
  }
  protected kind(type: string): string {
    return this.t('inst.class.type.' + type);
  }

  /** answers a contract (learn.set_share_contract): accept, decline or end; → whether it worked (the toast said so) */
  protected async answer(c: InstContext, contractId: string, action: 'accept' | 'decline' | 'end'): Promise<boolean> {
    const done = await this.run(
      'answer',
      [contractId, action],
      idempotencyKey => c.ops.learnSetShareContract({ tenantId: c.tenant.id, action, contractId }, { idempotencyKey }),
      e => {
        const r = ruleOf(e);
        return r === 'no_consent' || r === 'erasing' || r === 'state' ? this.t('inst.class.share.refused.' + r) : null;
      },
    );
    if (done) c.toast(this.t('inst.class.share.done.' + action));
    return !!done;
  }

  /** the terms of a contract: with whom, which courses, what, how much detail, when */
  protected terms(k: Contract, where: string): TemplateResult {
    const pills = (xs: readonly string[], f: (x: string) => string) =>
      html`<ul class="ic-pills">
        ${xs.map(x => html`<li class="ia-pill">${f(x)}</li>`)}
      </ul>`;
    const T = (k2: string): string => this.t('inst.class.share.' + k2);
    return html`<dl class="ic-terms ia-card">
      <dt>${T('with')}</dt>
      <dd><b>${where}</b></dd>
      <dt>${T('subjects')}</dt>
      <dd>${pills(k.subjects, s => s)}</dd>
      <dt>${T('kinds')}</dt>
      <dd>${pills(k.types, t => this.kind(t))}</dd>
      <dt>${T('detail')}</dt>
      <dd>${T('detail.' + k.detail)}</dd>
      <dt>${T('when')}</dt>
      <dd>${this.when(k)}</dd>
    </dl>`;
  }

  protected when(k: Contract): string {
    return k.until
      ? this.t('inst.class.share.between', { from: this.day(k.from), until: this.day(k.until) })
      : this.t('inst.class.share.from', { from: this.day(k.from) });
  }
}

export class ShareList extends ShareBase {
  #data = new InstLoad(this, async ctx => {
    const [mine, titles, held] = await Promise.all([
      ctx.ops.learnGetShareContract({ tenantId: ctx.tenant.id }),
      classTitles(ctx),
      ctx.ops.enrolPortabilityPreview({ tenantId: ctx.tenant.id }).catch(() => null),
    ]);
    return { contracts: mine.contracts, titles, held };
  });

  async #export(c: InstContext): Promise<void> {
    const win = this.ownerDocument.defaultView;
    // the export comes in pages (S2-34): the first page's document, with every page's events joined
    const out = await this.run('export', null, async idempotencyKey => {
      const first = await c.ops.enrolExportMyLearning({ tenantId: c.tenant.id }, { idempotencyKey });
      const events = [...first.events];
      let cursor = first.next;
      for (let page = 1; cursor !== undefined; page++) {
        const more = await c.ops.enrolExportMyLearning(
          { tenantId: c.tenant.id, cursor },
          { idempotencyKey: `${idempotencyKey}:${String(page)}` },
        );
        events.push(...more.events);
        cursor = more.next;
      }
      return {
        tenantId: first.tenantId,
        exportedAt: first.exportedAt,
        enrolments: first.enrolments,
        contracts: first.contracts,
        events,
      };
    });
    if (!out || !win) return;
    const url = win.URL.createObjectURL(new win.Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
    const a = this.ownerDocument.createElement('a');
    a.href = url;
    a.download = `learning-${out.exportedAt.slice(0, 10)}.json`;
    a.click();
    win.setTimeout(() => {
      win.URL.revokeObjectURL(url);
    }, 1000);
  }

  /** the card whose switch asks to be confirmed, and which way */
  #ask: { readonly id: string; readonly on: boolean } | null = null;

  #flip(k: Contract, on: boolean): void {
    this.#ask = this.#ask?.id === k.id ? null : { id: k.id, on };
    this.requestUpdate();
    if (this.#ask) void this.updateComplete.then(() => this.querySelector<HTMLElement>('.ic-confirm button')?.focus());
  }

  async #answer(c: InstContext, k: Contract, action: 'accept' | 'decline' | 'end'): Promise<void> {
    if (await this.answer(c, k.id, action)) {
      this.#ask = null;
      void this.#data.reload();
    }
  }

  #confirm(c: InstContext, k: Contract, where: string): TemplateResult {
    const off = !!this.busy;
    const later = btn(this.t(this.#ask?.on ? 'inst.class.share.later' : 'inst.class.share.keep'), 'close', () => {
      this.#flip(k, false);
    });
    return this.#ask?.on
      ? html`<div class="ic-confirm ic-form">
          <p>${this.t('inst.class.share.ask', { where })}</p>
          ${this.terms(k, where)} ${muted(this.t('inst.class.share.never'))} ${this.failure('answer')}
          ${row(
            btn(this.t('inst.class.share.accept'), 'check', () => void this.#answer(c, k, 'accept'), { main: true, off }),
            btn(this.t('inst.class.share.decline'), 'close', () => void this.#answer(c, k, 'decline'), { off }),
            later,
          )}
        </div>`
      : html`<div class="ic-confirm ic-form">
          <p>${this.t('inst.class.share.stopAsk', { where })}</p>
          ${this.failure('answer')}
          ${row(
            btn(this.t('inst.class.share.stop'), 'stop', () => void this.#answer(c, k, 'end'), { main: true, off }),
            later,
          )}
        </div>`;
  }

  #card(c: InstContext, k: Contract, titles: ReadonlyMap<string, string>): TemplateResult {
    const where = this.where(k, titles);
    const on = k.state === 'active' || k.state === 'paused';
    const can = on || k.state === 'proposed';
    return html`<li class="ia-card ic-share">
      <div class="ia-head">
        <b>${where}</b>
        <span class="ia-row"
          ><span class="ia-muted">${this.t('inst.class.share.state.' + k.state)}</span>${
            can
              ? html`<button
                  type="button"
                  class="ic-sw"
                  role="switch"
                  aria-checked=${String(on)}
                  aria-label=${this.t('inst.class.share.switch', { where })}
                  @click=${() => {
                    this.#flip(k, !on);
                  }}
                ></button>`
              : nothing
          }</span
        >
      </div>
      ${
        k.state === 'declined'
          ? nothing
          : html`<ul class="ic-pills">
                ${k.types.map(t => html`<li class="ia-pill">${this.kind(t)}</li>`)}
              </ul>
              ${muted(this.t('inst.class.share.short.' + k.detail) + ' · ' + this.when(k))}`
      }
      ${k.state === 'paused' ? muted(this.t('inst.class.share.paused')) : nothing}
      ${this.#ask?.id === k.id ? this.#confirm(c, k, where) : nothing}
      <a class="ic-more" href=${c.href('class.contract', { contractId: k.id })}>${this.t('inst.class.share.details', { where })}</a>
    </li>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, d => {
      const g = groupContracts(d.contracts);
      const h = d.held;
      return html`${
          d.contracts.length
            ? html`<ul class="ia-list">
                ${[...g.waiting, ...g.sharing, ...g.over].map(k => this.#card(c, k, d.titles))}
              </ul>`
            : html`<p class="ia-card">${this.t('inst.class.share.none')}</p>`
        }
        <details class="ic-held">
          <summary>${this.t('inst.class.share.held')}</summary>
          <div class="ic-form">
            ${
              h
                ? html`<p>
                      ${this.t('inst.class.share.heldCounts', { enrolments: h.enrolments, contracts: h.contracts, events: h.sharedEvents })}
                    </p>
                    ${h.logStaysOnDevice ? muted(this.t('inst.class.share.onDevice')) : nothing}`
                : nothing
            }
            ${this.failure('export')}
            ${row(btn(this.t('inst.class.share.export'), 'download', () => void this.#export(c), { off: !!this.busy }))}
          </div>
        </details>`;
    });
    return html`<div class="ia-page ia-class ic-sharing">
      <h1>${this.t('inst.class.share.title')}</h1>
      <p class="ia-row ia-muted">
        ${this.t('inst.class.share.leadShort')}
        <noema-tip topic=${this.t('inst.class.share.title')}
          >${this.t('inst.class.share.lead')} ${this.t('inst.class.share.never')}</noema-tip
        >
      </p>
      ${body}
    </div>`;
  }
}

export class ShareContract extends ShareBase {
  #data = new InstLoad(this, async ctx => {
    const contractId = ctx.params['contractId'] ?? '';
    const [got, titles] = await Promise.all([ctx.ops.learnGetShareContract({ tenantId: ctx.tenant.id, contractId }), classTitles(ctx)]);
    const k = got.contracts[0];
    let events: LearnGetSharedEventsOutput | null = null,
      failed: unknown = null;
    if (k && k.state !== 'proposed' && k.state !== 'declined')
      events = await ctx.ops.learnGetSharedEvents({ tenantId: ctx.tenant.id, contractId, limit: 20 }).catch((e: unknown) => {
        failed = e;
        return null;
      });
    return { k, titles, events, failed };
  });
  #confirm = false;

  async #set(c: InstContext, action: 'accept' | 'decline' | 'end'): Promise<void> {
    if (await this.answer(c, c.params['contractId'] ?? '', action)) {
      this.#confirm = false;
      void this.#data.reload();
    }
  }

  #ask(on: boolean): void {
    this.#confirm = on;
    this.requestUpdate();
  }

  #seen(k: Contract, events: LearnGetSharedEventsOutput | null, failed: unknown): TemplateResult {
    const seen = k.seen ?? [];
    return part(
      'ic-seen',
      this.t('inst.class.share.seen'),
      html`${
        seen.length
          ? html`<ul class="ia-list">
              ${seen.map(
                s =>
                  html`<li class="ia-item">
                    <b>${this.kind(s.type)}</b>${muted(this.t('inst.class.share.seenLine', { n: s.count, date: this.day(s.lastAt) }))}
                  </li>`,
              )}
            </ul>`
          : muted(this.t('inst.class.share.nothingYet'))
      }
      ${failed ? instError(this.i18n, failed) : nothing}
      ${
        events?.events.length
          ? html`<details>
              <summary>${this.t('inst.class.share.recent')}</summary>
              <ul class="ia-list">
                ${events.events.map(
                  e =>
                    html`<li class="ia-item">
                      <span class="ia-row"><b>${this.kind(e.type)}</b><span class="ia-muted">${this.day(e.day)}</span></span>
                      ${e.subject ? html`<span class="ia-muted ic-id">${e.item ? `${e.subject} · ${e.item}` : e.subject}</span>` : nothing}
                    </li>`,
                )}
              </ul>
            </details>`
          : nothing
      }`,
    );
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const off = !!this.busy;
    const body = this.#data.render(
      this.i18n,
      ({ k, titles, events, failed }) => {
        if (!k) return html``;
        const where = this.where(k, titles);
        const live = k.state === 'active' || k.state === 'paused';
        const stop = btn(this.t('inst.class.share.stop'), 'stop', () => void this.#set(c, 'end'), { main: true, off });
        return html`<div class="ia-head">
            <h1>${this.t('inst.class.share.contractTitle', { where })}</h1>
            ${this.state(k)}
          </div>
          ${k.state === 'proposed' ? html`<p>${this.t('inst.class.share.ask', { where })}</p>` : nothing}
          ${k.state === 'paused' ? html`<p class="ia-card">${this.t('inst.class.share.paused')}</p>` : nothing} ${this.terms(k, where)}
          ${muted(this.t('inst.class.share.never'))} ${muted(this.t('inst.class.share.same'))} ${this.failure('answer')}
          ${
            k.state === 'proposed'
              ? row(
                  btn(this.t('inst.class.share.accept'), 'check', () => void this.#set(c, 'accept'), { main: true, off }),
                  btn(this.t('inst.class.share.decline'), 'close', () => void this.#set(c, 'decline'), { off }),
                )
              : nothing
          }
          ${live || k.state === 'ended' ? this.#seen(k, events, failed) : nothing}
          ${
            live && this.#confirm
              ? html`<div class="ia-card">
                  <p>${this.t('inst.class.share.stopAsk', { where })}</p>
                  ${row(
                    stop,
                    btn(this.t('inst.class.share.keep'), 'close', () => {
                      this.#ask(false);
                    }),
                  )}
                </div>`
              : live
                ? row(
                    btn(this.t('inst.class.share.stop'), 'stop', () => {
                      this.#ask(true);
                    }),
                  )
                : nothing
          }`;
      },
      { when: d => !d.k, text: this.t('inst.class.share.gone') },
    );
    return html`<div class="ia-page ia-class ic-contract">${body}</div>`;
  }
}
