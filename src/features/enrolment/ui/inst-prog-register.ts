/**
 * #/inst/prog/register — a learner registers for the term's courses (docs/adr/094, 103), under Grades. The owner chose the
 * Basket with checks (A) and asked for Build your week (B) and Guided steps (C) as other views of the same basket: each
 * section put in it is checked by the server (enrol.check_eligibility: the window, prerequisites, ECTS of the term, seats),
 * Register sends them (enrol.enrol_in_section: a full section puts the learner on its waiting list), and the courses of
 * the term can be dropped while the drop period lasts (enrol.drop_section).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { EnrolCheckEligibilityOutput, EnrolGetHistoryOutput } from '../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../ui/kit/icons.ts';
import { InstCommand, InstLoad, instEmpty } from '../../../ui/screens/inst/kit.ts';
import {
  activeInTerm,
  clash,
  loadCatalogue,
  missingFor,
  ProgScreen,
  standingOf,
  WEEKDAYS,
  type Catalogue,
  type Section,
} from './inst-prog-kit.ts';

type Check = EnrolCheckEligibilityOutput;
type Enrolment = EnrolGetHistoryOutput['enrolments'][number];
const STEPS = ['need', 'choose', 'check', 'confirm'] as const;

export class ProgRegister extends ProgScreen {
  static override properties = { ...ProgScreen.properties, step: { state: true } };
  declare step: number;
  #basket = new Set<string>();
  #checks = new Map<string, Check | { readonly error: string }>();
  #cmd = new InstCommand(this);
  /** the enrolment whose Drop is open: what it means said first (review 1 S2-10) */
  #dropping: string | null = null;
  #data = new InstLoad(this, async ctx => {
    const [cat, history] = await Promise.all([
      loadCatalogue(ctx),
      ctx.ops.enrolGetHistory({ tenantId: ctx.tenant.id, personId: ctx.person }).then(r => r.enrolments),
    ]);
    return { cat, history };
  });

  constructor() {
    super();
    this.step = 0;
  }

  /** the sections a learner may still choose: offered, of a course not passed nor in progress, not waited for */
  #offered(cat: Catalogue): Section[] {
    return cat.sections.filter(s => {
      const c = cat.byId.get(s.courseId);
      return !!c && c.status === 'active' && ['open', 'notPassed'].includes(standingOf(cat, c.id));
    });
  }

  async #check(classId: string): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    try {
      this.#checks.set(classId, await c.ops.enrolCheckEligibility({ tenantId: c.tenant.id, classId }));
    } catch (e) {
      this.#checks.set(classId, { error: this.explain(e) });
    }
    this.requestUpdate();
  }

  #toggle(classId: string): void {
    if (this.#basket.has(classId)) {
      this.#basket.delete(classId);
      this.#checks.delete(classId);
    } else {
      this.#basket.add(classId);
      void this.#check(classId);
    }
    this.#cmd.clear();
    this.requestUpdate();
  }

  /**
   * sends the basket one section at a time, each only as long as the server still allows it: after each one taken, the
   * rest is checked again against it (the term's credits, the timetable), so two sections fine alone but too many
   * together never both go (review 1 S2-11); a refused one stays in the basket with its reasons
   */
  async #register(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const allowed = (id: string): boolean => {
      const r = this.#checks.get(id);
      return !!r && !('error' in r) && r.outcome !== 'refuse';
    };
    let done = 0,
      waiting = 0,
      first = true;
    for (const classId of [...this.#basket]) {
      if (!first) await this.#check(classId);
      if (!allowed(classId)) continue;
      const input = { tenantId: c.tenant.id, classId };
      const r = await this.#cmd.run('register', input, key => c.ops.enrolEnrolInSection(input, { idempotencyKey: key }), this.explain);
      if (!r) break;
      first = false;
      this.#basket.delete(classId);
      this.#checks.delete(classId);
      if (r.status === 'waitlisted') waiting++;
      else done++;
    }
    if (done || waiting) c.toast(this.p('register.done', { n: done, waiting }));
    await this.#data.reload();
    // what is left is checked again against the courses just taken
    for (const id of this.#basket) void this.#check(id);
  }

  async #drop(e: Enrolment): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const input = { tenantId: c.tenant.id, enrolmentId: e.id, revision: e.revision };
    const r = await this.#cmd.run('drop', input, key => c.ops.enrolDropSection(input, { idempotencyKey: key }), this.explain);
    if (r) {
      this.#dropping = null;
      c.toast(this.p('register.dropped'));
      void this.#data.reload();
    }
  }

  #courseOf(cat: Catalogue, s: Section): string {
    const c = cat.byId.get(s.courseId);
    return c ? `${c.code} · ${c.title}` : s.title;
  }

  #addButton(s: Section): TemplateResult {
    const in_ = this.#basket.has(s.classId);
    return html`<button
      type="button"
      class="ia-btn pg-add"
      data-add=${s.classId}
      aria-pressed=${in_ ? 'true' : 'false'}
      @click=${() => {
        this.#toggle(s.classId);
      }}
    >
      ${icon(in_ ? 'check' : 'plus')}<span>${this.p(in_ ? 'register.inBasket' : 'register.add')}</span>
    </button>`;
  }

  #offerList(cat: Catalogue): TemplateResult {
    const list = this.#offered(cat);
    return list.length
      ? html`<ul class="ia-list pg-offer">
          ${list.map(s => {
            const c = cat.byId.get(s.courseId);
            const missing = c ? missingFor(cat, c) : [];
            return html`<li class="ia-item" data-section=${s.classId}>
              <span class="ia-row"
                ><b>${this.#courseOf(cat, s)}</b>${c ? html`<span class="ia-muted">${this.ects(c.ects)}</span>` : nothing}</span
              >
              ${this.sectionLine(s)}
              ${missing.length ? html`<span class="ia-row pg-meta">${icon('alert')}<span>${this.p('detail.missing', { list: missing.map(x => x.code).join(', ') })}</span></span>` : nothing}
              <span class="ia-actions">${this.#addButton(s)}</span>
            </li>`;
          })}
        </ul>`
      : instEmpty(this.p('register.nothingOpen'));
  }

  #checkLine(cat: Catalogue, sec: Section): TemplateResult {
    const r = this.#checks.get(sec.classId);
    if (!r) return html`<span class="ia-muted" role="status">${this.p('register.checking')}</span>`;
    if ('error' in r) return html`<span class="ia-pill pg-bad">${r.error}</span>`;
    const pill = r.outcome === 'enrol' ? 'pg-passed' : r.outcome === 'waitlist' ? 'pg-waiting' : 'pg-bad';
    return html`<span class="ia-row"
        ><span class="ia-pill ${pill}" data-outcome=${r.outcome}>${this.p('register.outcome.' + r.outcome)}</span></span
      >${
        r.reasons.length
          ? html`<ul class="pg-meta">
              ${r.reasons.map(x => html`<li>${this.reasonText(x, { courseWord: cat.byId.get(sec.courseId)?.code ?? sec.title, classWord: sec.title })}</li>`)}
            </ul>`
          : nothing
      }`;
  }

  #basketPanel(cat: Catalogue): TemplateResult {
    const items = [...this.#basket].map(id => cat.sections.find(s => s.classId === id)).filter((s): s is Section => !!s);
    const adding = items.reduce((n, s) => n + (cat.byId.get(s.courseId)?.ects ?? 0), 0);
    const first = [...this.#checks.values()].find((x): x is Check => !('error' in x));
    const now = first?.termEcts ?? this.#termEcts(cat);
    const limit = first?.termLimit ?? 0;
    const over = limit ? now + adding - limit : 0;
    const clashes = items.filter(a => items.some(b => clash(a, b)));
    const refused = items.filter(s => {
      const r = this.#checks.get(s.classId);
      return !r || 'error' in r || r.outcome === 'refuse';
    });
    return html`<section class="ia-card ia-list pg-basket" aria-labelledby="pg-basket-h">
      <h2 id="pg-basket-h" class="ia-row">${icon('bookmark')}<span>${this.p('register.basket', { n: items.length })}</span></h2>
      <p class=${over > 0 ? 'ia-row pg-over' : 'ia-muted'} role="status" data-over=${over > 0 ? 'true' : 'false'}>
        ${over > 0 ? icon('alert') : nothing}<span
          >${limit ? this.p('register.ectsOf', { now: this.i18n.format.number(now), adding: this.i18n.format.number(adding), limit: this.i18n.format.number(limit) }) : this.p('register.ects', { now: this.i18n.format.number(now), adding: this.i18n.format.number(adding) })}${
            over > 0 ? ' · ' + this.p('register.over', { n: this.i18n.format.number(over) }) : ''
          }</span
        >
      </p>
      ${
        items.length
          ? html`<ul class="ia-list">
              ${items.map(
                s =>
                  html`<li class="ia-item" data-basket=${s.classId}>
                    <span class="ia-row"
                      ><b>${this.#courseOf(cat, s)}</b
                      >${clashes.includes(s) ? html`<span class="ia-pill pg-bad">${this.p('register.clash')}</span>` : nothing}</span
                    >
                    ${this.#checkLine(cat, s)}
                    <span class="ia-actions"
                      ><button
                        type="button"
                        class="ia-btn"
                        @click=${() => {
                          this.#toggle(s.classId);
                        }}
                      >
                        ${icon('trash')}<span>${this.p('register.remove')}</span>
                      </button></span
                    >
                  </li>`,
              )}
            </ul>`
          : html`<p class="ia-muted">${this.p('register.empty')}</p>`
      }
      ${this.#cmd.failure('register')}
      <div class="ia-actions">
        <button
          type="button"
          class="ia-btn pg-register"
          ?disabled=${!items.length || items.length === refused.length || !!this.#cmd.busy}
          @click=${() => {
            void this.#register();
          }}
        >
          ${icon('send')}<span>${this.p('register.send', { n: items.length - refused.length })}</span>
        </button>
      </div>
    </section>`;
  }

  #termEcts(cat: Catalogue): number {
    return activeInTerm(cat).reduce((n, c) => n + c.ects, 0);
  }

  /** the term's courses, with Drop while it lasts */
  #registered(cat: Catalogue, history: readonly Enrolment[]): TemplateResult {
    const active = activeInTerm(cat);
    if (!active.length && !cat.waiting.length) return html``;
    return html`<section class="pg-group pg-mine">
      <h2>${this.p('register.mine')}</h2>
      <ul class="ia-list">
        ${active.map(c => {
          const e = history.find(x => x.id === c.enrolmentId);
          const course = cat.byId.get(c.courseId);
          return html`<li class="ia-item pg-split" data-registered=${c.code}>
            <span class="ia-row"><b>${c.code} · ${course?.title ?? ''}</b><span class="ia-muted">${this.ects(c.ects)}</span></span>
            ${
              e && this.#dropping === e.id
                ? this.#dropConfirm(cat, e, `${c.code} · ${course?.title ?? ''}`, c.classId)
                : e
                  ? html`<button
                      type="button"
                      class="ia-btn pg-drop"
                      ?disabled=${!!this.#cmd.busy}
                      @click=${() => {
                        this.#dropping = e.id;
                        this.#cmd.clear();
                        this.requestUpdate();
                        void this.updateComplete.then(() => this.querySelector<HTMLElement>('.pg-drop-go')?.focus());
                      }}
                    >
                      ${icon('minus')}<span>${this.p('register.drop')}</span>
                    </button>`
                  : nothing
            }
          </li>`;
        })}
        ${cat.waiting.map(w => {
          const s = cat.sections.find(x => x.classId === w.classId);
          return html`<li class="ia-item">
            <span class="ia-row"
              ><b>${s ? this.#courseOf(cat, s) : ''}</b
              ><span class="ia-pill pg-waiting">${this.p('register.waitingAt', { n: w.waitlistPosition ?? 0 })}</span></span
            >
          </li>`;
        })}
      </ul>
      ${this.#cmd.failure('drop')}
    </section>`;
  }

  /** Drop, asked first: the course named, and whether the place is lost (a full section's goes to the next in line) */
  #dropConfirm(cat: Catalogue, e: Enrolment, name: string, classId: string): TemplateResult {
    const s = cat.sections.find(x => x.classId === classId);
    const lost = !s || s.free === 0 || (s.waiting ?? 0) > 0;
    return html`<div class="ia-card ia-list pg-drop-confirm" role="group" aria-labelledby=${'pg-drop-' + e.id}>
      <p class="ia-row" id=${'pg-drop-' + e.id}>${icon('alert')}<b>${this.p('register.dropAsk', { course: name })}</b></p>
      <p class="ia-muted">${this.p(lost ? 'register.dropLost' : 'register.dropBack')}</p>
      <span class="ia-actions">
        <button
          type="button"
          class="ia-btn pg-drop-go"
          ?disabled=${!!this.#cmd.busy}
          @click=${() => {
            void this.#drop(e);
          }}
        >
          ${icon('minus')}<span>${this.p('register.dropGo')}</span>
        </button>
        <button
          type="button"
          class="ia-btn pg-drop-keep"
          @click=${() => {
            this.#dropping = null;
            this.requestUpdate();
          }}
        >
          <span>${this.p('register.keep')}</span>
        </button>
      </span>
    </div>`;
  }

  #week(cat: Catalogue): TemplateResult {
    const mineIds = new Set(activeInTerm(cat).map(c => c.classId));
    const offered = this.#offered(cat);
    const shown = cat.sections.filter(s => mineIds.has(s.classId) || offered.includes(s));
    const chosen = shown.filter(s => mineIds.has(s.classId) || this.#basket.has(s.classId));
    return html`<div class="pg-week">
      ${WEEKDAYS.filter(d => d <= 5).map(d => {
        const slots = shown
          .flatMap(s => s.slots.filter(x => x.weekday === d).map(x => ({ s, x })))
          .sort((a, b) => a.x.starts.localeCompare(b.x.starts));
        return html`<section class="pg-day" data-day=${d}>
          <h3>${this.p('weekday.' + String(d))}</h3>
          ${slots.map(({ s, x }) => {
            const mine = mineIds.has(s.classId);
            const on = mine || this.#basket.has(s.classId);
            const bad = on && chosen.some(o => clash(o, s));
            return html`<button
              type="button"
              class="pg-slot ${bad ? 'pg-clash' : ''}"
              data-week=${s.classId}
              aria-pressed=${on ? 'true' : 'false'}
              ?disabled=${mine}
              @click=${() => {
                this.#toggle(s.classId);
              }}
            >
              <span class="pg-code">${x.starts}–${x.ends}</span>
              <b>${this.#courseOf(cat, s)}</b>
              <span class="pg-meta"
                >${mine ? this.p('register.registered') : on ? this.p('register.inBasket') : this.p(s.free ? 'seats.free' : 'seats.full', { n: s.free, of: s.places })}${bad ? ' · ' + this.p('register.clash') : ''}</span
              >
            </button>`;
          })}
        </section>`;
      })}
    </div>`;
  }

  #guided(cat: Catalogue): TemplateResult {
    const step = STEPS[this.step] ?? 'need';
    const left = new Set(cat.progress?.programmes.flatMap(p => p.compulsoryLeft ?? []) ?? []);
    const offered = this.#offered(cat);
    const due = offered.filter(s => left.has(s.courseId));
    const go = (i: number): void => {
      this.step = i;
    };
    return html`<nav aria-label=${this.p('steps')}>
        <ol class="pg-steps">
          ${STEPS.map(
            (s, i) =>
              html`<li>
                <button
                  type="button"
                  class="ia-btn"
                  data-step=${s}
                  aria-current=${i === this.step ? 'step' : nothing}
                  @click=${() => {
                    go(i);
                  }}
                >
                  <span aria-hidden="true">${i + 1}</span><span>${this.p('register.step.' + s)}</span>
                </button>
              </li>`,
          )}
        </ol>
      </nav>
      <div class="ia-card ia-list" data-step=${step}>
        ${
          step === 'need'
            ? html`<p>${this.p('register.needLead', { n: left.size })}</p>
                <ul class="ia-list">
                  ${[...left].map(id => {
                    const c = cat.byId.get(id);
                    if (!c) return nothing;
                    const ready = !missingFor(cat, c).length;
                    const open = offered.some(s => s.courseId === id);
                    return html`<li class="ia-item">
                      <span class="ia-row"
                        ><b>${c.code} · ${c.title}</b
                        ><span class="ia-pill ${ready && open ? 'pg-passed' : ''}"
                          >${this.p(!open ? 'register.notThisTerm' : ready ? 'register.ready' : 'register.notReady')}</span
                        ></span
                      >
                    </li>`;
                  })}
                </ul>`
            : step === 'choose'
              ? html`${due.length ? html`<p class="ia-muted">${this.p('register.chooseLead')}</p>` : nothing}${this.#offerList(cat)}`
              : step === 'check'
                ? this.#basketPanel(cat)
                : html`<p>${this.p('register.confirmLead', { n: this.#basket.size })}</p>
                    ${this.#cmd.failure('register')}
                    <div class="ia-actions">
                      <button
                        type="button"
                        class="ia-btn pg-register"
                        ?disabled=${!this.#basket.size || !!this.#cmd.busy}
                        @click=${() => {
                          void this.#register();
                        }}
                      >
                        ${icon('send')}<span>${this.p('register.send', { n: this.#basket.size })}</span>
                      </button>
                    </div>`
        }
        <div class="ia-actions">
          ${
            this.step > 0
              ? html`<button
                  type="button"
                  class="ia-btn"
                  @click=${() => {
                    go(this.step - 1);
                  }}
                >
                  ${icon('back')}<span>${this.p('back')}</span>
                </button>`
              : nothing
          }
          ${
            this.step < STEPS.length - 1
              ? html`<button
                  type="button"
                  class="ia-btn"
                  @click=${() => {
                    go(this.step + 1);
                  }}
                >
                  <span>${this.p('next')}</span>${icon('forward')}
                </button>`
              : nothing
          }
        </div>
      </div>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-prog pg-register">
      ${this.termHead(this.p('register.title'), 'prog.register', this.#data.value?.cat)}
      ${this.#data.render(this.i18n, ({ cat, history }) => {
        if (!cat.progress?.programmes.length) return instEmpty(this.p('mine.none'));
        return html`${this.#registered(cat, history)}
          ${this.views('prog.register', [
            { key: 'basket', label: this.p('view.basket'), icon: 'bookmark' },
            { key: 'week', label: this.p('view.buildWeek'), icon: 'today' },
            { key: 'guided', label: this.p('view.guided'), icon: 'list' },
          ])}
          <div class="pg-view" data-view=${this.view}>
            ${
              this.view === 'week'
                ? html`${this.#week(cat)}${this.#basketPanel(cat)}`
                : this.view === 'guided'
                  ? this.#guided(cat)
                  : html`<div class="pg-side">${this.#offerList(cat)}${this.#basketPanel(cat)}</div>`
            }
          </div>
          ${this.courseDialog(cat)}`;
      })}
    </section>`;
  }
}
