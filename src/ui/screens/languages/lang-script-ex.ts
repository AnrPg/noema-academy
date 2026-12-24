/**
 * The script exercises (docs/LANGUAGES.md §6.1, P4), one element for the seven types langcore makes (scriptItems):
 *   glyph_form    a letter's form in a position, or a word built from its letters (tiles)
 *   transliterate a letter or word ↔ its Latin letters, a character ↔ its reading
 *   vowelize      the vowel marks of a word set letter by letter (keys 1–9, ← →, Enter)
 *   tone_mark     the tones of a Chinese word (keys 1–5)
 *   char_compose  a character built from its parts, or its radical found
 *   trace         a letter traced over its model (self-checked), a character stroke by stroke in order
 *   spell         a word typed (keyboards, pinyin, umlauts: lang-typein.ts)
 *
 *   <noema-lang-script-ex .port=${scriptPort} .item=${item} @lang-ex-done=${e => …}></noema-lang-script-ex>
 *
 * The answer is recorded as the old widgets did (the letter or character and the word reviewed: ScriptPort.record), then
 * `lang-ex-done` ({ ok }) is sent once; the run shows its own "Next". The box is `div.lx-ex.lx-exscript` with the classes
 * and data the course sheet and the browser suites read; the element itself adds no box (display: contents).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import type { ScriptItem, ScriptPort, TypedCheck } from '../../../ports/lang-screens/script.ts';
import type { MessageParams } from '../../../ports/i18n.ts';
import type { NoemaLangTypein } from './lang-typein.ts';

/** What an exercise element sends once it is answered. */
export interface ExDone {
  readonly ok: boolean;
}

/** An option of a choice: what it shows and whether it is right. */
export interface Opt {
  readonly label: TemplateResult | string | Node;
  readonly ok: boolean;
}

/** The choices of an exercise (as the older options(): .lx-opts > button.lx-opt[data-k], data-done once chosen). */
export function optionsView(opts: readonly Opt[], picked: number | null, onPick: (i: number) => void): TemplateResult {
  const done = picked !== null;
  return html`<div class="lx-opts" data-done=${done ? '1' : nothing}>
    ${opts.map((o, i) => {
      const cls = 'lx-opt' + (done ? (o.ok ? ' right' : i === picked ? ' wrong' : '') : '');
      return html`<button
        class=${cls}
        data-k=${i + 1}
        @click=${() => {
          if (!done) onPick(i);
        }}
      >
        <span class="lx-k">${i + 1}</span>${o.label}
      </button>`;
    })}
  </div>`;
}

/** The letter-level difference of a typed answer (.lx-d.d-same|wrong|missing|extra). */
export function diffView(r: TypedCheck | null, t: (k: string, p?: MessageParams) => string): TemplateResult[] {
  if (!r || r.ok) return [];
  return (r.diff ?? []).map(
    d =>
      html`<span
        class=${'lx-d d-' + d.op}
        title=${
          d.op === 'wrong'
            ? t('lang.script.youRight', { you: d.t, right: d.want ?? '' })
            : ['same', 'missing', 'extra'].includes(d.op)
              ? t('lang.script.op.' + d.op)
              : d.op
        }
        >${d.op === 'wrong' ? (d.want ?? '') : d.t}</span
      >`,
  );
}

/** The spelling notes under a typed answer. */
export const notesView = (r: TypedCheck | null): TemplateResult | typeof nothing =>
  r?.notes?.length
    ? html`<ul class="lx-list tiny">
        ${r.notes.map(n => html`<li>${n}</li>`)}
      </ul>`
    : nothing;

/** The layouts of a character's parts (lang.script.layout.<name>). */
const LAYOUT: Readonly<Record<string, string>> = {
  '⿰': 'lr',
  '⿱': 'tb',
  '⿲': 'lmr',
  '⿳': 'tmb',
  '⿴': 'around',
  '⿵': 'openBelow',
  '⿶': 'openAbove',
  '⿷': 'openRight',
  '⿸': 'tl',
  '⿹': 'tr',
  '⿺': 'bl',
  '⿻': 'overlap',
};

/** The canvas of a trace: CSS pixels (drawn at twice that). */
const S = 280;
type Pt = [number, number];

interface VLetter {
  base: string;
  marks: readonly string[];
  sep?: boolean;
  mine: string[];
  state?: 'right' | 'wrong';
}

export class NoemaLangScriptEx extends NoemaScreen {
  static override properties = { port: { attribute: false }, item: { attribute: false } };
  declare port: ScriptPort | null;
  declare item: ScriptItem | null;
  #over = false;
  #ok = false;
  #picked: number | null = null;
  #extra: TemplateResult | typeof nothing = nothing;
  // tiles
  #built: { t: string; i: number }[] = [];
  // vowelize
  #letters: VLetter[] = [];
  #sel = -1;
  // tone_mark
  #tones: number[] = [];
  #cur = 0;
  // spell
  #typed: TypedCheck | null = null;
  // trace
  #strokes: Pt[][] = [];
  #stroke: Pt[] | null = null;
  #next = 0;
  #misses = 0;
  #hint = false;
  #status = '';
  #opts: { label: TemplateResult | string; ok: boolean }[] = [];

  constructor() {
    super();
    this.port = null;
    this.item = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (!ch.has('item') || !this.item) return;
    const it = this.item;
    this.#over = false;
    this.#ok = false;
    this.#picked = null;
    this.#extra = nothing;
    this.#built = [];
    this.#cur = 0;
    this.#typed = null;
    this.#strokes = [];
    this.#stroke = null;
    this.#next = 0;
    this.#misses = 0;
    this.#hint = false;
    this.#status = '';
    this.#letters = (it.letters ?? []).map(l => ({ base: l.base, marks: l.marks, ...(l.sep ? { sep: true } : {}), mine: [] }));
    this.#sel = this.#letters.findIndex(l => !l.sep);
    this.#tones = Array.isArray(it.answer) ? (it.answer as unknown[]).map(() => 0) : [];
    this.#opts = (it.options ?? []).map(o => ({ label: this.#asText(it.lang, o, it.optionsAs), ok: o === it.answer }));
  }

  override firstUpdated(): void {
    const t = this.item?.type;
    if (t === 'vowelize' || t === 'tone_mark')
      setTimeout(() => {
        this.querySelector<HTMLElement>('.lx-ex')?.focus();
      }, 30);
    if (t === 'trace') this.#traceSetup();
  }

  // ---------- the parts ----------
  #asText(c: string, s: string, how: string | undefined): TemplateResult {
    const P = this.port,
      dir = P?.inputLang(c).dir ?? 'ltr';
    if (how === 'latin') return html`<span class="lx-latin" lang=${c === 'zh' ? 'zh-Latn-pinyin' : c + '-Latn'} dir="ltr">${s}</span>`;
    if (how === 'glyph') return html`<span class="lx-w lx-glyph" lang=${c} dir=${dir}>${s}</span>`;
    if (how === 'word') return html`<noema-lang-word .port=${P} code=${c} text=${s} .sub=${false} marks="full"></noema-lang-word>`;
    return html`${P?.inline(c, s) ?? s}`;
  }

  /** The answer is in: recorded, the feedback shown, `lang-ex-done` sent. */
  #end(ok: boolean, extra: TemplateResult | typeof nothing = nothing): void {
    const it = this.item;
    if (this.#over || !it) return;
    this.#over = true;
    this.#ok = ok;
    this.#extra = extra;
    this.port?.record(it, ok);
    this.requestUpdate();
    this.dispatchEvent(new CustomEvent<ExDone>('lang-ex-done', { detail: { ok }, bubbles: true, composed: true }));
  }

  #fb(it: ScriptItem): TemplateResult | typeof nothing {
    if (!this.#over) return nothing;
    return html`<div class=${'lx-fb ' + (this.#ok ? 'ok' : 'bad')}>
      ${this.#ok ? '✅ ' : '❌ '}${this.port?.inline(it.lang, it.why ?? '') ?? ''}${this.#extra}
    </div>`;
  }

  #box(it: ScriptItem, cls: string, kind: string, body: TemplateResult, keys?: (e: KeyboardEvent) => void): TemplateResult {
    return html`<div
      class=${'lx-ex lx-exscript' + (cls ? ' ' + cls : '')}
      data-kind=${kind}
      data-type=${it.type}
      tabindex=${keys ? '-1' : nothing}
      @keydown=${keys ?? nothing}
    >
      ${body}${this.#fb(it)}
    </div>`;
  }

  // ---------- a choice ----------
  #choose(it: ScriptItem): TemplateResult {
    return this.#box(
      it,
      '',
      it.kind ?? it.type,
      html`${it.ask ? html`<div class="lx-q">${this.port?.inline(it.lang, it.ask)}</div>` : nothing}
        <div class="lx-prompt">${this.#asText(it.lang, it.prompt, it.promptAs)}</div>
        ${optionsView(this.#opts, this.#picked, i => {
          this.#picked = i;
          this.#end(!!this.#opts[i]?.ok);
        })}`,
    );
  }

  // ---------- tiles: the letters of a word, the parts of a character ----------
  #tiles(it: ScriptItem, size: number, show: (s: string[]) => string, check: (s: string[]) => boolean, label?: (t: string) => string) {
    const dir = this.port?.inputLang(it.lang).dir ?? 'ltr',
      seq = this.#built.map(b => b.t);
    const used = new Set(this.#built.map(b => b.i));
    return html`<div
        class=${'lx-slot' + (this.#over ? (this.#ok ? ' right' : ' wrong') : '')}
        lang=${it.lang}
        dir=${dir}
        aria-live="polite"
      >
        ${seq.length ? show(seq) : '…'}
      </div>
      <div class="lx-tiles" lang=${it.lang} dir=${dir}>
        ${(it.tiles ?? []).map(
          (t, i) =>
            html`<button
              class="lx-tile1"
              data-i=${i}
              data-t=${t}
              aria-label=${label ? label(t) : t}
              ?disabled=${this.#over || used.has(i)}
              @click=${() => {
                if (this.#over || used.has(i)) return;
                this.#built.push({ t, i });
                if (this.#built.length === size) this.#end(check(this.#built.map(b => b.t)));
                else this.requestUpdate();
              }}
            >
              ${t}
            </button>`,
        )}
      </div>
      <div class="row">
        <button
          class="btn small ghost"
          @click=${() => {
            if (this.#over || !this.#built.length) return;
            this.#built.pop();
            this.requestUpdate();
          }}
        >
          ⌫
        </button>
        <button
          class="btn small ghost"
          @click=${() => {
            this.#end(false);
          }}
        >
          ${this.t('lang.ex.showMe')}
        </button>
      </div>`;
  }

  #join(it: ScriptItem): TemplateResult {
    const P = this.port,
      name = P?.inputLang(it.lang).name ?? it.lang,
      letters = (it.letters ?? []) as readonly unknown[];
    return this.#box(
      it,
      'lx-exjoin',
      'join',
      html`<div class="lx-q">${this.t(it.lang === 'he' ? 'lang.script.joinAskHe' : 'lang.script.joinAsk', { lang: name })}</div>
        <div class="lx-prompt lx-meaning">${it.prompt}</div>
        ${this.#tiles(
          it,
          letters.length,
          s => s.join(''),
          s => s.join('') === it.answer,
          t => P?.glyphName(it.lang, t) ?? t,
        )}`,
    );
  }

  #compose(it: ScriptItem): TemplateResult {
    const answer = (it.answer as readonly string[] | undefined) ?? [],
      lay = LAYOUT[it.layout ?? ''];
    return this.#box(
      it,
      'lx-excompose',
      'compose',
      html`<div class="lx-q">
          ${this.t('lang.script.composeAsk', { layout: lay ? this.t('lang.script.layout.' + lay) : (it.layout ?? '') })}
        </div>
        <div class="lx-prompt lx-meaning">
          ${it.prompt}${it.reading ? html`<span class="lx-latin tiny" lang="zh-Latn-pinyin"> ${it.reading}</span>` : nothing}
        </div>
        ${it.hint ? html`<div class="tiny">💡 ${this.port?.inline('zh', it.hint)}</div>` : nothing}
        ${this.#tiles(
          it,
          answer.length,
          s => s.join(' + '),
          s => [...s].sort().join('') === [...answer].sort().join(''),
        )}`,
    );
  }

  // ---------- the vowel marks ----------
  #kindOf(m: string): string {
    return this.port?.markInfo(this.item?.lang ?? '', m).kind ?? 'vowel';
  }

  #focusSel(): void {
    void this.updateComplete.then(() => this.querySelector<HTMLElement>('.lx-vletter.on')?.focus());
  }

  #put(m: string): void {
    const l = this.#letters[this.#sel];
    if (this.#over || !l) return;
    const had = !!document.activeElement && this.contains(document.activeElement);
    if (l.mine.includes(m)) l.mine = l.mine.filter(x => x !== m);
    else if (this.#kindOf(m) === 'vowel') l.mine = [...l.mine.filter(x => this.#kindOf(x) !== 'vowel'), m];
    else l.mine = [...l.mine, m];
    this.requestUpdate();
    if (had) this.#focusSel();
  }

  #step(d: number): void {
    if (this.#over) return;
    let i = this.#sel;
    do i += d;
    while (i >= 0 && i < this.#letters.length && this.#letters[i]?.sep);
    if (i >= 0 && i < this.#letters.length) {
      this.#sel = i;
      this.requestUpdate();
      this.#focusSel();
    }
  }

  #checkMarks(it: ScriptItem): void {
    if (this.#over) return;
    let ok = true;
    for (const l of this.#letters)
      if (!l.sep) {
        const r = [...l.mine].sort().join('') === [...l.marks].sort().join('');
        l.state = r ? 'right' : 'wrong';
        if (!r) ok = false;
      }
    this.#sel = -1;
    this.#end(
      ok,
      html`<div class="lx-extext">
        <noema-lang-word .port=${this.port} code=${it.lang} text=${it.text ?? ''} .sub=${false} marks="full"></noema-lang-word>
      </div>`,
    );
  }

  #vowelize(it: ScriptItem): TemplateResult {
    const P = this.port,
      nfc = (s: string): string => P?.nfc(s) ?? s.normalize('NFC'),
      dir = P?.inputLang(it.lang).dir ?? 'rtl',
      palette = it.palette ?? [];
    const keys = (e: KeyboardEvent): void => {
      if (this.#over) return;
      const m = /^[1-9]$/.test(e.key) ? palette[+e.key - 1] : undefined;
      if (m) {
        e.preventDefault();
        e.stopPropagation();
        this.#put(m);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.#step((e.key === 'ArrowLeft') === (dir === 'rtl') ? 1 : -1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.#checkMarks(it);
      }
    };
    return this.#box(
      it,
      'lx-exvowel',
      'vowelize',
      html`<div class="lx-q">${this.t('lang.script.vowelAsk')}</div>
        <div class="lx-prompt lx-meaning">${it.prompt}</div>
        <div class="lx-w lx-vpreview" lang=${it.lang} dir=${dir} aria-live="polite">
          ${nfc(this.#letters.map(l => l.base + l.mine.join('')).join(''))}
        </div>
        <div class="lx-vrow" lang=${it.lang} dir=${dir}>
          ${this.#letters.map((l, i) =>
            l.sep
              ? html`<span class="lx-vsep">${l.base}</span>`
              : html`<button
                  type="button"
                  class=${'lx-vletter' + (i === this.#sel ? ' on' : '') + (l.state ? ' ' + l.state : '')}
                  data-i=${i}
                  aria-pressed=${i === this.#sel ? 'true' : 'false'}
                  aria-label=${this.t('lang.script.letterN', { n: i + 1 })}
                  @click=${() => {
                    if (this.#over) return;
                    this.#sel = i;
                    this.requestUpdate();
                    this.#focusSel();
                  }}
                >
                  ${nfc(l.base + l.mine.join(''))}
                </button>`,
          )}
        </div>
        <div class="lx-palette" lang=${it.lang}>
          ${palette.map(
            (m, i) =>
              html`<button
                type="button"
                class="lx-key"
                data-mark=${m}
                @mousedown=${(e: Event) => {
                  e.preventDefault();
                }}
                @click=${() => {
                  this.#put(m);
                }}
              >
                <span
                  ><span class="lx-w" lang=${it.lang} dir=${dir}>◌${m}</span
                  ><span class="tiny">
                    ${P?.markInfo(it.lang, m).name ?? ''}${i < 9 ? html`<span class="lx-k">${i + 1}</span>` : nothing}</span
                  ></span
                >
              </button>`,
          )}<button
            type="button"
            class="lx-key"
            data-mark=""
            @mousedown=${(e: Event) => {
              e.preventDefault();
            }}
            @click=${() => {
              const l = this.#letters[this.#sel];
              if (this.#over || !l) return;
              l.mine = [];
              this.requestUpdate();
            }}
          >
            ∅ ${this.t('lang.script.clearMarks')}
          </button>
        </div>
        <div class="row">
          <button
            class="btn primary small lx-check"
            @click=${() => {
              this.#checkMarks(it);
            }}
          >
            ${this.t('lang.ex.check')}
          </button>
          <button
            class="btn ghost small"
            @click=${() => {
              if (this.#over) return;
              for (const l of this.#letters) l.mine = [...l.marks];
              this.#checkMarks(it);
            }}
          >
            ${this.t('lang.ex.showMe')}
          </button>
        </div>`,
      keys,
    );
  }

  // ---------- the tones ----------
  #setTone(it: ScriptItem, i: number, tone: number): void {
    const chars = it.chars ?? [];
    this.#tones[i] = tone;
    this.#cur = Math.min(i + 1, chars.length - 1);
    if (this.#tones.every(Boolean)) this.#checkTones(it);
    else this.requestUpdate();
  }

  #checkTones(it: ScriptItem): void {
    const want = (it.answer as readonly number[] | undefined) ?? [];
    this.#end(this.#tones.every((t, i) => t === want[i]));
  }

  #tone(it: ScriptItem): TemplateResult {
    const P = this.port,
      marks = (s: string): string => P?.toneMarks(s) ?? s,
      want = (it.answer as readonly number[] | undefined) ?? [],
      bases = it.bases ?? [];
    const keys = (e: KeyboardEvent): void => {
      if (!this.#over && /^[1-5]$/.test(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        this.#setTone(it, this.#cur, +e.key);
      }
    };
    return this.#box(
      it,
      'lx-extone',
      it.mode ?? '',
      html`<div class="lx-q">${this.t(it.mode === 'spoken' ? 'lang.script.toneSpoken' : 'lang.script.toneAsk')}</div>
        <div class="lx-prompt lx-meaning">
          ${it.prompt}${
            it.mode === 'spoken'
              ? html`<div class="tiny">
                  ${this.t('lang.script.written')}
                  <span class="lx-latin" lang="zh-Latn-pinyin"
                    >${bases.map((b, i) => marks(b + (it.written?.[i] === 5 ? '' : String(it.written?.[i] ?? '')))).join(' ')}</span
                  >
                </div>`
              : nothing
          }
        </div>
        <div class="lx-tones">
          ${(it.chars ?? []).map((ch, i) => {
            const mine = this.#tones[i] ?? 0,
              base = bases[i] ?? '';
            return html`<div class=${'lx-tonecol' + (i === this.#cur && !this.#over ? ' on' : '')} data-i=${i}>
              <div class="lx-w lx-tonech" lang="zh">${ch}</div>
              <div class="lx-latin" lang="zh-Latn-pinyin">${mine ? marks(base + (mine === 5 ? '' : String(mine))) : base}</div>
              <div class="lx-toneopts">
                ${[1, 2, 3, 4, 5].map(
                  t =>
                    html`<button
                      type="button"
                      class=${
                        'lx-tonebtn' +
                        (mine === t ? ' on' : '') +
                        (this.#over ? (t === want[i] ? ' right' : mine === t ? ' wrong' : '') : '')
                      }
                      data-tone=${t}
                      aria-label=${this.t('lang.script.toneLabel', { n: i + 1, tone: t === 5 ? 'neutral' : String(t) })}
                      @click=${() => {
                        if (!this.#over) this.#setTone(it, i, t);
                      }}
                    >
                      ${t === 5 ? '·' : marks('a' + String(t))}
                    </button>`,
                )}
              </div>
            </div>`;
          })}
        </div>
        <div class="row">
          <button
            class="btn ghost small"
            @click=${() => {
              if (this.#over) return;
              this.#tones.fill(0);
              this.#checkTones(it);
            }}
          >
            ${this.t('lang.ex.showMe')}
          </button>
        </div>`,
      keys,
    );
  }

  // ---------- spelling ----------
  #spell(it: ScriptItem): TemplateResult {
    const P = this.port,
      name = P?.inputLang(it.lang).name ?? it.lang;
    const check = (v: string): void => {
      if (this.#over || !v.trim() || !P) return;
      const r = P.checkTyped(it.lang, it.lex ?? '', v, it.also);
      this.#finishTyped(r.ok, r);
    };
    return this.#box(
      it,
      'lx-exspell',
      'spell',
      html`<div class="lx-q">${this.t('lang.script.writeIn', { lang: name })}</div>
        <div class="lx-prompt lx-meaning">${it.concept ? P?.picture(it.concept, 'lx-exemoji') : ''} ${it.prompt}</div>
        <noema-lang-typein
          .port=${P}
          code=${it.lang}
          placeholder=${this.t('lang.script.typeIn', { lang: name })}
          ?autofocus=${true}
          .onEnter=${check}
        ></noema-lang-typein>
        <div class="lx-diff" lang=${it.lang} dir=${P?.inputLang(it.lang).dir ?? 'ltr'}>
          ${diffView(this.#typed, (k, p) => this.t(k, p))}
        </div>
        <div class="row">
          <button
            class="btn primary small lx-check"
            @click=${() => {
              check(this.querySelector<NoemaLangTypein>('noema-lang-typein')?.input.value ?? '');
            }}
          >
            ${this.t('lang.ex.check')}
          </button>
          <button
            class="btn ghost small"
            @click=${() => {
              this.#finishTyped(false, null);
            }}
          >
            ${this.t('lang.ex.showMe')}
          </button>
        </div>`,
    );
  }

  #finishTyped(ok: boolean, r: TypedCheck | null): void {
    if (this.#over) return;
    const f = this.querySelector<NoemaLangTypein>('noema-lang-typein');
    if (f) f.input.disabled = true;
    this.#typed = r;
    this.#end(ok, notesView(r));
  }

  // ---------- tracing ----------
  #canvas(): HTMLCanvasElement | null {
    return this.querySelector<HTMLCanvasElement>('canvas.lx-canvas');
  }

  #medians(): readonly (readonly Pt[])[] {
    return (this.item?.medians ?? []) as readonly (readonly Pt[])[];
  }

  #ghost(): void {
    const cv = this.#canvas(),
      g = cv?.getContext('2d'),
      it = this.item;
    if (!g || !it) return;
    const med = this.#medians(),
      toCv = (x: number, y: number): Pt => [(x / 1024) * S * 2, ((900 - y) / 1024) * S * 2];
    g.clearRect(0, 0, S * 2, S * 2);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(127,127,127,.25)';
    g.lineWidth = 1.5;
    g.strokeRect(1, 1, S * 2 - 2, S * 2 - 2);
    g.beginPath();
    g.moveTo(S, 0);
    g.lineTo(S, S * 2);
    g.moveTo(0, S);
    g.lineTo(S * 2, S);
    g.stroke();
    if (it.check === 'medians')
      med.forEach((m, i) => {
        g.strokeStyle =
          i < this.#next ? 'rgba(46,160,90,.85)' : this.#hint && i === this.#next ? 'rgba(230,140,0,.7)' : 'rgba(127,127,127,.22)';
        g.lineWidth = 34;
        g.beginPath();
        m.forEach((p, j) => {
          const [x, y] = toCv(p[0], p[1]);
          if (j) g.lineTo(x, y);
          else g.moveTo(x, y);
        });
        g.stroke();
      });
    else {
      g.fillStyle = 'rgba(127,127,127,.18)';
      g.font = `${String(S * 1.3)}px ${it.lang === 'ar' ? "'Noto Naskh Arabic', serif" : "'Noto Sans Hebrew', sans-serif"}`; // i18n-ignore (fonts)
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(it.glyph ?? '', S, S * 1.05);
    }
    g.strokeStyle = 'rgba(40,40,40,.9)';
    g.lineWidth = 9;
    for (const s of this.#strokes) {
      g.beginPath();
      s.forEach(([x, y], j) => {
        if (j) g.lineTo(x * 2, y * 2);
        else g.moveTo(x * 2, y * 2);
      });
      g.stroke();
    }
  }

  /** A stroke ends: checked against the next median (characters), or kept (letters: self-checked). */
  #up(): void {
    const s = this.#stroke,
      it = this.item,
      P = this.port;
    if (!s || !it || !P) return;
    this.#stroke = null;
    if (it.check !== 'medians' || this.#over) return;
    const med = this.#medians(),
      want = med[this.#next];
    this.#strokes.pop();
    if (s.length < 2 || !want) {
      this.#ghost();
      return;
    }
    const toBox = ([x, y]: Pt): Pt => [(x / S) * 1024, 900 - (y / S) * 1024];
    const r = P.strokeMatch(s.map(toBox), want);
    if (r.ok) {
      this.#next++;
      this.#hint = false;
      this.#status = this.t('lang.script.strokeOk', { n: this.#next, of: med.length }) + ' ✓';
      if (this.#next === med.length) this.#endTrace(this.#misses <= 1);
    } else {
      this.#misses++;
      this.#hint = this.#misses >= 2;
      this.#status = this.#hint
        ? this.t('lang.script.notStrokeHint', { n: this.#next + 1 })
        : r.reversed
          ? this.t('lang.script.reversed')
          : this.t('lang.script.notStroke', { n: this.#next + 1 });
    }
    this.#ghost();
    this.requestUpdate();
  }

  #endTrace(ok: boolean): void {
    if (this.#over) return;
    this.#next = this.#medians().length;
    this.#ghost();
    this.#end(
      ok,
      this.item?.check === 'medians' ? html`<div class="tiny">${this.t('lang.script.wrongStrokes', { n: this.#misses })}</div>` : nothing,
    );
  }

  #traceSetup(): void {
    const cv = this.#canvas(),
      box = this.querySelector<HTMLElement & { _strokeTest?: unknown }>('.lx-extrace');
    if (!cv || !box) return;
    const pos = (e: PointerEvent): Pt => {
      const r = cv.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * S, ((e.clientY - r.top) / r.height) * S];
    };
    cv.addEventListener('pointerdown', e => {
      if (this.#over) return;
      e.preventDefault();
      cv.setPointerCapture(e.pointerId);
      this.#stroke = [pos(e)];
      this.#strokes.push(this.#stroke);
      this.#ghost();
    });
    cv.addEventListener('pointermove', e => {
      if (!this.#stroke) return;
      e.preventDefault();
      this.#stroke.push(pos(e));
      this.#ghost();
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave'])
      cv.addEventListener(ev, () => {
        this.#up();
      });
    // the browser suites draw a stroke in box coordinates (1024, y up)
    box._strokeTest = {
      toBox: ([x, y]: Pt): Pt => [(x / S) * 1024, 900 - (y / S) * 1024],
      med: this.#medians(),
      draw: (pts: readonly Pt[]) => {
        if (this.#over) return;
        this.#stroke = pts.map(([x, y]): Pt => [(x / 1024) * S, ((900 - y) / 1024) * S]);
        this.#strokes.push(this.#stroke);
        this.#up();
      },
      /** the status and the feedback drawn (the element draws after the stroke) */
      settled: (): Promise<boolean> => this.updateComplete,
    };
    this.#ghost();
  }

  #demo(): void {
    const med = this.#medians(),
      was = this.#next;
    let i = 0;
    this.#next = 0;
    this.#ghost();
    const t = setInterval(() => {
      if (i >= med.length || !this.isConnected) {
        clearInterval(t);
        this.#next = this.#over ? med.length : was;
        this.#ghost();
        return;
      }
      this.#next = ++i;
      this.#ghost();
    }, 420);
  }

  #trace(it: ScriptItem): TemplateResult {
    const dir = this.port?.inputLang(it.lang).dir ?? 'ltr',
      med = it.check === 'medians';
    return this.#box(
      it,
      'lx-extrace',
      it.check ?? '',
      html`<div class="lx-q">${med ? this.t('lang.script.strokeAsk', { glyph: it.glyph ?? '' }) : this.t('lang.script.traceAsk')}</div>
        <div class="lx-prompt lx-meaning">
          <span class="lx-w" lang=${it.lang} dir=${dir}>${it.glyph}</span>
          <span class="tiny">${[it.prompt, it.reading].filter(Boolean).join(' · ')}</span>
        </div>
        <div class="lx-canvaswrap">
          <canvas
            class="lx-canvas"
            width=${S * 2}
            height=${S * 2}
            aria-label=${this.t('lang.script.draw', { glyph: it.glyph ?? '' })}
            role="img"
          ></canvas>
        </div>
        <div class="tiny lx-tracestatus" aria-live="polite">${this.#status}</div>
        <div class="row">
          ${
            med
              ? html`<button
                  class="btn ghost small"
                  @click=${() => {
                    this.#demo();
                  }}
                >
                  ▶ ${this.t('lang.script.strokeOrder')}
                </button>`
              : nothing
          }
          <button
            class="btn ghost small"
            @click=${() => {
              if (this.#over) return;
              this.#strokes.length = 0;
              this.#ghost();
            }}
          >
            ${this.t('lang.script.clear')}
          </button>
          ${
            med
              ? html`<button
                  class="btn ghost small"
                  @click=${() => {
                    this.#endTrace(false);
                  }}
                >
                  ${this.t('lang.ex.showMe')}
                </button>`
              : html`<button
                    class="btn primary small lx-selfok"
                    @click=${() => {
                      this.#endTrace(true);
                    }}
                  >
                    ✓ ${this.t('lang.script.looksRight')}
                  </button>
                  <button
                    class="btn ghost small lx-selfno"
                    @click=${() => {
                      this.#endTrace(false);
                    }}
                  >
                    ✗ ${this.t('lang.script.notYet')}
                  </button>`
          }
        </div>`,
    );
  }

  override render(): TemplateResult {
    const it = this.item;
    if (!this.port || !it) return html``;
    switch (it.type) {
      case 'glyph_form':
        return it.kind === 'join' ? this.#join(it) : this.#choose(it);
      case 'char_compose':
        return it.kind === 'compose' ? this.#compose(it) : this.#choose(it);
      case 'vowelize':
        return this.#vowelize(it);
      case 'tone_mark':
        return this.#tone(it);
      case 'spell':
        return this.#spell(it);
      case 'trace':
        return this.#trace(it);
      default:
        return this.#choose(it);
    }
  }
}
