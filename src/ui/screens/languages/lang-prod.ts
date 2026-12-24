/**
 * Production and reading (docs/LANGUAGES.md §6.5, §8 Tutor), drawn as the frame shows them:
 *
 *   <noema-lang-write .port=${polyProd} .course=${coursePort} code="de" set=""></noema-lang-write>
 *      #/write/<code>: the seven writing sets; #/write/<code>/<set>: a run of one set
 *   <noema-lang-read .port=${polyProd} .course=${coursePort} code="zh" text=""></noema-lang-read>
 *      #/read/<code>: the graded texts (and ✨ one by the AI); #/read/<code>/<text>: the text, tap a word, 👁 a meaning
 *   <noema-lang-prodrun .port .course .model=${ProdRunModel}></noema-lang-prodrun>
 *      a run of production items (a writing set, the questions on a text, a set of the speech lane)
 *   <noema-lang-tutor .port .course></noema-lang-tutor>
 *      🎓 the tutor's drawer, one on the page (tutorDrawer): over the page, Esc closes it
 *   <noema-lang-tutorrow .port .course .ctx=${{ lang, node }} .intents=${['quiz', 'chat']}></noema-lang-tutorrow>
 *      the tutor's intents for a page as a row of buttons (outside the frame: under a lesson's head)
 *
 * Every AI answer is the learner's own key's (the key help says how to add one); its text is checked against the course.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CoursePort, RailModel } from './course-port.ts';
import type { MessageParams } from '../../../ports/i18n.ts';
import type { SpeechPort } from '../../../ports/lang-screens/speech.ts';
import { rail } from './lang-drills.ts';
import { longHint, mixedTpl, PolyScreen, RunScreen, sentenceTpl, tidyNewWords, wordsNoteTpl } from './lang-poly.ts';
import type {
  AiReadText,
  PolyItem,
  PolyProdPort,
  ProdRunModel,
  ReadText,
  TutorCtx,
  TutorModel,
  TutorMsg,
} from '../../../ports/lang-screens/polyprod.ts';

/** The rail of the page's languages; in the frame (the strip picks) the row stays, empty. */
const railOrRow = (r: RailModel | null, pick: (code: string) => void): TemplateResult =>
  r ? html`${rail(r, pick)}` : html`<div class="row"></div>`;

const KEY_URL = 'https://aistudio.google.com/apikey';
const INTENT_SIGN: Readonly<Record<string, string>> = { explain: '📘', compare: '⇄', quiz: '❓', chat: '💬' };

/** The tutor's drawer of this page (made once, on the body: it stays over the page while the course redraws). */
export function tutorDrawer(doc: Document, port: PolyProdPort, course: CoursePort): NoemaLangTutor {
  let el = doc.querySelector<NoemaLangTutor>('noema-lang-tutor');
  if (!el) {
    const made = doc.createElement('noema-lang-tutor');
    if (!(made instanceof NoemaLangTutor)) throw new Error('noema-lang-tutor is not defined (defineArea5)');
    el = made;
    doc.body.append(el);
  }
  el.port = port;
  el.course = course;
  return el;
}

/** Opens the tutor (its drawer on the page first). */
export function openTutor(doc: Document, port: PolyProdPort, course: CoursePort, ctx: TutorCtx): void {
  tutorDrawer(doc, port, course);
  port.openTutor(ctx);
}

/** 🔑 how to add a key, where an AI button cannot work yet (the Gemini key stays on this device). */
export class KeyHelp {
  saved = false;
  private readonly host: { requestUpdate(): void };
  constructor(host: { requestUpdate(): void }) {
    this.host = host;
  }

  tpl(P: Pick<PolyProdPort, 'saveKey'>, t: (k: string, p?: MessageParams) => string, onSaved?: () => void): TemplateResult {
    if (this.saved) return html`<div class="tiny lx-keyok">✅ ${t('lang.prod.keySaved')}</div>`;
    const how = t('lang.prod.keyHow', { link: '\u0000' }).split('\u0000');
    const save = (e: Event): void => {
      const inp = (e.currentTarget as HTMLElement).parentElement?.querySelector('input'),
        v = inp?.value.trim() ?? '';
      if (!v) {
        inp?.focus();
        return;
      }
      P.saveKey(v);
      this.saved = true;
      this.host.requestUpdate();
      onSaved?.();
    };
    return html`<div class="lx-callout k-tip lx-keyhelp">
      <b>🔑 ${t('lang.prod.keyNeeded')} </b>${how[0]}<a href=${KEY_URL} target="_blank" rel="noopener">aistudio.google.com/apikey</a
      >${how[1] ?? ''}
      <div class="row">
        <input
          class="noema-input lx-keyin"
          type="password"
          placeholder=${t('lang.prod.keyPlaceholder')}
          autocomplete="off"
          aria-label=${t('lang.prod.keyLabel')}
        />
        <button class="btn small primary" type="button" @click=${save}>${t('lang.prod.keySave')}</button>
      </div>
    </div>`;
  }
}

/* ---------- ✍️ the writing lane ---------- */
export class NoemaLangWrite extends PolyScreen {
  static override properties = { ...PolyScreen.properties, code: { type: String }, set: { type: String } };
  declare code: string;
  declare set: string;
  readonly #key = new KeyHelp(this);

  constructor() {
    super();
    this.code = '';
    this.set = '';
  }

  override render(): TemplateResult {
    const P = this.port,
      C = this.course;
    if (!P || !C) return html``;
    if (this.set) {
      const run = P.writeSet(this.code, this.set);
      if (run) return html`<noema-lang-prodrun .port=${P} .course=${C} .model=${run}></noema-lang-prodrun>`;
    }
    const m = P.writeLane(this.code),
      c = m.lang.code,
      help = this.t('lang.write.help', { n: m.known });
    return html`<h1>
        ${this.t('lang.view.write')}<span class="tiny"> · ${m.lang.flag} ${m.lang.label}</span
        >${longHint(help) ? html` ${C.hint(help)}` : nothing}
      </h1>
      ${railOrRow(P.laneRail(c, '#/write/'), x => {
        P.pickLang(x, '#/write/');
      })}
      ${longHint(help) ? nothing : html`<p class="tiny">${help}</p>`}
      ${
        P.aiReady() && !this.#key.saved
          ? nothing
          : this.#key.tpl(
              P,
              (k, p) => this.t(k, p),
              () => {
                this.requestUpdate();
              },
            )
      }
      <div class="lx-lanegrid">
        ${m.sets.map(
          s =>
            html`<button
              class="lx-lanecard"
              type="button"
              data-set=${s.id}
              ?disabled=${!s.n}
              @click=${() => {
                C.go(`#/write/${c}/${s.id}`);
              }}
            >
              <span class="lx-laneicon">${s.icon}</span><b>${s.title}</b><span class="tiny">${s.what}</span
              ><span class="tiny lx-lanen">${s.n ? this.t('lang.write.ready', { n: s.n }) : this.t('lang.write.learnMore')}</span>
            </button>`,
        )}
      </div>
      <div class="row">
        <button
          class="btn small"
          type="button"
          @click=${() => {
            openTutor(this.ownerDocument, P, C, { lang: c, intent: 'chat' });
          }}
        >
          ${this.t('lang.tutor.intent.chat')}
        </button>
      </div>`;
  }
}

/* ---------- a run of production items ---------- */
export class NoemaLangProdRun extends RunScreen {
  static override properties = { ...RunScreen.properties, model: { attribute: false } };
  declare model: ProdRunModel | null;

  constructor() {
    super();
    this.model = null;
    this.wrapCurrent = true;
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('model') && this.model) this.start(this.model.items);
  }

  /** Draw at once (a caller of the older runtime reads the page right after it starts a run). */
  drawNow(): void {
    this.performUpdate();
  }

  protected record(it: PolyItem, ok: boolean): void {
    this.port?.prodRecord(it, ok);
  }

  protected which(it: PolyItem): TemplateResult {
    return html`${this.port?.langLabel(it.lang) ?? it.lang}`;
  }

  protected result(): TemplateResult {
    const m = this.model,
      P = this.port,
      C = this.course;
    if (!m || !P || !C) return html``;
    const wrong = this.items.length - this.right;
    return html`<div class="lx-result">
      <h2>${this.t('lang.prod.done')}</h2>
      <p>${this.t('lang.prod.stats', { right: this.right, wrong })}</p>
      ${tidyNewWords(P.newWords()) ?? nothing}
      <div class="row">
        <button
          class="btn primary"
          type="button"
          @click=${() => {
            C.go(m.back);
          }}
        >
          ${this.uiDir === 'rtl' ? '→' : '←'} ${this.t('lang.card.back')}
        </button>
        <button
          class="btn"
          type="button"
          @click=${() => {
            C.go('#/');
          }}
        >
          ${this.t('lang.home.map')}
        </button>
      </div>
    </div>`;
  }

  override render(): TemplateResult {
    const m = this.model,
      P = this.port,
      C = this.course;
    if (!m || !P || !C) return html``;
    const stop = (): void => {
      P.save(true);
      C.go(m.back);
    };
    return html`<div class="lx-session lx-prodrun" data-lang=${m.lang}>
      ${this.bar(m.title, stop)}
      ${
        !m.items.length
          ? html`<div class="lx-stage">
              <p class="lx-note">${this.t('lang.prod.nothingHere')}</p>
              <button class="btn" type="button" @click=${stop}>${this.uiDir === 'rtl' ? '→' : '←'} ${this.t('lang.card.back')}</button>
            </div>`
          : this.over
            ? html`<div class="lx-stage">${this.result()}</div>`
            : this.stage
      }
    </div>`;
  }
}

/* ---------- 📖 the reading lane ---------- */

/** The sentences of a text in one paragraph: each word opens its card, 👁 shows the meaning of a sentence. */
function textBody(
  C: CoursePort,
  code: string,
  dir: string,
  rows: ReadText['rows'],
  t: (k: string) => string,
  explain: string,
  ai: boolean,
  shown: Set<number>,
  redraw: () => void,
): TemplateResult {
  return html`<div class="lx-reader" lang=${code} dir=${dir}>
    ${rows.map(
      (r, i) =>
        html`<span class="lx-rsent"
          >${sentenceTpl(C, r.sentence)}
          <button
            class="lx-eye"
            type="button"
            title=${t('lang.read.showMeaning')}
            aria-label=${t('lang.read.showMeaning')}
            @click=${() => {
              if (shown.has(i)) shown.delete(i);
              else shown.add(i);
              redraw();
            }}
          >
            👁</button
          ><span class="lx-rtr" ?hidden=${!shown.has(i)} lang=${explain} dir="ltr"
            >${r.gloss}${ai ? ' (' + t('lang.gram.aiBadge') + ')' : ''}</span
          >
        </span> `,
    )}
  </div>`;
}

export class NoemaLangRead extends PolyScreen {
  static override properties = { ...PolyScreen.properties, speech: { attribute: false }, code: { type: String }, text: { type: String } };
  /** 🔊 the whole text (<noema-lang-read-aloud>, lang-listen.ts) */
  declare speech: SpeechPort | null;
  declare code: string;
  declare text: string;
  #shown = new Set<number>();
  #ai: AiReadText | null = null;
  #busy = false;
  #err = '';

  constructor() {
    super();
    this.speech = null;
    this.code = '';
    this.text = '';
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('code') || ch.has('text')) {
      this.#shown = new Set();
      this.#ai = null;
    }
  }

  async #aiText(P: PolyProdPort, c: string): Promise<void> {
    this.#busy = true;
    this.#err = '';
    this.requestUpdate();
    try {
      this.#ai = await P.aiReadText(c);
      this.#shown = new Set();
    } catch (e) {
      this.#err = this.i18n.err(e) || this.t('lang.gram.failed');
    } finally {
      this.#busy = false;
      this.requestUpdate();
    }
  }

  override render(): TemplateResult {
    const P = this.port,
      C = this.course;
    if (!P || !C) return html``;
    const c = P.laneLang(this.code || null),
      explain = P.explainLang();
    if (this.#ai) return this.#aiView(P, C, c, this.#ai, explain);
    if (this.text) {
      const t = P.readText(c, this.text);
      if (t) return this.#reader(P, C, c, t, explain);
    }
    const m = P.readLane(c),
      help = this.t('lang.read.help');
    return html`<h1>
        ${this.t('lang.view.read')}<span class="tiny"> · ${m.lang.flag} ${m.lang.label}</span
        >${longHint(help) ? html` ${C.hint(help)}` : nothing}
      </h1>
      ${railOrRow(P.laneRail(c, '#/read/'), x => {
        P.pickLang(x, '#/read/');
      })}
      ${longHint(help) ? nothing : html`<p class="tiny">${help}</p>`}
      <div class="row">
        ${
          P.aiReady()
            ? html`<button
                class="btn small"
                type="button"
                ?disabled=${this.#busy}
                @click=${() => {
                  void this.#aiText(P, c);
                }}
              >
                ${
                  this.#busy
                    ? this.t('lang.gram.writing')
                    : this.#err
                      ? '⚠️ ' + this.t('lang.read.tryAgain', { err: this.#err })
                      : this.t('lang.read.aiText')
                }
              </button>`
            : html`<span class="tiny">✨ ${this.t('lang.read.aiNeedsKey')}</span>`
        }
      </div>
      ${
        !m.texts.length
          ? html`<p class="lx-note">${this.t('lang.read.noText', { lang: m.lang.name })}</p>`
          : html`<div class="lx-texts">
              ${m.texts.map(
                x =>
                  html`<button
                    class="lx-textcard"
                    type="button"
                    data-text=${x.id}
                    @click=${() => {
                      C.go(`#/read/${c}/${encodeURIComponent(x.id)}`);
                    }}
                  >
                    <b>${x.title}</b
                    ><span class="tiny"
                      >${
                        x.unknown ? this.t('lang.read.cardNew', { n: x.n, u: x.unknown }) : this.t('lang.read.cardKnown', { n: x.n })
                      }</span
                    >
                  </button>`,
              )}
            </div>`
      }`;
  }

  #dir(t: { rows: ReadText['rows'] }): string {
    return t.rows[0]?.sentence.dir ?? 'ltr';
  }

  #reader(P: PolyProdPort, C: CoursePort, c: string, t: ReadText, explain: string): TemplateResult {
    return html`<h1>${t.title}</h1>
      <noema-lang-read-aloud .port=${this.speech} code=${c}></noema-lang-read-aloud>
      ${textBody(
        C,
        c,
        this.#dir(t),
        t.rows,
        k => this.t(k),
        explain,
        false,
        this.#shown,
        () => {
          this.requestUpdate();
        },
      )}
      ${tidyNewWords(P.newWords(this.t('lang.read.newInText'))) ?? html`<p class="tiny">✓ ${this.t('lang.prod.onlyKnown')}</p>`}
      <div class="row">
        <button
          class="btn primary lx-readq"
          type="button"
          @click=${() => {
            const run = P.readQuestions(c, t.id);
            if (run) this.#run(P, C, run);
          }}
        >
          ${this.t('lang.read.questions')}
        </button>
        <button
          class="btn small"
          type="button"
          @click=${() => {
            openTutor(this.ownerDocument, P, C, { lang: c, intent: 'chat' });
          }}
        >
          ${this.t('lang.read.talkTutor')}
        </button>
      </div>`;
  }

  /** the questions on the text, in place of the page (as a run of the lanes) */
  #run(P: PolyProdPort, C: CoursePort, run: ProdRunModel): void {
    const el = this.ownerDocument.createElement('noema-lang-prodrun');
    if (!(el instanceof NoemaLangProdRun)) throw new Error('noema-lang-prodrun is not defined (defineArea5)');
    el.port = P;
    el.course = C;
    el.model = run;
    this.replaceWith(el);
  }

  #aiView(P: PolyProdPort, C: CoursePort, c: string, t: AiReadText, explain: string): TemplateResult {
    return html`<h1>
        ${t.title} <span class="lx-badge lx-ai" title=${this.t('lang.prod.aiJudgedTitle')}>${this.t('lang.read.aiWritten')}</span>
      </h1>
      <p class="tiny">${this.t(t.n > t.kept ? 'lang.read.passedSome' : 'lang.read.passedAll', { ok: t.kept, n: t.n })}</p>
      ${textBody(
        C,
        c,
        this.#dir(t),
        t.rows,
        k => this.t(k),
        explain,
        true,
        this.#shown,
        () => {
          this.requestUpdate();
        },
      )}
      ${tidyNewWords(P.newWords(this.t('lang.read.newInText'))) ?? html`<p class="tiny">✓ ${this.t('lang.prod.onlyKnown')}</p>`}`;
  }
}

/* ---------- 🎓 the tutor's drawer ---------- */

/** A light markdown: **bold**, line breaks; the language's own sentences in their font and direction. */
function tutorText(P: PolyProdPort, C: CoursePort, c: string, text: string, targets: readonly string[]): TemplateResult {
  const lines = text.split('\n');
  return html`<div class="lx-tmd">
    ${lines.map((line, li) => {
      const segs = line.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
      const parts = segs.map(seg => {
        const bold = /^\*\*[^*]+\*\*$/.test(seg),
          raw = bold ? seg.slice(2, -2) : seg,
          out: (TemplateResult | string)[] = [];
        const ts = targets.filter(t => t && raw.includes(t)).sort((a, b) => b.length - a.length);
        let rest = raw;
        while (rest) {
          const hit = ts
            .map(t => [t, rest.indexOf(t)] as const)
            .filter(([, i]) => i >= 0)
            .sort((a, b) => a[1] - b[1])[0];
          if (!hit) {
            out.push(...mixedTpl(C, P.mixed(c, rest)));
            break;
          }
          const [t, i] = hit;
          if (i) out.push(...mixedTpl(C, P.mixed(c, rest.slice(0, i))));
          out.push(html`<noema-lang-word .port=${C} code=${c} text=${t} .sub=${false} cls="lx-tl"></noema-lang-word>`);
          rest = rest.slice(i + t.length);
        }
        return bold ? html`<b>${out}</b>` : html`<span>${out}</span>`;
      });
      return html`${parts}${li < lines.length - 1 ? html`<br />` : nothing}`;
    })}
  </div>`;
}

export class NoemaLangTutor extends PolyScreen {
  #stop: (() => void) | null = null;
  #wasOpen = false;
  #notes: string[] = [];
  #ctxKey = '';
  readonly #key = new KeyHelp(this);
  #esc = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.port?.closeTutor();
  };

  override connectedCallback(): void {
    super.connectedCallback();
    this.#listen();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#stop?.();
    this.#stop = null;
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (ch.has('port')) this.#listen();
  }

  #listen(): void {
    this.#stop?.();
    this.#stop =
      this.port?.onTutor(() => {
        this.requestUpdate();
      }) ?? null;
  }

  override updated(): void {
    const m = this.port?.tutor() ?? null;
    if (!m) {
      this.#wasOpen = false;
      return;
    }
    const msgs = this.querySelector('.lx-tmsgs');
    if (msgs) msgs.scrollTop = msgs.scrollHeight;
    const key = m.lang + '|' + m.label + '|' + m.intent;
    if (this.#wasOpen && key === this.#ctxKey) return;
    this.#wasOpen = true;
    this.#ctxKey = key;
    setTimeout(() => {
      // focus in the drawer: Esc closes it, with or without a key
      const P = this.port;
      (P?.aiReady()
        ? this.querySelector<HTMLElement>('.lx-tin')
        : (this.querySelector<HTMLElement>('.lx-keyhelp input') ?? this.querySelector<HTMLElement>('.lx-tclose'))
      )?.focus();
    }, 50);
  }

  #send(ta: HTMLTextAreaElement | null): void {
    const v = ta?.value.trim() ?? '';
    if (!v || !ta) return;
    ta.value = '';
    void this.port?.sendTutor(v);
  }

  #msg(P: PolyProdPort, C: CoursePort, c: string, m: TutorMsg): TemplateResult {
    if (m.role === 'user') return html`<div class="lx-tmsg me">${m.text}</div>`;
    if (m.role === 'error') return html`<div class="lx-tmsg err">⚠️ ${m.text}</div>`;
    return html`<div class="lx-tmsg ai">
      ${tutorText(P, C, c, m.text, m.target)}
      ${
        m.target.length && m.note
          ? html`<div class="lx-tcheck">
              <span class="tiny">${this.t('lang.tutor.inCourse')} </span>
              ${m.checks.map(s => html`<div>${sentenceTpl(C, s)}</div>`)} ${wordsNoteTpl(C, c, m.note, k => this.t(k))}
            </div>`
          : nothing
      }
    </div>`;
  }

  override render(): TemplateResult {
    const P = this.port,
      C = this.course,
      m: TutorModel | null = P?.tutor() ?? null;
    if (!P || !C || !m) {
      this.#notes = [];
      return html``;
    }
    const ai = P.aiReady(),
      name = P.tutorName(),
      face = P.tutorFace(),
      c = m.lang;
    const ta = (): HTMLTextAreaElement | null => this.querySelector('.lx-tin');
    const label = (x: string): string => (INTENT_SIGN[x] ?? '') + ' ' + this.t('lang.tutor.intent.' + x);
    return html`<aside class="lx-tutor" role="dialog" aria-label=${this.t('lang.frame.tutor')} @keydown=${this.#esc}>
      <div class="lx-thead">
        ${face ?? nothing}<b class="lx-tname">${name || '🎓 ' + this.t('lang.frame.tutor')}</b><span class="tiny lx-tctx">${m.label}</span
        ><span class="spacer"></span
        ><select
          class="lx-tlang"
          aria-label=${this.t('lang.tutor.langLabel')}
          @change=${(e: Event) => {
            P.setChatLang((e.target as HTMLSelectElement).value);
          }}
        >
          ${m.chatLangs.map(x => html`<option value=${x.code} ?selected=${x.code === m.chatLang}>${x.label}</option>`)}</select
        ><button
          class="iconbtn lx-tclose"
          type="button"
          title=${this.t('lang.tutor.close')}
          aria-label=${this.t('lang.tutor.closeLabel')}
          @click=${() => {
            P.closeTutor();
          }}
        >
          ✕
        </button>
      </div>
      <div class="lx-tintents">
        ${m.intents.map(
          x =>
            html`<button
              class=${'chip' + (x === m.intent ? ' on' : '')}
              type="button"
              data-intent=${x}
              @click=${() => {
                if (!P.aiReady()) {
                  this.#notes = [this.t('lang.tutor.needsKey', { what: label(x) }), ...this.#notes];
                  this.requestUpdate();
                  return;
                }
                this.#notes = [];
                P.tutorIntent(x);
              }}
            >
              ${label(x)}
            </button>`,
        )}
      </div>
      <div class="tiny lx-trule">${this.t('lang.tutor.rule', { lang: m.langName, n: m.known })}</div>
      ${
        ai && !this.#key.saved
          ? nothing
          : this.#key.tpl(
              P,
              (k, p) => this.t(k, p),
              () => {
                this.requestUpdate();
              },
            )
      }
      <div class="lx-tmsgs" aria-live="polite">
        ${this.#notes.map(n => html`<div class="lx-tmsg sys">${n}</div>`)} ${m.msgs.map(x => this.#msg(P, C, c, x))}
        ${!m.msgs.length ? html`<div class="lx-tmsg sys">${this.t(ai ? 'lang.tutor.pick' : 'lang.tutor.addKey')}</div>` : nothing}
        ${m.busy ? html`<div class="lx-tmsg ai lx-typing">…</div>` : nothing}
      </div>
      <div class="lx-tcomp">
        <textarea
          class="noema-input lx-tin"
          rows="2"
          placeholder=${this.t('lang.tutor.placeholder')}
          aria-label=${this.t('lang.tutor.msgLabel')}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              this.#send(ta());
            }
          }}
        ></textarea
        ><button
          class="btn primary small"
          type="button"
          ?disabled=${!ai}
          @click=${() => {
            this.#send(ta());
          }}
        >
          ➤
        </button>
      </div>
    </aside>`;
  }
}

/** The language tutor's intents for a page as a row of buttons (formerly engine/lang/85_prod.js tutorRow). No box of its own. */
export class NoemaLangTutorRow extends PolyScreen {
  static override properties = { ...PolyScreen.properties, ctx: { attribute: false }, intents: { attribute: false } };
  declare ctx: Omit<TutorCtx, 'intent'> | null;
  declare intents: readonly string[];

  constructor() {
    super();
    this.ctx = null;
    this.intents = [];
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  override render(): unknown {
    const P = this.port,
      C = this.course,
      ctx = this.ctx;
    if (!P || !C || !ctx) return nothing;
    return html`<div class="row lx-tutorrow">
      <span class="tiny">🎓 ${this.t('lang.tutor.rowLabel')} </span>
      ${this.intents.map(
        x =>
          html`<button
            class="btn ghost small"
            type="button"
            data-intent=${x}
            @click=${() => {
              openTutor(this.ownerDocument, P, C, { ...ctx, intent: x });
            }}
          >
            ${INTENT_SIGN[x] ?? ''} ${this.t('lang.tutor.intent.' + x)}
          </button>`,
      )}
    </div>`;
  }
}
