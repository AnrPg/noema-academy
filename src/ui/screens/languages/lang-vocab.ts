/**
 * ⏱️ Name them all and ⚙️ the course's settings (docs/LANGUAGES.md §6.2, §8; D18, D19, D21), drawn as the frame shows
 * them (the explanation under a title behind an (i); the settings as the frame's panels, one per subject):
 *
 *   <noema-lang-recall .words .port field="food.vegetables">   #/recall/<field>: free recall of a whole field, three minutes
 *   <noema-lang-settings .words .port>                          #/settings
 *   <noema-lang-native .words .port .beforePick=${fn}>              D19: the native language (a profiled one, or another one
 *                                                               described by its type and family); beforePick: called first
 *   <noema-lang-native-ask .words .port>                        D19: the home's card that asks for it once (“Later”: not again)
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { ClaudePort } from '../../../ports/lang-screens/claude.ts';
import type { SpeechPort } from '../../../ports/lang-screens/speech.ts';
import type { NativeModel, RecallModel, SettingsModel, TileModel } from '../../../ports/lang-screens/words.ts';
import { WordsElement, tile } from './lang-card.ts';

const ROUND = 180;

/** ⏱️ name them all: the clock starts with the first word; any form, any spelling the course knows. */
export class NoemaLangRecall extends WordsElement {
  static override properties = { ...WordsElement.properties, field: { type: String } };
  declare field: string;
  #m: RecallModel | null = null;
  #si: { el: Node; input: HTMLInputElement } | null = null;
  #found: { id: string; lemma: string; gloss: string }[] = [];
  #left = ROUND;
  #timer: ReturnType<typeof setInterval> | null = null;
  #msg = '';
  #result: ReturnType<RecallModel['finish']> | null = null;
  #revealed = new Set<string>();

  constructor() {
    super();
    this.field = '';
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('words') || ch.has('field')) {
      this.#stop();
      this.#m = this.words?.recall(this.field) ?? null;
      this.#si = null;
      this.#found = [];
      this.#left = ROUND;
      this.#msg = '';
      this.#result = null;
    }
    if (this.#m && !this.#si) {
      const si = this.#m.input();
      si.input.addEventListener('keydown', e => {
        if (e.key === 'Enter') this.#enter();
      });
      this.#si = si;
    }
  }

  override firstUpdated(): void {
    setTimeout(() => this.#si?.input.focus(), 50);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#stop();
  }

  #stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  #enter(): void {
    const m = this.#m,
      si = this.#si;
    if (!m || !si || this.#result) return;
    const typed = si.input.value;
    si.input.value = '';
    if (!typed.trim()) return;
    this.#timer ??= setInterval(() => {
      this.#left--;
      if (this.#left <= 0) this.#finish();
      this.requestUpdate();
    }, 1000);
    const r = m.find(typed, new Set(this.#found.map(f => f.id)));
    if (r.kind === 'hit') {
      this.#found.unshift(r);
      this.#msg = `✓ ${this.i18n.format.number(this.#found.length)}`;
    } else this.#msg = this.t(r.kind === 'already' ? 'lang.recall.already' : 'lang.recall.notInField');
    this.requestUpdate();
  }

  #finish(): void {
    const m = this.#m;
    if (!m || this.#result) return;
    this.#stop();
    if (this.#si) this.#si.input.disabled = true;
    this.#result = m.finish(this.#found.map(f => f.id).reverse());
    this.requestUpdate();
  }

  #tile(t: TileModel): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    return tile(P, t, {
      t: this.ui.t,
      revealed: this.#revealed.has(t.key),
      reveal: () => {
        this.#revealed.add(t.key);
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

  override render(): TemplateResult {
    const P = this.port,
      m = this.#m,
      R = this.#result;
    if (!P || !m || !this.#si) return html``;
    const how = this.t('lang.recall.how'),
      clock = `${String(Math.floor(this.#left / 60))}:${String(this.#left % 60).padStart(2, '0')}`;
    return html`<h1>
        ${this.t('lang.recall.title', { field: m.field.title.toLowerCase(), lang: m.lang.flag + ' ' + m.lang.label })}
        ${how.length > 40 ? P.hint(how) : nothing}
      </h1>
      ${how.length > 40 ? nothing : html`<p class="tiny">${how}</p>`}
      <div class="row">
        ${this.#si.el}<b class="lx-clock">${clock}</b
        ><button
          class="btn small"
          type="button"
          @click=${() => {
            this.#finish();
          }}
        >
          ${this.t('lang.recall.done')}
        </button>
      </div>
      <div class="tiny">${this.#msg}</div>
      <div class="lx-found">
        ${this.#found.map(
          f =>
            html`<span class="lx-hit"
              ><noema-lang-word .port=${P} code=${m.code} text=${f.lemma} .sub=${false}></noema-lang-word>
              <span class="tiny">${f.gloss}</span></span
            >`,
        )}
      </div>
      ${
        R
          ? html`<div class="lx-result">
              <h2>
                ${this.t('lang.recall.result', { got: R.got, total: m.total, field: m.field.title.toLowerCase(), lang: m.lang.name })}
              </h2>
              <p>
                ${this.t('lang.recall.learned', { taught: R.taught, named: R.named })}${R.bonus ? ' ' + this.t('lang.recall.bonus', { n: R.bonus }) : ''}
              </p>
              <details>
                <summary>${this.t('lang.recall.notNamed')}</summary>
                <div class="lx-cgrid">${R.missed.map(t => this.#tile(t))}</div>
              </details>
            </div>`
          : nothing
      }`;
  }
}

/** D19: the native language picker. */
export class NoemaLangNative extends WordsElement {
  static override properties = { ...WordsElement.properties, beforePick: { attribute: false } };
  /** called before the choice is stored (the home's question marks itself answered) */
  declare beforePick: (() => void) | null;
  #other = false;
  constructor() {
    super();
    this.beforePick = null;
  }

  #put(v: Parameters<NonNullable<NoemaLangNative['words']>['setNative']>[0]): void {
    this.beforePick?.();
    this.words?.setNative(v);
  }

  override render(): TemplateResult {
    const W = this.words,
      m: NativeModel | undefined = W?.settings()?.native;
    if (!W || !m) return html``;
    return html`<div class="lx-native">
      <select
        class="lx-nativesel"
        aria-label=${this.t('lang.native.label')}
        @change=${(e: Event) => {
          const v = (e.currentTarget as HTMLSelectElement).value;
          this.#other = v === '*';
          this.requestUpdate();
          if (v === '*') {
            void this.updateComplete.then(() => this.querySelector<HTMLInputElement>('.lx-nativeother input')?.focus());
            return;
          }
          if (v !== '=') this.#put(v ? { code: v } : null);
        }}
      >
        <option value="" ?selected=${m.value === ''}>${this.t('lang.native.none')}</option>
        ${m.langs.map(l => html`<option value=${l.code} ?selected=${m.value === l.code}>${l.label}</option>`)}
        ${m.other != null ? html`<option value="=" selected>${m.other}</option>` : nothing}
        <option value="*">${this.t('lang.native.other')}</option>
      </select>
      <div class="lx-nativeother" ?hidden=${!this.#other}>
        <input class="noema-input" aria-label=${this.t('lang.native.name')} placeholder=${this.t('lang.native.name')} />
        <select aria-label=${this.t('lang.native.type')}>
          ${m.types.map(t => html`<option value=${t.id}>${t.name}</option>`)}
        </select>
        <select aria-label=${this.t('lang.native.family')}>
          <option value="">${this.t('lang.native.familyUnknown')}</option>
          ${m.families.map(f => html`<option value=${f}>${f}</option>`)}
        </select>
        <button
          class="btn small"
          type="button"
          @click=${() => {
            const box = this.querySelector('.lx-nativeother'),
              name = box?.querySelector('input'),
              [type, fam] = [...(box?.querySelectorAll('select') ?? [])];
            const n = name?.value.trim() ?? '';
            if (!n) {
              name?.focus();
              return;
            }
            this.#put({ name: n, type: type?.value ?? '', ...(fam?.value ? { family: fam.value } : {}) });
          }}
        >
          ${this.t('lang.native.save')}
        </button>
      </div>
    </div>`;
  }
}

/** D19: the home's question “Your native language?”, asked once while it is not known (the card itself; “Later” puts it off). */
export class NoemaLangNativeAsk extends WordsElement {
  override connectedCallback(): void {
    super.connectedCallback();
    this.classList.add('lx-card', 'lx-native-ask');
    this.dataset['ask'] = 'native';
  }
  override render(): TemplateResult {
    const W = this.words;
    if (!W) return html``;
    return html`<b>🧭 ${this.t('lang.native.ask')}</b>
      <p class="tiny">${this.t('lang.native.askWhy')}</p>
      <noema-lang-native
        .words=${W}
        .port=${this.port}
        .beforePick=${() => {
          W.nativeLater();
        }}
      ></noema-lang-native>
      <button
        class="btn ghost small lx-nativelater"
        type="button"
        @click=${() => {
          W.nativeLater();
          this.remove();
        }}
      >
        ${this.t('lang.native.later')}
      </button>`;
  }
}

const LEVELS = ['native', 'C2', 'C1', 'B2', 'B1', 'A2'] as const;

/** ⚙️ the course's settings: the frame's panels. */
export class NoemaLangSettings extends WordsElement {
  static override properties = { ...WordsElement.properties, speech: { attribute: false }, claude: { attribute: false } };
  /** ⚙️ › 🎧 (<noema-lang-speech-settings>, lang-listen.ts) */
  declare speech: SpeechPort | null;
  /** the languages a package added (<noema-lang-added>, lang-claude.ts) */
  declare claude: ClaudePort | null;

  constructor() {
    super();
    this.speech = null;
    this.claude = null;
  }

  #panel(label: string, body: unknown): TemplateResult {
    return html`<section class="ns-panel lx-fpanel"><span class="ns-label">${label}</span>${body}</section>`;
  }

  #level(l: (typeof LEVELS)[number]): string {
    return l === 'native' ? this.t('lang.set.native') : l === 'C2' ? this.t('lang.set.c2') : l === 'A2' ? this.t('lang.set.a2') : l;
  }

  #knows(m: SettingsModel): TemplateResult {
    const W = this.words,
      k = m.knows;
    if (!W) return html``;
    const add = (e: Event): void => {
      const sel = e.currentTarget as HTMLSelectElement,
        v = sel.value;
      sel.value = '';
      if (v === '*') {
        const name = globalThis.prompt(this.t('lang.set.askName'));
        if (!name) {
          this.requestUpdate();
          return;
        }
        const type = globalThis.prompt(this.t('lang.set.askType'), 'agglutinating') ?? ''; // the answer is one of the four type codes
        const family = (globalThis.prompt(this.t('lang.set.askFamily', { families: k.families.join(', ') }), '') ?? '').trim();
        W.addKnown({ name, type: type.trim().toLowerCase(), ...(k.families.includes(family) ? { family } : {}) });
      } else if (v) W.addKnown({ code: v });
      this.requestUpdate();
    };
    return html`<div class="lx-knows">
      ${k.rows.map(
        r =>
          html`<div class="lx-setrow" data-know=${r.key}>
            <b>${r.name}</b>${r.inferred ? html`<span class="tiny"> ${this.t('lang.set.inferred', { what: r.inferred })}</span>` : nothing}
            <select
              aria-label=${this.t('lang.set.level')}
              @change=${(e: Event) => {
                W.setKnownLevel(r.key, (e.currentTarget as HTMLSelectElement).value);
              }}
            >
              ${LEVELS.map(l => html`<option value=${l} ?selected=${r.level === l}>${this.#level(l)}</option>`)}
            </select>
            <button
              class="btn ghost small"
              type="button"
              @click=${() => {
                W.removeKnown(r.key);
                this.requestUpdate();
              }}
            >
              ✕
            </button>
          </div>`,
      )}
      <select aria-label=${this.t('lang.set.addLang')} @change=${add}>
        <option value="">+ ${this.t('lang.set.addLangItem')}</option>
        ${k.langs.map(l => html`<option value=${l.code}>${l.label}</option>`)}
        <option value="*">${this.t('lang.set.otherLang')}</option>
      </select>
      <p class="tiny">${this.t('lang.set.knowsNote')}</p>
      <label class="lx-check"
        ><input
          type="checkbox"
          .checked=${k.aiNotes}
          @change=${(e: Event) => {
            W.setAiNotes((e.currentTarget as HTMLInputElement).checked);
          }}
        />
        ✨ ${this.t('lang.set.aiNotes')}</label
      >
    </div>`;
  }

  override render(): TemplateResult {
    const P = this.port,
      W = this.words,
      m = W?.settings();
    if (!P || !W || !m) return html``;
    const num = (label: string, key: 'batch' | 'minutes', min: number, max: number, value: number, def: number): TemplateResult =>
      html`<label class="lx-setrow"
        >${label}
        <input
          type="number"
          min=${min}
          max=${max}
          .value=${String(value)}
          @change=${(e: Event) => {
            const x = Math.max(min, Math.min(max, Number((e.currentTarget as HTMLInputElement).value) || def));
            W.setNumber(key, x);
          }}
      /></label>`;
    const tog = (label: string, key: 'marks' | 'translit' | 'pinyin'): TemplateResult =>
      html`<label class="lx-check"
        ><input
          type="checkbox"
          .checked=${m.toggles[key]}
          @change=${(e: Event) => {
            W.setToggle(key, (e.currentTarget as HTMLInputElement).checked);
          }}
        />
        ${label}</label
      >`;
    return html`<h1>${this.t('lang.shell.settings')}</h1>
      ${this.#panel(
        this.t('lang.set.studyNow'),
        html`<div class="lx-setrow lx-studylangs">
            ${m.study.map(
              l =>
                html`<label class="lx-check" data-lang=${l.code}
                  ><input
                    type="checkbox"
                    .checked=${l.on}
                    @change=${(e: Event) => {
                      const box = e.currentTarget as HTMLInputElement;
                      if (!W.setStudy(l.code, box.checked)) box.checked = true;
                    }}
                  />
                  ${l.flag} ${l.label}
                  ${
                    l.depth == null
                      ? nothing
                      : html`<select
                          aria-label=${this.t('lang.set.depthFor', { lang: l.name })}
                          @change=${(e: Event) => {
                            W.setDepth(l.code, Number((e.currentTarget as HTMLSelectElement).value));
                          }}
                        >
                          ${[1, 2, 3].map(d => html`<option value=${d} ?selected=${l.depth === d}>${this.t('lang.set.depth' + String(d))}</option>`)}
                        </select>`
                  }</label
                >`,
            )}
          </div>
          <p class="tiny lx-studynote">
            ${this.t(m.kept ? 'lang.study.keptNote' : 'lang.study.note')}
            <button
              class="btn ghost small lx-studyall"
              type="button"
              @click=${() => {
                W.studyAll();
              }}
            >
              ${this.t('lang.study.allApp')}
            </button>
          </p>`,
      )}
      ${this.#panel(
        this.t('lang.native.label'),
        html`<noema-lang-native .words=${W} .port=${P}></noema-lang-native>
          <p class="tiny">${this.t('lang.native.note')}</p>
          ${
            m.speaker
              ? html`<label class="lx-setrow"
                  >${this.t('lang.native.speaker')}
                  <select
                    class="lx-speaker"
                    @change=${(e: Event) => {
                      W.setSpeaker((e.currentTarget as HTMLSelectElement).value);
                    }}
                  >
                    <option value="">${this.t('lang.native.speakerAuto')}</option>
                    ${m.speaker.options.map(o => html`<option value=${o.code} ?selected=${m.speaker?.value === o.code}>${o.name}</option>`)}
                  </select></label
                >`
              : nothing
          }`,
      )}
      ${this.#panel(this.t('lang.set.knowAlready'), this.#knows(m))}
      ${this.#panel(
        this.t('lang.set.sessions'),
        html`${num(this.t('lang.set.batch'), 'batch', 3, 30, m.batch, 12)}
        ${num(this.t('lang.set.minutes'), 'minutes', 5, 120, m.minutes.value, m.minutes.def)}`,
      )}
      ${this.#panel(
        this.t('lang.set.readingHelp'),
        html`${tog(this.t('lang.set.marks'), 'marks')}${m.marks ?? nothing}${tog(this.t('lang.set.translit'), 'translit')}${tog(
          this.t('lang.set.pinyin'),
          'pinyin',
        )}`,
      )}
      ${this.#panel(
        this.t('lang.view.listen'),
        html`<noema-lang-speech-settings .port=${this.speech}></noema-lang-speech-settings>
          <p class="tiny">${this.t('lang.set.explainNote', { lang: m.explainName })}</p>`,
      )}
      <noema-lang-added .port=${this.claude}></noema-lang-added>`;
  }
}
