/**
 * #/inst/class/<classId>/groups — a class's standing groups (docs/adr/081; the owner's choice A: two tabs, the overlay to
 * make or change a group like option B). Fixed: the active groups (class.list_groups) with their members, New group and
 * ✎ open the overlay — the group's name and two columns, in the group and not in a group yet, a learner moved across
 * with the button on their name (class.create_group, class.update_group; Dissolve). Automatic: group by (mixed, same
 * gap, random) and size, Propose (class.auto_group as a preview: each group with its reason), Shuffle again, and Use these
 * groups, which replaces the current ones — nothing reaches a learner before the teacher forms them.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ClassAutoGroupOutput, ClassListGroupsOutput } from '../../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../../ui/kit/icons.ts';
import { InstLoad, instTip, personName } from '../../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../../ui/screens/inst/registry.ts';
import { btn, field, muted, row } from '../inst-base.ts';
import { CourseScreen, overlay } from './base.ts';

type Group = ClassListGroupsOutput['groups'][number];
type Reason = NonNullable<Group['reason']>;
const STRATEGIES = ['mixed', 'same_gap', 'random'] as const;
interface Edit {
  readonly group: Group | null;
  name: string;
  readonly members: Set<string>;
}

export class CourseGroups extends CourseScreen {
  #data = new InstLoad(this, async ctx => {
    const q = { tenantId: ctx.tenant.id, classId: this.classId };
    const [space, groups] = await Promise.all([ctx.ops.classGetSpace(q), ctx.ops.classListGroups(q)]);
    const learners = space.members.filter(m => m.role === 'learner').map(m => m.personId);
    await ctx.people.load(learners);
    return { title: space.space.title, learners, groups: groups.groups.filter(g => g.status === 'active') };
  });
  #tab = 'fixed';
  #edit: Edit | null = null;
  #strategy: (typeof STRATEGIES)[number] = 'mixed';
  #size = 4;
  #proposal: ClassAutoGroupOutput | null = null;

  #name(c: InstContext, id: string): string {
    return personName(c, this.t.bind(this), id);
  }

  #reason(r: Reason): string {
    return this.t('inst.class.group.reason.' + r.code, { outcome: r.outcome ?? '' });
  }

  async #save(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      ed = this.#edit;
    if (!c || !ed) return;
    const base = { tenantId: c.tenant.id, classId: this.classId };
    const members = [...ed.members],
      name = ed.name.trim();
    const g = ed.group;
    const input = g
      ? { ...base, groupId: g.id, revision: g.revision, members, ...(name ? { name } : {}) }
      : { ...base, members, ...(name ? { name } : {}) };
    const done = await this.cmd('group', input, k =>
      g
        ? c.ops.classUpdateGroup(input as Parameters<typeof c.ops.classUpdateGroup>[0], { idempotencyKey: k })
        : c.ops.classCreateGroup(input, { idempotencyKey: k }),
    );
    if (done) this.#after(c, this.t('inst.course.grp.saved'));
  }

  async #dissolve(g: Group): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, classId: this.classId, groupId: g.id, revision: g.revision, status: 'dissolved' as const };
    if (await this.cmd('group', input, k => c.ops.classUpdateGroup(input, { idempotencyKey: k })))
      this.#after(c, this.t('inst.course.grp.dissolved'));
  }

  #after(c: InstContext, text: string): void {
    c.toast(text);
    this.#edit = null;
    void this.#data.reload();
  }

  async #propose(seed?: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = {
      tenantId: c.tenant.id,
      classId: this.classId,
      strategy: this.#strategy,
      size: this.#size,
      preview: true,
      ...(seed ? { seed } : {}),
    };
    const r = await this.cmd('propose', input, () => c.ops.classAutoGroup(input));
    if (r) {
      this.#proposal = r;
      this.requestUpdate();
    }
  }

  async #use(p: ClassAutoGroupOutput): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = {
      tenantId: c.tenant.id,
      classId: this.classId,
      strategy: this.#strategy,
      size: this.#size,
      seed: p.seed,
      preview: false,
      replace: true,
    };
    if (await this.cmd('propose', input, k => c.ops.classAutoGroup(input, { idempotencyKey: k }))) {
      this.#proposal = null;
      this.#tab = 'fixed';
      this.#after(c, this.t('inst.course.grp.formed'));
    }
  }

  #groupCard(c: InstContext, g: Group): TemplateResult {
    const title = g.name || this.t('inst.course.grp.n', { n: g.number });
    return html`<li class="ia-item" data-group=${g.id}>
      <span class="co-split"
        ><b>${title} · ${this.i18n.format.number(g.members.length)}</b
        ><button
          type="button"
          class="ia-btn"
          aria-label=${this.t('inst.course.grp.edit', { name: title })}
          @click=${() => {
            this.#edit = { group: g, name: g.name ?? '', members: new Set(g.members) };
            this.requestUpdate();
          }}
        >
          ${icon('edit')}
        </button></span
      >
      <span>${g.members.map(m => this.#name(c, m)).join(', ')}</span>
      ${g.reason ? muted(this.#reason(g.reason)) : nothing}
    </li>`;
  }

  #fixed(c: InstContext, groups: readonly Group[], learners: readonly string[]): TemplateResult {
    const inGroup = new Set(groups.flatMap(g => g.members));
    const free = learners.filter(l => !inGroup.has(l));
    return html`${
      groups.length
        ? html`<ul class="ia-list">
            ${groups.map(g => this.#groupCard(c, g))}
          </ul>`
        : muted(this.t('inst.course.grp.none'))
    }
    ${free.length ? muted(this.t('inst.course.grp.free', { names: free.map(l => this.#name(c, l)).join(', ') })) : nothing}
    ${row(
      btn(this.t('inst.course.grp.new'), 'plus', () => {
        this.#edit = { group: null, name: '', members: new Set() };
        this.requestUpdate();
      }),
    )}`;
  }

  #auto(c: InstContext): TemplateResult {
    const p = this.#proposal?.proposal ?? [];
    const off = !!this.busy;
    return html`<div class="ic-two">
        ${field(
          this.t('inst.course.grp.byLabel'),
          html`<select
            @change=${(e: Event) => {
              this.#strategy = (e.target as HTMLSelectElement).value as (typeof STRATEGIES)[number];
              this.#proposal = null;
              this.requestUpdate();
            }}
          >
            ${STRATEGIES.map(s => html`<option value=${s} ?selected=${s === this.#strategy}>${this.t('inst.course.grp.by.' + s)}</option>`)}
          </select>`,
        )}
        ${field(
          this.t('inst.course.grp.size'),
          html`<select
            @change=${(e: Event) => {
              this.#size = Number((e.target as HTMLSelectElement).value);
              this.#proposal = null;
              this.requestUpdate();
            }}
          >
            ${[2, 3, 4, 5, 6].map(n => html`<option value=${n} ?selected=${n === this.#size}>${this.i18n.format.number(n)}</option>`)}
          </select>`,
        )}
      </div>
      ${this.failure('propose')}
      ${
        p.length
          ? html`<ul class="ia-list">
                ${p.map(
                  (g, i) =>
                    html`<li class="ia-item" data-proposed=${i}>
                      <b>${this.t('inst.course.grp.n', { n: i + 1 })} · ${this.i18n.format.number(g.members.length)}</b>
                      <span>${g.members.map(m => this.#name(c, m)).join(', ')}</span>
                      ${muted(this.#reason(g.reason))}
                    </li>`,
                )}
              </ul>
              <p class="ia-row ia-muted">
                ${this.t('inst.course.grp.replaces')} ${instTip(this.t.bind(this), this.t('inst.course.grp.replacesTip'))}
              </p>
              ${row(
                btn(this.t('inst.course.grp.use'), 'check', () => void this.#use(this.#proposal as ClassAutoGroupOutput), {
                  main: true,
                  off,
                }),
                btn(this.t('inst.course.grp.shuffle'), 'regenerate', () => void this.#propose(Math.random().toString(36).slice(2, 10)), {
                  off,
                }),
              )}`
          : row(btn(this.t('inst.course.grp.propose'), 'spark', () => void this.#propose(), { main: true, off }))
      }`;
  }

  #person(c: InstContext, ed: Edit, id: string, inside: boolean): TemplateResult {
    const name = this.#name(c, id);
    return html`<div class="co-name">
      <span>${name}</span>
      <button
        type="button"
        class="ia-btn"
        aria-label=${this.t(inside ? 'inst.course.grp.out' : 'inst.course.grp.in', { name })}
        @click=${() => {
          if (inside) ed.members.delete(id);
          else ed.members.add(id);
          this.requestUpdate();
        }}
      >
        ${icon(inside ? 'minus' : 'plus')}
      </button>
    </div>`;
  }

  #editor(c: InstContext, groups: readonly Group[], learners: readonly string[]): TemplateResult {
    const ed = this.#edit;
    const close = (): void => {
      this.#edit = null;
      this.requestUpdate();
    };
    if (!ed) return overlay('', false, close, nothing);
    const taken = new Set(groups.filter(g => g.id !== ed.group?.id).flatMap(g => g.members));
    const outside = learners.filter(l => !ed.members.has(l) && !taken.has(l));
    const col = (title: string, ids: readonly string[], inside: boolean): TemplateResult =>
      html`<div class="co-col">
        <h3><span>${title}</span><span>${this.i18n.format.number(ids.length)}</span></h3>
        ${ids.map(id => this.#person(c, ed, id, inside))}
      </div>`;
    const off = !!this.busy;
    return overlay(
      ed.group ? this.t('inst.course.grp.editTitle') : this.t('inst.course.grp.new'),
      true,
      close,
      html`<form class="ia-class ia-course" @submit=${(e: Event) => void this.#save(e)}>
        ${field(
          this.t('inst.course.grp.name'),
          html`<input
            name="name"
            maxlength="80"
            autocomplete="off"
            .value=${ed.name}
            @input=${(e: Event) => {
              ed.name = (e.target as HTMLInputElement).value;
            }}
          />`,
        )}
        <div class="co-cols">
          ${col(this.t('inst.course.grp.inside'), [...ed.members], true)} ${col(this.t('inst.course.grp.outside'), outside, false)}
        </div>
        ${this.failure('group')}
        ${row(
          btn(this.t('inst.course.grp.save'), 'check', undefined, { main: true, off: off || !ed.members.size }),
          ed.group ? btn(this.t('inst.course.grp.dissolve'), 'trash', () => void this.#dissolve(ed.group as Group), { off }) : nothing,
        )}
      </form>`,
    );
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, d => {
      const tabs = [
        { id: 'fixed', label: this.t('inst.course.grp.fixed') },
        { id: 'auto', label: this.t('inst.course.grp.auto') },
      ];
      return html`<h1>${this.t('inst.course.grp.of', { title: d.title })}</h1>
        <noema-tabs
          .tabs=${tabs}
          selected=${this.#tab}
          label=${this.t('inst.course.grp.title')}
          @noema-change=${(e: CustomEvent<{ id: string }>) => {
            this.#tab = e.detail.id;
            this.requestUpdate();
          }}
        >
          <div slot="fixed" class="co-panel">${this.#fixed(c, d.groups, d.learners)}</div>
          <div slot="auto" class="co-panel">${this.#auto(c)}</div>
        </noema-tabs>
        ${this.#editor(c, d.groups, d.learners)}`;
    });
    return html`<section class="ia-page ia-class ia-course co-groups">${body}</section>`;
  }
}
