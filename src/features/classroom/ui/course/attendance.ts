/**
 * #/inst/class/<classId>/attendance — a lesson's attendance (docs/adr/081; the owner's choice A: a tap list, with a
 * button to send the check-in QR as B and one for the summary view as C).
 *
 *   List (A)       today's lessons of the class (its timetable, else now): every learner starts present, a tap marks
 *                  Late or Absent; Save (class.record_attendance)
 *   Check-in (B)   opens the lesson's QR check-in for ten minutes (class.open_check_in): the QR (a link that checks the
 *                  learner in on their own device) and its code, which change every 30 seconds; names tick themselves as
 *                  learners check in; the rest are marked by hand
 *   Summary (C)    the week: learners by lessons, each cell's status (an excuse turns an absence into excused), the share
 *                  present; Record an excuse (class.excuse_absence)
 *
 * A learner sees their own summary and, while a lesson's check-in is open, a field for its code.
 * #/inst/class/<classId>/checkin?lesson=…&code=… — the check-in a QR opens (class.check_in_qr), one press.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ClassGetAttendanceOutput, ClassOpenCheckInOutput } from '../../../../contracts/generated/ops-sdk.ts';
import { icon } from '../../../../ui/kit/icons.ts';
import { InstLoad, instTip, personName } from '../../../../ui/screens/inst/kit.ts';
import type { InstContext } from '../../../../ui/screens/inst/registry.ts';
import { btn, field, muted, row } from '../inst-base.ts';
import { CourseScreen, overlay, pill, type Tone } from './base.ts';
import { appLink, qrImage } from './live.ts';
import { addDays, localParts, mondayOf, sheetOf, statusIn, todayIn, weekOf, type Mark } from './model.ts';

type Lesson = NonNullable<ClassGetAttendanceOutput['lessons']>[number];
type Status = ClassGetAttendanceOutput['marks'][number]['status'];
const MARKS: readonly Mark[] = ['present', 'late', 'absent'];
const TONE: Readonly<Record<Status, Tone>> = { present: 'ok', late: 'warn', absent: 'bad', excused: '', unmarked: 'plain' };
const ICON = { present: 'check', late: 'alert', absent: 'close' } as const;
const HOUR = 3_600_000;
/** a span of instants around a few local days, wide enough for any time zone (the lessons are then read by local day) */
const span = (first: string, last: string): { from: string; to: string } => ({
  from: new Date(Date.parse(first + 'T00:00:00Z') - 14 * HOUR).toISOString(),
  to: new Date(Date.parse(last + 'T23:59:59Z') + 14 * HOUR).toISOString(),
});

interface Slot {
  readonly at: string;
  readonly label: string;
  readonly lessonId: string | null;
}

export class CourseAttendance extends CourseScreen {
  #data = new InstLoad(
    this,
    async ctx => {
      const t = ctx.tenant.id,
        classId = this.classId;
      const space = await ctx.ops.classGetSpace({ tenantId: t, classId });
      const runs = space.space.teacher || ctx.can('owner', 'admin');
      if (!runs) {
        const mine = await ctx.ops.classGetAttendance({ tenantId: t, classId, learnerId: ctx.person });
        return { title: space.space.title, runs, learners: [] as string[], zone: '', today: '', slots: [] as Slot[], day: mine };
      }
      const learners = space.members.filter(m => m.role === 'learner').map(m => m.personId);
      await ctx.people.load(learners);
      const dev = todayIn(undefined);
      const tt = await ctx.ops
        .classGetTimetable({ tenantId: t, classId, from: addDays(dev, -1), to: addDays(dev, 1) })
        .catch(() => ({ timeZone: 'UTC', meetings: [] }));
      const zone = tt.timeZone,
        today = todayIn(zone);
      const day = await ctx.ops.classGetAttendance({ tenantId: t, classId, ...span(today, today) });
      const lessons = (day.lessons ?? []).filter(l => localParts(l.startsAt, zone).day === today);
      const slots: Slot[] = tt.meetings
        .filter(m => m.day === today)
        .map(m => ({ at: m.from, label: `${m.starts}–${m.ends}${m.room ? ' · ' + m.room : ''}`, lessonId: null }));
      for (const l of lessons) {
        const s = slots.findIndex(x => Date.parse(x.at) === Date.parse(l.startsAt));
        if (s >= 0) slots[s] = { ...(slots[s] as Slot), lessonId: l.id };
        else slots.push({ at: l.startsAt, label: localParts(l.startsAt, zone).time, lessonId: l.id });
      }
      if (!slots.length) {
        const now = Math.floor(Date.now() / 300_000) * 300_000;
        slots.push({ at: new Date(now).toISOString(), label: localParts(new Date(now).toISOString(), zone).time, lessonId: null });
      }
      slots.sort((a, b) => a.at.localeCompare(b.at));
      return { title: space.space.title, runs, learners, zone, today, slots, day };
    },
    { sameOnView: true },
  );
  get #view(): string {
    return this.viewNow(['list', 'qr', 'summary']);
  }
  #at = '';
  #sheet: Map<string, Mark> | null = null;
  #sheetFor = '';
  #check: ClassOpenCheckInOutput | null = null;
  #checked = new Set<string>();
  #timer: ReturnType<typeof setTimeout> | null = null;
  #week: { from: string; days: readonly string[]; data: ClassGetAttendanceOutput } | null = null;
  #weekError: unknown = null;
  #excuse = false;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#stop();
  }

  #stop(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  #slot(slots: readonly Slot[]): Slot {
    const now = Date.now();
    const pick = slots.find(s => s.at === this.#at) ?? [...slots].reverse().find(s => Date.parse(s.at) <= now + 15 * 60_000) ?? slots[0];
    return pick as Slot;
  }

  async #save(c: InstContext, slot: Slot, marks: ReadonlyMap<string, Mark>): Promise<void> {
    const input = {
      tenantId: c.tenant.id,
      classId: this.classId,
      ...(slot.lessonId ? { lessonId: slot.lessonId } : { startsAt: slot.at }),
      marks: [...marks].map(([learnerId, mark]) => ({ learnerId, mark })),
    };
    const r = await this.cmd('save', input, k => c.ops.classRecordAttendance(input, { idempotencyKey: k }));
    if (r) {
      c.toast(this.t('inst.course.att.saved', { n: r.marks.filter(m => m.mark === 'absent').length }));
      this.#sheet = null;
      void this.#data.reload();
    }
  }

  async #openCheckIn(c: InstContext, slot: Slot): Promise<void> {
    const input = {
      tenantId: c.tenant.id,
      classId: this.classId,
      minutes: 10,
      ...(slot.lessonId ? { lessonId: slot.lessonId } : { startsAt: slot.at }),
    };
    const r = await this.cmd('checkin', input, k => c.ops.classOpenCheckIn(input, { idempotencyKey: k }));
    if (r) {
      this.#check = r;
      this.#checked = new Set();
      this.#tick();
    }
  }

  /** the code again when it changes, and who checked in, every few seconds while the check-in is open */
  #tick(): void {
    this.#stop();
    const c = this.ctx,
      k = this.#check;
    if (!c || !k || !this.isConnected) return;
    const t = c.tenant.id,
      lessonId = k.lesson.id;
    void Promise.all([
      c.ops.classGetCheckInCode({ tenantId: t, classId: this.classId, lessonId }),
      c.ops.classGetAttendance({ tenantId: t, classId: this.classId, lessonId }),
    ]).then(
      ([code, sheet]) => {
        if (this.#check?.lesson.id !== lessonId) return;
        this.#check = code.open
          ? { ...k, ...(code.code ? { code: code.code } : {}), ...(code.changesAt ? { changesAt: code.changesAt } : {}) }
          : { lesson: k.lesson };
        this.#checked = new Set(
          sheet.marks.filter(m => m.source === 'qr' || m.mark === 'present' || m.mark === 'late').map(m => m.learnerId),
        );
        this.requestUpdate();
        if (code.open)
          this.#timer = setTimeout(() => {
            this.#tick();
          }, 4000);
      },
      () => {
        this.#timer = setTimeout(() => {
          this.#tick();
        }, 8000);
      },
    );
  }

  async #markOne(c: InstContext, learnerId: string): Promise<void> {
    const k = this.#check;
    if (!k) return;
    const input = { tenantId: c.tenant.id, classId: this.classId, lessonId: k.lesson.id, marks: [{ learnerId, mark: 'present' as const }] };
    if (await this.cmd('one', input, key => c.ops.classRecordAttendance(input, { idempotencyKey: key }))) {
      this.#checked.add(learnerId);
      this.requestUpdate();
    }
  }

  async #loadWeek(c: InstContext, today: string): Promise<void> {
    const days = weekOf(this.#week?.from ?? today);
    try {
      const data = await c.ops.classGetAttendance({
        tenantId: c.tenant.id,
        classId: this.classId,
        ...span(days[0] ?? today, days[6] ?? today),
      });
      this.#week = { from: days[0] ?? today, days, data };
      this.#weekError = null;
    } catch (e) {
      this.#weekError = e;
    }
    this.requestUpdate();
  }

  async #saveExcuse(e: Event, c: InstContext): Promise<void> {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    const from = CourseScreen.field(f, 'from'),
      to = CourseScreen.field(f, 'to') || from;
    const note = CourseScreen.field(f, 'note');
    const input = {
      tenantId: c.tenant.id,
      classId: this.classId,
      learnerId: CourseScreen.field(f, 'learnerId'),
      from: new Date(from + 'T00:00:00').toISOString(),
      to: new Date(to + 'T23:59:00').toISOString(),
      kind: CourseScreen.field(f, 'kind') as 'illness' | 'appointment' | 'family' | 'other',
      ...(note ? { note } : {}),
    };
    const r = await this.cmd('excuse', input, k => c.ops.classExcuseAbsence(input, { idempotencyKey: k }));
    if (r) {
      c.toast(this.t('inst.course.att.excused', { n: r.excused }));
      this.#excuse = false;
      this.#week = null;
      this.requestUpdate();
    }
  }

  #list(c: InstContext, learners: readonly string[], slot: Slot, sheet: Map<string, Mark>): TemplateResult {
    return html`<ul class="ia-list">
        ${learners.map(l => {
          const m = sheet.get(l) ?? 'present';
          const name = personName(c, this.t.bind(this), l);
          return html`<li class="ia-item" data-learner=${l} data-mark=${m}>
            <span class="co-split"><b>${name}</b>${pill(this.t('inst.class.attendance.' + m), TONE[m])}</span>
            <div class="co-marks" role="group" aria-label=${name}>
              ${MARKS.map(
                x =>
                  html`<button
                    type="button"
                    class="ia-btn"
                    data-set=${x}
                    aria-pressed=${String(x === m)}
                    @click=${() => {
                      sheet.set(l, x);
                      this.requestUpdate();
                    }}
                  >
                    ${icon(ICON[x])}<span>${this.t('inst.class.attendance.' + x)}</span>
                  </button>`,
              )}
            </div>
          </li>`;
        })}
      </ul>
      ${this.failure('save')}
      ${row(btn(this.t('inst.course.att.save'), 'check', () => void this.#save(c, slot, sheet), { main: true, off: !!this.busy }))}
      ${muted(this.t('inst.course.att.saveHint'))}`;
  }

  #checkIn(c: InstContext, learners: readonly string[], slot: Slot): TemplateResult {
    const k = this.#check;
    if (!k || !k.code)
      return html`<p class="ia-row">${this.t('inst.course.att.qrLead')} ${instTip(this.t.bind(this), this.t('inst.course.att.qrTip'))}</p>
        ${k ? muted(this.t('inst.course.att.qrClosed')) : nothing} ${this.failure('checkin')}
        ${row(btn(this.t('inst.course.att.qrOpen'), 'target', () => void this.#openCheckIn(c, slot), { main: true, off: !!this.busy }))}`;
    const link = appLink(c.href('course.checkin', { classId: this.classId }, { lesson: k.lesson.id, code: k.code }));
    const rest = learners.filter(l => !this.#checked.has(l));
    return html`<div class="ia-card co-qr">
        ${qrImage(link, this.t('inst.course.att.qr'))}
        <b>${this.t('inst.course.att.scan')}</b>
        <span class="co-big">${k.code}</span>
        ${muted(this.t('inst.course.att.changes'))}
      </div>
      <p role="status"><b>${this.t('inst.course.att.inN', { n: learners.length - rest.length, of: learners.length })}</b></p>
      <ul class="ia-list">
        ${rest.map(
          l =>
            html`<li class="ia-item co-split">
              <span>${personName(c, this.t.bind(this), l)}</span
              >${btn(this.t('inst.course.att.markPresent'), 'check', () => void this.#markOne(c, l), { off: !!this.busy })}
            </li>`,
        )}
      </ul>
      ${this.failure('one')}`;
  }

  #summary(c: InstContext, learners: readonly string[], today: string, zone: string): TemplateResult {
    const w = this.#week;
    if (this.#weekError) return html`<p class="ia-err" role="alert">${this.explain(this.#weekError)}</p>`;
    if (!w) {
      void this.#loadWeek(c, today);
      return html`<div class="ia-state ia-loading" role="status">${this.t('inst.state.loading')}</div>`;
    }
    const lessons = (w.data.lessons ?? [])
      .filter(l => w.days.includes(localParts(l.startsAt, zone).day))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const head = (l: Lesson): string => {
      const p = localParts(l.startsAt, zone);
      return `${this.localDay(p.day, 'weekday')} ${p.time}`;
    };
    const rate = (id: string): string => {
      const r = w.data.learners?.find(x => x.learnerId === id)?.summary.rate;
      return r === undefined ? '—' : this.i18n.format.number(r, { style: 'percent', maximumFractionDigits: 0 });
    };
    const move = (n: number): void => {
      this.#week = { ...w, from: addDays(w.from, n) };
      void this.#loadWeek(c, today);
    };
    return html`<div class="ia-row">
        <button
          type="button"
          class="ia-btn"
          aria-label=${this.t('inst.course.tt.prevWeek')}
          @click=${() => {
            move(-7);
          }}
        >
          ${icon('prev')}
        </button>
        <b>${this.t('inst.course.tt.weekOf', { day: this.localDay(mondayOf(w.from)) })}</b>
        <button
          type="button"
          class="ia-btn"
          aria-label=${this.t('inst.course.tt.nextWeek')}
          @click=${() => {
            move(7);
          }}
        >
          ${icon('forward')}
        </button>
      </div>
      ${
        lessons.length
          ? html`<table class="co-table">
              <thead>
                <tr>
                  <th scope="col">${this.word('learner', false)}</th>
                  ${lessons.map(l => html`<th scope="col">${head(l)}</th>`)}
                  <th scope="col">${this.t('inst.course.att.rate')}</th>
                </tr>
              </thead>
              <tbody>
                ${learners.map(
                  id =>
                    html`<tr>
                      <th scope="row">${personName(c, this.t.bind(this), id)}</th>
                      ${lessons.map(l => {
                        const s = statusIn(w.data.marks, id, l.id);
                        return html`<td data-label=${head(l)}>${pill(this.t('inst.class.attendance.' + s), TONE[s])}</td>`;
                      })}
                      <td data-label=${this.t('inst.course.att.rate')}>${rate(id)}</td>
                    </tr>`,
                )}
              </tbody>
            </table>`
          : muted(this.t('inst.course.att.noWeek'))
      }
      ${row(
        btn(this.t('inst.course.att.excuse'), 'doc', () => {
          this.#excuse = true;
          this.requestUpdate();
        }),
      )}
      ${overlay(
        this.t('inst.course.att.excuse'),
        this.#excuse,
        () => {
          this.#excuse = false;
          this.requestUpdate();
        },
        html`<form class="ia-class ia-course" @submit=${(e: Event) => void this.#saveExcuse(e, c)}>
          ${field(
            this.word('learner', false),
            html`<select name="learnerId" required>
              ${learners.map(l => html`<option value=${l}>${personName(c, this.t.bind(this), l)}</option>`)}
            </select>`,
          )}
          <div class="ic-two">
            ${field(this.t('inst.course.att.from'), html`<input type="date" name="from" required .value=${today} />`)}
            ${field(this.t('inst.course.att.to'), html`<input type="date" name="to" .value=${today} />`)}
          </div>
          ${field(
            this.t('inst.course.att.why'),
            html`<select name="kind">
              ${(['illness', 'appointment', 'family', 'other'] as const).map(k => html`<option value=${k}>${this.t('inst.class.excuse.' + k)}</option>`)}
            </select>`,
          )}
          ${field(this.t('inst.course.att.note'), html`<input name="note" maxlength="500" autocomplete="off" />`)} ${this.failure('excuse')}
          ${row(btn(this.t('inst.course.att.excuseDo'), 'check', undefined, { main: true, off: !!this.busy }))}
        </form>`,
      )}`;
  }

  #learner(c: InstContext, d: ClassGetAttendanceOutput, title: string): TemplateResult {
    const s = d.summary;
    const open = (d.lessons ?? []).find(l => l.checkInUntil && Date.parse(l.checkInUntil) > Date.now());
    return html`<h1>${this.t('inst.course.att.mine', { title })}</h1>
      ${
        open
          ? html`<p>
              <a class="ia-btn ic-main" href=${c.href('course.checkin', { classId: this.classId }, { lesson: open.id })}
                >${icon('target')}<span>${this.t('inst.course.in.title')}</span></a
              >
            </p>`
          : nothing
      }
      <div class="ia-card">
        <b>${s.rate === undefined ? '—' : this.i18n.format.number(s.rate, { style: 'percent', maximumFractionDigits: 0 })}</b>
        ${muted(this.t('inst.course.att.counts', { lessons: s.lessons, present: s.present, late: s.late, absent: s.absent, excused: s.excused }))}
      </div>
      <ul class="ia-list">
        ${d.marks
          .filter(m => m.lessonAt)
          .sort((a, b) => (b.lessonAt ?? '').localeCompare(a.lessonAt ?? ''))
          .map(
            m =>
              html`<li class="ia-item co-split">
                <span>${this.moment(m.lessonAt ?? '')}</span>${pill(this.t('inst.class.attendance.' + m.status), TONE[m.status])}
              </li>`,
          )}
      </ul>`;
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const body = this.#data.render(this.i18n, d => {
      if (!d.runs) return this.#learner(c, d.day, d.title);
      const slot = this.#slot(d.slots);
      if (!this.#sheet || this.#sheetFor !== slot.at) {
        this.#sheet = sheetOf(d.learners, d.day.marks, slot.lessonId);
        this.#sheetFor = slot.at;
      }
      const when = localParts(slot.at, d.zone);
      return html`<div class="ia-head">
          <h1>${this.t('inst.course.att.of', { title: d.title, time: when.time })}</h1>
          ${pill(this.i18n.format.number(d.learners.length))}
        </div>
        ${
          d.slots.length > 1
            ? field(
                this.t('inst.course.att.lesson', this.termWords),
                html`<select
                  @change=${(e: Event) => {
                    this.#at = (e.target as HTMLSelectElement).value;
                    this.#check = null;
                    this.#stop();
                    this.requestUpdate();
                  }}
                >
                  ${d.slots.map(s => html`<option value=${s.at} ?selected=${s.at === slot.at}>${s.label}</option>`)}
                </select>`,
              )
            : nothing
        }
        ${this.seg(
          this.t('inst.course.att.views'),
          [
            ['list', this.t('inst.course.att.view.list')],
            ['qr', this.t('inst.course.att.view.qr')],
            ['summary', this.t('inst.course.att.view.summary')],
          ],
          this.#view,
        )}
        ${
          this.#view === 'qr'
            ? this.#checkIn(c, d.learners, slot)
            : this.#view === 'summary'
              ? this.#summary(c, d.learners, d.today, d.zone)
              : this.#list(c, d.learners, slot, this.#sheet)
        }`;
    });
    return html`<section class="ia-page ia-class ia-course co-attendance">${body}</section>`;
  }
}

export class CourseCheckIn extends CourseScreen {
  #done = '';

  async #go(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = e.target as HTMLFormElement;
    const input = {
      tenantId: c.tenant.id,
      classId: this.classId,
      lessonId: c.query['lesson'] ?? '',
      code: CourseScreen.field(f, 'code').toLowerCase(),
    };
    const r = await this.cmd('in', input, () => c.ops.classCheckInQr(input));
    if (r) {
      this.#done = r.status;
      this.requestUpdate();
    }
  }

  override render(): TemplateResult {
    const c = this.ctx;
    if (!c) return html``;
    const code = c.query['code'] ?? '';
    return html`<section class="ia-page ia-class ia-course co-checkin">
      <h1>${this.t('inst.course.in.title')}</h1>
      ${
        this.#done
          ? html`<p role="status" class="ia-card">
                ${this.t('inst.course.in.done', { status: this.t('inst.class.attendance.' + this.#done) })}
              </p>
              <p><a href=${c.href('course.attendance', { classId: this.classId })}>${this.t('inst.course.in.back')}</a></p>`
          : c.query['lesson']
            ? html`<form class="ia-card" @submit=${(e: Event) => void this.#go(e)}>
                ${field(
                  this.t('inst.course.in.code'),
                  html`<input name="code" required maxlength="8" minlength="8" autocomplete="off" spellcheck="false" .value=${code} />`,
                )}
                ${muted(this.t('inst.course.in.hint'))} ${this.failure('in')}
                ${row(btn(this.t('inst.course.in.do'), 'check', undefined, { main: true, off: !!this.busy }))}
              </form>`
            : muted(this.t('inst.course.in.none'))
      }
    </section>`;
  }
}
