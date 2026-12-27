/**
 * #/inst/teaching/training/observe/ask[?classId=&at=|?planId=][&observer=] — ask a colleague or your mentor to observe
 * one of your lessons with the common rubric (tdev.request_observation, docs/adr/100, UI-6).
 *
 * The owner's layout (phase 6 choices, "A · One form", with "C · From the lesson" as a second view): who (colleagues
 * from your practice groups, tdev.list_observations `suggested`, or "Someone else" found by name, tdev.find_colleagues),
 * which lesson (your lessons of the next two weeks from your timetable, class.get_timetable) or plan (your own,
 * plan.list_lesson_plans), and up to three criteria of the rubric to look at (none: all of them). In the second view
 * your lessons come first: a lesson opens a sheet with who and the focus as chips. A lesson plan's ⋮ menu opens this
 * screen with its plan (and class) filled in. Only you and the observer read the observation.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ClassGetTimetableOutput, PlanListLessonPlansOutput } from '../../../contracts/generated/ops-sdk.ts';
import { adoptInstCss, InstLoad, instTip } from '../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { btn, linkBtn, muted, row, TrainScreen, viewSwitch } from './inst-base.ts';
import { FOCUS_MAX, pairPill, PEERS_CSS, type Rubric } from './inst-peers-kit.ts';

type Meeting = ClassGetTimetableOutput['meetings'][number];
type Plan = PlanListLessonPlansOutput['plans'][number];
type Person = { readonly personId: string; readonly displayName?: string };
type View = 'form' | 'lesson';
const VIEWS: readonly View[] = ['form', 'lesson'];

const DAY = 86_400_000;
/** the lessons offered: today and the next 13 days of the person's timetable */
const DAYS = 14;
const ymd = (t: number): string => new Date(t).toISOString().slice(0, 10);

/** a lesson as the form's value: its class and its start */
const lessonValue = (classId: string, at: string): string => `l:${classId}|${at}`;

export class TrainingObserveAsk extends TrainScreen {
  #data = new InstLoad(this, async ctx => {
    const now = Date.now();
    const [obs, lessons, plans] = await Promise.all([
      ctx.ops.tdevListObservations({ tenantId: ctx.tenant.id, locale: this.locale }),
      // the timetable may be off or empty in this tenant: then no lessons are offered, never an error
      ctx.ops.classGetTimetable({ tenantId: ctx.tenant.id, from: ymd(now), to: ymd(now + (DAYS - 1) * DAY) }).then(
        r => r.meetings.filter(m => m.teacherId === ctx.person && Date.parse(m.to) > now),
        () => [] as Meeting[],
      ),
      ctx.ops.planListLessonPlans({ tenantId: ctx.tenant.id, mine: true, limit: 200 }).then(
        r => r.plans.filter(p => p.status !== 'discarded' && !p.archivedAt),
        () => [] as Plan[],
      ),
    ]);
    return { obs, lessons, plans };
  });

  #observer = '';
  #mentor = false;
  #target = '';
  #focus: string[] = [];
  #found: Person[] = [];
  #findOpen = false;
  #query = '';
  #searched = false;
  /** the lesson whose sheet is open in the second view (a meeting's id) */
  #sheet = '';
  #seeded = false;

  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-training-peers', PEERS_CSS);
  }

  protected override reloadData(): void {
    void this.#data.reload();
  }

  /** the address's lesson, plan and observer fill the form once */
  #seed(c: InstContext, lessons: readonly Meeting[]): void {
    if (this.#seeded) return;
    this.#seeded = true;
    const q = c.query;
    const cls = q['classId'];
    const at = q['at'];
    if (cls && at && Number.isFinite(Date.parse(at))) {
      this.#target = lessonValue(cls, new Date(Date.parse(at)).toISOString());
      const m = lessons.find(x => x.classId === cls && Date.parse(x.from) === Date.parse(at));
      if (m) this.#sheet = m.id;
    } else if (q['planId']) this.#target = 'p:' + q['planId'];
    if (q['observer']) this.#observer = q['observer'];
  }

  #pick = (fn: () => void): void => {
    fn();
    this.requestUpdate();
  };

  #people(suggested: readonly Person[]): Person[] {
    const seen = new Set<string>();
    return [...suggested, ...this.#found].filter(p => (seen.has(p.personId) ? false : (seen.add(p.personId), true)));
  }

  #name(p: Person | undefined): string {
    return p?.displayName ?? this.t('inst.person.unnamed');
  }

  async #find(c: InstContext): Promise<void> {
    const q = this.#query.trim();
    if (q.length < 2) return;
    const r = await this.run(
      'find',
      { q },
      () => c.ops.tdevFindColleagues({ tenantId: c.tenant.id, q }),
      () => void this.#find(c),
    );
    if (r) {
      this.#found = r.colleagues;
      this.#searched = true;
      if (r.colleagues.length === 1 && r.colleagues[0]) this.#observer = r.colleagues[0].personId;
      this.requestUpdate();
    }
  }

  async #send(c: InstContext, people: readonly Person[]): Promise<void> {
    const observerId = this.#observer;
    if (!observerId) return;
    const target = this.#target;
    const lesson = target.startsWith('l:') ? target.slice(2).split('|') : null;
    const input = {
      tenantId: c.tenant.id,
      observerId,
      kind: this.#mentor ? ('mentor' as const) : ('peer' as const),
      ...(lesson && lesson[0] && lesson[1] ? { classId: lesson[0], lessonAt: lesson[1] } : {}),
      ...(target.startsWith('p:') ? { planId: target.slice(2) } : {}),
      ...(this.#focus.length ? { focus: [...this.#focus] } : {}),
      locale: this.locale,
    };
    const r = await this.run(
      'ask',
      input,
      idempotencyKey => c.ops.tdevRequestObservation(input, { idempotencyKey }),
      () => void this.#send(c, people),
    );
    if (r) {
      c.toast(this.t('inst.tdev.t6peer.sent', { name: r.observerName ?? this.#name(people.find(p => p.personId === observerId)) }));
      c.go(c.href('training.observe'));
    }
  }

  #who(c: InstContext, suggested: readonly Person[]): TemplateResult {
    const people = this.#people(suggested);
    return html`<fieldset class="pr-who-set">
      <legend>${this.t('inst.tdev.t6peer.who')}</legend>
      ${
        people.length
          ? html`<div class="pr-who">
              ${people.map(
                p =>
                  html`<label class="pr-person">
                    <input
                      type="radio"
                      name="pr-observer"
                      value=${p.personId}
                      .checked=${this.#observer === p.personId}
                      @change=${() => {
                        this.#pick(() => (this.#observer = p.personId));
                      }}
                    />
                    <b>${this.#name(p)}</b>
                    ${suggested.some(s => s.personId === p.personId) ? html`<span class="ia-pill">${this.t('inst.tdev.obs.suggested')}</span>` : nothing}
                  </label>`,
              )}
            </div>`
          : muted(
              html`${this.t('inst.tdev.t6peer.noSuggested')}
                <a class="pr-link" href=${c.href('training.groups')}>${this.t('inst.tdev.group.title')}</a>`,
            )
      }
      ${
        this.#findOpen
          ? html`<form
                class="pr-find"
                @submit=${(e: Event) => {
                  e.preventDefault();
                  void this.#find(c);
                }}
              >
                <label class="it-field"
                  >${this.t('inst.tdev.t6peer.findLabel')}
                  <input
                    type="search"
                    minlength="2"
                    maxlength="80"
                    .value=${this.#query}
                    @input=${(e: Event) => {
                      this.#query = (e.target as HTMLInputElement).value;
                    }}
                /></label>
                ${btn(this.t('inst.tdev.t6peer.find'), 'search', undefined, { off: !!this.busy })}
              </form>
              ${this.failure('find')} ${this.#searched && !this.#found.length ? muted(this.t('inst.tdev.t6peer.foundNone')) : nothing}`
          : html`<div>
              ${btn(this.t('inst.tdev.t6peer.someoneElse'), 'search', () => {
                this.#pick(() => (this.#findOpen = true));
              })}
            </div>`
      }
      <label class="it-check">
        <input
          type="checkbox"
          .checked=${this.#mentor}
          @change=${(e: Event) => {
            this.#mentor = (e.target as HTMLInputElement).checked;
          }}
        />
        ${this.t('inst.tdev.t6peer.asMentor')} ${instTip(this.t.bind(this), this.t('inst.tdev.t6peer.asMentorTip'))}
      </label>
    </fieldset>`;
  }

  #lessonText(m: Meeting): string {
    const day = this.i18n.format.date(m.day + 'T12:00:00Z', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    return `${m.classTitle ?? this.t('inst.tdev.t6peer.aClass')} · ${day}, ${m.starts}`;
  }

  #target_(lessons: readonly Meeting[], plans: readonly Plan[]): TemplateResult {
    const known = new Set([
      ...lessons.map(m => lessonValue(m.classId, new Date(Date.parse(m.from)).toISOString())),
      ...plans.map(p => 'p:' + p.id),
    ]);
    const other = this.#target && !known.has(this.#target);
    return html`<label class="it-field"
      >${this.t('inst.tdev.t6peer.lessonOrPlan')}
      <select
        @change=${(e: Event) => {
          this.#target = (e.target as HTMLSelectElement).value;
        }}
      >
        <option value="" ?selected=${!this.#target}>${this.t('inst.tdev.t6peer.anyLesson')}</option>
        ${other ? html`<option value=${this.#target} selected>${this.t('inst.tdev.t6peer.fromLink')}</option>` : nothing}
        ${
          lessons.length
            ? html`<optgroup label=${this.t('inst.tdev.t6peer.lessons')}>
                ${lessons.map(m => {
                  const v = lessonValue(m.classId, new Date(Date.parse(m.from)).toISOString());
                  return html`<option value=${v} ?selected=${this.#target === v}>${this.#lessonText(m)}</option>`;
                })}
              </optgroup>`
            : nothing
        }
        ${
          plans.length
            ? html`<optgroup label=${this.t('inst.tdev.t6peer.plans')}>
                ${plans.map(p => html`<option value=${'p:' + p.id} ?selected=${this.#target === 'p:' + p.id}>${p.title}</option>`)}
              </optgroup>`
            : nothing
        }
      </select>
    </label>`;
  }

  #toggle(id: string): void {
    this.#pick(() => {
      this.#focus = this.#focus.includes(id)
        ? this.#focus.filter(x => x !== id)
        : this.#focus.length < FOCUS_MAX
          ? [...this.#focus, id]
          : this.#focus;
    });
  }

  #focusSet(rubric: Rubric): TemplateResult {
    const full = this.#focus.length >= FOCUS_MAX;
    return html`<fieldset>
      <legend>${this.t('inst.tdev.obs.focus')} ${instTip(this.t.bind(this), this.t('inst.tdev.t6peer.rubricTip'))}</legend>
      ${rubric.criteria.map(
        k =>
          html`<label class="it-check">
            <input
              type="checkbox"
              .checked=${this.#focus.includes(k.id)}
              ?disabled=${full && !this.#focus.includes(k.id)}
              @change=${() => {
                this.#toggle(k.id);
              }}
            />
            ${k.label}
          </label>`,
      )}
      ${muted(this.t('inst.tdev.t6peer.focusHint'))}
    </fieldset>`;
  }

  #sendBtn(c: InstContext, people: readonly Person[]): TemplateResult {
    return html`${row(
      btn(this.t('inst.tdev.t6peer.send'), 'send', () => void this.#send(c, people), {
        main: true,
        off: !!this.busy || !this.#observer,
        cls: 'pr-send',
      }),
    )}
    ${this.failure('ask')}`;
  }

  #form(
    c: InstContext,
    d: { obs: { rubric: Rubric; suggested: readonly Person[] }; lessons: readonly Meeting[]; plans: readonly Plan[] },
  ): TemplateResult {
    return html`<div class="pr-form">
      ${this.#who(c, d.obs.suggested)} ${this.#target_(d.lessons, d.plans)} ${this.#focusSet(d.obs.rubric)}
      ${this.#sendBtn(c, this.#people(d.obs.suggested))}
    </div>`;
  }

  /** the second view: the lessons first; one opens a sheet with who and the focus as chips */
  #fromLesson(c: InstContext, d: { obs: { rubric: Rubric; suggested: readonly Person[] }; lessons: readonly Meeting[] }): TemplateResult {
    if (!d.lessons.length)
      return html`${muted(this.t('inst.tdev.t6peer.noLessons'))}
      ${row(
        btn(this.t('inst.tdev.t6peer.oneForm'), 'forward', () => {
          this.#pick(() => {
            this.pickView('form');
          });
        }),
      )}`;
    const people = this.#people(d.obs.suggested);
    const days = [...new Set(d.lessons.map(m => m.day))];
    return html`${days.map(
      day =>
        html`<h2 class="pr-day">
            ${this.i18n.format.date(day + 'T12:00:00Z', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}
          </h2>
          <ul class="ia-list">
            ${d.lessons
              .filter(m => m.day === day)
              .map(m => {
                const v = lessonValue(m.classId, new Date(Date.parse(m.from)).toISOString());
                const open = this.#sheet === m.id;
                return html`<li class=${open ? 'ia-card pr-sheet' : 'ia-item'} data-meeting=${m.id}>
                  <div class="pr-lesson">
                    <time datetime=${m.from}>${m.starts}</time>
                    <b class="pr-grow">${m.classTitle ?? this.t('inst.tdev.t6peer.aClass')}</b>
                    ${btn(
                      this.t('inst.tdev.obs.request'),
                      'eye',
                      () => {
                        this.#pick(() => {
                          this.#sheet = open ? '' : m.id;
                          this.#target = open ? '' : v;
                        });
                      },
                      { cls: 'it-sm pr-open', pressed: open },
                    )}
                  </div>
                  ${
                    open
                      ? html`<div class="pr-chips-set">
                          <p class="pr-label">${this.t('inst.tdev.t6peer.who')}</p>
                          ${
                            people.length
                              ? html`<div class="pr-chips" role="radiogroup" aria-label=${this.t('inst.tdev.t6peer.who')}>
                                  ${people.map(
                                    p =>
                                      html`<button
                                        type="button"
                                        class="ia-btn it-sm"
                                        role="radio"
                                        aria-checked=${String(this.#observer === p.personId)}
                                        aria-pressed=${String(this.#observer === p.personId)}
                                        @click=${() => {
                                          this.#pick(() => (this.#observer = p.personId));
                                        }}
                                      >
                                        ${this.#name(p)}
                                      </button>`,
                                  )}
                                </div>`
                              : muted(this.t('inst.tdev.t6peer.noSuggested'))
                          }
                          <button
                            type="button"
                            class="ia-btn it-sm"
                            @click=${() => {
                              this.#pick(() => {
                                this.pickView('form');
                                this.#findOpen = true;
                              });
                            }}
                          >
                            ${this.t('inst.tdev.t6peer.someoneElse')}
                          </button>
                          <p class="pr-label">
                            ${this.t('inst.tdev.obs.focus')} ${instTip(this.t.bind(this), this.t('inst.tdev.t6peer.rubricTip'))}
                          </p>
                          <div class="pr-chips">
                            ${d.obs.rubric.criteria.map(
                              k =>
                                html`<button
                                  type="button"
                                  class="ia-btn it-sm"
                                  aria-pressed=${String(this.#focus.includes(k.id))}
                                  ?disabled=${this.#focus.length >= FOCUS_MAX && !this.#focus.includes(k.id)}
                                  @click=${() => {
                                    this.#toggle(k.id);
                                  }}
                                >
                                  ${k.label}
                                </button>`,
                            )}
                          </div>
                          ${muted(this.t('inst.tdev.t6peer.focusHint'))} ${this.#sendBtn(c, people)}
                        </div>`
                      : nothing
                  }
                </li>`;
              })}
          </ul>`,
    )}`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    return html`<section class="ia-page ia-training it-observe-ask">
      <div class="ia-head">
        <h1>${this.t('inst.tdev.t6peer.ask.title')}</h1>
        ${pairPill(this.t.bind(this), this.t('inst.tdev.t6peer.theObserver'))}
      </div>
      ${this.show(this.#data, d => {
        this.#seed(c, d.lessons);
        const view = this.viewIn(c, VIEWS, 'form');
        return html`${viewSwitch(
          this.t.bind(this),
          [
            { id: 'form', label: this.t('inst.tdev.t6peer.oneForm') },
            { id: 'lesson', label: this.t('inst.tdev.t6peer.fromLesson') },
          ] as const,
          view,
          v => {
            this.#pick(() => {
              this.pickView(v);
            });
          },
        )}
        ${view === 'form' ? this.#form(c, d) : this.#fromLesson(c, d)}
        ${row(linkBtn(this.t('inst.tdev.obs.title'), 'back', c.href('training.observe')))}`;
      })}
    </section>`;
  }
}
