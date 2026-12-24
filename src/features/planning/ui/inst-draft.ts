/**
 * #/inst/teaching/plans/:planId/draft — reviewing Claude's draft of a lesson plan (docs/adr/061; phase 3 choice B "Your
 * plan beside the draft"): part by part (title, minutes, each phase, the outcomes, each axis of the pedagogy) what you
 * have — your plan of the same class, or another you pick — beside what Claude proposes, with Take or Keep mine per part.
 * Save (once every part is decided) writes the result into the draft (plan.update_lesson_plan, plan.set_pedagogy), which
 * keeps its mark; nothing reaches the learners until a person publishes it (the plan's page: "Approve and publish").
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { PlanGetDraftOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, CatalogWords, kindOf, phasesInput, planTerms, PlanScreen, type AxisId, type Phase, type Plan } from './inst-plan-kit.ts';

type Draft = PlanGetDraftOutput;
type Choice = 'take' | 'mine';
interface Part {
  readonly id: string;
  readonly label: string;
  readonly yours: string;
  readonly proposed: string;
}

const NONE = '—';

export class TeachDraft extends PlanScreen {
  static override properties = {
    ...PlanScreen.properties,
    draft: { state: true },
    plans: { state: true },
    base: { state: true },
    choices: { state: true },
    saved: { state: true },
    failed: { state: true },
    drawn: { state: true },
  };
  declare draft: Draft | null;
  /** the teacher's other plans (those they may set beside the draft) */
  declare plans: readonly Plan[];
  /** the plan beside the draft ('' none) */
  declare base: string;
  declare choices: ReadonlyMap<string, Choice>;
  declare saved: boolean;
  declare failed: unknown;
  declare drawn: number;
  #cat: CatalogWords | null = null;
  #outcomes = new Map<string, string>();
  #for: InstContext | null = null;

  constructor() {
    super();
    this.draft = null;
    this.plans = [];
    this.base = '';
    this.choices = new Map();
    this.saved = false;
    this.failed = null;
    this.drawn = 0;
  }

  override willUpdate(): void {
    const c = this.ctx;
    if (!c || c === this.#for) return;
    this.#for = c;
    this.#cat = CatalogWords.of(c);
    void this.#load(c);
  }

  async #load(c: InstContext): Promise<void> {
    const tenantId = c.tenant.id;
    try {
      const [draft, plans, outcomes] = await Promise.all([
        c.ops.planGetDraft({ tenantId, planId: c.params['planId'] ?? '' }),
        c.ops.planListLessonPlans({ tenantId, limit: 200 }).then(r => r.plans),
        c.ops.planListOutcomes({ tenantId, limit: 200 }).then(
          r => r.outcomes,
          () => [],
        ),
      ]);
      this.#outcomes = new Map(outcomes.map(o => [o.id, o.text]));
      this.plans = plans.filter(p => p.id !== draft.plan.id && !p.aiDrafted);
      // beside it: the newest plan of the same class (and the same lesson to teach again, when the draft names one)
      const same = this.plans
        .filter(p => p.classId === draft.plan.classId)
        .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
      this.base = (same.find(p => draft.plan.reteachId && p.reteachId === draft.plan.reteachId) ?? same[0])?.id ?? '';
      this.draft = draft;
      await c.people.load([draft.review.approvedBy]);
      const cat = this.#cat;
      if (cat) {
        const all = [...planTerms(draft.plan), ...plans.flatMap(p => planTerms(p))];
        await Promise.all([...new Set(all.map(t => t.axis))].map(a => cat.axis(a)));
        this.drawn++;
      }
    } catch (e) {
      this.failed = e;
    }
  }

  get #mine(): Plan | undefined {
    return this.plans.find(p => p.id === this.base);
  }

  #phase(ph: Phase | undefined): string {
    if (!ph) return NONE;
    const n = ph.items?.length ?? 0;
    return [`${ph.title} · ${this.t('inst.plan.minutes', { n: ph.minutes })}`, ph.text ?? '', n ? this.t('inst.plan.items', { n }) : '']
      .filter(Boolean)
      .join(' — ');
  }

  #parts(d: Plan, m: Plan | undefined): readonly Part[] {
    const loc = this.i18n.locale();
    const cat = this.#cat;
    const outs = (p: Plan | undefined): string =>
      p?.outcomes.length ? p.outcomes.map(id => this.#outcomes.get(id) ?? '?').join('; ') : NONE;
    const terms = (p: Plan | undefined, a: AxisId): string =>
      (p?.pedagogy?.terms[a] ?? []).map(t => cat?.termName(t, loc) ?? t).join(', ') || NONE;
    const parts: Part[] = [
      { id: 'title', label: this.t('inst.plan.field.title'), yours: m?.title ?? NONE, proposed: d.title },
      {
        id: 'minutes',
        label: this.t('inst.plan.field.minutes'),
        yours: m ? this.t('inst.plan.minutes', { n: m.minutes }) : NONE,
        proposed: this.t('inst.plan.minutes', { n: d.minutes }),
      },
    ];
    const n = Math.max(d.phases.length, m?.phases.length ?? 0);
    for (let i = 0; i < n; i++)
      parts.push({
        id: 'phase:' + String(i),
        label: this.t('inst.plan.phase.title', { n: i + 1 }),
        yours: this.#phase(m?.phases[i]),
        proposed: this.#phase(d.phases[i]),
      });
    parts.push({ id: 'outcomes', label: this.t('inst.plan.tab.outcomes'), yours: outs(m), proposed: outs(d) });
    const axes = [...new Set([...planTerms(d), ...(m ? planTerms(m) : [])].map(t => t.axis))];
    for (const a of axes) parts.push({ id: 'axis:' + a, label: cat?.axisName(a, loc) ?? a, yours: terms(m, a), proposed: terms(d, a) });
    // a part where both say the same needs no decision
    return parts.filter(p => p.yours !== p.proposed);
  }

  async #save(d: Plan, parts: readonly Part[]): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const m = this.#mine;
    const keep = (id: string): boolean => this.choices.get(id) === 'mine';
    const phases: Phase[] = [];
    const n = Math.max(d.phases.length, m?.phases.length ?? 0);
    for (let i = 0; i < n; i++) {
      const id = 'phase:' + String(i);
      const has = parts.some(p => p.id === id);
      const ph = has && keep(id) ? m?.phases[i] : d.phases[i];
      if (ph) phases.push(ph);
    }
    const input = {
      tenantId: c.tenant.id,
      planId: d.id,
      revision: d.revision,
      title: keep('title') && m ? m.title : d.title,
      minutes: keep('minutes') && m ? m.minutes : d.minutes,
      outcomes: [...(keep('outcomes') && m ? m.outcomes : d.outcomes)],
      phases: phasesInput(phases),
    };
    let plan = await this.command('save', input, key => c.ops.planUpdateLessonPlan(input, { idempotencyKey: key }));
    if (!plan) return;
    for (const p of parts) {
      if (!p.id.startsWith('axis:') || !keep(p.id)) continue;
      const axis = p.id.slice(5) as AxisId;
      const cur: Plan = plan;
      const sp = { tenantId: c.tenant.id, planId: cur.id, revision: cur.revision, axis, terms: [...(m?.pedagogy?.terms[axis] ?? [])] };
      const next: Plan | null = await this.command('save', sp, key => c.ops.planSetPedagogy(sp, { idempotencyKey: key }));
      if (!next) break;
      plan = next;
    }
    this.draft = this.draft ? { ...this.draft, plan } : null;
    this.choices = new Map();
    this.saved = true;
    c.toast(this.t('inst.plan.ai.saved'));
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const d = this.draft;
    return html`<section class="ia-page ia-plan">
      ${
        this.failed
          ? html`<p class="ia-state ia-error" role="alert">${this.t('inst.plan.ai.none')}</p>`
          : !d
            ? html`<div class="ia-state" role="status">${this.t('inst.state.loading')}</div>`
            : this.#page(c, d)
      }
    </section>`;
  }

  #page(c: InstContext, d: Draft): TemplateResult {
    const p = d.plan;
    const parts = this.#parts(p, this.#mine);
    const decided = parts.every(x => this.choices.has(x.id));
    const done = d.review.status === 'approved' || kindOf(p) !== 'ai';
    return html`<div class="ia-head">
        <h1>${this.t('inst.plan.ai.title')}</h1>
        <span class="ia-pill lp-ai">${icon('spark')}${this.t('inst.plan.status.ai')}</span>
      </div>
      <p class="lp-note" role="note">${icon('lock')}<span>${this.t('inst.plan.ai.note')}</span></p>
      ${
        done
          ? html`<p class="ia-card" role="status">
              ${this.t('inst.plan.ai.approvedBy', {
                who: personName(c, (k, q) => this.t(k, q), d.review.approvedBy),
                when: d.review.approvedAt
                  ? this.i18n.format.date(d.review.approvedAt, { day: 'numeric', month: 'short', year: 'numeric' })
                  : '',
              })}
            </p>`
          : nothing
      }
      <label class="ia-field lp-base"
        ><span>${this.t('inst.plan.ai.beside')}</span
        ><select
          ?disabled=${done}
          @change=${(e: Event) => {
            this.base = (e.target as HTMLSelectElement).value;
            this.choices = new Map();
          }}
        >
          <option value="" ?selected=${!this.base}>${this.t('inst.plan.ai.nothing')}</option>
          ${this.plans.map(x => html`<option value=${x.id} ?selected=${x.id === this.base}>${x.title}</option>`)}
        </select></label
      >
      <ul class="ia-list lp-parts">
        ${parts.map(x => this.#part(x, done))}
      </ul>
      ${parts.length ? nothing : html`<p class="ia-muted">${this.t('inst.plan.ai.same')}</p>`} ${this.errOf('save')}
      <div class="ia-actions">
        ${
          done || !parts.length
            ? nothing
            : btn(this.t('inst.plan.save'), 'check', () => void this.#save(p, parts), {
                main: true,
                cls: 'lp-savedraft',
                disabled: !decided || !!this.busy,
              })
        }
        <a
          class="ia-btn ${this.saved || !parts.length ? 'lp-main' : ''} lp-toplan"
          href=${c.href('teach.plan', { planId: p.id }, { tab: 'check' })}
          >${icon('forward')}<span>${this.t(done ? 'inst.plan.ai.open' : 'inst.plan.ai.checkPublish')}</span></a
        >
      </div>
      ${!done && !decided && parts.length ? html`<p class="ia-muted">${this.t('inst.plan.ai.decideAll', { n: parts.filter(x => !this.choices.has(x.id)).length })}</p>` : nothing}`;
  }

  #part(x: Part, done: boolean): TemplateResult {
    const ch = this.choices.get(x.id);
    const set = (v: Choice): void => {
      this.choices = new Map(this.choices).set(x.id, v);
    };
    return html`<li class="ia-card lp-part" data-part=${x.id}>
      <span class="lp-split"
        ><b>${x.label}</b
        ><span class="ia-pill ${ch === 'take' ? 'lp-ok' : ch === 'mine' ? '' : 'lp-warn'}"
          >${this.t(ch === 'take' ? 'inst.plan.ai.taken' : ch === 'mine' ? 'inst.plan.ai.kept' : 'inst.plan.ai.waits')}</span
        ></span
      >
      <div class="lp-cols">
        <div>
          <h3>${this.t('inst.plan.ai.yours')}</h3>
          <p class="ia-muted">${x.yours}</p>
        </div>
        <div>
          <h3>${this.t('inst.plan.ai.proposed')}</h3>
          <p>${x.proposed}</p>
        </div>
      </div>
      ${
        done
          ? nothing
          : html`<div class="ia-actions" role="group" aria-label=${x.label}>
              <button
                type="button"
                class="ia-btn lp-sm lp-take"
                aria-pressed=${String(ch === 'take')}
                @click=${() => {
                  set('take');
                }}
              >
                ${icon('check')}<span>${this.t('inst.plan.ai.take')}</span>
              </button>
              <button
                type="button"
                class="ia-btn lp-sm lp-keep"
                aria-pressed=${String(ch === 'mine')}
                @click=${() => {
                  set('mine');
                }}
              >
                ${icon('close')}<span>${this.t(x.yours === NONE ? 'inst.plan.ai.leaveOut' : 'inst.plan.ai.keep')}</span>
              </button>
            </div>`
      }
    </li>`;
  }
}
