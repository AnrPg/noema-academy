/**
 * The pages of the vocabulary (docs/LANGUAGES.md §4.3, §4.6, §8; D14, D15, D22), drawn as the frame shows them (one
 * primary action, the others in the frame's ⋮; no counts in titles; tiles 24, then More):
 *
 *   <noema-lang-node .words .port node="veg.1">           #/node/<id>: a node's ideas in the language shown
 *   <noema-lang-concept .words .port concept="veg.carrot"> #/c/<id>: the flag card of a meaning (its words, in other languages)
 *   <noema-lang-wordpage .words .port code="de" lex="de:Haus"> #/w/<lang>/<lex>: one word's card
 *   <noema-lang-field .words .port field="food.vegetables" tier="0"> #/field/<id>/<tier>: the whole thematic field
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ViewAct } from '../../../ports/lang-screens/views.ts';
import type { CoursePort } from '../../../ports/lang-screens/course.ts';
import type { ConceptPage, FieldPage, NodePage, TileModel, WordCardModel } from '../../../ports/lang-screens/words.ts';
import type { PolyProdPort } from '../../../ports/lang-screens/polyprod.ts';
import { WordsElement, tile } from './lang-card.ts';
import { MoreList, plain } from './lang-notes.ts';

/** A screen of the words with tiles: which ones the learner has revealed, the More of its grids. */
class TilesScreen extends WordsElement {
  #revealed = new Set<string>();
  #more = new Map<string, MoreList>();
  #lastActs = '';

  protected grid(P: CoursePort, key: string, tiles: readonly TileModel[], breaks = false): TemplateResult {
    let M = this.#more.get(key);
    if (!M) {
      M = new MoreList(this.ui.t, () => {
        this.requestUpdate();
      });
      this.#more.set(key, M);
    }
    const n = tiles.length,
      L = M;
    return html`<div class="lx-cgrid">
        ${tiles.map((m, i) =>
          tile(P, m, {
            t: this.ui.t,
            revealed: this.#revealed.has(m.key),
            reveal: () => {
              this.#revealed.add(m.key);
              this.requestUpdate();
            },
            go: h => {
              P.go(h);
            },
            redraw: () => {
              this.requestUpdate();
            },
            cls: [breaks && i && tiles[i - 1]?.tier !== m.tier ? 'lx-tierbreak' : '', L.hidden(i, n, 24) ? 'lx-fhide' : '']
              .filter(Boolean)
              .join(' '),
          }),
        )}
      </div>
      ${M.button(n, 24, 'more')}`;
  }

  /** The page's other actions for the frame's ⋮ (told again only when they change). */
  protected menu(acts: readonly ViewAct[]): void {
    const key = acts.map(a => a.label).join('|');
    if (key === this.#lastActs) return;
    this.#lastActs = key;
    this.port?.menu(acts);
  }
}

/** #/node/<id>: a node that is not a lesson. */
export class NoemaLangNode extends TilesScreen {
  static override properties = { ...WordsElement.properties, node: { type: String } };
  declare node: string;
  constructor() {
    super();
    this.node = '';
  }

  override render(): TemplateResult {
    const P = this.port,
      m: NodePage | null | undefined = this.words?.node(this.node);
    if (!P || !m) return html``;
    // one primary action: ▶ learn / review; the field map, name them all and deepen in the frame's ⋮ (else the first of them stays)
    const acts: (ViewAct & { href: string })[] = [
      ...(m.fieldMap ? [{ label: this.t('lang.card.fieldMap'), icon: 'map', href: m.fieldMap }] : []),
      ...(m.recall ? [{ label: this.t('lang.view.recall'), icon: 'dots', href: m.recall }] : []),
      ...(m.deepen ? [{ label: plain(this.t('lang.deep.deepenN', { n: m.deepen.n })), icon: 'gym', href: m.deepen.href }] : []),
    ].map(a => ({
      ...a,
      run: () => {
        P.go(a.href);
      },
    }));
    const keep = m.learn ? null : (acts.shift() ?? null);
    this.menu([...m.tutor, ...acts]);
    return html`<h1>${m.title}</h1>
      <div class="row lx-actions">
        ${
          m.learn
            ? html`<button
                class="btn primary"
                type="button"
                data-icon="plus"
                @click=${() => {
                  this.words?.learnNode(m.id);
                }}
              >
                ${plain(this.t('lang.card.learnNode'))}
              </button>`
            : keep
              ? html`<button
                  class="btn"
                  type="button"
                  data-icon=${keep.icon ?? nothing}
                  @click=${() => {
                    keep.run();
                  }}
                >
                  ${keep.label}
                </button>`
              : nothing
        }
      </div>
      ${m.unwritten ? html`<p class="lx-note">${this.t('lang.card.nodeUnwritten', { lang: m.lang.name })}</p>` : nothing}
      ${this.grid(P, 'tiles', m.tiles)}`;
  }
}

/** #/c/<id>: the flag card of a meaning, one language at a time; its words, then the same meaning in the other languages. */
export class NoemaLangConcept extends TilesScreen {
  static override properties = { ...WordsElement.properties, poly: { attribute: false }, concept: { type: String } };
  declare concept: string;
  /** the polyglot port (the bridges under "In other languages") */
  declare poly: PolyProdPort | null;
  constructor() {
    super();
    this.concept = '';
    this.poly = null;
  }

  override render(): TemplateResult {
    const P = this.port,
      W = this.words,
      m: ConceptPage | null | undefined = W?.concept(this.concept);
    if (!P || !W || !m) return html``;
    const cards = m.words.map(lid => W.card(m.code, lid, m.concept)).filter((c): c is WordCardModel => !!c);
    this.menu(
      cards.flatMap(c =>
        c.deep
          ? [
              {
                label: this.t('lang.view.deep') + (cards.length > 1 ? ' · ' + c.lemma : ''),
                icon: 'gym',
                run: () => {
                  P.go(c.deep ?? '');
                },
              },
            ]
          : [],
      ),
    );
    const pic = m.pic.img
      ? html`<img class="lx-bigemoji lx-pic" src=${m.pic.img.src} alt=${m.pic.img.alt} loading="lazy" title=${m.pic.img.title} />`
      : html`<span class="lx-bigemoji">${m.pic.emoji}</span>`;
    const sub = [m.node ? m.node.title : '⏳ ' + this.t('lang.card.untaughtMeaning'), m.wikidata ? 'Wikidata ' + m.wikidata : null] // i18n-ignore (Wikidata: a name)
      .filter(Boolean)
      .join(' · ');
    const next = m.next;
    return html`<div class="lx-cardhead">
        ${pic}
        <div>
          <h1>${m.gloss}</h1>
          <div class="tiny">${sub}</div>
        </div>
      </div>
      ${
        m.absent
          ? html`<div class="lx-absent">
              <b>${m.absent.flag} ${this.t('lang.card.noWordFor', { lang: m.absent.lang })} </b>${m.absent.reason}${
                m.absent.use ? html`<div>${this.t('lang.card.instead')} <b>${m.absent.use}</b></div>` : nothing
              }
            </div>`
          : m.unwritten
            ? html`<p class="lx-note">${this.t('lang.card.unwrittenIn', { lang: m.unwritten })}</p>`
            : nothing
      }
      ${cards.map(c => html`<noema-lang-wordcard .words=${W} .port=${P} .model=${c} page></noema-lang-wordcard>`)}
      ${m.others ? html`<noema-lang-others .port=${P} .words=${W} .poly=${this.poly} concept=${m.concept}></noema-lang-others>` : nothing}
      ${
        next
          ? html`<div class="lx-nextword">
              ${
                next.kind === 'word'
                  ? html`<button
                      class="btn primary"
                      type="button"
                      @click=${() => {
                        P.go(next.href);
                      }}
                    >
                      ${this.t('lang.card.nextWord', { word: next.gloss })} →
                    </button>`
                  : html`<button
                      class="btn"
                      type="button"
                      @click=${() => {
                        P.go(next.href);
                      }}
                    >
                      ${this.t('lang.card.lastWord', { lesson: next.lesson })}
                    </button>`
              }
            </div>`
          : nothing
      }`;
  }
}

/** #/w/<lang>/<lex>: one word's card. */
export class NoemaLangWordPage extends TilesScreen {
  static override properties = { ...WordsElement.properties, lex: { type: String } };
  declare lex: string;
  constructor() {
    super();
    this.lex = '';
  }
  override render(): TemplateResult {
    const P = this.port,
      W = this.words,
      m = W?.card(this.code, this.lex);
    if (!P || !W || !m) return html``;
    this.menu(
      m.deep
        ? [
            {
              label: this.t('lang.view.deep'),
              icon: 'gym',
              run: () => {
                P.go(m.deep ?? '');
              },
            },
          ]
        : [],
    );
    return html`<noema-lang-wordcard .words=${W} .port=${P} .model=${m} page></noema-lang-wordcard>`;
  }
}

/** #/field/<id>/<tier>: the whole thematic field, every tier, grouped by subgroup. */
export class NoemaLangField extends TilesScreen {
  static override properties = { ...WordsElement.properties, field: { type: String }, tier: { type: Number } };
  declare field: string;
  declare tier: number;
  constructor() {
    super();
    this.field = '';
    this.tier = 0;
  }
  override render(): TemplateResult {
    const P = this.port,
      W = this.words,
      m: FieldPage | null | undefined = W?.field(this.field, this.tier);
    if (!P || !W || !m) return html``;
    const id = encodeURIComponent(m.id);
    return html`<h1>${m.title}</h1>
      <div class="row">
        <div class="lx-seg">
          ${[0, 1, 2, 3].map(
            t =>
              html`<button
                class=${m.tier === t ? 'on' : ''}
                type="button"
                @click=${() => {
                  P.go(`#/field/${id}/${String(t)}`);
                }}
              >
                ${this.t('lang.field.tier' + String(t))}
              </button>`,
          )}
        </div>
        <button
          class="btn small"
          type="button"
          @click=${() => {
            P.go('#/sort/' + id);
          }}
        >
          ${this.t('lang.field.sortGroups')}
        </button>
        <label class="tiny lx-peek"
          ><input
            type="checkbox"
            .checked=${m.peek}
            @change=${(e: Event) => {
              W.setPeek((e.currentTarget as HTMLInputElement).checked);
            }}
          />
          ${this.t('lang.field.peek')}</label
        >
      </div>
      ${m.groups.map(
        g =>
          html`<h3 class="lx-h3">${g.title}</h3>
            ${this.grid(P, 'g:' + g.title, g.tiles, true)}`,
      )}`;
  }
}
