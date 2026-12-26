/**
 * #/inst/teaching/training/reflect — reflecting on a lesson (docs/adr/099), the teacher's own: two taps (how it went, what
 * next time) and a private note if they like (tdev.record_reflection), on the lessons they taught lately
 * (tdev.list_taught_lessons) or on one of their lesson plans with the day it was taught (a tutor's lessons are not
 * attendance lessons).
 *
 * The owner's layout (phase 6 choices, "A · From Today, in a sheet"): an ended lesson shows Reflect, and a sheet opens with
 * the two questions and the note. The same element is a part of Today (docs/adr/073 §Today, `data-place="today"`): there
 * it lists only today's lessons not yet reflected on, under a small heading, and draws nothing when there are none.
 * On its own page: the lessons waiting, then those reflected on (each can be changed: the reflection is replaced), and
 * "A lesson plan instead".
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { TdevListTaughtLessonsOutput, PlanListLessonPlansOutput } from '../../../contracts/generated/ops-sdk.ts';
import { REFLECTION_NEXT, REFLECTION_WENT, MAX_REFLECTION_NOTE } from '../../../contracts/tdev-reflection.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import { btn, muted, row } from './inst-base.ts';
import { Train6Screen } from './inst-home-kit.ts';

type Lesson = TdevListTaughtLessonsOutput['lessons'][number];
type Went = (typeof REFLECTION_WENT)[number];
type Next = (typeof REFLECTION_NEXT)[number];
type Plan = PlanListLessonPlansOutput['plans'][number];

/** what the sheet is open on: a lesson, or a plan (chosen in the sheet) */
type Target = { readonly kind: 'lesson'; readonly lesson: Lesson } | { readonly kind: 'plan' };

/** the start of today on this device, as epoch ms */
const startOfToday = (now: number): number => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
/** a day (yyyy-mm-dd) on this device */
const localDay = (t: number): string => {
  const d = new Date(t);
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export class TrainingReflect extends Train6Screen {
  #data = new InstLoad(this, ctx => ctx.ops.tdevListTaughtLessons({ tenantId: ctx.tenant.id, ...(this.#today ? { days: 1 } : {}) }));
  #plans: Promise<readonly Plan[]> | null = null;
  #planList: readonly Plan[] | null = null;
  #target: Target | null = null;
  #went: Went | null = null;
  #next: Next | null = null;
  #note = '';
  #planId = '';
  #day = '';

  /** drawn on Today (a part of the overview) rather than as its own page */
  get #today(): boolean {
    return this.dataset['place'] === 'today';
  }

  #open(target: Target): void {
    const r = target.kind === 'lesson' ? target.lesson.reflection : undefined;
    this.#target = target;
    this.#went = r?.went ?? null;
    this.#next = r?.next ?? null;
    this.#note = r?.note ?? '';
    this.#planId = '';
    this.#day = localDay(this.services.clock.now());
    if (target.kind === 'plan') this.#readPlans();
    this.requestUpdate();
  }

  #readPlans(): void {
    const c = this.ctx;
    if (!c || this.#plans) return;
    this.#plans = c.ops.planListLessonPlans({ tenantId: c.tenant.id, mine: true, limit: 50 }).then(
      r => r.plans.filter(p => p.status !== 'discarded'),
      () => {
        this.#plans = null;
        return [];
      },
    );
    void this.#plans.then(list => {
      this.#planList = list;
      this.requestUpdate();
    });
  }

  async #save(): Promise<void> {
    const c = this.ctx;
    const t = this.#target;
    if (!c || !t || !this.#went || !this.#next) return;
    const note = this.#note.trim();
    const base = { tenantId: c.tenant.id, went: this.#went, next: this.#next, ...(note ? { note } : {}) };
    let input;
    if (t.kind === 'lesson') {
      const r = t.lesson.reflection;
      input = { ...base, lessonId: t.lesson.lessonId, ...(r ? { expectedRevision: r.revision } : {}) };
    } else {
      if (!this.#planId) return;
      const today = this.#day === localDay(this.services.clock.now());
      // a day before today: taught at noon that day, on this device
      input = {
        ...base,
        planId: this.#planId,
        ...(today || !this.#day ? {} : { taughtAt: new Date(this.#day + 'T12:00:00').toISOString() }),
      };
    }
    const done = await this.run(
      'reflect',
      input,
      idempotencyKey => c.ops.tdevRecordReflection(input, { idempotencyKey }),
      () => void this.#save(),
    );
    if (!done) return;
    this.#target = null;
    c.toast(this.t('inst.tdev.t6home.reflect.saved'));
    await this.#data.reload();
  }

  protected override reloadData(): void {
    void this.#data.reload();
  }

  #taps<V extends string>(
    name: string,
    legend: string,
    values: readonly V[],
    key: string,
    chosen: V | null,
    pick: (v: V) => void,
  ): TemplateResult {
    return html`<fieldset class="it6-tapset">
      <legend>${legend}</legend>
      <div class="it6-taps">
        ${values.map(
          v =>
            html`<label
              ><input
                type="radio"
                name=${name}
                value=${v}
                .checked=${chosen === v}
                @change=${() => {
                  pick(v);
                  this.requestUpdate();
                }}
              />${this.t(key + v)}</label
            >`,
        )}
      </div>
    </fieldset>`;
  }

  #sheet(): TemplateResult | typeof nothing {
    const t = this.#target;
    if (!t) return nothing;
    const heading =
      t.kind === 'lesson'
        ? this.t('inst.tdev.t6home.reflect.on', {
            lesson: t.lesson.classTitle || t.lesson.title || '',
            when: this.day(t.lesson.startsAt, true),
          })
        : this.t('inst.tdev.t6home.reflect.onPlan');
    const plans = this.#planList;
    const ready = !!this.#went && !!this.#next && (t.kind === 'lesson' || !!this.#planId);
    return html`<noema-dialog
      placement="sheet"
      heading=${heading}
      .open=${true}
      @noema-close=${() => {
        this.#target = null;
        this.requestUpdate();
      }}
    >
      <form
        class="ia-training it6 it6-sheet"
        @submit=${(e: Event) => {
          e.preventDefault();
          void this.#save();
        }}
      >
        <span class="ia-pill it-private"
          ><span class="ia-ico" aria-hidden="true">${icon('lock')}</span> ${this.t('inst.tdev.private')}</span
        >
        ${
          t.kind === 'plan'
            ? html`<label class="it-field"
                  >${this.t('inst.tdev.t6home.reflect.plan')}
                  <select
                    name="plan"
                    required
                    @change=${(e: Event) => {
                      this.#planId = (e.target as HTMLSelectElement).value;
                      this.requestUpdate();
                    }}
                  >
                    <option value="">${plans === null ? this.t('inst.state.loading') : this.t('inst.tdev.t6home.reflect.pickPlan')}</option>
                    ${(plans ?? []).map(p => html`<option value=${p.id} ?selected=${p.id === this.#planId}>${p.title}</option>`)}
                  </select></label
                >
                ${plans !== null && !plans.length ? muted(this.t('inst.tdev.t6home.reflect.noPlans')) : nothing}
                <label class="it-field"
                  >${this.t('inst.tdev.t6home.reflect.day')}
                  <input
                    type="date"
                    name="day"
                    max=${localDay(this.services.clock.now())}
                    .value=${this.#day}
                    @change=${(e: Event) => {
                      this.#day = (e.target as HTMLInputElement).value;
                    }}
                /></label>`
            : nothing
        }
        ${this.#taps('went', this.t('inst.tdev.reflection.ask.went'), REFLECTION_WENT, 'inst.tdev.reflection.went.', this.#went, v => (this.#went = v))}
        ${this.#taps('next', this.t('inst.tdev.reflection.ask.next'), REFLECTION_NEXT, 'inst.tdev.reflection.next.', this.#next, v => (this.#next = v))}
        <details ?open=${!!this.#note}>
          <summary>${this.t('inst.tdev.t6home.reflect.addNote')}</summary>
          <label class="it-field"
            ><span>${this.t('inst.tdev.reflection.note')} ${instTip(this.t.bind(this), this.t('inst.tdev.t6home.reflect.noteTip'))}</span>
            <textarea
              name="note"
              maxlength=${MAX_REFLECTION_NOTE}
              .value=${this.#note}
              @input=${(e: Event) => {
                this.#note = (e.target as HTMLTextAreaElement).value;
              }}
            ></textarea>
          </label>
        </details>
        ${this.failure('reflect')}
        ${row(btn(this.t('inst.tdev.t6home.reflect.save'), 'check', undefined, { main: true, off: !ready || !!this.busy }))}
      </form>
    </noema-dialog>`;
  }

  #lesson(l: Lesson): TemplateResult {
    const r = l.reflection;
    const when = this.day(l.startsAt, true);
    return html`<li class="ia-item it6-lesson" data-lesson=${l.lessonId}>
      <span
        ><b>${l.classTitle || l.title}</b
        ><span class="ia-muted"
          >${[
            when,
            l.classTitle && l.title ? l.title : '',
            r
              ? this.t('inst.tdev.t6home.reflect.taps', {
                  went: this.t('inst.tdev.reflection.went.' + r.went),
                  next: this.t('inst.tdev.reflection.next.' + r.next),
                })
              : '',
          ]
            .filter(Boolean)
            .join(' · ')}</span
        ></span
      >
      ${btn(
        r ? this.t('inst.tdev.t6home.reflect.change') : this.t('inst.tdev.t6home.reflect.do'),
        r ? 'edit' : 'bulb',
        () => {
          this.#open({ kind: 'lesson', lesson: l });
        },
        { cls: 'it-sm it6-reflect', main: !r },
      )}
    </li>`;
  }

  #todayPart(d: TdevListTaughtLessonsOutput): TemplateResult | typeof nothing {
    const since = startOfToday(this.services.clock.now());
    const list = d.lessons.filter(l => Date.parse(l.startsAt) >= since && !l.reflection);
    if (!list.length && !this.#target) return nothing;
    return html`<section class="ia-training it6 it6-today" aria-labelledby="it6-today-h">
      <h2 id="it6-today-h">${this.t('inst.tdev.t6home.today.title')}</h2>
      <ul class="ia-list">
        ${list.map(l => this.#lesson(l))}
      </ul>
      ${this.#sheet()}
    </section>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    if (this.#today) {
      // a part of Today: nothing while it loads, fails or has nothing to say
      const v = this.#data.value;
      return v && !this.switchedOff ? html`${this.#todayPart(v)}` : html``;
    }
    return html`<section class="ia-page ia-training it6 it6-reflect-page">
      ${this.head(this.t('inst.tdev.t6home.reflect.title'))}
      ${this.show(this.#data, d => {
        const waiting = d.lessons.filter(l => !l.reflection);
        const done = d.lessons.filter(l => l.reflection);
        return html`<section aria-labelledby="it6-wait-h">
            <h2 id="it6-wait-h">${this.t('inst.tdev.t6home.reflect.waiting', { n: waiting.length })}</h2>
            ${
              waiting.length
                ? html`<ul class="ia-list">
                    ${waiting.map(l => this.#lesson(l))}
                  </ul>`
                : muted(
                    html`${this.t('inst.tdev.t6home.reflect.none')}
                    ${instTip(this.t.bind(this), this.t('inst.tdev.t6home.reflect.noneTip'))}`,
                  )
            }
          </section>
          ${row(
            btn(
              this.t('inst.tdev.t6home.reflect.planInstead'),
              'doc',
              () => {
                this.#open({ kind: 'plan' });
              },
              { cls: 'it6-on-plan' },
            ),
          )}
          ${
            done.length
              ? html`<details>
                  <summary>${this.t('inst.tdev.t6home.reflect.done', { n: done.length })}</summary>
                  <ul class="ia-list">
                    ${done.map(l => this.#lesson(l))}
                  </ul>
                </details>`
              : nothing
          }
          ${this.#sheet()}`;
      })}
    </section>`;
  }
}
