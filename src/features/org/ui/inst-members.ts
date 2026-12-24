/**
 * #/inst/admin/members — people and roles (docs/adr/014, 015, 018): the members by name, each one's role changed or the
 * member removed (iam.set_member_role, iam.remove_member; the server keeps the last owner), the links between people
 * (a guardian of a learner, a teacher of a learner, co-teachers: iam.list_relations, iam.add_relation,
 * iam.remove_relation), why the manager may see a learner (iam.explain_access), invite people by role (a code and a link
 * that join them on their own devices), revoke an invitation made here, and what each built-in role may do
 * (iam.list_roles).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, peopleSelect, personName, tenantMembers, type Member } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type {
  EnrolCreateInvitationInput,
  EnrolCreateInvitationOutput,
  IamExplainAccessOutput,
  IamListRelationsOutput,
} from '../../../contracts/generated/ops-sdk.ts';
import type { Role } from '../../../contracts/tenancy.ts';
import { AdminScreen, field, formValues, when } from './inst-admin-kit.ts';

const ROLES: readonly Role[] = ['owner', 'admin', 'teacher', 'staff', 'learner', 'guardian'];
const KINDS = ['guardian_of', 'teacher_of', 'co_teacher'] as const;
type Link = IamListRelationsOutput['items'][number];

/** the members and the links between them (names in ctx.people) */
async function people(ctx: InstContext): Promise<{ readonly members: readonly Member[]; readonly links: readonly Link[] }> {
  const [members, links] = await Promise.all([
    tenantMembers(ctx),
    ctx.ops.iamListRelations({ tenantId: ctx.tenant.id }).then(
      r => r.items,
      () => [],
    ),
  ]);
  await ctx.people.load(links.flatMap(l => [l.from, l.to]));
  return { members, links };
}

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
  static override properties = { ...AdminScreen.properties, made: { state: true }, asking: { state: true }, why: { state: true } };
  /** the invitations made on this screen (newest first) */
  declare made: readonly EnrolCreateInvitationOutput[];
  /** the member whose removal waits for a yes ('' none) */
  declare asking: string;
  /** why the manager may (or may not) see a learner: the learner and the server's reasons */
  declare why: { readonly personId: string; readonly out: IamExplainAccessOutput } | null;
  #roles = new InstLoad(this, ctx => ctx.ops.iamListRoles({}));
  #people = new InstLoad(this, people);

  constructor() {
    super();
    this.made = [];
    this.asking = '';
    this.why = null;
  }

  #name(id: string): string {
    return this.ctx ? personName(this.ctx, this.t.bind(this), id) : '';
  }

  async #role(m: Member, e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    const role = ROLES.find(r => r === formValues(e)['role']);
    if (!c || !role) return;
    const input = { tenantId: c.tenant.id, personId: m.id, roles: [role] };
    if (await this.act('role', input, key => c.ops.iamSetMemberRole(input, { idempotencyKey: key }))) {
      this.toast('inst.admin.members.roleSet', { name: m.name ?? this.#name(m.id), role: this.t('inst.role.' + role) });
      await this.#people.reload();
    }
  }

  async #remove(m: Member): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, personId: m.id };
    if (await this.act('remove', input, key => c.ops.iamRemoveMember(input, { idempotencyKey: key }))) {
      this.asking = '';
      this.toast('inst.admin.members.removed', { name: m.name ?? this.#name(m.id) });
      await this.#people.reload();
    }
  }

  async #explain(m: Member): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    if (this.why?.personId === m.id) {
      this.why = null;
      return;
    }
    const input = { tenantId: c.tenant.id, action: 'learner.view' as const, personId: m.id, purpose: 'care' as const };
    const out = await this.act('why', input, () => c.ops.iamExplainAccess(input));
    if (out) this.why = { personId: m.id, out };
  }

  async #addLink(e: Event): Promise<void> {
    const c = this.ctx;
    const v = formValues(e);
    const kind = KINDS.find(k => k === v['kind']);
    if (!c || !kind || !v['from'] || !v['to']) return;
    const input = { tenantId: c.tenant.id, kind, from: v['from'], to: v['to'] };
    if (await this.act('link', input, key => c.ops.iamAddRelation(input, { idempotencyKey: key }))) {
      (e.target as HTMLFormElement).reset();
      this.toast('inst.admin.rel.added');
      await this.#people.reload();
    }
  }

  async #unlink(l: Link): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, kind: l.kind, from: l.from, to: l.to };
    if (await this.act('unlink', input, key => c.ops.iamRemoveRelation(input, { idempotencyKey: key }))) {
      this.toast('inst.admin.rel.removed');
      await this.#people.reload();
    }
  }

  /** why the manager may see a learner, in words: each reason the server gave */
  #whyView(w: { readonly out: IamExplainAccessOutput }): TemplateResult {
    const role = (r?: string): string => (r ? this.t('inst.role.' + r) : '');
    return html`<div class="ia-card ia-why" role="status">
      <b>${this.t(w.out.allow ? 'inst.admin.why.allow' : 'inst.admin.why.deny')}</b>
      <ul>
        ${w.out.reasons.map(
          r =>
            html`<li>
              ${this.t('inst.admin.why.code.' + r.code, {
                role: role(r.role),
                path: this.i18n.format.list((r.path ?? []).map(k => this.t('inst.admin.rel.kind.' + k))),
              })}
            </li>`,
        )}
      </ul>
    </div>`;
  }

  #members(d: { readonly members: readonly Member[] }): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<ul class="ia-list">
      ${d.members.map(m => {
        const name = m.name ?? this.t('inst.person.unnamed');
        const me = m.id === c.person;
        return html`<li class="ia-item" data-person=${m.id}>
          <span class="ia-row"
            ><b>${name}</b>${me ? html`<span class="ia-muted">${this.t('inst.person.you')}</span>` : nothing}${m.roles.map(
              r => html`<span class="ia-pill">${this.t('inst.role.' + r)}</span>`,
            )}</span
          >
          ${
            me
              ? nothing
              : html`<form class="ia-row" @submit=${(e: Event) => void this.#role(m, e)}>
                    <select name="role" aria-label=${this.t('inst.admin.members.roleOf', { name })}>
                      ${ROLES.map(r => html`<option value=${r} ?selected=${m.roles[0] === r}>${this.t('inst.role.' + r)}</option>`)}
                    </select>
                    <button class="ia-btn" type="submit" ?disabled=${!!this.busy}>
                      ${icon('check')}<span>${this.t('inst.admin.members.setRole')}</span>
                    </button>
                    ${
                      m.roles.includes('learner')
                        ? html`<button
                            class="ia-btn"
                            type="button"
                            aria-expanded=${this.why?.personId === m.id ? 'true' : 'false'}
                            @click=${() => void this.#explain(m)}
                          >
                            ${icon('eye')}<span>${this.t('inst.admin.why.go')}</span>
                          </button>`
                        : nothing
                    }
                    ${
                      this.asking === m.id
                        ? html`<span class="ia-muted">${this.t('inst.admin.members.removeAsk', { name })}</span>
                            <button class="ia-btn" type="button" ?disabled=${!!this.busy} @click=${() => void this.#remove(m)}>
                              ${icon('check')}<span>${this.t('inst.admin.members.removeYes')}</span>
                            </button>
                            <button
                              class="ia-btn"
                              type="button"
                              @click=${() => {
                                this.asking = '';
                              }}
                            >
                              ${icon('close')}<span>${this.t('inst.admin.members.removeNo')}</span>
                            </button>`
                        : html`<button
                            class="ia-btn"
                            type="button"
                            @click=${() => {
                              this.asking = m.id;
                            }}
                          >
                            ${icon('trash')}<span>${this.t('inst.admin.members.remove')}</span>
                          </button>`
                    }
                  </form>
                  ${this.why?.personId === m.id ? this.#whyView(this.why) : nothing}`
          }
        </li>`;
      })}
    </ul>`;
  }

  #links(d: { readonly members: readonly Member[]; readonly links: readonly Link[] }): TemplateResult {
    const t = (k: string): string => this.t(k);
    return html`${
        d.links.length
          ? html`<ul class="ia-list">
              ${d.links.map(
                l =>
                  html`<li class="ia-item ia-row" data-kind=${l.kind}>
                    <span
                      ><b>${this.#name(l.from)}</b> <span class="ia-muted">${this.t('inst.admin.rel.kind.' + l.kind)}</span>
                      <b>${this.#name(l.to)}</b></span
                    >
                    <button
                      class="ia-btn"
                      type="button"
                      ?disabled=${!!this.busy}
                      aria-label=${this.t('inst.admin.rel.removeOf', { from: this.#name(l.from), to: this.#name(l.to) })}
                      @click=${() => void this.#unlink(l)}
                    >
                      ${icon('close')}<span>${this.t('inst.admin.rel.remove')}</span>
                    </button>
                  </li>`,
              )}
            </ul>`
          : html`<p class="ia-muted">${this.t('inst.admin.rel.empty')}</p>`
      }
      <form @submit=${(e: Event) => void this.#addLink(e)}>
        <div class="ia-grid">
          ${field('am-from', this.t('inst.admin.rel.from'), peopleSelect('am-from', 'from', d.members, t))}
          ${field(
            'am-kind',
            this.t('inst.admin.rel.kind'),
            html`<select id="am-kind" name="kind">
              ${KINDS.map(k => html`<option value=${k}>${this.t('inst.admin.rel.kind.' + k)}</option>`)}
            </select>`,
          )}
          ${field('am-to', this.t('inst.admin.rel.to'), peopleSelect('am-to', 'to', d.members, t))}
        </div>
        ${this.failed('link', 'unlink')}
        <div class="ia-actions">
          <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
            ${icon('plus')}<span>${this.t('inst.admin.rel.add')}</span>
          </button>
        </div>
      </form>`;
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
      <section class="ia-card" aria-labelledby="am-people">
        <h2 class="ia-row" id="am-people">
          ${this.t('inst.admin.members.people')}<noema-tip topic=${this.t('inst.admin.members.people')}
            >${this.t('inst.admin.members.peopleTip')}</noema-tip
          >
        </h2>
        ${this.failed('role', 'remove', 'why')} ${this.#people.render(this.i18n, d => this.#members(d))}
      </section>
      <section class="ia-card" aria-labelledby="am-links">
        <h2 class="ia-row" id="am-links">
          ${this.t('inst.admin.rel.title')}<noema-tip topic=${this.t('inst.admin.rel.title')}>${this.t('inst.admin.rel.tip')}</noema-tip>
        </h2>
        ${this.#people.render(this.i18n, d => this.#links(d))}
      </section>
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
          ${this.failed('invite', 'revoke')}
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
