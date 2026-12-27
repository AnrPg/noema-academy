/**
 * #/inst/prog/registrations — the office's view of the term's registrations (docs/adr/094, 103). The owner chose Fill per
 * section (A) and asked for Students with problems (B) and the Requests queue (C) as well: each section's seats and its
 * waiting list; the learners whose term needs a look (over their ECTS, waiting, nothing yet, two sections at once); the
 * waiting requests oldest first, with Offer the free places (enrol.promote_from_waitlist) and Offer or Decline one
 * (enrol.decide_application).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { EnrolListApplicationsOutput, EnrolListRegistrationsOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instEmpty, instTip, personName } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { loadCatalogue, ProgScreen, type Catalogue, type Section } from './inst-prog-kit.ts';

type Learner = EnrolListRegistrationsOutput['learners'][number];
type Application = EnrolListApplicationsOutput['applications'][number];

export class ProgRegistrations extends ProgScreen {
  #cmd = new InstCommand(this);
  /**
   * the request whose Offer or Decline is open: the office says why first, in its own words, for both (review 1 S2-10;
   * review 2 S2-R2-15: no sentence of the app's own is kept as the reason)
   */
  #deciding: { id: string; decision: 'offer' | 'decline' } | null = null;
  /** the learners with a problem read so far, a page at a time, and the cursor of the next page */
  #more: { learners: Learner[]; next: string | undefined } | null = null;
  #data = new InstLoad(this, async ctx => {
    const tenantId = ctx.tenant.id;
    // the term's sections first: its registrations and its waiting requests only (review 1 S2-02); the server pages the
    // learners with a problem and reads the term's registration requests alone (review 2 S2-R2-18)
    const cat = await loadCatalogue(ctx);
    const term = cat.term ? { termId: cat.term.id } : {};
    const [regs, apps] = await Promise.all([
      ctx.ops.enrolListRegistrations({ tenantId, ...term, problems: true }),
      ctx.ops.enrolListApplications({ tenantId, ...term, kind: 'registration' }),
    ]);
    const inTerm = new Set(cat.sections.map(s => s.classId));
    const queue = apps.applications.filter(
      a => (a.status === 'waitlisted' || a.status === 'submitted') && !!a.classId && inTerm.has(a.classId),
    );
    await ctx.people.load([...regs.learners.map(l => l.personId), ...queue.map(a => a.applicantId)]);
    this.#more = null;
    return { cat, learners: regs.learners, next: regs.next, withProblems: regs.withProblems, queue };
  });

  /** the next page of learners with a problem */
  async #readMore(c: InstContext, cat: Catalogue, after: string): Promise<void> {
    const input = { tenantId: c.tenant.id, ...(cat.term ? { termId: cat.term.id } : {}), problems: true, after };
    const r = await this.#cmd.run('more', input, () => c.ops.enrolListRegistrations(input), this.explain);
    if (!r) return;
    await c.people.load(r.learners.map(l => l.personId));
    this.#more = { learners: [...(this.#more?.learners ?? []), ...r.learners], next: r.next };
    this.requestUpdate();
  }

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

  #students(c: InstContext, cat: Catalogue, first: readonly Learner[], next: string | undefined): TemplateResult {
    const rows = [...first, ...(this.#more?.learners ?? [])];
    const after = this.#more ? this.#more.next : next;
    return rows.length
      ? html`<ul class="ia-list">
            ${rows.map(
              l =>
                html`<li class="ia-item" data-learner=${l.personId}>
                  <span class="ia-row"
                    ><b>${this.#who(c, l.personId)}</b
                    ><span class="ia-muted"
                      >${this.p('regs.ects', { n: this.i18n.format.number(l.ects), of: this.i18n.format.number(l.limit) })}</span
                    ></span
                  >
                  <span class="ia-row">
                    ${l.problems.map(p => html`<span class="ia-pill ${p === 'waiting' ? 'pg-waiting' : 'pg-bad'}" data-problem=${p}>${this.p('regs.problem.' + p)}</span>`)}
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
          </ul>
          ${this.#cmd.failure('more')}
          ${
            after
              ? html`<div class="ia-actions">
                  <button
                    type="button"
                    class="ia-btn pg-more"
                    ?disabled=${!!this.#cmd.busy}
                    @click=${() => {
                      void this.#readMore(c, cat, after);
                    }}
                  >
                    ${icon('down')}<span>${this.p('regs.more', { n: rows.length })}</span>
                  </button>
                </div>`
              : nothing
          }`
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

  /**
   * an offer gives the free place at once; a decline ends the request for good. Either way the office says why in its own
   * words first, as for any application (docs/adr/059, review 1 S2-10, review 2 S2-R2-15): the reason is the school's note,
   * read by the office only, so it is never a sentence of the app in one person's language
   */
  async #decide(c: InstContext, a: Application, decision: 'offer' | 'decline', reason: string): Promise<void> {
    const input = {
      tenantId: c.tenant.id,
      applicationId: a.id,
      decision,
      reason,
      revision: a.revision,
      ...(a.classId ? { classId: a.classId } : {}),
    };
    const r = await this.#cmd.run('decide', input, key => c.ops.enrolDecideApplication(input, { idempotencyKey: key }), this.explain);
    if (r) {
      this.#deciding = null;
      c.toast(this.p(decision === 'offer' ? 'regs.offered' : 'regs.declined'));
      void this.#data.reload();
    }
  }

  /** opens the reason asked before an offer or a decline, its field focused */
  #open(id: string, decision: 'offer' | 'decline'): void {
    this.#deciding = { id, decision };
    this.#cmd.clear();
    this.requestUpdate();
    void this.updateComplete.then(() => this.querySelector<HTMLElement>(`#pg-why-${id}`)?.focus());
  }

  #reasonForm(c: InstContext, a: Application, who: string, decision: 'offer' | 'decline'): TemplateResult {
    return html`<form
      class="ia-card ia-list pg-reason-form"
      data-decision=${decision}
      @submit=${(e: Event) => {
        e.preventDefault();
        const said = new FormData(e.target as HTMLFormElement).get('reason');
        const reason = typeof said === 'string' ? said.trim() : '';
        if (!reason) {
          this.#cmd.fail('decide', this.p('regs.reasonNeeded'));
          return;
        }
        void this.#decide(c, a, decision, reason);
      }}
    >
      <p class="ia-row">
        ${icon(decision === 'offer' ? 'check' : 'alert')}<span
          >${this.p(decision === 'offer' ? 'regs.offerLead' : 'regs.declineLead', { name: who })}</span
        >
      </p>
      <div class="ia-field">
        <span class="ia-row"
          ><label for=${'pg-why-' + a.id}>${this.p('regs.reason')}</label>${instTip(k => this.t(k), this.p('regs.reasonTip'))}</span
        >
        <textarea id=${'pg-why-' + a.id} name="reason" rows="2" maxlength="500" required></textarea>
      </div>
      ${this.#cmd.failure('decide')}
      <span class="ia-actions">
        ${
          decision === 'offer'
            ? html`<button type="submit" class="ia-btn pg-offer-go" ?disabled=${!!this.#cmd.busy}>
                ${icon('check')}<span>${this.p('regs.offerGo')}</span>
              </button>`
            : html`<button type="submit" class="ia-btn pg-decline-go" ?disabled=${!!this.#cmd.busy}>
                ${icon('close')}<span>${this.p('regs.declineGo')}</span>
              </button>`
        }
        <button
          type="button"
          class="ia-btn pg-reason-cancel"
          @click=${() => {
            this.#deciding = null;
            this.#cmd.clear();
            this.requestUpdate();
          }}
        >
          <span>${this.p('regs.keep')}</span>
        </button>
      </span>
    </form>`;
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
                ${
                  this.#deciding?.id === a.id
                    ? this.#reasonForm(c, a, this.#who(c, a.applicantId), this.#deciding.decision)
                    : html`<span class="ia-actions">
                        <button
                          type="button"
                          class="ia-btn pg-offer"
                          aria-expanded="false"
                          ?disabled=${!!this.#cmd.busy}
                          @click=${() => {
                            this.#open(a.id, 'offer');
                          }}
                        >
                          ${icon('check')}<span>${this.p('regs.offer')}</span>
                        </button>
                        <button
                          type="button"
                          class="ia-btn pg-decline"
                          aria-expanded="false"
                          ?disabled=${!!this.#cmd.busy}
                          @click=${() => {
                            this.#open(a.id, 'decline');
                          }}
                        >
                          ${icon('close')}<span>${this.p('regs.decline')}</span>
                        </button>
                      </span>`
                }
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
    ${this.#deciding ? this.#cmd.failure('promote') : this.#cmd.failure('promote', 'decide')}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-prog pg-registrations">
      ${this.termHead(this.p('regs.title'), 'prog.registrations', this.#data.value?.cat)}
      ${this.#data.render(this.i18n, ({ cat, learners, next, withProblems, queue }) => {
        return html`${this.views('prog.registrations', [
            { key: 'fill', label: this.p('view.fill'), icon: 'progress' },
            { key: 'problems', label: this.p('view.problems', { n: withProblems }), icon: 'alert' },
            { key: 'queue', label: this.p('view.queue', { n: queue.length }), icon: 'list' },
          ])}
          <div class="pg-view" data-view=${this.view}>
            ${this.view === 'problems' ? this.#students(c, cat, learners, next) : this.view === 'queue' ? this.#queue(c, cat, queue) : this.#fill(cat, queue)}
          </div>`;
      })}
    </section>`;
  }
}
