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

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, d => {
      const g = groupContracts(d.contracts);
      const group = (key: 'waiting' | 'sharing' | 'over') =>
        g[key].length
          ? part(
              'ic-' + key,
              this.t('inst.class.share.group.' + key),
              html`<ul class="ia-list">
                ${g[key].map(
                  k =>
                    html`<li>
                      <a class="ia-item" href=${c.href('class.contract', { contractId: k.id })}
                        ><span class="ia-row"><b>${this.where(k, d.titles)}</b>${this.state(k)}</span
                        >${muted(this.t('inst.class.share.summary', { kinds: k.types.length, date: this.day(k.from) }))}</a
                      >
                    </li>`,
                )}
              </ul>`,
            )
          : nothing;
      const h = d.held;
      return html`${d.contracts.length ? html`${group('waiting')}${group('sharing')}${group('over')}` : html`<p class="ia-card">${this.t('inst.class.share.none')}</p>`}
        <div class="ia-card">
          ${part(
            'ic-held',
            this.t('inst.class.share.held'),
            html`${
              h
                ? html`<p>
                      ${this.t('inst.class.share.heldCounts', { enrolments: h.enrolments, contracts: h.contracts, events: h.sharedEvents })}
                    </p>
                    ${h.logStaysOnDevice ? muted(this.t('inst.class.share.onDevice')) : nothing}`
                : nothing
            }
            ${this.failure('export')}
            ${row(btn(this.t('inst.class.share.export'), 'download', () => void this.#export(c), { off: !!this.busy }))}`,
          )}
        </div>`;
    });
    return html`<div class="ia-page ia-class ic-sharing">
      <h1>${this.t('inst.class.share.title')}</h1>
      ${muted(this.t('inst.class.share.lead'))} ${body}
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
    const done = await this.run(
      'answer',
      action,
      idempotencyKey =>
        c.ops.learnSetShareContract({ tenantId: c.tenant.id, action, contractId: c.params['contractId'] ?? '' }, { idempotencyKey }),
      e => {
        const r = ruleOf(e);
        return r === 'no_consent' || r === 'erasing' || r === 'state' ? this.t('inst.class.share.refused.' + r) : null;
      },
    );
    if (done) {
      this.#confirm = false;
      c.toast(this.t('inst.class.share.done.' + action));
      void this.#data.reload();
    }
  }

  #ask(on: boolean): void {
    this.#confirm = on;
    this.requestUpdate();
  }

  #terms(k: Contract, where: string): TemplateResult {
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
      <dd>
        ${
          k.until
            ? this.t('inst.class.share.between', { from: this.day(k.from), until: this.day(k.until) })
            : this.t('inst.class.share.from', { from: this.day(k.from) })
        }
      </dd>
    </dl>`;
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
          ${k.state === 'paused' ? html`<p class="ia-card">${this.t('inst.class.share.paused')}</p>` : nothing} ${this.#terms(k, where)}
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
