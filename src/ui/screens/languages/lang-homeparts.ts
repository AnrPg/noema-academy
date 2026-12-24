/**
 * The parts of the course's home that hold the ways to the lanes (formerly engine/lang/80_poly.js polyHome, todayPicker;
 * 85_prod.js prodLanes; 98_speech.js speechLanes; 90_script.js scriptHomeButtons):
 *
 *   <noema-lang-polyhome .port=${polyProd} .course=${coursePort}>     today's languages, ⇄ and the polyglot drills
 *   <noema-lang-prodlanes .port=${polyProd} .course=${coursePort}>    ✍️ 📖 🎓 a row per language
 *   <noema-lang-speechlanes .course=${coursePort}>                     🎧 a row per language
 *   <noema-lang-scriptbtns .port=${scriptPort} .course=${coursePort}>  🔤 a button per language (no box of its own)
 *
 * The older home (engine/lang/10_shell.js VIEWS.home) puts them on the page and its arrangement (99_qa.js, 99z_frame.js)
 * moves their rows and buttons at once: so each part draws as soon as it joins the page, and only once (the course draws
 * the whole home again when anything changes). Their markup keeps the classes those files and the browser suites name.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import type { CourseLang, CoursePort } from './course-port.ts';
import { openTutor } from './lang-prod.ts';
import type { PolyProdPort } from '../../../ports/lang-screens/polyprod.ts';
import type { ScriptPort } from '../../../ports/lang-screens/script.ts';

/** A part of the home: drawn at once when it joins the page, then left to the older home code that arranges it. */
class HomePart extends NoemaScreen {
  static override properties = { course: { attribute: false } };
  declare course: CoursePort | null;

  constructor() {
    super();
    this.course = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasUpdated) this.performUpdate(); // the home's arrangement reads it right after the home is drawn
  }

  /** drawn once: the older home code moves its buttons; the course draws the whole home again when something changes */
  protected override shouldUpdate(): boolean {
    return !this.hasUpdated;
  }

  /** the languages the learner studies, in the course's order */
  protected langs(): readonly CourseLang[] {
    return this.course?.strip().langs ?? [];
  }

  protected go(hash: string): void {
    this.course?.go(hash);
  }
}

/** Today's languages (§9.6) and what spans the languages: the compare lane and the polyglot drills. */
export class NoemaLangPolyHome extends HomePart {
  static override properties = { ...HomePart.properties, port: { attribute: false } };
  declare port: PolyProdPort | null;

  constructor() {
    super();
    this.port = null;
  }

  override connectedCallback(): void {
    this.classList.add('lx-polyhome');
    this.style.display = 'block';
    super.connectedCallback();
  }

  override render(): unknown {
    const P = this.port;
    if (!P) return nothing;
    const m = P.polyHome();
    return html`${m.today ? this.#today(P, m.today) : nothing}${
      m.drills
        ? html`<div class="row lx-polydrills">
            <span class="tiny">🌐 ${this.t('lang.poly.acrossLabel')} </span>
            <button
              class="btn small"
              type="button"
              data-icon="globe"
              @click=${() => {
                this.go('#/cmp');
              }}
            >
              ⇄ ${this.t('lang.view.cmp')}
            </button>
            ${m.drills.map(
              d =>
                html`<button
                  class="btn ghost small"
                  type="button"
                  data-type=${d.type}
                  data-icon=${d.icon}
                  @click=${() => {
                    this.go('#/poly/' + d.type);
                  }}
                >
                  ${d.sign} ${d.label}
                </button>`,
            )}
          </div>`
        : nothing
    }`;
  }

  #today(P: PolyProdPort, m: NonNullable<ReturnType<PolyProdPort['polyHome']>['today']>): TemplateResult {
    return html`<div class="row lx-today" role="group" aria-label=${this.t('lang.poly.todayLabel')}>
      <span class="tiny">📅 ${this.t('lang.poly.today')} </span>
      ${m.langs.map(
        l =>
          html`<button
            class=${'chip lx-todaychip' + (l.on ? ' on' : '')}
            type="button"
            data-lang=${l.code}
            aria-pressed=${l.on ? 'true' : 'false'}
            title=${this.t(l.on ? 'lang.poly.leaveOut' : 'lang.poly.takeToo', { lang: l.name })}
            @click=${() => {
              P.toggleToday(l.code);
            }}
          >
            ${l.flag} ${l.label}
          </button>`,
      )}
      ${m.partial ? html`<span class="tiny"> — ${this.t('lang.poly.tomorrowAll')}</span>` : nothing}
    </div>`;
  }
}

/** A row per language with its flag and name, then its buttons. */
const laneRow = (l: CourseLang, buttons: TemplateResult): TemplateResult =>
  html`<div class="lx-lanerow" data-lang=${l.code}><span class="lx-flag">${l.flag}</span><b>${l.label}</b>${buttons}</div>`;

/** ✍️ writing, 📖 reading and 🎓 the tutor, a row per language. */
export class NoemaLangProdLanes extends HomePart {
  static override properties = { ...HomePart.properties, port: { attribute: false } };
  declare port: PolyProdPort | null;

  constructor() {
    super();
    this.port = null;
  }

  override connectedCallback(): void {
    this.classList.add('lx-prodlanes');
    this.style.display = 'block';
    super.connectedCallback();
  }

  override render(): unknown {
    const write = this.t('lang.view.write'),
      read = this.t('lang.view.read');
    return html`<h2 class="lx-h2">✍️ ${write} · 📖 ${read}</h2>
      <div class="lx-lanes">
        ${this.langs().map(l =>
          laneRow(
            l,
            html`<button
                class="btn small lx-towrite"
                type="button"
                data-icon="edit"
                @click=${() => {
                  this.go('#/write/' + l.code);
                }}
              >
                ✍️ ${write}
              </button>
              <button
                class="btn small lx-toread"
                type="button"
                data-icon="book"
                @click=${() => {
                  this.go('#/read/' + l.code);
                }}
              >
                📖 ${read}
              </button>
              <button
                class="btn ghost small lx-totutor"
                type="button"
                data-icon="chat"
                @click=${() => {
                  if (this.port && this.course) openTutor(this.ownerDocument, this.port, this.course, { lang: l.code, intent: 'chat' });
                }}
              >
                🎓 ${this.t('lang.frame.tutor')}
              </button>`,
          ),
        )}
      </div>`;
  }
}

/** 🎧 listening and speaking, a row per language. */
export class NoemaLangSpeechLanes extends HomePart {
  override connectedCallback(): void {
    this.classList.add('lx-speechlanes');
    this.style.display = 'block';
    super.connectedCallback();
  }

  override render(): unknown {
    return html`<h2 class="lx-h2">🎧 ${this.t('lang.listen.listening')} · 🗣️ ${this.t('lang.listen.speaking')}</h2>
      <div class="lx-lanes">
        ${this.langs().map(l =>
          laneRow(
            l,
            html`<button
              class="btn small lx-tolisten"
              type="button"
              data-icon="mic"
              @click=${() => {
                this.go('#/listen/' + l.code);
              }}
            >
              🎧 ${this.t('lang.view.listen')}
            </button>`,
          ),
        )}
      </div>`;
  }
}

const SCRIPT_ABOUT = { letters: 'lang.script.letters', chars: 'lang.script.characters', spelling: 'lang.script.drill.spell' } as const;

/** 🔤 the script lane of each language, among the home's drills (no box of its own: the buttons sit in the drills' row). */
export class NoemaLangScriptBtns extends HomePart {
  static override properties = { ...HomePart.properties, port: { attribute: false } };
  declare port: ScriptPort | null;

  constructor() {
    super();
    this.port = null;
  }

  override connectedCallback(): void {
    this.style.display = 'contents';
    super.connectedCallback();
  }

  override render(): unknown {
    const P = this.port;
    if (!P) return nothing;
    return this.langs().map(
      l =>
        html`<button
          class="btn ghost small lx-scriptbtn"
          type="button"
          data-lang=${l.code}
          data-icon="doc"
          @click=${() => {
            this.go('#/script/' + l.code);
          }}
        >
          🔤 ${l.flag} ${this.t(SCRIPT_ABOUT[P.about(l.code)])}
        </button>`,
    );
  }
}
