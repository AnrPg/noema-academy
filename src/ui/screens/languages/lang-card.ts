/**
 * The card of a word and its small parts (docs/LANGUAGES.md §4.6, §8 "Content views, details on demand"; D14, D15, D22,
 * D28, R1–R3), drawn as the frame shows them: the word, 🔊, its meaning (state, level and register behind an (i)), its
 * parameters right under it (the prominent ones, the rest under "More"), its sections folded except the meanings (a
 * numbered list, each meaning's tags on tap) and the sentences (the sentence and its translation; register, context and
 * meaning on tap; three, then More), its comparison notes (R1) — the same card over the page when a word is tapped.
 *
 *   <noema-lang-wordcard .words=${wordsPort} .port=${coursePort} code="de" lex="de:Haus" page></noema-lang-wordcard>
 *      page: the card of a page (🏋️ practise this word is in the frame's ⋮, its lists show their first items then More);
 *      else the card over the page (🏋️ a quiet button on it)
 *   <noema-lang-params .words .port code="de" .params=${langcoreParams} compact max="3"></noema-lang-params>
 *   <noema-lang-paramline .words .port code="de" lex="de:Mann"></noema-lang-paramline>   “(plural: die Männer · …)”
 *   <noema-lang-tile .words .port code="de" cid="veg.carrot"></noema-lang-tile>   a concept (or lex: a word) as a tile
 *   <noema-lang-notes .words .port .model=${notesModel} compact></noema-lang-notes>   R1: a place's comparison notes
 *   <noema-lang-md .words .port text="**Note** …" forLang="de" inline></noema-lang-md>   R2
 *   <noema-lang-runs .words .port text="… كتاب …" forLang="ar"></noema-lang-runs>   a mixed text's foreign runs
 */
import { html, nothing, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import type { CoursePort } from '../../../ports/lang-screens/course.ts';
import type {
  Badge,
  CardSection,
  NotesModel,
  ParamForm,
  ParamLine,
  ParamRow,
  ParamValue,
  TileModel,
  WordCardModel,
  WordsPort,
} from '../../../ports/lang-screens/words.ts';
import { md, MoreList, notes, plain, rich, type NotesUi } from './lang-notes.ts';

type T = NotesUi['t'];

const word = (P: CoursePort, code: string, text: string, sub = false, lex = ''): TemplateResult =>
  html`<noema-lang-word .port=${P} code=${code} text=${text} lex=${lex} .sub=${sub}></noema-lang-word>`;
const badge = (b: Badge): TemplateResult => html`<span class=${'lx-badge ' + b.cls}>${b.text}</span>`;
/** Closes the card over the page (a link inside it opens another page). */
const closePop = (): void => {
  globalThis.document.querySelector('.lx-pop')?.remove();
};

/* ---------- the word's parameters (R3) ---------- */
function paramForm(P: CoursePort, code: string, f: ParamForm): TemplateResult {
  const pinyin = code === 'zh' ? 'zh-Latn-pinyin' : 'und-Latn';
  let e: TemplateResult = f.latin ? html`<span class="lx-platin" lang=${pinyin}>${f.text}</span>` : word(P, code, f.text);
  if (f.sub) e = html`<span class="lx-wbox">${e}<span class="lx-help" lang=${pinyin}>${f.sub}</span></span>`;
  if (f.href) e = html`<a class="lx-plink" href=${f.href} title=${f.title} @click=${closePop}>${e}</a>`;
  return html`<span class=${'lx-pform' + (f.role ? ' lx-p' + f.role : '')} dir=${f.latin ? 'ltr' : nothing}>${e}</span>`;
}
function paramValue(P: CoursePort, code: string, v: ParamValue, compact: boolean): TemplateResult {
  return html`<span class=${'lx-pval' + (v.senses.length && !compact ? ' lx-pwide' : '')}
    >${v.forms.map(f => paramForm(P, code, f))}${v.text ? html`<span class="lx-ptext">${v.text}</span>` : nothing}${v.tags.map(
      t => html`<span class="lx-ptag">${t}</span>`,
    )}${compact ? nothing : v.senses.map(s => html`<span class="lx-psense" title=${s.def}><b>${s.n}</b> ${s.def}</span>`)}${
      v.note && !compact ? html`<span class="lx-pnote">${v.note}</span>` : nothing
    }</span
  >`;
}
function paramRow(P: CoursePort, code: string, r: ParamRow, compact: boolean): TemplateResult {
  return html`<div class=${'lx-prow' + (r.none != null ? ' lx-pnone' : '') + (r.short ? ' lx-pshort' : '')} data-param=${r.id}>
    <span class="lx-pk">${r.title}</span
    ><span class="lx-pv"
      >${r.none != null ? html`<span class="lx-pwhy">— ${r.none}</span>` : r.values.map(v => paramValue(P, code, v, compact))}</span
    >
  </div>`;
}
/** The parameters block: the prominent ones visible, the rest folded; compact: the first prominent ones only. */
export function paramsBlock(
  P: CoursePort,
  t: T,
  code: string,
  rows: readonly ParamRow[],
  { compact = false, max = 6 }: { compact?: boolean; max?: number } = {},
): TemplateResult | typeof nothing {
  if (!rows.length) return nothing;
  const top = rows.filter(r => r.prominent),
    rest = rows.filter(r => !r.prominent);
  if (compact) {
    const show = top.filter(r => r.none == null).slice(0, max);
    return show.length ? html`<div class="lx-params lx-pcompact">${show.map(r => paramRow(P, code, r, true))}</div>` : nothing;
  }
  return html`<section class="lx-params" aria-label=${t('lang.card.params.label')}>
    ${top.map(r => paramRow(P, code, r, false))}
    ${
      rest.length
        ? html`<details class="lx-pmore">
            <summary>${t('lang.card.params.more', { n: rest.length })}</summary>
            <div class="lx-pmorebody">${rest.map(r => paramRow(P, code, r, false))}</div>
          </details>`
        : nothing
    }
  </section>`;
}
/** One line for a list of words: “ (plural: die Männer · genitive: des Mannes)”. */
export function paramLine(P: CoursePort, code: string, l: ParamLine | null): TemplateResult | typeof nothing {
  if (!l) return nothing;
  return html`<span class="lx-pline tiny"
    >${l.parts.map(
      (p, i) =>
        html`${i ? ' · ' : ' ('}${p.title}: ${p.forms.map((f, j) => html`${j ? ' · ' : ''}${f.latin ? f.text : word(P, code, f.text)}`)}`,
    )})</span
  >`;
}

/* ---------- a tile ---------- */
const failedPics = new Set<string>();
/** A concept (or a word) as a tile: blurred until tapped while not met (D22); a tap opens its card. */
export function tile(
  P: CoursePort,
  m: TileModel,
  o: { t: T; revealed: boolean; reveal(): void; go(href: string): void; redraw(): void; cls?: string },
): TemplateResult {
  const blur = m.unmet && !o.revealed;
  const pic = m.pic
    ? m.pic.img && !failedPics.has(m.pic.img.src)
      ? html`<img
          class="lx-temoji lx-pic"
          src=${m.pic.img.src}
          alt=${m.pic.img.alt}
          loading="lazy"
          title=${m.pic.img.title}
          @error=${() => {
            failedPics.add(m.pic?.img?.src ?? '');
            o.redraw();
          }}
        />`
      : html`<span class="lx-temoji">${m.pic.emoji}</span>`
    : html`<span class="lx-temoji">🔤</span>`;
  return html`<button
    class=${'lx-tile s-' + m.state + (blur ? ' lx-blur' : '') + (o.cls ? ' ' + o.cls : '')}
    type="button"
    data-tier=${m.tier ?? nothing}
    title=${blur ? o.t('lang.tile.reveal') : m.stateLabel}
    @click=${() => {
      if (blur) o.reveal();
      else o.go(m.href);
    }}
  >
    ${pic}<span class="lx-tword"
      >${m.words ? m.words.map((w, i) => html`${i ? ' · ' : ''}${word(P, m.code, w.lemma, true, w.lex)}`) : html`<i class="tiny">— ${o.t('lang.card.noWordShort')}</i>`}</span
    ><span class="lx-tgloss">${m.gloss}</span>
  </button>`;
}

/** Common properties of the elements of the words. */
export class WordsElement extends NoemaScreen {
  static override properties = { words: { attribute: false }, port: { attribute: false }, code: { type: String } };
  declare words: WordsPort | null;
  declare port: CoursePort | null;
  declare code: string;
  constructor() {
    super();
    this.words = null;
    this.port = null;
    this.code = '';
  }
  /** a part inside a page draws no box of its own */
  protected get contents(): boolean {
    return false;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    if (this.contents) this.style.display = 'contents';
  }
  protected get ui(): NotesUi {
    return {
      t: (k, p) => this.t(k, p),
      num: n => this.i18n.format.number(n),
      go: h => this.port?.go(h),
    };
  }
}

/** A tile made by the course's older views (engine/lang/55_lesson.js, until its port). */
export class NoemaLangTile extends WordsElement {
  static override properties = { ...WordsElement.properties, cid: { type: String }, lex: { type: String } };
  declare cid: string;
  declare lex: string;
  #revealed = false;
  protected override get contents(): boolean {
    return true;
  }
  constructor() {
    super();
    this.cid = '';
    this.lex = '';
  }
  override render(): TemplateResult {
    const P = this.port,
      m = this.words?.tile(this.code, { cid: this.cid || null, lex: this.lex || null });
    if (!P || !m) return html``;
    return tile(P, m, {
      t: this.ui.t,
      revealed: this.#revealed,
      reveal: () => {
        this.#revealed = true;
        this.requestUpdate();
      },
      go: h => {
        P.go(h);
      },
      redraw: () => {
        this.requestUpdate();
      },
    });
  }
}

export class NoemaLangParams extends WordsElement {
  static override properties = {
    ...WordsElement.properties,
    params: { attribute: false },
    compact: { type: Boolean },
    max: { type: Number },
  };
  declare params: readonly unknown[];
  declare compact: boolean;
  declare max: number;
  protected override get contents(): boolean {
    return true;
  }
  constructor() {
    super();
    this.params = [];
    this.compact = false;
    this.max = 6;
  }
  override render(): TemplateResult {
    const P = this.port,
      W = this.words;
    if (!P || !W) return html``;
    return html`${paramsBlock(P, this.ui.t, this.code, W.paramRows(this.code, this.params), { compact: this.compact, max: this.max })}`;
  }
}

export class NoemaLangParamLine extends WordsElement {
  static override properties = { ...WordsElement.properties, lex: { type: String } };
  declare lex: string;
  protected override get contents(): boolean {
    return true;
  }
  constructor() {
    super();
    this.lex = '';
  }
  override render(): TemplateResult {
    const P = this.port,
      W = this.words;
    if (!P || !W) return html``;
    return html`${paramLine(P, this.code, W.paramLine(this.code, this.lex))}`;
  }
}

/**
 * The comparison notes of a place (R1) for the course's older views and the grammar's adapter (src/adapters/lang-legacy/
 * parts.ts notesSections, contrastView; formerly engine/lang/20_cards.js): the sections, no box of its own — the host is marked
 * `lx-notesbox`, as the sections are, for the screens that sort a page's parts by it (lang-gram.ts).
 */
export class NoemaLangNotes extends WordsElement {
  static override properties = {
    ...WordsElement.properties,
    model: { attribute: false },
    compact: { type: Boolean },
    cls: { type: String },
    tail: { attribute: false },
  };
  declare model: NotesModel | null;
  declare compact: boolean;
  declare cls: string;
  /** an element at the end of “From your languages” */
  declare tail: Node | null;
  protected override get contents(): boolean {
    return true;
  }
  constructor() {
    super();
    this.model = null;
    this.compact = false;
    this.cls = '';
    this.tail = null;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.classList.add('lx-notesbox');
  }
  override render(): TemplateResult {
    const P = this.port,
      m = this.model;
    if (!P || !m) return html``;
    return html`${notes(P, this.ui, m, { compact: this.compact, cls: this.cls, tail: this.tail })}`;
  }
}

/** A text in the Markdown subset (R2) for the course's older views and the grammar's adapter (parts.ts mdView). */
export class NoemaLangMd extends WordsElement {
  static override properties = {
    ...WordsElement.properties,
    text: { type: String },
    forLang: { type: String },
    inline: { type: Boolean },
    cls: { type: String },
  };
  declare text: string;
  /** the language the text speaks about (decides Japanese kanji, Persian letters …) */
  declare forLang: string;
  /** one plain paragraph comes as a span */
  declare inline: boolean;
  declare cls: string;
  protected override get contents(): boolean {
    return true;
  }
  constructor() {
    super();
    this.text = '';
    this.forLang = '';
    this.inline = false;
    this.cls = '';
  }
  override render(): TemplateResult {
    const P = this.port,
      W = this.words;
    if (!P || !W) return html``;
    return html`${md(P, W.md(this.text, this.forLang || null), { inline: this.inline, cls: this.cls })}`;
  }
}

/** A mixed text, every run of another script in its language, for the grammar's adapter (parts.ts scriptRuns). */
export class NoemaLangRuns extends WordsElement {
  static override properties = { ...WordsElement.properties, text: { type: String }, forLang: { type: String } };
  declare text: string;
  declare forLang: string;
  protected override get contents(): boolean {
    return true;
  }
  constructor() {
    super();
    this.text = '';
    this.forLang = '';
  }
  override render(): TemplateResult {
    const P = this.port,
      W = this.words;
    if (!P || !W) return html``;
    return html`${rich(P, W.runs(this.text, this.forLang || null), true)}`;
  }
}

const SENSE_OPEN = (s: CardSection): boolean => s.key === 'senses' || (s.key === 'examples' && s.items.length > 0);

/** The card of a word. */
export class NoemaLangWordCard extends WordsElement {
  static override properties = {
    ...WordsElement.properties,
    lex: { type: String },
    concept: { type: String },
    page: { type: Boolean },
    model: { attribute: false },
  };
  declare lex: string;
  declare concept: string;
  declare page: boolean;
  /** the card's model when the page has it already (else read from the port) */
  declare model: WordCardModel | null;
  #open = new Set<string>();
  #more = new Map<string, MoreList>();
  #m: WordCardModel | null = null;

  protected override get contents(): boolean {
    return true;
  }
  constructor() {
    super();
    this.lex = '';
    this.concept = '';
    this.page = false;
    this.model = null;
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('model') || ch.has('words') || ch.has('code') || ch.has('lex') || ch.has('concept'))
      this.#m = this.model ?? this.words?.card(this.code, this.lex, this.concept || null) ?? null;
  }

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
  /** a list of the card: in a page, its first 5 items then More */
  #list(key: string, cls: string, items: readonly TemplateResult[]): TemplateResult {
    const M = this.page ? this.#moreOf(key) : null,
      n = items.length;
    return html`<ul class=${cls}>
        ${items.map((x, i) => (M?.hidden(i, n, 5) ? html`<li class="lx-fhide">${x}</li>` : html`<li>${x}</li>`))}
      </ul>
      ${M ? M.button(n, 5, 'items') : nothing}`;
  }
  #tap(key: string, e: Event): void {
    if ((e.target as Element | null)?.closest('a, button, .lx-tok, .lx-w')) return;
    if (this.#open.has(key)) this.#open.delete(key);
    else this.#open.add(key);
    this.requestUpdate();
  }

  #section(P: CoursePort, m: WordCardModel, s: CardSection): TemplateResult {
    const c = m.code,
      ui = this.ui;
    switch (s.key) {
      case 'senses':
        return html`<ol class="lx-senses">
          ${s.items.map((x, i) => {
            const k = 'sense' + String(i),
              tags = x.badges.length || x.link || x.forms.length || x.nuances.some(n => n.badges.length);
            return html`<li
              class=${(x.current ? 'lx-cur' : '') + (tags ? ' lx-ftap' : '') + (this.#open.has(k) ? ' lx-fopen' : '')}
              @click=${
                tags
                  ? (e: Event) => {
                      this.#tap(k, e);
                    }
                  : nothing
              }
            >
              <b>${x.def}</b> ${x.badges.filter(b => b.cls !== 'sense').map(badge)}${
                x.current
                  ? x.badges.filter(b => b.cls === 'sense').map(badge)
                  : x.link
                    ? html`<a class="lx-badge sense" href=${x.link.href}>${x.link.pending ? '⏳ ' : '→ '}${x.link.gloss}</a>`
                    : nothing
              }${x.forms.map(badge)}${
                x.words.length
                  ? html`<div class="tiny">
                      ${ui.t('lang.card.alsoSaid')}
                      ${x.words.join(' · ')}${
                        x.contrast
                          ? html`<span> — ⇄ <b>${x.contrast.axis}</b>: ${ui.t('lang.card.thisWordIs', { value: x.contrast.value })}</span>`
                          : nothing
                      }
                    </div>`
                  : nothing
              }${
                x.nuances.length
                  ? this.#list(
                      'nuances' + String(i),
                      'lx-list',
                      x.nuances.map(n => html`${n.def} ${n.badges.map(badge)}`),
                    )
                  : nothing
              }
            </li>`;
          })}
        </ol>`;
      case 'facade':
        return html`<dl class="lx-parts">
          ${s.items.map(
            x =>
              html`<dt>${x.title}</dt>
                <dd class=${x.none ? 'tiny' : nothing}>${x.foreign ? word(P, c, x.text) : x.text}</dd>`,
          )}
        </dl>`;
      case 'examples': {
        const M = this.#moreOf('examples'),
          n = s.items.length;
        return html`<div>
            ${s.items.map((e, i) => {
              const k = 'ex' + String(i);
              return html`<div
                class=${'lx-ex lx-ftap' + (this.#open.has(k) ? ' lx-fopen' : '') + (M.hidden(i, n, 3) ? ' lx-fhide' : '')}
                data-ftidy="1"
                @click=${(ev: Event) => {
                  this.#tap(k, ev);
                }}
              >
                <div class="lx-extext">${word(P, c, e.text)}</div>
                <div class="lx-tr">${e.tr}</div>
                <div class="lx-chips">${e.badges.map(badge)}</div>
              </div>`;
            })}
          </div>
          ${M.button(n, 3, 'examples')}`;
      }
      case 'collocations':
      case 'particleVerbs':
        return this.#list(
          s.key,
          'lx-list',
          s.items.map(x => html`${word(P, c, x.text)} — ${x.tr}`),
        );
      case 'phrases':
        return this.#list(
          'phrases',
          'lx-list',
          s.items.map(
            x =>
              html`${word(P, c, x.text)} ${x.badges.map(badge)}
                <div class="tiny">“${x.tr}” — <b>${x.meaning}</b>${x.source ? ' (' + x.source + ')' : ''}</div>`,
          ),
        );
      case 'synonyms':
        return html`<div>
          ${s.items.map(
            (g, gi) =>
              html`<div class="lx-syngroup">
                ${badge({ text: g.register, cls: 'reg' })}${this.#list(
                  'syn' + String(gi),
                  'lx-list',
                  g.list.map(
                    x =>
                      html`${word(P, c, x.word)}${x.region ? badge({ text: '🗺️ ' + x.region, cls: 'ctx' }) : nothing} —
                      ${md(P, x.nuance, { inline: true })}`,
                  ),
                )}
              </div>`,
          )}
        </div>`;
      case 'antonyms':
        return this.#list(
          'antonyms',
          'lx-list',
          s.items.map(x => html`${word(P, c, x.word)}${x.note ? ' — ' + x.note : ''}`),
        );
      case 'pitfalls':
        return this.#list(
          'pitfalls',
          'lx-list lx-warn',
          s.items.map(x => md(P, x, { inline: true })),
        );
      case 'subtleties':
        return this.#list(
          'subtleties',
          'lx-list',
          s.items.map(x => md(P, x, { inline: true })),
        );
      case 'funFacts':
        return this.#list(
          'funFacts',
          'lx-list',
          s.items.map(x => html`💡 ${md(P, x, { inline: true })}`),
        );
      case 'etymology':
        return html`<div>${s.items.map(x => html`<p>${x.text}<span class="tiny"> — ${x.src}</span></p>`)}</div>`;
    }
  }

  override render(): TemplateResult {
    const P = this.port,
      W = this.words,
      m = this.#m;
    if (!P || !W || !m) return html``;
    const ui = this.ui,
      hint = m.chips.map(plain).filter(Boolean).join(' · ');
    const parts = m.parts.filter(([k]) => !/translit|pinyin/i.test(k)).slice(0, 4);
    const feeling = m.feeling ? html`<div class="lx-feeling">💭 ${md(P, m.feeling, { inline: true })}</div>` : nothing;
    return html`<article class="lx-card lx-fword" lang=${m.explainLang} data-ftidy="1">
      <div class="lx-cardtop">
        <div class="lx-lemma">${word(P, m.code, m.lemma, true, m.lex)}</div>
        <div class="lx-meta">
          <div><b>${m.gloss}</b>${hint ? html` ${P.hint(hint)}` : nothing}</div>
        </div>
      </div>
      ${
        m.params
          ? paramsBlock(P, ui.t, m.code, m.params)
          : parts.length
            ? html`<p class="lx-fparts">
                ${parts.map(([k, v, foreign], i) => html`${i ? ' · ' : nothing}<span title=${k}>${foreign ? word(P, m.code, v) : v}</span>`)}
              </p>`
            : nothing
      }
      ${
        m.deep && !this.page
          ? html`<button
              class="btn small lx-deepbtn ghost"
              type="button"
              @click=${() => {
                closePop();
                P.go(m.deep ?? '');
              }}
            >
              ${plain(this.t('lang.view.deep'))}
            </button>`
          : nothing
      }
      ${!m.sections.length ? feeling : nothing}
      ${m.sections.map(
        (s, i) =>
          html`<details class="lx-sec" ?open=${SENSE_OPEN(s)}>
            <summary>${plain(s.title)}</summary>
            ${i === 0 ? feeling : nothing}${this.#section(P, m, s)}
          </details>`,
      )}
      ${notes(P, ui, m.notes, { cls: 'lx-wnotes' })} ${m.extras ?? nothing}
      ${m.synonymsNone ? html`<p class="tiny">${this.t('lang.card.synonyms')} ${m.synonymsNone}</p>` : nothing}
      ${m.little != null ? html`<p class="tiny">${this.t('lang.card.littleWord')} ${m.little}</p>` : nothing}
    </article>`;
  }
}
