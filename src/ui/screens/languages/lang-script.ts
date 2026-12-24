/**
 * 🔤 The script lane of a language (docs/LANGUAGES.md §5.5, §6.1, §8, P4), as the frame shows it:
 *
 *   <noema-lang-script .port=${scriptPort} code="ar"></noema-lang-script>            #/script/<code>
 *      the stage meter (letters or characters known, 🆕 the next letters), the drills (Mixed, the others under Practice ▾),
 *      the groups of letters / the characters of the near lessons as tiles; a tile opens its card (its forms, sound, name,
 *      the words of the course that hold it, ✍️ trace it). A language in the Latin script: how it is written, spelling.
 *   <noema-lang-script-run .port=${scriptPort} code="ar" type="vowelize"></noema-lang-script-run>
 *      a drill: up to 10 items of one type, mixed, or 'learn' (each new letter's card, then a question each)
 *   <noema-lang-glyph-intro .port=${scriptPort} code="he" glyph="ש"></noema-lang-glyph-intro>
 *      a new letter: its shapes, sound, name and a word with it; "Got it" meets it (lang-ex-done { ok: true })
 *   <noema-lang-mark-levels .port=${scriptPort}></noema-lang-mark-levels>
 *      ⚙️ the vowel marks per language: full · fading (fewer as a word becomes known) · none
 */
import { html, nothing, type TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { NoemaScreen } from '../screen.ts';
import { rail } from './lang-drills.ts';
import type { ExDone } from './lang-script-ex.ts';
import type { GlyphCard, MarkLevelsPort, ScriptLane, ScriptPort, ScriptStep } from '../../../ports/lang-screens/script.ts';

/** A sign the frame shows (◌َ) or drops (a pictograph: the frame's calm style). */
const PICTO = /\p{Extended_Pictographic}/u;
const plainSign = (s: string): string => (PICTO.test(s) ? '' : s + ' ');

/** 🔤 the lane. */
export class NoemaLangScript extends NoemaScreen {
  static override properties = { port: { attribute: false }, code: { type: String } };
  declare port: ScriptPort | null;
  declare code: string;
  #m: ScriptLane | null = null;
  #card: GlyphCard | null = null;

  constructor() {
    super();
    this.port = null;
    this.code = '';
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('port') || ch.has('code')) this.#m = this.port?.lane(this.code) ?? null;
  }

  /** Starts a drill: it takes the course's page (as the older run did). */
  #run(type: string | null, only: string | null = null): void {
    const P = this.port,
      m = this.#m;
    if (!P || !m) return;
    const run = document.createElement('noema-lang-script-run');
    run.port = P;
    run.code = m.lang.code;
    run.type = type;
    run.only = only;
    (this.closest('.lx-main') ?? this.parentElement ?? this).replaceChildren(run);
  }

  #title(m: ScriptLane): string {
    return this.t(
      m.about === 'chars' ? 'lang.script.characters' : m.about === 'letters' ? 'lang.script.letters' : 'lang.script.drill.spell',
    );
  }

  #drills(m: ScriptLane, primary: boolean): TemplateResult {
    const P = this.port;
    const btn = (d: { type: string; sign: string; label: string; icon: string }): TemplateResult =>
      html`<button
        class="btn small"
        data-type=${d.type}
        data-icon=${d.icon}
        @click=${() => {
          this.#run(d.type);
        }}
      >
        ${plainSign(d.sign)}${d.label}
      </button>`;
    if (m.drills.length < 2) return html`<div class="row lx-drills lx-scriptdrills">${m.drills.map(btn)}</div>`;
    // the frame's calm style: Mixed, the others under Practice ▾
    const items = m.drills.map(d => ({
      label: plainSign(d.sign) + d.label,
      icon: d.icon,
      cls: 'lx-drill-' + d.type,
      run: () => {
        this.#run(d.type);
      },
    }));
    return html`<div class="row lx-drills lx-scriptdrills lx-frow">
      <button
        class=${'btn small' + (primary ? ' primary' : '')}
        data-type="mix"
        data-icon="gym"
        @click=${() => {
          this.#run(null);
        }}
      >
        ${this.t('lang.script.mixed')}
      </button>
      ${P?.practice(items, this.t('lang.frame.practice')) ?? nothing}
    </div>`;
  }

  #cardView(c: GlyphCard): TemplateResult {
    const P = this.port,
      close = (): void => {
        this.#card = null;
        this.requestUpdate();
      };
    const glyph = html`<span class="lx-w lx-glyph" lang=${c.lang} dir=${c.kind === 'chars' ? nothing : c.dir}>${c.shown}</span>`;
    return html`<div
      class="lx-pop"
      role="dialog"
      aria-label=${c.title}
      @click=${(e: Event) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div class="lx-popbox lx-glyphcard" data-glyph=${c.key}>
        <div class="row">
          <b>${c.title}</b><span class=${'lx-badge st s-' + c.state}>${c.stateLabel}</span><span class="spacer"></span
          ><button class="btn ghost small" @click=${close}>✕</button>
        </div>
        <div class="lx-prompt">${glyph}</div>
        <dl class="lx-parts">
          ${c.facts.map(
            f =>
              html`<dt>${f.label}</dt>
                <dd>${c.kind === 'chars' ? (P?.inline('zh', f.value) ?? f.value) : f.value}</dd>`,
          )}
        </dl>
        ${
          c.forms.length
            ? html`<dl class="lx-parts lx-forms">
                ${c.forms.map(
                  ([p, f]) =>
                    html`<dt>${p}</dt>
                      <dd><span class="lx-w lx-glyph" lang=${c.lang} dir=${c.dir}>${f}</span></dd>`,
                )}
              </dl>`
            : nothing
        }
        ${
          c.words.length
            ? html`<div class="lx-sec">
                <b>${this.t('lang.script.inWords')}</b>
                <ul class="lx-list">
                  ${c.words.map(
                    w =>
                      html`<li>
                        <noema-lang-word .port=${P} code=${c.lang} text=${w.lemma} lex=${w.lex}></noema-lang-word> — ${w.gloss}
                      </li>`,
                  )}
                </ul>
              </div>`
            : nothing
        }
        ${
          c.trace
            ? html`<button
                class="btn small"
                @click=${() => {
                  close();
                  this.#run('trace', c.key);
                }}
              >
                ${this.t('lang.script.traceIt')}
              </button>`
            : nothing
        }
      </div>
    </div>`;
  }

  override render(): TemplateResult {
    const P = this.port,
      m = this.#m;
    if (!P || !m) return html``;
    const head = html`<h1>${this.#title(m)} — ${m.lang.flag} ${m.lang.label}</h1>
      ${rail(m.rail, x => {
        P.go('#/script/' + x);
      })}`;
    const st = m.stage;
    if (!st)
      return html`${head}
        <p class="lx-note">${m.explanation}</p>
        ${this.#drills(m, true)}`;
    const chars = m.about === 'chars';
    return html`${head}
      <div class="lx-card lx-stagemeter" data-stage=${st.n}>
        <div class="row">
          <b>${this.t('lang.script.stage', { n: st.n, of: st.of })}</b
          ><span class="tiny"
            >${this.t(chars ? 'lang.script.knownChars' : 'lang.script.knownLetters', { known: st.known, total: st.total, met: st.met })}</span
          >${st.complete ? html`<span class="lx-badge st s-known_p">✅ ${this.t('lang.script.complete')}</span>` : nothing}
        </div>
        <div class="lx-progress" role="progressbar" aria-valuenow=${st.pct} aria-valuemin="0" aria-valuemax="100">
          <i style=${'width:' + String(st.pct) + '%'}></i>
        </div>
        <p class="tiny">${this.t(chars ? 'lang.script.charsHelp' : st.complete ? 'lang.script.lettersDone' : 'lang.script.lettersHelp')}</p>
        ${
          st.fresh
            ? html`<button
                class="btn primary lx-learnletters"
                @click=${() => {
                  this.#run('learn');
                }}
              >
                ${this.t('lang.script.learnNext', { n: st.fresh })}
              </button>`
            : nothing
        }
      </div>
      ${this.#drills(m, !st.fresh)}
      ${m.groups.map(
        g =>
          html`<details class="lx-sec lx-glyphgroup" ?open=${g.open} data-group=${g.id}>
            <summary>${g.title}</summary>
            <div class=${'lx-glyphs' + (g.later ? ' lx-later' : '')}>
              ${g.tiles.map(
                t =>
                  html`<button
                    class=${'lx-gtile s-' + t.state}
                    data-glyph=${t.key}
                    title=${t.title}
                    @click=${() => {
                      this.#card = P.card(m.lang.code, t.key);
                      this.requestUpdate();
                    }}
                  >
                    <span class="lx-w lx-glyph" lang=${m.lang.code} dir=${m.dir}>${t.shown}</span
                    ><span class="lx-gname"
                      >${chars ? html`<span class="lx-latin" lang="zh-Latn-pinyin">${t.reading}</span>` : t.reading}</span
                    ><span class="lx-gsub tiny">${t.sub}</span>
                  </button>`,
              )}
            </div>
          </details>`,
      )}
      ${this.#card ? this.#cardView(this.#card) : nothing}`;
  }
}

/** A drill of the lane, one item after the other; the answers are recorded as they come. */
export class NoemaLangScriptRun extends NoemaScreen {
  static override properties = {
    port: { attribute: false },
    code: { type: String },
    type: { attribute: false },
    only: { attribute: false },
  };
  declare port: ScriptPort | null;
  declare code: string;
  /** a drill type, 'learn' (the next letters), or null (mixed) */
  declare type: string | null;
  /** one letter or character only (✍️ trace it) */
  declare only: string | null;
  #queue: ScriptStep[] = [];
  #total = 0;
  #i = 0;
  #step: ScriptStep | null = null;
  #answered = false;
  #stats = { right: 0, wrong: 0 };
  #ended = false;
  #keys = (e: KeyboardEvent): void => {
    if (!/^[1-9]$/.test(e.key) || /input|textarea/i.test(document.activeElement?.tagName ?? '')) return;
    this.querySelectorAll<HTMLElement>('.lx-stage .lx-opts:not([data-done]) .lx-opt')[+e.key - 1]?.click();
  };

  constructor() {
    super();
    this.port = null;
    this.code = '';
    this.type = null;
    this.only = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
    document.addEventListener('keydown', this.#keys);
    if (!this.#total && !this.#ended) this.#start();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener('keydown', this.#keys);
    this.port?.current(null);
  }

  #start(): void {
    this.#queue = this.port?.drill(this.code, this.type, this.only) ?? [];
    this.#total = this.#queue.length;
    this.#i = 0;
    this.#stats = { right: 0, wrong: 0 };
    this.#ended = false;
    this.#next();
  }

  #next(): void {
    const a = this.#queue.shift() ?? null;
    this.#answered = false;
    this.#step = a;
    if (!a) {
      this.#ended = true;
      this.port?.current(null);
      this.port?.save(true);
    } else {
      this.#i++;
      this.port?.current({ kind: 'script', lang: this.code, ...(a.item ? { it: a.item } : {}), ...(a.intro ? { intro: a.intro } : {}) });
    }
    this.requestUpdate();
  }

  #done(ok: boolean): void {
    if (this.#step?.intro) {
      this.#next();
      return;
    }
    if (ok) this.#stats.right++;
    else this.#stats.wrong++;
    this.#answered = true;
    this.requestUpdate();
    void this.updateComplete.then(() =>
      setTimeout(() => {
        this.querySelector<HTMLElement>('.lx-stage .lx-next')?.focus();
      }, 30),
    );
  }

  #title(): string {
    if (!this.type) return '▶ ' + this.t('lang.script.mixed');
    const SIGN: Readonly<Record<string, string>> = {
      glyph_form: '🔣',
      transliterate: '🔤',
      vowelize: '◌َ',
      tone_mark: '〽️',
      char_compose: '🧩',
      trace: '✍️',
      spell: '⌨️',
      learn: '🆕',
    };
    return (SIGN[this.type] ?? '') + ' ' + this.t('lang.script.drill.' + this.type);
  }

  #stage(P: ScriptPort, lang: { flag: string; label: string; name: string }): TemplateResult {
    const back = (): void => {
      P.go('#/script/' + this.code);
    };
    if (!this.#total)
      return html`<div class="lx-result">
        <p>
          ${this.t(P.keyboard(this.code).kind === 'letters' ? 'lang.script.nothingLetters' : 'lang.script.nothingWords', {
            lang: lang.name,
          })}
        </p>
        <button class="btn primary" @click=${back}>${this.t('lang.card.back')}</button>
      </div>`;
    if (this.#ended)
      return html`<div class="lx-result">
        <h2>${this.t('lang.prod.done')}</h2>
        <p>${this.t('lang.prod.stats', { right: this.#stats.right, wrong: this.#stats.wrong })}</p>
        <div class="row">
          <button
            class="btn primary"
            @click=${() => {
              this.#start();
            }}
          >
            ↻ ${this.t('lang.drill.again')}
          </button>
          <button class="btn" @click=${back}>${this.t('lang.script.backLetters')}</button>
        </div>
      </div>`;
    const a = this.#step,
      onDone = (e: CustomEvent<ExDone>): void => {
        e.stopPropagation();
        this.#done(e.detail.ok);
      };
    return html`<div class="tiny lx-which">${lang.flag} ${lang.label}</div>
      ${repeat(
        a ? [a] : [],
        x => x, // a new exercise for each step (never the last one's state)
        x =>
          x.intro
            ? html`<noema-lang-glyph-intro .port=${P} code=${this.code} glyph=${x.intro} @lang-ex-done=${onDone}></noema-lang-glyph-intro>`
            : html`<noema-lang-script-ex .port=${P} .item=${x.item ?? null} @lang-ex-done=${onDone}></noema-lang-script-ex>`,
      )}
      ${
        this.#answered
          ? html`<div class="row lx-nextrow">
              <button
                class="btn primary lx-next"
                @click=${() => {
                  this.#next();
                }}
              >
                ${this.t('lang.drill.next')} ${this.uiDir === 'rtl' ? '←' : '→'}
              </button>
            </div>`
          : nothing
      }`;
  }

  override render(): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    const lang = P.language(this.code);
    const pct = this.#ended ? 100 : this.#total ? Math.round(((this.#i - 1) / this.#total) * 100) : 0;
    return html`<div class="view lx-view lx-session lx-scriptrun" data-lang=${this.code} data-type=${this.type ?? 'mix'}>
      <div class="row">
        <button
          class="btn ghost small"
          @click=${() => {
            P.stop(this.code);
          }}
        >
          ✕ ${this.t('lang.sess.stop')}
        </button>
        <b class="tiny">${lang.flag} ${this.#title()}</b>
        <div class="lx-progress"><i style=${'width:' + String(Math.max(0, pct)) + '%'}></i></div>
      </div>
      <div class="lx-stage">${this.#stage(P, lang)}</div>
    </div>`;
  }
}

/** A new letter or vowel mark, before its first question. */
export class NoemaLangGlyphIntro extends NoemaScreen {
  static override properties = { port: { attribute: false }, code: { type: String }, glyph: { type: String } };
  declare port: ScriptPort | null;
  declare code: string;
  declare glyph: string;

  constructor() {
    super();
    this.port = null;
    this.code = '';
    this.glyph = '';
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  override render(): TemplateResult {
    const P = this.port,
      m = P?.intro(this.code, this.glyph);
    if (!P || !m) return html``;
    const c = this.code;
    return html`<div class="lx-ex lx-intro lx-glyphintro" data-kind="glyph_intro" data-glyph=${m.key}>
      <div class="lx-q">
        ${this.t(m.mark ? 'lang.script.newMark' : 'lang.script.newLetter', { lang: m.lang.flag + ' ' + m.lang.label })}
      </div>
      <div class="lx-prompt"><span class="lx-w lx-glyph" lang=${c} dir=${m.dir}>${m.shown}</span></div>
      <div class="lx-meaning">
        <b>${m.name}</b> · <span class="lx-latin">${m.translit}</span>${m.sound ? ` · [${m.sound}]` : ''}${m.what ? ' · ' + m.what : ''}
      </div>
      ${
        m.forms.length
          ? html`<dl class="lx-parts lx-forms">
              ${m.forms.map(
                ([p, f]) =>
                  html`<dt>${p}</dt>
                    <dd><span class="lx-w lx-glyph" lang=${c} dir=${m.dir}>${f}</span></dd>`,
              )}
            </dl>`
          : nothing
      }
      ${m.note ? html`<p class="tiny">${m.note}</p>` : nothing}
      ${
        m.lookalikes.length
          ? html`<p class="tiny">
              👀 ${this.t('lang.script.mixUp')}
              ${m.lookalikes.map(([b, name], i) => html`${i ? ' · ' : ''}<span class="lx-w" lang=${c}>${b}</span> ${name}`)}
            </p>`
          : nothing
      }
      ${
        m.example
          ? html`<div class="lx-ex1">
              <noema-lang-word .port=${P} code=${c} text=${m.example.lemma} lex=${m.example.lex} marks="full"></noema-lang-word>
              <div class="tiny">${m.example.translit} — ${m.example.gloss}</div>
            </div>`
          : nothing
      }
      <div class="row">
        <button
          class="btn primary lx-next"
          @click=${() => {
            P.introduce(c, m.key);
            this.dispatchEvent(new CustomEvent<ExDone>('lang-ex-done', { detail: { ok: true }, bubbles: true, composed: true }));
          }}
        >
          ${this.t('lang.ex.gotIt')} ${this.uiDir === 'rtl' ? '←' : '→'}
        </button>
      </div>
    </div>`;
  }
}

/** ⚙️ the vowel marks per language (Arabic, Hebrew): full · fading · none. */
export class NoemaLangMarkLevels extends NoemaScreen {
  static override properties = { port: { attribute: false } };
  declare port: MarkLevelsPort | null;

  constructor() {
    super();
    this.port = null;
  }

  override render(): TemplateResult {
    const P = this.port,
      langs = P?.markLevels() ?? [];
    if (!P || !langs.length) return html``;
    const levels = [
      ['full', this.t('lang.script.marksFull')],
      ['fading', this.t('lang.script.marksFading')],
      ['none', this.t('lang.script.marksNone')],
    ] as const;
    return html`<div class="lx-marklevels">
      ${langs.map(
        l =>
          html`<label class="lx-setrow"
            >${l.flag} ${l.label} — ${this.t('lang.script.marksLabel')}
            <select
              aria-label=${this.t('lang.script.marksIn', { lang: l.name })}
              data-lang=${l.code}
              @change=${(e: Event) => {
                P.setMarkLevel(l.code, (e.target as HTMLSelectElement).value);
              }}
            >
              ${levels.map(([v, t]) => html`<option value=${v} ?selected=${l.level === v}>${t}</option>`)}
            </select></label
          >`,
      )}
      <p class="tiny">${this.t('lang.script.fadingHelp')}</p>
    </div>`;
  }
}
