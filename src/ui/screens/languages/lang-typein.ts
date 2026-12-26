/**
 * An answer field in any script (docs/LANGUAGES.md §8, P4): the physical keyboard always works; Arabic and Hebrew get an
 * on-screen keyboard with the vowel marks (shown or hidden, remembered per language), Chinese a pinyin box (tone numbers →
 * marks) whose characters are chosen, German the ä ö ü ß buttons.
 *
 *   <noema-lang-typein .port=${typingPort} code="he" placeholder="…" .onEnter=${v => …}></noema-lang-typein>
 *
 * `input` is the field itself (there at once, before the element is drawn) and `insert(text)` types at the caret; the older
 * course code takes both (lang-parts.ts typeIn, which the legacy adapter asks for). The element adds no box of its own (display: contents).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import type { WordPort } from './course-port.ts';
import type { TypingPort } from '../../../ports/lang-screens/script.ts';

/** The letters of a text as the learner sees them (a letter with its marks is one). */
export const graphemes = (s: string): string[] => {
  try {
    return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map(x => x.segment);
  } catch {
    return Array.from(s); // an engine without Intl.Segmenter: code points
  }
};

export class NoemaLangTypein extends NoemaScreen {
  static override properties = {
    port: { attribute: false },
    code: { type: String },
    placeholder: { type: String },
    cls: { type: String },
    autofocus: { type: Boolean },
    onEnter: { attribute: false },
  };
  declare port: (TypingPort & WordPort) | null;
  declare code: string;
  declare placeholder: string;
  /** more classes of the field */
  declare cls: string;
  declare autofocus: boolean;
  declare onEnter: ((value: string) => void) | null;
  /** the field (made at once: the older code reads it as soon as the element exists) */
  readonly input: HTMLInputElement;
  #py = '';
  #open: boolean | null = null;

  constructor() {
    super();
    this.port = null;
    this.code = '';
    this.placeholder = '';
    this.cls = '';
    this.autofocus = false;
    this.onEnter = null;
    this.input = document.createElement('input');
    this.input.autocomplete = 'off';
    this.input.setAttribute('autocapitalize', 'off');
    this.input.spellcheck = false;
    this.input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && this.onEnter && !e.isComposing) {
        e.preventDefault();
        this.onEnter(this.input.value);
      }
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
    if (this.autofocus)
      setTimeout(() => {
        this.input.focus();
      }, 40);
  }

  /** Types `s` at the caret (over the selection). */
  insert(s: string): void {
    const i = this.input,
      a = i.selectionStart ?? i.value.length,
      b = i.selectionEnd ?? a;
    i.setRangeText(s, a, b, 'end');
    i.focus();
    i.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** ⌫: one letter with its marks, not half of it. */
  #backspace(): void {
    const i = this.input,
      a = i.selectionStart ?? i.value.length,
      b = i.selectionEnd ?? a;
    if (a !== b) {
      i.setRangeText('', a, b, 'end');
      return;
    }
    const before = graphemes(i.value.slice(0, a)),
      last = before[before.length - 1];
    if (!last) return;
    i.setRangeText('', a - last.length, a, 'end');
    i.focus();
    i.dispatchEvent(new Event('input', { bubbles: true }));
  }

  override willUpdate(): void {
    const P = this.port;
    if (!P || !this.code) return;
    const L = P.inputLang(this.code),
      i = this.input;
    i.className = 'noema-input lx-typein2' + (this.cls ? ' ' + this.cls : '');
    i.lang = this.code;
    i.dir = L.dir;
    i.placeholder = this.placeholder;
    i.setAttribute('aria-label', this.placeholder || this.t('lang.script.answerIn', { lang: L.name }));
  }

  #key(label: string | TemplateResult, run: () => void, key: string | null, title = '', cls = 'lx-key'): TemplateResult {
    return html`<button
      type="button"
      class=${cls}
      data-key=${key ?? nothing}
      title=${title || nothing}
      @mousedown=${(e: Event) => {
        e.preventDefault();
      }}
      @click=${run}
    >
      ${label}
    </button>`;
  }

  #pinyin(P: TypingPort & WordPort, c: string): TemplateResult {
    const r = this.#py ? P.pinyin(c, this.#py) : { marks: '', candidates: [] };
    const pick = (text: string): void => {
      this.insert(text);
      this.#py = '';
      this.requestUpdate();
      void this.updateComplete.then(() => this.querySelector<HTMLInputElement>('.lx-pyin')?.focus());
    };
    return html`<div class="lx-pybox">
        <span class="tiny" lang="zh">拼 </span
        ><input
          class="noema-input lx-pyin"
          lang="zh-Latn-pinyin"
          placeholder=${this.t('lang.script.pyPlaceholder')}
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          aria-label=${this.t('lang.script.pyLabel')}
          .value=${this.#py}
          @input=${(e: Event) => {
            this.#py = (e.target as HTMLInputElement).value;
            this.requestUpdate();
          }}
          @keydown=${(e: KeyboardEvent) => {
            const first = r.candidates[0];
            if ((e.key === ' ' || e.key === 'Enter') && first && this.#py.trim()) {
              e.preventDefault();
              pick(first.text);
            } else if (e.key === 'Enter' && !this.#py.trim() && this.onEnter) {
              e.preventDefault();
              this.onEnter(this.input.value);
            } else if (e.key === 'Backspace' && !this.#py) {
              e.preventDefault();
              this.input.value = graphemes(this.input.value).slice(0, -1).join('');
            }
          }}
        /><span class="lx-pyprev" lang="zh-Latn-pinyin">${r.marks ? '→ ' + r.marks : ''}</span>
      </div>
      <div class="lx-cands" role="listbox" aria-label=${this.t('lang.script.chars')}>
        ${r.candidates.map(
          x =>
            html`<button
              type="button"
              class="lx-cand"
              role="option"
              data-text=${x.text}
              title=${x.gloss}
              @mousedown=${(e: Event) => {
                e.preventDefault();
              }}
              @click=${() => {
                pick(x.text);
              }}
            >
              <noema-lang-word .port=${P} code=${c} text=${x.text} .sub=${false}></noema-lang-word
              ><span class="tiny"> ${x.pinyin + (x.gloss ? ' · ' + (x.gloss.split(/[;,(]/)[0] ?? '') : '')}</span>
            </button>`,
        )}
      </div>`;
  }

  override render(): TemplateResult {
    const P = this.port,
      c = this.code;
    if (!P || !c) return html`<div class="lx-input">${this.input}</div>`;
    const k = P.keyboard(c),
      name = P.inputLang(c).name;
    if (k.kind === 'special')
      return html`<div class="lx-input" data-lang=${c}>
        ${this.input}
        <div class="lx-kbd lx-kbd-de" role="group" aria-label=${this.t('lang.script.special')}>
          ${k.keys.map(ch =>
            this.#key(
              ch,
              () => {
                this.insert(ch);
              },
              ch,
            ),
          )}
        </div>
      </div>`;
    if (k.kind === 'letters') {
      const open = this.#open ?? k.open;
      return html`<div class="lx-input" data-lang=${c}>
        ${this.input}<button
          type="button"
          class="btn ghost small lx-kbdtoggle"
          aria-expanded=${open ? 'true' : 'false'}
          title=${this.t('lang.script.onScreen')}
          @click=${() => {
            this.#open = !open;
            P.setKeyboardOpen(c, !open);
            this.requestUpdate();
            this.input.focus();
          }}
        >
          ⌨️
        </button>
        <div
          class="lx-kbd"
          lang=${c}
          dir="rtl"
          role="group"
          aria-label=${this.t('lang.script.keyboardOf', { lang: name })}
          ?hidden=${!open}
        >
          ${k.rows.map(
            r =>
              html`<div class="lx-kbdrow">
                ${r.map(x =>
                  this.#key(
                    x.key,
                    () => {
                      this.insert(x.key);
                    },
                    x.key,
                    x.title,
                  ),
                )}
              </div>`,
          )}
          <div class="lx-kbdrow lx-kbdmarks">
            ${k.marks.map(m =>
              this.#key(
                '◌' + m.key,
                () => {
                  this.insert(m.key);
                },
                m.key,
                m.title,
              ),
            )}
          </div>
          <div class="lx-kbdrow">
            ${k.punct.map(p =>
              this.#key(
                p,
                () => {
                  this.insert(p);
                },
                p,
              ),
            )}${this.#key(
              '␣',
              () => {
                this.insert(' ');
              },
              ' ',
              this.t('lang.script.space'),
              'lx-key lx-keywide',
            )}${this.#key(
              '⌫',
              () => {
                this.#backspace();
              },
              null,
              this.t('lang.script.delete'),
              'lx-key lx-keywide',
            )}
          </div>
        </div>
      </div>`;
    }
    if (k.kind === 'pinyin') return html`<div class="lx-input" data-lang=${c}>${this.input}${this.#pinyin(P, c)}</div>`;
    return html`<div class="lx-input" data-lang=${c}>${this.input}</div>`;
  }
}
