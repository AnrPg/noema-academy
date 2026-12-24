/**
 * The grammar of a language course (docs/LANGUAGES.md §6.3, §6.7, §7.3, D10, D11, D16, D18, R1):
 *
 *   <noema-lang-gram .port=${grammarPort} code="de" fn="fn.case" ?compact ?tidy></noema-lang-gram>
 *      a function's card in one language: the light and ▶ practise, the summary, its blocks, ask yourself, the traps,
 *      sentences, the comparison notes, see also, the same point in the other languages; a language at a glance
 *      (fn.overview) with what is new for this learner; `tidy`: the frame's calm look of a page of its own (one summary
 *      and the first table, the rest in a few quiet sections, long lists after "More")
 *   <noema-lang-typology .port=${grammarPort}></noema-lang-typology>   the four types of languages (lesson S00)
 *   <noema-lang-fn .port=${grammarPort} fn="fn.case" code="de"></noema-lang-fn>   the page #/fn/<id>/<code>
 *   <noema-lang-grammar .port=${grammarPort} code="de"></noema-lang-grammar>   the 📐 lane of a language, #/grammar/<code>
 *   <noema-lang-glane .port=${grammarPort}></noema-lang-glane>   the 📐 lane of every language on the course's home
 */
import { html, nothing, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import type { ClaudePort } from '../../../ports/lang-screens/claude.ts';
import type { ExText } from '../../../ports/lang-screens/exercises.ts';
import type {
  FeasBar,
  GramBlock,
  GramCard,
  GramOverview,
  GramPoint,
  GrammarPort,
  LaneRowModel,
  TypologyCard,
} from '../../../ports/lang-screens/grammar.ts';
import { exText } from './lang-ex.ts';
import { rail } from './lang-drills.ts';

/** The sections a tidy card folds its parts into, in this order (titles: lang.frame.gram.<group>). */
const GROUPS = ['from', 'ask', 'traps', 'more', 'examples', 'also', 'other'] as const;
type Group = (typeof GROUPS)[number];

const isEl = (n: Node): n is Element => n.nodeType === 1;

/** A part of a page with "More" after its first n items (the frame's calm look). */
abstract class Folding extends NoemaScreen {
  #open = new Set<string>();
  /** the first n of `items`, and "More" for the rest (key: which list) */
  protected more<T>(key: string, items: readonly T[], n: number, what: string, on: boolean, draw: (x: T) => unknown): unknown {
    if (!on || items.length <= n + 1 || this.#open.has(key)) return items.map(draw);
    return html`${items.slice(0, n).map(draw)}
      <button
        class="btn ghost small lx-fmorebtn"
        type="button"
        @click=${(e: Event) => {
          e.stopPropagation();
          this.#open.add(key);
          this.requestUpdate();
        }}
      >
        ${this.t('lang.frame.more', { n: items.length - n, what })}
      </button>`;
  }
  protected list(key: string, ordered: boolean, items: readonly unknown[], on: boolean, cls = 'lx-list'): TemplateResult {
    const lis = this.more(key, items, 5, 'items', on, x => html`<li>${x}</li>`);
    return ordered
      ? html`<ol class=${cls}>
          ${lis}
        </ol>`
      : html`<ul class=${cls}>
          ${lis}
        </ul>`;
  }
}

export class NoemaLangGram extends Folding {
  static override properties = {
    port: { attribute: false },
    code: { type: String },
    fn: { type: String },
    compact: { type: Boolean },
    tidy: { type: Boolean },
    pick: { attribute: false },
  };
  declare port: GrammarPort | null;
  declare code: string;
  declare fn: string;
  declare compact: boolean;
  declare tidy: boolean;
  /** the same point in another language (default: its page) */
  declare pick: ((code: string) => void) | null;
  #taps = new Set<number>();

  constructor() {
    super();
    this.port = null;
    this.code = '';
    this.fn = '';
    this.compact = false;
    this.tidy = false;
    this.pick = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  #x(text: ExText): unknown[] {
    return exText(this.port, text);
  }

  #feas(f: FeasBar): TemplateResult {
    const P = this.port;
    return html`<div class=${'lx-feas s-' + f.state} data-feas=${f.state} data-fn=${f.fn} data-lang=${f.lang}>
      <span class="lx-light" title=${this.t('lang.feas.title')}>${f.light}</span>
      ${this.tidy ? nothing : html`<span class="lx-badge lx-fnstate">${f.fnState}</span>`}
      ${
        f.can
          ? html`<button
              class="btn small primary lx-practise"
              type="button"
              @click=${() => {
                P?.practiseFn(f.lang, f.fn);
              }}
            >
              ▶ ${this.t('lang.glane.practise')}
            </button>`
          : nothing
      }
      ${f.kinds ? html`<span class="tiny lx-kinds">${f.kinds}</span>` : nothing}
    </div>`;
  }

  #block(b: GramBlock, i: number): TemplateResult | null {
    const x = (t: ExText): unknown[] => this.#x(t);
    let el: TemplateResult;
    switch (b.t) {
      case 'p':
        el = html`<p>${x(b.text)}</p>`;
        break;
      case 'list':
        el = this.list('b' + String(i), b.ordered, b.items.map(x), this.tidy);
        break;
      case 'table':
        el = html`<div class="lx-compare">
            <table>
              ${
                b.head
                  ? html`<thead>
                      <tr>
                        ${b.head.map(h => html`<th>${x(h)}</th>`)}
                      </tr>
                    </thead>`
                  : nothing
              }
              <tbody>
                ${b.rows.map(
                  r =>
                    html`<tr>
                      ${r.map(c => html`<td>${x(c)}</td>`)}
                    </tr>`,
                )}
              </tbody>
            </table>
          </div>
          ${b.caption ? html`<div class="tiny">${b.caption}</div>` : nothing}`;
        break;
      case 'callout':
        el = html`<div class=${'lx-callout k-' + b.kind}>${b.title ? html`<b>${b.title} </b>` : nothing}${x(b.text)}</div>`;
        break;
      case 'compare':
        el = html`<div class="lx-cmpblk">
          ${b.items.map(it => html`<div><b>${x(it.title)}</b>${this.list('c' + String(i), false, it.points, this.tidy)}</div>`)}
        </div>`;
        break;
      case 'flow':
        el = html`<div class="lx-flow">
          ${b.items.map((it, j) => html`${j ? html`<span class="lx-arrow">→</span>` : nothing}<span class="chip">${x(it)}</span>`)}
        </div>`;
        break;
      case 'ask':
        el = html`<div class="lx-callout k-tip" data-sec="ask">
          <b>${b.title} </b>${this.list('a' + String(i), false, b.questions.map(x), this.tidy)}
        </div>`;
        break;
      case 'terms':
        el = html`<dl class="lx-parts">
          ${b.items.map(
            it =>
              html`<dt>${it.term}</dt>
                <dd>${x(it.def)}</dd>`,
          )}
        </dl>`;
        break;
      case 'reveal':
        el = html`<details class="lx-sec">
          <summary>${b.label}</summary>
          <p>${x(b.text)}</p>
        </details>`;
        break;
    }
    const body = b.notes.length ? html`<div>${el}${b.notes}</div>` : el;
    // D18: a part the learner knows from their native / C1 / C2 languages is folded into one line
    return b.familiarFrom
      ? html`<details class="lx-familiar">
          <summary>✓ ${this.t('lang.gram.familiarShow', { from: b.familiarFrom })}</summary>
          ${body}
        </details>`
      : body;
  }

  /** Which quiet section of a tidy card a block goes to (null: it is the first table or callout, shown as it is). */
  static groupOf(b: GramBlock): Group {
    if (b.familiarFrom) return 'from';
    if (b.t === 'ask') return 'ask';
    if (b.t === 'callout' && b.kind === 'pitfall') return 'traps';
    return 'more';
  }

  #point(m: GramPoint): TemplateResult {
    const P = this.port,
      x = (t: ExText): unknown[] => this.#x(t),
      tidy = this.tidy;
    const pick =
      this.pick ??
      ((c: string) => {
        P?.go(`#/fn/${encodeURIComponent(m.fn)}/${c}`);
      });
    const parts: { k: Group | 'first'; el: unknown }[] = [];
    let first = false;
    m.blocks.forEach((b, i) => {
      const el = this.#block(b, i),
        k = NoemaLangGram.groupOf(b);
      if (!first && k === 'more' && !b.notes.length && (b.t === 'table' || b.t === 'callout')) {
        first = true;
        parts.push({ k: 'first', el });
      } else parts.push({ k, el });
    });
    if (m.askYourself.length)
      parts.push({
        k: 'ask',
        el: html`<div class="lx-callout k-tip" data-sec="ask">
          <b>🤔 ${this.t('lang.gram.askYourself')} </b>${this.list('ay', true, m.askYourself.map(x), tidy)}
        </div>`,
      });
    if (m.traps.length)
      parts.push({
        k: 'traps',
        el: html`<div class="lx-callout k-pitfall"><b>⚠️ ${this.t('lang.gram.traps')} </b>${this.list('tr', false, m.traps, tidy)}</div>`,
      });
    if (m.examples.length)
      parts.push({
        k: 'examples',
        el: html`<details class="lx-sec" ?open=${!this.compact}>
          <summary>${this.t('lang.gram.inSentences')} ${tidy ? nothing : html`<span class="tiny">${m.examples.length}</span>`}</summary>
          ${this.more('ex', m.examples, 3, 'examples', tidy, e => {
            const j = m.examples.indexOf(e);
            return html`<div
              class=${'lx-ex' + (tidy ? ' lx-ftap' : '') + (this.#taps.has(j) ? ' lx-fopen' : '')}
              @click=${(ev: Event) => {
                if (!tidy || (ev.target as Element).closest('a, button, .lx-tok, .lx-w')) return;
                if (this.#taps.has(j)) this.#taps.delete(j);
                else this.#taps.add(j);
                this.requestUpdate();
              }}
            >
              <div class="lx-extext">${e.text}</div>
              <div class="lx-tr">${e.tr}</div>
              ${e.fresh ? html`<div class="tiny">🆕 ${e.fresh}</div>` : html`<div class="tiny">✓ ${this.t('lang.gram.fitsWords')}</div>`}
            </div>`;
          })}
        </details>`,
      });
    for (const n of m.notes) parts.push({ k: isEl(n) && n.matches('.lx-notesbox') ? 'from' : 'more', el: n });
    if (m.seeAlso.length)
      parts.push({
        k: 'also',
        el: html`<div class="lx-callout k-key" data-sec="also">
          <b>🔗 ${this.t('lang.gram.seeAlso')} </b>
          ${this.list(
            'sa',
            false,
            m.seeAlso.map(
              s =>
                html`<button
                    class="btn ghost small"
                    type="button"
                    @click=${() => {
                      P?.go(s.href);
                    }}
                  >
                    ${s.label}
                  </button>
                  ${s.note ?? ''}`,
            ),
            tidy,
          )}
        </div>`,
      });
    if (m.across)
      parts.push({
        k: 'other',
        el: html`<div class="lx-compare lx-across">
          <div class="tiny">⇄ ${this.t('lang.gram.sameInOthers')}</div>
          <table>
            <tbody>
              ${m.across.map(
                r =>
                  html`<tr class=${r.on ? 'on' : ''}>
                    <th>
                      <button
                        class="btn ghost small"
                        type="button"
                        @click=${() => {
                          pick(r.code);
                        }}
                      >
                        ${r.flag} ${r.label}
                      </button>
                    </th>
                    <td>
                      ${
                        r.first === null
                          ? html`<i class="tiny">${this.t('lang.state.unprepared')}</i>`
                          : html`${r.status ? html`<span class="lx-badge reg">${r.status}</span>` : nothing} ${x(r.first)}`
                      }
                    </td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>`,
      });
    if (m.strip) parts.push({ k: 'other', el: m.strip });
    const hint = tidy && m.familiar && P ? html` ${P.hint(m.familiar.replace(/^✓\s*/, ''))}` : nothing;
    const body = tidy
      ? html`${parts.filter(p => p.k === 'first').map(p => p.el)}
        ${GROUPS.map(k => {
          const els = parts.filter(p => p.k === k);
          return els.length
            ? html`<details class="lx-fsec" data-k=${k}>
                <summary>${this.t('lang.frame.gram.' + k)}</summary>
                ${els.map(p => p.el)}
              </details>`
            : nothing;
        })}`
      : parts.map(p => p.el);
    return html`<article
      class=${'lx-card lx-gram' + (m.aspect ? ' lx-asp lx-asp-' + m.aspect : '')}
      lang=${this.#explain()}
      data-fn=${m.fn}
      data-lang=${m.lang}
      data-aspect=${m.aspect ?? nothing}
    >
      <div class="lx-cardtop">
        <h3>${m.flag} ${m.title}${hint}</h3>
        ${m.aspect ? html`<span class="lx-asplabel">${m.aspectLabel}</span>` : nothing}
        ${m.status ? html`<span class="lx-badge reg">${m.status}</span>` : nothing}
      </div>
      ${m.familiar && !tidy ? html`<div class="tiny lx-familiarline">${m.familiar}</div>` : nothing}
      ${m.feas ? this.#feas(m.feas) : nothing}
      <p class="lx-summary">${x(m.summary)}</p>
      ${body}
    </article>`;
  }

  #explain(): string {
    return this.port?.explainLang() ?? 'en';
  }

  #overview(m: GramOverview): TemplateResult {
    const P = this.port,
      x = (t: ExText): unknown[] => this.#x(t),
      L = m.learner;
    return html`<article class="lx-card lx-overview" data-lang=${m.lang}>
      <h3>${m.title}</h3>
      <p class="lx-summary">${x(m.summary)}</p>
      <dl class="lx-parts">
        ${m.facts.map(
          ([k, v]) =>
            html`<dt>${k}</dt>
              <dd>${x(v)}</dd>`,
        )}
      </dl>
      <div class="lx-callout k-key"><b>${m.type} </b>${x(m.why)}${m.also ? html`<div class="tiny">${x(m.also)}</div>` : nothing}</div>
      <h4>✨ ${this.t('lang.gram.special')}</h4>
      ${this.list(
        'pec',
        false,
        m.peculiarities.map(p => html`<b>${p.title}</b> — ${x(p.text)}`),
        this.tidy,
      )}
      ${m.pathNote ? html`<div class="lx-callout k-tip"><b>🛤️ ${this.t('lang.gram.path')} </b>${x(m.pathNote)}</div>` : nothing} ${m.notes}
      <p>
        <button
          class="btn small"
          type="button"
          @click=${() => {
            P?.go(m.library.href);
          }}
        >
          ${m.library.label}
        </button>
      </p>
      ${
        L
          ? html`<div class="lx-forlearner">
              <h4>🧭 ${this.t('lang.gram.newFamiliar')}</h4>
              <p class="tiny">${L.line}</p>
              <details class="lx-sec" open>
                <summary>${L.newTitle}</summary>
                ${this.list(
                  'new',
                  false,
                  L.news.map(
                    n =>
                      html`<b>${n.title}</b> —
                        ${x(n.what)}${
                          n.notes.length
                            ? html`<div class="tiny">
                                ${n.notes.map(k => html`<div>↳ <b>${k.title}: </b>${k.value}${k.note ? ' — ' + k.note : ''}</div>`)}
                              </div>`
                            : nothing
                        }`,
                  ),
                  this.tidy,
                )}
              </details>
              <details class="lx-sec">
                <summary>${L.famTitle}</summary>
                ${this.list(
                  'fam',
                  false,
                  L.familiar.map(f => html`<b>${f.title}</b> — ${x(f.what)}<span class="tiny"> ${f.asIn}</span>`),
                  this.tidy,
                )}
              </details>
            </div>`
          : nothing
      }
      ${
        m.others.length
          ? html`<p class="tiny">
              ${this.t('lang.gram.sameOverview')}
              ${m.others.map(
                o =>
                  html`<button
                    class="btn ghost small"
                    type="button"
                    @click=${() => {
                      if (this.pick) this.pick(o.code);
                      else P?.go(`#/fn/fn.overview/${o.code}`);
                    }}
                  >
                    ${o.label}
                  </button>`,
              )}
            </p>`
          : nothing
      }
    </article>`;
  }

  override render(): unknown {
    const P = this.port;
    if (!P || !this.fn || !this.code) return nothing;
    const m: GramCard = P.card(this.code, this.fn, { compact: this.compact });
    if (m.kind === 'missing')
      return html`<div class="lx-card">
        <h3>${m.title}</h3>
        <p class="lx-note">${m.note}</p>
      </div>`;
    return m.kind === 'overview' ? this.#overview(m) : this.#point(m);
  }
}

/** Lesson S00: the four types of languages (shared) and the course's languages under each (D11). */
export class NoemaLangTypology extends Folding {
  static override properties = { port: { attribute: false }, tidy: { type: Boolean } };
  declare port: GrammarPort | null;
  declare tidy: boolean;
  #m: TypologyCard | null = null;

  constructor() {
    super();
    this.port = null;
    this.tidy = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('port')) this.#m = this.port?.typology() ?? null;
  }

  override render(): unknown {
    const T = this.#m,
      P = this.port;
    if (!T) return nothing;
    return html`<article class="lx-card lx-typology">
      <h3>${T.title}</h3>
      <p>${T.intro}</p>
      ${T.types.map(
        t =>
          html`<details class="lx-sec" open data-type=${t.id}>
            <summary><b>${t.name}</b> ${t.flags}</summary>
            <p>${t.summary}</p>
            ${t.learnFirst ? html`<p class="tiny">${t.learnFirst}</p>` : nothing}
            ${this.more(
              t.id,
              t.examples,
              3,
              'examples',
              this.tidy,
              e =>
                html`<div class="lx-ex">
                  <div class="lx-extext">${e.flag} ${exText(P, e.text)}</div>
                  ${e.tr ? html`<div class="lx-tr">${e.tr}</div>` : nothing}
                  <div class="tiny">${e.analysis}</div>
                </div>`,
            )}
            ${t.languages ? html`<p class="tiny">${t.languages}</p>` : nothing}
          </details>`,
      )}
      ${T.spectrum ? html`<div class="lx-callout k-key"><b>${T.spectrum.label} </b>${T.spectrum.text}</div>` : nothing} ${T.notes}
    </article>`;
  }
}

/** #/fn/<id>/<code>: a function in one language (the four types first on the overview), in the frame's calm look. */
export class NoemaLangFn extends NoemaScreen {
  static override properties = { port: { attribute: false }, claude: { attribute: false }, fn: { type: String }, code: { type: String } };
  declare port: GrammarPort | null;
  /** ✨ more sentences through Claude under the page (<noema-lang-refill>, lang-claude.ts) */
  declare claude: ClaudePort | null;
  declare fn: string;
  declare code: string;

  constructor() {
    super();
    this.port = null;
    this.claude = null;
    this.fn = '';
    this.code = '';
  }

  override render(): unknown {
    const P = this.port,
      m = P?.fnPage(this.fn, this.code || null) ?? null;
    if (!P || !m) return nothing;
    P.menu(m.acts); // the tutor's intents wait in the frame's ⋮
    return html`${rail(m.rail, x => {
        P.go(`#/fn/${encodeURIComponent(this.fn)}/${x}`);
      })}
      ${this.fn === 'fn.overview' ? html`<noema-lang-typology .port=${P} tidy></noema-lang-typology>` : nothing}
      <noema-lang-gram .port=${P} code=${m.lang} fn=${this.fn} tidy></noema-lang-gram>${
        this.claude?.refill(this.fn, this.code || null)
          ? html`<noema-lang-refill .port=${this.claude} fn=${this.fn} code=${this.code}></noema-lang-refill>`
          : nothing
      }`;
  }
}

/** One function of a lane: its title (its page), its lesson's step, its state, its light, ▶ practise. */
function laneRow(P: GrammarPort, c: string, x: LaneRowModel, t: (k: string) => string, primary: boolean): TemplateResult {
  return html`<div class=${'lx-lanerow s-' + x.feas} data-fn=${x.fn} data-lang=${c} data-state=${x.state}>
    <div class="lx-lanetitle">
      <button
        class="btn ghost small"
        type="button"
        @click=${() => {
          P.go(`#/fn/${encodeURIComponent(x.fn)}/${c}`);
        }}
      >
        ${x.title}
      </button>
      ${x.step ? html`<span class="lx-step">${x.step}</span>` : nothing}
    </div>
    <div class="lx-lanemeta">
      <span class="lx-badge lx-fnstate">${x.fnState}</span><span class="lx-light">${x.light}</span>
      ${
        x.can
          ? html`<button
              class=${'btn small lx-practise' + (primary ? ' primary' : '')}
              type="button"
              @click=${() => {
                P.practiseFn(c, x.fn);
              }}
            >
              ▶ ${t('lang.glane.practise')}
            </button>`
          : nothing
      }
    </div>
  </div>`;
}

/** #/grammar/<code>: every function of the open lessons of a language, how far each is, what can be practised now. */
export class NoemaLangGrammar extends NoemaScreen {
  static override properties = { port: { attribute: false }, code: { type: String } };
  declare port: GrammarPort | null;
  declare code: string;

  constructor() {
    super();
    this.port = null;
    this.code = '';
  }

  override render(): unknown {
    const P = this.port;
    if (!P) return nothing;
    const m = P.lane(this.code || null),
      t = (k: string): string => this.t(k);
    P.menu([]);
    // one primary action: ▶ mixed practice, else the first ▶ practise
    let firstCan = !m.mixed;
    return html`<h1>📐 ${this.t('lang.view.grammar')}<span class="tiny"> · ${m.label}</span> ${P.hint(this.t('lang.glane.help'))}</h1>
      <div class="row">
        ${rail(m.rail, x => {
          P.go('#/grammar/' + x);
        })}
        ${
          m.mixed
            ? html`<button
                class="btn primary lx-mixed"
                type="button"
                @click=${() => {
                  P.practiseMixed(m.lang);
                }}
              >
                ▶ ${this.t('lang.glane.mixed')}
              </button>`
            : nothing
        }
      </div>
      ${
        m.rows.length
          ? html`<div class="lx-lane">
              ${m.rows.map(x => {
                const primary = firstCan && x.can;
                if (primary) firstCan = false;
                return laneRow(P, m.lang, x, t, primary);
              })}
            </div>`
          : html`<p class="lx-note">${this.t('lang.glane.noLesson', { lang: m.name })}</p>`
      }`;
  }
}

/** On the course's home: per language, what the open lessons teach, how far each point is and what can be practised now. */
export class NoemaLangGlane extends NoemaScreen {
  static override properties = { port: { attribute: false } };
  declare port: GrammarPort | null;

  constructor() {
    super();
    this.port = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.classList.add('lx-glane');
    this.style.display = 'block';
  }

  override render(): unknown {
    const P = this.port;
    if (!P) return nothing;
    const langs = P.laneHome(),
      t = (k: string): string => this.t(k);
    return html`<h2 class="lx-h2">📐 ${this.t('lang.glane.title')}</h2>
      ${langs.map(
        l =>
          html`<div class="lx-card lx-laneh" data-lang=${l.lang}>
            <div class="row">
              <b>${l.name}</b><span class="tiny">${l.counts}</span><span class="spacer"></span>
              ${
                l.mixed
                  ? html`<button
                      class="btn small primary lx-mixed"
                      type="button"
                      @click=${() => {
                        P.practiseMixed(l.lang);
                      }}
                    >
                      ▶ ${this.t('lang.glane.mixed')}
                    </button>`
                  : nothing
              }
              <button
                class="btn small ghost"
                type="button"
                @click=${() => {
                  P.go('#/grammar/' + l.lang);
                }}
              >
                ${this.t('lang.glane.all')} ${this.uiDir === 'rtl' ? '←' : '→'}
              </button>
            </div>
            ${l.rows.map(x => laneRow(P, l.lang, x, t, true))}
          </div>`,
      )}
      ${langs.length ? nothing : html`<p class="tiny">${this.t('lang.glane.empty')}</p>`}`;
  }
}
