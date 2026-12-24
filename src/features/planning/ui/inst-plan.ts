/**
 * #/inst/teaching/plans/:planId — a lesson plan (docs/adr/060, 061; phase 3 choice B "Tabs"): its title with its class,
 * template and status, Publish on top, then Phases · Outcomes · Pedagogy · Check (the check's tab counts what to fix).
 *
 *  · Phases: each phase's title and minutes (the total against the lesson's, as you type), what happens in it, its items
 *    (subject · exercise, with the values they give) and the outcomes it serves; add, remove, Save (plan.update_lesson_plan
 *    from the revision read).
 *  · Outcomes: the plan's outcomes with their level on the objective taxonomy; add one the tenant has, or define a new one
 *    (plan.define_outcome) — the framework's coverage is its own screen (teach.outcomes).
 *  · Pedagogy: the terms chosen per axis and the template's rule on each; Choose opens the three steps (teach.pedagogy),
 *    "What the app does" the policy and its "Why this?" (teach.policy).
 *  · Check (choice A "Messages with a fix each"): one card per finding of the lesson plan check in plain words, each with
 *    the fix it needs (a value for an item, an item to mark, a phase to serve an outcome, a term to take out, or the tab
 *    where it is fixed); notes (open axes, a variant, an older release) fold below.
 *
 * A published plan is read only. Claude's draft (aiDrafted) says so, its review opens beside it, and its Publish says it
 * approves it: learners see nothing before a person publishes (docs/adr/061).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { PlanCheckLessonPlanOutput, PlanListOutcomesOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instMenu } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import {
  btn,
  CatalogWords,
  kindOf,
  phasesInput,
  planItems,
  planTerms,
  PlanScreen,
  type AxisId,
  type Phase,
  type Plan,
  type PlanItem,
  formText,
} from './inst-plan-kit.ts';

type Finding = PlanCheckLessonPlanOutput['findings'][number];
type Outcome = PlanListOutcomesOutput['outcomes'][number];
const TABS = ['phases', 'outcomes', 'pedagogy', 'check'] as const;
type Tab = (typeof TABS)[number];
/** the codes whose fix is on another tab or screen */
const TO_PHASES = new Set(['no_phases', 'time_over', 'time_under', 'dimension_no_items']);
const TO_PEDAGOGY = new Set(['template_locked', 'template_restricted', 'dimension_conflict']);
const TAKE_OUT = new Set(['term_myth', 'term_wrong_axis', 'unknown_term']);

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const sameItem = (a: Pick<PlanItem, 'subject' | 'item'>, b: Pick<PlanItem, 'subject' | 'item'>): boolean =>
  a.subject === b.subject && a.item === b.item;
const values = (it: PlanItem, dim: string): readonly string[] => it.dims.find(d => d.dimension === dim)?.values ?? [];
/** the item with `value` added to (or, with `drop`, taken from) its values along `dim` */
const withValue = (it: PlanItem, dim: string, value: string, drop = false): PlanItem => {
  const had = values(it, dim);
  const next = drop ? had.filter(v => v !== value) : [...new Set([...had, value])];
  const dims = it.dims.filter(d => d.dimension !== dim);
  return { ...it, dims: next.length ? [...dims, { dimension: dim, values: next }] : dims };
};

export class TeachPlan extends PlanScreen {
  static override properties = {
    ...PlanScreen.properties,
    plan: { state: true },
    check: { state: true },
    outcomes: { state: true },
    phases: { state: true },
    tab: { state: true },
    failed: { state: true },
    drawn: { state: true },
    adding: { state: true },
  };
  declare plan: Plan | null;
  declare check: PlanCheckLessonPlanOutput | null;
  /** the tenant's outcomes (for their words and the picker) */
  declare outcomes: readonly Outcome[];
  /** the phases as edited (null: as saved) */
  declare phases: Phase[] | null;
  declare tab: Tab;
  declare failed: unknown;
  /** bumps when catalogue words arrive (a redraw) */
  declare drawn: number;
  declare adding: '' | 'pick' | 'new';
  #cat: CatalogWords | null = null;
  #for: InstContext | null = null;

  constructor() {
    super();
    this.plan = null;
    this.check = null;
    this.outcomes = [];
    this.phases = null;
    this.tab = 'phases';
    this.failed = null;
    this.drawn = 0;
    this.adding = '';
  }

  override willUpdate(): void {
    const c = this.ctx;
    if (!c || c === this.#for) return;
    // the address's tab when it names a new one (a link to ?tab=check opens the check, also from the plan itself)
    const q = c.query['tab'] ?? '';
    if (q !== (this.#for?.query['tab'] ?? '') && (TABS as readonly string[]).includes(q)) this.tab = q as Tab;
    this.#for = c;
    this.#cat = CatalogWords.of(c);
    void this.#load();
  }

  get #id(): string {
    return this.ctx?.params['planId'] ?? '';
  }

  #className = '';

  async #load(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    this.failed = null;
    try {
      const [plan, outcomes] = await Promise.all([
        c.ops.planGetLessonPlan({ tenantId: c.tenant.id, planId: this.#id }),
        c.ops.planListOutcomes({ tenantId: c.tenant.id, limit: 200 }).then(
          r => r.outcomes,
          () => [] as Outcome[],
        ),
      ]);
      this.outcomes = outcomes;
      // the class's name for the header (a class the person may not open shows no name)
      this.#className = plan.classId
        ? await c.ops.classGetSpace({ tenantId: c.tenant.id, classId: plan.classId }).then(
            r => r.space.title,
            () => '',
          )
        : '';
      this.#took(plan);
    } catch (e) {
      this.failed = e;
    }
  }

  /** a plan the server answered: drawn, its check read again, its terms' words read */
  #took(plan: Plan): void {
    this.plan = plan;
    this.phases = null;
    void this.#check();
    const cat = this.#cat;
    if (!cat) return;
    const terms = planTerms(plan);
    const taxonomies = [...new Set(this.outcomes.map(o => o.taxonomy).filter((x): x is string => !!x))];
    void Promise.all([
      cat.templates(),
      ...terms.map(t => cat.term(t.term)),
      ...[...new Set(terms.map(t => t.axis))].map(a => cat.axis(a)),
      ...taxonomies.map(t => cat.term(t)),
    ]).then(() => {
      this.drawn++;
    });
  }

  async #check(): Promise<void> {
    const c = this.ctx;
    if (!c || !this.plan) return;
    this.check = await c.ops.planCheckLessonPlan({ tenantId: c.tenant.id, planId: this.plan.id }).catch(() => null);
  }

  get #draft(): boolean {
    return this.plan?.status === 'draft';
  }

  /** saves a change of the draft (title, minutes, outcomes, phases) from the revision read */
  async #save(what: string, change: { outcomes?: string[]; phases?: Phase[]; minutes?: number; title?: string }): Promise<boolean> {
    const c = this.ctx,
      p = this.plan;
    if (!c || !p) return false;
    const input = {
      tenantId: c.tenant.id,
      planId: p.id,
      revision: p.revision,
      ...change,
      ...(change.phases ? { phases: phasesInput(change.phases) } : {}),
    };
    const out = await this.command(
      what,
      input,
      key => c.ops.planUpdateLessonPlan(input, { idempotencyKey: key }),
      this.t('inst.plan.saved'),
    );
    if (out) this.#took(out);
    return !!out;
  }

  async #publish(): Promise<void> {
    const c = this.ctx,
      p = this.plan;
    if (!c || !p) return;
    const input = { tenantId: c.tenant.id, planId: p.id, revision: p.revision };
    const out = await this.command(
      'publish',
      input,
      key => c.ops.planPublishLessonPlan(input, { idempotencyKey: key }),
      this.t(p.aiDrafted ? 'inst.plan.ai.approved' : 'inst.plan.published'),
    );
    if (out) this.#took(out.plan);
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const p = this.plan;
    return html`<section class="ia-page ia-plan">
      ${
        this.failed
          ? this.#error()
          : !p
            ? html`<div class="ia-state" role="status">${this.t('inst.state.loading')}</div>`
            : this.#page(c, p)
      }
    </section>`;
  }

  #error(): TemplateResult {
    return html`<div class="ia-state ia-error" role="alert">
      <p>${this.t('inst.plan.notFound')}</p>
      ${btn(this.t('inst.state.retry'), 'regenerate', () => void this.#load())}
    </div>`;
  }

  #page(c: InstContext, p: Plan): TemplateResult {
    const findings = this.check?.findings ?? [];
    const fix = findings.filter(f => f.severity !== 'info').length;
    const loc = this.i18n.locale();
    const cls =
      p.classId && this.#className
        ? html`<span class="ia-pill">${this.t('inst.plan.forClass', { name: this.#className })}</span>`
        : nothing;
    const tpl = p.pedagogy?.template
      ? html`<span class="ia-pill lp-ai">${this.#cat?.templateName(p.pedagogy.template, loc) ?? p.pedagogy.template}</span>`
      : nothing;
    const ai = kindOf(p) === 'ai';
    const menu = instMenu(this.t('inst.plan.more'), [
      ...(p.aiDrafted
        ? [{ label: this.t('inst.plan.ai.review'), icon: 'spark' as const, href: c.href('teach.draft', { planId: p.id }) }]
        : []),
      ...(p.classId
        ? [{ label: this.t('inst.plan.predict.title'), icon: 'target' as const, href: c.href('teach.predict', { planId: p.id }) }]
        : []),
      { label: this.t('inst.plan.policy.title'), icon: 'info', href: c.href('teach.policy', { planId: p.id }) },
      { label: this.t('inst.plan.outcomes.nav'), icon: 'list', href: c.href('teach.outcomes') },
    ]);
    const tabs = TABS.map(id => ({
      id,
      label: this.t('inst.plan.tab.' + id),
      ...(id === 'check' && fix ? { badge: fix } : {}),
    }));
    return html`<div class="ia-head">
        <div class="lp-title">
          <h1>${p.title}</h1>
          <span class="ia-row"
            >${this.statusPill(p)}${cls}${tpl}<span class="ia-muted">${this.t('inst.plan.minutes', { n: p.minutes })}</span></span
          >
        </div>
        <div class="ia-actions">
          ${
            this.#draft
              ? btn(this.t(p.aiDrafted ? 'inst.plan.ai.approve' : 'inst.plan.publish'), 'send', () => void this.#publish(), {
                  main: true,
                  cls: 'lp-publish',
                  disabled: !!this.busy || !this.check?.publishable || this.phases !== null,
                })
              : nothing
          }
          ${menu}
        </div>
      </div>
      ${this.errOf('publish')}
      ${
        this.#draft && this.check && !this.check.publishable
          ? html`<p class="ia-muted lp-why">${this.t('inst.plan.fixFirst')}</p>`
          : nothing
      }
      ${
        ai
          ? html`<p class="lp-note" role="note">
              ${icon('lock')}<span>${this.t('inst.plan.ai.note')}</span>
              <a href=${c.href('teach.draft', { planId: p.id })}>${this.t('inst.plan.ai.review')}</a>
            </p>`
          : nothing
      }
      <noema-tabs
        class="lp-tabs"
        label=${this.t('inst.plan.tabs')}
        .tabs=${tabs}
        selected=${this.tab}
        @noema-change=${(e: CustomEvent<{ id: string }>) => {
          this.tab = e.detail.id as Tab;
        }}
      >
        <div slot="phases" id="lp-phases">${this.#phasesTab(p)}</div>
        <div slot="outcomes" id="lp-outcomes">${this.#outcomesTab(p)}</div>
        <div slot="pedagogy" id="lp-pedagogy">${this.#pedagogyTab(c, p)}</div>
        <div slot="check" id="lp-check">${this.#checkTab(c, p, findings)}</div>
      </noema-tabs>`;
  }

  /* ---------- Phases ---------- */

  #edit(f: (ph: Phase[]) => Phase[]): void {
    const now = (this.phases ?? this.plan?.phases ?? []).map(ph => ({ ...ph }));
    this.phases = f(now);
  }

  #phasesTab(p: Plan): TemplateResult {
    const phases = this.phases ?? p.phases;
    const used = phases.reduce((n, ph) => n + (Number.isFinite(ph.minutes) ? ph.minutes : 0), 0);
    const ro = !this.#draft;
    const at = (i: number, f: (ph: Phase) => Phase) => {
      this.#edit(all => all.map((ph, j) => (j === i ? f(ph) : ph)));
    };
    return html`<ol class="ia-list lp-phaselist">
        ${phases.map(
          (ph, i) =>
            html`<li class="ia-card lp-phase" data-phase=${i}>
              ${
                ro
                  ? html`<span class="lp-split"
                        ><b>${i + 1}. ${ph.title}</b><span class="ia-pill">${this.t('inst.plan.minutes', { n: ph.minutes })}</span></span
                      >${ph.text ? html`<span class="ia-muted">${ph.text}</span>` : nothing}`
                  : html`<div class="lp-phasehead">
                        <label class="ia-field lp-grow"
                          ><span>${this.t('inst.plan.phase.title', { n: i + 1 })}</span
                          ><input
                            name="title"
                            required
                            maxlength="200"
                            .value=${ph.title}
                            @input=${(e: Event) => {
                              at(i, x => ({ ...x, title: (e.target as HTMLInputElement).value }));
                            }}
                        /></label>
                        <label class="ia-field lp-min"
                          ><span>${this.t('inst.plan.field.minutes')}</span
                          ><input
                            type="number"
                            name="minutes"
                            min="1"
                            max="600"
                            .value=${String(ph.minutes)}
                            @input=${(e: Event) => {
                              at(i, x => ({ ...x, minutes: Number((e.target as HTMLInputElement).value) }));
                            }}
                        /></label>
                      </div>
                      <label class="ia-field"
                        ><span>${this.t('inst.plan.phase.text')}</span
                        ><textarea
                          name="text"
                          maxlength="4000"
                          .value=${ph.text ?? ''}
                          @input=${(e: Event) => {
                            at(i, x => ({ ...x, text: (e.target as HTMLTextAreaElement).value }));
                          }}
                        ></textarea>
                      </label>`
              }
              ${this.#phaseItems(ph, i, ro)}
              ${
                ro
                  ? nothing
                  : html`<div class="ia-actions">
                      ${btn(
                        this.t('inst.plan.phase.remove'),
                        'trash',
                        () => {
                          this.#edit(all => all.filter((_, j) => j !== i));
                        },
                        { cls: 'lp-sm lp-ghost' },
                      )}
                    </div>`
              }
            </li>`,
        )}
      </ol>
      <p class="ia-muted lp-total" aria-live="polite">
        ${this.t('inst.plan.total', { used, minutes: p.minutes })}
        ${used > p.minutes ? html`<span class="ia-pill lp-warn">${this.t('inst.plan.over', { n: used - p.minutes })}</span>` : nothing}
      </p>
      ${
        ro
          ? nothing
          : html`<div class="ia-actions">
                ${btn(
                  this.t('inst.plan.phase.add'),
                  'plus',
                  () => {
                    this.#edit(all => [...all, { title: this.t('inst.plan.phase.new', { n: all.length + 1 }), minutes: 5 }]);
                  },
                  { cls: 'lp-addphase' },
                )}
                ${btn(this.t('inst.plan.save'), 'check', () => void this.#save('phases', { phases: [...phases] }), {
                  main: true,
                  cls: 'lp-savephases',
                  disabled: this.phases === null || !!this.busy,
                })}
              </div>
              ${this.errOf('phases')}`
      }`;
  }

  #phaseItems(ph: Phase, i: number, ro: boolean): TemplateResult {
    const items = ph.items ?? [];
    const loc = this.i18n.locale();
    const add = (e: Event): void => {
      e.preventDefault();
      const f = new FormData(e.target as HTMLFormElement);
      const subject = formText(f, 'subject').trim(),
        item = formText(f, 'item').trim();
      if (!subject || !item) return;
      this.#edit(all => all.map((x, j) => (j === i ? { ...x, items: [...(x.items ?? []), { subject, item, dims: [] }] } : x)));
    };
    return html`<details class="lp-items">
      <summary>${icon('list')}${this.t('inst.plan.items', { n: items.length })}</summary>
      <ul class="ia-list">
        ${items.map(
          it =>
            html`<li class="lp-split">
              <span
                ><b>${it.subject} · ${it.item}</b> ${it.dims.map(d =>
                  d.values.map(v => html`<span class="ia-pill">${this.#valueWord(d.dimension, v, loc)}</span>`),
                )}</span
              >
              ${
                ro
                  ? nothing
                  : btn(
                      this.t('inst.plan.item.remove', { item: it.item }),
                      'close',
                      () => {
                        this.#edit(all =>
                          all.map((x, j) => (j === i ? { ...x, items: (x.items ?? []).filter(y => !sameItem(y, it)) } : x)),
                        );
                      },
                      { cls: 'lp-sm lp-ghost' },
                    )
              }
            </li>`,
        )}
      </ul>
      ${
        ro
          ? nothing
          : html`<form class="lp-fields lp-additem" aria-label=${this.t('inst.plan.item.add')} @submit=${add}>
              <label class="ia-field"
                ><span>${this.t('inst.plan.item.subject')}</span><input name="subject" required maxlength="120" autocomplete="off"
              /></label>
              <label class="ia-field"
                ><span>${this.t('inst.plan.item.item')}</span><input name="item" required maxlength="120" autocomplete="off"
              /></label>
              <div class="ia-actions">
                <button type="submit" class="ia-btn">${icon('plus')}<span>${this.t('inst.plan.item.add')}</span></button>
              </div>
            </form>`
      }
    </details>`;
  }

  /** a value of a dimension in words: the first chosen term that names it */
  #valueWord(dim: string, value: string, loc: string): string {
    const cat = this.#cat;
    if (!cat || !this.plan) return value;
    for (const t of planTerms(this.plan)) if (cat.dims(t.term).has(dim)) return cat.valueName(t.term, dim, value, loc);
    return value;
  }

  /* ---------- Outcomes ---------- */

  #outcomeOf(id: string): Outcome | undefined {
    return this.outcomes.find(o => o.id === id);
  }

  #levels(o: Outcome): string {
    const loc = this.i18n.locale();
    const cat = this.#cat;
    return o.levels.map(l => (o.taxonomy && cat ? cat.valueName(o.taxonomy, l.dimension, l.value, loc) : l.value)).join(' · ');
  }

  #outcomesTab(p: Plan): TemplateResult {
    const loc = this.i18n.locale();
    const ro = !this.#draft;
    const mine = p.outcomes;
    const others = this.outcomes.filter(o => !mine.includes(o.id));
    return html`<ul class="ia-list lp-outs">
        ${mine.map(id => {
          const o = this.#outcomeOf(id);
          return html`<li class="ia-card">
            <b>${o?.text ?? this.t('inst.plan.outcome.unknown')}</b>
            <span class="ia-row"
              >${o && o.levels.length ? html`<span class="ia-pill lp-ai">${this.#levels(o)}</span>` : nothing}${
                o?.taxonomy ? html`<span class="ia-pill">${this.#cat?.termName(o.taxonomy, loc) ?? o.taxonomy}</span>` : nothing
              }${o?.code ? html`<span class="ia-pill">${o.code}</span>` : nothing}</span
            >
            ${
              ro
                ? nothing
                : html`<div class="ia-actions">
                    ${btn(
                      this.t('inst.plan.outcome.remove'),
                      'close',
                      () =>
                        void this.#save('outcomes', {
                          outcomes: mine.filter(x => x !== id),
                          phases: p.phases.map(ph => ({ ...ph, outcomes: (ph.outcomes ?? []).filter(x => x !== id) })),
                        }),
                      { cls: 'lp-sm lp-ghost' },
                    )}
                  </div>`
            }
          </li>`;
        })}
      </ul>
      ${mine.length ? nothing : html`<p class="ia-muted">${this.t('inst.plan.outcome.none')}</p>`}
      ${
        ro
          ? nothing
          : html`<div class="ia-actions">
              ${btn(this.t('inst.plan.outcome.pick'), 'plus', () => (this.adding = this.adding === 'pick' ? '' : 'pick'), {
                expanded: this.adding === 'pick',
                controls: 'lp-pick',
                disabled: !others.length,
              })}
              ${btn(this.t('inst.plan.outcome.new'), 'edit', () => (this.adding = this.adding === 'new' ? '' : 'new'), {
                expanded: this.adding === 'new',
                controls: 'lp-newout',
                cls: 'lp-newoutbtn',
              })}
            </div>`
      }
      ${this.adding === 'pick' && !ro ? this.#pick(p, others) : nothing} ${this.adding === 'new' && !ro ? this.#newOutcome(p) : nothing}
      ${this.errOf('outcomes', 'define')}`;
  }

  #pick(p: Plan, others: readonly Outcome[]): TemplateResult {
    return html`<form
      id="lp-pick"
      class="ia-card"
      aria-label=${this.t('inst.plan.outcome.pick')}
      @submit=${async (e: Event) => {
        e.preventDefault();
        const id = formText(new FormData(e.target as HTMLFormElement), 'outcome');
        if (id && (await this.#save('outcomes', { outcomes: [...p.outcomes, id] }))) this.adding = '';
      }}
    >
      <label class="ia-field"
        ><span>${this.t('inst.plan.outcome.pickLabel')}</span
        ><select name="outcome" required>
          <option value="">${this.t('inst.plan.choose')}</option>
          ${others.map(o => html`<option value=${o.id}>${o.code ? o.code + ' · ' : ''}${o.text}</option>`)}
        </select></label
      >
      <div class="ia-actions">
        <button type="submit" class="ia-btn lp-main" ?disabled=${!!this.busy}><span>${this.t('inst.plan.add')}</span></button>
      </div>
    </form>`;
  }

  #taxonomies: readonly { id: string; name: string }[] | null = null;

  #newOutcome(p: Plan): TemplateResult {
    const c = this.ctx,
      cat = this.#cat;
    if (!c || !cat) return html``;
    const loc = this.i18n.locale();
    if (!this.#taxonomies) {
      this.#taxonomies = [];
      void c.ops.pedagogyGetAxis({ axis: 'planning-model', subAxis: 'objective-taxonomy' }).then(
        r => {
          this.#taxonomies = r.terms.map(t => ({
            id: t.id,
            name: (t.name as Record<string, string | undefined>)[loc.split('-')[0] ?? 'en'] ?? t.name.en,
          }));
          void Promise.all(r.terms.map(t => cat.term(t.id))).then(() => this.drawn++);
          this.requestUpdate();
        },
        () => undefined,
      );
    }
    const tax = this.#taxOf ?? this.#taxonomies[0]?.id ?? '';
    const dims = [...cat.dims(tax)];
    return html`<form
      id="lp-newout"
      class="ia-card"
      aria-label=${this.t('inst.plan.outcome.new')}
      @submit=${(e: Event) => void this.#define(e, p)}
    >
      <label class="ia-field"
        ><span>${this.t('inst.plan.outcome.text')}</span><input name="text" required maxlength="500" autocomplete="off"
      /></label>
      <div class="lp-fields">
        <label class="ia-field"
          ><span>${this.t('inst.plan.outcome.taxonomy')}</span
          ><select
            name="taxonomy"
            @change=${(e: Event) => {
              this.#taxOf = (e.target as HTMLSelectElement).value;
              this.requestUpdate();
            }}
          >
            <option value="">${this.t('inst.plan.outcome.noTaxonomy')}</option>
            ${this.#taxonomies.map(t => html`<option value=${t.id} ?selected=${t.id === tax}>${t.name}</option>`)}
          </select></label
        >
        ${dims.map(
          ([dim, d]) =>
            html`<label class="ia-field"
              ><span>${(d.name as Record<string, string | undefined>)[loc.split('-')[0] ?? 'en'] ?? d.name.en}</span
              ><select name=${'level:' + dim}>
                <option value="">${this.t('inst.plan.choose')}</option>
                ${[...d.values].map(([v]) => html`<option value=${v}>${cat.valueName(tax, dim, v, loc)}</option>`)}
              </select></label
            >`,
        )}
      </div>
      <div class="ia-actions">
        <button type="submit" class="ia-btn lp-main" ?disabled=${!!this.busy}><span>${this.t('inst.plan.add')}</span></button>
      </div>
    </form>`;
  }

  #taxOf: string | null = null;

  async #define(e: Event, p: Plan): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = new FormData(e.target as HTMLFormElement);
    const taxonomy = formText(f, 'taxonomy');
    const levels = [...f.entries()].flatMap(([k, v]) =>
      k.startsWith('level:') && typeof v === 'string' && v ? [{ dimension: k.slice(6), value: v }] : [],
    );
    const input = {
      tenantId: c.tenant.id,
      text: formText(f, 'text').trim(),
      ...(taxonomy ? { taxonomy, levels } : {}),
      ...(p.subject ? { subject: p.subject } : {}),
    };
    const o = await this.command('define', input, key => c.ops.planDefineOutcome(input, { idempotencyKey: key }));
    if (!o) return;
    this.outcomes = [...this.outcomes, o];
    if (await this.#save('outcomes', { outcomes: [...p.outcomes, o.id] })) this.adding = '';
  }

  /* ---------- Pedagogy ---------- */

  #pedagogyTab(c: InstContext, p: Plan): TemplateResult {
    const loc = this.i18n.locale();
    const cat = this.#cat;
    const terms = planTerms(p);
    const axes = [...new Set(terms.map(t => t.axis))];
    return html`<ul class="ia-list lp-ped">
        ${axes.map(
          a =>
            html`<li class="ia-card">
              <span class="ia-muted">${cat?.axisName(a, loc) ?? a}</span>
              <span class="ia-row"
                >${terms.filter(t => t.axis === a).map(t => html`<span class="ia-pill lp-ai">${cat?.termName(t.term, loc) ?? t.term}</span>`)}${
                  p.pedagogy?.variants.some(v => v.axis === a)
                    ? html`<span class="ia-pill lp-warn">${this.t('inst.plan.ped.variant')}</span>`
                    : nothing
                }</span
              >
            </li>`,
        )}
      </ul>
      <p class="ia-muted">${this.t('inst.plan.ped.set', { n: axes.length, of: 20 })}</p>
      <div class="ia-actions">
        ${
          this.#draft
            ? html`<a class="ia-btn lp-main lp-choose" href=${c.href('teach.pedagogy', { planId: p.id })}
                >${icon('edit')}<span>${this.t('inst.plan.ped.choose')}</span></a
              >`
            : nothing
        }
        <a class="ia-btn" href=${c.href('teach.policy', { planId: p.id })}>${icon('info')}<span>${this.t('inst.plan.ped.does')}</span></a>
      </div>`;
  }

  /* ---------- Check ---------- */

  /** the finding's words, its names in the interface language where the catalogue has them */
  #words(f: Finding): string {
    const loc = this.i18n.locale();
    const cat = this.#cat;
    const pr = { ...(f.params as Record<string, string | number>) };
    const term = str(pr['term']),
      dim = str(pr['dimension']),
      axis = str(pr['axis']);
    if (cat) {
      if (term) pr['termName'] = cat.termName(term, loc);
      if (axis) pr['axisName'] = cat.axisName(axis, loc);
      if (term && dim) {
        pr['dimensionName'] = cat.dimName(term, dim, loc);
        if (pr['value'] !== undefined) pr['valueName'] = cat.valueName(term, dim, str(pr['value']), loc);
      }
    }
    return this.t(f.key, pr);
  }

  #checkTab(c: InstContext, p: Plan, findings: readonly Finding[]): TemplateResult {
    if (!this.check) return html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`;
    const fix = findings.filter(f => f.severity !== 'info');
    const notes = findings.filter(f => f.severity === 'info');
    return html`<div class="lp-split">
        <h2>${this.t('inst.plan.check.title')}</h2>
        ${
          fix.length
            ? html`<span class="ia-pill lp-warn">${this.t('inst.plan.check.toFix', { n: fix.length })}</span>`
            : html`<span class="ia-pill lp-ok">${this.t('inst.plan.check.passes')}</span>`
        }
      </div>
      <ul class="ia-list lp-findings">
        ${fix.map((f, i) => html`<li class="ia-card lp-finding" data-code=${f.code}>${this.#finding(c, p, f, i)}</li>`)}
      </ul>
      ${this.errOf('fix')}
      ${
        notes.length
          ? html`<details class="lp-notes">
              <summary>${icon('done')}${this.t('inst.plan.check.notes', { n: notes.length })}</summary>
              <ul class="ia-list">
                ${notes.map(f => html`<li class="ia-muted" data-code=${f.code}>${this.#words(f)}</li>`)}
              </ul>
            </details>`
          : nothing
      }`;
  }

  #finding(c: InstContext, p: Plan, f: Finding, i: number): TemplateResult {
    const sev = f.severity === 'error' ? 'lp-bad' : 'lp-warn';
    const head = html`<span class="lp-split"
      ><b>${this.#words(f)}</b><span class="ia-pill ${sev}">${this.t('inst.plan.check.sev.' + f.severity)}</span></span
    >`;
    if (!this.#draft) return head;
    return html`${head}${this.#fix(c, p, f, i)}`;
  }

  /** the fix of a finding: right here when it is one value, one item or one term; else the tab or screen where it is made */
  #fix(c: InstContext, p: Plan, f: Finding, i: number): TemplateResult | typeof nothing {
    const pr = f.params as Record<string, unknown>;
    const term = str(pr['term']),
      dim = str(pr['dimension']),
      value = str(pr['value']),
      itemId = str(pr['item']);
    const loc = this.i18n.locale();
    const all = planItems(p);
    const go = (tab: Tab): TemplateResult =>
      btn(this.t('inst.plan.check.open.' + tab), 'forward', () => {
        this.tab = tab;
      });
    if (TO_PHASES.has(f.code)) return html`<div class="ia-actions">${go('phases')}</div>`;
    if (TO_PEDAGOGY.has(f.code))
      return html`<div class="ia-actions">
        <a class="ia-btn" href=${c.href('teach.pedagogy', { planId: p.id })}
          >${icon('forward')}<span>${this.t('inst.plan.ped.choose')}</span></a
        >
      </div>`;
    if (TAKE_OUT.has(f.code)) {
      const axis = (str(pr['axis']) || planTerms(p).find(t => t.term === term)?.axis) as AxisId | undefined;
      if (!axis) return nothing;
      return html`<div class="ia-actions">
        ${btn(this.t('inst.plan.check.takeOut'), 'trash', () => void this.#takeOut(axis, term), { cls: 'lp-sm' })}
      </div>`;
    }
    if (f.code === 'outcome_unknown') {
      const id = str(pr['outcome']);
      return html`<div class="ia-actions">
        ${btn(
          this.t('inst.plan.outcome.remove'),
          'trash',
          () =>
            void this.#save('fix', {
              outcomes: p.outcomes.filter(x => x !== id),
              phases: p.phases.map(ph => ({ ...ph, outcomes: (ph.outcomes ?? []).filter(x => x !== id) })),
            }),
          { cls: 'lp-sm' },
        )}
      </div>`;
    }
    if (f.code === 'outcome_unserved') {
      const id = str(pr['outcome']);
      const sel = `lp-serve-${String(i)}`;
      return p.phases.length
        ? html`<div class="lp-fields">
            <label class="ia-field" for=${sel}
              ><span>${this.t('inst.plan.check.servePhase')}</span
              ><select id=${sel}>
                ${p.phases.map((ph, j) => html`<option value=${j}>${j + 1}. ${ph.title}</option>`)}
              </select></label
            >
            <div class="ia-actions">
              ${btn(
                this.t('inst.plan.check.serve'),
                'check',
                () => {
                  const j = Number(this.querySelector<HTMLSelectElement>(`#${sel}`)?.value ?? 0);
                  void this.#save('fix', {
                    phases: p.phases.map((ph, k) => (k === j ? { ...ph, outcomes: [...new Set([...(ph.outcomes ?? []), id])] } : ph)),
                  });
                },
                { main: true, cls: 'lp-sm' },
              )}
            </div>
          </div>`
        : html`<div class="ia-actions">${go('phases')}</div>`;
    }
    if (f.code === 'dimension_value_not_allowed' || f.code === 'dimension_unknown') {
      const target = all.find(x => x.item.item === itemId);
      if (!target) return nothing;
      return html`<div class="ia-actions">
        ${btn(
          this.t('inst.plan.check.drop', { item: itemId }),
          'trash',
          () =>
            void this.#items(it => {
              if (!sameItem(it, target.item)) return it;
              return f.code === 'dimension_unknown'
                ? { ...it, dims: it.dims.filter(d => d.dimension !== dim) }
                : withValue(it, dim, value, true);
            }),
          { cls: 'lp-sm' },
        )}
      </div>`;
    }
    if (f.code === 'dimension_missing') {
      // every item lacking the dimension gets a value here; one Save for all
      const lacking = all.filter(x => !values(x.item, dim).length);
      const opts = [...(this.#cat?.dims(term).get(dim)?.values.keys() ?? [])];
      const pre = `lp-miss-${String(i)}-`;
      return html`<div class="lp-fields">
          ${lacking.map(
            (x, k) =>
              html`<label class="ia-field" for=${pre + String(k)}
                ><span>${x.item.subject} · ${x.item.item}</span
                ><select id=${pre + String(k)} data-item=${x.item.item} data-subject=${x.item.subject}>
                  <option value="">${this.t('inst.plan.choose')}</option>
                  ${opts.map(v => html`<option value=${v}>${this.#cat?.valueName(term, dim, v, loc) ?? v}</option>`)}
                </select></label
              >`,
          )}
        </div>
        <div class="ia-actions">
          ${btn(
            this.t('inst.plan.check.saveAll'),
            'check',
            () => {
              const picks = new Map<string, string>();
              for (const s of this.querySelectorAll<HTMLSelectElement>(`select[id^="${pre}"]`))
                if (s.value) picks.set(`${s.dataset['subject'] ?? ''}\u0000${s.dataset['item'] ?? ''}`, s.value);
              if (!picks.size) return;
              void this.#items(it => {
                const v = picks.get(`${it.subject}\u0000${it.item}`);
                return v ? withValue(it, dim, v) : it;
              });
            },
            { main: true, cls: 'lp-sm lp-saveall' },
          )}
        </div>`;
    }
    if (f.code === 'dimension_value_uncovered' || f.code === 'dimension_too_few') {
      const opts = [...(this.#cat?.dims(term).get(dim)?.values.keys() ?? [])];
      const candidates = all.filter(x => (value ? !values(x.item, dim).includes(value) : !values(x.item, dim).length));
      if (!candidates.length) return html`<div class="ia-actions">${go('phases')}</div>`;
      const sel = `lp-mark-${String(i)}`,
        vsel = `lp-markv-${String(i)}`;
      return html`<div class="lp-fields">
          <label class="ia-field" for=${sel}
            ><span>${this.t('inst.plan.check.item')}</span
            ><select id=${sel}>
              ${candidates.map((x, k) => html`<option value=${k}>${x.item.subject} · ${x.item.item}</option>`)}
            </select></label
          >
          ${
            value
              ? nothing
              : html`<label class="ia-field" for=${vsel}
                  ><span>${this.#cat?.dimName(term, dim, loc) ?? dim}</span
                  ><select id=${vsel}>
                    ${opts.map(v => html`<option value=${v}>${this.#cat?.valueName(term, dim, v, loc) ?? v}</option>`)}
                  </select></label
                >`
          }
        </div>
        <div class="ia-actions">
          ${btn(
            value
              ? this.t('inst.plan.check.markAs', { value: this.#cat?.valueName(term, dim, value, loc) ?? value })
              : this.t('inst.plan.check.mark'),
            'check',
            () => {
              const k = Number(this.querySelector<HTMLSelectElement>(`#${sel}`)?.value ?? 0);
              const v = value || (this.querySelector<HTMLSelectElement>(`#${vsel}`)?.value ?? '');
              const target = candidates[k];
              if (!target || !v) return;
              void this.#items(it => (sameItem(it, target.item) ? withValue(it, dim, v) : it));
            },
            { main: true, cls: 'lp-sm lp-mark' },
          )}
          ${go('phases')}
        </div>`;
    }
    return nothing;
  }

  /** every item of the plan changed by f, saved */
  async #items(f: (it: PlanItem) => PlanItem): Promise<void> {
    const p = this.plan;
    if (!p) return;
    await this.#save('fix', { phases: p.phases.map(ph => (ph.items ? { ...ph, items: ph.items.map(f) } : ph)) });
  }

  async #takeOut(axis: AxisId, term: string): Promise<void> {
    const c = this.ctx,
      p = this.plan;
    if (!c || !p) return;
    const terms = (p.pedagogy?.terms[axis] ?? []).filter(t => t !== term);
    const input = { tenantId: c.tenant.id, planId: p.id, revision: p.revision, axis, terms };
    const out = await this.command('fix', input, key => c.ops.planSetPedagogy(input, { idempotencyKey: key }), this.t('inst.plan.saved'));
    if (out) this.#took(out);
  }
}
