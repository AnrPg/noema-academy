/**
 * #/termdrill: the cards the learner picked in the glossary, tested again and again until each is known (domain/termdrill.ts):
 * what a term is, which term a summary describes, what an acronym and each of its letters stand for, where it sits in the
 * field, and the cards' own drills — choices at first, typing as a card's streak grows. A wrong answer brings the card back
 * soon and asks one more right answer in a row. ⏱️ timed: 20 seconds a question. At the end each card's result goes to its
 * long-term memory (FSRS: the glossary shows when it is due again).
 */
import { TermDrill, typedOk, type DrillQuestion } from '../../domain/termdrill.ts';
import { StudyApp } from '../app.ts';
import { cardT, wirePop } from '../glossary.ts';
import { F, html, nothing, show, StudyScreen, tag, type TemplateResult } from '../lit/base.ts';
import { setAccent } from '../parts.ts';

const BACK = '#/glossary';
const SECONDS = 20;

export function termDrillView(app: StudyApp): void {
  setAccent(document.body, null);
  const cards = app.lexicon.entries.filter(e => app.termPicks.has(e.id));
  app.host.frame.chrome({ sub: true, crumbs: [[app.t('engine.gl.title'), BACK], [app.t('engine.gl.drillMenu')]], back: BACK });
  if (!cards.length) {
    app.toast(app.t('engine.gl.pickFirst'), 3500);
    app.go(BACK);
    return;
  }
  const page = show(app, new StudyTermDrill(app, new TermDrill(app.lexicon, cards, Math.random)));
  wirePop(app, page);
  page.ask();
}

interface Given {
  readonly ok: boolean;
  readonly text: string;
  readonly close?: boolean;
}

export class StudyTermDrill extends StudyScreen {
  readonly #d: TermDrill;
  #q: DrillQuestion | null = null;
  #given: Given | null = null;
  #revealed = false;
  #timed = false;
  #left = SECONDS;
  #tick = 0;
  #typed = '';
  readonly #recorded = new Set<string>();
  constructor(app: StudyApp, d: TermDrill) {
    super(app);
    this.#d = d;
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearInterval(this.#tick);
  }

  /** the next question (or the end) */
  ask(): void {
    clearInterval(this.#tick);
    this.#q = this.#d.next();
    this.#given = null;
    this.#revealed = false;
    this.#typed = '';
    this.#left = SECONDS;
    if (this.#q && this.#timed)
      this.#tick = window.setInterval(() => {
        if (!this.isConnected) {
          clearInterval(this.#tick);
          return;
        }
        this.#left--;
        if (this.#left <= 0) {
          this.#answer(false, '⏱️');
          return;
        }
        if (this.#left <= 5) this.app.host.feedback.tick(this.#left);
        this.redraw();
      }, 1000);
    if (!this.#q) this.#finish();
    this.redraw();
    setTimeout(() => {
      this.querySelector<HTMLElement>('.tdq input, .tdq .opt, .tdq .btn')?.focus();
    }, 30);
  }

  #answer(ok: boolean, text: string, close = false): void {
    if (this.#given || !this.#q) return;
    clearInterval(this.#tick);
    const app = this.app;
    this.#given = { ok, text, close };
    const r = this.#d.answer(ok);
    app.host.feedback.answered(ok, { hard: false });
    if (ok) app.xp(1, this.querySelector('.tdbar'));
    if (r?.masteredNow) this.#record(r.entry.id);
    this.redraw();
    setTimeout(() => {
      this.querySelector<HTMLElement>('.tdnext')?.focus();
    }, 30);
  }

  /** a card mastered in this drill: its result to its long-term memory, once */
  #record(id: string): void {
    if (this.#recorded.has(id)) return;
    this.#recorded.add(id);
    this.app.host.learn('card.reviewed', StudyApp.termKey(id), { rating: this.#d.rating(id) });
  }
  #finish(): void {
    for (const c of this.#d.cards) if (this.#d.progress.get(c.id)?.mastered) this.#record(c.id);
    this.app.host.feedback.big('gym');
  }

  #prompt(q: DrillQuestion): TemplateResult {
    const app = this.app,
      term = q.entry.term;
    switch (q.kind) {
      case 'define':
        return html`${app.t('engine.td.define')} <b class="tdcue">${term}</b>`;
      case 'name':
        return html`${app.t('engine.td.name')}
          <blockquote class="tdcue">${F(q.cue)}</blockquote>`;
      case 'spell':
        return html`${app.t('engine.td.spell')}
          <blockquote class="tdcue">${F(q.cue)}</blockquote>`;
      case 'recall':
        return html`${app.t('engine.td.recall')} <b class="tdcue">${term}</b>`;
      case 'expand':
        return html`${app.t('engine.td.expand')} <b class="tdcue">${term}</b>`;
      case 'acronym':
        return html`${app.t('engine.td.acronym')} <b class="tdcue">${q.cue}</b>`;
      case 'part':
        return html`${app.t('engine.td.part', { term, part: q.part ?? '' })}`;
      case 'relation':
        return html`<b class="tdcue">${term}</b> <span class="glrel">${q.rel ?? ''}</span> …?`;
      case 'category':
        return html`${app.t('engine.td.category')} <b class="tdcue">${term}</b>`;
      case 'confused':
        return html`${app.t('engine.td.confused')} <b class="tdcue">${term}</b>`;
      case 'own':
        return html`${F(q.cue)}`;
    }
  }

  #answerArea(q: DrillQuestion): TemplateResult {
    const app = this.app,
      g = this.#given;
    if (q.mode === 'choice' && q.options)
      return html`<div class="opts">
        ${q.options.map(
          (o, i) =>
            html`<button
              class="opt${g ? (i === q.answer ? ' right' : '') : ''}"
              type="button"
              ?disabled=${!!g}
              @click=${() => {
                this.#answer(i === q.answer, o);
              }}
            >
              ${F(o)}
            </button>`,
        )}
      </div>`;
    if (q.mode === 'typed')
      return html`<form
        class="row tdtype"
        @submit=${(ev: Event) => {
          ev.preventDefault();
          const r = typedOk(this.#typed, String(q.answer));
          this.#answer(r.ok, this.#typed, r.ok && !r.exact);
        }}
      >
        <input
          class="grow"
          type="text"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          .value=${this.#typed}
          ?disabled=${!!g}
          aria-label=${app.t('engine.td.yourAnswer')}
          placeholder=${app.t('engine.td.yourAnswer')}
          @input=${(ev: Event) => {
            this.#typed = (ev.target as HTMLInputElement).value;
          }}
        />
        <button class="btn primary" type="submit" ?disabled=${!!g}>${app.t('engine.td.check')}</button>
        <button
          class="btn ghost"
          type="button"
          ?disabled=${!!g}
          @click=${() => {
            this.#answer(false, '');
          }}
        >
          ${app.t('engine.td.dontKnow')}
        </button>
      </form>`;
    // self: think of the answer, see it, say honestly whether it was there
    if (!this.#revealed)
      return html`<button
        class="btn primary"
        type="button"
        @click=${() => {
          this.#revealed = true;
          this.redraw();
        }}
      >
        👁️ ${app.t('engine.td.show')}
      </button>`;
    return html`<div class="tdmodel">${F(String(q.answer))}</div>
      ${
        g
          ? nothing
          : html`<div class="row">
              <button
                class="btn"
                type="button"
                @click=${() => {
                  this.#answer(true, '');
                }}
              >
                ✓ ${app.t('engine.td.knewIt')}
              </button>
              <button
                class="btn ghost"
                type="button"
                @click=${() => {
                  this.#answer(false, '');
                }}
              >
                ✗ ${app.t('engine.td.didNot')}
              </button>
            </div>`
      }`;
  }

  #feedback(q: DrillQuestion, g: Given): TemplateResult {
    const app = this.app;
    const right = typeof q.answer === 'number' ? (q.options?.[q.answer] ?? '') : q.answer;
    return html`<div class="tdfb ${g.ok ? 'ok' : 'bad'}" role="status">
      <b>${g.ok ? (g.close ? `✓ ${app.t('engine.td.close')}` : `✓ ${app.t('engine.td.right')}`) : `✗ ${app.t('engine.td.wrong')}`}</b>
      ${q.mode !== 'self' ? html`<p>${app.t('engine.td.answerWas')} <b>${F(right)}</b></p>` : nothing}
      ${q.why && q.why !== right ? html`<p class="tiny">${F(q.why)}</p>` : nothing}
      <details>
        <summary>📖 ${app.t('engine.gl.openCard')}</summary>
        ${cardT(app, q.entry, { compact: true })}
      </details>
      <button
        class="btn primary tdnext"
        type="button"
        @click=${() => {
          this.ask();
        }}
      >
        ${app.t('engine.td.next')} ▸
      </button>
    </div>`;
  }

  protected page(): TemplateResult {
    const app = this.app,
      d = this.#d,
      q = this.#q,
      g = this.#given;
    const total = d.cards.length;
    const bar = html`<div class="tdbar">
      <div class="bar"><i style="width:${(d.mastered / total) * 100}%"></i></div>
      <span class="tiny">${app.t('engine.td.progress', { n: d.mastered, of: total, wrong: d.wrong })}</span>
      <label class="tiny tdtimed"
        ><input
          type="checkbox"
          .checked=${this.#timed}
          @change=${(ev: Event) => {
            this.#timed = (ev.target as HTMLInputElement).checked;
            if (!this.#given) this.ask();
          }}
        />
        ⏱️ ${app.t('engine.td.timed', { s: SECONDS })}</label
      >
    </div>`;
    const chips = html`<div class="tdchips">
      ${d.cards.map(c => {
        const p = d.progress.get(c.id);
        return html`<span class="tdchip${p?.mastered ? ' done' : ''}${p?.misses ? ' missed' : ''}" title=${c.term}
          >${c.term} ${p?.mastered ? '✓' : `${String(p?.streak ?? 0)}/${String(p?.need ?? 2)}`}</span
        >`;
      })}
    </div>`;
    if (!q) {
      const missed = d.cards.filter(c => (d.progress.get(c.id)?.misses ?? 0) > 0);
      return html`<h1>🎯 ${app.t('engine.td.doneTitle')}</h1>
        <p>${app.t('engine.td.doneText', { n: total, answers: d.answers, wrong: d.wrong })}</p>
        ${bar}${chips}
        ${
          missed.length
            ? html`<h3>${app.t('engine.td.missedTitle')}</h3>
                <ul>
                  ${missed.map(c => html`<li><b>${c.term}</b> — ${F(c.short)} <span class="tiny">(${d.progress.get(c.id)?.misses ?? 0}✗)</span></li>`)}
                </ul>`
            : nothing
        }
        <div class="row">
          ${
            missed.length
              ? html`<button
                  class="btn primary"
                  type="button"
                  @click=${() => {
                    app.termPicks.clear();
                    for (const c of missed) app.termPicks.add(c.id);
                    termDrillView(app);
                  }}
                >
                  🔁 ${app.t('engine.td.again', { n: missed.length })}
                </button>`
              : nothing
          }
          <button
            class="btn"
            type="button"
            @click=${() => {
              termDrillView(app);
            }}
          >
            🎯 ${app.t('engine.td.restart')}
          </button>
          <a class="btn ghost" href=${BACK}>📖 ${app.t('engine.gl.title')}</a>
        </div>`;
    }
    return html`<h1>🎯 ${app.t('engine.gl.drillMenu')}</h1>
      ${bar}${chips}
      <div class="card tdq" data-kind=${q.kind}>
        ${this.#timed && !g ? html`<div class="tdclock${this.#left <= 5 ? ' low' : ''}" aria-live="off">⏱️ ${this.#left}</div>` : nothing}
        <div class="tdprompt">${this.#prompt(q)}</div>
        ${this.#answerArea(q)} ${g ? this.#feedback(q, g) : nothing}
      </div>`;
  }
}
tag('study-term-drill', StudyTermDrill);
