/**
 * #/inst/teaching/training/groups — practice groups (docs/adr/100, UI-6): one group per subject in the school, open to
 * its teaching staff. The owner's layout (phase 6 choices, "B · Mine, then discover"): your groups as cards on top (the
 * members, Ask to observe, Leave), then the other groups to join, and a group started for a subject (one of the school's
 * subjects or your own words). Members see who is in a group and nothing of anyone's training
 * (tdev.list_practice_groups, tdev.join_practice_group, tdev.leave_practice_group). A group is the pool of observers the
 * request for an observation suggests.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TdevListPracticeGroupsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { adoptInstCss, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, linkBtn, muted, row, TrainScreen } from './inst-base.ts';
import { PEERS_CSS } from './inst-peers-kit.ts';

type Group = TdevListPracticeGroupsOutput['groups'][number];
const MAX_SUBJECT = 80;

export class TrainingGroups extends TrainScreen {
  #data = new InstLoad(this, ctx => ctx.ops.tdevListPracticeGroups({ tenantId: ctx.tenant.id }));
  #subject = '';
  #starting = false;

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-training-peers', PEERS_CSS);
  }

  protected override reloadData(): void {
    void this.#data.reload();
  }

  async #join(c: InstContext, subject: string): Promise<void> {
    const input = { tenantId: c.tenant.id, subject };
    const r = await this.run(
      'join:' + subject,
      input,
      idempotencyKey => c.ops.tdevJoinPracticeGroup(input, { idempotencyKey }),
      () => void this.#join(c, subject),
    );
    if (!r) return;
    this.#subject = '';
    this.#starting = false;
    c.toast(this.t('inst.tdev.t6peer.joined', { subject: r.group.subject }));
    await this.#data.reload();
  }

  async #leave(c: InstContext, g: Group): Promise<void> {
    const input = { tenantId: c.tenant.id, groupId: g.id };
    const r = await this.run(
      'leave:' + g.id,
      input,
      idempotencyKey => c.ops.tdevLeavePracticeGroup(input, { idempotencyKey }),
      () => void this.#leave(c, g),
    );
    if (!r) return;
    c.toast(this.t('inst.tdev.t6peer.left', { subject: g.subject }));
    await this.#data.reload();
  }

  #members(c: InstContext, g: Group): TemplateResult {
    return html`<details class="pr-members">
      <summary>${this.t('inst.tdev.t6peer.membersFold')}</summary>
      <ul class="ia-list">
        ${g.members.map(
          m =>
            html`<li class="ia-row it-split">
              <span>${m.personId === c.person ? this.t('inst.person.you') : (m.displayName ?? this.t('inst.person.unnamed'))}</span>
              ${
                m.personId !== c.person
                  ? html`<a class="pr-link" href=${c.href('training.observe-ask', {}, { observer: m.personId })}
                      >${this.t('inst.tdev.t6peer.askThem')}</a
                    >`
                  : nothing
              }
            </li>`,
        )}
      </ul>
    </details>`;
  }

  #mine(c: InstContext, g: Group): TemplateResult {
    return html`<li class="ia-card pr-group" data-group=${g.id}>
      <span class="ia-row it-split"
        ><b>${g.subject}</b><span class="ia-pill">${this.t('inst.tdev.group.members', { count: g.members.length })}</span></span
      >
      ${this.#members(c, g)}
      ${row(
        linkBtn(this.t('inst.tdev.t6peer.askToObserve'), 'eye', c.href('training.observe-ask')),
        btn(this.t('inst.tdev.group.leave'), 'close', () => void this.#leave(c, g), { off: !!this.busy, cls: 'it-sm pr-leave' }),
      )}
      ${this.failure('leave:' + g.id)}
    </li>`;
  }

  #other(c: InstContext, g: Group): TemplateResult {
    return html`<li class="ia-item pr-group" data-group=${g.id}>
      <span class="ia-row it-split"
        ><b>${g.subject}</b>${btn(this.t('inst.tdev.group.join'), 'plus', () => void this.#join(c, g.subject), {
          off: !!this.busy,
          cls: 'it-sm pr-join',
        })}</span
      >
      <span class="ia-muted">${this.t('inst.tdev.group.members', { count: g.members.length })}</span>
      ${this.failure('join:' + g.subject)}
    </li>`;
  }

  #start(c: InstContext, d: TdevListPracticeGroupsOutput): TemplateResult {
    const taken = new Set(d.groups.map(g => g.subject.trim().toLowerCase()));
    const free = d.subjects.filter(s => !taken.has(s.trim().toLowerCase()));
    if (!this.#starting)
      return row(
        btn(
          this.t('inst.tdev.t6peer.startGroup'),
          'plus',
          () => {
            this.#starting = true;
            this.requestUpdate();
          },
          { cls: 'pr-start' },
        ),
      );
    return html`<form
      class="ia-card"
      @submit=${(e: Event) => {
        e.preventDefault();
        const s = this.#subject.trim();
        if (s) void this.#join(c, s.slice(0, MAX_SUBJECT));
      }}
    >
      <label class="it-field"
        >${this.t('inst.tdev.group.subject')}
        <input
          type="text"
          list="pr-subjects"
          required
          maxlength=${MAX_SUBJECT}
          .value=${this.#subject}
          @input=${(e: Event) => {
            this.#subject = (e.target as HTMLInputElement).value;
          }}
        />
        <datalist id="pr-subjects">${free.map(s => html`<option value=${s}></option>`)}</datalist>
      </label>
      ${row(btn(this.t('inst.tdev.t6peer.startIt'), 'plus', undefined, { main: true, off: !!this.busy }))}
      ${this.failure('join:' + this.#subject.trim())}
    </form>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-groups">
      <div class="ia-head">
        <h1>${this.t('inst.tdev.group.title')}</h1>
        <span class="ia-pill it-private"
          >${this.t('inst.tdev.t6peer.groupsSee')} ${instTip(this.t.bind(this), this.t('inst.tdev.group.private'))}</span
        >
      </div>
      ${this.show(this.#data, d => {
        const mine = d.groups.filter(g => g.mine);
        const others = d.groups.filter(g => !g.mine);
        return html`<section aria-labelledby="pr-mine">
            <h2 id="pr-mine">${this.t('inst.tdev.t6peer.yourGroups', { n: mine.length })}</h2>
            ${
              mine.length
                ? html`<ul class="ia-list">
                    ${mine.map(g => this.#mine(c, g))}
                  </ul>`
                : muted(this.t('inst.tdev.t6peer.noMine'))
            }
          </section>
          <section aria-labelledby="pr-discover">
            <h2 id="pr-discover">${this.t('inst.tdev.t6peer.discover')}</h2>
            ${
              others.length
                ? html`<ul class="ia-list">
                    ${others.map(g => this.#other(c, g))}
                  </ul>`
                : muted(d.groups.length ? this.t('inst.tdev.t6peer.noOthers') : this.t('inst.tdev.group.none'))
            }
            ${this.#start(c, d)}
          </section>
          ${row(linkBtn(this.t('inst.tdev.obs.title'), 'eye', c.href('training.observe')))}`;
      })}
    </section>`;
  }
}
