/**
 * #/inst/teaching/plans — my lesson plans (docs/adr/060, 061; phase 3 choice A "List with status"): one line per plan —
 * its title and a pill (Draft, Claude's draft, Published), below its class, minutes and when it last changed — newest
 * change first, filtered by status (All · Draft · Claude's draft · Published; ?show= keeps the filter in the address);
 * archived plans are out of every filter but their own, Archived (phase-3 review S3-05).
 * New opens a short form (title, class, minutes) that makes the draft (plan.create_lesson_plan) and opens it.
 *
 * Whose (phase-3 review S3-08): the list opens on the person's own plans (Mine), as the Teaching page's tiles count them;
 * an owner or admin may show every plan of the institution ("All in the school", the word by its kind), a teacher the
 * plans of their classes by others ("All in my classes", only when there are some); ?whose=all opens on all. A plan the
 * person did not write names its author (iam.get_people's display name, else "by another teacher").
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, kindOf, minePlans, PlanScreen, type PlanKind, formText } from './inst-plan-kit.ts';

const SHOWS = ['all', 'draft', 'ai', 'published', 'archived'] as const;
type Show = (typeof SHOWS)[number];
const WHOSE = ['mine', 'all'] as const;
type Whose = (typeof WHOSE)[number];

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id;
  // Mine is the server's (plan.list_lesson_plans mine, every page: round 3 S2-3-05); All is the newest page of every
  // plan the person reads
  const [mine, mineArchived, plans, archived, classes] = await Promise.all([
    minePlans(ctx, {}),
    minePlans(ctx, { archived: true }).catch(() => []),
    ctx.ops.planListLessonPlans({ tenantId, limit: 200 }).then(r => r.plans),
    ctx.ops.planListLessonPlans({ tenantId, archived: true, limit: 200 }).then(
      r => r.plans,
      () => [],
    ),
    ctx.ops.classListSpaces({ tenantId }).then(
      r => r.spaces,
      () => [],
    ),
  ]);
  // the authors of the plans the person did not write (names that cannot be read stay unnamed)
  await ctx.people
    .load([...new Set([...plans, ...archived].map(p => p.madeBy).filter(id => id !== undefined && id !== ctx.person))])
    .catch(() => undefined);
  return { mine, mineArchived, plans, archived, classes, names: new Map(classes.map(c => [c.id, c.title])) };
}

export class TeachPlans extends PlanScreen {
  static override properties = { ...PlanScreen.properties, show: { state: true }, whose: { state: true }, adding: { state: true } };
  declare show: Show;
  declare whose: Whose;
  declare adding: boolean;
  #data = new InstLoad(this, load);

  constructor() {
    super();
    this.show = 'all';
    this.whose = 'mine';
    this.adding = false;
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('ctx') && this.ctx) {
      const q = this.ctx.query['show'];
      this.show = (SHOWS as readonly string[]).includes(q ?? '') ? (q as Show) : 'all';
      this.whose = this.ctx.query['whose'] === 'all' ? 'all' : 'mine';
      this.adding = this.ctx.query['new'] === '1';
    }
  }

  async #create(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    const f = e.target as HTMLFormElement;
    if (!c) return;
    const d = new FormData(f);
    const title = formText(d, 'title').trim();
    const classId = formText(d, 'classId');
    const minutes = Number(d.get('minutes') ?? 45);
    const input = { tenantId: c.tenant.id, title, minutes, ...(classId ? { classId } : {}) };
    const out = await this.command(
      'create',
      input,
      key => c.ops.planCreateLessonPlan(input, { idempotencyKey: key }),
      this.t('inst.plan.list.made'),
    );
    if (out) c.go(c.href('teach.plan', { planId: out.id }));
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-plan">
      <div class="ia-head">
        <h1>${this.t('inst.plan.list.title')}</h1>
        <div class="ia-actions">
          <a class="ia-btn" href=${c.href('teach.outcomes')}><span>${this.t('inst.plan.outcomes.nav')}</span></a>
          ${btn(this.t('inst.plan.list.new'), 'plus', () => (this.adding = !this.adding), { main: true, expanded: this.adding, controls: 'lp-new', cls: 'lp-newbtn' })}
        </div>
      </div>
      ${this.#data.render(this.i18n, d => html`${this.adding ? this.#form(d.classes) : nothing}${this.#list(c, d)}`)}
    </section>`;
  }

  #form(classes: readonly { id: string; title: string; teacher: boolean }[]): TemplateResult {
    return html`<form id="lp-new" class="ia-card" aria-label=${this.t('inst.plan.list.new')} @submit=${(e: Event) => void this.#create(e)}>
      <div class="lp-fields">
        <label class="ia-field"
          ><span>${this.t('inst.plan.field.title')}</span><input name="title" required maxlength="200" autocomplete="off"
        /></label>
        <label class="ia-field"
          ><span>${this.t('inst.plan.field.class')}</span
          ><select name="classId">
            <option value="">${this.t('inst.plan.field.noClass')}</option>
            ${classes.filter(x => x.teacher).map(x => html`<option value=${x.id}>${x.title}</option>`)}
          </select></label
        >
        <label class="ia-field"
          ><span>${this.t('inst.plan.field.minutes')}</span><input name="minutes" type="number" min="1" max="600" value="45" required
        /></label>
      </div>
      ${this.errOf('create')}
      <div class="ia-actions">
        <button type="submit" class="ia-btn lp-main" ?disabled=${!!this.busy}><span>${this.t('inst.plan.list.make')}</span></button>
      </div>
    </form>`;
  }

  /** Mine · All in the school (managers) or All in my classes (a teacher whose classes have others' plans) */
  #whose(c: InstContext, others: number): TemplateResult | typeof nothing {
    const manager = c.can('owner', 'admin');
    if (!manager && !others) return nothing;
    const kind = c.tenant.kind ?? 'school';
    return html`<div class="lp-filter lp-whose" role="group" aria-label=${this.t('inst.plan.list.whose')}>
      ${WHOSE.map(
        w =>
          html`<button
            type="button"
            class="ia-btn lp-sm"
            data-whose=${w}
            aria-pressed=${String(this.whose === w)}
            @click=${() => {
              this.whose = w;
            }}
          >
            ${this.t(w === 'mine' ? 'inst.plan.list.whose.mine' : manager ? 'inst.plan.list.whose.all' : 'inst.plan.list.whose.classes', { kind })}
          </button>`,
      )}
    </div>`;
  }

  /** who wrote a plan the person did not write: their name, else "another teacher" */
  #author(c: InstContext, madeBy: string): string {
    const name = c.people.name(madeBy);
    return name ? this.t('inst.plan.list.by', { name }) : this.t('inst.plan.list.byOther', { kind: c.tenant.kind ?? 'school' });
  }

  #list(c: InstContext, d: Awaited<ReturnType<typeof load>>): TemplateResult {
    const mine = d.mine;
    const others = d.plans.filter(p => p.madeBy !== c.person).length;
    const plans = this.whose === 'mine' ? mine : d.plans;
    const archived = this.whose === 'mine' ? d.mineArchived : d.archived;
    const by = (k: PlanKind): number => plans.filter(p => kindOf(p) === k).length;
    const shown = this.show === 'archived' ? archived : plans.filter(p => this.show === 'all' || kindOf(p) === this.show);
    const count = (s: Show): number => (s === 'all' ? plans.length : s === 'archived' ? archived.length : by(s));
    const empty =
      plans.length || archived.length ? 'inst.plan.list.noneShown' : others ? 'inst.plan.list.noneMine' : 'inst.plan.list.empty';
    return html`${this.#whose(c, others)}
      <div class="lp-filter" role="group" aria-label=${this.t('inst.plan.list.filter')}>
        ${SHOWS.map(
          s =>
            html`<button
              type="button"
              class="ia-btn lp-sm"
              data-show=${s}
              aria-pressed=${String(this.show === s)}
              @click=${() => {
                this.show = s;
              }}
            >
              ${this.t('inst.plan.list.show.' + s, { n: count(s) })}
            </button>`,
        )}
      </div>
      ${
        shown.length
          ? html`<ul class="ia-list lp-plans">
              ${shown.map(p => {
                const line = [
                  p.classId ? (d.names.get(p.classId) ?? this.t('inst.plan.list.someClass')) : this.t('inst.plan.field.noClass'),
                  this.t('inst.plan.minutes', { n: p.minutes }),
                  // the last change, said so: a plan has no lesson date (docs/adr/054; S3-19)
                  p.updatedAt
                    ? this.t('inst.plan.list.changed', { date: this.i18n.format.date(p.updatedAt, { day: 'numeric', month: 'short' }) })
                    : '',
                  // someone else's plan names its author (S3-08)
                  p.madeBy && p.madeBy !== c.person ? this.#author(c, p.madeBy) : '',
                ].filter(Boolean);
                return html`<li data-kind=${kindOf(p)} data-archived=${p.archivedAt ? 'true' : nothing}>
                  <a class="ia-item" href=${c.href(kindOf(p) === 'ai' ? 'teach.draft' : 'teach.plan', { planId: p.id })}
                    ><span class="lp-split"><b>${p.title}</b>${this.statusPill(p)}</span
                    ><span class="ia-muted">${line.join(' · ')}</span></a
                  >
                </li>`;
              })}
            </ul>`
          : html`<p class="ia-state">${this.t(empty)}</p>`
      }`;
  }
}
