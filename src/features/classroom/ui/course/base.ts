/**
 * The base of the course screens (phase 4): the class area's screen (one way to run a command, its error under the form)
 * with the course sheet, the words of the institution's kind ({classWord}, docs/adr/073), the words of a refusal by its
 * rule (the features' own: inst.class.problem.*, inst.plan.schedule.problem.*, inst.library.problem.*,
 * inst.calendar.problem.*), a segmented toggle between views, a pill and a LocalDay in the interface language.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { icon, type IconName } from '../../../../ui/kit/icons.ts';
import { adoptInstCss, errorText } from '../../../../ui/screens/inst/kit.ts';
import { termWord } from '../../../../ui/screens/inst/spaces.ts';
import { ClassScreen, ruleOf } from '../inst-base.ts';
import { COURSE_CSS } from './css.ts';

/** where each feature keeps the words of its refusals' rules */
const RULE_WORDS = ['inst.class.problem.', 'inst.plan.schedule.problem.', 'inst.library.problem.', 'inst.calendar.problem.'];

export type Tone = 'ok' | 'warn' | 'bad' | 'plain' | '';

export class CourseScreen extends ClassScreen {
  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-course', COURSE_CSS);
  }

  /** the class of the address (#/inst/class/<classId>/…) */
  protected get classId(): string {
    return this.ctx?.params['classId'] ?? '';
  }

  /** a term's word in this institution, as it stands inside a sentence (German keeps its capital); `inSentence` false: as a name */
  protected word(term: string, inSentence = true): string {
    const w = termWord(this.i18n, term, this.ctx?.tenant.kind, this.i18n.locale());
    return !inSentence || /^de\b/.test(this.i18n.locale()) ? w : w.toLocaleLowerCase(this.i18n.locale());
  }

  /** the words every refusal may name */
  protected get termWords(): Record<string, string> {
    return {
      classWord: this.word('class'),
      learnerWord: this.word('learner'),
      lessonWord: this.word('lesson'),
      unitWord: this.word('unit'),
    };
  }

  /** a refusal in the words of its rule, else the area's words for the error */
  protected explain = (e: unknown): string | null => {
    const rule = ruleOf(e);
    const params = { ...((e as { params?: Record<string, string | number> } | null)?.params ?? {}), ...this.termWords };
    if (rule) for (const p of RULE_WORDS) if (this.i18n.has(p + rule)) return this.t(p + rule, params);
    return errorText(this.i18n, e);
  };

  /** a command of this screen with its refusals in their rule's words */
  protected cmd<T>(what: string, input: unknown, fn: (idempotencyKey: string) => Promise<T>): Promise<T | null> {
    return this.run(what, input, fn, this.explain);
  }

  /** a LocalDay (YYYY-MM-DD) of the tenant in the interface language, never shifted by the device's zone */
  protected localDay(day: string, style: 'medium' | 'short' | 'weekday' = 'medium'): string {
    const at = day + 'T12:00:00Z';
    return style === 'weekday'
      ? this.i18n.format.date(at, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
      : this.i18n.format.date(at, { dateStyle: style, timeZone: 'UTC' });
  }

  /** an instant in the interface language, in a time zone (the tenant's) */
  protected moment(iso: string, timeZone?: string): string {
    return this.i18n.format.date(iso, { dateStyle: 'medium', timeStyle: 'short', ...(timeZone ? { timeZone } : {}) });
  }

  /** a toggle between the views of a screen: one row of buttons, the current one pressed */
  protected seg(label: string, items: readonly (readonly [string, string])[], current: string, pick: (id: string) => void): TemplateResult {
    return html`<div class="co-seg" role="group" aria-label=${label}>
      ${items.map(
        ([id, text]) =>
          html`<button
            type="button"
            data-view=${id}
            aria-pressed=${String(id === current)}
            @click=${() => {
              pick(id);
            }}
          >
            ${text}
          </button>`,
      )}
    </div>`;
  }
}

/** a pill of a status */
export const pill = (text: string, tone: Tone = ''): TemplateResult =>
  html`<span class=${tone ? `ia-pill co-pill-${tone}` : 'ia-pill'}>${text}</span>`;

/** a chip that links somewhere (a class's course screens) */
export const chip = (label: string, ic: IconName, href: string, current = false): TemplateResult =>
  html`<a class="co-chip" href=${href} aria-current=${current ? 'page' : nothing}>${icon(ic)}<span>${label}</span></a>`;

/** a dialog of the kit (a native modal): `open` drawn from the screen's state, `close` when it is dismissed */
export const overlay = (heading: string, open: boolean, close: () => void, body: unknown): TemplateResult =>
  html`<noema-dialog
    heading=${heading}
    .open=${open}
    @noema-close=${() => {
      close();
    }}
    >${open ? body : nothing}</noema-dialog
  >`;
