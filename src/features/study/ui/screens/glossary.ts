/**
 * #/glossary[/<card>]: the subject's glossary (docs/GLOSSARY.md) — the acronyms and abbreviations in their own part, every
 * one expanded with each of its letters explained, then the terms and symbols; a search, a filter by chapter and by what is
 * to drill (every card, due today, never drilled or seen before); every row opens its card. The learner presses Choose cards to study, ticks the cards they want to know by heart and starts a term drill (#/termdrill)
 * that tests them until each is mastered.
 */
import type { GlossaryEntry } from '../../../content/domain/glossary_model.ts';
import { HOME, type StudyApp } from '../app.ts';
import { cardT, dotsT, kindIcon, termIndex, wirePop } from '../glossary.ts';
import { html, nothing, show, StudyScreen, tag, type TemplateResult } from '../lit/base.ts';
import { setAccent } from '../parts.ts';

type Tab = 'all' | 'acronym' | 'term' | 'due';
/** inside the To drill tab: every card, those due today, those never drilled, or those drilled before (due or not) */
type Drill = 'all' | 'today' | 'new' | 'seen';

export function glossaryView(app: StudyApp, id?: string, due = false): void {
  setAccent(document.body, null);
  app.tutor.setContext(null);
  app.host.frame.chrome({ sub: true, crumbs: [[app.t('engine.gl.title')]], back: HOME });
  const page = show(app, new StudyGlossary(app, id ?? null, due ? 'due' : 'all', due ? 'today' : 'all'));
  wirePop(app, page);
  if (id)
    setTimeout(() => {
      const el = page.querySelector(`[data-row="${CSS.escape(id)}"]`);
      el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 60);
}

export class StudyGlossary extends StudyScreen {
  #q = '';
  #tab: Tab;
  #drill: Drill;
  #chapter = '';
  /** the checkboxes and the quick actions to choose cards show only after Choose cards to study */
  #choosing = false;
  readonly #open = new Set<string>();
  constructor(app: StudyApp, open: string | null, tab: Tab, drill: Drill = 'all') {
    super(app);
    this.#tab = tab;
    this.#drill = drill;
    if (open) this.#open.add(open);
  }

  #shown(): GlossaryEntry[] {
    const app = this.app;
    const q = this.#q.trim().toLowerCase();
    const inCh = this.#chapter ? new Set(app.course.chapter(this.#chapter)?.sections.map(s => s.id) ?? []) : null;
    const idx = termIndex(app);
    return app.lexicon.entries.filter(e => {
      if (this.#tab === 'acronym' && e.kind !== 'acronym') return false;
      if (this.#tab === 'term' && e.kind === 'acronym') return false;
      if (this.#tab === 'due') {
        const due = app.termDue(e.id),
          fresh = app.termNew(e.id);
        const keep = { all: true, today: due, new: fresh, seen: !fresh }[this.#drill];
        if (!keep) return false;
      }
      if (inCh && !(idx.byEntry.get(e.id) ?? []).some(s => inCh.has(s))) return false;
      if (q) return [e.term, e.expansion ?? '', e.short, ...(e.aliases ?? []), e.category ?? ''].join(' ').toLowerCase().includes(q);
      return true;
    });
  }

  #row(e: GlossaryEntry): TemplateResult {
    const app = this.app,
      picked = app.termPicks.has(e.id),
      open = this.#open.has(e.id);
    return html`<div class="glitem${open ? ' open' : ''}" data-row=${e.id}>
      <div class="glhead">
        ${
          this.#choosing
            ? html`<input
                type="checkbox"
                .checked=${picked}
                aria-label=${app.t('engine.gl.pick', { term: e.term })}
                @change=${(ev: Event) => {
                  if ((ev.target as HTMLInputElement).checked) app.termPicks.add(e.id);
                  else app.termPicks.delete(e.id);
                  this.redraw();
                }}
              />`
            : nothing
        }
        <button
          class="glopen"
          type="button"
          aria-expanded=${String(open)}
          @click=${() => {
            if (open) this.#open.delete(e.id);
            else this.#open.add(e.id);
            this.redraw();
          }}
        >
          <span class="glic" aria-hidden="true">${kindIcon(e)}</span>
          <b>${e.term}</b>
          <span class="glsum">${e.kind === 'acronym' && e.expansion ? e.expansion : e.short}</span>
        </button>
        ${dotsT(app, e.id)}
      </div>
      ${open ? cardT(app, e) : nothing}
    </div>`;
  }

  protected page(): TemplateResult {
    const app = this.app,
      lex = app.lexicon;
    const shown = this.#shown();
    const acr = shown.filter(e => e.kind === 'acronym'),
      rest = shown.filter(e => e.kind !== 'acronym');
    const tabs: [Tab, string][] = [
      ['all', app.t('engine.gl.tabAll')],
      ['acronym', app.t('engine.gl.acronyms')],
      ['term', app.t('engine.gl.terms')],
      ['due', app.t('engine.gl.tabDue')],
    ];
    const drills: [Drill, string][] = [
      ['all', app.t('engine.gl.drillAll')],
      ['today', app.t('engine.gl.drillToday')],
      ['new', app.t('engine.gl.drillNew')],
      ['seen', app.t('engine.gl.drillSeen')],
    ];
    // the picks are kept across tabs, searches and chapters, but the dock counts, clears and drills only the picked cards this view
    // shows: the others wait, still picked, until a view that shows them
    const picks = shown.filter(e => app.termPicks.has(e.id)),
      n = picks.length;
    return html`<h1>📖 ${app.t('engine.gl.title')}</h1>
      <p class="muted">${app.t('engine.gl.intro')}</p>
      ${lex.derived ? html`<p class="tiny glderived">${app.t('engine.gl.derived')}</p>` : nothing}
      <div class="row gltools">
        <input
          class="glsearch"
          type="search"
          .value=${this.#q}
          placeholder=${app.t('engine.gl.search')}
          aria-label=${app.t('engine.gl.search')}
          @input=${(ev: Event) => {
            this.#q = (ev.target as HTMLInputElement).value;
            this.redraw();
          }}
        />
        <select
          aria-label=${app.t('engine.gl.chapter')}
          @change=${(ev: Event) => {
            this.#chapter = (ev.target as HTMLSelectElement).value;
            this.redraw();
          }}
        >
          <option value="" ?selected=${!this.#chapter}>${app.t('engine.gl.allChapters')}</option>
          ${app.course.chapters.map(c => html`<option value=${c.id} ?selected=${this.#chapter === c.id}>${c.num}. ${c.title}</option>`)}
        </select>
      </div>
      <div class="ns-seg small gltabs" role="radiogroup" aria-label=${app.t('engine.gl.show')}>
        ${tabs.map(
          ([k, label]) =>
            html`<button
              type="button"
              role="radio"
              class=${this.#tab === k ? 'on' : ''}
              aria-checked=${String(this.#tab === k)}
              @click=${() => {
                this.#tab = k;
                this.redraw();
              }}
            >
              ${label}
            </button>`,
        )}
      </div>
      ${
        this.#tab === 'due'
          ? html`<div class="ns-seg small gltabs" role="radiogroup" aria-label=${app.t('engine.gl.drillShow')}>
              ${drills.map(
                ([k, label]) =>
                  html`<button
                    type="button"
                    role="radio"
                    class=${this.#drill === k ? 'on' : ''}
                    aria-checked=${String(this.#drill === k)}
                    @click=${() => {
                      this.#drill = k;
                      this.redraw();
                    }}
                  >
                    ${label}
                  </button>`,
              )}
            </div>`
          : nothing
      }
      ${
        acr.length
          ? html`<h2 class="glsec">🔤 ${app.t('engine.gl.acronymsTitle')} <small>${app.nf(acr.length)}</small></h2>
              <p class="tiny">${app.t('engine.gl.acronymsIntro')}</p>
              ${acr.map(e => this.#row(e))}`
          : nothing
      }
      ${
        rest.length
          ? html`<h2 class="glsec">📖 ${app.t('engine.gl.termsTitle')} <small>${app.nf(rest.length)}</small></h2>
              ${rest.map(e => this.#row(e))}`
          : nothing
      }
      ${shown.length ? nothing : html`<div class="empty"><p>${app.t('engine.gl.none')}</p></div>`}
      ${
        shown.length
          ? html`<div class="gldock" role="region" aria-label=${app.t('engine.gl.drillMenu')}>
              <span class="grow">${n || this.#choosing ? app.t('engine.gl.picked', { n }) : nothing}</span>
              ${
                this.#choosing
                  ? html`<button
                      class="btn small ghost"
                      type="button"
                      @click=${() => {
                        for (const e of shown) app.termPicks.add(e.id);
                        this.redraw();
                      }}
                    >
                      ${app.t('engine.gl.pickShown', { n: shown.length })}
                    </button>`
                  : html`<button
                      class="btn small${n ? ' ghost' : ' primary'}"
                      type="button"
                      @click=${() => {
                        this.#choosing = true;
                        this.redraw();
                      }}
                    >
                      ☑️ ${app.t('engine.gl.choose')}
                    </button>`
              }
              ${
                this.#choosing && n
                  ? html`<button
                      class="btn small ghost"
                      type="button"
                      @click=${() => {
                        for (const e of picks) app.termPicks.delete(e.id);
                        this.redraw();
                      }}
                    >
                      ${app.t('engine.gl.clear')}
                    </button>`
                  : nothing
              }
              ${
                this.#choosing || n
                  ? html`<button
                      class="btn small primary"
                      type="button"
                      ?disabled=${!n}
                      @click=${() => {
                        app.termDrill = picks.map(e => e.id);
                        app.go('#/termdrill');
                      }}
                    >
                      🎯 ${app.t('engine.gl.drillPicked', { n })}
                    </button>`
                  : nothing
              }
            </div>`
          : nothing
      }`;
  }
}
tag('study-glossary', StudyGlossary);
