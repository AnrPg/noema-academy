/**
 * The exercises of the polyglot and production items (docs/LANGUAGES.md §6.5, §6.6): the task `x-polyprod` of
 * <noema-lang-ex> (defineExTask), drawn from the model the port made (src/ports/lang-screens/polyprod.ts PolyExModel):
 * 🔤 which language, 🌉 bridges and false friends, 🔀 the same sentence in another language (tiles), 🧷 the words that say
 * the same, ⚖️ which languages a statement holds for, ✍️ translate and rewrite (typed: the stored data decide first, then
 * the learner's AI, labelled "AI-judged"), 📝 guided writing with the AI's rubric, numbers, the clock, dates, register,
 * dialogue and the questions on a text. It reports the answer once (`lang-ex-done`, { ok }) and records nothing: the run
 * does. Its markup keeps the course sheet's classes (.lx-ex, .lx-q, .lx-prompt, .lx-opts / .lx-opt with keys 1–9, .lx-slot,
 * .lx-tile1, .lx-aline / .lx-atok, .lx-stmt / .lx-bucket, .lx-typebox / .lx-typed, .lx-aiv, .lx-rubric, .lx-fb ok|bad).
 */
import { html, nothing, svg, type TemplateResult } from 'lit';
import { NoemaScreen } from '../screen.ts';
import type { ExercisePort } from '../../../ports/lang-screens/exercises.ts';
import type {
  PolyExModel,
  PxAlign,
  PxChecked,
  PxChoice,
  PxCompare,
  PxCompose,
  PxFail,
  PxLine,
  PxParallel,
  PxRubric,
  PxText,
  PxTiles,
  PxTyped,
  PxVerdict,
} from '../../../ports/lang-screens/polyprod.ts';
import { defineExTask, NoemaLangEx } from './lang-ex.ts';
import { mixedTpl, sentenceTpl, wordsNoteTpl } from './lang-poly.ts';
import { KeyHelp } from './lang-prod.ts';

/** An analogue clock face (no text: it works in any language). */
function clockFace(t: { h: number; m: number }): TemplateResult {
  const ha = (((t.h % 12) + t.m / 60) * Math.PI) / 6,
    ma = (t.m * Math.PI) / 30;
  const ticks = Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    return svg`<line x1=${38 * Math.sin(a)} y1=${-38 * Math.cos(a)} x2=${43 * Math.sin(a)} y2=${-43 * Math.cos(a)} class="tick"></line>`;
  });
  return html`<svg viewBox="-50 -50 100 100" class="lx-clockface" role="img" aria-label=${`${String(t.h)}:${String(t.m).padStart(2, '0')}`}>
    <circle r="46" class="f"></circle>
    ${ticks}
    <line x1="0" y1="0" x2=${22 * Math.sin(ha)} y2=${-22 * Math.cos(ha)} class="hh"></line>
    <line x1="0" y1="0" x2=${33 * Math.sin(ma)} y2=${-33 * Math.cos(ma)} class="mh"></line>
    <circle r="2.5" class="c"></circle>
  </svg>`;
}

/** The AI's typed answer state of a box. */
interface Judged {
  wait: boolean;
  noKey: boolean;
  verdict: PxVerdict | null;
  fail: PxFail | null;
}

export class NoemaLangPolyEx extends NoemaScreen {
  static override properties = { port: { attribute: false }, model: { attribute: false }, data: { attribute: false } };
  declare port: ExercisePort | null;
  declare model: PolyExModel | null;
  /** more data-* of the box (data-poly, data-type …: the runs' marks) */
  declare data: Readonly<Record<string, string>>;

  #reported = false;
  #over = false;
  /** choice: the option picked */
  #pick: number | null = null;
  /** tiles (🔀): the tiles placed, by index */
  #built: number[] = [];
  #slot: '' | 'right' | 'wrong' = '';
  #ok: boolean | null = null;
  // 🧷 align
  #row = -1;
  #mistakes = 0;
  #found = new Set<string>();
  #right = new Map<string, number>();
  #wrong = new Set<string>();
  #status = '';
  // ⚖️ compare
  #picks: Set<string>[] = [];
  // ✍️ typed and 📝 compose
  #typed: PxTyped | null = null;
  #nested: NoemaLangEx | null = null;
  #decided: { how: string; shown: string } | null = null;
  #vocab: PxChecked | null = null;
  #ref: string | null = null;
  #judged: Judged | null = null;
  #composed: ReturnType<PxCompose['check']> | null = null;
  #rubric: PxRubric | null = null;
  readonly #key = new KeyHelp(this);
  #timers: ReturnType<typeof setTimeout>[] = [];

  constructor() {
    super();
    this.port = null;
    this.model = null;
    this.data = {};
  }

  override disconnectedCallback(): void {
    for (const t of this.#timers) clearTimeout(t);
    this.#timers = [];
    super.disconnectedCallback();
  }

  override willUpdate(ch: Map<string, unknown>): void {
    if (!ch.has('model')) return;
    const m = this.model;
    this.#reported = this.#over = false;
    this.#pick = this.#ok = null;
    this.#built = [];
    this.#slot = '';
    this.#row = -1;
    this.#mistakes = 0;
    this.#found = new Set();
    this.#right = new Map();
    this.#wrong = new Set();
    this.#status = '';
    this.#picks = m?.w === 'compare' ? m.statements.map(() => new Set<string>()) : [];
    this.#typed = m?.w === 'typed' ? m : null;
    this.#decided = this.#vocab = this.#judged = this.#composed = this.#rubric = null;
    this.#ref = null;
    this.#key.saved = false;
    this.#nested = null;
    if (m?.w === 'tiles') {
      const ex = this.ownerDocument.createElement('noema-lang-ex');
      if (!(ex instanceof NoemaLangEx)) throw new Error('noema-lang-ex is not defined (defineArea5)');
      ex.port = this.port;
      ex.model = m.build;
      this.#nested = ex;
    }
    if (m?.w === 'align') this.#nextRow(m);
  }

  protected override updated(ch: Map<string, unknown>): void {
    const box = this.querySelector<HTMLElement>(':scope > .lx-ex');
    if (box) for (const [k, v] of Object.entries(this.data)) if (k !== 'kind') box.dataset[k] = v;
    if (ch.has('model') && (this.model?.w === 'typed' || this.model?.w === 'compose')) this.#focusInput();
  }

  #focusInput(): void {
    this.#later(() => {
      this.querySelector<HTMLElement>('.lx-typed')?.focus();
    }, 40);
  }

  #later(fn: () => void, ms: number): void {
    this.#timers.push(setTimeout(fn, ms));
  }

  #done(ok: boolean): void {
    if (this.#reported) return;
    this.#reported = true;
    this.emit('lang-ex-done', { ok });
  }

  /* ---------- pieces ---------- */
  #text(t: PxText): unknown[] {
    const P = this.port;
    return t.map(p => {
      if (typeof p === 'string') return p;
      if ('pic' in p) return p.pic;
      if ('word' in p)
        return html`<noema-lang-word .port=${P} code=${p.lang} text=${p.word} lex=${p.lex ?? ''} .sub=${!!p.sub}></noema-lang-word>`;
      if ('sent' in p) return P ? sentenceTpl(P, p.sent) : nothing;
      if ('mixed' in p) return P ? mixedTpl(P, p.mixed) : nothing;
      if ('span' in p)
        return html`<span
          class=${p.span}
          lang=${p.lang ?? nothing}
          dir=${p.dir ?? nothing}
          title=${p.title ?? nothing}
          data-lang=${p.code ?? nothing}
          >${this.#text(p.text)}</span
        >`;
      if ('clock' in p)
        return p.digits != null
          ? html`<span class="lx-clockopt">${clockFace(p.clock)}<span class="lx-digits">${p.digits}</span></span>`
          : clockFace(p.clock);
      return html`<button
        class="btn ghost small"
        type="button"
        @click=${() => {
          P?.openWord(p.lang, p.lex);
        }}
      >
        ${p.open}
      </button>`;
    });
  }

  #line(l: PxLine, hidden = false): TemplateResult {
    return html`<div class=${l.cls + (hidden ? ' lx-hidecol' : '')}>
      ${this.#text(l.text)}${l.note ? html`<div class="tiny">${this.#text(l.note)}</div>` : nothing}
    </div>`;
  }

  #word(lang: string, text: string): TemplateResult {
    return html`<noema-lang-word .port=${this.port} code=${lang} text=${text} .sub=${false}></noema-lang-word>`;
  }

  #fb(ok: boolean, body: unknown): TemplateResult {
    return html`<div class=${'lx-fb ' + (ok ? 'ok' : 'bad')}>${ok ? '✅ ' : '❌ '}${body}</div>`;
  }

  #box(m: PolyExModel, body: unknown, mode?: string): TemplateResult {
    return html`<div class=${'lx-ex ' + m.cls} data-kind=${this.data['kind'] ?? m.kind} data-lang=${m.lang} data-mode=${mode ?? nothing}>
      ${body}
    </div>`;
  }

  #aiBadge(text = '🤖 ' + this.t('lang.prod.aiJudged')): TemplateResult {
    return html`<span class="lx-badge lx-ai" title=${this.t('lang.prod.aiJudgedTitle')}>${text}</span>`;
  }

  #keyHelp(ai: { saveKey(v: string): void }): TemplateResult {
    return this.#key.tpl(ai, (k, p) => this.t(k, p));
  }

  #checkedTpl(lang: string, c: PxChecked): TemplateResult {
    const P = this.port;
    return P ? html`${sentenceTpl(P, c.sentence)}${wordsNoteTpl(P, lang, c.note, k => this.t(k))}` : html``;
  }

  /* ---------- choose one ---------- */
  #choice(m: PxChoice): TemplateResult {
    const picked = this.#pick,
      wrong = picked !== null && !m.options[picked]?.ok;
    const reader = m.reader
      ? html`<details class="lx-sec lx-readtext" open>
          <summary>📖 ${this.t('lang.prod.theText')}</summary>
          <div class="lx-reader" lang=${m.reader.lang} dir=${m.reader.dir}>
            ${m.reader.rows.map(s => html`<span class="lx-rsent">${this.port ? sentenceTpl(this.port, s) : nothing} </span>`)}
          </div>
        </details>`
      : nothing;
    const dialog = m.dialog
      ? html`<div class="lx-dialog">
          <div class="lx-turn">
            💬 ${this.#text(m.dialog.turn)}${m.dialog.gloss ? html`<div class="tiny">${m.dialog.gloss}</div>` : nothing}
          </div>
          <div class="lx-turn me">💬 …</div>
        </div>`
      : nothing;
    const ok = picked !== null && !!m.options[picked]?.ok;
    return this.#box(
      m,
      html`${m.ask ? html`<div class="lx-q">${this.#text(m.ask)}</div>` : nothing}
        ${m.prompt ? this.#line(m.prompt, !!m.prompt.hide && picked === null) : nothing} ${dialog} ${reader}
        <div class="lx-opts" data-done=${picked !== null ? '1' : nothing}>
          ${m.options.map(
            (o, i) =>
              html`<button
                class=${'lx-opt' + (i === picked ? (o.ok ? ' right' : ' wrong') : wrong && o.ok ? ' right' : '')}
                type="button"
                data-k=${i + 1}
                @click=${() => {
                  if (this.#pick !== null) return;
                  this.#pick = i;
                  this.requestUpdate();
                  this.#done(o.ok);
                }}
              >
                <span class="lx-k">${i + 1}</span>${this.#text(o.label)}
              </button>`,
          )}
        </div>
        ${
          picked === null
            ? nothing
            : this.#fb(
                ok,
                html`${this.#text(m.fb.text)}${
                  m.fb.list
                    ? html`<ul class="lx-list tiny">
                        ${m.fb.list.map(li => html`<li>${this.#text(li)}</li>`)}
                      </ul>`
                    : nothing
                }${m.fb.note ? html`<div class="tiny">${this.#text(m.fb.note)}</div>` : nothing}`,
              )
        }`,
    );
  }

  /* ---------- 🔀 tiles ---------- */
  #parallel(m: PxParallel): TemplateResult {
    const P = this.port,
      built = this.#built.map(i => m.tiles[i] ?? ''),
      over = this.#ok !== null;
    const finish = (ok: boolean): void => {
      this.#ok = ok;
      this.#slot = ok ? 'right' : 'wrong';
      this.requestUpdate();
      this.#done(ok);
    };
    const place = (i: number): void => {
      if (over || this.#built.includes(i)) return;
      this.#built = [...this.#built, i];
      this.requestUpdate();
      if (this.#built.length === m.size) finish(m.check(this.#built.map(j => m.tiles[j] ?? '')));
    };
    return this.#box(
      m,
      html`<div class="lx-q">${m.q}</div>
        <div class="lx-prompt">${P ? sentenceTpl(P, m.source) : nothing}</div>
        <details class="lx-hint">
          <summary class="tiny">${this.t('lang.poly.theMeaning')}</summary>
          <div class="lx-tr">${m.gloss}</div>
        </details>
        ${
          m.fresh.length
            ? html`<div class="tiny lx-newwords">
                🆕
                ${m.fresh.map(
                  (f, i) =>
                    html`${i ? ' · ' : ''}<button
                        class="btn ghost small"
                        type="button"
                        @click=${() => {
                          P?.openWord(m.lang, f.lex);
                        }}
                      >
                        ${f.lemma}</button
                      >${' = ' + f.gloss}`,
                )}
              </div>`
            : nothing
        }
        <div>
          <div
            class=${'lx-slot' + (this.#slot ? ' ' + this.#slot : '')}
            lang=${m.lang}
            dir=${m.dir}
            .textContent=${built.length ? m.text(built, built.length === m.size) : '…'}
          ></div>
          <div class="lx-tiles" lang=${m.lang} dir=${m.dir}>
            ${m.tiles.map(
              (t, i) =>
                html`<button
                  class="lx-tile1"
                  type="button"
                  data-i=${i}
                  .textContent=${t}
                  ?disabled=${over || this.#built.includes(i)}
                  @click=${() => {
                    place(i);
                  }}
                ></button>`,
            )}
          </div>
          <div class="row">
            <button
              class="btn small ghost"
              type="button"
              @click=${() => {
                if (over || !this.#built.length) return;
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
                if (!over) finish(false);
              }}
            >
              ${this.t('lang.ex.showMe')}
            </button>
          </div>
        </div>
        ${
          over
            ? this.#fb(
                !!this.#ok,
                html`${P ? sentenceTpl(P, m.target) : nothing}
                  <div class="tiny">${m.gloss}</div>`,
              )
            : nothing
        }`,
    );
  }

  /* ---------- 🧷 align ---------- */
  #nextRow(m: PxAlign): void {
    this.#row++;
    this.#found = new Set();
    if (this.#row >= m.rows.length) {
      this.#finishAlign();
      return;
    }
    this.#status = m.rows[this.#row]?.ask ?? '';
    this.requestUpdate();
  }

  #finishAlign(): void {
    if (this.#over) return;
    this.#over = true;
    this.#status = '';
    this.#ok = this.#mistakes === 0;
    this.requestUpdate();
    this.#done(this.#ok);
  }

  #tap(m: PxAlign, c: string, i: number): void {
    const row = m.rows[this.#row];
    if (this.#over || !row || c === m.pivot || !(c in row.hits) || this.#found.has(c)) return;
    const key = c + '|' + String(i);
    if ((row.hits[c] ?? []).includes(i)) {
      this.#right.set(key, this.#row + 1);
      this.#found.add(c);
      if (this.#found.size === Object.keys(row.hits).length) {
        this.#right.set(m.pivot + '|' + String(row.pivot), this.#row + 1);
        const at = this.#row;
        this.#later(() => {
          if (this.#row === at && !this.#over) this.#nextRow(m);
        }, 200);
      }
    } else {
      this.#mistakes++;
      this.#wrong.add(key);
      this.#status = row.wrong;
      this.#later(() => {
        this.#wrong.delete(key);
        this.requestUpdate();
      }, 600);
    }
    this.requestUpdate();
  }

  #align(m: PxAlign): TemplateResult {
    const row = this.#over ? undefined : m.rows[this.#row],
      need = row ? Object.keys(row.hits) : [];
    const line = (l: PxAlign['langLines'][number]): TemplateResult =>
      html`<div
        class=${'lx-aline' + (row && l.code !== m.pivot && !need.includes(l.code) ? ' lx-skip' : '')}
        data-lang=${l.code}
        lang=${l.code}
        dir=${l.dir}
      >
        <span class="lx-aflag" title=${l.label}>${l.flag}</span>${l.toks.map(k => {
          const sp = k.space ? ' ' : '';
          if (k.p) return html`${sp}<span class="lx-apunct" lang=${l.code}>${k.t}</span>`;
          const key = l.code + '|' + String(k.i),
            r = this.#right.get(key);
          const cls =
            'lx-atok' +
            (r !== undefined ? ' right' : '') +
            (this.#wrong.has(key) ? ' wrong' : '') +
            (row && l.code === m.pivot && k.i === row.pivot ? ' lx-focus' : '');
          return html`${sp}<button
              class=${cls}
              type="button"
              lang=${l.code}
              dir=${l.dir}
              data-i=${k.i}
              data-row=${r ?? nothing}
              .textContent=${k.t}
              @click=${() => {
                this.#tap(m, l.code, k.i);
              }}
            ></button>`;
        })}
      </div>`;
    const giveUp = (): void => {
      if (this.#over) return;
      this.#mistakes++;
      for (let j = Math.max(this.#row, 0); j < m.rows.length; j++)
        for (const [c, is] of Object.entries(m.rows[j]?.hits ?? {})) for (const i of is) this.#right.set(c + '|' + String(i), j + 1);
      this.#finishAlign();
    };
    const ok = this.#mistakes === 0;
    return this.#box(
      m,
      html`<div class="lx-q">${m.q}</div>
        <div class="lx-align">${m.langLines.map(line)}</div>
        <div class="lx-q lx-alignq">${this.#status}</div>
        <div class="row">
          <button class="btn small ghost" type="button" @click=${giveUp}>${this.t('lang.ex.showMe')}</button>
        </div>
        ${
          this.#over
            ? html`<div class=${'lx-fb ' + (ok ? 'ok' : 'bad')}>
                ${ok ? '✅ ' + this.t('lang.poly.allMatched') : '❌ ' + this.t('lang.poly.wrongTaps', { n: this.#mistakes })}
                <div class="tiny">${m.gloss}</div>
                <ul class="lx-list tiny">
                  ${m.rows.map(r => html`<li><b>${r.gloss}</b>: ${r.shown.map(x => html`${x.flag} ${this.#text([x.word])} `)}</li>`)}
                </ul>
              </div>`
            : nothing
        }`,
    );
  }

  /* ---------- ⚖️ compare ---------- */
  #compare(m: PxCompare): TemplateResult {
    const P = this.port,
      over = this.#ok !== null;
    const check = (): void => {
      if (over) return;
      this.#ok = m.statements.every((st, i) => {
        const p = this.#picks[i];
        return !!p && st.holds.length === p.size && st.holds.every(c => p.has(c));
      });
      this.requestUpdate();
      this.#done(this.#ok);
    };
    const rows = m.statements.map((st, i) => {
      const p = this.#picks[i] ?? new Set<string>(),
        right = st.holds.length === p.size && st.holds.every(c => p.has(c));
      return html`<div class=${'lx-stmt' + (over ? (right ? ' right' : ' wrong') : '')} data-i=${i}>
        <div class="lx-stmttext">${P ? mixedTpl(P, st.text) : nothing}</div>
        <div class="row lx-buckets">
          ${m.langs.map(
            l =>
              html`<button
                class=${'chip lx-bucket' + (p.has(l.code) ? ' on' : '')}
                type="button"
                data-lang=${l.code}
                aria-pressed=${p.has(l.code) ? 'true' : 'false'}
                title=${l.label}
                @click=${() => {
                  if (over) return;
                  if (!m.multi) {
                    p.clear();
                    p.add(l.code);
                  } else if (p.has(l.code)) p.delete(l.code);
                  else p.add(l.code);
                  this.requestUpdate();
                }}
              >
                ${l.flag} ${l.code.toUpperCase()}
              </button>`,
          )}
        </div>
        ${
          over && !right
            ? html`<div class="tiny">
                →
                ${st.holds.map(c => {
                  const l = m.langs.find(x => x.code === c);
                  return html`${l?.flag ?? ''} ${l?.label ?? c} `;
                })}
              </div>`
            : nothing
        }
      </div>`;
    });
    return this.#box(
      m,
      html`<div class="lx-q">${m.q}</div>
        ${rows}
        <div class="row">
          <button class="btn primary small lx-check" type="button" ?disabled=${over || this.#picks.some(p => !p.size)} @click=${check}>
            ${this.t('lang.ex.check')}
          </button>
        </div>
        ${
          over
            ? this.#fb(
                !!this.#ok,
                html`${m.title}
                  <div class="tiny">${P ? mixedTpl(P, m.why) : nothing}</div>`,
              )
            : nothing
        }`,
    );
  }

  /* ---------- ✍️ typed answers ---------- */
  async #judge(t: PxTyped, typed: string): Promise<boolean> {
    const b = t.box;
    if (!b.ai.ready()) {
      this.#judged = { wait: false, noKey: true, verdict: null, fail: null };
      this.requestUpdate();
      return false;
    }
    this.#judged = { wait: true, noKey: false, verdict: null, fail: null };
    this.requestUpdate();
    const r = await b.judge(typed);
    this.#judged =
      'error' in r ? { wait: false, noKey: false, verdict: null, fail: r } : { wait: false, noKey: false, verdict: r, fail: null };
    this.requestUpdate();
    return 'error' in r ? false : r.verdict !== 'wrong';
  }

  async #submit(t: PxTyped): Promise<void> {
    const inp = this.querySelector<HTMLInputElement>('.lx-typed'),
      val = inp?.value.trim() ?? '';
    if (this.#over || !val) return;
    this.#over = true;
    const b = t.box,
      d = b.answer(val);
    this.#vocab = b.vocab ? b.vocab(val) : null;
    if (d) {
      this.#decided = d;
      this.requestUpdate();
      this.#done(true);
      return;
    }
    this.#ref = b.ref;
    this.requestUpdate();
    this.#done(await this.#judge(t, val));
  }

  #verdict(lang: string, d: PxVerdict): TemplateResult {
    const P = this.port;
    return html`<div class=${'lx-aiv v-' + d.verdict} data-verdict=${d.verdict}>
      <div class="row">
        ${this.#aiBadge()}<b
          >${
            d.verdict === 'correct'
              ? '✅ ' + this.t('lang.prod.correct')
              : d.verdict === 'acceptable'
                ? '🟡 ' + this.t('lang.prod.acceptable')
                : '❌ ' + this.t('lang.prod.notRight')
          }</b
        >
      </div>
      ${d.feedback && P ? html`<p>${mixedTpl(P, d.feedback)}</p>` : nothing}
      ${
        d.mistakes.length
          ? html`<ul class="lx-list">
              ${d.mistakes.map(
                x =>
                  html`<li>
                    <del>${this.#word(lang, x.wrong)}</del> → <ins>${this.#word(lang, x.right)}</ins>${x.why ? ' — ' + x.why : ''}
                  </li>`,
              )}
            </ul>`
          : nothing
      }
      ${
        d.corrected
          ? html`<div class="lx-aicorr">
              <span class="tiny">${this.t('lang.prod.aiCorrNotKey')} </span>${this.#checkedTpl(lang, d.corrected)}
            </div>`
          : nothing
      }
    </div>`;
  }

  #judgedTpl(j: Judged | null, ai: PxTyped['box']['ai'], couldNot: string): unknown {
    if (!j) return nothing;
    if (j.noKey) return html`<div class="lx-fb bad">🤷 ${this.t('lang.prod.notStored')} ${this.#keyHelp(ai)}</div>`;
    if (j.wait) return html`<div class="tiny lx-aiwait">🤖 ${this.t('lang.prod.asking')}</div>`;
    if (j.fail)
      return html`<div class="lx-fb bad">⚠️ ${this.t(couldNot, { err: j.fail.error })}${j.fail.key ? this.#keyHelp(ai) : nothing}</div>`;
    return nothing;
  }

  #typedTpl(t: PxTyped, holder: PolyExModel): TemplateResult {
    const b = t.box,
      over = this.#over,
      lang = t.lang;
    const vocab = this.#vocab
      ? html`<div class="lx-vocab"><span class="tiny">${this.t('lang.prod.yourWords')} </span>${this.#checkedTpl(lang, this.#vocab)}</div>`
      : nothing;
    const ref = (r: string | null): unknown =>
      r == null
        ? nothing
        : html`<div class="lx-ref"><span class="tiny">${this.t('lang.prod.courseAnswer')} </span>${this.#word(lang, r)}</div>`;
    const d = this.#decided;
    return this.#box(
      holder,
      html`${t.head.map(l => this.#line(l))}
        <div class="lx-typebox">
          <input
            class="noema-input lx-typed"
            lang=${lang}
            dir=${b.dir}
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            aria-label=${this.t('lang.prod.answerIn', { lang: b.name })}
            ?disabled=${over}
            @keydown=${(e: KeyboardEvent) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              void this.#submit(t);
            }}
          />
          <div class="row">
            <button
              class="btn primary small"
              type="button"
              ?disabled=${over}
              @click=${() => {
                void this.#submit(t);
              }}
            >
              ${this.t('lang.ex.check')}
            </button>
            <button
              class="btn ghost small"
              type="button"
              ?disabled=${over}
              @click=${() => {
                if (this.#over) return;
                this.#over = true;
                this.#ref = b.ref;
                this.requestUpdate();
                this.#done(false);
              }}
            >
              ${this.t('lang.ex.showMe')}
            </button>
          </div>
          ${
            d
              ? html`<div class="lx-fb ok" data-how=${d.how}>
                  ✅ ${this.t(d.how === 'variant' ? 'lang.prod.rightVariant' : 'lang.prod.right')} ${this.#word(lang, d.shown)}${vocab}
                </div>`
              : html`${vocab}${ref(this.#ref)}${this.#judgedTpl(this.#judged, b.ai, 'lang.prod.couldNotJudge')}${
                  this.#judged?.verdict ? this.#verdict(lang, this.#judged.verdict) : nothing
                }`
          }
        </div>`,
      t.mode === 'translate' ? 'typed' : undefined,
    );
  }

  #tiles(m: PxTiles): TemplateResult {
    if (this.#typed) return this.#typedTpl(this.#typed, this.#typed);
    return this.#box(
      m,
      html`${this.#nested ?? nothing}
        <div class="row">
          <button
            class="btn ghost small lx-totyped"
            type="button"
            @click=${() => {
              this.#typed = m.typed();
              this.requestUpdate();
              this.#focusInput();
            }}
          >
            ⌨️ ${this.t('lang.prod.typeInstead')}
          </button>
        </div>`,
      'tiles',
    );
  }

  /* ---------- 📝 guided writing ---------- */
  #rubricTpl(lang: string, dir: string, d: PxRubric): TemplateResult {
    return html`<div class="lx-rubric">
      <div class="row">${this.#aiBadge()}<b>${this.t('lang.prod.rubric')}</b></div>
      <div class="lx-aspects">
        ${d.aspects.map(
          a =>
            html`<div class="lx-aspect" data-aspect=${a.id}>
              <b>${this.t('lang.prod.aspect.' + a.id)}</b
              ><span class="lx-score"
                >${'●'.repeat(a.score ?? 0) + '○'.repeat(5 - (a.score ?? 0))} ${a.score === null ? '–' : String(a.score)}/5</span
              >
              <div class="tiny">${a.comment}</div>
            </div>`,
        )}
      </div>
      ${
        d.marked
          ? html`<div class="lx-marked" lang=${lang} dir=${dir}>
              ${d.marked.map(x =>
                typeof x === 'string'
                  ? x
                  : html`<span class="lx-cor" title=${x.why}
                      ><del lang=${lang} dir=${dir}>${x.from}</del><ins lang=${lang} dir=${dir}>${x.to}</ins></span
                    >`,
              )}
            </div>`
          : nothing
      }
      ${
        d.corrections.length
          ? html`<ul class="lx-list tiny">
              ${d.corrections.map(
                x =>
                  html`<li><del>${this.#word(lang, x.from)}</del> → <ins>${this.#word(lang, x.to)}</ins>${x.why ? ' — ' + x.why : ''}</li>`,
              )}
            </ul>`
          : nothing
      }
      ${
        d.corrected
          ? html`<div class="lx-aicorr">
              <span class="tiny">${this.t('lang.prod.aiCorr')} </span>${this.#checkedTpl(lang, d.corrected)}
            </div>`
          : nothing
      }
      ${d.feedback && this.port ? html`<p>${mixedTpl(this.port, d.feedback)}</p>` : nothing}
    </div>`;
  }

  async #compose(m: PxCompose): Promise<void> {
    const inp = this.querySelector<HTMLTextAreaElement>('.lx-typed'),
      val = inp?.value.trim() ?? '';
    if (this.#over || !val) return;
    this.#over = true;
    const r = m.check(val);
    this.#composed = r;
    let ok = !r.missing.length;
    if (!m.ai.ready()) {
      this.#judged = { wait: false, noKey: true, verdict: null, fail: null };
      this.requestUpdate();
      this.#done(ok);
      return;
    }
    this.#judged = { wait: true, noKey: false, verdict: null, fail: null };
    this.requestUpdate();
    const g = await m.grade(val);
    if ('error' in g) this.#judged = { wait: false, noKey: false, verdict: null, fail: g };
    else {
      this.#judged = null;
      this.#rubric = g;
      ok = ok && g.pass;
    }
    this.requestUpdate();
    this.#done(ok);
  }

  #composeTpl(m: PxCompose): TemplateResult {
    const P = this.port,
      r = this.#composed,
      j = this.#judged;
    return this.#box(
      m,
      html`<div class="lx-q">📝 ${m.prompt}</div>
        ${m.pic ? html`<div class="lx-prompt">${m.pic}</div>` : nothing}
        <div class="lx-required">
          <span class="tiny">${this.t('lang.prod.useWords')} </span>${m.required.map(
            x =>
              html`<button
                class="chip lx-req"
                type="button"
                data-lex=${x.lex}
                @click=${() => {
                  P?.openWord(m.lang, x.lex);
                }}
              >
                ${this.#word(m.lang, x.lemma)} <span class="tiny">${x.gloss}</span>
              </button>`,
          )}
        </div>
        <textarea
          class="noema-input lx-typed lx-compose"
          lang=${m.lang}
          dir=${m.dir}
          rows="5"
          placeholder=${this.t('lang.prod.writeIn', { lang: m.name })}
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          aria-label=${this.t('lang.prod.answerIn', { lang: m.name })}
          ?disabled=${this.#over}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
            e.preventDefault();
            void this.#compose(m);
          }}
        ></textarea>
        <div class="row">
          <button
            class="btn primary small"
            type="button"
            ?disabled=${this.#over}
            @click=${() => {
              void this.#compose(m);
            }}
          >
            ${this.t('lang.prod.checkText')}
          </button>
          <span class="tiny">${this.t('lang.prod.ctrlEnter')}</span>
        </div>
        <div class="lx-composeout">
          ${
            r
              ? html`<div class="lx-check1">
                    <b>✔ ${this.t('lang.prod.checkedByCourse')} </b>${m.required.map(
                      x =>
                        html`<span class=${'lx-badge ' + (r.used.includes(x.lex) ? 'lx-used' : 'lx-missing')} data-lex=${x.lex}
                          >${(r.used.includes(x.lex) ? '✓ ' : '✗ ') + x.lemma}</span
                        >`,
                    )}<span class="tiny"> · ${this.t('lang.prod.nSentences', { n: r.sentences })}</span>
                  </div>
                  <div>${P ? sentenceTpl(P, r.sentence) : nothing}</div>
                  ${P ? wordsNoteTpl(P, m.lang, r.note, k => this.t(k)) : nothing}
                  ${
                    j?.noKey
                      ? html`<p class="tiny">${this.t('lang.prod.rubricNeedsAI')}</p>
                          ${this.#keyHelp(m.ai)}`
                      : j?.wait
                        ? html`<div class="tiny">🤖 ${this.t('lang.prod.aiReads')}</div>`
                        : j?.fail
                          ? html`<div class="lx-fb bad">⚠️ ${this.t('lang.prod.couldNotGrade', { err: j.fail.error })}</div>`
                          : nothing
                  }
                  ${this.#rubric ? this.#rubricTpl(m.lang, m.dir, this.#rubric) : nothing}`
              : nothing
          }
        </div>`,
    );
  }

  override render(): unknown {
    const m = this.model;
    if (!m) return nothing;
    switch (m.w) {
      case 'choice':
        return this.#choice(m);
      case 'parallel':
        return this.#parallel(m);
      case 'align':
        return this.#align(m);
      case 'compare':
        return this.#compare(m);
      case 'typed':
        return this.#typedTpl(m, m);
      case 'tiles':
        return this.#tiles(m);
      case 'compose':
        return this.#composeTpl(m);
    }
  }
}

defineExTask('x-polyprod', 'noema-lang-polyex');
