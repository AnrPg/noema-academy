/**
 * The head of a lesson's page (the course's #/lesson/<id>; docs/LANGUAGES.md §6.7, D22, D23): its step and title, the
 * lesson's four-step ladder over the languages that can learn it now (words to recognise → words to produce → theory → the
 * theory practised: a step is done when it is done in every language) and the one primary button (Continue · the next
 * step); Deepen and the Aa· switch wait in the frame's ⋮ (the lesson's page).
 *
 *   <noema-lang-lesson-head .port=${coursePort} node="fd.01"></noema-lang-lesson-head>
 */
import { html, nothing, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import type { CoursePort, LessonHead } from './course-port.ts';

export class NoemaLangLessonHead extends NoemaScreen {
  static override properties = { port: { attribute: false }, node: { type: String } };
  declare port: CoursePort | null;
  declare node: string;

  constructor() {
    super();
    this.port = null;
    this.node = '';
  }

  #ladder(m: LessonHead): TemplateResult | typeof nothing {
    const L = m.ladder;
    if (!L) return nothing;
    return html`<ol class="lx-ladder">
      ${L.steps.map(
        s =>
          html`<li class=${s.done ? 'done' : s.id === L.next ? 'now' : s.open ? 'open' : 'later'} data-step=${s.id}>
            ${s.done ? '✓ ' : ''}${this.t('lang.step.' + s.id)}
          </li>`,
      )}
    </ol>`;
  }

  override render(): TemplateResult {
    const P = this.port,
      m = P?.lessonHead(this.node);
    if (!P || !m) return html``;
    const next = m.ladder?.next ?? null;
    return html`<h1><span class="lx-step">${m.step}</span> ${m.title}</h1>
      ${this.#ladder(m)}
      <div class="row lx-actions">
        ${
          m.can.length
            ? html`<button
                class="btn primary lx-continue"
                type="button"
                data-step=${next ?? 'done'}
                @click=${() => {
                  P.continueLesson(this.node, m.can);
                }}
              >
                ${next ? this.t('lang.step.continue', { step: this.t('lang.step.' + next) }) : this.t('lang.step.review')}
              </button>`
            : html`<span class="lx-note">${this.t('lang.lesson.locked')}</span>`
        }
      </div>`;
  }
}
