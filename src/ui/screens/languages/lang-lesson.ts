/**
 * A lesson of the foundations (docs/LANGUAGES.md §6.7, D9–D11, D22): its page and its run.
 *
 *   <noema-lang-lesson .port=${coursePort} .gram=${grammarPort} node="fd.01"></noema-lang-lesson>
 *      the page: its head (lang-lesson-head.ts: the ladder, Continue), the theory once the words are done (the overview,
 *      its grammar points, each with its aspect), the points the other languages learn at the same step (D10), its words
 *   <noema-lang-result .model=${result}></noema-lang-result>
 *      the end of a run: the counts, each language's check, the words met before they were taught (D20), what next
 *
 * The grammar cards are <noema-lang-gram> (lang-gram.ts); the run of a lesson is <noema-lang-session> (lang-run.ts); the
 * tiles of words and the tutor's row are the course's own parts, handed over as nodes.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import { rail } from './lang-drills.ts';
import type { CoursePort, LessonPage, RunResult } from './course-port.ts';
import type { GrammarPort } from '../../../ports/lang-screens/grammar.ts';

export class NoemaLangLesson extends NoemaScreen {
  static override properties = { port: { attribute: false }, gram: { attribute: false }, node: { type: String } };
  declare port: CoursePort | null;
  declare gram: GrammarPort | null;
  declare node: string;

  constructor() {
    super();
    this.port = null;
    this.gram = null;
    this.node = '';
  }

  override render(): TemplateResult {
    const P = this.port,
      G = this.gram,
      m: LessonPage | null = P?.lessonPage(this.node) ?? null;
    if (!P || !m) return html``;
    P.menu(m.acts);
    const cards = m.theory?.cards ?? [];
    const card = (id: string): TemplateResult => html`<noema-lang-gram .port=${G} code=${m.lang.code} fn=${id} compact></noema-lang-gram>`;
    return html`${rail(m.rail, x => {
        P.setLang(x);
      })}
      <div class="lx-screen lx-lessonhead"><noema-lang-lesson-head .port=${P} node=${this.node}></noema-lang-lesson-head></div>
      ${m.tutor ?? nothing}
      ${
        m.theory
          ? html`${m.theory.overview ? html`<noema-lang-typology .port=${G}></noema-lang-typology>` : nothing}
              <h2 class="lx-h2">📖 ${this.t('lang.lesson.grammarIn', { lang: m.lang.name })}</h2>
              ${
                cards.length > 1
                  ? cards.map(
                      (c, i) =>
                        html`<details class="lx-ffold" ?open=${i === 0}>
                          <summary>${m.lang.flag} ${c.title}</summary>
                          ${card(c.id)}
                        </details>`,
                    )
                  : cards.map(c => card(c.id))
              }`
          : nothing
      }
      ${
        m.extra.length
          ? html`<div class="lx-callout k-key">
              <b>🔗 ${this.t('lang.lesson.othersLearn')} </b>
              <ul class="lx-list">
                ${m.extra.map(
                  x =>
                    html`<li>
                      ${x.flag}
                      ${x.fns.map(
                        f =>
                          html`<button
                            class="btn ghost small"
                            type="button"
                            @click=${() => {
                              P.go(`#/fn/${encodeURIComponent(f.id)}/${x.code}`);
                            }}
                          >
                            ${f.title}
                          </button>`,
                      )}
                    </li>`,
                )}
              </ul>
            </div>`
          : nothing
      }
      ${
        m.words
          ? html`<h2 class="lx-h2">🔤 ${this.t('lang.lanes.sec.words')} <span class="tiny">${m.words.n}</span></h2>
              <div class="lx-cgrid">${m.words.tiles}</div>`
          : nothing
      }`;
  }
}

export class NoemaLangResult extends NoemaScreen {
  static override properties = { model: { attribute: false } };
  declare model: RunResult | null;

  constructor() {
    super();
    this.model = null;
  }

  override render(): TemplateResult {
    const m = this.model;
    if (!m) return html``;
    return html`<div class="lx-result">
      <h2>${m.checked ? '🏁 ' + this.t('lang.lesson.checkDone') : '🎉 ' + this.t('lang.lesson.wellDone')}</h2>
      <p>${this.t('lang.lesson.stats', { nNew: m.introduced, right: m.right, wrong: m.wrong })}</p>
      ${
        m.rows.length
          ? html`<ul>
              ${m.rows.map(r => html`<li data-lang=${r.code}>${r.flag} ${r.label}: ${r.text}</li>`)}
            </ul>`
          : nothing
      }
      ${m.moreWaiting ? html`<p class="tiny">${this.t('lang.lesson.moreWaiting')}</p>` : nothing} ${m.newWords ?? nothing}
      <div class="row">
        ${m.actions.map(
          a =>
            html`<button
              class=${'btn' + (a.primary ? ' primary' : '') + (a.cls ? ' ' + a.cls : '')}
              type="button"
              data-step=${a.step ?? nothing}
              @click=${a.run}
            >
              ${a.label}
            </button>`,
        )}
      </div>
    </div>`;
  }
}
