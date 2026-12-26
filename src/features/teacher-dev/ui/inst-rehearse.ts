/**
 * #/inst/teaching/training/rehearse[?plan=<planId>] — rehearse a lesson before teaching it (docs/adr/062 §The screens):
 * one of the teacher's own lesson plans (plan.list_lesson_plans mine: round 3 S3R3-06) or a published plan of a class they
 * teach, a co-teacher's too, every page of each (round 4 R4-12; ?plan= puts that one first, as the plan's own page links
 * here), or a lesson named by its title alone (folded); tdev.start_rehearsal makes the rehearsal and opens it. Below, the
 * teacher's latest rehearsals (tdev.get_rehearsal), each opening again.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { PlanListLessonPlansOutput, TdevGetRehearsalOutput } from '../../../contracts/generated/ops-sdk.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { MAX_REHEARSAL_TITLE } from '../../../contracts/tdev.ts';
import { btn, muted, row, TrainScreen } from './inst-base.ts';

type Plan = PlanListLessonPlansOutput['plans'][number];
type Rehearsal = NonNullable<TdevGetRehearsalOutput['rehearsals']>[number];
type PlanQuery = Omit<Parameters<InstContext['ops']['planListLessonPlans']>[0], 'tenantId' | 'cursor' | 'limit'>;

/** the most plans the list reads, over every page */
const MAX_PLANS = 1000;

/** every page of a list of plans, up to `cap` (R4-12: an own plan older than the newest page can be chosen too) */
async function allPlans(ctx: InstContext, q: PlanQuery, cap = MAX_PLANS): Promise<Plan[]> {
  const out: Plan[] = [];
  let cursor: string | undefined;
  do {
    const r = await ctx.ops.planListLessonPlans({ tenantId: ctx.tenant.id, ...q, limit: 200, ...(cursor ? { cursor } : {}) });
    out.push(...r.plans);
    cursor = r.next;
  } while (cursor && out.length < cap);
  return out;
}

/**
 * The plans the person may rehearse: their own (drafts and published), then the published plans of the classes they
 * teach that someone else wrote (a co-teacher's), class by class, newest change first (round 4 R4-12).
 */
async function rehearsable(ctx: InstContext): Promise<Plan[]> {
  const [own, spaces] = await Promise.all([
    allPlans(ctx, { mine: true }),
    ctx.ops.classListSpaces({ tenantId: ctx.tenant.id }).then(
      r => r.spaces.filter(s => s.teacher),
      () => [],
    ),
  ]);
  const seen = new Set(own.map(p => p.id));
  const taught: Plan[] = [];
  for (const s of spaces) {
    if (own.length + taught.length >= MAX_PLANS) break;
    for (const p of await allPlans(ctx, { classId: s.id, status: 'published' }, MAX_PLANS - own.length - taught.length))
      if (!seen.has(p.id)) {
        seen.add(p.id);
        taught.push(p);
      }
  }
  return [...own, ...taught];
}

export class TrainingRehearse extends TrainScreen {
  #data = new InstLoad(this, async ctx => {
    const wanted = ctx.query['plan'];
    // "Your lesson plans": the person's own, chosen by the server (plan.list_lesson_plans mine; round 3 S3R3-06), the
    // published plans of the classes they teach (R4-12), every page, and the plan the page was opened for (?plan=)
    const [plans, training, asked] = await Promise.all([
      rehearsable(ctx),
      ctx.ops.tdevGetRehearsal({ tenantId: ctx.tenant.id, locale: this.locale }),
      wanted
        ? ctx.ops.planGetLessonPlan({ tenantId: ctx.tenant.id, planId: wanted }).then(
            p => p,
            () => null,
          )
        : Promise.resolve(null),
    ]);
    const own = plans.filter(p => p.id !== asked?.id);
    return { plans: asked && asked.status !== 'discarded' ? [asked, ...own] : own, rehearsals: training.rehearsals ?? [] };
  });

  async #start(c: InstContext, what: string, input: { planId?: string; title?: string }): Promise<void> {
    const r = await this.run(
      what,
      input,
      idempotencyKey => c.ops.tdevStartRehearsal({ tenantId: c.tenant.id, locale: this.locale, ...input }, { idempotencyKey }),
      () => void this.#start(c, what, input),
    );
    if (r) c.go(c.href('training.rehearsal', { rehearsalId: r.id }));
  }

  #plan(c: InstContext, p: Plan, first: boolean): TemplateResult {
    const what = 'plan:' + p.id;
    return html`<li class="ia-item it-plan" data-plan=${p.id}>
      <span class="ia-row it-split"
        ><b>${p.title}</b
        ><span class="ia-pill">${this.t(p.status === 'published' ? 'inst.tdev.rh.published' : 'inst.tdev.rh.draft')}</span></span
      >
      <span class="ia-muted"
        >${this.t('inst.tdev.minutes', { n: p.minutes })} · ${this.t('inst.tdev.rh.phases', { n: p.phases.length })}</span
      >
      ${row(btn(this.t('inst.tdev.rh.rehearse'), 'play', () => void this.#start(c, what, { planId: p.id }), { main: first, off: !!this.busy }))}
      ${this.failure(what)}
    </li>`;
  }

  #rehearsal(c: InstContext, r: Rehearsal): TemplateResult {
    const done = r.scenarios.filter(s => s.status === 'completed').length;
    return html`<li>
      <a class="ia-item" href=${c.href('training.rehearsal', { rehearsalId: r.id })}>
        <span class="ia-row it-split"
          ><b>${r.title}</b>${r.completed ? html`<span class="ia-pill it-tone-best">${this.t('inst.tdev.rh.done')}</span>` : nothing}</span
        >
        <span class="ia-muted"
          >${this.i18n.format.date(r.createdAt, { dateStyle: 'medium' })} ·
          ${this.t('inst.tdev.rh.practised', { done, n: r.scenarios.length })}</span
        >
      </a>
    </li>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const wanted = c.query['plan'];
    return html`<section class="ia-page ia-training it-rehearse">
      ${this.head(this.t('inst.tdev.rh.title'))}
      ${this.show(this.#data, d => {
        const plans = [...d.plans].sort((a, b) => Number(b.id === wanted) - Number(a.id === wanted));
        return html`<section aria-labelledby="it-plans-h">
            <h2 id="it-plans-h">${this.t('inst.tdev.rh.plans')}</h2>
            ${
              plans.length
                ? html`<ul class="ia-list">
                    ${plans.map((p, i) => this.#plan(c, p, i === 0 && p.id === wanted))}
                  </ul>`
                : muted(this.t('inst.tdev.rh.noPlans'))
            }
            <details>
              <summary>${this.t('inst.tdev.rh.noPlan')}</summary>
              <form
                @submit=${(e: Event) => {
                  e.preventDefault();
                  const title = new FormData(e.target as HTMLFormElement).get('title');
                  if (typeof title === 'string' && title.trim()) void this.#start(c, 'title', { title: title.trim() });
                }}
              >
                <label class="it-field"
                  >${this.t('inst.tdev.rh.lesson')}<input type="text" name="title" required maxlength=${MAX_REHEARSAL_TITLE}
                /></label>
                ${this.failure('title')} ${row(btn(this.t('inst.tdev.rh.rehearse'), 'play', undefined, { off: !!this.busy }))}
              </form>
            </details>
          </section>
          ${
            d.rehearsals.length
              ? html`<section aria-labelledby="it-rhs-h">
                  <h2 id="it-rhs-h">${this.t('inst.tdev.rh.mine')}</h2>
                  <ul class="ia-list">
                    ${d.rehearsals.map(r => this.#rehearsal(c, r))}
                  </ul>
                </section>`
              : nothing
          }`;
      })}
    </section>`;
  }
}
