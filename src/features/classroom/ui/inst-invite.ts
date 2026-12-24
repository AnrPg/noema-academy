/**
 * #/inst/class/<classId>/invite — invite people into a class (docs/adr/018 E1-INV): an invitation (enrol.create_invitation)
 * for a role — a teacher invites learners, a manager also teachers, staff and guardians — up to a number of uses and for
 * some days, shared as a link to the area's join page or its 8-character code; and the invitations still open that this
 * device made for the class (the server lists none: each is read again by its id, enrol.get_invitation), each revocable
 * (enrol.revoke_invitation).
 *
 * The owner's layout (phase 2 choices, "B · Ready in one tap"): opening the screen shows a learner invitation ready to
 * share — the newest still open that this device made for the class, else one made at once (up to 30 people, 14 days;
 * once per visit) — with its link, its code and Copy link; "Change" unfolds who joins, how many and for how long and makes
 * another; the open invitations fold below, each with Copy link and Withdraw.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { EnrolCreateInvitationOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, ClassScreen, field, muted, row } from './inst-base.ts';
import { absoluteLink, rememberedInvitations, rememberInvitation, type Remember } from './inst-model.ts';

type Invitation = EnrolCreateInvitationOutput;
type Role = Invitation['role'];

/** the invitation made at once: learners, up to 30 people, for 14 days */
const READY = { role: 'learner' as Role, maxUses: 30, days: 14 };

export class ClassInvite extends ClassScreen {
  #data = new InstLoad(this, async ctx => {
    const classId = ctx.params['classId'] ?? '';
    const space = await ctx.ops.classGetSpace({ tenantId: ctx.tenant.id, classId });
    const open: Invitation[] = [];
    for (const invitationId of rememberedInvitations(this.#store(), ctx.tenant.id, classId)) {
      const got = await ctx.ops.enrolGetInvitation({ tenantId: ctx.tenant.id, invitationId }).catch(() => null);
      if (got?.invitation?.state === 'active') open.push(got.invitation);
      else rememberInvitation(this.#store(), ctx.tenant.id, classId, invitationId, false);
    }
    let ready = open.find(i => i.id === this.#readyId) ?? null;
    if (!this.#auto) {
      // the first look: the newest open learner invitation of this device, else one made now (once per visit)
      this.#auto = true;
      ready = open.find(i => i.role === 'learner') ?? (await this.#make(ctx, READY));
      if (ready && !open.some(i => i.id === ready?.id)) open.unshift(ready);
    }
    this.#readyId = ready?.id ?? null;
    return { title: space.space.title, open, ready };
  });
  #auto = false;
  #readyId: string | null = null;
  #change = false;

  #store(): Remember | null {
    try {
      return this.ownerDocument.defaultView?.localStorage ?? null;
    } catch {
      return null;
    }
  }

  #link(c: InstContext, code: string): string {
    return absoluteLink(this.ownerDocument.defaultView?.location ?? null, c.href('class.join', { code }));
  }

  /** makes an invitation of the class and keeps it on this device; null when it failed (said under the card) */
  async #make(c: InstContext, o: { readonly role: Role; readonly maxUses: number; readonly days: number }): Promise<Invitation | null> {
    const classId = c.params['classId'] ?? '';
    const input = { tenantId: c.tenant.id, classId, ...o };
    const made = await this.run('invite', input, idempotencyKey => c.ops.enrolCreateInvitation(input, { idempotencyKey }));
    if (made) rememberInvitation(this.#store(), c.tenant.id, classId, made.id);
    return made;
  }

  async #create(e: Event | null): Promise<void> {
    e?.preventDefault();
    const c = this.ctx,
      form = e?.target as HTMLFormElement | undefined;
    if (!c) return;
    const num = (name: string, max: number, dflt: number): number =>
      form ? Math.min(max, Math.max(1, Math.round(Number(ClassScreen.field(form, name)) || 1))) : dflt;
    const made = await this.#make(c, {
      role: ((form && ClassScreen.field(form, 'role')) || 'learner') as Role,
      maxUses: num('uses', 500, READY.maxUses),
      days: num('days', 90, READY.days),
    });
    if (made) {
      this.#readyId = made.id;
      this.#change = false;
      void this.#data.reload();
    }
  }

  async #revoke(c: InstContext, i: Invitation): Promise<void> {
    if (
      await this.run('revoke', i.id, idempotencyKey =>
        c.ops.enrolRevokeInvitation({ tenantId: c.tenant.id, invitationId: i.id }, { idempotencyKey }),
      )
    ) {
      if (this.#readyId === i.id) this.#readyId = null;
      c.toast(this.t('inst.class.invite.revoked'));
      void this.#data.reload();
    }
  }

  async #copy(c: InstContext, code: string): Promise<void> {
    try {
      await this.ownerDocument.defaultView?.navigator.clipboard.writeText(this.#link(c, code));
      c.toast(this.t('inst.class.invite.copied'));
    } catch {
      c.toast(this.t('inst.class.invite.noCopy'));
    }
  }

  /** "Learners · up to 30 · until 7 Jan" */
  #summary(i: Invitation): string {
    return this.t('inst.class.invite.summary', {
      role: this.t('inst.role.' + i.role),
      max: i.maxUses,
      until: i.expiresAt ? this.day(i.expiresAt) : '',
    });
  }

  #form(c: InstContext, off: boolean): TemplateResult {
    const roles: readonly Role[] = c.can('owner', 'admin') ? ['learner', 'teacher', 'guardian', 'staff'] : ['learner'];
    return html`<form class="ic-form" id="ic-change" @submit=${(e: Event) => void this.#create(e)}>
      <div class="ic-two">
        ${field(
          this.t('inst.class.invite.role'),
          html`<select name="role">
            ${roles.map(r => html`<option value=${r}>${this.t('inst.role.' + r)}</option>`)}
          </select>`,
        )}
        ${field(this.t('inst.class.invite.maxUses'), html`<input name="uses" type="number" min="1" max="500" value=${READY.maxUses} />`)}
        ${field(this.t('inst.class.invite.days'), html`<input name="days" type="number" min="1" max="90" value=${READY.days} />`)}
      </div>
      ${row(btn(this.t('inst.class.invite.make'), 'link', undefined, { main: true, off }))}
    </form>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const off = !!this.busy;
    const copy = (code: string, main = false): TemplateResult =>
      btn(this.t('inst.class.invite.copy'), 'copy', () => void this.#copy(c, code), { main });
    const body = this.#data.render(this.i18n, ({ title, open, ready }) => {
      const change = html`<button
        type="button"
        class="ia-btn"
        aria-expanded=${String(this.#change)}
        aria-controls="ic-change"
        @click=${() => {
          this.#change = !this.#change;
          this.requestUpdate();
        }}
      >
        ${icon('edit')}<span>${this.t('inst.class.invite.change')}</span>
      </button>`;
      return html`<div class="ia-head"><h1>${this.t('inst.class.invite.lead', { title })}</h1></div>
        <div class="ia-card ic-ready">
          ${
            ready
              ? html`<div class="ic-form" role="status">
                    ${muted(this.#summary(ready))}
                    <p class="ic-link">${this.#link(c, ready.code)}</p>
                    <p class="ic-code ic-big">${ready.code}</p>
                  </div>
                  ${row(copy(ready.code, true), change)}`
              : html`${muted(this.t('inst.class.invite.hint'))}
                ${row(
                  btn(this.t('inst.class.invite.make'), 'link', () => void this.#create(null), { main: true, off }),
                  change,
                )}`
          }
          ${this.failure('invite')} ${this.#change ? this.#form(c, off) : nothing}
        </div>
        <details class="ic-open">
          <summary>${this.t('inst.class.invite.openCount', { n: open.length })}</summary>
          <div class="ic-form">
            <p class="ia-row ia-muted">
              ${this.t('inst.class.invite.hint')}
              <noema-tip topic=${this.t('inst.class.invite.open')}>${this.t('inst.class.invite.openTip')}</noema-tip>
            </p>
            ${this.failure('revoke')}
            ${
              open.length
                ? html`<ul class="ia-list">
                    ${open.map(
                      i =>
                        html`<li class="ia-item">
                          <span class="ia-row"
                            ><span class="ic-code">${i.code}</span><span class="ia-pill">${this.t('inst.role.' + i.role)}</span></span
                          >
                          ${muted(
                            this.t('inst.class.invite.uses', { used: i.uses, max: i.maxUses }) +
                              (i.expiresAt ? ' · ' + this.t('inst.class.invite.until', { date: this.day(i.expiresAt) }) : ''),
                          )}
                          ${row(
                            copy(i.code),
                            btn(this.t('inst.class.invite.revoke'), 'close', () => void this.#revoke(c, i), { off }),
                          )}
                        </li>`,
                    )}
                  </ul>`
                : muted(this.t('inst.class.invite.none'))
            }
          </div>
        </details>`;
    });
    return html`<div class="ia-page ia-class ic-invite">${body}</div>`;
  }
}
