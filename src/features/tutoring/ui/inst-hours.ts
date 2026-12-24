/**
 * #/inst/tutor/hours — a tutor's weekly hours (docs/adr/042): windows per weekday as wall-clock times in their time zone
 * (a 17:00 lesson stays at 17:00 when summer time starts or ends), the lesson's length, the pause after it, the least
 * notice, how far ahead learners book, and the cancellation policy. Saving replaces the earlier hours whole; the form
 * starts from the saved hours (tutor.get_availability reads them back whole), else from the server's defaults in the
 * device's zone; when they cannot be read, the screen says so and offers no Save. After saving, the screen says how many free slots the next seven days now offer.
 */
import { html, type TemplateResult } from 'lit';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { InstLoad } from '../../../ui/screens/inst/kit.ts';
import { field, ico, iso, TutorScreen } from './inst-kit.ts';

const DAY = 86_400_000;
/** 1 Monday … 7 Sunday (ISO), and a Monday to name them by the locale */
const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const MONDAY = Date.UTC(2024, 0, 1, 12);

interface Window {
  readonly day: number;
  start: string;
  end: string;
}

/**
 * the saved hours, or the server's defaults (tutor.get_availability always answers them); a failed read is the screen's
 * error with Try again, so nothing is saved over hours that could not be read
 */
async function load(ctx: InstContext) {
  const a = await ctx.ops.tutorGetAvailability({ tenantId: ctx.tenant.id });
  return a.saved
    ? { ...a, set: true }
    : { ...a, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, rules: a.rules.length ? a.rules : null, set: false };
}

export class TutorHours extends TutorScreen {
  static override properties = { ...TutorScreen.properties, windows: { state: true }, free: { state: true } };
  declare windows: Window[];
  /** the free slots of the next seven days, after saving */
  declare free: number | null;
  #data = new InstLoad(this, async ctx => {
    const d = await load(ctx);
    if (d.rules) this.windows = d.rules.map(w => ({ ...w }));
    return d;
  });

  constructor() {
    super();
    this.windows = [1, 2, 3, 4, 5].map(day => ({ day, start: '09:00', end: '17:00' }));
    this.free = null;
  }

  async #save(e: Event): Promise<void> {
    e.preventDefault();
    const c = this.ctx;
    if (!c) return;
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const num = (k: string): number => Number(f.get(k));
    const input = {
      tenantId: c.tenant.id,
      timeZone: (f.get('tz') as string | null)?.trim() ?? '',
      rules: this.windows.map(w => ({ day: w.day, start: w.start, end: w.end })),
      lessonMinutes: num('lesson'),
      bufferMinutes: num('buffer'),
      noticeHours: num('notice'),
      horizonDays: num('horizon'),
      freeCancelHours: num('free'),
      lateCancelPercent: num('late'),
    };
    if (
      !(await this.command(
        'save',
        input,
        key => c.ops.tutorSetAvailability(input, { idempotencyKey: key }),
        this.t('inst.tutor.hours.saved'),
      ))
    )
      return;
    const now = Date.now();
    this.free = await c.ops
      .tutorFindSlots({ tenantId: c.tenant.id, tutorId: c.person, from: iso(now), to: iso(now + 7 * DAY) })
      .then(s => s.slots.length)
      .catch(() => null);
  }

  #set(w: Window, k: 'start' | 'end', e: Event): void {
    w[k] = (e.target as HTMLInputElement).value;
    this.windows = [...this.windows];
  }

  override render(): TemplateResult {
    if (!this.ctx) return html``;
    return html`<section class="ia-page ia-tutor">
      <h1>${this.t('inst.tutor.hours.title')}</h1>
      ${this.#data.render(this.i18n, d => this.#form(d))}
    </section>`;
  }

  #form(d: Awaited<ReturnType<typeof load>>): TemplateResult {
    const n = (name: string, label: string, value: number, [min, max]: readonly [number, number], tip?: string) =>
      field(
        label,
        html`<input type="number" name=${name} min=${min} max=${max} step="1" required inputmode="numeric" value=${value} />`,
        tip,
      );
    return html`<p class="ia-muted">${this.t(d.set ? 'inst.tutor.hours.replace' : 'inst.tutor.hours.first')}</p>
      <form @submit=${(e: Event) => void this.#save(e)}>
        ${field(this.t('inst.tutor.hours.zone'), html`<input name="tz" required maxlength="64" value=${d.timeZone} autocomplete="off" />`, this.t('inst.tutor.hours.zoneTip'))}
        ${DAYS.map(day => {
          const label = this.i18n.format.date(MONDAY + (day - 1) * DAY, { weekday: 'long', timeZone: 'UTC' });
          const mine = this.windows.filter(w => w.day === day);
          return html`<fieldset class="tt-day ia-card">
            <legend>${label}</legend>
            ${mine.length ? '' : html`<span class="ia-muted">${this.t('inst.tutor.hours.off')}</span>`}
            ${mine.map(
              w =>
                html`<div class="tt-win">
                  ${field(
                    this.t('inst.tutor.hours.from'),
                    html`<input
                      type="time"
                      required
                      .value=${w.start}
                      @change=${(e: Event) => {
                        this.#set(w, 'start', e);
                      }}
                    />`,
                  )}
                  ${field(
                    this.t('inst.tutor.hours.to'),
                    html`<input
                      type="time"
                      required
                      .value=${w.end}
                      @change=${(e: Event) => {
                        this.#set(w, 'end', e);
                      }}
                    />`,
                  )}
                  <button
                    type="button"
                    class="ia-btn"
                    aria-label=${this.t('inst.tutor.hours.remove', { day: label })}
                    @click=${() => {
                      this.windows = this.windows.filter(x => x !== w);
                    }}
                  >
                    ${ico('trash', '')}
                  </button>
                </div>`,
            )}
            <button
              type="button"
              class="ia-btn"
              @click=${() => {
                this.windows = [...this.windows, { day, start: mine.at(-1)?.end ?? '09:00', end: '20:00' }];
              }}
            >
              ${ico('plus', this.t('inst.tutor.hours.add'))}
            </button>
          </fieldset>`;
        })}
        <div class="tt-fields">
          ${n('lesson', this.t('inst.tutor.hours.lesson'), d.lessonMinutes, [15, 240])}
          ${n('buffer', this.t('inst.tutor.hours.buffer'), d.bufferMinutes, [0, 120], this.t('inst.tutor.hours.bufferTip'))}
          ${n('notice', this.t('inst.tutor.hours.notice'), d.noticeHours, [0, 168], this.t('inst.tutor.hours.noticeTip'))}
          ${n('horizon', this.t('inst.tutor.hours.horizon'), d.horizonDays, [1, 365], this.t('inst.tutor.hours.horizonTip'))}
          ${n('free', this.t('inst.tutor.hours.freeCancel'), d.freeCancelHours, [0, 168], this.t('inst.tutor.hours.freeCancelTip'))}
          ${n('late', this.t('inst.tutor.hours.late'), d.lateCancelPercent, [0, 100], this.t('inst.tutor.hours.lateTip'))}
        </div>
        ${this.said('save')} ${this.submit('save', this.t('inst.tutor.hours.save'))}
        ${this.free === null ? '' : html`<p class="ia-muted" role="status">${this.t('inst.tutor.hours.freeNow', { n: this.free })}</p>`}
      </form>`;
  }
}
