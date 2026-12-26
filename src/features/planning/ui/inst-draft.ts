/**
 * #/inst/teaching/plans/:planId/draft — reviewing Claude's draft of a lesson plan (docs/adr/061; phase 3 choice B "Your
 * plan beside the draft"): part by part (title, minutes, each phase, the outcomes, each axis of the pedagogy) what you
 * have — your plan of the same class, a draft or the published plan the draft replaces (round 4 R4-10), or another you
 * pick — beside what Claude proposes, with Take or Keep mine per part.
 * A part where Claude proposes nothing keeps yours and asks nothing; where you have nothing, the choice is "Add Claude's"
 * or "Leave out"; "Take all" and "Keep all mine" decide every part at once (phase-3 review S3-07).
 * Save (once every part is decided) writes the result into the draft (plan.update_lesson_plan, plan.set_pedagogy), which
 * keeps its mark; nothing reaches the learners until a person publishes it (the plan's page: "Approve and publish", which
 * opens only once the review was saved here, or found nothing to decide: S3-01). Once saved, it offers in place to
 * archive the plan it was compared with when that is a draft of the person's own, so the two do not stay side by side in
 * the lists and counts (S3-05); a published plan is never offered for archiving here (it was taught).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { PlanGetDraftOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import {
  btn,
  CatalogWords,
  ExerciseNames,
  hasUnsavedPhases,
  kindOf,
  markDraftReviewed,
  minePlans,
  phasesInput,
  planTerms,
  PlanScreen,
  type AxisId,
  type Phase,
  type Plan,
} from './inst-plan-kit.ts';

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
    shelved: { state: true },
    teaches: { state: true },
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
  /** the plan compared with, archived after the review (S3-05; '' none) */
  declare shelved: string;
  /** the person teaches the draft's class (with its author, the one who may publish it: ADR 061 S3-08) */
  declare teaches: boolean;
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
    this.shelved = '';
    this.teaches = false;
    this.failed = null;
    this.drawn = 0;
  }

  /** archives the plan the draft was compared with (S3-05): out of the lists, the counts and the coverage */
  async #shelve(m: Plan): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, planId: m.id };
    const out = await this.command(
      'shelve',
      input,
      key => c.ops.planArchiveLessonPlan(input, { idempotencyKey: key }),
      this.t('inst.plan.ai.shelved', { title: m.title }),
    );
    if (out) this.shelved = m.id;
  }

  /** after the review was saved: offer to archive the plan it was compared with */
  #offer(): TemplateResult | typeof nothing {
    const m = this.#mine;
    // only a draft of the person's own is offered to archive (S3R3-04)
    if (!this.saved || m?.status !== 'draft' || m.madeBy !== this.ctx?.person) return nothing;
    if (this.shelved === m.id)
      return html`<p class="ia-card lp-shelved" role="status">${this.t('inst.plan.ai.shelved', { title: m.title })}</p>`;
    return html`<div class="ia-card lp-shelve" role="group" aria-label=${this.t('inst.plan.ai.shelve', { title: m.title })}>
      <p>${this.t('inst.plan.ai.shelveWhy', { title: m.title })}</p>
      ${this.errOf('shelve')}
      <div class="ia-actions">
        ${btn(this.t('inst.plan.ai.shelve', { title: m.title }), 'vault', () => void this.#shelve(m), { cls: 'lp-shelvebtn', disabled: !!this.busy })}
      </div>
    </div>`;
  }

  override willUpdate(): void {
    const c = this.ctx;
    if (!c || c === this.#for) return;
    this.#for = c;
    this.#cat = CatalogWords.of(c);
    void this.#load(c);
  }

  #names = new ExerciseNames();

  async #load(c: InstContext): Promise<void> {
    const tenantId = c.tenant.id;
    this.failed = null;
    try {
      const [draft, plans, own, outcomes] = await Promise.all([
        c.ops.planGetDraft({ tenantId, planId: c.params['planId'] ?? '' }),
        c.ops.planListLessonPlans({ tenantId, limit: 200 }).then(r => r.plans),
        // what the draft is set beside: the person's own drafts and published plans, chosen by the server, every page
        // (round 3 S3R3-04; round 4 R4-10: the published plan a draft for a lesson taught again replaces)
        minePlans(c, {}).catch(() => [] as Plan[]),
        c.ops.planListOutcomes({ tenantId, limit: 200 }).then(
          r => r.outcomes,
          () => [],
        ),
      ]);
      const space = draft.plan.classId
        ? await c.ops.classGetSpace({ tenantId, classId: draft.plan.classId }).then(
            r => r.space,
            () => null,
          )
        : null;
      this.teaches = space?.teacher ?? false;
      this.#outcomes = new Map(outcomes.map(o => [o.id, o.text]));
      // only the person's own plans of the draft's class (none of another teacher: S3R3-04): their drafts, never another
      // of Claude's pending review, and their published plans (R4-10), which the draft may replace
      this.plans = own.filter(
        p =>
          p.id !== draft.plan.id &&
          p.madeBy === c.person &&
          p.classId === draft.plan.classId &&
          (p.status === 'published' || (p.status === 'draft' && !p.aiDrafted)),
      );
      // beside it by default: only a plan known to be for the same lesson (the lesson taught again); else none, so the
      // review never sets Claude's draft beside an unrelated plan and then offers to archive it
      this.base = (draft.plan.reteachId ? this.plans.find(p => p.reteachId === draft.plan.reteachId) : undefined)?.id ?? '';
      this.#names = new ExerciseNames().add([draft.plan, ...plans]);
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
    const items = (ph.items ?? []).map(x => this.#names.name(x));
    return [
      `${ph.title} · ${this.t('inst.plan.minutes', { n: ph.minutes })}`,
      ph.text ?? '',
      items.length ? `${this.t('inst.plan.items', { n: items.length })}: ${items.join(', ')}` : '',
    ]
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
    // a part where both say the same needs no decision, nor one where Claude proposes nothing (yours stays: S3-07)
    return parts.filter(p => p.yours !== p.proposed && p.proposed !== NONE);
  }

  async #save(d: Plan, parts: readonly Part[]): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const m = this.#mine;
    // a part not asked (Claude proposes nothing there) keeps yours
    const asked = new Set(parts.map(p => p.id));
    const keep = (id: string): boolean => this.choices.get(id) === 'mine' || !asked.has(id);
    const phases: Phase[] = [];
    const n = Math.max(d.phases.length, m?.phases.length ?? 0);
    for (let i = 0; i < n; i++) {
      const id = 'phase:' + String(i);
      const ph = keep(id) && m?.phases[i] ? m.phases[i] : d.phases[i];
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
    // the axes where yours stays: those you kept, and those where Claude proposes nothing while you have terms
    const axes = new Set([...parts.map(p => p.id), ...(m ? planTerms(m).map(t => 'axis:' + t.axis) : [])]);
    for (const id of axes) {
      if (!id.startsWith('axis:') || !keep(id) || !m) continue;
      const axis = id.slice(5) as AxisId;
      const cur: Plan = plan;
      const mine: readonly string[] = m.pedagogy?.terms[axis] ?? [];
      const now: readonly string[] = cur.pedagogy?.terms[axis] ?? [];
      if (mine.length === now.length && mine.every(t => now.includes(t))) continue;
      const sp = { tenantId: c.tenant.id, planId: cur.id, revision: cur.revision, axis, terms: [...mine] };
      const next: Plan | null = await this.command('save', sp, key => c.ops.planSetPedagogy(sp, { idempotencyKey: key }));
      if (!next) break;
      plan = next;
    }
    this.draft = this.draft ? { ...this.draft, plan } : null;
    // what was taken stays taken: those parts still differ from your plan, and are decided
    this.choices = new Map([...this.choices].filter(([, v]) => v === 'take'));
    this.saved = true;
    markDraftReviewed(c, plan);
    c.toast(this.t('inst.plan.ai.saved'));
  }

  /** every part at once: all Claude's, or all yours */
  #all(parts: readonly Part[], v: Choice): void {
    this.choices = new Map(parts.map(p => [p.id, v]));
    this.saved = false;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const d = this.draft;
    return html`<section class="ia-page ia-plan">
      ${
        this.failed
          ? this.readFailure(this.failed, 'inst.plan.ai.none', () => void this.#load(c))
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
    // nothing to decide: the review is done by reading it
    if (!done && !parts.length) markDraftReviewed(c, p);
    // another teacher's draft by Claude: a manager reviews and changes it; its author or the class's teacher publishes it
    // (ADR 061 S3-08), so the page says that, as the editor does, never "until you publish it" (S3R3-07)
    const notYours = !done && p.madeBy !== c.person && !this.teaches;
    return html`<div class="ia-head">
        <h1>${this.t('inst.plan.ai.title')}</h1>
        <span class="ia-pill lp-ai">${icon('spark')}${this.t('inst.plan.status.ai')}</span>
      </div>
      ${
        notYours
          ? html`<p class="lp-note lp-notyours" role="note">${icon('lock')}<span>${this.t('inst.plan.ai.notYours')}</span></p>`
          : html`<p class="lp-note" role="note">${icon('lock')}<span>${this.t('inst.plan.ai.note')}</span></p>`
      }
      ${
        // the editor keeps unsaved phases of this draft: Save here changes the draft, and the editor then asks what to do
        // with them (S3R3-02)
        !done && hasUnsavedPhases(c, p.id)
          ? html`<p class="lp-note lp-unsavedhere" role="note">${icon('edit')}<span>${this.t('inst.plan.ai.unsavedThere')}</span></p>`
          : nothing
      }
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
          ${this.plans.map(
            x =>
              html`<option value=${x.id} ?selected=${x.id === this.base}>
                ${x.status === 'published' ? `${x.title} · ${this.t('inst.plan.status.published')}` : x.title}
              </option>`,
          )}
        </select></label
      >
      ${
        done || !parts.length
          ? nothing
          : html`<div class="ia-actions lp-allparts" role="group" aria-label=${this.t('inst.plan.ai.allParts')}>
              ${btn(
                this.t('inst.plan.ai.takeAll'),
                'check',
                () => {
                  this.#all(parts, 'take');
                },
                { cls: 'lp-sm lp-takeall' },
              )}
              ${btn(
                this.t('inst.plan.ai.keepAll'),
                'close',
                () => {
                  this.#all(parts, 'mine');
                },
                { cls: 'lp-sm lp-keepall' },
              )}
            </div>`
      }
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
                disabled: !decided || this.saved || !!this.busy,
              })
        }
        <a
          class="ia-btn ${this.saved || !parts.length ? 'lp-main' : ''} lp-toplan"
          href=${c.href('teach.plan', { planId: p.id }, { tab: 'check' })}
          >${icon('forward')}<span
            >${this.t(done ? 'inst.plan.ai.open' : notYours ? 'inst.plan.ai.backToPlan' : 'inst.plan.ai.checkPublish')}</span
          ></a
        >
      </div>
      ${this.#offer()}
      ${!done && !decided && parts.length ? html`<p class="ia-muted">${this.t('inst.plan.ai.decideAll', { n: parts.filter(x => !this.choices.has(x.id)).length })}</p>` : nothing}`;
  }

  #part(x: Part, done: boolean): TemplateResult {
    const ch = this.choices.get(x.id);
    const set = (v: Choice): void => {
      this.choices = new Map(this.choices).set(x.id, v);
      this.saved = false;
    };
    return html`<li class="ia-card lp-part" data-part=${x.id}>
      <span class="lp-split"
        ><h2>${x.label}</h2>
        <span class="ia-pill ${ch === 'take' ? 'lp-ok' : ch === 'mine' ? '' : 'lp-warn'}"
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
                ${icon('check')}<span>${this.t(x.yours === NONE ? 'inst.plan.ai.add' : 'inst.plan.ai.take')}</span>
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
