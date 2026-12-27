/**
 * #/inst/class/<classId>/copy — copy this class's course to a new term (docs/adr/078; the owner's choice B: a checklist).
 * Into which {classWord} and term (the terms of its calendar), from which term of this one (by default the term it ran
 * in); then what to bring, ticked (its lesson plans, its Roadmaps, its assignments with their rubrics, each counted by
 * plan.preview_copy `parts`) and what never copies, greyed out with a lock (everything about learners); the dates move
 * to the new term (ⓘ: each move and why). Copy: plan.copy_course_to_term, everything as drafts in the teacher's name.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ClassListSpacesOutput, OrgGetCalendarOutput, PlanPreviewCopyOutput } from '../../../../contracts/generated/ops-sdk.ts';
import { COPY_PARTS, type CopyPart } from '../../../../contracts/school-library.ts';
import { icon } from '../../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../../ui/screens/inst/kit.ts';
import { btn, field, muted, row } from '../inst-base.ts';
import { CourseScreen } from './base.ts';

type Space = ClassListSpacesOutput['spaces'][number];
type Term = OrgGetCalendarOutput['periods'][number];
const terms = (c: OrgGetCalendarOutput): readonly Term[] => c.periods.filter(p => p.kind === 'term');

export class CourseCopy extends CourseScreen {
  #data = new InstLoad(this, async ctx => {
    const tenantId = ctx.tenant.id;
    const [space, list] = await Promise.all([
      ctx.ops.classGetSpace({ tenantId, classId: this.classId }),
      ctx.ops.classListSpaces({ tenantId }),
    ]);
    const from = await ctx.ops.orgGetCalendar({ tenantId, ...(space.space.unitId ? { unitId: space.space.unitId } : {}) });
    const targets = list.spaces.filter(s => s.id !== this.classId && (s.teacher || ctx.can('owner', 'admin')));
    this.#to = targets[0]?.id ?? '';
    await this.#target(targets);
    return { space: space.space, targets, fromTerms: terms(from) };
  });
  #to = '';
  #term = '';
  #fromTerm = '';
  #toTerms: readonly Term[] = [];
  #parts = new Set<CopyPart>(COPY_PARTS);
  #preview: PlanPreviewCopyOutput | null = null;
  #previewError: unknown = null;
  #done = '';

  /** the terms of the chosen class's calendar (its unit's and above), the next open one chosen */
  async #target(targets: readonly Space[]): Promise<void> {
    const c = this.ctx,
      to = targets.find(s => s.id === this.#to);
    if (!c || !to) return;
    const cal = await c.ops.orgGetCalendar({ tenantId: c.tenant.id, ...(to.unitId ? { unitId: to.unitId } : {}) });
    this.#toTerms = terms(cal).filter(p => p.status !== 'closed');
    this.#term = this.#toTerms.find(p => p.startsOn > cal.today)?.id ?? this.#toTerms[0]?.id ?? '';
    void this.#look();
  }

  #input(): Parameters<NonNullable<CourseCopy['ctx']>['ops']['planPreviewCopy']>[0] | null {
    const c = this.ctx;
    if (!c || !this.#to || !this.#term || !this.#parts.size) return null;
    return {
      tenantId: c.tenant.id,
      fromClassId: this.classId,
      ...(this.#fromTerm ? { fromTermId: this.#fromTerm } : {}),
      toClassId: this.#to,
      toTermId: this.#term,
      ...(this.#parts.size < COPY_PARTS.length ? { parts: COPY_PARTS.filter(p => this.#parts.has(p)) } : {}),
    };
  }

  async #look(): Promise<void> {
    const c = this.ctx,
      input = this.#input();
    this.#preview = null;
    this.#previewError = null;
    this.requestUpdate();
    if (!c || !input) return;
    try {
      this.#preview = await c.ops.planPreviewCopy(input);
    } catch (e) {
      this.#previewError = e;
    }
    this.requestUpdate();
  }

  async #copy(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      input = this.#input();
    if (!c || !input) return;
    const made = await this.cmd('copy', input, k => c.ops.planCopyCourseToTerm(input, { idempotencyKey: k }));
    if (made) {
      this.#done = made.toClassId;
      c.toast(this.t('inst.course.copy.done'));
      void this.#look();
    }
  }

  #part(p: CopyPart, n: number | null): TemplateResult {
    return html`<label class="ic-check"
      ><input
        type="checkbox"
        name="part"
        value=${p}
        .checked=${this.#parts.has(p)}
        @change=${(e: Event) => {
          if ((e.target as HTMLInputElement).checked) this.#parts.add(p);
          else this.#parts.delete(p);
          void this.#look();
        }}
      />${this.t('inst.course.copy.part.' + p)}${n !== null ? html` <span class="ia-pill">${this.i18n.format.number(n)}</span>` : nothing}</label
    >`;
  }

  #check(pre: PlanPreviewCopyOutput | null): TemplateResult {
    const count = (p: CopyPart): number | null =>
      !pre || !this.#parts.has(p)
        ? null
        : p === 'plans'
          ? pre.plans.length
          : p === 'roadmaps'
            ? pre.roadmaps.length
            : pre.assignments.length;
    const never = pre?.never ?? ['enrolments', 'submissions', 'grades', 'feedback', 'groups'];
    const moved = pre?.assignments ?? [];
    return html`<fieldset class="ia-card">
        <legend>${this.t('inst.course.copy.bring')}</legend>
        ${COPY_PARTS.map(p => this.#part(p, count(p)))}
      </fieldset>
      <fieldset class="ia-card">
        <legend>${this.t('inst.course.copy.never')}</legend>
        ${never.map(
          n =>
            html`<label class="ic-check co-lock"
              ><input type="checkbox" disabled /><span class="ia-ico" aria-hidden="true">${icon('lock')}</span>${this.t(
                'inst.library.never.' + n,
                this.termWords,
              )}</label
            >`,
        )}
      </fieldset>
      ${
        pre
          ? html`<p class="ia-row">
              ${this.t('inst.course.copy.dates', { term: pre.toTerm.name, n: moved.length })}
              ${
                moved.length
                  ? instTip(
                      this.t.bind(this),
                      html`<ul class="co-why">
                        ${moved.map(
                          m =>
                            html`<li>
                              ${m.title}:
                              ${m.from ? this.localDay(m.from) + ' → ' : ''}${this.localDay(m.to)}${
                                m.adjusted ? ` · ${this.t('inst.library.adjusted.' + m.adjusted)}` : ''
                              }
                            </li>`,
                        )}
                      </ul>`,
                    )
                  : nothing
              }
            </p>`
          : nothing
      }
      ${pre?.copiedBefore ? html`<p class="ia-muted" role="status">${this.t('inst.course.copy.before', this.termWords)}</p>` : nothing}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, d => {
      if (!d.targets.length)
        return html`<h1>${this.t('inst.course.copy.title')}</h1>
          ${muted(this.t('inst.course.copy.noTarget', this.termWords))}`;
      const pre = this.#preview;
      return html`<h1>${this.t('inst.course.copy.of', { title: d.space.title })}</h1>
        <form @submit=${(e: Event) => void this.#copy(e)}>
          <div class="ic-two">
            ${field(
              this.t('inst.course.copy.toClass', this.termWords),
              html`<select
                name="toClassId"
                @change=${(e: Event) => {
                  this.#to = (e.target as HTMLSelectElement).value;
                  void this.#target(d.targets);
                }}
              >
                ${d.targets.map(s => html`<option value=${s.id} ?selected=${s.id === this.#to}>${s.title}</option>`)}
              </select>`,
            )}
            ${field(
              this.t('inst.course.copy.toTerm'),
              html`<select
                name="toTermId"
                @change=${(e: Event) => {
                  this.#term = (e.target as HTMLSelectElement).value;
                  void this.#look();
                }}
              >
                ${this.#toTerms.map(p => html`<option value=${p.id} ?selected=${p.id === this.#term}>${p.name}</option>`)}
              </select>`,
            )}
            ${field(
              this.t('inst.course.copy.fromTerm'),
              html`<select
                name="fromTermId"
                @change=${(e: Event) => {
                  this.#fromTerm = (e.target as HTMLSelectElement).value;
                  void this.#look();
                }}
              >
                <option value="">${this.t('inst.course.copy.fromAuto')}</option>
                ${d.fromTerms.map(p => html`<option value=${p.id} ?selected=${p.id === this.#fromTerm}>${p.name}</option>`)}
              </select>`,
            )}
          </div>
          ${!this.#toTerms.length ? muted(this.t('inst.course.copy.noTerm')) : nothing}
          ${this.#previewError ? html`<p class="ia-err" role="alert">${this.explain(this.#previewError)}</p>` : this.#check(pre)}
          ${muted(this.t('inst.course.copy.drafts'))} ${this.failure('copy')}
          ${row(btn(this.t('inst.course.copy.do'), 'copy', undefined, { main: true, off: !!this.busy || !pre || !!pre.copiedBefore }))}
          ${
            this.#done
              ? html`<p role="status">
                  <a href=${c.href('class.space', { classId: this.#done })}>${this.t('inst.course.copy.open', this.termWords)}</a>
                </p>`
              : nothing
          }
        </form>`;
    });
    return html`<section class="ia-page ia-class ia-course co-copy">${body}</section>`;
  }
}
