/**
 * The peculiarities of a language as a free library (D18; #/peculiar/<code> of the course): no order, every one readable,
 * what is new for this learner marked ✨ and what is familiar from their languages ✓ (with those languages named); a
 * filter (all · new · familiar) as a small switch, the counts behind an (i) beside the title; the first group open, the
 * others folded; each one folds, with its examples, its contrast notes (R1) and where the course teaches it.
 *
 *   <noema-lang-peculiar .port=${coursePort} .words=${wordsPort} code="de"></noema-lang-peculiar>
 */
import { html, nothing, type TemplateResult } from 'lit';
import { WordsElement } from './lang-card.ts';
import { rail } from './lang-drills.ts';
import { MoreList, notes, plain, rich } from './lang-notes.ts';

const FILTERS = ['all', 'new', 'familiar'] as const;

export class NoemaLangPeculiar extends WordsElement {
  #open = new Set<string>();
  #more = new Map<string, MoreList>();

  #moreOf(key: string): MoreList {
    let m = this.#more.get(key);
    if (!m) {
      m = new MoreList(this.ui.t, () => {
        this.requestUpdate();
      });
      this.#more.set(key, m);
    }
    return m;
  }

  override render(): TemplateResult {
    const P = this.port,
      W = this.words,
      m = W?.peculiar(this.code);
    if (!P || !W || !m) return html``;
    const counts = this.t('lang.pec.counts', { nNew: m.nNew, nFam: m.nFam, from: m.from || '—' });
    const head = html`<h1>${this.t('lang.pec.title', { lang: m.lang.name })}${m.catalogue ? html` ${P.hint(counts)}` : nothing}</h1>
      ${rail(m.rail, x => {
        P.go('#/peculiar/' + x);
      })}`;
    if (!m.catalogue)
      return html`${head}
        <p class="lx-note">${this.t('lang.pec.noCatalogue')}</p>`;
    return html`${head}
      <p class="tiny lx-fseg">
        ${FILTERS.map(
          f =>
            html`<button
              class=${'btn small' + (m.filter === f ? ' primary' : '')}
              type="button"
              data-filter=${f}
              aria-pressed=${m.filter === f ? 'true' : 'false'}
              @click=${() => {
                W.setPeculiarFilter(f);
                this.requestUpdate();
              }}
            >
              ${this.t('lang.pec.filter.' + f)}
            </button>`,
        )}
      </p>
      ${m.areas.map(
        (a, i) =>
          html`<details class="lx-sec" ?open=${i === 0} data-area=${a.area}>
            <summary>${a.label}</summary>
            ${a.items.map(
              p =>
                html`<details class="lx-pec" data-id=${p.id}>
                  <summary>
                    ${p.isNew ? plain('✨ ') : p.familiarFrom ? '✓ ' : ''}${p.lacks ? '∅ ' : ''}<b>${p.title}</b>${
                      p.familiarFrom
                        ? html`<span class="tiny"> — ${this.t('lang.pec.familiarFrom', { from: p.familiarFrom })}</span>`
                        : nothing
                    }
                  </summary>
                  <p>${rich(P, p.what)}</p>
                  ${p.examples.map((e, j) => {
                    const k = p.id + '#' + String(j),
                      tap = !!e.translit,
                      M = this.#moreOf(p.id);
                    return html`<div
                        class=${'lx-ex' + (tap ? ' lx-ftap' : '') + (this.#open.has(k) ? ' lx-fopen' : '') + (M.hidden(j, p.examples.length, 3) ? ' lx-fhide' : '')}
                        @click=${
                          tap
                            ? (ev: Event) => {
                                if ((ev.target as Element | null)?.closest('a, button, .lx-tok, .lx-w')) return;
                                if (this.#open.has(k)) this.#open.delete(k);
                                else this.#open.add(k);
                                this.requestUpdate();
                              }
                            : nothing
                        }
                      >
                        <div class="lx-extext">${rich(P, e.text)}</div>
                        ${e.translit ? html`<div class="tiny">${e.translit}</div>` : nothing}
                        ${e.note ? html`<div class="lx-tr">${e.note}</div>` : nothing}
                      </div>
                      ${j === p.examples.length - 1 ? M.button(p.examples.length, 3, 'examples') : nothing}`;
                  })}
                  ${notes(P, this.ui, p.notes, { compact: true })}
                  ${p.when ? html`<p class="tiny">🛤️ ${this.t('lang.pec.inCourse')} ${p.when}</p>` : nothing}
                </details>`,
            )}
          </details>`,
      )}`;
  }
}
