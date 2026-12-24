/**
 * 🏋️ Vocabulary depth (docs/LANGUAGES.md §6.2 "Deepening", §7.5): the item widgets and the pages that run them. Every
 * answer is a review of its word (langcore deepRecord: the R or P track; a sorting item reviews every word on it).
 *
 *   <noema-lang-deep-item .words .port .item=${it} .done=${(ok, perLex) => …}>   one item, the element is its .lx-ex box:
 *      vpick (one question, several answers; keys 1–9 through the runner), vsort (tap a card, then its group), vorder (tap
 *      the words in order), vsteps (questions about one word, one after the other). The daily session runs it too
 *      (the widgets of its item types, src/adapters/lang-legacy/parts.ts registerDeepWidgets).
 *   <noema-lang-deep .words .port kind="word" code="de" target="de:Haus">   #/deep/<lang>/<lex>: practise this word
 *   <noema-lang-deep .words .port kind="node" code="de" target="fd.06">     #/deepen/<node>/<lang>: a node's words met
 */
import { html, nothing, type TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { CoursePort } from '../../../ports/lang-screens/course.ts';
import type { DeepCard, DeepItem, DeepOption, DeepPage, DeepSentence, DeepSet, DeepView } from '../../../ports/lang-screens/words.ts';
import { WordsElement } from './lang-card.ts';
import { rail } from './lang-drills.ts';
import { plain, rich } from './lang-notes.ts';

const word = (P: CoursePort, code: string, text: string, lex = '', sub = false): TemplateResult =>
  html`<noema-lang-word .port=${P} code=${code} text=${text} lex=${lex} .sub=${sub}></noema-lang-word>`;

/** What the item's runner learns of an answer: right or not, and for a sorting item each word's own result. */
export type DeepDone = (ok: boolean, perLex?: Readonly<Record<string, boolean>>) => void;

export class NoemaLangDeepItem extends WordsElement {
  static override properties = { ...WordsElement.properties, item: { attribute: false }, done: { attribute: false } };
  declare item: DeepItem | null;
  declare done: DeepDone | null;
  #v: DeepView | null = null;
  #over: boolean | null = null; // the result once answered
  // vpick, vsteps: the option picked per question
  #picks: number[] = [];
  // vsort
  #picked: string | null = null;
  #placed = new Map<string, string>();
  #perLex: Record<string, boolean> = {};
  #wrong = 0;
  #status = '';
  #shake: string | null = null;
  // vorder
  #built: number[] = [];

  constructor() {
    super();
    this.item = null;
    this.done = null;
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if ((ch.has('item') || ch.has('words')) && this.item && this.words) {
      const v = this.words.deepView(this.item);
      this.#v = v;
      this.#over = null;
      this.#picks = [];
      this.#picked = null;
      this.#placed.clear();
      this.#perLex = {};
      this.#wrong = 0;
      this.#status = '';
      this.#built = [];
      this.classList.add('lx-ex', 'lx-deep', `lx-${v.item.type}`);
      this.dataset['kind'] ??= v.item.kind; // the session runner marks its items kind=deep (50_session.js)
      this.dataset['type'] = v.item.type;
      if (v.unknown.length)
        this.words.noteNew(
          v.code,
          v.unknown.map(u => u.lex),
        );
    }
  }

  #end(ok: boolean, perLex?: Record<string, boolean>): void {
    this.#over = ok;
    this.requestUpdate();
    this.done?.(ok, perLex);
  }

  #sentence(P: CoursePort, s: DeepSentence, fill: string | null, interactive: boolean): TemplateResult {
    return html`<span class="lx-sent lx-deepsent" lang=${s.lang} dir=${s.dir}
      >${s.tokens.map(k => {
        const sp = k.space ? ' ' : '';
        switch (k.kind) {
          case 'gap':
            return html`${sp}<span class="lx-gapw"
                >${k.pre}<span class=${'lx-gap' + (fill ? ' filled' : '')} aria-label=${fill ? nothing : this.t('lang.deep.gap')}
                  >${fill ?? '＿＿＿'}</span
                >${k.post}</span
              >`;
          case 'punct':
            return html`${sp}${k.shown}`;
          case 'target':
            return html`${sp}<mark class="lx-target">${k.shown}</mark>`;
          case 'word': {
            const title = (k.fresh ? '🆕 ' : '') + (k.gloss ?? '');
            if (!interactive) return html`${sp}<span class=${'lx-w' + (k.fresh ? ' lx-new' : '')} title=${title}>${k.shown}</span>`;
            const open = (e: Event): void => {
              e.stopPropagation();
              P.openWord(s.lang, k.lex ?? '');
            };
            return html`${sp}<span
                class=${'lx-w lx-tok' + (k.fresh ? ' lx-new' : '')}
                tabindex="0"
                role="button"
                title=${title}
                @click=${open}
                @keydown=${(e: KeyboardEvent) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    open(e);
                  }
                }}
                >${k.shown}</span
              >`;
          }
          default:
            return html`${sp}<span
                class=${k.kind === 'out' ? 'lx-out' : ''}
                title=${k.kind === 'out' ? this.t('lang.deep.outOfCourse') : nothing}
                >${k.shown}</span
              >`;
        }
      })}</span
    >`;
  }

  #prompt(P: CoursePort, v: DeepView, filled: boolean): TemplateResult {
    const p = v.prompt;
    if (p.kind === 'word') return html`<div class="lx-prompt">${word(P, v.code, p.word, p.lex, true)}</div>`;
    if (p.kind === 'sentence')
      return html`<div class="lx-prompt lx-deepq">${this.#sentence(P, p.sentence, filled ? v.fill : null, true)}</div>`;
    return html`<div class="lx-prompt lx-meaning lx-deeptext">${rich(P, p.text)}</div>`;
  }

  #newWords(P: CoursePort, v: DeepView): TemplateResult | typeof nothing {
    if (!v.unknown.length) return nothing;
    return html`<div class="tiny lx-newwords">
      🆕
      ${v.unknown.map(
        (u, i) =>
          html`${i ? ' · ' : ''}<button
              class="btn ghost small"
              type="button"
              @click=${() => {
                P.openWord(v.code, u.lex);
              }}
            >
              ${word(P, v.code, u.lemma)}</button
            >${' = ' + u.gloss}`,
      )}
    </div>`;
  }

  #feedback(P: CoursePort, v: DeepView, ok: boolean): TemplateResult {
    return html`<div class=${'lx-fb ' + (ok ? 'ok' : 'bad')}>${ok ? '✅ ' : '❌ '}${rich(P, v.why)}</div>`;
  }

  #opt(P: CoursePort, v: DeepView, o: DeepOption): TemplateResult {
    return o.lang ? word(P, o.lang, o.value) : html`<span class="lx-optx">${rich(P, o.text)}</span>`;
  }

  /** a list of options: once picked, the pick right or wrong and the right one marked */
  #options(
    P: CoursePort,
    v: DeepView,
    opts: readonly DeepOption[],
    answer: string,
    pick: number | undefined,
    onPick: (i: number) => void,
  ): TemplateResult {
    return html`<div class="lx-opts" data-done=${pick == null ? nothing : '1'}>
      ${opts.map((o, i) => {
        const ok = o.value === answer,
          cls = pick == null ? '' : i === pick ? (ok ? ' right' : ' wrong') : ok && opts[pick]?.value !== answer ? ' right' : '';
        return html`<button
          class=${'lx-opt' + cls}
          type="button"
          data-k=${i + 1}
          @click=${() => {
            if (pick == null) onPick(i);
          }}
        >
          <span class="lx-k">${i + 1}</span>${this.#opt(P, v, o)}
        </button>`;
      })}
    </div>`;
  }

  #vpick(P: CoursePort, v: DeepView): TemplateResult {
    const pick = this.#picks[0],
      answered = pick != null;
    return html`<div class="lx-q">${rich(P, v.ask)}</div>
      ${this.#prompt(P, v, answered)} ${v.tr ? html`<div class="lx-tr">${v.tr}</div>` : nothing}
      ${v.hint ? html`<div class="lx-chips"><span class="lx-badge reg">🎭 ${v.hint}</span></div>` : nothing}
      ${v.lit ? html`<div class="tiny">${this.t('lang.deep.literally', { lit: v.lit })}</div>` : nothing} ${this.#newWords(P, v)}
      ${this.#options(P, v, v.options, v.answer, pick, i => {
        this.#picks = [i];
        this.#end(v.options[i]?.value === v.answer);
      })}
      ${answered ? this.#feedback(P, v, v.options[pick]?.value === v.answer) : nothing}
      ${v.trAfter ? html`<div class="lx-tr lx-trafter" ?hidden=${!answered}>${v.trAfter}</div>` : nothing}`;
  }

  #cardLabel(P: CoursePort, v: DeepView, c: DeepCard): TemplateResult {
    return c.sentence
      ? html`<span
          >${this.#sentence(P, c.sentence, null, false)}${c.tr ? html`<span class="tiny lx-cardtr"> — ${c.tr}</span>` : nothing}${
            c.hint ? html`<span class="tiny lx-cardtr"> (${c.hint})</span>` : nothing
          }</span
        >`
      : html`<span
          >${word(P, c.word?.lang ?? v.code, c.word?.text ?? '')}${c.note ? html`<span class="tiny"> ${c.note}</span>` : nothing}</span
        >`;
  }

  #drop(v: DeepView, bucket: string): void {
    if (this.#over != null) return;
    const card = v.cards.find(c => c.id === this.#picked);
    if (!card) {
      this.#status = this.t('lang.deep.tapFirst');
      this.requestUpdate();
      return;
    }
    if (card.bucket === bucket) {
      if (!(card.lex in this.#perLex)) this.#perLex[card.lex] = true;
      this.#placed.set(card.id, bucket);
      this.#picked = null;
      const left = v.cards.length - this.#placed.size;
      this.#status = left ? this.t('lang.sort.left', { n: left }) : '';
      if (!left) this.#end(!this.#wrong, { ...this.#perLex });
    } else {
      this.#perLex[card.lex] = false;
      this.#wrong++;
      this.#shake = bucket;
      setTimeout(() => {
        this.#shake = null;
        this.requestUpdate();
      }, 400);
      this.#status = this.t('lang.deep.notThis');
    }
    this.requestUpdate();
  }

  #vsort(P: CoursePort, v: DeepView): TemplateResult {
    return html`<div class="lx-q">${rich(P, v.ask)}</div>
      ${this.#newWords(P, v)}
      <div class="lx-sortchips">
        ${v.cards
          .filter(c => !this.#placed.has(c.id))
          .map(
            c =>
              html`<button
                class=${'btn lx-sortchip' + (c.sentence ? ' lx-sortsent' : '') + (this.#picked === c.id ? ' on' : '')}
                type="button"
                data-id=${c.id}
                data-bucket=${c.bucket}
                @click=${() => {
                  this.#picked = c.id;
                  this.#status = this.t('lang.deep.nowGroup');
                  this.requestUpdate();
                }}
              >
                ${this.#cardLabel(P, v, c)}
              </button>`,
          )}
      </div>
      <div class="tiny lx-sortstatus">${this.#status}</div>
      <div class="lx-sortbins">
        ${v.buckets.map(
          b =>
            html`<div
              class=${'lx-sortbin' + (this.#shake === b.id ? ' lx-shake' : '')}
              data-group=${b.id}
              role="button"
              tabindex="0"
              @click=${() => {
                this.#drop(v, b.id);
              }}
              @keydown=${(e: KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  this.#drop(v, b.id);
                }
              }}
            >
              <div class="lx-sorthead">${b.lang ? word(P, b.lang, b.label) : b.label}</div>
              <div class="lx-sortlist">
                ${v.cards.filter(c => this.#placed.get(c.id) === b.id).map(c => html`<div class="lx-sortin">${this.#cardLabel(P, v, c)}</div>`)}
              </div>
            </div>`,
        )}
      </div>
      ${this.#over != null ? this.#feedback(P, v, this.#over) : nothing}`;
  }

  #vorder(P: CoursePort, v: DeepView): TemplateResult {
    const over = this.#over;
    return html`<div class="lx-q">${rich(P, v.ask)}</div>
      <ol class=${'lx-orderlist' + (over == null ? '' : over ? ' right' : ' wrong')}>
        ${this.#built.map(i => {
          const c = v.cards.find(x => x.i === i);
          return html`<li>${c ? word(P, c.word?.lang ?? v.code, c.word?.text ?? '') : nothing}</li>`;
        })}
      </ol>
      <div class="lx-tiles">
        ${v.cards.map(
          c =>
            html`<button
              class="lx-tile1"
              type="button"
              data-i=${c.i}
              ?disabled=${this.#built.includes(c.i)}
              @click=${() => {
                if (over != null || this.#built.includes(c.i)) return;
                this.#built = [...this.#built, c.i];
                if (this.#built.length === v.cards.length) this.#end(this.#built.every((x, j) => x === j));
                this.requestUpdate();
              }}
            >
              ${word(P, c.word?.lang ?? v.code, c.word?.text ?? '')}${c.note ? html`<span class="tiny"> ${c.note}</span>` : nothing}
            </button>`,
        )}
      </div>
      <div class="row">
        <button
          class="btn small ghost"
          type="button"
          @click=${() => {
            if (over != null || !this.#built.length) return;
            this.#built = this.#built.slice(0, -1);
            this.requestUpdate();
          }}
        >
          ⌫
        </button>
      </div>
      ${over != null ? this.#feedback(P, v, over) : nothing}`;
  }

  #vsteps(P: CoursePort, v: DeepView): TemplateResult {
    const shown = v.steps.slice(0, this.#picks.length + 1);
    return html`${this.#prompt(P, v, false)}
    ${shown.map(
      (s, i) =>
        html`<div class="lx-q">${rich(P, s.ask)}</div>
          ${this.#options(P, v, s.options, s.answer, this.#picks[i], j => {
            this.#picks = [...this.#picks, j];
            if (this.#picks.length === v.steps.length)
              this.#end(v.steps.every((x, k) => x.options[this.#picks[k] ?? -1]?.value === x.answer));
            else this.requestUpdate();
          })}`,
    )}
    ${this.#over != null ? this.#feedback(P, v, this.#over) : nothing}`;
  }

  override render(): TemplateResult {
    const P = this.port,
      v = this.#v;
    if (!P || !v) return html``;
    switch (v.item.type) {
      case 'vpick':
        return this.#vpick(P, v);
      case 'vsort':
        return this.#vsort(P, v);
      case 'vorder':
        return this.#vorder(P, v);
      case 'vsteps':
        return this.#vsteps(P, v);
    }
  }
}

/** A page of depth items: its head, then a set of items run one by one; at the end the score by kind and Again. */
export class NoemaLangDeep extends WordsElement {
  static override properties = { ...WordsElement.properties, kind: { type: String }, target: { type: String } };
  declare kind: 'word' | 'node';
  declare target: string;
  #page: DeepPage | null = null;
  #set: DeepSet | null = null;
  #i = 0;
  #right = 0;
  #answered = false;
  #byKind = new Map<string, { label: string; c: number; n: number }>();
  #end: Node | null = null;
  #wait: ReturnType<typeof setInterval> | null = null;

  constructor() {
    super();
    this.kind = 'word';
    this.target = '';
  }

  #keys = (e: KeyboardEvent): void => {
    const tag = (globalThis.document.activeElement?.tagName ?? '').toLowerCase();
    if (!/^[1-9]$/.test(e.key) || ['input', 'select', 'textarea'].includes(tag)) return;
    const b = [...this.querySelectorAll<HTMLButtonElement>('.lx-stage .lx-opts:not([data-done]) .lx-opt')][Number(e.key) - 1];
    b?.click();
  };

  override connectedCallback(): void {
    super.connectedCallback();
    globalThis.document.addEventListener('keydown', this.#keys);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    globalThis.document.removeEventListener('keydown', this.#keys);
    if (this.#wait) clearInterval(this.#wait);
    this.#wait = null;
    this.words?.deepCurrent(null);
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('words') || ch.has('kind') || ch.has('code') || ch.has('target')) this.#load();
  }

  #load(): void {
    const W = this.words;
    if (!W) return;
    this.#page = this.kind === 'node' ? W.deepNode(this.target, this.code || null) : W.deepWord(this.code, this.target);
    this.#set = null;
    if (this.#page?.loading) {
      // the word profiles arrive after the course opens: wait for them (ten seconds at most), then draw
      const code = this.#page.code;
      let n = 0;
      if (this.#wait) clearInterval(this.#wait);
      this.#wait = setInterval(() => {
        if (W.profilesReady(code) || ++n > 50) {
          if (this.#wait) clearInterval(this.#wait);
          this.#wait = null;
          this.#load();
          this.requestUpdate();
        }
      }, 200);
      return;
    }
    if (this.#page && !this.#page.empty) this.#run();
  }

  #run(): void {
    const W = this.words,
      p = this.#page;
    if (!W || !p) return;
    W.deepStart();
    this.#set = W.deepSet(p);
    this.#i = 0;
    this.#right = 0;
    this.#answered = false;
    this.#byKind.clear();
    this.#end = null;
    W.deepCurrent(this.#set.items[0] ?? null);
  }

  #next(): void {
    const W = this.words,
      s = this.#set;
    if (!W || !s) return;
    this.#i++;
    this.#answered = false;
    const it = s.items[this.#i];
    W.deepCurrent(it ?? null);
    if (!it) {
      W.saveNow();
      this.#end = W.deepEnd();
    }
    this.requestUpdate();
  }

  #answer(it: DeepItem, label: string, ok: boolean, perLex?: Readonly<Record<string, boolean>>): void {
    this.words?.deepRecord(it, ok, perLex);
    if (ok) this.#right++;
    const t = this.#byKind.get(it.kind) ?? { label, c: 0, n: 0 };
    t.n++;
    if (ok) t.c++;
    this.#byKind.set(it.kind, t);
    this.#answered = true;
    this.requestUpdate();
    void this.updateComplete.then(() => {
      setTimeout(() => this.querySelector<HTMLElement>('.lx-stage .lx-next')?.focus(), 30);
    });
  }

  #stage(P: CoursePort, s: DeepSet): TemplateResult {
    const W = this.words,
      n = s.items.length,
      it = s.items[this.#i];
    const bar = html`<div class="lx-progress"><i style=${`width:${String(Math.round((Math.min(this.#i, n) / n) * 100))}%`}></i></div>`;
    if (!W) return html``;
    if (!it)
      return html`${bar}
        <div class="lx-stage lx-deeprun">
          <div class="lx-result lx-deepdone">
            <h2>${plain(this.t('lang.deep.score', { right: this.#right, n }))}</h2>
            <ul class="lx-list">
              ${[...this.#byKind.values()].map(r => html`<li>${r.label}: ${this.i18n.format.number(r.c)} / ${this.i18n.format.number(r.n)}</li>`)}
            </ul>
            <p class="tiny">${this.t('lang.deep.eachReview')}</p>
            ${this.#end ?? nothing}
            <div class="row">
              <button
                class="btn primary"
                type="button"
                @click=${() => {
                  this.#run();
                  this.requestUpdate();
                }}
              >
                ↻ ${this.t('lang.drill.again')}
              </button>
              <button
                class="btn"
                type="button"
                @click=${() => {
                  W.backOr('#/');
                }}
              >
                ${this.uiDir === 'rtl' ? '→' : '←'} ${this.t('lang.card.back')}
              </button>
            </div>
          </div>
        </div>`;
    const v = W.deepView(it);
    return html`${bar}
      <div class="lx-stage lx-deeprun">
        <div class="tiny lx-which">${v.flag} ${v.label}</div>
        ${repeat(
          [this.#i],
          i => i,
          () =>
            html`<noema-lang-deep-item
              .words=${W}
              .port=${P}
              .item=${it}
              data-lang=${it.lang}
              data-lex=${it.lex}
              .done=${(ok: boolean, perLex?: Readonly<Record<string, boolean>>) => {
                this.#answer(it, v.label, ok, perLex);
              }}
            ></noema-lang-deep-item>`,
        )}
        ${
          this.#answered
            ? html`<div class="row lx-nextrow">
                <button
                  class="btn primary lx-next"
                  type="button"
                  @click=${() => {
                    this.#next();
                  }}
                >
                  ${this.#i + 1 < n ? `${this.t('lang.drill.next')} ${this.uiDir === 'rtl' ? '←' : '→'}` : this.t('lang.deep.finish')}
                </button>
              </div>`
            : nothing
        }
      </div>`;
  }

  override render(): TemplateResult {
    const P = this.port,
      p = this.#page;
    if (!P || !p) return html``;
    const sub = (s: string): TemplateResult => html`<span class="tiny"> · ${s} · ${p.lang.flag} ${p.lang.label}</span>`;
    const head =
      'lex' in p.title
        ? html`<h1>${word(P, p.code, p.title.word, p.title.lex, true)}${sub(p.title.gloss)}</h1>`
        : html`<h1>${this.t('lang.view.deepen')}${sub(p.title.node)}</h1>
            ${rail(p.rail, x => {
              P.setLang(x);
            })}`;
    if (p.loading)
      return html`${head}
        <p class="lx-note lx-wait">${this.t('lang.deep.loading')}</p>`;
    if (p.empty)
      return html`${head}
        <p class="lx-note">${p.empty}</p>`;
    const s = this.#set;
    return html`${head}
      ${p.types.length ? html`<div class="lx-chips lx-deeptypes">${p.types.map(t => html`<span class="lx-badge ctx" data-type=${t.type}>${t.label}</span>`)}</div>` : nothing}
      <div class="lx-deephold">
        ${
          s?.mixed
            ? html`<p class="tiny">
                ${this.t('lang.deep.mixedSet', { n: s.mixed.n })} ${s.mixed.kinds.map(k => html`<span class="lx-badge ctx">${k}</span>`)}
              </p>`
            : nothing
        }
        ${s?.empty ? html`<p class="lx-note">${s.empty}</p>` : s && s.items.length ? this.#stage(P, s) : nothing}
      </div>`;
  }
}
