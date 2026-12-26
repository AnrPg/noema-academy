/**
 * #/inst/prog/registrations — the office's view of the term's registrations (docs/adr/094, 100). The owner chose Fill per
 * section (A) and asked for Students with problems (B) and the Requests queue (C) as well: each section's seats and its
 * waiting list; the learners whose term needs a look (over their ECTS, waiting, nothing yet, two sections at once); the
 * waiting requests oldest first, with Offer the free places (enrol.promote_from_waitlist) and Offer or Decline one
 * (enrol.decide_application).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { EnrolListApplicationsOutput, EnrolListRegistrationsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instEmpty, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { clash, loadCatalogue, ProgScreen, type Catalogue, type Section } from './inst-prog-kit.ts';

type Learner = EnrolListRegistrationsOutput['learners'][number];
type Application = EnrolListApplicationsOutput['applications'][number];
type Problem = 'over' | 'waiting' | 'none' | 'clash';

export class ProgRegistrations extends ProgScreen {
  #cmd = new InstCommand(this);
  #data = new InstLoad(this, async ctx => {
    const tenantId = ctx.tenant.id;
    const [cat, regs, apps] = await Promise.all([
      loadCatalogue(ctx),
      ctx.ops.enrolListRegistrations({ tenantId }),
      ctx.ops.enrolListApplications({ tenantId }),
    ]);
    const queue = apps.applications.filter(a => a.kind === 'registration' && (a.status === 'waitlisted' || a.status === 'submitted'));
    await ctx.people.load([...regs.learners.map(l => l.personId), ...queue.map(a => a.applicantId)]);
    return { cat, learners: regs.learners, queue };
  });

  #who(c: InstContext, id: string): string {
    return personName(c, (k, p) => this.t(k, p), id);
  }

  #course(cat: Catalogue, s: Section | undefined): string {
    const c = s ? cat.byId.get(s.courseId) : undefined;
    return c ? `${c.code} · ${c.title}` : (s?.title ?? '');
  }

  #fill(cat: Catalogue, queue: readonly Application[]): TemplateResult {
    const secs = [...cat.sections].sort((a, b) => b.taken / (b.places || 1) - a.taken / (a.places || 1));
    return html`<ul class="ia-list">
      ${secs.map(s => {
        const waiting = queue.filter(a => a.classId === s.classId).length;
        return html`<li class="ia-item" data-fill=${s.classId}>
          <span class="ia-row"><b>${this.#course(cat, s)}</b><span class="ia-muted">${s.title}</span></span>
          <meter
            class="pg-meter"
            min="0"
            max=${Math.max(1, s.places)}
            .value=${s.taken}
            high=${Math.max(1, s.places) * 0.9}
            aria-label=${this.p('regs.taken', { n: s.taken, of: s.places })}
          ></meter>
          <span class="pg-meta">
            <span>${this.p('regs.taken', { n: s.taken, of: s.places })}</span>
            ${waiting ? html`<span class="ia-pill pg-waiting">${this.p('regs.waiting', { n: waiting })}</span>` : nothing}
            ${s.taken >= s.places ? html`<span>${this.p('regs.whenFull', { policy: this.p('window.policy.' + s.policy) })}</span>` : nothing}
          </span>
        </li>`;
      })}
    </ul>`;
  }

  #problems(cat: Catalogue, l: Learner): Problem[] {
    const out: Problem[] = [];
    if (l.limit && l.ects > l.limit) out.push('over');
    if (l.waiting.length) out.push('waiting');
    if (!l.sections.length && !l.waiting.length) out.push('none');
    const mine = l.sections.map(x => cat.sections.find(s => s.classId === x.classId)).filter((s): s is Section => !!s);
    if (mine.some(a => mine.some(b => clash(a, b)))) out.push('clash');
    return out;
  }

  #students(c: InstContext, cat: Catalogue, learners: readonly Learner[]): TemplateResult {
    const rows = learners.map(l => ({ l, problems: this.#problems(cat, l) })).filter(x => x.problems.length);
    return rows.length
      ? html`<ul class="ia-list">
          ${rows.map(
            ({ l, problems }) =>
              html`<li class="ia-item" data-learner=${l.personId}>
                <span class="ia-row"
                  ><b>${this.#who(c, l.personId)}</b
                  ><span class="ia-muted"
                    >${this.p('regs.ects', { n: this.i18n.format.number(l.ects), of: this.i18n.format.number(l.limit) })}</span
                  ></span
                >
                <span class="ia-row">
                  ${problems.map(p => html`<span class="ia-pill ${p === 'waiting' ? 'pg-waiting' : 'pg-bad'}" data-problem=${p}>${this.p('regs.problem.' + p)}</span>`)}
                </span>
                ${
                  l.waiting.length
                    ? html`<span class="pg-meta"
                        >${l.waiting.map(
                          w =>
                            html`<span
                              >${this.p('regs.waitsFor', {
                                course: this.#course(
                                  cat,
                                  cat.sections.find(s => s.classId === w.classId),
                                ),
                                n: w.position,
                              })}</span
                            >`,
                        )}</span
                      >`
                    : nothing
                }
              </li>`,
          )}
        </ul>`
      : instEmpty(this.p('regs.noProblems'));
  }

  async #promote(c: InstContext, intakeId: string): Promise<void> {
    const input = { tenantId: c.tenant.id, intakeId };
    const r = await this.#cmd.run('promote', input, key => c.ops.enrolPromoteFromWaitlist(input, { idempotencyKey: key }), this.explain);
    if (r) {
      c.toast(this.p('regs.promoted', { n: r.offered.length }));
      void this.#data.reload();
    }
  }

  async #decide(c: InstContext, a: Application, decision: 'offer' | 'decline'): Promise<void> {
    const input = {
      tenantId: c.tenant.id,
      applicationId: a.id,
      decision,
      reason: this.p(decision === 'offer' ? 'regs.reasonOffer' : 'regs.reasonDecline'),
      revision: a.revision,
      ...(a.classId ? { classId: a.classId } : {}),
    };
    const r = await this.#cmd.run('decide', input, key => c.ops.enrolDecideApplication(input, { idempotencyKey: key }), this.explain);
    if (r) {
      c.toast(this.p(decision === 'offer' ? 'regs.offered' : 'regs.declined'));
      void this.#data.reload();
    }
  }

  #queue(c: InstContext, cat: Catalogue, queue: readonly Application[]): TemplateResult {
    const sorted = [...queue].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
    const intakes = [...new Set(sorted.map(a => a.intakeId))];
    if (!sorted.length) return instEmpty(this.p('regs.queueEmpty'));
    return html`${intakes.map(intake => {
      const mine = sorted.filter(a => a.intakeId === intake);
      const s = cat.sections.find(x => x.classId === mine[0]?.classId);
      return html`<section class="pg-group" data-intake=${intake}>
        <h3 class="ia-row">
          <span>${this.#course(cat, s)}</span
          >${s ? html`<span class="ia-muted">${this.p(s.free ? 'seats.free' : 'seats.full', { n: s.free, of: s.places })}</span>` : nothing}
        </h3>
        <ol class="ia-list">
          ${mine.map(
            a =>
              html`<li class="ia-item" data-request=${a.id}>
                <span class="ia-row"
                  ><b>${this.#who(c, a.applicantId)}</b
                  >${a.waitlistPosition ? html`<span class="ia-pill pg-waiting">${this.p('regs.position', { n: a.waitlistPosition })}</span>` : nothing}<span
                    class="ia-muted"
                    >${this.i18n.format.date(a.submittedAt, { dateStyle: 'medium' })}</span
                  ></span
                >
                <span class="ia-actions">
                  <button
                    type="button"
                    class="ia-btn pg-offer"
                    ?disabled=${!!this.#cmd.busy}
                    @click=${() => {
                      void this.#decide(c, a, 'offer');
                    }}
                  >
                    ${icon('check')}<span>${this.p('regs.offer')}</span>
                  </button>
                  <button
                    type="button"
                    class="ia-btn pg-decline"
                    ?disabled=${!!this.#cmd.busy}
                    @click=${() => {
                      void this.#decide(c, a, 'decline');
                    }}
                  >
                    ${icon('close')}<span>${this.p('regs.decline')}</span>
                  </button>
                </span>
              </li>`,
          )}
        </ol>
        ${
          s?.free
            ? html`<div class="ia-actions">
                <button
                  type="button"
                  class="ia-btn pg-promote"
                  ?disabled=${!!this.#cmd.busy}
                  @click=${() => {
                    void this.#promote(c, intake);
                  }}
                >
                  ${icon('people')}<span>${this.p('regs.promote', { n: s.free })}</span>
                </button>
              </div>`
            : nothing
        }
      </section>`;
    })}
    ${this.#cmd.failure('promote', 'decide')}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-prog pg-registrations">
      <div class="ia-head"><h1>${this.p('regs.title')}</h1></div>
      ${this.#data.render(this.i18n, ({ cat, learners, queue }) => {
        const problems = learners.filter(l => this.#problems(cat, l).length).length;
        return html`${this.views('prog.registrations', [
            { key: 'fill', label: this.p('view.fill'), icon: 'progress' },
            { key: 'problems', label: this.p('view.problems', { n: problems }), icon: 'alert' },
            { key: 'queue', label: this.p('view.queue', { n: queue.length }), icon: 'list' },
          ])}
          <div class="pg-view" data-view=${this.view}>
            ${this.view === 'problems' ? this.#students(c, cat, learners) : this.view === 'queue' ? this.#queue(c, cat, queue) : this.#fill(cat, queue)}
          </div>`;
      })}
    </section>`;
  }
}
