/**
 * AN EXERCISE OF A LANGUAGE COURSE (docs/LANGUAGES.md §6.2, §6.7, §7.5): one element for every exercise the course shows —
 * a new word, recognising it, its picture, producing it (letter tiles, typing), choosing, building a sentence, and the
 * grammar widgets (a choice per word or per dimension, a paradigm table, proofreading, minimal pairs, pieces of a word,
 * joining sentences). It draws the model its port made (src/ports/lang-screens/exercises.ts), checks through the port and
 * reports the answer once:
 *
 *   <noema-lang-ex .port=${ports.exercises} .model=${model} .data=${{ check: '1' }}
 *     @lang-ex-done=${(e: CustomEvent<ExDone>) => …}></noema-lang-ex>
 *
 * It records nothing: the run that shows it does. Its markup keeps the course sheet's classes (.lx-ex, .lx-q, .lx-prompt,
 * .lx-opts / .lx-opt with keys 1–9 — the run's keyboard presses `.lx-opts:not([data-done]) .lx-opt` —, .lx-slot,
 * .lx-tiles / .lx-tile1, .lx-sel, .lx-pword, .lx-check / .lx-reveal, .lx-fb ok|bad, .lx-next). A task another group adds
 * (`x-…`) is drawn by the element it names with defineExTask(task, tag): that element gets `.port`, `.model` and `.data`
 * and dispatches the same `lang-ex-done` event.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import type {
  ExChoice,
  ExDone,
  ExFollow,
  ExIntro,
  ExLine,
  ExModel,
  ExOption,
  ExPiece,
  ExProofread,
  ExSelect,
  ExSlots,
  ExTable,
  ExText,
  ExTiles,
  ExercisePort,
} from '../../../ports/lang-screens/exercises.ts';
import type { WordPort } from './course-port.ts';

/** The element that draws a task a group added (`x-…` → its tag). */
const OWN_TASKS = new Map<string, string>();
/** Registers the element of an added task: it gets `.port`, `.model` and `.data` (its box's marks), and reports with the `lang-ex-done` event. */
export function defineExTask(task: `x-${string}`, tag: string): void {
  OWN_TASKS.set(task, tag);
}

const isNode = (p: ExPiece): p is Node => typeof p === 'object' && typeof (p as Node).nodeType === 'number';

/** Text of an exercise: plain strings, foreign words (their font, direction and reading), 🆕 words, bold, the course's nodes. */
export function exText(port: WordPort | null, text: ExText): unknown[] {
  return text.map(p => {
    if (typeof p === 'string') return p;
    if (isNode(p)) return p;
    if ('w' in p)
      return html`<noema-lang-word
        .port=${port}
        code=${p.lang}
        text=${p.w}
        lex=${p.lex ?? ''}
        .sub=${!!p.sub}
        data-inline=${p.inline ? '1' : nothing}
      ></noema-lang-word>`;
    if ('span' in p) return html`<span lang=${p.lang} dir=${p.dir}>${p.span}</span>`;
    if ('b' in p) return html`<b>${p.b}</b>`;
    if ('open' in p)
      return html`<button
        class="btn ghost small"
        type="button"
        @click=${() => {
          port?.openWord(p.lang, p.lex);
        }}
      >
        ${p.open}
      </button>`;
    const open = (e: Event): void => {
      e.stopPropagation();
      port?.openWord(p.lang, p.lex);
    };
    return html`<span
      class=${'lx-w lx-tok' + (p.fresh ? ' lx-new' : '')}
      lang=${p.lang}
      dir=${p.dir}
      tabindex="0"
      title=${p.title}
      @click=${open}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          open(e);
        }
      }}
      >${p.tok}</span
    >`;
  });
}

/** A line above the task (or of an intro): its box, its text, a small line under it, or a numbered list. */
export function exLine(port: WordPort | null, l: ExLine, explainLang: string | null = null): unknown {
  if (l.bare) return exText(port, l.text);
  const note = l.note ? html`<div class="tiny">${l.note}</div>` : nothing;
  if (l.items)
    return html`<ol class=${l.cls}>
      ${l.items.map(i => html`<li>${exText(port, i.text)}${i.note != null ? html`<div class="tiny">${i.note}</div>` : nothing}</li>`)}
    </ol>`;
  return html`<div
    class=${l.cls}
    lang=${l.lang ?? (l.explain && explainLang ? explainLang : nothing)}
    dir=${l.dir ?? (l.explain ? 'ltr' : nothing)}
  >
    ${exText(port, l.text)}${note}
  </div>`;
}

export class NoemaLangEx extends NoemaScreen {
  static override properties = { port: { attribute: false }, model: { attribute: false }, data: { attribute: false } };
  declare port: ExercisePort | null;
  declare model: ExModel | null;
  /** more data-* of the box (data-check, data-poly …: the runs' marks for the tests and the style) */
  declare data: Readonly<Record<string, string>>;

  #over = false;
  /** the main answer's index (choice), the follow-up's */
  #pick: number | null = null;
  #fpick: number | null = null;
  /** the main answer was right (null: not answered) */
  #r1: boolean | null = null;
  #fb: { ok: boolean; text: ExText; note: string | null } | null = null;
  #showFollow = false;
  #given: unknown = undefined;
  // tiles
  #built: number[] = [];
  #slot: '' | 'right' | 'wrong' = '';
  #typed: string | null = null;
  #typing: Node | null = null;
  // selects
  #selCls: string[] = [];
  #checkRow = true;
  // proofread
  #at: number | null = null;
  #legacy: Node | null = null;
  /** the element of an added task (made once per model: it keeps its state while this one redraws) */
  #own: HTMLElement | null = null;
  #reported = false;

  constructor() {
    super();
    this.port = null;
    this.model = null;
    this.data = {};
    // first of this element's listeners (the run's are added after it is made): an inner answer stops here
    this.addEventListener('lang-ex-done', this.#inner);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
    this.addEventListener('keydown', this.#enter);
  }

  override disconnectedCallback(): void {
    this.removeEventListener('keydown', this.#enter);
    super.disconnectedCallback();
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (!ch.has('model')) return;
    this.#over = false;
    this.#pick = this.#fpick = this.#r1 = this.#at = null;
    this.#fb = null;
    this.#showFollow = false;
    this.#given = undefined;
    this.#built = [];
    this.#slot = '';
    this.#typed = null;
    this.#selCls = [];
    this.#checkRow = true;
    this.#reported = false;
    const m = this.model;
    this.#typing =
      m?.task === 'tiles' && m.typing
        ? m.typing((ok, typed) => {
            if (this.#over) return;
            this.#typed = typed;
            this.#mainDone(ok);
          })
        : null;
    this.#own = m?.task.startsWith('x-') ? this.#ownOf(m) : null;
    this.#legacy =
      m?.task === 'legacy'
        ? m.make(ok => {
            this.#report(ok);
          })
        : null;
  }

  protected override firstUpdated(): void {
    this.#afterDraw();
  }

  protected override updated(ch: Map<string, unknown>): void {
    if (ch.has('model') && this.hasUpdated && !ch.has('port')) this.#afterDraw();
  }

  #afterDraw(): void {
    const m = this.model,
      box = this.querySelector<HTMLElement>('.lx-ex');
    if (!m || !box) return;
    this.port?.shown(m, box);
    setTimeout(() => {
      if (m.task === 'slots' || m.task === 'table') this.querySelector<HTMLElement>('select.lx-sel')?.focus();
      else if (m.task === 'proofread') this.querySelector<HTMLElement>('button.lx-pword')?.focus();
    }, 30);
  }

  #report(ok: boolean, inner?: ExDone): void {
    if (this.#reported) return;
    this.#reported = true;
    const detail: ExDone = inner ?? { ok, given: this.#given };
    this.emit('lang-ex-done', detail);
  }

  /** The `lang-ex-done` of the element inside (an added task's, or a legacy widget's such as noema-lang-speech-ex): it stops
   *  here — before the run's listener on this element — and this element reports it, once: the run would otherwise hear
   *  the answer twice. */
  readonly #inner = (e: Event): void => {
    if (e.target === this || !(e instanceof CustomEvent)) return;
    e.stopImmediatePropagation();
    const d = e.detail as Partial<ExDone> | null;
    this.#report(d?.ok === true, d && typeof d.ok === 'boolean' ? (d as ExDone) : undefined);
  };

  /** The main answer is in: the follow-up question, else the feedback. */
  #mainDone(ok: boolean, shown = false): void {
    const m = this.model;
    if (!m) return;
    this.#over = true;
    this.#r1 = ok;
    const follow = m.task === 'choice' || m.task === 'tiles' ? m.follow : null;
    if (m.task === 'tiles') this.#slot = ok ? 'right' : 'wrong';
    if (follow) this.#showFollow = true;
    else this.#finish(ok, shown);
    this.requestUpdate();
  }

  #finish(ok: boolean, shown = false): void {
    const m = this.model;
    if (!m) return;
    if (m.task === 'choice') this.#fb = m.fb ? { ok, text: m.fb, note: null } : null;
    else if (m.task === 'tiles') {
      const text = shown ? m.fbShown : m.fb;
      this.#fb = text ? { ok, text, note: shown || m.follow ? null : m.fbNote } : null;
    } else if (m.task === 'slots' || m.task === 'table' || m.task === 'proofread') {
      this.#checkRow = false;
      this.#fb = { ok, text: m.fb, note: null };
    }
    this.requestUpdate();
    this.#report(ok);
  }

  #options(list: readonly ExOption[], picked: number | null, onPick: (i: number) => void): TemplateResult {
    const done = picked !== null,
      wrong = done && !list[picked]?.ok;
    return html`<div class="lx-opts" data-done=${done ? '1' : nothing}>
      ${list.map(
        (o, i) =>
          html`<button
            class=${'lx-opt' + (i === picked ? (o.ok ? ' right' : ' wrong') : wrong && o.ok ? ' right' : '')}
            type="button"
            data-k=${i + 1}
            @click=${() => {
              if (picked !== null) return;
              onPick(i);
            }}
          >
            <span class="lx-k">${i + 1}</span>${exText(this.port, o.label)}
          </button>`,
      )}
    </div>`;
  }

  #follow(f: ExFollow): TemplateResult | typeof nothing {
    if (!this.#showFollow) return nothing;
    return html`<div class="lx-q">${this.#r1 === false ? f.askAfterWrong : f.ask}</div>
      ${this.#options(f.options, this.#fpick, i => {
        this.#fpick = i;
        this.#finish(!!this.#r1 && !!f.options[i]?.ok);
      })}`;
  }

  #fbLine(): TemplateResult | typeof nothing {
    const f = this.#fb;
    if (!f) return nothing;
    return html`<div class=${'lx-fb ' + (f.ok ? 'ok' : 'bad')}>
      ${f.ok ? '✅ ' : '❌ '}${exText(this.port, f.text)}${f.note ? html`<div class="tiny">${f.note}</div>` : nothing}
    </div>`;
  }

  #lines(m: ExModel): unknown[] {
    return m.lines.map(l => exLine(this.port, l, this.#explainLang()));
  }

  #explainLang(): string | null {
    return this.closest('[lang]')?.getAttribute('lang') ?? null;
  }

  #choice(m: ExChoice): TemplateResult {
    return html`${this.#lines(m)}
    ${this.#options(m.options, this.#pick, i => {
      this.#pick = i;
      this.#given = m.options[i]?.value;
      this.#mainDone(!!m.options[i]?.ok);
    })}
    ${m.follow ? this.#follow(m.follow) : nothing} ${this.#fbLine()}`;
  }

  #tiles(m: ExTiles): TemplateResult {
    const P = this.port,
      built = this.#built.map(i => m.tiles[i] ?? ''),
      text = this.#typed ?? (built.length && P ? P.tilesText(m, built, built.length === m.size) : '…');
    const place = (i: number): void => {
      if (this.#over || this.#built.includes(i)) return;
      this.#built = [...this.#built, i];
      this.requestUpdate();
      if (this.#built.length === m.size && P) {
        const tiles = this.#built.map(j => m.tiles[j] ?? '');
        this.#given = tiles;
        this.#mainDone(P.check(m, { tiles }).ok);
      }
    };
    return html`${this.#lines(m)} ${m.extra.map(l => exLine(P, l))}
      <div class=${'lx-slot' + (this.#slot ? ' ' + this.#slot : '')} lang=${m.lang} dir=${m.dir}>${text}</div>
      <div class="lx-tiles" lang=${m.lang} dir=${m.dir}>
        ${m.tiles.map(
          (t, i) =>
            html`<button
              class="lx-tile1"
              type="button"
              data-i=${i}
              ?disabled=${this.#over || this.#built.includes(i)}
              @click=${() => {
                place(i);
              }}
            >
              ${t === ' ' ? '␣' : t}
            </button>`,
        )}
      </div>
      <div class="row">
        <button
          class="btn small ghost"
          type="button"
          @click=${() => {
            if (this.#over || !this.#built.length) return;
            this.#built = this.#built.slice(0, -1);
            this.requestUpdate();
          }}
        >
          ⌫
        </button>
        <button
          class="btn small ghost"
          type="button"
          @click=${() => {
            if (!this.#over) this.#mainDone(false, true);
          }}
        >
          ${this.t('lang.ex.showMe')}
        </button>
        ${this.#typing ?? nothing}
      </div>
      ${m.follow ? this.#follow(m.follow) : nothing} ${this.#fbLine()}`;
  }

  #sels(): HTMLSelectElement[] {
    return [...this.querySelectorAll<HTMLSelectElement>('select.lx-sel')];
  }

  #select(s: ExSelect, i: number, label: string, lang: string, dir: string): TemplateResult {
    return html`<select
      class=${'lx-sel' + (this.#selCls[i] ? ' ' + this.#selCls[i] : '')}
      aria-label=${label || this.t('lang.ex.choose')}
      lang=${s.foreign ? lang : (this.#explainLang() ?? nothing)}
      dir=${s.foreign ? dir : 'ltr'}
      ?disabled=${this.#over}
    >
      ${s.value == null ? html`<option value="">…</option>` : nothing}
      ${s.options.map(o => html`<option value=${o.value} ?selected=${o.value === s.value}>${o.label}</option>`)}
    </select>`;
  }

  #checkSels(m: ExSlots | ExTable): void {
    if (this.#over || !this.port) return;
    const vals = this.#sels().map(s => s.value),
      r = this.port.check(m, { values: vals });
    this.#selCls = vals.map((_, i) => (r.wrong.includes(i) ? 'wrong' : 'right'));
    this.#given = vals;
    this.#over = true;
    this.#finish(r.ok);
  }

  #revealSels(m: ExSlots | ExTable): void {
    if (this.#over) return;
    const sels = this.#sels();
    this.#selCls = sels.map((s, i) => {
      const want = m.reveal[i] ?? '',
        cls = (s.value !== want ? 'wrong ' : '') + 'shown';
      s.value = want;
      return cls;
    });
    this.#given = sels.map(s => s.value);
    this.#over = true;
    this.#finish(false);
  }

  #checkRowOf(m: ExSlots | ExTable): TemplateResult | typeof nothing {
    if (!this.#checkRow) return nothing;
    return html`<div class="row lx-checkrow">
      <button
        class="btn primary lx-check"
        type="button"
        @click=${() => {
          this.#checkSels(m);
        }}
      >
        ${this.t('lang.ex.check')} ✓
      </button>
      <button
        class="btn small ghost lx-reveal"
        type="button"
        @click=${() => {
          this.#revealSels(m);
        }}
      >
        ${this.t('lang.ex.showMe')}
      </button>
    </div>`;
  }

  /** Enter in a choice of a sentence or a table checks it. */
  readonly #enter = (e: KeyboardEvent): void => {
    const m = this.model;
    if (e.key !== 'Enter' || (e.target as Element | null)?.tagName !== 'SELECT' || (m?.task !== 'slots' && m?.task !== 'table')) return;
    e.preventDefault();
    this.#checkSels(m);
  };

  #slots(m: ExSlots): TemplateResult {
    const P = this.port;
    let k = -1;
    const next = (): number => ++k;
    let body: TemplateResult;
    if (m.layout === 'rows')
      body = html`<div class="lx-dims">
        ${m.units.map(u =>
          u.slot
            ? html`<label class="lx-dim"
                ><span class="lx-dimlabel">${u.label}</span>${this.#select(u.slot, next(), u.label, m.lang, m.dir)}</label
              >`
            : nothing,
        )}
      </div>`;
    else {
      const cols: { u: (typeof m.units)[number]; tail: string[] }[] = [];
      for (const u of m.units) {
        const last = cols[cols.length - 1];
        if (u.p) {
          const t = u.word[0];
          if (last && typeof t === 'string') last.tail.push(t);
          continue;
        }
        cols.push({ u, tail: [] });
      }
      body = html`<div class="lx-units" lang=${m.lang} dir=${m.dir}>
        ${cols.map(
          ({ u, tail }) =>
            html`<div class=${'lx-unit' + (u.from ? ' lx-trigger' : '') + (u.pre ? ' lx-pre' : '')}>
              <div class="lx-unitw">
                ${u.from ? html`<s lang=${m.lang}>${exText(P, u.from)}</s> → ` : nothing}${exText(P, u.word)}${u.pre ? html`<span class="tiny">‑</span>` : nothing}${tail.map(t => html`<span lang=${m.lang}>${t}</span>`)}
              </div>
              ${
                u.slot
                  ? this.#select(u.slot, next(), u.label, m.lang, m.dir)
                  : u.gloss
                    ? html`<div class="lx-ugloss" lang=${this.#explainLang() ?? nothing} dir="ltr">${u.gloss}</div>`
                    : nothing
              }
            </div>`,
        )}
      </div>`;
    }
    return html`${this.#lines(m)} ${body} ${m.legend ? html`<div class="tiny lx-legend">${m.legend}</div>` : nothing} ${this.#checkRowOf(m)}
    ${this.#fbLine()}`;
  }

  #table(m: ExTable): TemplateResult {
    let k = -1;
    return html`${this.#lines(m)}
      <div class="lx-ptab">
        <table>
          <tbody>
            ${m.rows.map(
              r =>
                html`<tr>
                  <th scope="row">${r.label}</th>
                  <td>${r.select ? this.#select(r.select, ++k, r.label, m.lang, m.dir) : exText(this.port, r.form ?? [])}</td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
      ${this.#checkRowOf(m)} ${this.#fbLine()}`;
  }

  #proofread(m: ExProofread): TemplateResult {
    const at = this.#at,
      found = at !== null && at === m.wrongAt;
    const cls = (i: number): string => {
      if (at === null) return '';
      if (i === at) return at === m.wrongAt ? ' found' : ' wrong';
      return i === m.wrongAt && at !== m.wrongAt ? ' right' : '';
    };
    const end = (ok: boolean, a: number | null, fix: string | null): void => {
      this.#over = true;
      this.#given = { at: a, fix };
      this.#finish(ok);
    };
    const pick = (i: number): void => {
      if (this.#over || this.#at !== null) return;
      this.#at = i;
      if (i !== m.wrongAt) {
        end(false, i, null);
        return;
      }
      this.requestUpdate();
      void this.updateComplete.then(() => {
        setTimeout(() => this.querySelector<HTMLElement>('.lx-opts .lx-opt')?.focus(), 30);
      });
    };
    return html`${this.#lines(m)}
      <div class="lx-proofline" lang=${m.lang} dir=${m.dir}>
        ${m.units.map((u, i) => {
          const sp = i && m.spaced && !u.p ? ' ' : '';
          return u.p
            ? html`${sp}<span lang=${m.lang}>${u.t}</span>`
            : html`${sp}<button
                  class=${'lx-pword' + (u.fresh ? ' lx-new' : '') + cls(i)}
                  type="button"
                  lang=${m.lang}
                  data-i=${i}
                  title=${u.title}
                  ?disabled=${this.#over}
                  @click=${() => {
                    pick(i);
                  }}
                >
                  ${u.t}
                </button>`;
        })}
      </div>
      ${
        found
          ? html`<div class="lx-q">${this.t('lang.ex.rightForm')}</div>
              ${this.#options(m.fix, this.#fpick, j => {
                if (!this.port) return;
                this.#fpick = j;
                const v = m.fix[j]?.value ?? '';
                end(this.port.check(m, { at: m.wrongAt, fix: v }).ok, m.wrongAt, v);
              })}`
          : nothing
      }
      ${
        this.#checkRow
          ? html`<div class="row lx-checkrow">
              <button
                class="btn small ghost lx-reveal"
                type="button"
                @click=${() => {
                  if (this.#over) return;
                  this.#at = -2; // nothing picked: the wrong word is shown
                  end(false, null, null);
                }}
              >
                ${this.t('lang.ex.showMe')}
              </button>
            </div>`
          : nothing
      }
      ${this.#fbLine()}`;
  }

  #intro(m: ExIntro): TemplateResult {
    const P = this.port;
    return html`${this.#lines(m)}
      ${m.body.map(b =>
        'dl' in b
          ? html`<dl class="lx-parts">
              ${b.dl.map(
                ([k, v]) =>
                  html`<dt>${k}</dt>
                    <dd>${exText(P, v)}</dd>`,
              )}
            </dl>`
          : exLine(P, b),
      )}
      <div class="row">
        <button
          class="btn primary lx-next"
          type="button"
          @click=${() => {
            this.#report(true);
          }}
        >
          ${this.t('lang.ex.gotIt')} ${this.uiDir === 'rtl' ? '←' : '→'}
        </button>
      </div>`;
  }

  #body(m: ExModel): unknown {
    switch (m.task) {
      case 'intro':
        return this.#intro(m);
      case 'choice':
        return this.#choice(m);
      case 'tiles':
        return this.#tiles(m);
      case 'slots':
        return this.#slots(m);
      case 'table':
        return this.#table(m);
      case 'proofread':
        return this.#proofread(m);
      case 'legacy':
        return nothing;
    }
    return this.#own ?? nothing;
  }

  #ownOf(m: ExModel): HTMLElement | null {
    const tag = OWN_TASKS.get(m.task);
    if (!tag) return null;
    const el = this.ownerDocument.createElement(tag) as HTMLElement & { port: unknown; model: unknown; data: unknown };
    el.port = this.port;
    el.model = m;
    el.data = this.data;
    return el;
  }

  override render(): unknown {
    const m = this.model;
    if (!m) return nothing;
    if (m.task === 'legacy') {
      const node = this.#legacy;
      if (node instanceof HTMLElement) {
        if (m.kind) node.dataset['kind'] = m.kind;
        node.dataset['lang'] = m.lang;
        for (const [k, v] of Object.entries(this.data)) node.dataset[k] = v;
      }
      return node ?? nothing;
    }
    const given = this.#given === undefined ? nothing : JSON.stringify(this.#given);
    if (m.task.startsWith('x-')) return this.#body(m);
    return html`<div
      class=${'lx-ex ' + m.cls}
      data-kind=${this.data['kind'] ?? m.kind}
      data-lang=${m.lang}
      data-lex=${m.lex ?? nothing}
      data-given=${given}
      data-check=${this.data['check'] ?? nothing}
      data-poly=${this.data['poly'] ?? nothing}
    >
      ${this.#body(m)}
    </div>`;
  }
}
