/**
 * 🎧 Listening and speaking (docs/LANGUAGES.md §3.9, §6.8, §8, P9), as the frame shows them:
 *
 *   <noema-lang-listen .port=${speechPort} code="de" aspect="listening"></noema-lang-listen>     #/listen/<code>[/<set>]
 *      what this device can do (its voice for the language, recognition, recording), "I can't listen / speak now" undone,
 *      the sets (🔊 hear and choose, 👂 sentences, ✍️ dictation, 🗣️ shadowing, 🎤 say it, 🎵 tones) with how many are ready;
 *      the aspects Listening and Speaking show their own sets; a set's address runs it
 *   <noema-lang-speech-settings .port=${speechPort}></noema-lang-speech-settings>
 *      ⚙️ Settings › 🎧: a voice per language, the speed, auto-play of new words, "I can't listen / speak now" (today)
 *   <noema-lang-read-aloud .port=${speechPort} code="de"></noema-lang-read-aloud>
 *      the reader's "the whole text": each sentence in turn, marked while it is said; again: stop
 *   <noema-lang-speakers .port=${speechPort}></noema-lang-speakers>
 *      no box: a 🔊 after every foreign word, example and bank sentence the course shows (outside exercises; inside them
 *      only in the intro and the feedback), what it says the stored text; r replays an exercise's audio
 */
import { html, nothing, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import { rail } from './lang-drills.ts';
import type { ListenLane, SpeechPort, SpeechSettings } from '../../../ports/lang-screens/speech.ts';

/** 🎧 the lane of a language. */
export class NoemaLangListen extends NoemaScreen {
  static override properties = { port: { attribute: false }, code: { type: String }, aspect: { type: String } };
  declare port: SpeechPort | null;
  declare code: string;
  /** listening, speaking (the aspect's page), a set's id (it runs), or '' */
  declare aspect: string;
  #m: ListenLane | null = null;
  #ready = false;

  constructor() {
    super();
    this.port = null;
    this.code = '';
    this.aspect = '';
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const P = this.port;
    if (!P) return;
    this.#m = P.lane(this.code, this.#aspect());
    void P.ready().then(() => {
      if (!this.isConnected) return;
      const set = this.aspect && !this.#aspect() ? this.aspect : null;
      const code = this.#m?.lang.code ?? this.code;
      if (set) {
        P.runSet(code, set);
        return;
      }
      this.#m = P.lane(code, this.#aspect());
      this.#ready = true;
      this.requestUpdate();
    });
  }

  #aspect(): string | null {
    return this.aspect === 'listening' || this.aspect === 'speaking' ? this.aspect : null;
  }

  override render(): TemplateResult {
    const P = this.port,
      m = this.#m;
    if (!P || !m) return html``;
    const c = m.lang.code;
    const head = html`<h1>
        ${this.t(m.aspect ? 'lang.aspect.' + m.aspect : 'lang.view.listen')}<span class="tiny"> · ${m.lang.flag} ${m.lang.label}</span>
      </h1>
      ${rail(m.rail, x => {
        P.setLang(x);
      })}`;
    if (!this.#ready)
      return html`${head}
        <p class="tiny lx-loading">… ${this.t('lang.listen.looking')}</p>`;
    const again = (fn: () => void): void => {
      fn();
      this.#m = P.lane(c, this.#aspect());
      this.requestUpdate();
    };
    return html`${head}
      <div class="lx-callout k-key lx-devline">
        <div>
          ${
            m.voice
              ? '🔊 ' + this.t('lang.listen.voice', { name: m.voice.name, tag: m.voice.tag })
              : '🔇 ' + this.t('lang.listen.noVoiceLane', { lang: m.lang.name })
          }
        </div>
        <div>🎤 ${this.t(m.recognize ? 'lang.listen.srYes' : 'lang.listen.srNo')}</div>
        <div>🎙️ ${this.t(m.record ? 'lang.listen.recYes' : 'lang.listen.recNo')}</div>
      </div>
      ${
        m.noListen
          ? html`<p class="lx-note lx-offnote">
              ${this.t('lang.listen.choseNoListen')}
              <button
                class="btn small"
                @click=${() => {
                  again(() => {
                    P.setNoListen(false);
                  });
                }}
              >
                ${this.t('lang.listen.canListen')}
              </button>
            </p>`
          : nothing
      }
      ${
        m.noSpeak
          ? html`<p class="lx-note lx-offnote">
              ${this.t('lang.listen.choseNoSpeak')}
              <button
                class="btn small"
                @click=${() => {
                  again(() => {
                    P.setNoSpeak(false);
                  });
                }}
              >
                ${this.t('lang.listen.canSpeak')}
              </button>
            </p>`
          : nothing
      }
      <div class="lx-lanegrid">
        ${m.sets.map(
          s =>
            html`<button
              class="lx-lanecard"
              data-set=${s.id}
              ?disabled=${!s.n}
              @click=${() => {
                P.go(`#/listen/${c}/${s.id}`);
              }}
            >
              <span class="lx-laneicon">${s.icon}</span><b>${s.title}</b><span class="tiny">${s.what}</span
              ><span class="tiny lx-lanen"
                >${
                  s.n
                    ? this.t('lang.write.ready', { n: s.n })
                    : s.needsVoice
                      ? this.t('lang.listen.needsVoice')
                      : this.t('lang.write.learnMore')
                }</span
              >
            </button>`,
        )}
      </div>
      <p class="tiny">
        ⚙️ ${this.t('lang.listen.settingsHint')}
        <button
          class="btn ghost small"
          @click=${() => {
            P.go('#/settings');
          }}
        >
          ${this.t('lang.shell.settings')}
        </button>
      </p>`;
  }
}

/** ⚙️ Settings › 🎧. */
export class NoemaLangSpeechSettings extends NoemaScreen {
  static override properties = { port: { attribute: false } };
  declare port: SpeechPort | null;
  #stop: (() => void) | null = null;

  constructor() {
    super();
    this.port = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const P = this.port;
    if (!P) return;
    const redraw = (): void => {
      if (!this.contains(document.activeElement)) this.requestUpdate(); // not while the learner is choosing
    };
    this.#stop = P.onVoices(redraw);
    void P.ready().then(redraw);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#stop?.();
    this.#stop = null;
  }

  #check(key: string, label: string, on: boolean, set: (on: boolean) => void): TemplateResult {
    return html`<label class="lx-check" data-key=${key}
      ><input
        type="checkbox"
        .checked=${on}
        @change=${(e: Event) => {
          set((e.target as HTMLInputElement).checked);
        }}
      />
      ${label}</label
    >`;
  }

  override render(): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    const s: SpeechSettings = P.settings();
    return html`<div class="lx-speechset">
      ${s.synth ? nothing : html`<p class="tiny">🔇 ${this.t('lang.listen.noSynth')}</p>`}
      ${s.langs.map(
        l =>
          html`<label class="lx-setrow"
            >${l.flag} ${l.label} — ${this.t('lang.listen.voiceLabel')}
            ${
              l.voices.length
                ? html`<select
                    data-lang=${l.code}
                    class="lx-voicesel"
                    aria-label=${this.t('lang.listen.voiceFor', { lang: l.name })}
                    @change=${(e: Event) => {
                      P.setVoice(l.code, (e.target as HTMLSelectElement).value);
                    }}
                  >
                    <option value="">
                      ${l.voices[0] ? this.t('lang.listen.automaticWith', { name: l.voices[0].name }) : this.t('lang.listen.automatic')}
                    </option>
                    ${l.voices.map(v => html`<option value=${v.name} ?selected=${v.name === l.voice}>${v.name} · ${v.lang}</option>`)}
                  </select>`
                : html`<span class="tiny lx-novoice">🔇 ${this.t('lang.listen.noneHere', { tag: l.tag })}</span>`
            }</label
          >`,
      )}
      <label class="lx-setrow"
        >${this.t('lang.listen.speed')}
        <select
          class="lx-ratesel"
          aria-label=${this.t('lang.listen.speedLabel')}
          @change=${(e: Event) => {
            P.setRate((e.target as HTMLSelectElement).value === 'slow' ? 'slow' : 'normal');
          }}
        >
          <option value="normal" ?selected=${s.rate === 'normal'}>${this.t('lang.listen.normal')}</option>
          <option value="slow" ?selected=${s.rate === 'slow'}>${this.t('lang.listen.slow')}</option>
        </select></label
      >
      ${this.#check('autoplay', this.t('lang.listen.autoplay'), s.autoplay, x => {
        P.setAutoplay(x);
      })}
      ${this.#check('noListen', this.t('lang.listen.noListen'), s.noListen, x => {
        P.setNoListen(x);
      })}
      ${this.#check('noSpeak', this.t('lang.listen.noSpeak'), s.noSpeak, x => {
        P.setNoSpeak(x);
      })}
      <p class="tiny">
        🎤 ${this.t(s.recognize ? 'lang.listen.srAvail' : 'lang.listen.srNone')} ${s.record ? '🎙️ ' + this.t('lang.listen.recNever') : ''}
      </p>
    </div>`;
  }
}

/** 🔊 the whole text of the reader: each sentence once, in order. */
export class NoemaLangReadAloud extends NoemaScreen {
  static override properties = { port: { attribute: false }, code: { type: String } };
  declare port: SpeechPort | null;
  declare code: string;
  #job: { stop: boolean } | null = null;

  constructor() {
    super();
    this.port = null;
    this.code = '';
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.#job) this.#job.stop = true;
  }

  async #read(): Promise<void> {
    const P = this.port;
    if (!P) return;
    if (this.#job) {
      this.#job.stop = true;
      this.#job = null;
      P.cancel();
      this.requestUpdate();
      return;
    }
    const job = (this.#job = { stop: false });
    this.requestUpdate();
    // each sentence once, in order: the sentence itself, or inside the span that glues a short one to its 🔊
    const doc = this.ownerDocument;
    for (const el of doc.querySelectorAll<HTMLElement>(
      '.lx-reader .lx-rsent > [data-say], .lx-reader .lx-rsent > .lx-spkglue > [data-say]',
    )) {
      if (this.#job !== job || !this.isConnected) break;
      el.classList.add('lx-reading');
      const ok = await P.say(this.code, el.dataset['say'] ?? '');
      el.classList.remove('lx-reading');
      if (!ok) break;
    }
    if (this.#job === job) {
      this.#job = null;
      this.requestUpdate();
    }
  }

  override render(): TemplateResult {
    return html`<div class="row lx-readaloud">
      <button
        class="btn small lx-readall"
        @click=${() => {
          void this.#read();
        }}
      >
        ${this.#job ? '⏹ ' + this.t('lang.sess.stop') : '🔊 ' + this.t('lang.speech.wholeText')}
      </button>
    </div>`;
  }
}

/** Where no 🔊 goes: controls, an exercise's options and tiles, inputs, the tutor, a hidden column, readings. */
const SKIP =
  'button, .lx-opts, .lx-opt, select, option, label, .lx-tile, .lx-tile1, .lx-slot, .lx-tiles, .lx-kbd, .lx-cands, .lx-tutor, [data-nospeak], .lx-hidecol, .lx-input, header, .lx-tmsg, .lx-diff, .lx-roman'; // i18n-ignore (selectors)
/** Inside an exercise only these parts: never on a prompt it would give away. */
const IN_STAGE = '.lx-fb, .lx-ref, .lx-intro, .lx-readtext, .lx-gram, .lx-typology, .lx-overview'; // i18n-ignore (selectors)
/** A word or a short phrase (up to this many characters) stays on one line with its 🔊; a longer text may wrap before it. */
const GLUE_MAX = 24;
/** Wide characters (Chinese, Japanese, Korean, full-width forms) take about two Latin letters' room on a line. */
const WIDE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/;
/** The room a text takes on a line, in Latin letters (a phone's line holds a glued run of 24 of them, not 24 Chinese characters). */
const lineRoom = (text: string): number => Array.from(text.trim()).reduce((n, ch) => n + (WIDE.test(ch) ? 2 : 1), 0);

/** The 🔊 of the page: decorates what the course draws, speaks on a click (one listener for all, so a re-drawn 🔊 works). */
export class NoemaLangSpeakers extends NoemaScreen {
  static override properties = { port: { attribute: false } };
  declare port: SpeechPort | null;
  #obs: MutationObserver | null = null;
  #pending = false;
  #click = (e: Event): void => {
    const b = (e.target as Element | null)?.closest<HTMLElement>('.lx-spk');
    const P = this.port;
    if (!b || !P) return;
    e.stopPropagation();
    e.preventDefault();
    const c = b.dataset['lang'] ?? '';
    void P.say(c, b.dataset['text'] ?? '').then(ok => {
      if (!ok && !P.hasVoice(c)) this.#mute(c);
    });
  };
  #key = (e: KeyboardEvent): void => {
    const tag = this.ownerDocument.activeElement?.tagName ?? '';
    if (e.key !== 'r' || e.ctrlKey || e.metaKey || e.altKey || /input|textarea|select/i.test(tag)) return;
    const b = this.ownerDocument.querySelector<HTMLElement>('.lx-stage .lx-play');
    if (b) {
      e.preventDefault();
      b.click();
    }
  };

  constructor() {
    super();
    this.port = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'none';
    const doc = this.ownerDocument;
    doc.addEventListener('click', this.#click, true);
    doc.addEventListener('keydown', this.#key);
    this.#obs = new MutationObserver(() => {
      if (this.#pending) return;
      this.#pending = true;
      queueMicrotask(() => {
        this.#pending = false;
        this.decorate(doc.body);
      });
    });
    this.#obs.observe(doc.documentElement, { childList: true, subtree: true });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    const doc = this.ownerDocument;
    doc.removeEventListener('click', this.#click, true);
    doc.removeEventListener('keydown', this.#key);
    this.#obs?.disconnect();
    this.#obs = null;
  }

  /** No voice for the language: its 🔊 say so (🔇). */
  #mute(c: string): void {
    for (const b of this.ownerDocument.querySelectorAll<HTMLElement>(`.lx-spk[data-lang="${c}"]`)) {
      b.title = this.t('lang.speech.noVoice', { lang: this.port?.speakable(c)?.label ?? c });
      b.classList.add('lx-mute');
    }
  }

  /** A 🔊 after each text of `root` that has none yet (the texts carry data-say: the stored text, not the faded display). */
  decorate(root: Element): void {
    const P = this.port,
      doc = this.ownerDocument;
    if (!P) return;
    for (const el of root.querySelectorAll<HTMLElement>('[data-say]:not([data-spk]), .lx-ow:not([data-spk])')) {
      el.dataset['spk'] = '1';
      if (el.closest(SKIP) || el.parentElement?.closest('[data-say]')) continue;
      if (el.dataset['inline'] && !el.parentElement?.closest('.lx-extext')) continue;
      if (el.closest('.lx-stage') && !el.closest(IN_STAGE)) continue;
      const l = el.dataset['sayl'] ?? el.getAttribute('lang') ?? '';
      if (!l || /-latn/i.test(l)) continue;
      const lang = P.speakable(l);
      const text = el.dataset['say'] ?? el.textContent;
      if (!lang || !text.trim()) continue;
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'lx-spk';
      b.dataset['lang'] = lang.code;
      b.dataset['text'] = text;
      b.title = this.t('lang.speech.listen', { lang: lang.label }); // the icon is the CSS's (::before)
      b.setAttribute('aria-label', b.title);
      // the room of what is shown (a reading drawn beside each word, as Mandarin's pinyin, makes it longer than the text said)
      if (Math.max(lineRoom(text), lineRoom(el.textContent)) > GLUE_MAX) {
        el.after(b);
        continue;
      }
      // a word or a short phrase and its 🔊 in one span that does not wrap: 🔊 never ends up alone on the next line
      const glue = doc.createElement('span');
      glue.className = 'lx-spkglue';
      el.replaceWith(glue);
      glue.append(el, b);
    }
  }

  override render(): TemplateResult {
    return html``;
  }
}
