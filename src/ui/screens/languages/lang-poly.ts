/**
 * The polyglot layer (docs/LANGUAGES.md §6.6, §8, §9): the ⇄ compare lane and the polyglot drills, drawn as the frame shows
 * them (one primary action, the drills in "Practice ▾", long lists after "More", the explanation under a title as an ⓘ).
 *
 *   <noema-lang-cmp .port=${polyProd} .course=${coursePort} mode="fn" arg="fn.plural.noun"></noema-lang-cmp>
 *      #/cmp (the lane), #/cmp/fn/<id> (a grammar point side by side), #/cmp/frame/<id> (one meaning in every language),
 *      #/cmp/c/<id> (a concept: its table and its bridges)
 *   <noema-lang-polystrip .port=${polyProd} .course=${coursePort} concept="home.house"></noema-lang-polystrip>
 *      the bridges among the words of one concept and the way to the lane
 *   <noema-lang-polyrun .port=${polyProd} .course=${coursePort} type="parallel_align" arg=""></noema-lang-polyrun>
 *      #/poly/<type>[/<function or frame>]: a short run of polyglot items, a result at the end
 *
 * Also the pieces every language screen of this group draws with: a bank sentence word by word, a text with runs of a
 * course script, the words of an AI text, a list folded after its first items.
 */
import { html, nothing, render, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import type { MessageParams } from '../../../ports/i18n.ts';
import type { CoursePort, WordPort } from './course-port.ts';
import type { ExDone } from '../../../ports/lang-screens/exercises.ts';
import type { WordsPort } from '../../../ports/lang-screens/words.ts';
import { NoemaLangEx } from './lang-ex.ts';
import type {
  BridgeWord,
  CmpFn,
  CmpStrip,
  LangChip,
  Mixed,
  PolyDrill,
  PolyItem,
  PolyProdPort,
  Sentence,
  SentTok,
  WordsNote,
} from '../../../ports/lang-screens/polyprod.ts';

/* ---------- pieces ---------- */

/** A sentence of a course language, word by word: each word opens its card; a word not learned yet is marked 🆕. */
export function sentenceTpl(C: Pick<WordPort, 'openWord'>, s: Sentence): TemplateResult {
  const open = (e: Event, lex: string | undefined): void => {
    e.stopPropagation();
    if (lex) C.openWord(s.lang, lex);
  };
  const tok = (k: SentTok): TemplateResult | string => {
    const sp = k.space ? ' ' : '';
    if (k.kind === 'notin') return html`${sp}<span class="lx-w lx-notin" lang=${s.lang} title=${k.title ?? nothing}>${k.text}</span>`;
    if (k.kind === 'plain') {
      if (k.reading)
        return html`${sp}<ruby class="lx-ru" lang=${s.lang}
            >${k.text}<rt class="lx-help" lang="und-Latn" dir="ltr">${k.reading}</rt></ruby
          >`;
      return s.checked ? sp + k.text : html`${sp}<span lang=${s.lang}>${k.text}</span>`;
    }
    const cls = 'lx-w lx-tok' + (k.fresh ? ' lx-new' : '');
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Enter' || e.key === ' ') open(e, k.lex);
    };
    return k.reading
      ? html`${sp}<ruby
            class=${cls}
            lang=${s.lang}
            title=${k.title ?? ''}
            tabindex="0"
            @click=${(e: Event) => {
              open(e, k.lex);
            }}
            @keydown=${key}
            >${k.text}<rt class="lx-help" lang="und-Latn" dir="ltr">${k.reading}</rt></ruby
          >`
      : html`${sp}<span
            class=${cls}
            lang=${s.lang}
            title=${k.title ?? ''}
            tabindex="0"
            @click=${(e: Event) => {
              open(e, k.lex);
            }}
            @keydown=${key}
            >${k.text}</span
          >`;
  };
  return html`<span class="lx-sent" lang=${s.lang} dir=${s.dir} data-say=${s.say ?? nothing} data-sayl=${s.say ? s.lang : nothing}
    >${s.tokens.map(tok)}</span
  >`;
}

/** A text of the explanation language with its runs of a course script in their language (a course word links). */
export function mixedTpl(C: WordPort, m: Mixed): (TemplateResult | string)[] {
  return m.map(x =>
    typeof x === 'string'
      ? x
      : x.course
        ? html`<noema-lang-word .port=${C} code=${x.code} text=${x.text} .sub=${false} data-inline="1"></noema-lang-word>`
        : html`<span lang=${x.code} dir=${x.code === 'zh' ? 'ltr' : 'rtl'}>${x.text}</span>`,
  );
}

/** A word of the course as a whole (a lemma: in a button it stays plain). */
export const lemmaTpl = (C: WordPort, code: string, text: string): TemplateResult =>
  html`<noema-lang-word .port=${C} code=${code} text=${text} .sub=${false}></noema-lang-word>`;

/** Under an AI text: the course words it uses not learned yet (glossed), the words not in the course. */
export function wordsNoteTpl(C: Pick<WordPort, 'openWord'>, code: string, n: WordsNote, t: (k: string) => string): TemplateResult {
  if (!n.unlearned.length && !n.unknown.length) return html`<div class="tiny lx-wordsok">✓ ${t('lang.prod.onlyKnown')}</div>`;
  return html`<div class="tiny lx-wordsnote">
    ${
      n.unlearned.length
        ? html`<div>
            🆕
            ${n.unlearned.map(
              (w, i) =>
                html`${i ? ' · ' : ''}<button
                    class="btn ghost small"
                    type="button"
                    @click=${() => {
                      C.openWord(code, w.lex);
                    }}
                  >
                    ${w.lemma}
                  </button>
                  = ${w.gloss}`,
            )}
          </div>`
        : nothing
    }
    ${n.unknown.length ? html`<div>❓ ${t('lang.prod.notInCourse')} ${n.unknown.join(' · ')}</div>` : nothing}
  </div>`;
}

/** The frame's ⓘ beside a title for an explanation of more than 40 letters (shorter ones stay a line under it). */
export const longHint = (text: string): boolean => text.length > 40;

/** Folds a list after its first n items (the frame's "More"): the hidden ones carry lx-fhide until More is pressed. */
export class Folds {
  readonly #open = new Set<string>();
  private readonly host: { requestUpdate(): void };
  constructor(host: { requestUpdate(): void }) {
    this.host = host;
  }

  /** is the i-th of `total` items hidden? */
  hidden(key: string, i: number, total: number, n: number): boolean {
    return total > n + 1 && i >= n && !this.#open.has(key);
  }

  /** the More button after the list (nothing when it is not folded) */
  more(key: string, total: number, n: number, what: string, t: (k: string, p: MessageParams) => string): TemplateResult | typeof nothing {
    if (total <= n + 1 || this.#open.has(key)) return nothing;
    return html`<button
      class="btn ghost small lx-fmorebtn"
      type="button"
      @click=${(e: Event) => {
        e.stopPropagation();
        this.#open.add(key);
        this.host.requestUpdate();
      }}
    >
      ${t('lang.frame.more', { n: total - n, what })}
    </button>`;
  }
}

/** The words met before they were taught (a list the course draws), as the frame shows it: no count, five then More. */
export function tidyNewWords(node: Node | null): Node | null {
  if (!(node instanceof Element)) return node;
  node.querySelector(':scope > summary > .tiny')?.remove();
  return node;
}

/** The languages as switches (today's, the compared ones). */
export function langChips(langs: readonly LangChip[], cls: string, label: string, pick: (code: string) => void): TemplateResult {
  return html`<div class=${'row ' + cls} role="group" aria-label=${label}>
    ${langs.map(
      l =>
        html`<button
          class=${'chip lx-todaychip' + (l.on ? ' on' : '')}
          type="button"
          data-lang=${l.code}
          aria-pressed=${l.on ? 'true' : 'false'}
          @click=${() => {
            pick(l.code);
          }}
        >
          ${l.flag} ${l.label}
        </button>`,
    )}
  </div>`;
}

/** A screen of this group: its port and the course's (the words). */
export class PolyScreen extends NoemaScreen {
  static override properties = { port: { attribute: false }, course: { attribute: false } };
  declare port: PolyProdPort | null;
  declare course: CoursePort | null;
  protected readonly folds = new Folds(this);

  constructor() {
    super();
    this.port = null;
    this.course = null;
  }

  protected fold<T>(
    key: string,
    items: readonly T[],
    n: number,
    draw: (x: T, hidden: boolean, i: number) => TemplateResult,
  ): TemplateResult[] {
    return items.map((x, i) => draw(x, this.folds.hidden(key, i, items.length, n), i));
  }

  protected more(key: string, total: number, n: number, what: string): TemplateResult | typeof nothing {
    return this.folds.more(key, total, n, what, (k, p) => this.t(k, p));
  }

  protected bridgeWord(C: CoursePort, w: BridgeWord): TemplateResult {
    return html`<button
      class="btn ghost small"
      type="button"
      @click=${() => {
        C.openWord(w.code, w.lex);
      }}
    >
      ${lemmaTpl(C, w.code, w.lemma)}
    </button>`;
  }
}

/* ---------- ⇄ the compare lane ---------- */

/** The comparison strip of a grammar point. */
export function stripTpl(m: CmpStrip, t: (k: string) => string): TemplateResult {
  return html`<div class="lx-compare lx-strip">
    <table>
      <thead>
        <tr>
          <th></th>
          ${m.langs.map(l => html`<th data-lang=${l.code}>${l.flag} ${l.label}</th>`)}
        </tr>
      </thead>
      <tbody>
        <tr>
          <th>${t('lang.poly.status')}</th>
          ${m.status.map(s => html`<td>${s}</td>`)}
        </tr>
        ${m.features.map(
          f =>
            html`<tr class=${f.differ ? 'lx-differs' : nothing}>
              <th>${f.title}</th>
              ${f.cells.map(
                c =>
                  html`<td title=${c.fromProfile ? t('lang.poly.fromProfile') : ''}>
                    ${c.text ?? html`<i class="tiny">${t('lang.poly.unknown')}</i>`}
                  </td>`,
              )}
            </tr>`,
        )}
      </tbody>
    </table>
  </div>`;
}

export class NoemaLangCmp extends PolyScreen {
  static override properties = { ...PolyScreen.properties, words: { attribute: false }, mode: { type: String }, arg: { type: String } };
  /** the words (a concept's table in every language: <noema-lang-compare>, lang-others.ts) */
  declare words: WordsPort | null;
  /** '' (the lane), fn, frame or c */
  declare mode: string;
  declare arg: string;

  constructor() {
    super();
    this.words = null;
    this.mode = '';
    this.arg = '';
  }

  #picker(P: PolyProdPort, langs: readonly LangChip[]): TemplateResult {
    return langChips(langs, 'lx-cmplangs', this.t('lang.poly.cmpLangs'), c => {
      P.toggleCmpLang(c);
    });
  }

  #go(to: string): void {
    this.course?.go(to);
  }

  override render(): TemplateResult {
    const P = this.port,
      C = this.course;
    if (!P || !C) return html``;
    if (this.mode === 'fn') {
      const m = P.cmpFn(this.arg);
      if (m) return this.#fn(P, C, m);
    }
    if (this.mode === 'frame') {
      const m = P.cmpFrame(this.arg);
      if (m) return this.#frame(P, C, m);
    }
    if (this.mode === 'c') {
      const m = P.cmpConcept(this.arg);
      if (m)
        return html`<div class="lx-cardhead">
            ${m.pic}
            <div>
              <h1>⇄ ${m.gloss}</h1>
              <button
                class="btn ghost small"
                type="button"
                @click=${() => {
                  this.#go('#/c/' + encodeURIComponent(this.arg));
                }}
              >
                → ${this.t('lang.poly.flagCard')}
              </button>
            </div>
          </div>
          <noema-lang-compare .port=${C} .words=${this.words} concept=${this.arg}></noema-lang-compare>
          <noema-lang-polystrip .port=${P} .course=${C} concept=${this.arg} .folded=${true}></noema-lang-polystrip>`;
    }
    return this.#lane(P, C);
  }

  #lane(P: PolyProdPort, C: CoursePort): TemplateResult {
    const m = P.cmpLane();
    if (!m.enough)
      return html`<h1>⇄ ${this.t('lang.view.cmp')}</h1>
        <p class="lx-note">${this.t('lang.poly.needsTwo')}</p>`;
    const practice = this.t('lang.frame.practice');
    return html`<h1>⇄ ${this.t('lang.poly.cmpTitle')}</h1>
      ${this.#picker(P, m.langs)}
      <div class="row lx-polydrills lx-frow">
        ${P.dropdown(
          m.drills.map(d => ({
            label: d.label,
            icon: d.icon,
            run: () => {
              this.#go('#/poly/' + d.type);
            },
          })),
          practice,
        )}
      </div>
      <h2 class="lx-h2">${this.t('lang.poly.grammarSide')}</h2>
      <div class="lx-cmplist">
        ${this.fold(
          'fns',
          m.fns,
          8,
          (f, hide) =>
            html`<button
              class=${'lx-cmprow' + (hide ? ' lx-fhide' : '')}
              type="button"
              data-fn=${f.id}
              @click=${() => {
                this.#go('#/cmp/fn/' + encodeURIComponent(f.id));
              }}
            >
              <span>${f.title}</span>
              <span class="lx-cmpst"
                >${f.marks.map(x => html`<span class="lx-badge" data-lang=${x.code} title=${x.title}>${x.flag} ${x.mark}</span>`)}</span
              >
            </button>`,
        )}
      </div>
      ${this.more('fns', m.fns.length, 8, 'more')}
      <h2 class="lx-h2">${this.t('lang.poly.sameMeaning')}</h2>
      <div class="lx-cmplist">
        ${this.fold(
          'frames',
          m.frames,
          8,
          (f, hide) =>
            html`<button
              class=${'lx-cmprow' + (hide ? ' lx-fhide' : '')}
              type="button"
              data-frame=${f.id}
              @click=${() => {
                this.#go('#/cmp/frame/' + encodeURIComponent(f.id));
              }}
            >
              <span>${f.meaning}</span><span class="tiny">${this.t('lang.poly.sentences', { n: f.n })}</span>
            </button>`,
        )}
      </div>
      ${this.more('frames', m.frames.length, 8, 'more')}
      <h2 class="lx-h2">${this.t('lang.poly.bridgesTitle')}</h2>
      ${m.bridges.map(
        b =>
          html`<details class="lx-sec" ?open=${b.kind === 'falseFriend'} data-kind=${b.kind}>
            <summary>${b.label.replace(/^\S+\s/, '')}</summary>
            <ul class="lx-list lx-bridgelist">
              ${this.fold(
                'b.' + b.kind,
                b.items,
                5,
                (x, hide) =>
                  html`<li class=${hide ? 'lx-fhide' : nothing}>
                    ${x.words.map((w, i) => html`${i ? ' ⇄ ' : ''}${w.flag} ${this.bridgeWord(C, w)}<span class="tiny"> ${w.gloss}</span>`)}
                    ${x.via.map(v => html`<span class="lx-badge reg">${v}</span>`)}
                  </li>`,
              )}
            </ul>
            ${this.more('b.' + b.kind, b.items.length, 5, 'items')}
          </details>`,
      )}`;
  }

  #fn(P: PolyProdPort, C: CoursePort, m: CmpFn): TemplateResult {
    const sameText = m.same ? this.t('lang.poly.sameSentence') + ' ' + m.same : '',
      missingText = m.missing ? this.t('lang.poly.notWrittenIn', { langs: m.missing }) : '';
    // the frame turns the first long line under the title (within three blocks) into its ⓘ
    const hintSame = !!m.same && longHint(sameText),
      hintMissing = !hintSame && !m.same && !!m.missing && longHint(missingText);
    const hint = hintSame ? sameText : hintMissing ? missingText : '';
    return html`<h1>⇄ ${m.title}${hint ? html` ${C.hint(hint)}` : nothing}</h1>
      ${this.#picker(P, m.langs)}
      ${m.same && !hintSame ? html`<p class="tiny">${this.t('lang.poly.sameSentence')} <b>${m.same}</b></p>` : nothing}
      <div class="lx-compare lx-cmpfn">
        <table>
          <tbody>
            ${m.rows.map(
              r =>
                html`<tr data-lang=${r.code}>
                  <th>
                    <button
                      class="btn ghost small"
                      type="button"
                      @click=${() => {
                        this.#go(`#/fn/${encodeURIComponent(m.id)}/${r.code}`);
                      }}
                    >
                      ${r.flag} ${r.label}
                    </button>
                  </th>
                  <td>
                    ${r.status ? html`<span class="lx-badge reg">${r.status}</span>` : nothing} ${mixedTpl(C, r.first)}
                    <div class="lx-cmpex">
                      ${
                        r.example
                          ? html`<div>
                              ${sentenceTpl(C, r.example.sentence)}
                              ${r.example.gloss != null ? html`<div class="tiny">${r.example.gloss}</div>` : nothing}
                            </div>`
                          : nothing
                      }
                    </div>
                  </td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
      ${m.missing && !hintMissing ? html`<p class="tiny">⏳ ${missingText}</p>` : nothing}
      ${
        m.strip
          ? html`<h2 class="lx-h2">${this.t('lang.poly.strip')}</h2>
              <p class="tiny">${this.t('lang.poly.stripHelp')}</p>
              ${stripTpl(m.strip, k => this.t(k))}`
          : nothing
      }
      ${
        m.seeAlso.length
          ? html`<h2 class="lx-h2">${this.t('lang.poly.relate')}</h2>
              <ul class="lx-list">
                ${this.fold(
                  'also',
                  m.seeAlso,
                  5,
                  (x, hide) =>
                    html`<li class=${hide ? 'lx-fhide' : nothing}>
                      ${x.fromFlag} → ${x.flag}
                      ${
                        x.fn
                          ? html`<button
                              class="btn ghost small"
                              type="button"
                              @click=${() => {
                                this.#go(`#/fn/${encodeURIComponent(x.fn ?? '')}/${x.lang}`);
                              }}
                            >
                              ${x.fnTitle}
                            </button>`
                          : nothing
                      }
                      ${mixedTpl(C, x.note)}
                    </li>`,
                )}
              </ul>
              ${this.more('also', m.seeAlso.length, 5, 'items')}`
          : nothing
      }
      <div class="row">
        <button
          class="btn primary"
          type="button"
          @click=${() => {
            this.#go('#/poly/compare_rule/' + encodeURIComponent(m.id));
          }}
        >
          ${this.t('lang.poly.drill.compare_rule')}
        </button>
      </div>
      ${tidyNewWords(P.newWords(this.t('lang.poly.newInSentences'))) ?? nothing}`;
  }

  #frame(P: PolyProdPort, C: CoursePort, m: NonNullable<ReturnType<PolyProdPort['cmpFrame']>>): TemplateResult {
    const count = this.t('lang.poly.meaningsCount', { n: m.n }),
      hint = longHint(count);
    return html`<h1>${m.meaning}${hint ? html` ${C.hint(count)}` : nothing}</h1>
      ${this.#picker(P, m.langs)}
      <div class="row">
        <button
          class="btn primary small"
          type="button"
          @click=${() => {
            this.#go('#/poly/parallel_align/' + encodeURIComponent(m.id));
          }}
        >
          ${this.t('lang.poly.drill.parallel_align')}
        </button>
        <button
          class="btn small"
          type="button"
          @click=${() => {
            this.#go('#/poly/parallel_translate/' + encodeURIComponent(m.id));
          }}
        >
          ${this.t('lang.poly.drill.parallel_translate')}
        </button>
      </div>
      ${hint ? nothing : html`<p class="tiny">${count}</p>`}
      ${m.groups.map(
        G =>
          html`<div class="lx-card lx-pgroup">
            <div class="lx-tr">${G.gloss}</div>
            ${G.rows.map(
              r =>
                html`<div class="lx-prow" data-lang=${r.code}><span class="lx-aflag">${r.flag}</span>${sentenceTpl(C, r.sentence)}</div>`,
            )}
          </div>`,
      )}
      ${tidyNewWords(P.newWords(this.t('lang.poly.newInSentences'))) ?? nothing}`;
  }
}

/** The bridges among the words of one concept, and the way to the compare lane. */
export class NoemaLangPolystrip extends PolyScreen {
  static override properties = { ...PolyScreen.properties, concept: { type: String }, folded: { type: Boolean } };
  declare concept: string;
  /** five, then More (the compare lane's page; under a word's card the list is whole) */
  declare folded: boolean;

  constructor() {
    super();
    this.concept = '';
    this.folded = false;
  }

  override render(): TemplateResult {
    const P = this.port,
      C = this.course;
    if (!P || !C) return html``;
    const rows = P.conceptBridges(this.concept).rows,
      n = this.folded ? 5 : Infinity;
    return html`<div class="lx-polystrip">
      ${
        rows.length
          ? html`<ul class="lx-list">
                ${this.fold(
                  'rows',
                  rows,
                  n,
                  (r, hide) =>
                    html`<li data-kind=${r.kind} class=${hide ? 'lx-fhide' : nothing}>
                      <span class="lx-badge ctx">${r.label}</span> ${r.from.flag} ${lemmaTpl(C, r.from.code, r.from.lemma)} ⇄ ${r.to.flag}
                      ${this.bridgeWord(C, r.to)}${r.gloss != null ? ' — ' + r.gloss : ''}
                    </li>`,
                )}
              </ul>
              ${this.folded ? this.more('rows', rows.length, 5, 'items') : nothing}`
          : nothing
      }
      <button
        class="btn ghost small"
        type="button"
        @click=${() => {
          C.go('#/cmp/c/' + encodeURIComponent(this.concept));
        }}
      >
        ⇄ ${this.t('lang.poly.inLane')}
      </button>
    </div>`;
  }
}

/** 🌐 across your languages, on a word's card: its bridges, and the words of the learner's languages linked to it. */
export class NoemaLangPolyWords extends PolyScreen {
  static override properties = { ...PolyScreen.properties, code: { type: String }, lex: { type: String } };
  declare code: string;
  declare lex: string;

  constructor() {
    super();
    this.code = '';
    this.lex = '';
  }

  override render(): TemplateResult {
    const P = this.port,
      C = this.course,
      m = P?.wordBridges(this.code, this.lex);
    if (!P || !C || !m) return html``;
    return html`<details class="lx-sec lx-bridges" open>
      <summary>🌐 ${this.t('lang.frame.across')}<span class="tiny"> ${m.n}</span></summary>
      <ul class="lx-list">
        ${m.bridges.map(
          b =>
            html`<li class=${b.kind === 'falseFriend' ? 'lx-ff' : nothing} data-kind=${b.kind} data-lang=${b.word.code}>
              <span class="lx-badge ctx">${b.label}</span> ${b.word.flag} ${this.bridgeWord(C, b.word)} — ${b.word.gloss}
              ${b.via.map(v => html`<span class="lx-badge reg">${v}</span>`)}
              ${b.note ? html`<div class="tiny">${mixedTpl(C, b.note)}</div>` : nothing}
            </li>`,
        )}
        ${m.known.map(
          x =>
            html`<li data-kind="known" data-for=${x.code} class=${x.kind === 'falseFriend' ? 'lx-ff' : nothing}>
              <span class="lx-badge ctx">${x.badge}</span> <b>${x.name}</b>
              <span class="lx-w lx-ow" lang=${x.code} dir=${x.dir}>${x.word}</span>
              <div class="tiny">${mixedTpl(C, x.note)}</div>
            </li>`,
        )}
      </ul>
    </details>`;
  }
}

/** Under a grammar point's page: its typological values in every language of the course (the strip), folded, and the
    ways to the compare lane and the drill. */
export class NoemaLangFnStrip extends PolyScreen {
  static override properties = { ...PolyScreen.properties, fn: { type: String } };
  declare fn: string;

  constructor() {
    super();
    this.fn = '';
  }

  override render(): TemplateResult {
    const P = this.port,
      C = this.course,
      m = P?.fnStrip(this.fn);
    if (!P || !C || !m) return html``;
    const fid = encodeURIComponent(this.fn);
    return html`<details class="lx-sec lx-fnstrip">
      <summary>⇄ ${this.t('lang.poly.sideBySide')} <span class="tiny">${this.t('lang.poly.features', { n: m.n })}</span></summary>
      ${m.strip ? stripTpl(m.strip, k => this.t(k)) : nothing}
      <div class="row">
        <button
          class="btn ghost small"
          type="button"
          @click=${() => {
            C.go('#/cmp/fn/' + fid);
          }}
        >
          ⇄ ${this.t('lang.poly.inLane')}
        </button>
        <button
          class="btn ghost small"
          type="button"
          @click=${() => {
            C.go('#/poly/compare_rule/' + fid);
          }}
        >
          ⚖️ ${this.t('lang.poly.drill.compare_rule')}
        </button>
      </div>
    </details>`;
  }
}

/* ---------- a run of items (the polyglot drills; the writing and reading lanes run theirs the same way) ---------- */

/** One item after the other in the stage the older runtime draws its exercises into; Next, then the result. */
export abstract class RunScreen extends PolyScreen {
  /** where the exercises are drawn: the same element on every draw */
  readonly stage: HTMLDivElement;
  protected items: readonly PolyItem[] = [];
  protected i = 0;
  protected right = 0;
  protected over = false;
  #keys = (e: KeyboardEvent): void => {
    if (!/^[1-9]$/.test(e.key) || /input|textarea/i.test(this.ownerDocument.activeElement?.tagName ?? '')) return;
    const b = [...this.stage.querySelectorAll<HTMLElement>('.lx-opts:not([data-done]) .lx-opt')][Number(e.key) - 1];
    b?.click();
  };

  constructor() {
    super();
    this.stage = document.createElement('div');
    this.stage.className = 'lx-stage';
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.ownerDocument.addEventListener('keydown', this.#keys);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.ownerDocument.removeEventListener('keydown', this.#keys);
    this.port?.current(null, false);
  }

  /** the item is answered: it is recorded */
  protected abstract record(it: PolyItem, ok: boolean): void;
  /** what is above the exercise (the flags of its languages) */
  protected abstract which(it: PolyItem): TemplateResult;
  /** the end */
  protected abstract result(): TemplateResult;
  /** UI.current: the item, or { kind: 'item', it } */
  protected wrapCurrent = false;

  protected start(items: readonly PolyItem[]): void {
    this.port?.clearNew();
    this.items = items;
    this.i = 0;
    this.right = 0;
    this.over = false;
    this.next();
  }

  protected next(): void {
    const P = this.port;
    if (!P) return;
    this.stage.replaceChildren();
    if (this.i >= this.items.length) {
      this.over = true;
      P.current(null, false);
      P.save(true);
      this.requestUpdate();
      return;
    }
    const it = this.items[this.i++];
    if (!it) return;
    P.current(it, this.wrapCurrent);
    const which = document.createElement('div');
    which.className = 'tiny lx-which';
    render(this.which(it), which);
    this.stage.append(which);
    const ex = this.ownerDocument.createElement('noema-lang-ex');
    if (!(ex instanceof NoemaLangEx)) throw new Error('noema-lang-ex is not defined (defineArea5)');
    ex.port = P.exercises;
    ex.model = P.exercises.exercise({ kind: 'item', it });
    ex.data = this.dataOf?.(it) ?? {};
    ex.addEventListener('lang-ex-done', (e: Event) => {
      const ok = (e as CustomEvent<ExDone>).detail.ok;
      if (ok) this.right++;
      this.record(it, ok);
      const b = document.createElement('button');
      b.className = 'btn primary lx-next';
      b.type = 'button';
      b.textContent = this.t('lang.drill.next') + ' ' + (this.uiDir === 'rtl' ? '←' : '→');
      b.addEventListener('click', () => {
        this.next();
      });
      const row = document.createElement('div');
      row.className = 'row lx-nextrow';
      row.append(b);
      this.stage.append(row);
      setTimeout(() => {
        b.focus();
      }, 30);
    });
    this.stage.append(ex);
    this.requestUpdate();
  }

  /** marks on the exercise's box besides its kind and language (the polyglot drills: its type) */
  protected dataOf: ((it: PolyItem) => Record<string, string>) | null = null;

  protected bar(title: string, back: () => void): TemplateResult {
    const pct = this.over ? 100 : Math.round(((this.i - 1 < 0 ? 0 : this.i - 1) / Math.max(1, this.items.length)) * 100);
    return html`<div class="row">
      <button class="btn ghost small" type="button" @click=${back}>✕ ${this.t('lang.sess.stop')}</button>
      <b class="tiny">${title}</b>
      <div class="lx-progress"><i style=${'width:' + String(pct) + '%'}></i></div>
    </div>`;
  }
}

export class NoemaLangPolyRun extends RunScreen {
  static override properties = { ...RunScreen.properties, type: { type: String }, arg: { type: String } };
  declare type: string;
  declare arg: string;
  #m: PolyDrill | null = null;

  constructor() {
    super();
    this.type = '';
    this.arg = '';
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('port') || ch.has('type') || ch.has('arg')) this.#fresh();
  }

  #fresh(): void {
    this.#m = this.port?.polyDrill(this.type, this.arg || null) ?? null;
    if (this.#m && !this.#m.empty) this.start(this.#m.items);
  }

  protected record(it: PolyItem, ok: boolean): void {
    this.port?.polyRecord(it, ok);
  }

  protected which(it: PolyItem): TemplateResult {
    return html`${this.port?.itemFlags(it) ?? ''}`;
  }

  protected override dataOf = (it: PolyItem): Record<string, string> => ({ type: it.type });

  protected result(): TemplateResult {
    const m = this.#m,
      P = this.port;
    if (!m || !P) return html``;
    return html`<div class="lx-result lx-polydone">
      <h2>${this.t('lang.deep.score', { right: this.right, n: m.items.length })}</h2>
      ${tidyNewWords(P.newWords()) ?? nothing}
      <div class="row">
        <button
          class="btn primary"
          type="button"
          @click=${() => {
            this.#fresh();
            this.requestUpdate();
          }}
        >
          ↻ ${this.t('lang.drill.again')}
        </button>
        <button
          class="btn"
          type="button"
          @click=${() => {
            this.course?.go(m.back);
          }}
        >
          ${this.t('lang.card.back')}
        </button>
      </div>
    </div>`;
  }

  override render(): TemplateResult {
    const m = this.#m,
      P = this.port;
    if (!m || !P) return html``;
    if (m.empty)
      return html`<h1>${m.label.replace(/^\S+\s/, '')}</h1>
        <p class="lx-note lx-polyempty">${this.t(m.empty)}</p>`;
    return html`<div class="lx-session lx-polyrun">
      ${this.bar(m.title, () => {
        P.save(true);
        this.course?.go(m.back);
      })}
      ${this.over ? html`<div class="lx-stage">${this.result()}</div>` : this.stage}
    </div>`;
  }
}
