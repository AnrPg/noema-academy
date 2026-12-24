/**
 * #/inst/teaching/plans/:planId/pedagogy — choosing a plan's pedagogy (docs/adr/060; phase 3 choice C "Three short
 * steps"): 1 Template — start from one of the catalogue's templates or «noema self-study» (found by name; the plan's own
 * first), or none; 2 Fixed — what the template locks and restricts, read only, with "Declare a variant" (the terms and
 * your reason, plan.declare_variant) where the plan must depart from it; 3 Yours — the terms on every other axis
 * (plan.set_pedagogy per axis: the required axes first, the rest folded; a restricted axis offers only its terms), with
 * what the class picture suggests (pedagogy.suggest_from_class_data: suggestions only, nothing is applied by itself).
 * The step numbers are buttons: any step opens at any time. A myth is never offered; the server refuses one with its reason.
 * Step 1 never changes the plan by itself (phase-3 review S3-10): picking another template shows what it would add and
 * take out, and only "Use this template" applies it (plan.apply_template); Next, Back and the step numbers only move,
 * and leaving step 1 forgets a template picked but not used.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { AXIS_IDS } from '../../../contracts/pedagogy.ts';
import type { PedagogySuggestFromClassDataOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, CatalogWords, nameIn, PlanScreen, type AxisId, type Plan, type Template, formText } from './inst-plan-kit.ts';

type Suggestion = PedagogySuggestFromClassDataOutput['suggestions'][number];
type Axis = NonNullable<Awaited<ReturnType<CatalogWords['axis']>>>;
const STEPS = ['template', 'fixed', 'yours'] as const;
/** templates shown before the person searches */
const FIRST = 6;

export class TeachPedagogy extends PlanScreen {
  static override properties = {
    ...PlanScreen.properties,
    plan: { state: true },
    step: { state: true },
    templates: { state: true },
    pick: { state: true },
    q: { state: true },
    axes: { state: true },
    suggestions: { state: true },
    variant: { state: true },
    dropped: { state: true },
    failed: { state: true },
  };
  declare plan: Plan | null;
  declare step: number;
  declare templates: readonly Template[];
  /** the template chosen in step 1 ('' none) */
  declare pick: string;
  declare q: string;
  declare axes: ReadonlyMap<string, Axis & { readonly selection: string }>;
  declare suggestions: readonly Suggestion[];
  /** the axis whose variant form is open */
  declare variant: string;
  declare dropped: readonly { axis: string; term: string }[];
  declare failed: unknown;
  #cat: CatalogWords | null = null;
  #for: InstContext | null = null;

  constructor() {
    super();
    this.plan = null;
    this.step = 0;
    this.templates = [];
    this.pick = '';
    this.q = '';
    this.axes = new Map();
    this.suggestions = [];
    this.variant = '';
    this.dropped = [];
    this.failed = null;
  }

  override willUpdate(): void {
    const c = this.ctx;
    if (!c || c === this.#for) return;
    this.#for = c;
    this.#cat = CatalogWords.of(c);
    void this.#load(c);
  }

  async #load(c: InstContext): Promise<void> {
    const cat = this.#cat;
    if (!cat) return;
    this.failed = null;
    try {
      const plan = await c.ops.planGetLessonPlan({ tenantId: c.tenant.id, planId: c.params['planId'] ?? '' });
      this.plan = plan;
      this.pick = plan.pedagogy?.template ?? '';
      this.templates = await cat.templates();
      // the axes and their terms (names, and which a lesson chooses), read together
      const axes = await Promise.all(
        AXIS_IDS.filter(a => a !== 'myth').map(a =>
          c.ops.pedagogyGetAxis({ axis: a }).then(
            r => [a, { name: r.axis.name, selection: r.axis.selection, terms: r.terms.map(t => ({ id: t.id, name: t.name })) }] as const,
            () => null,
          ),
        ),
      );
      this.axes = new Map(axes.filter((x): x is NonNullable<typeof x> => !!x));
      for (const a of AXIS_IDS) void cat.axis(a);
      if (plan.classId)
        this.suggestions = await c.ops
          .pedagogySuggestFromClassData({
            tenantId: c.tenant.id,
            classId: plan.classId,
            planId: plan.id,
            ...(plan.subject ? { subject: plan.subject } : {}),
          })
          .then(
            r => r.suggestions,
            () => [],
          );
    } catch (e) {
      this.failed = e;
    }
  }

  get #template(): Template | undefined {
    return this.templates.find(t => t.id === this.pick);
  }

  #name(n: { readonly en: string } | undefined, fallback = ''): string {
    return nameIn(n, this.i18n.locale(), fallback);
  }
  #termName(axis: string, id: string): string {
    const a = this.axes.get(axis);
    return this.#name(a?.terms.find(t => t.id === id)?.name, id);
  }

  async #apply(): Promise<boolean> {
    const c = this.ctx,
      p = this.plan;
    if (!c || !p) return false;
    if (!this.pick || this.pick === p.pedagogy?.template) return true;
    const input = { tenantId: c.tenant.id, planId: p.id, revision: p.revision, templateId: this.pick };
    const out = await this.command(
      'template',
      input,
      key => c.ops.planApplyTemplate(input, { idempotencyKey: key }),
      this.t('inst.plan.ped.applied'),
    );
    if (!out) return false;
    this.plan = out.plan;
    this.dropped = out.dropped;
    return true;
  }

  /** moves to a step; a template picked on step 1 but not used is forgotten (it changes nothing by itself) */
  #go(to: number): void {
    if (this.step === 0 && to !== 0) this.pick = this.plan?.pedagogy?.template ?? '';
    this.step = Math.max(0, Math.min(STEPS.length - 1, to));
  }

  /** a template other than the plan's is picked on step 1 */
  get #changing(): boolean {
    return !!this.plan && this.plan.status === 'draft' && !!this.pick && this.pick !== (this.plan.pedagogy?.template ?? '');
  }

  /** what using the picked template would do to the plan's terms: added (its locked terms) and taken out */
  #preview(p: Plan, t: Template): { readonly added: readonly string[]; readonly dropped: readonly string[] } {
    const added: string[] = [],
      dropped: string[] = [];
    for (const r of t.rules) {
      const had = p.pedagogy?.terms[r.axis] ?? [];
      if (r.mode === 'locked') {
        for (const x of r.terms) if (!had.includes(x)) added.push(this.#termName(r.axis, x));
        for (const x of had) if (!r.terms.includes(x)) dropped.push(this.#termName(r.axis, x));
      } else for (const x of had) if (!r.terms.includes(x)) dropped.push(this.#termName(r.axis, x));
    }
    return { added, dropped };
  }

  /** "Use this template": applies it, then moves on to what it fixes */
  async #use(): Promise<void> {
    if (await this.#apply()) this.step = 1;
  }

  async #set(axis: AxisId, terms: readonly string[]): Promise<void> {
    const c = this.ctx,
      p = this.plan;
    if (!c || !p) return;
    const input = { tenantId: c.tenant.id, planId: p.id, revision: p.revision, axis, terms: [...terms] };
    const out = await this.command(
      'set:' + axis,
      input,
      key => c.ops.planSetPedagogy(input, { idempotencyKey: key }),
      this.t('inst.plan.saved'),
    );
    if (out) this.plan = out;
  }

  async #declare(e: Event, axis: AxisId): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      p = this.plan;
    if (!c || !p) return;
    const f = new FormData(e.target as HTMLFormElement);
    const term = formText(f, 'term');
    const input = {
      tenantId: c.tenant.id,
      planId: p.id,
      revision: p.revision,
      axis,
      terms: term ? [term] : [],
      reason: formText(f, 'reason').trim(),
    };
    const out = await this.command(
      'variant',
      input,
      key => c.ops.planDeclareVariant(input, { idempotencyKey: key }),
      this.t('inst.plan.ped.declared'),
    );
    if (out) {
      this.plan = out;
      this.variant = '';
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const p = this.plan;
    return html`<section class="ia-page ia-plan lp-pedpage">
      ${
        this.failed
          ? this.readFailure(this.failed, 'inst.plan.notFound', () => void this.#load(c))
          : !p
            ? html`<div class="ia-state" role="status">${this.t('inst.state.loading')}</div>`
            : html`<div class="ia-head">
                  <h1>${this.t('inst.plan.ped.title')}</h1>
                  <a class="ia-btn lp-ghost" href=${c.href('teach.plan', { planId: p.id }, { tab: 'pedagogy' })}
                    >${icon('back')}<span>${p.title}</span></a
                  >
                </div>
                <ol class="lp-steps" aria-label=${this.t('inst.plan.ped.steps')}>
                  ${STEPS.map(
                    (s, i) =>
                      html`<li>
                        <button
                          type="button"
                          class="lp-step"
                          aria-current=${this.step === i ? 'step' : nothing}
                          @click=${() => {
                            this.#go(i);
                          }}
                        >
                          <b>${i + 1}</b><span>${this.t('inst.plan.ped.step.' + s)}</span>
                        </button>
                      </li>`,
                  )}
                </ol>
                ${p.status !== 'draft' ? html`<p class="lp-note">${this.t('inst.plan.ped.readOnly')}</p>` : nothing}
                <div class="lp-stepbody">${[this.#step1(), this.#step2(p), this.#step3(p)][this.step]}</div>
                ${this.errOf('template', 'variant')}
                <div class="ia-actions lp-stepnav">
                  ${
                    this.step > 0
                      ? btn(this.t('inst.plan.back'), 'prev', () => {
                          this.#go(this.step - 1);
                        })
                      : nothing
                  }
                  ${
                    this.step === 0 && this.#changing
                      ? btn(this.t('inst.plan.ped.use'), 'check', () => void this.#use(), {
                          main: true,
                          cls: 'lp-use',
                          disabled: !!this.busy,
                        })
                      : nothing
                  }
                  ${
                    this.step < STEPS.length - 1
                      ? btn(
                          this.t(this.step === 0 && this.#changing ? 'inst.plan.ped.skip' : 'inst.plan.next'),
                          'forward',
                          () => {
                            this.#go(this.step + 1);
                          },
                          { main: !(this.step === 0 && this.#changing), cls: 'lp-next', disabled: !!this.busy },
                        )
                      : html`<a class="ia-btn lp-main lp-done" href=${c.href('teach.plan', { planId: p.id }, { tab: 'check' })}
                          >${icon('check')}<span>${this.t('inst.plan.ped.done')}</span></a
                        >`
                  }
                </div>`
      }
    </section>`;
  }

  #step1(): TemplateResult {
    const q = this.q.trim().toLowerCase();
    const match = (t: Template): boolean => !q || Object.values(t.name).some(n => typeof n === 'string' && n.toLowerCase().includes(q));
    const own = this.templates.filter(t => t.id === this.pick);
    const rest = this.templates.filter(t => t.id !== this.pick && match(t));
    const shown = [...own, ...(q ? rest : rest.slice(0, FIRST))];
    const ro = this.plan?.status !== 'draft';
    return html`<h2>${this.t('inst.plan.ped.startFrom')}</h2>
      <label class="ia-field"
        ><span>${this.t('inst.plan.ped.find')}</span
        ><input
          type="search"
          name="q"
          autocomplete="off"
          .value=${this.q}
          @input=${(e: Event) => {
            this.q = (e.target as HTMLInputElement).value;
          }}
      /></label>
      <div class="ia-list lp-radios" role="radiogroup" aria-label=${this.t('inst.plan.ped.step.template')}>
        ${shown.map(
          t =>
            html`<label class="ia-item lp-radio"
              ><span class="ia-row"
                ><input
                  type="radio"
                  name="template"
                  value=${t.id}
                  ?checked=${t.id === this.pick}
                  ?disabled=${ro}
                  @change=${() => {
                    this.pick = t.id;
                  }}
                /><b>${this.#name(t.name, t.id)}</b></span
              ><span class="ia-muted"
                >${this.t('inst.plan.ped.family.' + t.family)} · ${this.t('inst.plan.ped.rules', { n: t.rules.length })}</span
              ></label
            >`,
        )}
        ${
          !this.plan?.pedagogy?.template
            ? html`<label class="ia-item lp-radio"
                ><span class="ia-row"
                  ><input
                    type="radio"
                    name="template"
                    value=""
                    ?checked=${!this.pick}
                    ?disabled=${ro}
                    @change=${() => {
                      this.pick = '';
                    }}
                  /><b>${this.t('inst.plan.ped.none')}</b></span
                ><span class="ia-muted">${this.t('inst.plan.ped.noneSub')}</span></label
              >`
            : nothing
        }
      </div>
      ${!q && rest.length > FIRST ? html`<p class="ia-muted">${this.t('inst.plan.ped.more', { n: rest.length - FIRST })}</p>` : nothing}
      ${this.#changing && this.plan && this.#template ? this.#previewCard(this.plan, this.#template) : nothing}`;
  }

  /** before a template is used: what it adds and takes out of the plan's terms */
  #previewCard(p: Plan, t: Template): TemplateResult {
    const { added, dropped } = this.#preview(p, t);
    const name = this.#name(t.name, t.id);
    return html`<div class="ia-card lp-preview" role="status">
      <p><b>${this.t(p.pedagogy?.template ? 'inst.plan.ped.useInstead' : 'inst.plan.ped.useAsk', { name })}</b></p>
      ${added.length ? html`<p>${this.t('inst.plan.ped.willAdd', { terms: added.join(', ') })}</p>` : nothing}
      ${dropped.length ? html`<p>${this.t('inst.plan.ped.willDrop', { terms: dropped.join(', ') })}</p>` : nothing}
      ${!added.length && !dropped.length ? html`<p class="ia-muted">${this.t('inst.plan.ped.willKeep')}</p>` : nothing}
      ${p.pedagogy?.variants.length ? html`<p class="ia-muted">${this.t('inst.plan.ped.willForget')}</p>` : nothing}
    </div>`;
  }

  #step2(p: Plan): TemplateResult {
    const t = this.#template;
    const ro = p.status !== 'draft';
    if (!t)
      return html`<h2>${this.t('inst.plan.ped.fixes')}</h2>
        <p class="ia-muted">${this.t('inst.plan.ped.nothingFixed')}</p>`;
    return html`<h2>${this.t('inst.plan.ped.fixesOf', { name: this.#name(t.name, t.id) })}</h2>
      ${
        this.dropped.length
          ? html`<p class="lp-note" role="status">
              ${this.t('inst.plan.ped.dropped', { terms: this.dropped.map(d => this.#termName(d.axis, d.term)).join(', ') })}
            </p>`
          : nothing
      }
      <ul class="ia-list lp-fixed">
        ${t.rules.map(r => {
          const variant = p.pedagogy?.variants.find(v => v.axis === r.axis);
          const axisName = this.#name(this.axes.get(r.axis)?.name, r.axis);
          return html`<li class="ia-card" data-axis=${r.axis}>
            <span class="lp-split"
              ><span class="ia-muted">${axisName}</span
              ><span class="ia-pill ${r.mode === 'locked' ? '' : 'lp-ai'}"
                >${r.mode === 'locked' ? icon('lock') : nothing}${this.t('inst.plan.ped.mode.' + r.mode, { n: r.terms.length })}</span
              ></span
            >
            <b>${r.terms.map(x => this.#termName(r.axis, x)).join(r.mode === 'locked' ? ', ' : ' · ')}</b>
            ${
              variant
                ? html`<span class="ia-muted"
                    >${this.t('inst.plan.ped.yourVariant', {
                      terms: variant.terms.map(x => this.#termName(r.axis, x)).join(', ') || this.t('inst.plan.ped.noTerm'),
                      reason: variant.reason,
                    })}</span
                  >`
                : nothing
            }
            ${
              ro
                ? nothing
                : this.variant === r.axis
                  ? this.#variantForm(r.axis)
                  : html`<div class="ia-actions">
                      ${btn(this.t('inst.plan.ped.variant'), 'edit', () => (this.variant = r.axis), { cls: 'lp-sm lp-ghost', expanded: false })}
                    </div>`
            }
          </li>`;
        })}
      </ul>
      <p class="ia-muted">${this.t('inst.plan.ped.openRest', { n: 19 - t.rules.length })}</p>`;
  }

  #variantForm(axis: AxisId): TemplateResult {
    const a = this.axes.get(axis);
    return html`<form
      class="lp-fields lp-variant"
      aria-label=${this.t('inst.plan.ped.variant')}
      @submit=${(e: Event) => void this.#declare(e, axis)}
    >
      <label class="ia-field"
        ><span>${this.t('inst.plan.ped.variantTerm')}</span
        ><select name="term">
          <option value="">${this.t('inst.plan.ped.noTerm')}</option>
          ${(a?.terms ?? []).map(t => html`<option value=${t.id}>${this.#name(t.name, t.id)}</option>`)}
        </select></label
      >
      <label class="ia-field"
        ><span>${this.t('inst.plan.ped.reason')}</span><input name="reason" required maxlength="500" autocomplete="off"
      /></label>
      <div class="ia-actions">
        <button type="submit" class="ia-btn lp-main" ?disabled=${!!this.busy}><span>${this.t('inst.plan.ped.declare')}</span></button>
        ${btn(this.t('inst.plan.cancel'), null, () => (this.variant = ''), { cls: 'lp-ghost' })}
      </div>
    </form>`;
  }

  #step3(p: Plan): TemplateResult {
    const t = this.#template;
    const locked = new Set(
      (t?.rules ?? []).filter(r => r.mode === 'locked' && !p.pedagogy?.variants.some(v => v.axis === r.axis)).map(r => r.axis),
    );
    const open = AXIS_IDS.filter(a => a !== 'myth' && !locked.has(a) && this.axes.get(a)?.selection !== 'never');
    const req = open.filter(a => this.axes.get(a)?.selection === 'required');
    const more = open.filter(a => !req.includes(a));
    const sugg = this.suggestions.filter(s => !s.chosen && !(p.pedagogy?.terms[s.axis] ?? []).includes(s.term));
    return html`<h2>${this.t('inst.plan.ped.yours')}</h2>
      ${
        sugg.length
          ? html`<div class="ia-card lp-suggest">
              <b>${this.t('inst.plan.ped.suggested')}</b>
              <ul class="ia-list">
                ${sugg.map(
                  s =>
                    html`<li class="lp-split">
                      <span
                        ><b>${this.#termName(s.axis, s.term)}</b><br /><span class="ia-muted"
                          >${this.t(s.key, s.params as Record<string, string | number>)}</span
                        ></span
                      >
                      ${
                        p.status === 'draft'
                          ? btn(
                              this.t('inst.plan.add'),
                              'plus',
                              () => void this.#set(s.axis, [...(p.pedagogy?.terms[s.axis] ?? []), s.term]),
                              {
                                cls: 'lp-sm',
                              },
                            )
                          : nothing
                      }
                    </li>`,
                )}
              </ul>
            </div>`
          : nothing
      }
      <ul class="ia-list lp-axes">
        ${req.map(a => this.#axisRow(p, a))}
      </ul>
      ${
        more.length
          ? html`<details class="lp-moreaxes">
              <summary>${icon('list')}${this.t('inst.plan.ped.otherAxes', { n: more.length })}</summary>
              <ul class="ia-list">
                ${more.map(a => this.#axisRow(p, a))}
              </ul>
            </details>`
          : nothing
      }`;
  }

  #axisRow(p: Plan, axis: AxisId): TemplateResult {
    const a = this.axes.get(axis);
    const rule = this.#template?.rules.find(r => r.axis === axis);
    const restricted = rule?.mode === 'restricted' && !p.pedagogy?.variants.some(v => v.axis === axis) ? new Set(rule.terms) : null;
    const chosen = p.pedagogy?.terms[axis] ?? [];
    const offer = (a?.terms ?? []).filter(t => !chosen.includes(t.id) && (!restricted || restricted.has(t.id)));
    const id = 'lp-ax-' + axis;
    const ro = p.status !== 'draft';
    return html`<li class="ia-card lp-axis" data-axis=${axis}>
      <span class="lp-split"
        ><label class="ia-muted" for=${id}>${this.#name(a?.name, axis)}</label>${
          restricted ? html`<span class="ia-pill lp-ai">${this.t('inst.plan.ped.mode.restricted', { n: restricted.size })}</span>` : nothing
        }</span
      >
      <span class="ia-row"
        >${chosen.map(
          x =>
            html`<span class="ia-pill lp-chip"
              >${this.#termName(axis, x)}${
                ro
                  ? nothing
                  : html`<button
                      type="button"
                      class="lp-x"
                      aria-label=${this.t('inst.plan.ped.remove', { term: this.#termName(axis, x) })}
                      @click=${() =>
                        void this.#set(
                          axis,
                          chosen.filter(y => y !== x),
                        )}
                    >
                      ${icon('close')}
                    </button>`
              }</span
            >`,
        )}</span
      >
      ${
        ro || !offer.length
          ? nothing
          : html`<select
              id=${id}
              @change=${(e: Event) => {
                const v = (e.target as HTMLSelectElement).value;
                if (v) void this.#set(axis, [...chosen, v]);
              }}
            >
              <option value="">${this.t('inst.plan.ped.addTerm')}</option>
              ${offer.map(t => html`<option value=${t.id}>${this.#name(t.name, t.id)}</option>`)}
            </select>`
      }
      ${this.errOf('set:' + axis)}
    </li>`;
  }
}
