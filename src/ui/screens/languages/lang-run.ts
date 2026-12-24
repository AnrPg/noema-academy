/**
 * A RUN of the course on screen (docs/LANGUAGES.md §6.7, §7.5, D22): today's session, a lesson's step, a block of grammar
 * practice — ✕ stop, its title, the progress bar and the stage: one exercise at a time (<noema-lang-ex>), the small line
 * above it, "Next →" once it is answered (a new word met goes on at once), the theory to read in a lesson, the notice
 * before the lesson check, and the end (<noema-lang-result> for a lesson, the summary of a session or a practice block).
 * The keys 1–9 choose an option.
 *
 *   <noema-lang-session .runs=${ports.runs} .ex=${ports.exercises} .gram=${ports.grammar} .course=${ports.course}></noema-lang-session>
 */
import { html, nothing, type TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { NoemaScreen } from '../screen.ts';
import type { CoursePort } from './course-port.ts';
import type { ExDone, ExercisePort } from '../../../ports/lang-screens/exercises.ts';
import type { GrammarPort } from '../../../ports/lang-screens/grammar.ts';
import type { LangRun, RunStep, RunSummary, RunsPort } from '../../../ports/lang-screens/runs.ts';
import { rail } from './lang-drills.ts';

export class NoemaLangSession extends NoemaScreen {
  static override properties = {
    runs: { attribute: false },
    ex: { attribute: false },
    gram: { attribute: false },
    course: { attribute: false },
  };
  declare runs: RunsPort | null;
  declare ex: ExercisePort | null;
  declare gram: GrammarPort | null;
  declare course: CoursePort | null;
  #run: LangRun | null = null;
  #step: RunStep | null = null;
  /** the exercise on screen is answered: "Next →" */
  #answered = false;
  /** the language of the theory card on screen */
  #readLang = '';
  #n = 0;

  constructor() {
    super();
    this.runs = null;
    this.ex = null;
    this.gram = null;
    this.course = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener('keydown', this.#keys);
  }

  override disconnectedCallback(): void {
    document.removeEventListener('keydown', this.#keys);
    super.disconnectedCallback();
  }

  /** 1–9: the options of the exercise on screen. */
  readonly #keys = (e: KeyboardEvent): void => {
    if (!/^[1-9]$/.test(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (/input|select|textarea/i.test(document.activeElement?.tagName ?? '')) return;
    const b = [...this.querySelectorAll<HTMLButtonElement>('.lx-stage .lx-opts:not([data-done]) .lx-opt')][Number(e.key) - 1];
    b?.click();
  };

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('runs')) {
      this.#run = this.runs?.current() ?? null;
      if (this.#run) this.#next();
    }
  }

  #next(): void {
    const r = this.#run;
    if (!r) return;
    this.#step = r.next();
    this.#answered = false;
    this.#n++;
    if (this.#step.t === 'read') this.#readLang = this.#step.langs[0] ?? '';
    this.requestUpdate();
    if (this.#step.t === 'note' || this.#step.t === 'read') this.#focusNext();
  }

  #focusNext(): void {
    void this.updateComplete.then(() => {
      setTimeout(() => this.querySelector<HTMLElement>('.lx-stage .lx-nextrow .lx-next')?.focus(), 30);
    });
  }

  #done(ok: boolean): void {
    const r = this.#run;
    if (!r || this.#answered) return;
    if (r.answer(ok) === 'next') {
      this.#next();
      return;
    }
    this.#answered = true;
    this.requestUpdate();
    this.#focusNext();
  }

  #nextRow(label: string): TemplateResult {
    return html`<div class="row lx-nextrow">
      <button
        class="btn primary lx-next"
        type="button"
        @click=${() => {
          this.#next();
        }}
      >
        ${label}
      </button>
    </div>`;
  }

  #arrow(): string {
    return this.uiDir === 'rtl' ? '←' : '→';
  }

  #summary(s: RunSummary): TemplateResult {
    const rows = s.rows.map(r => html`<li data-fn=${r.fn ?? nothing} data-lang=${r.lang ?? nothing}>${r.text}</li>`);
    return html`<div class=${s.cls}>
      <h2>${s.title}</h2>
      ${s.text ? html`<p>${s.text}</p>` : nothing}
      ${
        s.rows.length
          ? s.cls.includes('lx-practicedone')
            ? html`<ul class="lx-list">
                ${rows}
              </ul>`
            : html`<ul>
                ${rows}
              </ul>`
          : nothing
      }
      ${s.newWords ?? nothing}
      <div class="row">
        ${s.actions.map(
          a =>
            html`<button class=${'btn' + (a.primary ? ' primary' : '') + (a.cls ? ' ' + a.cls : '')} type="button" @click=${a.run}>
              ${a.label}
            </button>`,
        )}
      </div>
    </div>`;
  }

  #stage(): unknown {
    const s = this.#step,
      P = this.ex,
      G = this.gram;
    if (!s) return nothing;
    switch (s.t) {
      case 'ex':
        return html`<div class="tiny lx-which">${s.which}</div>
          ${this.#keyed(
            html`<noema-lang-ex
              .port=${P}
              .model=${s.model}
              .data=${s.data}
              @lang-ex-done=${(e: CustomEvent<ExDone>) => {
                e.stopPropagation();
                this.#done(e.detail.ok);
              }}
            ></noema-lang-ex>`,
          )}
          ${this.#answered ? this.#nextRow(this.t('lang.drill.next') + ' ' + this.#arrow()) : nothing}`;
      case 'read': {
        const pick = (x: string): void => {
          this.#readLang = x;
          this.requestUpdate();
        };
        const card = !s.fn
          ? html`<noema-lang-typology .port=${G}></noema-lang-typology>`
          : html`${s.langs.length > 1 && G ? rail(G.rail(this.#readLang, pick), pick) : nothing}
              <div>
                ${this.#keyed(html`<noema-lang-gram .port=${G} code=${this.#readLang} fn=${s.fn} compact .pick=${pick}></noema-lang-gram>`)}
              </div>`;
        return html`${card} ${this.#nextRow(this.t('lang.ex.gotIt') + ' ' + this.#arrow())}`;
      }
      case 'note':
        return html`<div class="lx-result">
            <h2>${s.title}</h2>
            <p>${s.text}</p>
          </div>
          ${this.#nextRow(s.button)}`;
      case 'end':
        return s.lesson ? html`<noema-lang-result .model=${s.lesson}></noema-lang-result>` : s.summary ? this.#summary(s.summary) : nothing;
    }
  }

  /** A fresh element for every step (a new exercise starts clean). */
  #keyed(t: TemplateResult): unknown {
    return repeat(
      [this.#n],
      k => k,
      () => t,
    );
  }

  override render(): unknown {
    const r = this.#run;
    if (!r) return nothing;
    const pct = Math.round(this.#step?.t === 'end' ? 100 : r.progress());
    const bar = html`<div
      class="lx-progress"
      role="progressbar"
      aria-label=${r.title || this.t('lang.sess.stop')}
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow=${pct}
    >
      <i style=${'width:' + String(pct) + '%'}></i>
    </div>`;
    const stop = html`<button
      class="btn ghost small"
      type="button"
      @click=${() => {
        r.stop();
      }}
    >
      ✕ ${this.t('lang.sess.stop')}
    </button>`;
    const cls = 'view lx-view lx-session' + (r.kind === 'practice' ? ' lx-practice' : r.kind === 'lesson' ? ' lx-lessonrun' : '');
    return html`<div class=${cls} data-node=${r.node ?? nothing}>
      <div class="row">
        ${stop} ${r.title ? html`<b class="tiny">${r.title}</b>` : nothing}
        ${r.kind === 'lesson' ? html`<noema-lang-translit .port=${this.course}></noema-lang-translit>` : nothing} ${bar}
      </div>
      <div class="lx-stage">${this.#stage()}</div>
    </div>`;
  }
}
