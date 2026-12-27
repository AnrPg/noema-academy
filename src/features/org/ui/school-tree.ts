/**
 * #/inst/school/structure/:unitId? — "School structure and roles" (the owner's choice B: drill down one level at a time,
 * with a path breadcrumb and a collapsible side panel of the whole tree; docs/adr/075, 076). One unit fills the screen:
 * its units right below (open one to go down), its roles in a tab (given here, or carried down from above ↑), adding a
 * unit or giving a role in a fold; archiving in its ⋮ menu. A school without units starts with the school itself.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instMenu, instTip, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import type { OrgGetTreeOutput, OrgGetUnitOutput, IamListRolesOutput } from '../../../contracts/generated/ops-sdk.ts';
import { field, formValues, pill, SchoolScreen, tenantMembers, peopleSelect, type Member } from './school-kit.ts';

type Unit = OrgGetTreeOutput['units'][number];
type UnitRole = OrgGetUnitOutput['roles'][number];
type RoleDef = NonNullable<IamListRolesOutput['unitRoles']>[number];

interface TreeData {
  readonly tree: OrgGetTreeOutput;
  readonly unit: OrgGetUnitOutput | null;
}
interface Extra {
  readonly members: readonly Member[];
  readonly roles: readonly RoleDef[];
  readonly classes: readonly { readonly id: string; readonly title: string; readonly unitId?: string }[];
}

/** the units right below each unit (active ones), in the tree's order */
export function childrenOf(units: readonly Unit[]): Map<string, Unit[]> {
  const out = new Map<string, Unit[]>();
  for (const u of units) {
    if (!u.parentId || u.status !== 'active') continue;
    const list = out.get(u.parentId) ?? [];
    list.push(u);
    out.set(u.parentId, list);
  }
  return out;
}

/** how many units sit anywhere below a unit */
export function countBelow(below: ReadonlyMap<string, readonly Unit[]>, id: string): number {
  let n = 0;
  const seen = new Set<string>();
  const walk = (x: string): void => {
    for (const c of below.get(x) ?? []) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      n++;
      walk(c.id);
    }
  };
  walk(id);
  return n;
}

export class SchoolTree extends SchoolScreen {
  static override properties = { ...SchoolScreen.properties, tab: { state: true }, side: { state: true } };
  declare tab: string;
  /** the side panel of the whole tree is open */
  declare side: boolean;

  #data = new InstLoad<TreeData>(this, async ctx => {
    const tree = await ctx.ops.orgGetTree({ tenantId: ctx.tenant.id });
    const id = ctx.params['unitId'] || tree.rootId;
    const unit = id ? await ctx.ops.orgGetUnit({ tenantId: ctx.tenant.id, unitId: id }) : null;
    if (unit) await ctx.people.load([...unit.roles, ...unit.inherited].map(r => r.personId));
    return { tree, unit };
  });
  #extra = new InstLoad<Extra>(this, async ctx => {
    const [members, roles, classes] = await Promise.all([
      tenantMembers(ctx),
      ctx.ops.iamListRoles({ tenantId: ctx.tenant.id }).then(
        r => r.unitRoles ?? [],
        () => [],
      ),
      ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }).then(
        r => r.spaces,
        () => [],
      ),
    ]);
    return { members, roles, classes };
  });
  #kind = 'section';

  constructor() {
    super();
    this.tab = 'units';
    this.side = typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches;
  }

  async #reload(): Promise<void> {
    await this.#data.reload();
  }

  async #createRoot(e: Event, c: InstContext): Promise<void> {
    const v = formValues(e);
    const input = { tenantId: c.tenant.id, kind: 'school' as const, name: v['name'] || c.tenant.name };
    const r = await this.act('root', input, key => c.ops.orgCreateUnit(input, { idempotencyKey: key }));
    if (r) await this.#reload();
  }

  async #addUnit(e: Event, c: InstContext, parent: string): Promise<void> {
    const v = formValues(e);
    const kind = (v['kind'] ?? 'section') as 'section' | 'department' | 'other' | 'class';
    const input = {
      tenantId: c.tenant.id,
      parentId: parent,
      kind,
      name: v['name'] ?? '',
      ...(v['code'] ? { code: v['code'] } : {}),
      ...(kind === 'class' && v['classId'] ? { classId: v['classId'] } : {}),
    };
    const r = await this.act('add', input, key => c.ops.orgCreateUnit(input, { idempotencyKey: key }));
    if (r) {
      (e.target as HTMLFormElement).reset();
      this.toast('inst.school.tree.added', { name: r.name });
      await this.#reload();
    }
  }

  async #assign(e: Event, c: InstContext, unitId: string): Promise<void> {
    const v = formValues(e);
    if (!v['person'] || !v['role']) return;
    const input = { tenantId: c.tenant.id, unitId, personId: v['person'], role: v['role'] };
    const r = await this.act('assign', input, key => c.ops.iamAssignRole(input, { idempotencyKey: key }));
    if (r) {
      this.toast('inst.school.tree.assigned');
      await this.#reload();
    }
  }

  async #revoke(c: InstContext, r: UnitRole): Promise<void> {
    const input = { tenantId: c.tenant.id, unitRoleId: r.id };
    const done = await this.act('revoke', input, key => c.ops.iamRevokeRole(input, { idempotencyKey: key }));
    if (done) {
      this.toast('inst.school.tree.revoked');
      await this.#reload();
    }
  }

  async #archive(c: InstContext, u: OrgGetUnitOutput['unit']): Promise<void> {
    const input = { tenantId: c.tenant.id, unitId: u.id, revision: u.revision };
    const r = await this.act('archive', input, key => c.ops.orgArchiveUnit(input, { idempotencyKey: key }));
    if (r) {
      this.toast('inst.school.tree.archived', { name: u.name });
      c.go(c.href('school.tree', u.parentId ? { unitId: u.parentId } : {}));
    }
  }

  #kindWord(kind: Unit['kind']): string {
    return kind === 'class' ? this.word('class') : this.t('inst.school.kind.' + kind);
  }

  /** the whole tree, nested, each unit a link; the one open now is marked */
  #side(c: InstContext, t: OrgGetTreeOutput, at: string): TemplateResult {
    const below = childrenOf(t.units);
    const root = t.units.find(u => u.id === t.rootId);
    const branch = (u: Unit): TemplateResult =>
      html`<li>
        <a href=${c.href('school.tree', { unitId: u.id })} aria-current=${u.id === at ? 'page' : nothing}>${u.name}</a>
        ${
          below.get(u.id)?.length
            ? html`<ul>
                ${below.get(u.id)?.map(branch)}
              </ul>`
            : nothing
        }
      </li>`;
    return html`<details
      class="st-side"
      ?open=${this.side}
      @toggle=${(e: Event) => {
        this.side = (e.target as HTMLDetailsElement).open;
      }}
    >
      <summary>${icon('list')}<span>${this.t('inst.school.tree.side')}</span></summary>
      <nav aria-label=${this.t('inst.school.tree.side')}>
        <ul class="st-tree">
          ${root ? branch(root) : nothing}
        </ul>
      </nav>
    </details>`;
  }

  #crumbs(c: InstContext, u: OrgGetUnitOutput): TemplateResult {
    return html`<nav class="st-crumbs" aria-label=${this.t('inst.school.tree.path')}>
      <ol>
        ${u.path.map(
          (p, i) =>
            html`<li>
              ${
                i === u.path.length - 1
                  ? html`<span aria-current="page">${p.name}</span>`
                  : html`<a href=${c.href('school.tree', { unitId: p.id })}>${p.name}</a>`
              }
            </li>`,
        )}
      </ol>
    </nav>`;
  }

  #units(c: InstContext, d: TreeData, u: OrgGetUnitOutput): TemplateResult {
    const below = childrenOf(d.tree.units);
    const kids = u.children.filter(x => x.status === 'active');
    const isClass = u.unit.kind === 'class';
    const ex = this.#extra.value;
    const free = (ex?.classes ?? []).filter(x => !x.unitId);
    return html`${
      kids.length
        ? html`<ul class="ia-list">
            ${kids.map(k => {
              const n = countBelow(below, k.id);
              return html`<li>
                <a class="sc-link st-unit" href=${c.href('school.tree', { unitId: k.id })} data-unit=${k.id}>
                  <span class="as-split"><b>${k.name}</b>${k.kind === 'class' ? nothing : icon('forward')}</span>
                  <span class="ia-muted">${this.#kindWord(k.kind)}${n ? ' · ' + this.t('inst.school.tree.below', { n }) : ''}</span>
                </a>
              </li>`;
            })}
          </ul>`
        : html`<p class="ia-muted">${isClass ? this.t('inst.school.tree.leaf', this.words4) : this.t('inst.school.tree.noUnits')}</p>`
    }
    ${
      isClass
        ? nothing
        : html`<details class="ad-fold st-add">
            <summary>${icon('plus')}<span>${this.t('inst.school.tree.add')}</span></summary>
            <form @submit=${(e: Event) => void this.#addUnit(e, c, u.unit.id)} novalidate>
              <div class="sc-two">
                ${field(
                  'st-kind',
                  this.t('inst.school.tree.kind'),
                  html`<select
                    id="st-kind"
                    name="kind"
                    @change=${(e: Event) => {
                      this.#kind = (e.target as HTMLSelectElement).value;
                      this.requestUpdate();
                    }}
                  >
                    ${(['section', 'department', 'other', 'class'] as const).map(
                      k => html`<option value=${k} ?selected=${k === this.#kind}>${this.#kindWord(k)}</option>`,
                    )}
                  </select>`,
                )}
                ${field('st-name', this.t('inst.school.tree.name'), html`<input id="st-name" name="name" required maxlength="120" />`)}
                ${
                  this.#kind === 'class'
                    ? field(
                        'st-class',
                        this.word('class'),
                        html`<select id="st-class" name="classId" required>
                          ${free.map(x => html`<option value=${x.id}>${x.title}</option>`)}
                        </select>`,
                        this.t('inst.school.tree.classTip', this.words4),
                      )
                    : field('st-code', this.t('inst.school.tree.code'), html`<input id="st-code" name="code" maxlength="32" />`)
                }
              </div>
              ${this.failed('add')}
              <div class="ia-actions">
                <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
                  ${icon('plus')}<span>${this.t('inst.school.tree.addGo')}</span>
                </button>
              </div>
            </form>
          </details>`
    }`;
  }

  #roles(c: InstContext, u: OrgGetUnitOutput): TemplateResult {
    const ex = this.#extra.value;
    const roleName = (r: UnitRole): string =>
      r.roleName ?? (this.i18n.has('inst.school.role.' + r.role) ? this.t('inst.school.role.' + r.role) : r.role);
    const from = (r: UnitRole): string => {
      const p = u.path.find(x => x.id === r.unitId);
      return p ? this.t('inst.school.tree.fromAbove', { name: p.name }) : this.t('inst.school.tree.fromHere');
    };
    const rows = [...u.roles, ...u.inherited];
    return html`${
        rows.length
          ? html`<div class="ad-table">
              <table>
                <thead>
                  <tr>
                    <th scope="col">${this.t('inst.school.tree.person')}</th>
                    <th scope="col">${this.t('inst.school.tree.role')}</th>
                    <th scope="col">${this.t('inst.school.tree.from')}</th>
                    <th scope="col"><span class="ia-vh">${this.t('inst.school.tree.actions')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  ${rows.map(
                    r =>
                      html`<tr data-role=${r.id}>
                        <th scope="row">${personName(c, this.t.bind(this), r.personId)}</th>
                        <td data-label=${this.t('inst.school.tree.role')}>${roleName(r)}</td>
                        <td data-label=${this.t('inst.school.tree.from')}>
                          ${u.roles.includes(r) ? from(r) : html`${icon('up')} ${from(r)}`}
                        </td>
                        <td>
                          ${
                            u.roles.includes(r)
                              ? instMenu(this.t('inst.school.tree.roleMenu'), [
                                  {
                                    label: this.t('inst.school.tree.revoke'),
                                    icon: 'close',
                                    cls: 'st-revoke',
                                    run: () => void this.#revoke(c, r),
                                  },
                                ])
                              : nothing
                          }
                        </td>
                      </tr>`,
                  )}
                </tbody>
              </table>
            </div>`
          : html`<p class="ia-muted">${this.t('inst.school.tree.noRoles')}</p>`
      }
      ${this.failed('revoke')}
      <details class="ad-fold st-assign">
        <summary>${icon('plus')}<span>${this.t('inst.school.tree.assign')}</span></summary>
        <form @submit=${(e: Event) => void this.#assign(e, c, u.unit.id)} novalidate>
          <div class="sc-two">
            ${field(
              'st-person',
              this.t('inst.school.tree.person'),
              peopleSelect('st-person', 'person', ex?.members ?? [], (k, p) => this.t(k, p)),
            )}
            ${field(
              'st-role',
              this.t('inst.school.tree.role'),
              html`<select id="st-role" name="role" required>
                ${(ex?.roles ?? []).map(
                  r =>
                    html`<option value=${r.role}>
                      ${r.builtin && this.i18n.has('inst.school.role.' + r.role) ? this.t('inst.school.role.' + r.role) : r.name}
                    </option>`,
                )}
              </select>`,
              this.t('inst.school.tree.roleTip'),
            )}
          </div>
          ${this.failed('assign')}
          <div class="ia-actions">
            <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
              ${icon('check')}<span>${this.t('inst.school.tree.assignGo')}</span>
            </button>
          </div>
        </form>
      </details>`;
  }

  #start(c: InstContext): TemplateResult {
    return html`<h1 tabindex="-1">${this.t('inst.school.tree.title')}</h1>
      <div class="ia-card st-start">
        <h2>${this.t('inst.school.tree.startTitle')}</h2>
        <p class="ia-muted">${this.t('inst.school.tree.startLead', this.words4)}</p>
        <form @submit=${(e: Event) => void this.#createRoot(e, c)} novalidate>
          ${field('st-root', this.t('inst.school.tree.name'), html`<input id="st-root" name="name" .value=${c.tenant.name} maxlength="120" />`)}
          ${this.failed('root')}
          <div class="ia-actions">
            <button class="ia-btn ia-main" type="submit" ?disabled=${!!this.busy}>
              ${icon('plus')}<span>${this.t('inst.school.tree.startGo')}</span>
            </button>
          </div>
        </form>
      </div>`;
  }

  #page(c: InstContext, d: TreeData): TemplateResult {
    const u = d.unit;
    if (!u) return this.#start(c);
    return html`<div class="st-grid">
      ${this.#side(c, d.tree, u.unit.id)}
      <div class="st-main">
        ${this.#crumbs(c, u)}
        <div class="ia-head">
          <span class="ia-row"
            ><h1 tabindex="-1">${u.unit.name}</h1>
            ${pill(this.#kindWord(u.unit.kind))}${instTip(this.t.bind(this), this.t('inst.school.tree.tip', this.words4))}</span
          >
          ${
            u.unit.parentId
              ? instMenu(this.t('inst.school.tree.menu'), [
                  { label: this.t('inst.school.tree.archive'), icon: 'vault', cls: 'st-archive', run: () => void this.#archive(c, u.unit) },
                ])
              : nothing
          }
        </div>
        ${this.failed('archive')}
        <noema-tabs
          label=${u.unit.name}
          .tabs=${[
            { id: 'units', label: this.t('inst.school.tree.tabUnits'), badge: u.children.filter(x => x.status === 'active').length },
            { id: 'roles', label: this.t('inst.school.tree.tabRoles'), badge: u.roles.length + u.inherited.length },
          ]}
          selected=${this.tab}
          @noema-change=${(e: CustomEvent<{ id: string }>) => {
            this.tab = e.detail.id;
          }}
        >
          <div slot="units" class="ad-fold">${this.#units(c, d, u)}</div>
          <div slot="roles" class="ad-fold">${this.#roles(c, u)}</div>
        </noema-tabs>
      </div>
    </div>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-admin sc-page st-page">${this.#data.render(this.i18n, d => this.#page(c, d))}</section>`;
  }
}
