/**
 * #/inst/course/timetable — each person's week of lessons and their calendar feed (docs/adr/080, 085; the owner's choice
 * C: the class timetable for admins, with A and B built for everyone and a toggle between them).
 *
 *   Week (A)      the person's lessons of a week, days as columns (stacked on a phone), ‹ › between weeks
 *   Day (B)       one day as a list, today first, ‹ › between days
 *   Classes (C)   owners and admins (the default for them): a {classWord}'s weekly meetings in a table — day, start, end,
 *                 room, teacher — from a first to a last day, saved with class.set_timetable (holidays skipped, clashes
 *                 refused in the rule's words)
 *
 * Below every view: "Add to my calendar" — the person's own secret iCalendar address (integ.get_feed_url,
 * integ.connect_calendar, reset for a new link, integ.disconnect_calendar), for learners and guardians too (a guardian,
 * who has no lessons of their own, sees only this card).
 */
import { html, nothing, type TemplateResult } from 'lit';
import type {
  ClassGetTimetableOutput,
  ClassListSpacesOutput,
  ClassListStaffOutput,
  IntegGetFeedUrlOutput,
  OrgListResourcesOutput,
} from '../../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../../ui/kit/icons.ts';
import { InstLoad, instMenu, instTip, personName } from '../../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../../ui/screens/inst/registry.ts';
import { btn, field, muted, row } from '../inst-base.ts';
import { CourseScreen } from './base.ts';
import { addDays, byDay, mondayOf, todayIn, weekOf, type Meeting } from './model.ts';

type View = 'week' | 'day' | 'classes';
type Slot = { weekday: number; starts: string; ends: string; resourceId: string; teacherId: string };
interface Setup {
  readonly classes: ClassListSpacesOutput['spaces'];
  readonly rooms: OrgListResourcesOutput['resources'];
}
interface Plan {
  readonly classId: string;
  readonly staff: ClassListStaffOutput['staff'];
  readonly revision: number;
  from: string;
  until: string;
  slots: Slot[];
}

export class CourseTimetable extends CourseScreen {
  #day = '';
  #week = new InstLoad(
    this,
    async ctx => {
      const day = this.#day || todayIn(undefined);
      const mon = mondayOf(day);
      const [tt, feed] = await Promise.all([
        ctx.can('guardian') && !ctx.can('owner', 'admin', 'teacher', 'staff', 'learner')
          ? Promise.resolve(null)
          : ctx.ops.classGetTimetable({ tenantId: ctx.tenant.id, from: mon, to: addDays(mon, 6) }),
        ctx.ops.integGetFeedUrl({ tenantId: ctx.tenant.id }),
      ]);
      if (!this.#day && tt) this.#day = todayIn(tt.timeZone);
      return { tt, feed };
    },
    { sameOnView: true },
  );
  #setup: Setup | null = null;
  #plan: Plan | null = null;
  #planError: unknown = null;

  /** the admin's view: classes and rooms once, then the chosen class's timetable */
  async #loadSetup(c: InstContext): Promise<void> {
    if (this.#setup) return;
    const [classes, rooms] = await Promise.all([
      c.ops.classListSpaces({ tenantId: c.tenant.id }),
      c.ops.orgListResources({ tenantId: c.tenant.id }).catch(() => ({ resources: [], plans: [] })),
    ]);
    this.#setup = { classes: classes.spaces, rooms: rooms.resources.filter(r => r.kind !== 'equipment') };
    if (classes.spaces[0]) await this.#loadPlan(c, classes.spaces[0].id);
    this.requestUpdate();
  }

  async #loadPlan(c: InstContext, classId: string): Promise<void> {
    const t = c.tenant.id,
      today = this.#day || todayIn(undefined);
    this.#planError = null;
    try {
      const [tt, staff] = await Promise.all([
        c.ops.classGetTimetable({ tenantId: t, classId, from: today, to: addDays(today, 6) }),
        c.ops.classListStaff({ tenantId: t, classId }),
      ]);
      await c.people.load(staff.staff.map(s => s.personId));
      const tbl = tt.timetable;
      const teacher = staff.staff[0]?.personId ?? '';
      this.#plan = {
        classId,
        staff: staff.staff,
        revision: tbl?.revision ?? 0,
        from: tbl?.from ?? today,
        until: tbl?.until ?? addDays(today, 120),
        slots: (tbl?.slots ?? []).map(s => ({
          weekday: s.weekday,
          starts: s.starts,
          ends: s.ends,
          resourceId: s.resourceId ?? '',
          teacherId: s.teacherId || teacher,
        })),
      };
    } catch (e) {
      this.#planError = e;
    }
    this.requestUpdate();
  }

  async #savePlan(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx,
      p = this.#plan;
    if (!c || !p) return;
    const input = {
      tenantId: c.tenant.id,
      classId: p.classId,
      revision: p.revision,
      from: p.from,
      until: p.until,
      slots: p.slots.map(s => ({
        weekday: s.weekday,
        starts: s.starts,
        ends: s.ends,
        ...(s.teacherId ? { teacherId: s.teacherId } : {}),
        ...(s.resourceId ? { resourceId: s.resourceId } : {}),
      })),
    };
    const r = await this.cmd('timetable', input, k => c.ops.classSetTimetable(input, { idempotencyKey: k }));
    if (r) {
      c.toast(this.t('inst.course.tt.saved', { n: r.meetings, skipped: r.skippedDays }));
      await this.#loadPlan(c, p.classId);
      void this.#week.reload();
    }
  }

  async #feed(what: 'connect' | 'reset' | 'disconnect'): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const t = c.tenant.id;
    const done = await this.cmd('feed', what, k =>
      what === 'disconnect'
        ? c.ops.integDisconnectCalendar({ tenantId: t }, { idempotencyKey: k })
        : c.ops.integConnectCalendar({ tenantId: t, ...(what === 'reset' ? { reset: true } : {}) }, { idempotencyKey: k }),
    );
    if (done) {
      c.toast(this.t('inst.course.feed.done.' + what));
      void this.#week.reload();
    }
  }

  #copy(url: string): void {
    const c = this.ctx;
    void (navigator.clipboard as Clipboard | undefined)?.writeText(url).then(
      () => c?.toast(this.t('inst.course.feed.copied')),
      () => c?.toast(this.t('inst.course.feed.copyFailed')),
    );
  }

  #feedCard(f: IntegGetFeedUrlOutput): TemplateResult {
    const on = f.state === 'connected' && !!f.url;
    const off = !!this.busy;
    return html`<section class="ia-card co-feed" aria-labelledby="co-feed-h">
      <div class="co-split">
        <span class="ia-row"
          ><h2 id="co-feed-h">${this.t('inst.course.feed.title')}</h2>
          ${instTip(this.t.bind(this), this.t('inst.course.feed.tip'))}</span
        >
        ${
          on
            ? instMenu(this.t('inst.course.feed.more'), [
                { label: this.t('inst.course.feed.reset'), icon: 'regenerate', run: () => void this.#feed('reset') },
                { label: this.t('inst.course.feed.disconnect'), icon: 'close', run: () => void this.#feed('disconnect') },
              ])
            : nothing
        }
      </div>
      ${
        on
          ? html`<code class="co-code">${f.webcalUrl ?? f.url}</code> ${row(
                btn(this.t('inst.course.feed.copy'), 'copy', () => {
                  this.#copy(f.url ?? '');
                }),
                f.webcalUrl
                  ? html`<a class="ia-btn" href=${f.webcalUrl}>${icon('link')}<span>${this.t('inst.course.feed.open')}</span></a>`
                  : nothing,
              )}
              ${f.lastReadAt ? muted(this.t('inst.course.feed.read', { when: this.moment(f.lastReadAt) })) : nothing}`
          : html`${muted(this.t('inst.course.feed.state.' + f.state))}
            ${row(btn(this.t('inst.course.feed.connect'), 'link', () => void this.#feed('connect'), { main: true, off }))}`
      }
      ${this.failure('feed')}
    </section>`;
  }

  #event(c: InstContext, m: Meeting, withTeacher: boolean): TemplateResult {
    return html`<span class="co-ev" data-meeting=${m.id}
      ><b>${m.starts}–${m.ends}</b><span>${m.classTitle ?? ''}</span>${m.room ? html`<span>${m.room}</span>` : nothing}${
        withTeacher ? html`<span>${personName(c, this.t.bind(this), m.teacherId)}</span>` : nothing
      }</span
    >`;
  }

  #nav(prev: string, next: string, label: string, step: number): TemplateResult {
    const move = (n: number): void => {
      this.#day = addDays(this.#day, n);
      void this.#week.reload();
    };
    return html`<div class="ia-row">
      <button
        type="button"
        class="ia-btn"
        aria-label=${prev}
        @click=${() => {
          move(-step);
        }}
      >
        ${icon('prev')}
      </button>
      <b>${label}</b>
      <button
        type="button"
        class="ia-btn"
        aria-label=${next}
        @click=${() => {
          move(step);
        }}
      >
        ${icon('forward')}
      </button>
    </div>`;
  }

  #weekView(c: InstContext, tt: ClassGetTimetableOutput): TemplateResult {
    const days = weekOf(this.#day);
    const map = byDay(tt.meetings, days);
    const today = todayIn(tt.timeZone);
    return html`${this.#nav(
        this.t('inst.course.tt.prevWeek'),
        this.t('inst.course.tt.nextWeek'),
        this.t('inst.course.tt.weekOf', { day: this.localDay(days[0] ?? this.#day) }),
        7,
      )}
      <div class="co-week">
        ${days.map(
          d =>
            html`<div class="co-day" ?data-today=${d === today}>
              <b>${this.localDay(d, 'weekday')}</b>
              ${(map.get(d) ?? []).map(m => this.#event(c, m, false))}
            </div>`,
        )}
      </div>
      ${tt.meetings.length ? nothing : muted(this.t('inst.course.tt.noLessons'))}`;
  }

  #dayView(c: InstContext, tt: ClassGetTimetableOutput): TemplateResult {
    const list = byDay(tt.meetings, [this.#day]).get(this.#day) ?? [];
    return html`${this.#nav(this.t('inst.course.tt.prevDay'), this.t('inst.course.tt.nextDay'), this.localDay(this.#day, 'weekday'), 1)}
    ${
      list.length
        ? html`<ul class="ia-list">
            ${list.map(m => html`<li class="ia-item">${this.#event(c, m, true)}</li>`)}
          </ul>`
        : muted(this.t('inst.course.tt.noDay'))
    }`;
  }

  #slotRow(c: InstContext, p: Plan, s: Slot, i: number, rooms: Setup['rooms']): TemplateResult {
    const set = (k: keyof Slot, v: string): void => {
      (s as Record<string, unknown>)[k] = k === 'weekday' ? Number(v) : v;
    };
    const on = (k: keyof Slot) => (e: Event) => {
      set(k, (e.target as HTMLInputElement).value);
    };
    const lbl = (k: string): string => this.t('inst.course.tt.col.' + k);
    return html`<tr>
      <td data-label=${lbl('day')}>
        <select aria-label=${lbl('day')} @change=${on('weekday')}>
          ${[1, 2, 3, 4, 5, 6, 7].map(
            w =>
              html`<option value=${w} ?selected=${w === s.weekday}>
                ${this.localDay(addDays('2027-01-04', w - 1), 'weekday').split(/[ ,]/)[0]}
              </option>`,
          )}
        </select>
      </td>
      <td data-label=${lbl('starts')}>
        <input type="time" aria-label=${lbl('starts')} .value=${s.starts} required @change=${on('starts')} />
      </td>
      <td data-label=${lbl('ends')}><input type="time" aria-label=${lbl('ends')} .value=${s.ends} required @change=${on('ends')} /></td>
      <td data-label=${lbl('room')}>
        <select aria-label=${lbl('room')} @change=${on('resourceId')}>
          <option value="">${this.t('inst.course.tt.noRoom')}</option>
          ${rooms.map(r => html`<option value=${r.id} ?selected=${r.id === s.resourceId}>${r.name}</option>`)}
        </select>
      </td>
      <td data-label=${lbl('teacher')}>
        <select aria-label=${lbl('teacher')} @change=${on('teacherId')}>
          ${p.staff.map(x => html`<option value=${x.personId} ?selected=${x.personId === s.teacherId}>${personName(c, this.t.bind(this), x.personId)}</option>`)}
        </select>
      </td>
      <td>
        <button
          type="button"
          class="ia-btn"
          aria-label=${this.t('inst.course.tt.remove')}
          @click=${() => {
            p.slots.splice(i, 1);
            this.requestUpdate();
          }}
        >
          ${icon('trash')}
        </button>
      </td>
    </tr>`;
  }

  #classesView(c: InstContext): TemplateResult {
    const st = this.#setup,
      p = this.#plan;
    if (!st) {
      void this.#loadSetup(c);
      return html`<div class="ia-state ia-loading" role="status">${this.t('inst.state.loading')}</div>`;
    }
    if (!st.classes.length) return muted(this.t('inst.course.tt.noClasses', this.termWords));
    const cls = st.classes.find(x => x.id === p?.classId);
    return html`${field(
      this.t('inst.course.tt.class', this.termWords),
      html`<select name="classId" @change=${(e: Event) => void this.#loadPlan(c, (e.target as HTMLSelectElement).value)}>
        ${st.classes.map(x => html`<option value=${x.id} ?selected=${x.id === p?.classId}>${x.title}</option>`)}
      </select>`,
    )}
    ${this.#planError ? html`<p class="ia-err" role="alert">${this.explain(this.#planError)}</p>` : nothing}
    ${
      p
        ? html`<form @submit=${(e: Event) => void this.#savePlan(e)}>
            <h2>${this.t('inst.course.tt.meetings', { title: cls?.title ?? '' })}</h2>
            ${
              p.slots.length
                ? html`<table class="co-table">
                    <thead>
                      <tr>
                        ${['day', 'starts', 'ends', 'room', 'teacher'].map(k => html`<th scope="col">${this.t('inst.course.tt.col.' + k)}</th>`)}
                        <th scope="col"><span class="co-sr">${this.t('inst.course.tt.remove')}</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      ${p.slots.map((s, i) => this.#slotRow(c, p, s, i, st.rooms))}
                    </tbody>
                  </table>`
                : muted(this.t('inst.course.tt.noSlots'))
            }
            ${row(
              btn(this.t('inst.course.tt.add'), 'plus', () => {
                p.slots.push({ weekday: 1, starts: '09:00', ends: '09:45', resourceId: '', teacherId: p.staff[0]?.personId ?? '' });
                this.requestUpdate();
              }),
            )}
            <div class="ic-two">
              ${field(
                this.t('inst.course.tt.from'),
                html`<input
                  type="date"
                  required
                  .value=${p.from}
                  @change=${(e: Event) => {
                    p.from = (e.target as HTMLInputElement).value;
                  }}
                />`,
              )}
              ${field(
                this.t('inst.course.tt.until'),
                html`<input
                  type="date"
                  required
                  .value=${p.until}
                  @change=${(e: Event) => {
                    p.until = (e.target as HTMLInputElement).value;
                  }}
                />`,
              )}
            </div>
            <p class="ia-row ia-muted">
              ${this.t('inst.course.tt.holidays')} ${instTip(this.t.bind(this), this.t('inst.course.tt.holidaysTip'))}
            </p>
            ${this.failure('timetable')} ${row(btn(this.t('inst.course.tt.save'), 'check', undefined, { main: true, off: !!this.busy }))}
          </form>`
        : nothing
    }`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const admin = c.can('owner', 'admin');
    // the default first (an admin's: every class; everyone else's: the week), each view at its address (?view=)
    const views: [string, string][] = [
      ...(admin ? ([['classes', this.word('classes', false)]] as [string, string][]) : []),
      ['week', this.t('inst.course.tt.view.week')],
      ['day', this.t('inst.course.tt.view.day')],
    ];
    const view = this.viewNow(views.map(v => v[0])) as View;
    const body = this.#week.render(this.i18n, ({ tt, feed }) => {
      if (!tt) return this.#feedCard(feed);
      return html`${this.seg(this.t('inst.course.tt.views'), views, view)}
      ${view === 'classes' ? this.#classesView(c) : view === 'day' ? this.#dayView(c, tt) : this.#weekView(c, tt)}
      ${muted(this.t('inst.course.tt.zone', { zone: tt.timeZone }))} ${this.#feedCard(feed)}`;
    });
    return html`<section class="ia-page ia-class ia-course co-timetable" data-view=${view}>
      <h1>${this.t(c.can('owner', 'admin', 'teacher', 'staff', 'learner') ? 'inst.course.tt.title' : 'inst.course.feed.title')}</h1>
      ${body}
    </section>`;
  }
}
