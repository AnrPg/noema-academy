/**
 * #/inst/admin/members — people and roles (docs/adr/014, 015, 018): invite people by role (a code and a link that join
 * them on their own devices), revoke an invitation made here, and what each built-in role may do (iam.list_roles).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { EnrolCreateInvitationInput, EnrolCreateInvitationOutput } from '../../../contracts/generated/ops-sdk.ts';
import { AdminScreen, field, formValues, when } from './inst-admin-kit.ts';

const INVITE_ROLES = ['learner', 'teacher', 'staff', 'guardian'] as const;

/** the invitation a form asks for */
export function inviteInput(tenantId: string, v: Readonly<Record<string, string>>): EnrolCreateInvitationInput {
  const role = INVITE_ROLES.find(r => r === v['role']) ?? 'learner';
  const days = Number(v['days']),
    uses = Number(v['maxUses']);
  return {
    tenantId,
    role,
    ...(Number.isInteger(days) && days > 0 ? { days } : {}),
    ...(Number.isInteger(uses) && uses > 0 ? { maxUses: uses } : {}),
  };
}

export class AdminMembers extends AdminScreen {
  static override properties = { ...AdminScreen.properties, made: { state: true } };
  /** the invitations made on this screen (newest first) */
  declare made: readonly EnrolCreateInvitationOutput[];
  #roles = new InstLoad(this, ctx => ctx.ops.iamListRoles({}));

  constructor() {
    super();
    this.made = [];
  }

  async #invite(e: Event): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = inviteInput(c.tenant.id, formValues(e));
    const r = await this.act('invite', input, key => c.ops.enrolCreateInvitation(input, { idempotencyKey: key }));
    if (r) {
      this.made = [r, ...this.made];
      this.toast('inst.admin.members.invited');
    }
  }

  async #revoke(inv: EnrolCreateInvitationOutput): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, invitationId: inv.id };
    const r = await this.act('revoke', input, key => c.ops.enrolRevokeInvitation(input, { idempotencyKey: key }));
    if (r) {
      this.made = this.made.map(m => (m.id === inv.id ? { ...m, state: r.state } : m));
      this.toast('inst.admin.members.revoked');
    }
  }

  #link(inv: EnrolCreateInvitationOutput): string {
    return new URL(inv.path, this.ownerDocument.location.href).href;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin">
      <h1>${this.t('inst.admin.members.title')}</h1>
      <div class="ia-card">
        <h2>${this.t('inst.admin.members.invite')}</h2>
        <form @submit=${(e: Event) => void this.#invite(e)}>
          <div class="ia-grid">
            ${field(
              'am-role',
              this.t('inst.admin.members.role'),
              html`<select id="am-role" name="role">
                ${INVITE_ROLES.map(r => html`<option value=${r}>${this.t('inst.role.' + r)}</option>`)}
              </select>`,
            )}
            ${field(
              'am-days',
              this.t('inst.admin.members.days'),
              html`<input id="am-days" name="days" type="number" inputmode="numeric" min="1" max="90" />`,
              this.t('inst.admin.members.daysTip'),
            )}
            ${field(
              'am-uses',
              this.t('inst.admin.members.uses'),
              html`<input id="am-uses" name="maxUses" type="number" inputmode="numeric" min="1" max="500" />`,
              this.t('inst.admin.members.usesTip'),
            )}
          </div>
          ${this.failed()}
          <div class="ia-actions">
            <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
              ${icon('plus')}<span>${this.t('inst.admin.members.create')}</span>
            </button>
          </div>
        </form>
        ${
          this.made.length
            ? html`<ul class="ia-list" aria-live="polite">
                ${this.made.map(
                  m =>
                    html`<li class="ia-item">
                      <span class="ia-row"
                        ><b>${this.t('inst.role.' + m.role)}</b
                        ><span class="ia-pill">${this.t('inst.admin.members.state.' + m.state)}</span></span
                      >
                      <span>${this.t('inst.admin.members.code')} <code>${m.code}</code></span>
                      <span class="ia-muted"><code>${this.#link(m)}</code></span>
                      ${m.expiresAt ? html`<span class="ia-muted">${this.t('inst.admin.members.until', { when: when(this.i18n, m.expiresAt) })}</span>` : nothing}
                      ${
                        m.state === 'active'
                          ? html`<span class="ia-actions">
                              <button
                                class="ia-btn"
                                type="button"
                                @click=${() => {
                                  void navigator.clipboard.writeText(this.#link(m)).then(() => {
                                    this.toast('inst.admin.members.copied');
                                  });
                                }}
                              >
                                ${icon('copy')}<span>${this.t('inst.admin.members.copy')}</span>
                              </button>
                              <button class="ia-btn" type="button" ?disabled=${!!this.busy} @click=${() => void this.#revoke(m)}>
                                ${icon('close')}<span>${this.t('inst.admin.members.revoke')}</span>
                              </button>
                            </span>`
                          : nothing
                      }
                    </li>`,
                )}
              </ul>`
            : nothing
        }
      </div>
      <h2>${this.t('inst.admin.members.roles')}</h2>
      ${this.#roles.render(
        this.i18n,
        r =>
          html`<ul class="ia-list">
            ${r.roles.map(
              x =>
                html`<li class="ia-item">
                  <details>
                    <summary><b>${this.t('inst.role.' + x.role)}</b></summary>
                    <ul>
                      ${x.permissions.map(
                        p =>
                          html`<li>
                            ${this.t('inst.admin.action.' + p.action)}${
                              p.via?.length
                                ? html` <span class="ia-muted"
                                    >(${this.i18n.format.list(
                                      p.via.map(v => this.t('inst.admin.via.' + v)),
                                      { type: 'disjunction' },
                                    )})</span
                                  >`
                                : nothing
                            }
                          </li>`,
                      )}
                    </ul>
                  </details>
                </li>`,
            )}
          </ul>`,
      )}
    </section>`;
  }
}
