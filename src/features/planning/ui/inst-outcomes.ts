/**
 * #/inst/teaching/outcomes — learning outcomes and framework coverage (docs/adr/060; phase 3 choice B "Framework
 * first"): a framework the tenant imported (plan.list_frameworks; ?framework= picks one, "All outcomes" shows the
 * tenant's own too), how many of its standards are covered, then each standard with Covered or Not yet
 * (plan.get_outcome_coverage: a published plan or a mapped exercise serves it). An uncovered standard offers its fixes:
 * map an exercise that serves it (plan.map_outcome) or add it to a draft plan (plan.update_lesson_plan; it counts once that
 * plan is published). Managers import a framework from a file (plan.import_framework): a CASE 1.1 package (CFDocument,
 * CFItems) or the app's own { name, version, outcomes: [{ code, text }] }.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type {
  PlanGetOutcomeCoverageOutput,
  PlanListFrameworksOutput,
  PlanListLessonPlansOutput,
} from '../../../contracts/generated/ops-sdk.ts';
import { MAX_FRAMEWORK_OUTCOMES, OUTCOME_CODE_PATTERN } from '../../../contracts/planning.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, PlanScreen, formText } from './inst-plan-kit.ts';

type Framework = PlanListFrameworksOutput['frameworks'][number];
type Row = PlanGetOutcomeCoverageOutput['outcomes'][number];
type DraftPlan = PlanListLessonPlansOutput['plans'][number];
interface Parsed {
  readonly name: string;
  readonly version: string;
  readonly source?: string;
  readonly outcomes: readonly { code: string; text: string }[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
/** a framework file → its name, version and outcomes, or null when it is neither shape */
export function parseFramework(json: unknown): Parsed | null {
  if (typeof json !== 'object' || json === null) return null;
  const o = json as Record<string, unknown>;
  const code = new RegExp(OUTCOME_CODE_PATTERN);
  const clean = (rows: readonly { code: string; text: string }[]) =>
    rows.filter(r => code.test(r.code) && r.text).slice(0, MAX_FRAMEWORK_OUTCOMES);
  // CASE 1.1: { CFDocument: { title, version?, uri? }, CFItems: [{ humanCodingScheme, fullStatement }] }
  if (typeof o['CFDocument'] === 'object' && Array.isArray(o['CFItems'])) {
    const d = o['CFDocument'] as Record<string, unknown>;
    const items = (o['CFItems'] as unknown[]).map(x => {
      const i = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
      return { code: str(i['humanCodingScheme']), text: str(i['fullStatement']) };
    });
    const name = str(d['title']);
    const version = (str(d['version']) || str(d['lastChangeDateTime']).slice(0, 10) || '1').replace(/[^A-Za-z0-9_.-]/g, '-');
    const out = clean(items);
    return name && out.length ? { name, version, ...(str(d['uri']) ? { source: str(d['uri']) } : {}), outcomes: out } : null;
  }
  if (typeof o['name'] === 'string' && Array.isArray(o['outcomes'])) {
    const out = clean(
      (o['outcomes'] as unknown[]).map(x => {
        const i = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
        return { code: str(i['code']), text: str(i['text']) };
      }),
    );
    const version = str(o['version']) || '1';
    return out.length ? { name: str(o['name']), version, outcomes: out } : null;
  }
  return null;
}

async function load(ctx: InstContext, framework: string | null) {
  const tenantId = ctx.tenant.id;
  const frameworks = await ctx.ops.planListFrameworks({ tenantId }).then(r => r.frameworks);
  const fw = framework === null ? (frameworks[0]?.id ?? '') : framework;
  const [coverage, drafts] = await Promise.all([
    ctx.ops.planGetOutcomeCoverage({ tenantId, ...(fw ? { frameworkId: fw } : {}) }),
    ctx.ops.planListLessonPlans({ tenantId, status: 'draft', limit: 200 }).then(
      r => r.plans,
      () => [] as DraftPlan[],
    ),
  ]);
  return { frameworks, fw, coverage, drafts };
}

export class TeachOutcomes extends PlanScreen {
  static override properties = {
    ...PlanScreen.properties,
    data: { state: true },
    open: { state: true },
    importing: { state: true },
    failed: { state: true },
  };
  declare data: Awaited<ReturnType<typeof load>> | null;
  /** the standard whose fixes are open ('' none) */
  declare open: string;
  declare importing: boolean;
  declare failed: unknown;
  #for: InstContext | null = null;

  constructor() {
    super();
    this.data = null;
    this.open = '';
    this.importing = false;
    this.failed = null;
  }

  override willUpdate(): void {
    const c = this.ctx;
    if (!c || c === this.#for) return;
    this.#for = c;
    void this.#load(c.query['framework'] ?? null);
  }

  /** the button that opened an outcome's fixes is gone: focus goes to the first field of the fixes, not back to the page */
  override updated(changed: Map<PropertyKey, unknown>): void {
    super.updated(changed);
    if (changed.has('open') && this.open) this.querySelector<HTMLInputElement>('.lp-mapform input')?.focus();
  }

  async #load(fw: string | null): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    this.failed = null;
    try {
      this.data = await load(c, fw);
    } catch (e) {
      this.failed = e;
    }
  }

  async #map(e: Event, row: Row): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = new FormData(e.target as HTMLFormElement);
    const input = {
      tenantId: c.tenant.id,
      outcomeId: row.outcome,
      subject: formText(f, 'subject').trim(),
      item: formText(f, 'item').trim(),
    };
    if (await this.command('map', input, key => c.ops.planMapOutcome(input, { idempotencyKey: key }), this.t('inst.plan.cov.mapped'))) {
      this.open = '';
      await this.#load(this.data?.fw ?? null);
    }
  }

  async #addTo(e: Event, row: Row, drafts: readonly DraftPlan[]): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    const id = formText(new FormData(e.target as HTMLFormElement), 'plan');
    const p = drafts.find(x => x.id === id);
    if (!c || !p) return;
    const input = { tenantId: c.tenant.id, planId: p.id, revision: p.revision, outcomes: [...new Set([...p.outcomes, row.outcome])] };
    if (
      await this.command('add', input, key => c.ops.planUpdateLessonPlan(input, { idempotencyKey: key }), this.t('inst.plan.cov.added'))
    ) {
      this.open = '';
      await this.#load(this.data?.fw ?? null);
    }
  }

  async #import(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    const file = (new FormData(e.target as HTMLFormElement).get('file') as File | null) ?? null;
    if (!c || !file) return;
    let parsed: Parsed | null = null;
    try {
      parsed = parseFramework(JSON.parse(await file.text()));
    } catch {
      parsed = null;
    }
    if (!parsed) {
      this.fail('import', this.t('inst.plan.cov.badFile'));
      return;
    }
    const input = {
      tenantId: c.tenant.id,
      name: parsed.name.slice(0, 120),
      version: parsed.version.slice(0, 32),
      ...(parsed.source ? { source: parsed.source.slice(0, 500) } : {}),
      outcomes: parsed.outcomes.map(o => ({ code: o.code, text: o.text.slice(0, 1000) })),
    };
    const out = await this.command('import', input, key => c.ops.planImportFramework(input, { idempotencyKey: key }));
    if (!out) return;
    c.toast(
      this.t(out.status === 'created' ? 'inst.plan.cov.imported' : 'inst.plan.cov.unchanged', {
        name: out.framework.name,
        n: out.outcomes,
      }),
    );
    this.importing = false;
    await this.#load(out.framework.id);
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const d = this.data;
    const managers = c.can('owner', 'admin');
    return html`<section class="ia-page ia-plan">
      ${
        this.failed
          ? this.readFailure(this.failed, 'inst.plan.cov.notFound', () => void this.#load(c.query['framework'] ?? null))
          : !d
            ? html`<div class="ia-state" role="status">${this.t('inst.state.loading')}</div>`
            : html`<div class="ia-head">
                  <h1>${d.frameworks.find(f => f.id === d.fw)?.name ?? this.t('inst.plan.cov.all')}</h1>
                  ${
                    managers
                      ? btn(this.t('inst.plan.cov.import'), 'download', () => (this.importing = !this.importing), {
                          expanded: this.importing,
                          controls: 'lp-import',
                          cls: 'lp-importbtn',
                        })
                      : nothing
                  }
                </div>
                ${this.importing ? this.#importForm() : nothing} ${this.#picker(d.frameworks, d.fw)} ${this.#list(d.coverage, d.drafts)}`
      }
    </section>`;
  }

  #importForm(): TemplateResult {
    return html`<form
      id="lp-import"
      class="ia-card"
      aria-label=${this.t('inst.plan.cov.import')}
      @submit=${(e: Event) => void this.#import(e)}
    >
      <label class="ia-field"
        ><span>${this.t('inst.plan.cov.file')} ${instTip(k => this.t(k), this.t('inst.plan.cov.fileTip'))}</span
        ><input type="file" name="file" accept=".json,application/json" required
      /></label>
      ${this.errOf('import')}
      <div class="ia-actions">
        <button type="submit" class="ia-btn lp-main" ?disabled=${!!this.busy}>
          ${icon('download')}<span>${this.t('inst.plan.cov.importGo')}</span>
        </button>
      </div>
    </form>`;
  }

  #picker(frameworks: readonly Framework[], fw: string): TemplateResult | typeof nothing {
    if (!frameworks.length) return html`<p class="ia-muted">${this.t('inst.plan.cov.noFramework')}</p>`;
    return html`<label class="ia-field lp-fwpick"
      ><span>${this.t('inst.plan.cov.framework')}</span
      ><select
        @change=${(e: Event) => {
          this.open = '';
          void this.#load((e.target as HTMLSelectElement).value);
        }}
      >
        ${frameworks.map(f => html`<option value=${f.id} ?selected=${f.id === fw}>${f.name} · ${f.version}</option>`)}
        <option value="" ?selected=${!fw}>${this.t('inst.plan.cov.all')}</option>
      </select></label
    >`;
  }

  #list(cov: PlanGetOutcomeCoverageOutput, drafts: readonly DraftPlan[]): TemplateResult {
    const total = cov.covered + cov.uncovered;
    if (!total) return html`<p class="ia-state">${this.t('inst.plan.cov.empty')}</p>`;
    // coverage is counted over the plans the reader may read (ADR 060, round 3 S3R3-09): a teacher's is their classes',
    // a manager's the whole school's, so a teacher is told whose plans it counts
    const reader = this.ctx?.can('owner', 'admin') ? nothing : html`<span class="lp-covwhose">${this.t('inst.plan.cov.yourPlans')}</span>`;
    return html`<p class="ia-muted lp-covsum">
        ${this.t('inst.plan.cov.sum', { n: cov.covered, total })} ${instTip(k => this.t(k), this.t('inst.plan.cov.tip'))} ${reader}
      </p>
      <ul class="ia-list lp-standards">
        ${cov.outcomes.map(
          r =>
            html`<li class="ia-item" data-outcome=${r.outcome} data-covered=${String(r.covered)}>
              <span class="lp-split"
                ><b>${r.code ?? this.t('inst.plan.cov.own')}</b
                ><span class="ia-pill ${r.covered ? 'lp-ok' : ''}"
                  >${this.t(r.covered ? 'inst.plan.cov.covered' : 'inst.plan.cov.notYet')}</span
                ></span
              >
              <span class="ia-muted">${r.text}</span>
              ${
                r.covered
                  ? html`<span class="ia-muted">${this.t('inst.plan.cov.by', { plans: r.published, items: r.items })}</span>`
                  : r.drafts
                    ? html`<span class="ia-muted">${this.t('inst.plan.cov.inDrafts', { n: r.drafts })}</span>`
                    : nothing
              }
              ${
                r.covered
                  ? nothing
                  : this.open === r.outcome
                    ? this.#fixes(r, drafts)
                    : html`<div class="ia-actions">
                        ${btn(this.t('inst.plan.cov.mapOne'), 'link', () => (this.open = r.outcome), { cls: 'lp-sm lp-ghost lp-mapbtn', expanded: false })}
                      </div>`
              }
            </li>`,
        )}
      </ul>
      ${cov.cut ? html`<p class="ia-muted">${this.t('inst.plan.cov.cut')}</p>` : nothing}`;
  }

  #fixes(r: Row, drafts: readonly DraftPlan[]): TemplateResult {
    const open = drafts.filter(p => !p.outcomes.includes(r.outcome));
    return html`<form
        class="lp-fields lp-mapform"
        aria-label=${this.t('inst.plan.cov.mapItem')}
        @submit=${(e: Event) => void this.#map(e, r)}
      >
        <label class="ia-field"
          ><span>${this.t('inst.plan.item.subject')}</span><input name="subject" required maxlength="120" autocomplete="off"
        /></label>
        <label class="ia-field"
          ><span>${this.t('inst.plan.item.item')}</span><input name="item" required maxlength="120" autocomplete="off"
        /></label>
        <div class="ia-actions">
          <button type="submit" class="ia-btn lp-main" ?disabled=${!!this.busy}>
            ${icon('link')}<span>${this.t('inst.plan.cov.mapItem')}</span>
          </button>
        </div>
      </form>
      ${this.errOf('map')}
      ${
        open.length
          ? html`<form
              class="lp-fields lp-addform"
              aria-label=${this.t('inst.plan.cov.addTo')}
              @submit=${(e: Event) => void this.#addTo(e, r, open)}
            >
              <label class="ia-field"
                ><span>${this.t('inst.plan.cov.addTo')}</span
                ><select name="plan" required>
                  ${open.map(p => html`<option value=${p.id}>${p.title}</option>`)}
                </select></label
              >
              <div class="ia-actions">
                <button type="submit" class="ia-btn" ?disabled=${!!this.busy}>
                  ${icon('plus')}<span>${this.t('inst.plan.add')}</span>
                </button>
              </div>
            </form>`
          : nothing
      }
      ${this.errOf('add')}
      <div class="ia-actions">${btn(this.t('inst.plan.cancel'), null, () => (this.open = ''), { cls: 'lp-ghost lp-sm' })}</div>`;
  }
}
