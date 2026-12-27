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
 * approves it: learners see nothing before a person publishes (docs/adr/061). Its "Approve and publish" waits until the
 * draft was reviewed part by part (until then the main button opens the review), and every publish asks first, naming
 * who will see the plan and that a published plan is never changed nor taken back (phase-3 review S3-01).
 *
 * Unsaved changes of the phases are never lost (S3-02): another change (an outcome, a check's fix) saves them with it;
 * a change of the pedagogy keeps them; they are kept for the tab (sessionStorage) when the person goes elsewhere in the
 * app, brought back when they return (kept-phases.ts: phases of an older revision are set aside and asked about once,
 * S3R3-02, R4-02), and the browser asks before the page is closed with them. A line above the tabs
 * says they are unsaved, with Save and Discard. A phase's minutes are whole minutes from 1 to 600, checked before saving
 * (S3-15). Exercises are picked by name from those the plans and the class picture know, or given with a name (S3-03).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { PlanCheckLessonPlanOutput, PlanListOutcomesOutput } from '../../../contracts/generated/ops-sdk.ts';
import { MAX_PLAN_MINUTES, MAX_PLAN_TITLE } from '../../../contracts/planning.ts';
import type { IconName } from '../../../ui/kit/icons.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { instMenu } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import {
  btn,
  CatalogWords,
  carryDraftReviewed,
  draftReviewed,
  editKey,
  exerciseKey,
  ExerciseNames,
  kindOf,
  type Exercise,
  phasesInput,
  planItems,
  planTerms,
  PlanScreen,
  session,
  type AxisId,
  type Phase,
  type Plan,
  type PlanItem,
  copyTitle,
  formText,
} from './inst-plan-kit.ts';
import { forgetAside, keepLive, openKept } from './kept-phases.ts';

type Finding = PlanCheckLessonPlanOutput['findings'][number];
type Outcome = PlanListOutcomesOutput['outcomes'][number];
const TABS = ['phases', 'outcomes', 'pedagogy', 'check'] as const;
type Tab = (typeof TABS)[number];
const TAB_ICON: Readonly<Record<Tab, IconName>> = { phases: 'list', outcomes: 'target', pedagogy: 'book', check: 'done' };
/** a phase's minutes as typed: a number, or NaN while the field is empty */
const minutesOf = (v: string): number => (v.trim() === '' ? NaN : Number(v));
const minutesOk = (m: number): boolean => Number.isInteger(m) && m >= 1 && m <= MAX_PLAN_MINUTES;
const phaseOk = (ph: Phase): boolean => !!ph.title.trim() && minutesOk(ph.minutes);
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
    asking: { state: true },
    restored: { state: true },
    stale: { state: true },
    another: { state: true },
    head: { state: true },
    sheet: { state: true },
    classes: { state: true },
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
  /** the publish's question is open */
  declare asking: boolean;
  /** the unsaved phases were brought back from before */
  declare restored: boolean;
  /**
   * unsaved phases made on an older revision: the plan was saved elsewhere since (the draft review, a manager, another
   * tab). Kept aside, never dropped silently: the person keeps them, takes the saved ones or copies theirs (S3R3-02)
   */
  declare stale: Phase[] | null;
  /** the phase whose new exercise is given by hand (another exercise than those known) */
  declare another: number | null;
  /** the head's title and minutes as typed (null: not being changed; S3-05) */
  declare head: { title: string; minutes: string } | null;
  /** what opens in place under the head from the ⋮ menu: the copy's form or the delete's question (S3-05) */
  declare sheet: '' | 'copy' | 'copywhy' | 'delete';
  /** the classes the person teaches (where a copy may go) */
  declare classes: readonly { id: string; title: string }[];
  /** the other plans the person reads (the names they give their exercises) */
  #others: readonly Plan[] = [];
  /** the exercises the class picture knows (answered by the class) */
  #picture: readonly Exercise[] = [];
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
    this.asking = false;
    this.restored = false;
    this.stale = null;
    this.another = null;
    this.head = null;
    this.sheet = '';
    this.classes = [];
  }

  readonly #leaving = (e: BeforeUnloadEvent): void => {
    if (this.phases === null) return;
    e.preventDefault();
  };

  override connectedCallback(): void {
    super.connectedCallback();
    globalThis.addEventListener('beforeunload', this.#leaving);
  }

  override disconnectedCallback(): void {
    globalThis.removeEventListener('beforeunload', this.#leaving);
    super.disconnectedCallback();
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
  /** the person teaches the plan's class (class.get_space) */
  #teaches = false;
  /**
   * the person may ask for an observation here: training (the switch `tdev`) is on in the tenant (org.get_features;
   * unread: off, the entry stays hidden; review R1-14). Whoever opens a plan may open the training screen that asks (the
   * same roles, no kinds: src/composition/inst-training-peers.test.ts checks it).
   */
  #observes = false;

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
      const training = c.ops.orgGetFeatures({ tenantId: c.tenant.id }).then(
        r => r.features.some(f => f.feature === 'tdev' && f.enabled),
        () => false,
      );
      // the class's name for the header (a class the person may not open shows no name)
      const space = plan.classId
        ? await c.ops.classGetSpace({ tenantId: c.tenant.id, classId: plan.classId }).then(
            r => r.space,
            () => null,
          )
        : null;
      this.#className = space?.title ?? '';
      this.#teaches = space?.teacher ?? false;
      this.#observes = await training;
      this.#took(plan, this.#kept(c, plan), false);
      void this.#exercises(c, plan);
    } catch (e) {
      this.failed = e;
    }
  }

  /**
   * the unsaved phases kept for this plan from before (kept-phases.ts): made on the revision read, they come back as they
   * were; made on an older one (the plan was saved elsewhere since), they are set aside with a question asked once, never
   * dropped (S3R3-02, R4-02)
   */
  #kept(c: InstContext, plan: Plan): Phase[] | null {
    this.stale = null;
    const s = session();
    if (!s) return null;
    try {
      const o = openKept<Phase>(s, editKey(c, plan.id), { revision: plan.revision, draft: plan.status === 'draft' });
      this.stale = o.aside?.phases ?? null;
      if (o.restored) this.restored = true;
      return o.restored;
    } catch {
      return null;
    }
  }

  /** the person answered the question about the phases set aside: it is not asked again */
  #answered(): void {
    const c = this.ctx;
    this.stale = null;
    try {
      const s = session();
      if (c && s) forgetAside(s, editKey(c, this.plan?.id ?? this.#id));
    } catch {
      return; // storage off: the question goes with the page
    }
  }

  /** the phases set aside, as text to copy elsewhere: each phase's title, minutes and text */
  #staleText(phases: readonly Phase[]): string {
    return phases
      .map((ph, i) => `${String(i + 1)}. ${ph.title} (${this.t('inst.plan.minutes', { n: ph.minutes })})${ph.text ? '\n' + ph.text : ''}`)
      .join('\n\n');
  }

  /**
   * the plan changed since the person's unsaved phases: keep theirs (saved over it), take the saved ones, or copy theirs;
   * asked once. While the person has other unsaved changes (`busy`), Keep mine waits until they are saved or discarded
   * (it would replace them), and the note says so (R4-02)
   */
  #staleNote(phases: Phase[], busy: boolean): TemplateResult {
    const draft = this.#draft;
    const words = busy ? 'inst.plan.unsaved.staleBusy' : draft ? 'inst.plan.unsaved.stale' : 'inst.plan.unsaved.staleFinal';
    return html`<div class="lp-unsaved lp-stale" role="status">
      ${icon('edit')}<span>${this.t(words)}</span>
      ${
        draft && !busy
          ? btn(
              this.t('inst.plan.unsaved.keepMine'),
              'check',
              () => {
                this.#answered();
                this.phases = phases;
                this.restored = true;
                this.#keep(phases);
                this.tab = 'phases';
              },
              { main: true, cls: 'lp-sm lp-keepmine' },
            )
          : nothing
      }
      ${btn(
        this.t('inst.plan.unsaved.copy'),
        'copy',
        () => {
          // no clipboard outside a secure context: the button then does nothing (and the question stays)
          const clip = navigator.clipboard as Clipboard | undefined;
          void clip?.writeText(this.#staleText(phases)).then(
            () => {
              this.#answered();
              this.ctx?.toast(this.t('inst.plan.unsaved.copied'));
            },
            () => undefined,
          );
        },
        { cls: 'lp-sm lp-copymine' },
      )}
      ${btn(
        this.t(busy ? 'inst.plan.unsaved.forget' : draft ? 'inst.plan.unsaved.takeSaved' : 'inst.plan.unsaved.discard'),
        'undo',
        () => {
          this.#answered();
        },
        { cls: 'lp-sm lp-ghost lp-takesaved' },
      )}
    </div>`;
  }

  /** keeps (or, with null, forgets) the unsaved phases for the tab */
  /** → false when the tab could not keep them (storage off or full: the edits stay on the page only) */
  #keep(phases: readonly Phase[] | null): boolean {
    const c = this.ctx,
      p = this.plan;
    if (!c) return false;
    const key = editKey(c, p?.id ?? this.#id);
    try {
      // the live record only: the phases set aside wait for the person's answer (R4-02)
      const s = session();
      if (s) keepLive(s, key, p?.revision ?? 0, p ? phases : null);
      return true;
    } catch {
      return false;
    }
  }

  /** the exercises the person may pick by name: those of the other plans they read, and those the class answered */
  async #exercises(c: InstContext, plan: Plan): Promise<void> {
    const [plans, picture] = await Promise.all([
      c.ops.planListLessonPlans({ tenantId: c.tenant.id, limit: 200 }).then(
        r => r.plans.filter(x => x.id !== plan.id),
        () => [] as Plan[],
      ),
      plan.classId
        ? c.ops.reportGetClassInsight({ tenantId: c.tenant.id, classId: plan.classId }).then(
            r => [...r.knows.items, ...r.stuck].map(x => ({ subject: x.subject, item: x.item })),
            () => [] as Exercise[],
          )
        : Promise.resolve([] as Exercise[]),
    ]);
    this.#others = plans;
    this.#picture = picture;
    this.drawn++;
  }

  /** the phases as the person sees them: the edited ones, else the saved */
  get #now(): readonly Phase[] {
    return this.phases ?? this.plan?.phases ?? [];
  }

  /** the names of the exercises: this plan's (as edited), then the other plans' */
  get #names(): ExerciseNames {
    return new ExerciseNames().add([{ phases: [...this.#now] }, ...this.#others]);
  }

  /**
   * a plan the server answered: drawn, its check read again, its terms' words read; `keep`: the unsaved phases that stay
   * (a change of the pedagogy keeps them; a save of the phases, null, forgets them)
   */
  #took(plan: Plan, keep: Phase[] | null = null, own = true): void {
    const c = this.ctx;
    // the person's own change of Claude's draft they reviewed keeps the review (S3R3-11); a read of someone else's does not
    if (own && c && this.plan) carryDraftReviewed(c, this.plan, plan);
    this.plan = plan;
    this.phases = keep;
    if (!keep) {
      this.restored = false;
      this.#keep(null);
    } else this.#keep(keep);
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

  /** a draft that may change: not archived (an archived draft changes once unarchived; S3-05) */
  get #draft(): boolean {
    return this.plan?.status === 'draft' && !this.plan.archivedAt;
  }

  /* ---------- the head and the ⋮ menu (phase-3 review S3-05) ---------- */

  #openHead(p: Plan): void {
    this.head = { title: p.title, minutes: String(p.minutes) };
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('.lp-headform input[name="title"]')?.focus());
  }

  /** saves the head's title and minutes (with any unsaved phases), once both are valid */
  async #saveHead(e: Event): Promise<void> {
    e.preventDefault();
    const h = this.head;
    if (!h) return;
    const title = h.title.trim();
    const minutes = minutesOf(h.minutes);
    if (!title || title.length > MAX_PLAN_TITLE || !minutesOk(minutes)) {
      this.fail('head', this.t('inst.plan.head.fixFirst'));
      return;
    }
    if (await this.#save('head', { title, minutes })) this.head = null;
  }

  async #archive(on: boolean): Promise<void> {
    const c = this.ctx,
      p = this.plan;
    if (!c || !p) return;
    const input = { tenantId: c.tenant.id, planId: p.id };
    const out = await this.command(
      'archive',
      input,
      key =>
        on ? c.ops.planArchiveLessonPlan(input, { idempotencyKey: key }) : c.ops.planUnarchiveLessonPlan(input, { idempotencyKey: key }),
      this.t(on ? 'inst.plan.archive.done' : 'inst.plan.unarchive.done'),
    );
    if (out) {
      this.head = null;
      this.#took(out.plan, this.phases);
    }
  }

  async #openCopy(c: InstContext, p: Plan): Promise<void> {
    this.sheet = 'copy';
    this.classes = await c.ops.classListSpaces({ tenantId: c.tenant.id }).then(
      r => r.spaces.filter(x => x.teacher || x.id === p.classId).map(x => ({ id: x.id, title: x.title })),
      () => [],
    );
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('.lp-copyform input[name="title"]')?.focus());
  }

  async #copy(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      p = this.plan;
    if (!c || !p) return;
    const d = new FormData(e.target as HTMLFormElement);
    const title = formText(d, 'title').trim();
    const classId = formText(d, 'classId');
    if (!title) {
      this.fail('copy', this.t('inst.plan.head.titleMissing'));
      return;
    }
    const input = { tenantId: c.tenant.id, planId: p.id, title, ...(classId ? { classId } : {}) };
    const out = await this.command(
      'copy',
      input,
      key => c.ops.planDuplicateLessonPlan(input, { idempotencyKey: key }),
      this.t('inst.plan.copy.made'),
    );
    if (out) {
      this.sheet = '';
      c.go(c.href('teach.plan', { planId: out.id }));
    }
  }

  async #delete(): Promise<void> {
    const c = this.ctx,
      p = this.plan;
    if (!c || !p) return;
    const input = { tenantId: c.tenant.id, planId: p.id, revision: p.revision };
    const out = await this.command(
      'delete',
      input,
      key => c.ops.planDeleteDraft(input, { idempotencyKey: key }),
      this.t('inst.plan.delete.done'),
    );
    if (out) {
      this.phases = null;
      this.#keep(null);
      c.go(c.href('teach.plans'));
    }
  }

  /** why Claude's draft is not copied yet: publish or discard it first (round 3 S3R3-01) */
  #copyWhy(): void {
    this.sheet = 'copywhy';
  }

  #openSheet(sheet: 'copy' | 'delete'): void {
    this.sheet = sheet;
    if (sheet === 'delete') void this.updateComplete.then(() => this.querySelector<HTMLElement>('.lp-deleteask .lp-ghost')?.focus());
  }

  /** saves a change of the draft (title, minutes, outcomes, phases) from the revision read */
  async #save(what: string, change: { outcomes?: string[]; phases?: Phase[]; minutes?: number; title?: string }): Promise<boolean> {
    const c = this.ctx,
      p = this.plan;
    if (!c || !p) return false;
    // the unsaved phases go with any other change (never dropped by it); a phase that is not valid stops it
    const withEdits = what !== 'phases' && this.phases !== null;
    const phases = change.phases ?? this.phases ?? undefined;
    if (phases && !phases.every(phaseOk)) {
      this.fail(what, this.t('inst.plan.phase.fixFirst'));
      return false;
    }
    const input = {
      tenantId: c.tenant.id,
      planId: p.id,
      revision: p.revision,
      ...change,
      ...(phases ? { phases: phasesInput(phases) } : {}),
    };
    const out = await this.command(
      what,
      input,
      key => c.ops.planUpdateLessonPlan(input, { idempotencyKey: key }),
      this.t(withEdits ? 'inst.plan.savedWithPhases' : 'inst.plan.saved'),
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
    if (out) {
      this.asking = false;
      this.#took(out.plan);
    }
  }

  /** the publish's question: who will see the plan, and that it is final */
  #ask(): void {
    this.asking = true;
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('.lp-confirm .lp-main')?.focus());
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
    return this.readFailure(this.failed, 'inst.plan.notFound', () => void this.#load());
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
    const unpublishedAi = p.aiDrafted && p.status !== 'published';
    // a discarded draft of Claude's is never copied (ai_draft_discarded): the menu offers no copy at all (round 4 R4-07)
    const discardedAi = p.aiDrafted && p.status === 'discarded';
    const menu = instMenu(this.t('inst.plan.more'), [
      ...(p.aiDrafted
        ? [{ label: this.t('inst.plan.ai.review'), icon: 'spark' as const, href: c.href('teach.draft', { planId: p.id }) }]
        : []),
      ...(p.classId
        ? [{ label: this.t('inst.plan.predict.title'), icon: 'target' as const, href: c.href('teach.predict', { planId: p.id }) }]
        : []),
      { label: this.t('inst.plan.policy.title'), icon: 'info', href: c.href('teach.policy', { planId: p.id }) },
      // UI-6: a colleague or a mentor observes the lesson of this plan (docs/adr/100); the training screen asks — only
      // where the person trains and training is on (review R1-14), on a plan they made or of a class they teach, the
      // only plans the server takes (review R2-02)
      ...(p.status === 'discarded' || !this.#observes || (p.madeBy !== c.person && !this.#teaches)
        ? []
        : [
            {
              label: this.t('inst.tdev.obs.request'),
              icon: 'eye' as const,
              cls: 'lp-mobserve',
              href: c.href('training.observe-ask', {}, { planId: p.id }),
            },
          ]),
      { label: this.t('inst.plan.outcomes.nav'), icon: 'list', href: c.href('teach.outcomes') },
      // the dead ends of a plan (S3-05): a copy of any plan, archiving, and deleting a draft never published. Claude's
      // draft is neither copied nor archived before a person published it (round 3 S3R3-01, S2-3-14): the server refuses
      // both (ai_draft_unpublished), and the menu says why instead of offering them
      ...(unpublishedAi
        ? [
            {
              label: this.t('inst.plan.ai.copyAfter'),
              icon: 'info' as const,
              cls: 'lp-mcopywhy',
              run: () => {
                this.#copyWhy();
              },
            },
          ]
        : [{ label: this.t('inst.plan.copy.menu'), icon: 'copy' as const, cls: 'lp-mcopy', run: () => void this.#openCopy(c, p) }]
      ).filter(() => !discardedAi),
      ...(p.status === 'discarded' || (unpublishedAi && !p.archivedAt)
        ? []
        : [
            p.archivedAt
              ? {
                  label: this.t('inst.plan.unarchive.menu'),
                  icon: 'undo' as const,
                  cls: 'lp-munarchive',
                  run: () => void this.#archive(false),
                }
              : {
                  label: this.t('inst.plan.archive.menu'),
                  icon: 'vault' as const,
                  cls: 'lp-marchive',
                  run: () => void this.#archive(true),
                },
          ]),
      ...(p.status === 'draft'
        ? [
            {
              label: this.t('inst.plan.delete.menu'),
              icon: 'trash' as const,
              cls: 'lp-mdelete',
              run: () => {
                this.#openSheet('delete');
              },
            },
          ]
        : []),
    ]);
    const tabs = TABS.map(id => ({
      id,
      label: this.t('inst.plan.tab.' + id),
      icon: TAB_ICON[id],
      ...(id === 'check' && fix ? { badge: fix } : {}),
    }));
    const dirty = this.phases !== null;
    // Claude's draft is approved only once it was reviewed part by part beside the person's plan (S3-01)
    const review = this.#draft && p.aiDrafted && !draftReviewed(c, p);
    const publishWords = this.t(p.aiDrafted ? 'inst.plan.ai.approve' : 'inst.plan.publish');
    // another teacher's draft by Claude: a manager reviews and changes it, only its author or the class's teacher
    // publishes it (ADR 061, S3-08; the server refuses with ai_draft_author)
    const notYours = this.#draft && p.aiDrafted && p.madeBy !== c.person && !this.#teaches;
    return html`<div class="ia-head">
        <div class="lp-title">
          <h1>${p.title}</h1>
          <span class="ia-row"
            >${this.statusPill(p)}${p.archivedAt ? html`<span class="ia-pill lp-archived">${this.t('inst.plan.status.archived')}</span>` : nothing}${cls}${tpl}<span
              class="ia-muted"
              >${this.t('inst.plan.minutes', { n: p.minutes })}</span
            ></span
          >
        </div>
        <div class="ia-actions">
          ${
            review
              ? html`<a class="ia-btn lp-main lp-reviewfirst" href=${c.href('teach.draft', { planId: p.id })}
                  >${icon('spark')}<span>${this.t('inst.plan.ai.review')}</span></a
                >`
              : this.#draft && !notYours
                ? btn(
                    publishWords,
                    'send',
                    () => {
                      this.#ask();
                    },
                    {
                      main: true,
                      cls: 'lp-publish',
                      expanded: this.asking,
                      disabled: !!this.busy || !this.check?.publishable || dirty,
                    },
                  )
                : nothing
          }
          ${menu}
        </div>
      </div>
      ${
        this.#draft && !this.head
          ? html`<div class="ia-actions lp-headrow">
              ${btn(
                this.t('inst.plan.head.edit'),
                'edit',
                () => {
                  this.#openHead(p);
                },
                { cls: 'lp-sm lp-ghost lp-headedit', expanded: false, controls: 'lp-headform' },
              )}
            </div>`
          : nothing
      }
      ${this.head && this.#draft ? this.#headForm(this.head) : nothing} ${p.archivedAt ? this.#archivedNote(p) : nothing}
      ${this.errOf('archive')} ${this.sheet === 'copy' ? this.#copyForm(p) : nothing}
      ${this.sheet === 'delete' && p.status === 'draft' ? this.#deleteAsk(p) : nothing}
      ${this.asking && this.#draft && !review ? this.#confirm(p, publishWords) : nothing} ${this.errOf('publish')}
      ${
        notYours
          ? html`<p class="ia-muted lp-why lp-notyours">${this.t('inst.plan.ai.notYours')}</p>`
          : review
            ? html`<p class="ia-muted lp-why">${this.t('inst.plan.ai.reviewFirst')}</p>`
            : this.#draft && this.check && !this.check.publishable
              ? html`<p class="ia-muted lp-why">${this.t('inst.plan.fixFirst')}</p>`
              : nothing
      }
      ${dirty && this.#draft ? this.#unsaved() : nothing} ${this.stale ? this.#staleNote(this.stale, dirty && this.#draft) : nothing}
      ${
        // the head says "review" once while the review waits (S3R3-14): the main button and its line; the note keeps its
        // link only once the draft was reviewed, to go through it again
        ai && !notYours
          ? html`<p class="lp-note" role="note">
              ${icon('lock')}<span>${this.t('inst.plan.ai.note')}</span>
              ${review ? nothing : html`<a href=${c.href('teach.draft', { planId: p.id })}>${this.t('inst.plan.ai.review')}</a>`}
            </p>`
          : nothing
      }
      ${this.sheet === 'copywhy' && unpublishedAi ? html`<p class="lp-note lp-copywhy" role="status">${icon('info')}<span>${this.t('inst.plan.ai.copyWhy')}</span></p>` : nothing}
      <noema-tabs
        class="lp-tabs"
        compact
        stacked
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

  /** the title and minutes of a draft, changed in place (S3-05): checked as typed, as the phases' minutes are */
  #headForm(h: { title: string; minutes: string }): TemplateResult {
    const title = h.title.trim();
    const titleOk = !!title && title.length <= MAX_PLAN_TITLE;
    const mOk = minutesOk(minutesOf(h.minutes));
    return html`<form
      id="lp-headform"
      class="ia-card lp-headform"
      novalidate
      aria-label=${this.t('inst.plan.head.edit')}
      @submit=${(e: Event) => void this.#saveHead(e)}
    >
      <div class="lp-fields">
        <label class="ia-field lp-grow"
          ><span>${this.t('inst.plan.field.title')}</span
          ><input
            name="title"
            required
            maxlength=${MAX_PLAN_TITLE}
            autocomplete="off"
            aria-invalid=${String(!titleOk)}
            aria-describedby=${titleOk ? nothing : 'lp-headtitle-err'}
            .value=${h.title}
            @input=${(e: Event) => {
              this.head = { ...h, title: (e.target as HTMLInputElement).value };
            }}
        /></label>
        <label class="ia-field lp-min"
          ><span>${this.t('inst.plan.field.minutes')}</span
          ><input
            type="number"
            name="minutes"
            min="1"
            max=${MAX_PLAN_MINUTES}
            step="1"
            inputmode="numeric"
            required
            aria-invalid=${String(!mOk)}
            aria-describedby=${mOk ? nothing : 'lp-headmin-err'}
            .value=${h.minutes}
            @input=${(e: Event) => {
              this.head = { ...h, minutes: (e.target as HTMLInputElement).value };
            }}
        /></label>
      </div>
      ${titleOk ? nothing : html`<span class="lp-fielderr" id="lp-headtitle-err">${this.t(title ? 'inst.plan.head.titleLong' : 'inst.plan.head.titleMissing', { max: MAX_PLAN_TITLE })}</span>`}
      ${mOk ? nothing : html`<span class="lp-fielderr lp-minerr" id="lp-headmin-err">${this.t('inst.plan.phase.minutesInvalid', { max: MAX_PLAN_MINUTES })}</span>`}
      ${this.errOf('head')}
      <div class="ia-actions">
        <button type="submit" class="ia-btn lp-main lp-savehead" ?disabled=${!!this.busy}>
          ${icon('check')}<span>${this.t('inst.plan.save')}</span>
        </button>
        ${btn(this.t('inst.plan.cancel'), 'close', () => (this.head = null), { cls: 'lp-ghost' })}
      </div>
    </form>`;
  }

  /** an archived plan says so, with Unarchive (S3-05) */
  #archivedNote(p: Plan): TemplateResult {
    return html`<p class="lp-note lp-archivednote" role="note">
      ${icon('vault')}<span>${this.t(p.status === 'published' ? 'inst.plan.archive.notePublished' : 'inst.plan.archive.note')}</span>
      ${btn(this.t('inst.plan.unarchive.menu'), 'undo', () => void this.#archive(false), { cls: 'lp-sm lp-unarchive', disabled: !!this.busy })}
    </p>`;
  }

  /** a copy of the plan: its title (“… (copy)”) and the class it is for (S3-05) */
  #copyForm(p: Plan): TemplateResult {
    return html`<form class="ia-card lp-copyform" aria-label=${this.t('inst.plan.copy.menu')} @submit=${(e: Event) => void this.#copy(e)}>
      <p>${this.t('inst.plan.copy.what')}</p>
      <div class="lp-fields">
        <label class="ia-field lp-grow"
          ><span>${this.t('inst.plan.field.title')}</span
          ><input
            name="title"
            required
            maxlength=${MAX_PLAN_TITLE}
            autocomplete="off"
            .value=${copyTitle(x => this.t('inst.plan.copy.title', { title: x }), p.title, MAX_PLAN_TITLE)}
        /></label>
        <label class="ia-field"
          ><span>${this.t('inst.plan.field.class')}</span
          ><select name="classId">
            ${p.classId ? nothing : html`<option value="">${this.t('inst.plan.field.noClass')}</option>`}
            ${this.classes.map(x => html`<option value=${x.id} ?selected=${x.id === p.classId}>${x.title}</option>`)}
          </select></label
        >
      </div>
      ${this.errOf('copy')}
      <div class="ia-actions">
        <button type="submit" class="ia-btn lp-main lp-makecopy" ?disabled=${!!this.busy}>
          ${icon('copy')}<span>${this.t('inst.plan.copy.go')}</span>
        </button>
        ${btn(this.t('inst.plan.cancel'), 'close', () => (this.sheet = ''), { cls: 'lp-ghost' })}
      </div>
    </form>`;
  }

  /** deleting a draft asks first, naming what is lost (S3-05) */
  #deleteAsk(p: Plan): TemplateResult {
    const words = this.t('inst.plan.delete.menu');
    return html`<div class="ia-card lp-confirm lp-deleteask" role="group" aria-label=${words}>
      <p><b>${this.t('inst.plan.delete.ask', { title: p.title })}</b></p>
      <p>${this.t('inst.plan.delete.lost', { phases: p.phases.length, outcomes: p.outcomes.length })}</p>
      ${p.aiDrafted ? html`<p class="ia-muted">${this.t('inst.plan.delete.ai')}</p>` : nothing}
      <p class="ia-muted">${this.t('inst.plan.delete.final')}</p>
      ${this.errOf('delete')}
      <div class="ia-actions">
        ${btn(words, 'trash', () => void this.#delete(), { main: true, cls: 'lp-confirmdelete', disabled: !!this.busy })}
        ${btn(this.t('inst.plan.delete.keep'), 'close', () => (this.sheet = ''), { cls: 'lp-ghost' })}
      </div>
    </div>`;
  }

  /** publishing asks first: who will see the plan, that Claude's draft becomes the person's, and that it is final */
  #confirm(p: Plan, words: string): TemplateResult {
    return html`<div class="ia-card lp-confirm" role="group" aria-label=${words}>
      <p>
        <b
          >${p.classId && this.#className ? this.t('inst.plan.publish.askClass', { name: this.#className }) : this.t('inst.plan.publish.ask')}</b
        >
      </p>
      ${p.aiDrafted ? html`<p>${this.t('inst.plan.ai.approveAsk')}</p>` : nothing}
      <p class="ia-muted">${this.t('inst.plan.publish.final')}</p>
      <div class="ia-actions">
        ${btn(words, 'send', () => void this.#publish(), { main: true, cls: 'lp-confirmpublish', disabled: !!this.busy })}
        ${btn(this.t('inst.plan.publish.notYet'), 'close', () => (this.asking = false), { cls: 'lp-ghost' })}
      </div>
    </div>`;
  }

  /** the phases have unsaved changes: said above the tabs on every tab, with Save and Discard */
  #unsaved(): TemplateResult {
    return html`<div class="lp-unsaved" role="status">
        ${icon('edit')}<span>${this.t(this.restored ? 'inst.plan.unsaved.restored' : 'inst.plan.unsaved.now')}</span>
        ${btn(this.t('inst.plan.save'), 'check', () => void this.#save('phases', { phases: [...this.#now] }), {
          main: true,
          cls: 'lp-sm lp-saveedits',
          disabled: !!this.busy,
        })}
        ${btn(
          this.t('inst.plan.unsaved.discard'),
          'undo',
          () => {
            this.phases = null;
            this.restored = false;
            this.another = null;
            this.#keep(null);
          },
          { cls: 'lp-sm lp-ghost lp-discard' },
        )}
      </div>
      ${this.errOf('phases')}`;
  }

  /* ---------- Phases ---------- */

  #edit(f: (ph: Phase[]) => Phase[]): void {
    const now = this.#now.map(ph => ({ ...ph }));
    this.phases = f(now);
    this.restored = false;
    this.#keep(this.phases);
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
                            aria-invalid=${String(!ph.title.trim())}
                            aria-describedby=${ph.title.trim() ? nothing : `lp-title-err-${String(i)}`}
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
                            max=${MAX_PLAN_MINUTES}
                            step="1"
                            inputmode="numeric"
                            aria-invalid=${String(!minutesOk(ph.minutes))}
                            aria-describedby=${minutesOk(ph.minutes) ? nothing : `lp-min-err-${String(i)}`}
                            .value=${Number.isFinite(ph.minutes) ? String(ph.minutes) : ''}
                            @input=${(e: Event) => {
                              at(i, x => ({ ...x, minutes: minutesOf((e.target as HTMLInputElement).value) }));
                            }}
                        /></label>
                      </div>
                      ${
                        ph.title.trim()
                          ? nothing
                          : html`<span class="lp-fielderr" id=${`lp-title-err-${String(i)}`}
                              >${this.t('inst.plan.phase.titleMissing')}</span
                            >`
                      }
                      ${
                        minutesOk(ph.minutes)
                          ? nothing
                          : html`<span class="lp-fielderr lp-minerr" id=${`lp-min-err-${String(i)}`}
                              >${this.t('inst.plan.phase.minutesInvalid', { max: MAX_PLAN_MINUTES })}</span
                            >`
                      }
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
            </div>`
      }`;
  }

  /** the exercises one may add to a phase by name: the other phases', the other plans' (of the plan's subject) and the class's */
  #known(p: Plan, ph: Phase): readonly Exercise[] {
    const here = new Set((ph.items ?? []).map(exerciseKey));
    const out = new Map<string, Exercise>();
    const subject = (x: Exercise): boolean => !p.subject || x.subject === p.subject;
    const all: Exercise[] = [
      ...this.#now.flatMap(x => x.items ?? []),
      ...this.#others.flatMap(o => o.phases.flatMap(x => x.items ?? [])).filter(subject),
      ...this.#picture.filter(subject),
    ];
    for (const x of all) if (!here.has(exerciseKey(x)) && !out.has(exerciseKey(x))) out.set(exerciseKey(x), x);
    const names = this.#names;
    return [...out.values()].sort((a, b) => names.text(a).localeCompare(names.text(b), this.i18n.locale(), { numeric: true }));
  }

  #phaseItems(ph: Phase, i: number, ro: boolean): TemplateResult {
    const items = ph.items ?? [];
    const loc = this.i18n.locale();
    const names = this.#names;
    const p = this.plan;
    const known = p && !ro ? this.#known(p, ph) : [];
    const byHand = !known.length || this.another === i;
    const add = (e: Event): void => {
      e.preventDefault();
      const f = new FormData(e.target as HTMLFormElement);
      const pick = formText(f, 'pick');
      const chosen = pick && pick !== 'other' ? known[Number(pick)] : undefined;
      const subject = chosen?.subject ?? formText(f, 'subject').trim(),
        item = chosen?.item ?? formText(f, 'item').trim(),
        title = chosen ? (names.named(chosen) ? names.name(chosen) : '') : formText(f, 'title').trim();
      if (!subject || !item) return;
      this.#edit(all =>
        all.map((x, j) => (j === i ? { ...x, items: [...(x.items ?? []), { subject, item, ...(title ? { title } : {}), dims: [] }] } : x)),
      );
      this.another = null;
      (e.target as HTMLFormElement).reset();
    };
    return html`<details class="lp-items">
      <summary>${icon('list')}${this.t('inst.plan.items', { n: items.length })}</summary>
      <ul class="ia-list">
        ${items.map(
          it =>
            html`<li class="lp-split">
              <span
                >${names.label(it)}
                ${it.dims.map(d => d.values.map(v => html`<span class="ia-pill">${this.#valueWord(d.dimension, v, loc)}</span>`))}</span
              >
              ${
                ro
                  ? nothing
                  : btn(
                      this.t('inst.plan.item.remove', { item: names.name(it) }),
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
              ${
                known.length
                  ? html`<label class="ia-field"
                      ><span>${this.t('inst.plan.item.pick')}</span
                      ><select
                        name="pick"
                        required
                        @change=${(e: Event) => {
                          this.another = (e.target as HTMLSelectElement).value === 'other' ? i : null;
                        }}
                      >
                        <option value="">${this.t('inst.plan.choose')}</option>
                        ${known.map((x, k) => html`<option value=${k}>${names.text(x)}</option>`)}
                        <option value="other" ?selected=${this.another === i}>${this.t('inst.plan.item.other')}</option>
                      </select></label
                    >`
                  : nothing
              }
              ${
                byHand
                  ? html`<label class="ia-field"
                        ><span>${this.t('inst.plan.item.name')}</span><input name="title" maxlength="200" autocomplete="off"
                      /></label>
                      <label class="ia-field"
                        ><span>${this.t('inst.plan.item.subject')}</span
                        ><input name="subject" required maxlength="120" autocomplete="off" .value=${p?.subject ?? ''}
                      /></label>
                      <label class="ia-field"
                        ><span>${this.t('inst.plan.item.item')}</span><input name="item" required maxlength="120" autocomplete="off"
                      /></label>`
                  : nothing
              }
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
                          phases: this.#now.map(ph => ({ ...ph, outcomes: (ph.outcomes ?? []).filter(x => x !== id) })),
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
    return html`${this.phases !== null ? html`<p class="lp-note" role="note">${icon('info')}<span>${this.t('inst.plan.check.unsaved')}</span></p>` : nothing}
      <div class="lp-split">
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
              phases: this.#now.map(ph => ({ ...ph, outcomes: (ph.outcomes ?? []).filter(x => x !== id) })),
            }),
          { cls: 'lp-sm' },
        )}
      </div>`;
    }
    if (f.code === 'outcome_unserved') {
      const id = str(pr['outcome']);
      const sel = `lp-serve-${String(i)}`;
      const now = this.#now;
      return now.length
        ? html`<div class="lp-fields">
            <label class="ia-field" for=${sel}
              ><span>${this.t('inst.plan.check.servePhase')}</span
              ><select id=${sel}>
                ${now.map((ph, j) => html`<option value=${j}>${j + 1}. ${ph.title}</option>`)}
              </select></label
            >
            <div class="ia-actions">
              ${btn(
                this.t('inst.plan.check.serve'),
                'check',
                () => {
                  const j = Number(this.querySelector<HTMLSelectElement>(`#${sel}`)?.value ?? 0);
                  void this.#save('fix', {
                    phases: now.map((ph, k) => (k === j ? { ...ph, outcomes: [...new Set([...(ph.outcomes ?? []), id])] } : ph)),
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
          this.t('inst.plan.check.drop', { item: this.#names.name(target.item) }),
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
                ><span>${this.#names.text(x.item)}</span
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
              ${candidates.map((x, k) => html`<option value=${k}>${this.#names.text(x.item)}</option>`)}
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
    if (!this.plan) return;
    await this.#save('fix', { phases: this.#now.map(ph => (ph.items ? { ...ph, items: ph.items.map(f) } : ph)) });
  }

  async #takeOut(axis: AxisId, term: string): Promise<void> {
    const c = this.ctx,
      p = this.plan;
    if (!c || !p) return;
    const terms = (p.pedagogy?.terms[axis] ?? []).filter(t => t !== term);
    const input = { tenantId: c.tenant.id, planId: p.id, revision: p.revision, axis, terms };
    const out = await this.command('fix', input, key => c.ops.planSetPedagogy(input, { idempotencyKey: key }), this.t('inst.plan.saved'));
    // a change of the pedagogy keeps the unsaved phases (S3-02)
    if (out) this.#took(out, this.phases);
  }
}
