/**
 * #/inst/class/<classId>/syllabus — the class's syllabus with dates (docs/adr/080; the owner's choice A: a dated list,
 * each step editable for those whose role allows it, in an overlay like option C). Each Roadmap the class follows as its
 * syllabus (plan.get_syllabus): its steps by date, each with when its material opens, in the school's time zone. Its
 * teachers and the managers change a step (✎): the day it is taught (plan.schedule_steps) and when it opens
 * (plan.schedule_release, or at once); in the ⋮ menu: set the dates from the timetable (spread over the lessons) and
 * make a Roadmap of the class its syllabus, naming its steps (plan.attach_roadmap). Learners read it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ClassGetSpaceOutput, PlanGetSyllabusOutput } from '../../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../../ui/kit/icons.ts';
import { InstLoad, instMenu, instTip, type InstMenuItem } from '../../../../ui/screens/inst/kit.ts';
import { btn, field, muted, row } from '../inst-base.ts';
import { CourseScreen, overlay, pill } from './base.ts';
import { localParts, stepsFromLines } from './model.ts';

type Syllabus = PlanGetSyllabusOutput['syllabi'][number];
type Step = Syllabus['steps'][number];
type Dlg = { readonly kind: 'step'; readonly s: Syllabus; readonly step: Step } | { readonly kind: 'attach' } | null;

export class CourseSyllabus extends CourseScreen {
  #data = new InstLoad(this, async ctx => {
    const q = { tenantId: ctx.tenant.id, classId: this.classId };
    const [syl, space] = await Promise.all([ctx.ops.planGetSyllabus(q), ctx.ops.classGetSpace(q)]);
    return { syl, space };
  });
  #dlg: Dlg = null;
  #roadmap = '';

  #close = (): void => {
    this.#dlg = null;
    this.requestUpdate();
  };

  async #saveStep(e: Event, s: Syllabus, step: Step, zone: string): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      f = e.target as HTMLFormElement;
    if (!c) return;
    const t = c.tenant.id,
      classId = this.classId;
    const on = CourseScreen.field(f, 'on'),
      day = CourseScreen.field(f, 'openDay'),
      at = CourseScreen.field(f, 'openAt');
    const box = f.elements.namedItem('now');
    const now = box instanceof HTMLInputElement && box.checked;
    const before = step.opensAt ? localParts(step.opensAt, zone) : null;
    const input = { on, day, at, now };
    const done = await this.cmd('step', input, async k => {
      if (on !== (step.on ?? ''))
        await c.ops.planScheduleSteps(
          { tenantId: t, classId, roadmapId: s.roadmapId, revision: s.revision, steps: [{ stepId: step.stepId, on: on || null }] },
          { idempotencyKey: k + '-d' },
        );
      if (now && step.opensAt)
        await c.ops.planScheduleRelease(
          { tenantId: t, classId, roadmapId: s.roadmapId, stepId: step.stepId, clear: true },
          { idempotencyKey: k },
        );
      else if (!now && day && at && (day !== before?.day || at !== before.time))
        await c.ops.planScheduleRelease(
          { tenantId: t, classId, roadmapId: s.roadmapId, stepId: step.stepId, on: day, at },
          { idempotencyKey: k },
        );
      return true;
    });
    if (done) {
      c.toast(this.t('inst.course.syl.saved'));
      this.#close();
      void this.#data.reload();
    }
  }

  async #spread(s: Syllabus, today: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, classId: this.classId, roadmapId: s.roadmapId, revision: s.revision, spread: { from: today } };
    const r = await this.cmd('spread', input, k => c.ops.planScheduleSteps(input, { idempotencyKey: k }));
    if (r) {
      c.toast(this.t('inst.course.syl.spread', { n: r.dated ?? 0, left: r.left ?? 0 }));
      void this.#data.reload();
    }
  }

  async #attach(e: Event, syl: PlanGetSyllabusOutput): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      f = e.target as HTMLFormElement;
    if (!c) return;
    const roadmapId = CourseScreen.field(f, 'roadmapId');
    const was = syl.syllabi.find(s => s.roadmapId === roadmapId);
    const steps = stepsFromLines(CourseScreen.field(f, 'steps'), was?.steps ?? []);
    const input = { tenantId: c.tenant.id, classId: this.classId, roadmapId, revision: was?.revision ?? 0, steps: [...steps] };
    if (await this.cmd('attach', input, k => c.ops.planAttachRoadmap(input, { idempotencyKey: k }))) {
      c.toast(this.t('inst.course.syl.attached'));
      this.#close();
      void this.#data.reload();
    }
  }

  #status(step: Step, zone: string): TemplateResult {
    if (step.open) return pill(this.t('inst.course.syl.open'), 'ok');
    if (step.opensAt) {
      const p = localParts(step.opensAt, zone);
      return pill(this.t('inst.course.syl.opens', { day: this.localDay(p.day, 'weekday'), time: p.time }), '');
    }
    return pill(this.t('inst.course.syl.closed'), 'plain');
  }

  #list(s: Syllabus, zone: string, runs: boolean, many: boolean): TemplateResult {
    const steps = [...s.steps].sort((a, b) => (a.on ?? '9999').localeCompare(b.on ?? '9999') || a.position - b.position);
    return html`<section aria-label=${s.title}>
      ${many ? html`<h2>${s.title}</h2>` : nothing}
      <ul class="ia-list">
        ${steps.map(
          step =>
            html`<li class="ia-item" data-step=${step.stepId}>
              <span class="co-split"
                ><b>${step.on ? this.localDay(step.on, 'weekday') + ' · ' : ''}${step.title}</b
                ><span class="ia-row"
                  >${this.#status(step, zone)}${
                    runs
                      ? html`<button
                          type="button"
                          class="ia-btn co-edit"
                          aria-label=${this.t('inst.course.syl.edit', { step: step.title })}
                          @click=${() => {
                            this.#dlg = { kind: 'step', s, step };
                            this.requestUpdate();
                          }}
                        >
                          ${icon('edit')}
                        </button>`
                      : nothing
                  }</span
                ></span
              >
              ${step.on ? nothing : muted(this.t('inst.course.syl.noDay'))}
            </li>`,
        )}
      </ul>
    </section>`;
  }

  #dialog(d: { syl: PlanGetSyllabusOutput; space: ClassGetSpaceOutput }): TemplateResult {
    const g = this.#dlg,
      zone = d.syl.timeZone,
      off = !!this.busy;
    if (g?.kind === 'step') {
      const p = g.step.opensAt ? localParts(g.step.opensAt, zone) : null;
      return overlay(
        this.t('inst.course.syl.editTitle', { step: g.step.title }),
        true,
        this.#close,
        html`<form class="ia-class ia-course" @submit=${(e: Event) => void this.#saveStep(e, g.s, g.step, zone)}>
          ${field(this.t('inst.course.syl.day'), html`<input type="date" name="on" .value=${g.step.on ?? ''} />`)}
          <div class="ic-two">
            ${field(this.t('inst.course.syl.openDay'), html`<input type="date" name="openDay" .value=${p?.day ?? g.step.on ?? ''} />`)}
            ${field(this.t('inst.course.syl.openAt'), html`<input type="time" name="openAt" .value=${p?.time ?? '08:00'} />`)}
          </div>
          <label class="ic-check"><input type="checkbox" name="now" ?checked=${g.step.open} />${this.t('inst.course.syl.now')}</label>
          ${muted(this.t('inst.course.syl.zone', { zone }))} ${this.failure('step')}
          ${row(btn(this.t('inst.course.syl.save'), 'check', undefined, { main: true, off }))}
        </form>`,
      );
    }
    const roadmaps = d.space.roadmaps;
    const pick = this.#roadmap || roadmaps[0]?.roadmapId || '';
    const was = d.syl.syllabi.find(s => s.roadmapId === pick);
    return overlay(
      this.t('inst.course.syl.attach'),
      g?.kind === 'attach',
      this.#close,
      html`<form class="ia-class ia-course" @submit=${(e: Event) => void this.#attach(e, d.syl)}>
        ${field(
          this.t('inst.course.syl.roadmap'),
          html`<select
            name="roadmapId"
            @change=${(e: Event) => {
              this.#roadmap = (e.target as HTMLSelectElement).value;
              this.requestUpdate();
            }}
          >
            ${roadmaps.map(r => html`<option value=${r.roadmapId} ?selected=${r.roadmapId === pick}>${r.title}</option>`)}
          </select>`,
        )}
        ${field(
          this.t('inst.course.syl.steps'),
          html`<textarea name="steps" required rows="6" .value=${was ? was.steps.map(s => s.title).join('\n') : ''}></textarea>`,
        )}
        ${muted(this.t('inst.course.syl.stepsHint'))} ${this.failure('attach')}
        ${row(btn(this.t('inst.course.syl.attachDo'), 'check', undefined, { main: true, off }))}
      </form>`,
    );
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, d => {
      const runs = d.space.space.teacher || c.can('owner', 'admin');
      const zone = d.syl.timeZone;
      const menu: InstMenuItem[] = runs
        ? [
            ...d.syl.syllabi.map(s => ({
              label: this.t('inst.course.syl.spreadDo', { title: s.title }),
              icon: 'today' as const,
              run: () => void this.#spread(s, d.syl.today),
            })),
            ...(d.space.roadmaps.length
              ? [
                  {
                    label: this.t('inst.course.syl.attach'),
                    icon: 'map' as const,
                    run: () => {
                      this.#dlg = { kind: 'attach' };
                      this.requestUpdate();
                    },
                  },
                ]
              : []),
          ]
        : [];
      return html`<div class="ia-head">
          <h1>${this.t('inst.course.syl.of', { title: d.space.space.title })}</h1>
          ${menu.length ? instMenu(this.t('inst.course.syl.actions'), menu) : nothing}
        </div>
        ${this.failure('spread')}
        ${
          d.syl.syllabi.length
            ? d.syl.syllabi.map(s => this.#list(s, zone, runs, d.syl.syllabi.length > 1))
            : muted(this.t(runs ? 'inst.course.syl.emptyTeacher' : 'inst.course.syl.empty'))
        }
        <p class="ia-row ia-muted">
          ${this.t('inst.course.syl.zone', { zone })} ${instTip(this.t.bind(this), this.t('inst.course.syl.zoneTip'))}
        </p>
        ${runs ? this.#dialog(d) : nothing}`;
    });
    return html`<section class="ia-page ia-class ia-course co-syllabus">${body}</section>`;
  }
}
