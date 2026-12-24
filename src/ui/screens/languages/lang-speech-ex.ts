/**
 * The speech exercises (docs/LANGUAGES.md §6.8, P9), one element for the six types langcore makes (speechItems):
 *   listen_pick     hear a word, choose it (written) or its meaning
 *   listen_tone     hear a Chinese syllable, choose its tone
 *   dictation       hear a word or a sentence, type it (lang-typein.ts); checked letter by letter against the stored text
 *   listen_meaning  hear a sentence, choose its meaning
 *   shadowing       hear it, say it after the voice (record yourself, play the voice and then you), self-graded
 *   speak           say it (the browser's recognizer; what it heard checked against the stored forms, three tries);
 *                   without a recognizer, or when the microphone is refused, it is shadowing
 *
 *   <noema-lang-speech-ex .port=${speechPort} .item=${item} @lang-ex-done=${e => …}></noema-lang-speech-ex>
 *
 * The answer is recorded as the old widgets did (SpeechPort.answered: langcore speechRecord), then `lang-ex-done` ({ ok }) is
 * sent once. The audio plays once when shown (▶ again, 🐢 slowly, r replays); without a voice the text can be read instead.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import { diffView, notesView, optionsView, type ExDone, type Opt } from './lang-script-ex.ts';
import type { NoemaLangTypein } from './lang-typein.ts';
import type { SpeechItem, SpeechPort, SpokenCheck } from '../../../ports/lang-screens/speech.ts';
import type { TypedCheck } from '../../../ports/lang-screens/script.ts';

/** The tones as options: “1st  ā  ˉ” (lang.speech.tone names the number). */
const TONE_MARKS: Readonly<Record<string, string>> = { 1: '  ā  ˉ', 2: '  á  ˊ', 3: '  ǎ  ˇ', 4: '  à  ˋ', 5: '  a  ·' };

export class NoemaLangSpeechEx extends NoemaScreen {
  static override properties = { port: { attribute: false }, item: { attribute: false } };
  declare port: SpeechPort | null;
  declare item: SpeechItem | null;
  #over = false;
  #ok = false;
  #picked: number | null = null;
  #fb: TemplateResult | typeof nothing = nothing;
  #opts: Opt[] = [];
  #nodes = new Map<string, Node>();
  #revealed = false;
  /** shadowing because there is no recognizer, or the microphone was refused */
  #shadow = false;
  // dictation
  #typed: TypedCheck | null = null;
  // speak
  #tries = 0;
  #listening = false;
  #heard: SpokenCheck | null = null;
  #note: TemplateResult | typeof nothing = nothing;
  // the recorder
  #rec: { stop(): Promise<string> } | null = null;
  #url: string | null = null;
  #recError = '';

  constructor() {
    super();
    this.port = null;
    this.item = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.#url) this.port?.release(this.#url);
  }

  override willUpdate(ch: Map<string, unknown>): void {
    const it = this.item,
      P = this.port;
    if (!ch.has('item') || !it || !P) return;
    this.#over = false;
    this.#picked = null;
    this.#nodes.clear();
    this.#shadow = it.type === 'shadowing' || (it.type === 'speak' && !P.canRecognize());
    const c = it.lang;
    if (it.type === 'listen_meaning') P.newWords(it);
    this.#opts = (it.options ?? []).map(o => ({
      label:
        it.type === 'listen_pick' && it.kind === 'hear_word'
          ? html`<noema-lang-word .port=${P} code=${c} text=${o} .sub=${false}></noema-lang-word>`
          : it.type === 'listen_tone'
            ? html`<span lang="zh-Latn-pinyin">${TONE_MARKS[o] ? this.t('lang.speech.tone', { t: o }) + (TONE_MARKS[o] ?? '') : o}</span>`
            : html`<span>${o}</span>`,
      ok: o === it.answer,
    }));
  }

  /** A node the course draws, once per place (a node can stand in one place only). */
  #node(key: string, make: () => Node): Node {
    let n = this.#nodes.get(key);
    if (!n) {
      n = make();
      this.#nodes.set(key, n);
    }
    return n;
  }

  /** The stored word or sentence of the item, in the place `key`. */
  #text(key: string): Node | string {
    const it = this.item,
      P = this.port;
    return it && P ? this.#node('text:' + key, () => P.text(it)) : '';
  }

  #end(ok: boolean, fb: TemplateResult | typeof nothing): void {
    const it = this.item;
    if (this.#over || !it) return;
    this.#over = true;
    this.#ok = ok;
    this.#fb = fb;
    // a speak item said after the voice (no recognizer) is recorded as the shadowing it became
    this.port?.answered(this.#shadow && it.type !== 'shadowing' ? { ...it, type: 'shadowing', from: 'speak' } : it, ok);
    this.requestUpdate();
    this.dispatchEvent(new CustomEvent<ExDone>('lang-ex-done', { detail: { ok }, bubbles: true, composed: true }));
  }

  #fbBox(...kids: unknown[]): TemplateResult {
    return html`<div class=${'lx-fb ' + (this.#ok ? 'ok' : 'bad')}>${this.#ok ? '✅ ' : '❌ '}${kids}</div>`;
  }

  #newLine(it: SpeechItem): TemplateResult | typeof nothing {
    const P = this.port;
    if (!P || !(it.unknown ?? []).length) return nothing;
    const words = P.newWords(it);
    return html`<div class="tiny lx-newwords">
      🆕
      ${words.map(
        (w, i) =>
          html`${i ? ' · ' : ''}<button
              class="btn ghost small"
              @click=${() => {
                P.openWord(it.lang, w.lex);
              }}
            >
              ${w.lemma}
            </button>
            = ${w.gloss}`,
      )}
    </div>`;
  }

  #player(it: SpeechItem, auto = true, reveal = true): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    const c = it.lang,
      name = P.langOf(c).name,
      voice = P.hasVoice(c);
    if (voice && auto && !this.hasUpdated)
      setTimeout(() => {
        if (this.isConnected) void P.say(c, it.say ?? '');
      }, 150);
    return html`<div class="row lx-player">
      <button
        type="button"
        class="btn primary lx-play"
        aria-label=${this.t('lang.speech.playIn', { lang: name })}
        @click=${() => {
          void P.say(c, it.say ?? '');
        }}
      >
        🔊 ${this.t('lang.speech.play')}
      </button>
      <button
        type="button"
        class="btn ghost small lx-slow"
        aria-label=${this.t('lang.speech.playSlowly')}
        @click=${() => {
          void P.say(c, it.say ?? '', true);
        }}
      >
        🐢 ${this.t('lang.speech.slowly')}
      </button>
      <span class="tiny lx-keyhint">${this.t('lang.speech.rAgain')}</span>
      ${
        voice
          ? nothing
          : html`<span class="tiny lx-novoice">🔇 ${this.t('lang.speech.noVoiceDot', { lang: name })} </span>${
                reveal
                  ? this.#revealed
                    ? html`<span class="lx-revealed">${this.#text('reveal')}</span>`
                    : html`<button
                        type="button"
                        class="btn ghost small lx-revealtxt"
                        @click=${() => {
                          this.#revealed = true;
                          this.requestUpdate();
                        }}
                      >
                        👁 ${this.t('lang.speech.readInstead')}
                      </button>`
                  : nothing
              }`
      }
    </div>`;
  }

  #choice(it: SpeechItem, cls: string, kind: string, head: TemplateResult, fb: () => TemplateResult): TemplateResult {
    return html`<div class=${'lx-ex ' + cls} data-kind=${kind} data-type=${it.type}>
      ${head}
      ${optionsView(this.#opts, this.#picked, i => {
        this.#picked = i;
        const ok = !!this.#opts[i]?.ok;
        this.#ok = ok;
        this.#end(ok, fb());
      })}
      ${this.#over ? this.#fb : nothing}
    </div>`;
  }

  #listenPick(it: SpeechItem): TemplateResult {
    const P = this.port,
      w = P?.lexOf(it.lang, it.lex ?? '');
    return this.#choice(
      it,
      'lx-exlisten',
      it.kind ?? '',
      html`<div class="lx-q">${it.ask}</div>
        ${this.#player(it)}`,
      () =>
        this.#fbBox(
          html`<noema-lang-word .port=${P} code=${it.lang} text=${w?.lemma ?? ''} lex=${it.lex ?? ''}></noema-lang-word>`,
          ' — ',
          w?.gloss ?? '',
        ),
    );
  }

  #listenTone(it: SpeechItem): TemplateResult {
    const P = this.port,
      w = P?.lexOf(it.lang, it.lex ?? '');
    return this.#choice(
      it,
      'lx-exlisten lx-extone',
      'tone',
      html`<div class="lx-q">${it.ask}</div>
        <div class="lx-prompt lx-tonechars" lang=${it.lang} dir="ltr">
          ${(it.chars ?? []).map((ch, i) => html`<span class=${i === it.at ? 'lx-tonehit' : 'lx-toneoff'}>${ch}</span>`)}
        </div>
        <div class="tiny">${it.gloss}</div>
        ${this.#player(it, true, false)}`,
      () =>
        this.#fbBox(
          html`<noema-lang-word .port=${P} code=${it.lang} text=${w?.lemma ?? ''} lex=${it.lex ?? ''}></noema-lang-word>`,
          html`<div class="tiny">${P?.inline(it.lang, it.why ?? '')}</div>`,
        ),
    );
  }

  #listenMeaning(it: SpeechItem): TemplateResult {
    return this.#choice(
      it,
      'lx-exlisten',
      it.kind ?? '',
      html`<div class="lx-q">${it.ask}</div>
        ${this.#player(it)}`,
      () =>
        this.#fbBox(
          this.#text('fb'),
          html`<div class="tiny">${typeof it.answer === 'string' || typeof it.answer === 'number' ? String(it.answer) : ''}</div>`,
          this.#newLine(it),
        ),
    );
  }

  #dictation(it: SpeechItem): TemplateResult {
    const P = this.port,
      c = it.lang;
    const finish = (ok: boolean, r: TypedCheck | null): void => {
      if (this.#over) return;
      const f = this.querySelector<NoemaLangTypein>('noema-lang-typein');
      if (f) f.input.disabled = true;
      this.#typed = r;
      this.#ok = ok;
      this.#end(
        ok,
        this.#fbBox(
          this.#text('fb'),
          ' — ',
          it.kind === 'word' ? (P?.lexOf(c, it.lex ?? '').gloss ?? '') : (it.gloss ?? ''),
          notesView(r),
          ok && r?.how === 'variant' ? html`<div class="tiny">${this.t('lang.speech.variant')}</div>` : nothing,
        ),
      );
    };
    const check = (v: string): void => {
      if (this.#over || !v.trim() || !P) return;
      const r = P.checkDictation(c, it, v);
      finish(r.ok, r);
    };
    return html`<div class="lx-ex lx-exdict" data-kind=${it.kind ?? ''} data-type=${it.type}>
      <div class="lx-q">✍️ ${this.t(it.kind === 'word' ? 'lang.speech.dictWord' : 'lang.speech.dictSentence')}</div>
      ${it.hint ? html`<div class="tiny lx-hint">${this.t('lang.speech.meaning')} ${it.hint}</div>` : nothing} ${this.#newLine(it)}
      ${this.#player(it, true, false)}
      <noema-lang-typein
        .port=${P}
        code=${c}
        placeholder=${this.t('lang.speech.typeHeard')}
        ?autofocus=${true}
        .onEnter=${check}
      ></noema-lang-typein>
      <div class="lx-diff" lang=${c} dir=${P?.inputDir(c) ?? 'ltr'}>
        ${this.#typed?.diff?.length ? diffView(this.#typed, (k, p) => this.t(k, p)) : nothing}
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
            finish(false, null);
          }}
        >
          ${this.t('lang.ex.showMe')}
        </button>
      </div>
      ${this.#over ? this.#fb : nothing}
    </div>`;
  }

  #recorder(it: SpeechItem): TemplateResult {
    const P = this.port;
    if (!P?.canRecord())
      return html`<div class="lx-rec row"><span class="tiny lx-norec">🎙️ ${this.t('lang.speech.noRecording')}</span></div>`;
    const recording = !!this.#rec;
    return html`<div class="lx-rec row" data-recorded=${this.#url ? '1' : nothing}>
      <button
        type="button"
        class=${'btn small lx-recbtn' + (recording ? ' on' : '')}
        ?disabled=${!!this.#recError}
        @click=${async () => {
          if (this.#rec) {
            const r = this.#rec;
            this.#rec = null;
            const url = await r.stop();
            if (this.#url) P.release(this.#url);
            this.#url = url;
            this.requestUpdate();
            return;
          }
          try {
            this.#rec = await P.startRecording();
          } catch (e) {
            this.#recError = e instanceof Error ? e.name || e.message : String(e);
          }
          this.requestUpdate();
        }}
      >
        ${
          recording ? '⏹ ' + this.t('lang.sess.stop') : '🎙️ ' + this.t(this.#url ? 'lang.speech.recordAgain' : 'lang.speech.recordYourself')
        }
      </button>
      <audio
        class="lx-mine"
        controls
        ?hidden=${!this.#url}
        aria-label=${this.t('lang.speech.yourRecording')}
        src=${this.#url ?? nothing}
      ></audio>
      <button
        type="button"
        class="btn small lx-both"
        ?hidden=${!this.#url}
        @click=${async () => {
          await P.say(it.lang, it.say ?? '');
          const a = this.querySelector<HTMLAudioElement>('audio.lx-mine');
          if (!a) return;
          try {
            a.currentTime = 0;
            await a.play();
          } catch (e) {
            P.toast('🎙️ ' + String(e instanceof Error ? e.message : e));
          }
        }}
      >
        ▶ ${this.t('lang.speech.voiceThenYou')}
      </button>
      ${this.#recError ? html`<span class="tiny lx-norec">🎙️ ${this.t('lang.speech.noMic', { err: this.#recError })}</span>` : nothing}
    </div>`;
  }

  #shadowing(it: SpeechItem): TemplateResult {
    const fromSpeak = it.type === 'speak' || it.from === 'speak';
    const fin = (ok: boolean): void => {
      this.#ok = ok;
      this.#end(ok, nothing);
    };
    return html`<div class="lx-ex lx-exshadow" data-kind=${it.kind ?? ''} data-type="shadowing" data-from=${fromSpeak ? 'speak' : nothing}>
      <div class="lx-q">🗣️ ${this.t(fromSpeak ? 'lang.speech.shadowNoSR' : 'lang.speech.shadowAsk')}</div>
      <div class="lx-prompt">${this.#text('prompt')}</div>
      <div class="tiny">${it.gloss ?? ''}</div>
      ${this.#newLine(it)} ${this.#player(it, true, false)} ${this.#recorder(it)}
      <div class="row lx-selfgrade">
        <span class="lx-badge reg">🙋 ${this.t('lang.speech.selfGraded')}</span>
        <button
          class="btn small lx-good"
          ?disabled=${this.#over}
          @click=${() => {
            fin(true);
          }}
        >
          ✓ ${this.t('lang.speech.closeToVoice')}
        </button>
        <button
          class="btn ghost small lx-notyet"
          ?disabled=${this.#over}
          @click=${() => {
            fin(false);
          }}
        >
          ✗ ${this.t('lang.script.notYet')}
        </button>
      </div>
    </div>`;
  }

  async #listen(it: SpeechItem): Promise<void> {
    const P = this.port;
    if (this.#over || !P) return;
    this.#listening = true;
    this.#heard = null;
    this.#note = nothing;
    this.requestUpdate();
    try {
      const alts = await P.hear(it.lang);
      this.#listening = false;
      if (!alts.length) {
        this.#note = html`<div class="tiny lx-nothing">${this.t('lang.speech.nothingHeard')}</div>`;
        this.requestUpdate();
        return;
      }
      const r = P.checkSpoken(it.lang, it, alts);
      this.#tries++;
      this.#heard = r;
      if (r.ok || this.#tries >= 3) this.#speakEnd(it, r.ok);
      else this.#note = html`<div class="tiny lx-again">❌ ${this.t('lang.speech.notQuite', { n: 3 - this.#tries })}</div>`;
    } catch (e) {
      this.#listening = false;
      const msg = e instanceof Error ? e.message : String(e);
      if (/not-allowed|service-not-allowed|no-recognition|audio-capture/.test(msg)) this.#shadow = true;
      else this.#note = html`<div class="tiny lx-nothing">${msg === 'no-speech' ? this.t('lang.speech.nothingHeard') : '⚠️ ' + msg}</div>`;
    }
    this.requestUpdate();
  }

  #speakEnd(it: SpeechItem, ok: boolean): void {
    this.#ok = ok;
    this.#end(
      ok,
      this.#fbBox(this.#text('fb'), ' — ', it.gloss ?? '', html`<div class="tiny">${this.t('lang.speech.checkedHeard')}</div>`),
    );
  }

  #speak(it: SpeechItem): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    const c = it.lang,
      dir = P.inputDir(c),
      produce = it.mode === 'produce',
      concept = it.lex ? P.lexOf(c, it.lex).concept : null,
      r = this.#heard;
    return html`<div class="lx-ex lx-exspeak" data-kind=${it.kind ?? ''} data-type="speak" data-mode=${it.mode ?? ''}>
      <div class="lx-q">🎤 ${produce ? this.t('lang.speech.sayIn', { lang: P.langOf(c).name }) : this.t('lang.speech.sayAloud')}</div>
      ${
        produce
          ? html`<div class="lx-prompt lx-meaning">
              ${concept ? this.#node('pic', () => P.picture(concept, 'lx-exemoji')) : ''} ${it.gloss}
            </div>`
          : html`<div>
              <div class="lx-prompt">${this.#text('prompt')}</div>
              <div class="tiny">${it.gloss ?? ''}</div>
            </div>`
      }
      ${this.#newLine(it)} ${!produce && P.hasVoice(c) ? this.#player(it, false, false) : nothing}
      <div class="row">
        <button
          type="button"
          class="btn primary lx-mic"
          ?disabled=${this.#over || this.#listening}
          @click=${() => {
            void this.#listen(it);
          }}
        >
          ${this.#listening ? '… ' + this.t('lang.speech.listening') : '🎤 ' + this.t('lang.speech.speak')}
        </button>
        <button
          type="button"
          class="btn ghost small lx-giveup"
          ?disabled=${this.#over}
          @click=${() => {
            if (!this.#over) this.#speakEnd(it, false);
          }}
        >
          ${this.t('lang.ex.showMe')}
        </button>
      </div>
      <div class="lx-heardbox">
        ${
          r
            ? html`<div class="lx-heard">
                <span class="tiny">${this.t('lang.speech.heard')} </span>“<noema-lang-word
                  .port=${P}
                  code=${c}
                  text=${r.heard || '…'}
                  .sub=${false}
                ></noema-lang-word
                >”
                <div class="lx-heardwords" lang=${c} dir=${dir}>
                  ${P.heardTokens(it).map((t, i) => html`<span class=${'lx-hw ' + (r.matched[i] ? 'ok' : 'miss')}>${t}</span>`)}
                </div>
              </div>`
            : nothing
        }
        ${this.#note}
      </div>
      <div class="tiny lx-srnote">${this.t('lang.speech.srNote')}</div>
      ${this.#over ? this.#fb : nothing}
    </div>`;
  }

  override render(): TemplateResult {
    const it = this.item;
    if (!this.port || !it) return html``;
    if (this.#shadow) return this.#shadowing(it);
    switch (it.type) {
      case 'listen_pick':
        return this.#listenPick(it);
      case 'listen_tone':
        return this.#listenTone(it);
      case 'dictation':
        return this.#dictation(it);
      case 'listen_meaning':
        return this.#listenMeaning(it);
      case 'speak':
        return this.#speak(it);
      default:
        return this.#shadowing(it);
    }
  }
}
