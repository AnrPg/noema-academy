/**
 * What the lesson-planning screens share (docs/adr/060, 061, 064; docs/adr/054 §Teaching): the base PlanScreen (the
 * area's commands — one idempotency key per action while the person retries it — and the action's error beside it), the
 * area's own sheet (every rule under .ia-plan), the plan's status pill, and the catalogue's words a plan names (axes,
 * terms, dimensions and their values: pedagogy.get_axis / get_term, read once per release and kept while the page lives).
 * Words only through the catalogs i18n/inst-plan and i18n/inst-pedagogy; a catalogue name in the interface language when
 * the catalogue has it, else English.
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import type { PlanGetLessonPlanOutput, PlanListTemplatesOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, InstCommand, InstScreen } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';

export type Plan = PlanGetLessonPlanOutput;
export type Template = PlanListTemplatesOutput['templates'][number];
export type Phase = Plan['phases'][number];
export type PlanItem = NonNullable<Phase['items']>[number];
export type AxisId = Plan['pedagogy'] extends infer P ? (P extends { terms: infer T } ? keyof T & string : never) : never;

/** a plan's kind for the list's pill and filter */
export type PlanKind = 'draft' | 'ai' | 'published';
export const kindOf = (p: Pick<Plan, 'status' | 'aiDrafted'>): PlanKind =>
  p.status === 'published' ? 'published' : p.aiDrafted ? 'ai' : 'draft';

/**
 * The person's own plans, chosen by the server (plan.list_lesson_plans `mine`, round 3 S2-3-05), page after page up to
 * `cap`: never filtered on the device from a page of everybody's plans, where older own plans fell out of the window.
 */
export async function minePlans(
  ctx: Pick<InstContext, 'ops' | 'tenant'>,
  q: { readonly status?: 'draft' | 'published'; readonly archived?: boolean },
  cap = 1000,
): Promise<Plan[]> {
  const out: Plan[] = [];
  let cursor: string | undefined;
  do {
    const r = await ctx.ops.planListLessonPlans({ tenantId: ctx.tenant.id, mine: true, ...q, limit: 200, ...(cursor ? { cursor } : {}) });
    out.push(...r.plans);
    cursor = r.next;
  } while (cursor && out.length < cap);
  return out;
}

/**
 * The title of a copy in the person's language (“Fractions 2 (copy)”), at most `max` characters: the source's title is
 * cut, with an ellipsis, until the whole fits (phase-3 review S3-05).
 */
export const copyTitle = (make: (title: string) => string, title: string, max: number): string => {
  const whole = make(title);
  if (whole.length <= max) return whole;
  const room = max - (make('').length + 1);
  return make(title.slice(0, Math.max(1, room)).trimEnd() + '…').slice(0, max);
};

/** a name in several languages (the catalogue's) in the interface language, else English */
export type Names = Readonly<Record<string, string | undefined>> & { readonly en: string };
export const nameIn = (n: Names | undefined, locale: string, fallback = ''): string => {
  if (!n) return fallback;
  const lang = locale.split('-')[0] ?? 'en';
  return n[lang] ?? n.en;
};

interface TermWords {
  readonly name: Names;
  readonly axis: string;
  readonly dims: ReadonlyMap<string, { readonly name: Names; readonly values: ReadonlyMap<string, Names> }>;
  readonly needs: readonly { readonly dimension: string; readonly required: boolean }[];
}

/**
 * The catalogue's words for the screens: terms (with the dimensions they need and those dimensions' values) and axes
 * (with their terms), read on demand from the server, each at most once per page.
 */
const SHARED = new WeakMap<InstContext['ops'], CatalogWords>();

export class CatalogWords {
  #terms = new Map<string, Promise<TermWords | null>>();
  #axes = new Map<string, Promise<{ readonly name: Names; readonly terms: readonly { id: string; name: Names }[] } | null>>();
  #done = new Map<string, TermWords | null>();
  #axisDone = new Map<string, { readonly name: Names; readonly terms: readonly { id: string; name: Names }[] } | null>();
  #templates: Promise<readonly Template[]> | null = null;
  #tplDone: readonly Template[] = [];
  readonly #ops: InstContext['ops'];
  private constructor(ops: InstContext['ops']) {
    this.#ops = ops;
  }
  /** the catalogue's words for this client: a release never changes, so the screens share what was read (a failed read is tried again) */
  static of(ctx: Pick<InstContext, 'ops'>): CatalogWords {
    let w = SHARED.get(ctx.ops);
    if (!w) SHARED.set(ctx.ops, (w = new CatalogWords(ctx.ops)));
    return w;
  }
  /** the templates a plan may follow (plan.list_templates), read once */
  templates(): Promise<readonly Template[]> {
    this.#templates ??= this.#ops.planListTemplates({}).then(
      r => (this.#tplDone = r.templates),
      () => {
        this.#templates = null;
        return [];
      },
    );
    return this.#templates;
  }
  template(id: string): Template | undefined {
    return this.#tplDone.find(t => t.id === id);
  }
  templateName(id: string, locale: string): string {
    return nameIn(this.template(id)?.name, locale, id);
  }
  term(id: string): Promise<TermWords | null> {
    let p = this.#terms.get(id);
    if (!p) {
      p = this.#ops.pedagogyGetTerm({ term: id }).then(
        r => {
          const dims = new Map(
            r.dimensions.map(d => [d.id, { name: d.name, values: new Map(d.values.map(v => [v.id, v.name as Names])) }]),
          );
          const w: TermWords = {
            name: r.term.name,
            axis: r.term.axis,
            dims,
            needs: r.term.itemDimensions.map(x => ({ dimension: x.dimension, required: x.required })),
          };
          this.#done.set(id, w);
          return w;
        },
        () => {
          this.#terms.delete(id);
          return null;
        },
      );
      this.#terms.set(id, p);
    }
    return p;
  }
  axis(id: string): Promise<{ readonly name: Names; readonly terms: readonly { id: string; name: Names }[] } | null> {
    let p = this.#axes.get(id);
    if (!p) {
      p = this.#ops.pedagogyGetAxis({ axis: id as AxisId }).then(
        r => {
          const a = { name: r.axis.name as Names, terms: r.terms.map(t => ({ id: t.id, name: t.name })) };
          this.#axisDone.set(id, a);
          for (const t of r.terms) if (!this.#done.has(t.id)) this.#done.set(t.id, { name: t.name, axis: id, dims: new Map(), needs: [] });
          return a;
        },
        () => {
          this.#axes.delete(id);
          return null;
        },
      );
      this.#axes.set(id, p);
    }
    return p;
  }
  /** the words already read (synchronous, for drawing): a term's name, an axis's name, a dimension's or a value's */
  termName(id: string, locale: string): string {
    return nameIn(this.#done.get(id)?.name, locale, id);
  }
  axisName(id: string, locale: string): string {
    return nameIn(this.#axisDone.get(id)?.name, locale, id);
  }
  dimName(term: string, dim: string, locale: string): string {
    return nameIn(this.#done.get(term)?.dims.get(dim)?.name, locale, dim);
  }
  valueName(term: string, dim: string, value: string, locale: string): string {
    return nameIn(this.#done.get(term)?.dims.get(dim)?.values.get(value), locale, value);
  }
  /** the dimensions a term needs and their values (after term() answered) */
  dims(term: string): TermWords['dims'] {
    return this.#done.get(term)?.dims ?? new Map();
  }
}

/** an exercise of a plan (or of a prediction): its subject, its id and, when the plan gives it, its name */
export interface Exercise {
  readonly subject: string;
  readonly item: string;
  readonly title?: string | undefined;
}
export const exerciseKey = (x: Pick<Exercise, 'subject' | 'item'>): string => `${x.subject}\u0000${x.item}`;

/**
 * The names of the exercises the screens know: the server knows exercises by id only (the packs live on the devices), so a
 * name is the one a lesson plan gives it (this plan's, then the other plans the person reads). An exercise without one is
 * shown by its id.
 */
export class ExerciseNames {
  readonly #names = new Map<string, string>();
  /** the names the plans give their exercises (the first plan given wins: pass this plan first) */
  add(plans: readonly Pick<Plan, 'phases'>[]): this {
    for (const p of plans)
      for (const ph of p.phases)
        for (const it of ph.items ?? []) {
          const k = exerciseKey(it);
          if (it.title && !this.#names.has(k)) this.#names.set(k, it.title);
        }
    return this;
  }
  /** its name, else its id */
  name(x: Exercise): string {
    return x.title ?? this.#names.get(exerciseKey(x)) ?? x.item;
  }
  /** has it a name (so its id is shown small beside it)? */
  named(x: Exercise): boolean {
    return !!(x.title ?? this.#names.get(exerciseKey(x)));
  }
  /** its name with its id in small letters beside it when it has one, else its id with its subject */
  label(x: Exercise): TemplateResult {
    return this.named(x)
      ? html`<b>${this.name(x)}</b> <span class="ia-muted lp-id">${x.item}</span>`
      : html`<b>${x.item}</b> <span class="ia-muted lp-id">${x.subject}</span>`;
  }
  /** in plain text (a select's option, a button's words) */
  text(x: Exercise): string {
    return this.named(x) ? `${this.name(x)} (${x.item})` : `${x.item} · ${x.subject}`;
  }
}

/**
 * The draft review was done on this device for this plan (docs/adr/061, phase-3 review S3-01): Claude's draft is
 * approved by publishing it only after the person decided its parts beside their plan. Kept per person, tenant and plan,
 * with the revision the review left (round 3 S3R3-11): a draft changed since by anyone else (a manager, another device,
 * an agent) is reviewed again; the person's own changes on this page carry the mark to the revision they made.
 */
const reviewedKey = (ctx: Pick<InstContext, 'tenant' | 'person'>, planId: string): string =>
  `noema.inst.plan.reviewed:${ctx.person}:${ctx.tenant.id}:${planId}`;
const storage = (): Storage | null => {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
};
export const draftReviewed = (ctx: Pick<InstContext, 'tenant' | 'person'>, plan: Pick<Plan, 'id' | 'revision'>): boolean =>
  storage()?.getItem(reviewedKey(ctx, plan.id)) === String(plan.revision);
/** → false when the device could not keep it (storage full or off: the review is asked again) */
export const markDraftReviewed = (ctx: Pick<InstContext, 'tenant' | 'person'>, plan: Pick<Plan, 'id' | 'revision'>): boolean => {
  try {
    storage()?.setItem(reviewedKey(ctx, plan.id), String(plan.revision));
    return true;
  } catch {
    return false;
  }
};
/** the person's own change of a reviewed draft (`from` → the plan now): the review still holds */
export const carryDraftReviewed = (
  ctx: Pick<InstContext, 'tenant' | 'person'>,
  from: Pick<Plan, 'id' | 'revision'>,
  to: Pick<Plan, 'id' | 'revision'>,
): void => {
  if (from.id === to.id && to.revision > from.revision && draftReviewed(ctx, from)) markDraftReviewed(ctx, to);
};

/** the unsaved phases of a plan, kept for the tab while the person is elsewhere in the app (the editor's) */
export const editKey = (c: Pick<InstContext, 'tenant' | 'person'>, planId: string): string =>
  `noema.inst.plan.edit:${c.person}:${c.tenant.id}:${planId}`;
export const session = (): Storage | null => {
  try {
    return globalThis.sessionStorage;
  } catch {
    return null;
  }
};
/** the editor keeps unsaved phases of this plan (the draft review says so before its Save: S3R3-02) */
export const hasUnsavedPhases = (c: Pick<InstContext, 'tenant' | 'person'>, planId: string): boolean => {
  try {
    return !!session()?.getItem(editKey(c, planId));
  } catch {
    return false;
  }
};

/** a field of a form as text ('' for none or a file) */
export const formText = (f: FormData, name: string): string => {
  const v = f.get(name);
  return typeof v === 'string' ? v : '';
};

/** every term a plan chose, with its axis */
export const planTerms = (p: Pick<Plan, 'pedagogy'>): readonly { readonly axis: AxisId; readonly term: string }[] =>
  Object.entries(p.pedagogy?.terms ?? {}).flatMap(([axis, ts]) => ts.map(term => ({ axis: axis as AxisId, term })));

/** every item of a plan's phases, with the phase it is in */
export const planItems = (p: Pick<Plan, 'phases'>): readonly { readonly phase: number; readonly item: PlanItem }[] =>
  p.phases.flatMap((ph, phase) => (ph.items ?? []).map(item => ({ phase, item })));

/** the phases as plan.update_lesson_plan takes them (only the fields it knows, nothing empty) */
export const phasesInput = (phases: readonly Phase[]): Phase[] =>
  phases.map(ph => ({
    title: ph.title,
    minutes: ph.minutes,
    ...(ph.text ? { text: ph.text } : {}),
    ...(ph.outcomes?.length ? { outcomes: [...ph.outcomes] } : {}),
    ...(ph.items?.length
      ? {
          items: ph.items.map(i => ({
            subject: i.subject,
            item: i.item,
            ...(i.title ? { title: i.title } : {}),
            dims: i.dims.map(d => ({ ...d, values: [...d.values] })),
          })),
        }
      : {}),
  }));

/** a button with a line icon and its words (one row when they fit; the sheet wraps them) */
export const btn = (
  label: string,
  ic: IconName | null,
  run: () => void,
  o: {
    readonly main?: boolean;
    readonly disabled?: boolean;
    readonly cls?: string;
    readonly expanded?: boolean;
    readonly controls?: string;
  } = {},
): TemplateResult =>
  html`<button
    type="button"
    class="ia-btn ${o.main ? 'lp-main' : ''} ${o.cls ?? ''}"
    ?disabled=${!!o.disabled}
    aria-expanded=${o.expanded === undefined ? nothing : String(o.expanded)}
    aria-controls=${o.controls ?? nothing}
    @click=${run}
  >
    ${ic ? icon(ic) : nothing}<span>${label}</span>
  </button>`;

export class PlanScreen extends InstScreen {
  #cmd = new InstCommand(this);

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-plan', PLAN_CSS);
  }

  protected get busy(): string {
    return this.#cmd.busy;
  }

  /** a command: the toast says `done` on success; the error is shown by errOf(what) */
  protected async command<T>(what: string, input: unknown, call: (key: string) => Promise<T>, done?: string): Promise<T | null> {
    const out = await this.#cmd.run(what, input, call);
    if (out !== null && done) this.ctx?.toast(done);
    return out;
  }

  protected errOf(...what: readonly string[]): TemplateResult | typeof nothing {
    return this.#cmd.failure(...what);
  }

  protected fail(what: string, text: string): void {
    this.#cmd.fail(what, text);
  }

  /**
   * A screen that could not be read, with Try again: "not found" (`missing`, the screen's own words) when the address
   * names nothing the person may open (not_found, or an id that is no id: invalid_input), else the error's own words
   * (the server cannot be reached, the role may not …), below the screen's name as its h1 (S3R3-08).
   */
  protected readFailure(e: unknown, missing: string, retry: () => void): TemplateResult {
    const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
    const words = code === 'state.not_found' || code === 'input.invalid' ? this.t(missing) : errorText(this.i18n, e);
    return html`${this.failedHead()}
      <div class="ia-state ia-error" role="alert">
        <p>${words}</p>
        ${btn(this.t('inst.state.retry'), 'regenerate', retry, { cls: 'lp-retry' })}
      </div>`;
  }

  /** a plan's status as a pill: Draft, Claude's draft (to review) or Published */
  protected statusPill(p: Pick<Plan, 'status' | 'aiDrafted'>): TemplateResult {
    const k = kindOf(p);
    return html`<span class="ia-pill lp-st lp-${k}">${this.t('inst.plan.status.' + k)}</span>`;
  }

  /** the private mark: only this teacher sees what follows */
  protected privatePill(): TemplateResult {
    return html`<span class="ia-pill lp-private" title=${this.t('inst.pedagogy.prediction.private')}
      >${icon('lock')}<span>${this.t('inst.plan.onlyYou')}</span></span
    >`;
  }
}

export const PLAN_CSS = css`
  .ia-plan .lp-main {
    border-color: var(--ia-acc);
    background: var(--ia-acc);
    color: var(--on-acc, #fff);
  }
  .ia-plan .ia-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .ia-plan .lp-sm {
    min-height: 36px;
    padding: 4px 10px;
    font-size: 0.9rem;
  }
  .ia-plan .lp-ghost {
    border-color: transparent;
    background: none;
    color: var(--ia-acc);
  }
  .ia-plan .lp-split {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
  }
  .ia-plan .lp-draft,
  .ia-plan .lp-warn {
    background: var(--warn-soft, #fff3d6);
    color: var(--warn-text, #7a5200);
  }
  .ia-plan .lp-ai {
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-plan .lp-published,
  .ia-plan .lp-ok {
    background: var(--ok-soft, #e3f4e8);
    color: var(--ok-text, #1d6b38);
  }
  .ia-plan .lp-bad {
    background: var(--bad-soft, #fde8e6);
    color: var(--bad-text, #a3251f);
  }
  .ia-plan .ia-pill svg.i {
    width: 13px;
    height: 13px;
    margin-inline-end: 3px;
    vertical-align: -2px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
  }
  .ia-plan .lp-filter {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ia-plan .lp-filter [aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-plan .lp-note {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--bg, #f6f4ef);
    color: var(--ia-ink2);
    font-size: 0.9rem;
  }
  .ia-plan .ia-field textarea {
    min-height: 72px;
    max-width: 100%;
    padding: 6px 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-plan .lp-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
    gap: 10px;
  }
  .ia-plan details {
    padding: 0 12px;
    border: 1px solid var(--ia-line);
    border-radius: 12px;
  }
  .ia-plan details[open] {
    padding-block-end: 12px;
  }
  .ia-plan summary {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    color: var(--ia-acc);
    cursor: pointer;
  }
  .ia-plan summary:focus-visible,
  .ia-plan a:focus-visible,
  .ia-plan input:focus-visible,
  .ia-plan select:focus-visible,
  .ia-plan textarea:focus-visible {
    outline: 2px solid var(--ia-acc);
    outline-offset: 2px;
  }
  .ia-plan summary svg.i,
  .ia-plan .lp-note svg.i,
  .ia-plan .lp-unsaved > svg.i,
  .ia-plan .lp-ico svg.i {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: var(--sw, 1.8);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* a table that turns into cards below 560 px (no sideways scrolling anywhere) */
  .ia-plan .lp-table {
    container-type: inline-size;
  }
  .ia-plan .lp-table table {
    width: 100%;
    border-collapse: collapse;
  }
  .ia-plan .lp-table th,
  .ia-plan .lp-table td {
    padding: 8px;
    border-block-end: 1px solid var(--ia-line);
    text-align: start;
    vertical-align: middle;
  }
  .ia-plan .lp-table thead th {
    color: var(--ia-ink2);
    font-size: 0.85rem;
    font-weight: 500;
  }
  @container (max-width: 560px) {
    .ia-plan .lp-table thead {
      display: none;
    }
    .ia-plan .lp-table tr {
      display: grid;
      gap: 4px;
      margin-block-end: 8px;
      padding: 10px 12px;
      border: 1px solid var(--ia-line);
      border-radius: 12px;
    }
    .ia-plan .lp-table th,
    .ia-plan .lp-table td {
      padding: 0;
      border: 0;
    }
    .ia-plan .lp-table td[data-l]::before {
      content: attr(data-l) ' · ';
      color: var(--ia-ink2);
      font-size: 0.85rem;
    }
  }
  /* a long option's text never widens its card (320 px) */
  .ia-plan select,
  .ia-plan input {
    max-width: 100%;
    min-width: 0;
  }
  .ia-plan .lp-title {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .ia-plan .lp-title h1 {
    overflow-wrap: anywhere;
  }
  .ia-plan .lp-phasehead {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .ia-plan .lp-grow {
    flex: 1 1 180px;
    min-width: 0;
  }
  .ia-plan .lp-min {
    flex: 0 0 96px;
  }
  .ia-plan .lp-inline {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }
  .ia-plan .lp-total {
    text-align: end;
  }
  /* the three steps: numbered buttons, any one at any time */
  .ia-plan .lp-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-plan .lp-step {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 4px 12px 4px 4px;
    border: 1px solid var(--ia-line);
    border-radius: 999px;
    background: var(--ia-paper);
    color: var(--ia-ink2);
    font: inherit;
    cursor: pointer;
  }
  .ia-plan .lp-step b {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--bg, #f6f4ef);
  }
  .ia-plan .lp-step[aria-current='step'] {
    border-color: var(--ia-acc);
    color: var(--ia-acc);
  }
  .ia-plan .lp-step[aria-current='step'] b {
    background: var(--ia-acc);
    color: var(--on-acc, #fff);
  }
  .ia-plan .lp-radio {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    cursor: pointer;
  }
  .ia-plan .lp-radio input {
    margin-block-start: 4px;
  }
  .ia-plan .lp-chip {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .ia-plan .lp-x {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .ia-plan .lp-x svg.i {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
  }
  /* the draft beside your plan: two columns that stack on a phone */
  .ia-plan .lp-cols {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    gap: 8px 16px;
  }
  .ia-plan .lp-cols h3 {
    margin: 0;
    color: var(--ia-ink2);
    font-size: 0.8rem;
    font-weight: 500;
  }
  .ia-plan .lp-cols p {
    margin: 2px 0 0;
    overflow-wrap: anywhere;
  }
  .ia-plan .lp-take[aria-pressed='true'],
  .ia-plan .lp-keep[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-plan .lp-pctin {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .ia-plan .lp-pctin input {
    width: 4.5em;
    min-height: 36px;
    padding: 4px 8px;
    border: 1px solid var(--ia-line);
    border-radius: 8px;
    background: var(--ia-paper);
    color: var(--ia-ink);
    font: inherit;
  }
  .ia-plan .lp-q {
    margin: 4px 0;
    overflow-wrap: anywhere;
  }
  .ia-plan .lp-answer {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 24px;
    margin: 0;
  }
  .ia-plan .lp-answer dt {
    color: var(--ia-ink2);
    font-size: 0.85rem;
  }
  .ia-plan .lp-answer dd {
    margin: 0;
    font-size: 1.2rem;
  }
  .ia-plan .lp-predict caption {
    padding-block-end: 6px;
    text-align: start;
  }
  .ia-plan .lp-why {
    margin: 6px 0 0;
    padding-inline-start: 18px;
    list-style: disc;
  }
  .ia-plan .lp-why li {
    padding: 2px 0;
  }
  .ia-plan .linkish {
    padding: 0;
    border: 0;
    background: none;
    color: var(--ia-acc);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  .ia-plan .lp-id {
    font-size: 0.8rem;
    overflow-wrap: anywhere;
  }
  .ia-plan .lp-unsaved {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--warn-soft, #fff3d6);
    color: var(--warn-text, #7a5200);
  }
  .ia-plan .lp-unsaved > span {
    flex: 1 1 160px;
  }
  .ia-plan .lp-unsaved > svg.i {
    flex: none;
  }
  .ia-plan .lp-confirm {
    display: grid;
    gap: 8px;
    border-color: var(--ia-acc);
  }
  .ia-plan .lp-confirm p {
    margin: 0;
  }
  .ia-plan .lp-fielderr {
    color: var(--bad-text, #a3251f);
    font-size: 0.85rem;
  }
  .ia-plan [aria-invalid='true'] {
    border-color: var(--bad-text, #a3251f);
  }
  .ia-plan .lp-part h2 {
    margin: 0;
    font-size: 1rem;
  }
  .ia-plan .lp-preview {
    display: grid;
    gap: 4px;
  }
  .ia-plan .lp-preview p {
    margin: 0;
  }
  .ia-plan .lp-move h2,
  .ia-plan .lp-calib h2 {
    margin: 0 0 4px;
    font-size: 1rem;
  }
`;
