/**
 * #/inst/class/<classId>/invite — invite people into a class (docs/adr/018 E1-INV): an invitation (enrol.create_invitation)
 * for a role — a teacher invites learners, a manager also teachers, staff and guardians — up to a number of uses and for
 * some days, shared as a link to the area's join page or its 8-character code; and the invitations still open that this
 * device made for the class (the server lists none: each is read again by its id, enrol.get_invitation), each revocable
 * (enrol.revoke_invitation).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { EnrolCreateInvitationOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, ClassScreen, field, muted, part, row } from './inst-base.ts';
import { absoluteLink, rememberedInvitations, rememberInvitation, type Remember } from './inst-model.ts';

type Invitation = EnrolCreateInvitationOutput;
type Role = Invitation['role'];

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
    return { title: space.space.title, open };
  });
  #made: Invitation | null = null;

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

  async #create(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      form = e.target as HTMLFormElement;
    if (!c) return;
    const num = (name: string, max: number): number => Math.min(max, Math.max(1, Math.round(Number(ClassScreen.field(form, name)) || 1)));
    const classId = c.params['classId'] ?? '';
    const input = {
      tenantId: c.tenant.id,
      role: (ClassScreen.field(form, 'role') || 'learner') as Role,
      classId,
      maxUses: num('uses', 500),
      days: num('days', 90),
    };
    const made = await this.run('invite', input, idempotencyKey => c.ops.enrolCreateInvitation(input, { idempotencyKey }));
    if (made) {
      this.#made = made;
      rememberInvitation(this.#store(), c.tenant.id, classId, made.id);
      void this.#data.reload();
    }
  }

  async #revoke(c: InstContext, i: Invitation): Promise<void> {
    if (
      await this.run('revoke', i.id, idempotencyKey =>
        c.ops.enrolRevokeInvitation({ tenantId: c.tenant.id, invitationId: i.id }, { idempotencyKey }),
      )
    ) {
      if (this.#made?.id === i.id) this.#made = null;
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

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const roles: readonly Role[] = c.can('owner', 'admin') ? ['learner', 'teacher', 'guardian', 'staff'] : ['learner'];
    const off = !!this.busy;
    const copy = (code: string): TemplateResult => btn(this.t('inst.class.invite.copy'), 'copy', () => void this.#copy(c, code));
    const body = this.#data.render(this.i18n, ({ title, open }) => {
      const made = this.#made;
      return html`<div class="ia-head"><h1>${this.t('inst.class.invite.lead', { title })}</h1></div>
        <form class="ia-card" @submit=${(e: Event) => void this.#create(e)}>
          <div class="ic-two">
            ${field(
              this.t('inst.class.invite.role'),
              html`<select name="role">
                ${roles.map(r => html`<option value=${r}>${this.t('inst.role.' + r)}</option>`)}
              </select>`,
            )}
            ${field(this.t('inst.class.invite.maxUses'), html`<input name="uses" type="number" min="1" max="500" value="40" />`)}
            ${field(this.t('inst.class.invite.days'), html`<input name="days" type="number" min="1" max="90" value="14" />`)}
          </div>
          ${muted(this.t('inst.class.invite.hint'))} ${this.failure('invite')}
          ${row(btn(this.t('inst.class.invite.make'), 'link', undefined, { main: true, off }))}
        </form>
        ${
          made
            ? html`<div class="ia-card" role="status">
                <p><b>${this.t('inst.class.invite.ready')}</b></p>
                <p class="ic-code">${made.code}</p>
                <p class="ia-muted ic-id">${this.#link(c, made.code)}</p>
                ${row(copy(made.code))}
              </div>`
            : nothing
        }
        ${part(
          'ic-open',
          this.t('inst.class.invite.open'),
          html`${this.failure('revoke')}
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
          }`,
          this.t('inst.class.invite.openTip'),
        )}`;
    });
    return html`<div class="ia-page ia-class ic-invite">${body}</div>`;
  }
}
