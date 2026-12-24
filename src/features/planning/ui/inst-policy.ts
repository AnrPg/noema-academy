/**
 * #/inst/teaching/plans/:planId/policy — what the pedagogy of a lesson plan makes the app do (docs/adr/064; phase 3
 * choice A "Close to built: 'Why this?' link"). The plan's choices (the template's locked and restricted axes, the
 * teacher's terms) go to pedagogy.preview_plan; each move comes as a card with a "Why this?" link, as in the learner's
 * session, whose lines come from pedagogy.explain_decision (the term chosen, the rule, its level of the seven); a choice of
 * the teacher that a default would have changed is shown as kept; a fold lists what each term makes the app do
 * (pedagogy.get_coverage).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type {
  PedagogyExplainDecisionOutput,
  PedagogyGetCoverageOutput,
  PedagogyPreviewPlanInput,
  PedagogyPreviewPlanOutput,
} from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { CatalogWords, planTerms, PlanScreen, type AxisId, type Plan, type Template } from './inst-plan-kit.ts';

type Preview = PedagogyPreviewPlanOutput;
type Move = Preview['moves'][number];
type Why = PedagogyExplainDecisionOutput;
type Coverage = PedagogyGetCoverageOutput;
type Choice = PedagogyPreviewPlanInput['choices'][number];

/** the seven levels of the selector, strongest first (ADR 064) */
export const LEVELS = ['law', 'accommodation', 'locked', 'assessment', 'restricted', 'policy', 'learner_preference'] as const;

/** The selector's input from a plan: the template's rules (unless a variant replaced them) and the teacher's terms. */
export function choicesOf(p: Plan, t: Template | undefined): Choice[] {
  const chosen = new Map<AxisId, string[]>();
  for (const { axis, term } of planTerms(p)) chosen.set(axis, [...(chosen.get(axis) ?? []), term]);
  const varied = new Set((p.pedagogy?.variants ?? []).map(v => v.axis));
  const out: Choice[] = [];
  for (const r of t?.rules ?? []) {
    if (varied.has(r.axis)) continue;
    const mine = chosen.get(r.axis) ?? [];
    out.push({ axis: r.axis, mode: r.mode, terms: [...r.terms], ...(r.mode === 'restricted' && mine.length ? { chosen: mine } : {}) });
    chosen.delete(r.axis);
  }
  for (const [axis, terms] of chosen) out.push({ axis, mode: 'open', terms: [], chosen: terms });
  return out;
}

export class TeachPolicy extends PlanScreen {
  static override properties = {
    ...PlanScreen.properties,
    plan: { state: true },
    preview: { state: true },
    coverage: { state: true },
    open: { state: true },
    failed: { state: true },
    drawn: { state: true },
  };
  declare plan: Plan | null;
  declare preview: Preview | null;
  declare coverage: Coverage | null;
  /** the "Why this?" lines open, by rule */
  declare open: ReadonlyMap<string, Why | 'loading' | 'failed'>;
  declare failed: unknown;
  declare drawn: number;
  #cat: CatalogWords | null = null;
  #choices: Choice[] = [];
  #for: InstContext | null = null;

  constructor() {
    super();
    this.plan = null;
    this.preview = null;
    this.coverage = null;
    this.open = new Map();
    this.failed = null;
    this.drawn = 0;
  }

  override willUpdate(): void {
    const c = this.ctx;
    if (!c || c === this.#for) return;
    this.#for = c;
    this.#cat = CatalogWords.of(c);
    void this.#load(c, this.#cat);
  }

  async #load(c: InstContext, cat: CatalogWords): Promise<void> {
    const tenantId = c.tenant.id;
    try {
      const plan = await c.ops.planGetLessonPlan({ tenantId, planId: c.params['planId'] ?? '' });
      const tid = plan.pedagogy?.template;
      const template = tid ? await cat.templates().then(() => cat.template(tid)) : undefined;
      this.#choices = choicesOf(plan, template);
      const [preview, coverage] = await Promise.all([
        c.ops.pedagogyPreviewPlan({ tenantId, plan: plan.id, choices: this.#choices }),
        c.ops.pedagogyGetCoverage({ tenantId }),
      ]);
      // the names of the terms, one axis at a time (the coverage names the axis of every term)
      const axes = new Set<string>([...coverage.terms.map(t => t.axis), ...preview.terms.map(t => t.axis)]);
      await Promise.all([...axes].map(a => cat.axis(a)));
      this.plan = plan;
      this.preview = preview;
      this.coverage = coverage;
      this.drawn++;
    } catch (e) {
      this.failed = e;
    }
  }

  #term(id: string): string {
    return this.#cat?.termName(id, this.i18n.locale()) ?? id;
  }

  /** why the selector left something out, in words (inst.pedagogy.reason.<code>; every REASON_CODES has its words) */
  #reason(code: string): string {
    const k = 'inst.pedagogy.reason.' + code;
    return this.i18n.has(k) ? this.t(k) : code.replace(/_/g, ' ');
  }

  /** a rule in words: its label when the app has one, else its code read as words */
  #rule(code: string): string {
    const k = 'inst.pedagogy.rule.' + code;
    return this.i18n.has(k) ? this.t(k) : code.replace(/_/g, ' ');
  }

  async #why(m: Move): Promise<void> {
    const c = this.ctx;
    const p = this.plan;
    if (!c || !p) return;
    if (this.open.has(m.rule)) {
      const next = new Map(this.open);
      next.delete(m.rule);
      this.open = next;
      return;
    }
    this.open = new Map(this.open).set(m.rule, 'loading');
    try {
      const why = await c.ops.pedagogyExplainDecision({ tenantId: c.tenant.id, plan: p.id, choices: this.#choices, term: m.term });
      this.open = new Map(this.open).set(m.rule, why);
    } catch {
      this.open = new Map(this.open).set(m.rule, 'failed');
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const p = this.plan;
    const v = this.preview;
    return html`<section class="ia-page ia-plan">
      ${
        this.failed
          ? this.readFailure(this.failed, 'inst.plan.notFound', () => {
              if (this.#cat) void this.#load(c, this.#cat);
            })
          : !p || !v
            ? html`<div class="ia-state" role="status">${this.t('inst.state.loading')}</div>`
            : this.#page(c, p, v)
      }
    </section>`;
  }

  #page(c: InstContext, p: Plan, v: Preview): TemplateResult {
    const kept = v.rejected.filter(r => r.teacher);
    return html`<div class="ia-head"><h1>${this.t('inst.plan.policy.title')}</h1></div>
      <p class="ia-muted">${p.title}</p>
      ${
        v.moves.length
          ? html`<ul class="ia-list lp-moves">
              ${v.moves.map(m => this.#move(m))}
            </ul>`
          : html`<div class="ia-card">
              <p>${this.t('inst.plan.policy.none')}</p>
              <a class="ia-btn" href=${c.href('teach.pedagogy', { planId: p.id })}
                >${icon('edit')}<span>${this.t('inst.plan.policy.choose')}</span></a
              >
            </div>`
      }
      ${kept.map(
        r =>
          html`<div class="ia-card lp-kept">
            <span class="ia-row">${icon('info')}<b>${this.t('inst.plan.policy.kept')}</b></span>
            <p class="ia-muted">
              ${this.t('inst.plan.policy.keptLine', {
                what: r.rule ? this.#rule(r.rule) : r.term ? this.#term(r.term) : '',
                why: this.#reason(r.code),
              })}
            </p>
          </div>`,
      )}
      ${v.labels.length ? html`<p class="ia-muted">${this.t('inst.plan.policy.labels', { terms: this.i18n.format.list(v.labels.map(t => this.#term(t))) })}</p>` : nothing}
      ${this.#coverage()}`;
  }

  #move(m: Move): TemplateResult {
    const why = this.open.get(m.rule);
    const id = 'lp-why-' + m.rule;
    return html`<li class="ia-card lp-move" data-rule=${m.rule}>
      <h2>${this.#rule(m.rule)}</h2>
      <p class="ia-muted">
        ${this.#term(m.term)}
        <button
          type="button"
          class="linkish lp-whybtn"
          aria-expanded=${String(why !== undefined)}
          aria-controls=${id}
          @click=${() => void this.#why(m)}
        >
          ${this.t('inst.plan.policy.why')}
        </button>
      </p>
      <div id=${id}>${why === undefined ? nothing : this.#lines(m, why)}</div>
    </li>`;
  }

  /** the lines of "Why this?": who chose the term, the rule, and its level of the seven (ⓘ lists them) */
  #lines(m: Move, why: Why | 'loading' | 'failed'): TemplateResult {
    if (why === 'loading') return html`<p class="ia-muted" role="status">${this.t('inst.state.loading')}</p>`;
    if (why === 'failed') return html`<p class="ia-err" role="alert">${this.t('inst.plan.policy.whyFailed')}</p>`;
    // asked about the term: who chose it, and the moves it asks for (this one among them)
    const mv = why.moves.find(x => x.rule === m.rule) ?? m;
    const n = LEVELS.indexOf(mv.level) + 1;
    const levels = LEVELS.map((l, i) => `${String(i + 1)} ${this.t('inst.pedagogy.level.' + l)}`).join(' · ');
    const terms = why.terms.filter(t => t.term === m.term);
    return html`<ul class="ia-list lp-why">
      ${terms.map(
        t =>
          html`<li>
            ${this.t(t.by === 'teacher' ? 'inst.plan.policy.youChose' : 'inst.plan.policy.appChose', { term: this.#term(t.term) })}
          </li>`,
      )}
      <li>${this.t('inst.plan.policy.ruleLine', { rule: this.#rule(m.rule) })}</li>
      <li>
        ${this.t('inst.plan.policy.levelLine', { level: this.t('inst.pedagogy.level.' + mv.level), n })} ${instTip(k => this.t(k), levels)}
      </li>
      ${why.rejected
        .filter(r => r.term === m.term || r.rule === m.rule)
        .map(
          r =>
            html`<li class="lp-why-out" data-code=${r.code}>
              ${this.t('inst.pedagogy.rejectedLine', {
                what: r.rule ? this.#rule(r.rule) : r.term ? this.#term(r.term) : '',
                why: this.#reason(r.code),
              })}
            </li>`,
        )}
    </ul>`;
  }

  #coverage(): TemplateResult | typeof nothing {
    const cov = this.coverage;
    if (!cov) return nothing;
    const shown = cov.terms.filter(t => t.standing !== 'label');
    return html`<details class="lp-cov">
      <summary>${icon('list')}<span>${this.t('inst.plan.policy.coverage')}</span></summary>
      <ul class="ia-list">
        ${shown.map(
          t =>
            html`<li class="ia-item">
              <span class="lp-split"
                ><b>${this.#term(t.term)}</b
                ><span class="ia-pill ${t.standing === 'executable' ? 'lp-ok' : t.standing === 'myth' ? 'lp-bad' : ''}"
                  >${this.t('inst.pedagogy.standing.' + t.standing)}</span
                ></span
              >
              ${t.rules?.length ? html`<span class="ia-muted">${t.rules.map(r => this.#rule(r)).join(' · ')}</span>` : nothing}
            </li>`,
        )}
      </ul>
      <p class="ia-muted">${this.t('inst.plan.policy.labelsCount', { n: cov.counts.label })}</p>
    </details>`;
  }
}
