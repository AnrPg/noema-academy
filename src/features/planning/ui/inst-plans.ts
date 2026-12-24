/**
 * #/inst/teaching/plans — my lesson plans (docs/adr/060, 061; phase 3 choice A "List with status"): one line per plan —
 * its title and a pill (Draft, Claude's draft, Published), below its class, minutes and when it last changed — newest
 * change first, filtered by status (All · Draft · Claude's draft · Published; ?show= keeps the filter in the address);
 * archived plans are out of every filter but their own, Archived (phase-3 review S3-05).
 * New opens a short form (title, class, minutes) that makes the draft (plan.create_lesson_plan) and opens it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, kindOf, PlanScreen, type PlanKind, formText } from './inst-plan-kit.ts';

const SHOWS = ['all', 'draft', 'ai', 'published', 'archived'] as const;
type Show = (typeof SHOWS)[number];

async function load(ctx: InstContext) {
  const tenantId = ctx.tenant.id;
  const [plans, archived, classes] = await Promise.all([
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
  return { plans, archived, classes, names: new Map(classes.map(c => [c.id, c.title])) };
}

export class TeachPlans extends PlanScreen {
  static override properties = { ...PlanScreen.properties, show: { state: true }, adding: { state: true } };
  declare show: Show;
  declare adding: boolean;
  #data = new InstLoad(this, load);

  constructor() {
    super();
    this.show = 'all';
    this.adding = false;
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('ctx') && this.ctx) {
      const q = this.ctx.query['show'];
      this.show = (SHOWS as readonly string[]).includes(q ?? '') ? (q as Show) : 'all';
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

  #list(c: InstContext, d: Awaited<ReturnType<typeof load>>): TemplateResult {
    const by = (k: PlanKind): number => d.plans.filter(p => kindOf(p) === k).length;
    const shown = this.show === 'archived' ? d.archived : d.plans.filter(p => this.show === 'all' || kindOf(p) === this.show);
    const count = (s: Show): number => (s === 'all' ? d.plans.length : s === 'archived' ? d.archived.length : by(s));
    return html`<div class="lp-filter" role="group" aria-label=${this.t('inst.plan.list.filter')}>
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
                ].filter(Boolean);
                return html`<li data-kind=${kindOf(p)} data-archived=${p.archivedAt ? 'true' : nothing}>
                  <a class="ia-item" href=${c.href(kindOf(p) === 'ai' ? 'teach.draft' : 'teach.plan', { planId: p.id })}
                    ><span class="lp-split"><b>${p.title}</b>${this.statusPill(p)}</span
                    ><span class="ia-muted">${line.join(' · ')}</span></a
                  >
                </li>`;
              })}
            </ul>`
          : html`<p class="ia-state">${this.t(d.plans.length ? 'inst.plan.list.noneShown' : 'inst.plan.list.empty')}</p>`
      }`;
  }
}
