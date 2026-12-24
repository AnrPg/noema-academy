/**
 * ✨ Through Claude (docs/LANGUAGES.md §7.4, §8, §10.1, §10.2), drawn as the frame shows it (one primary action, chrome text
 * without pictographs, long lists folded after five):
 *
 *   <noema-lang-claude .port=${claudePort}></noema-lang-claude>
 *      the course's task queue, #/claude (and the home of an account course while its core is not written): the counts,
 *      what to queue next (🧱 · 🌙 the night queue · ⇄), ▶ with the key on this device, 💬 the message for the Claude app,
 *      🔄 its answers, the course file; each task with ▶ / 📋 copy / 📥 paste; the past tasks and what Claude wrote
 *   <noema-lang-refill .port=${claudePort} fn="fn.definite" code="de"></noema-lang-refill>
 *      under a grammar page: ⇄ the comparison Claude wrote, and how many sentences fit the learner's words (✨ more: ⋮)
 *   <noema-lang-added .port=${claudePort}></noema-lang-added>
 *      the course settings' panel of the languages a package added, each with Remove
 *   <noema-lang-new-course .port=${newCoursePort} .onCreated=${r => …}></noema-lang-new-course>
 *      the ✨ new language course dialog (the Languages tab, the 🌍 overlay): its own overlay; Escape closes it
 */
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import type {
  ClaudeLang,
  ClaudePastTask,
  ClaudePort,
  ClaudeTaskRow,
  NewCourseOptions,
  NewCoursePort,
} from '../../../ports/lang-screens/claude.ts';
import type { MessageParams } from '../../../ports/i18n.ts';
import type { LangLogLine } from '../../../ports/lang-courses.ts';
import { NoemaScreen } from '../screen.ts';

const STATUS_SIGN: Readonly<Record<string, string>> = { queued: '⏳', done: '✅', refused: '⚠️' };
const KIND_SIGN: Readonly<Record<string, string>> = { core: '🧱', node: '📖', function: '🧩', compare: '⇄', refill: '✨' };
/** a list longer than this shows its first FOLD items, the others after "More" (the frame's details on demand) */
const FOLD = 5;

/** ▶ the queue with the key: one run on the page at a time (the button stops it) */
let running: AbortController | null = null;

/** Copies a text; the button says so for a moment. */
async function copyText(text: string, btn: HTMLElement, done: string): Promise<void> {
  await navigator.clipboard.writeText(text);
  const o = btn.textContent;
  btn.textContent = '✓ ' + done;
  setTimeout(() => {
    btn.textContent = o;
  }, 1600);
}

/** 📋 copy; a refused clipboard (or a task that cannot be written out) is told to the learner. */
const copyOr = (text: () => Promise<string> | string, btn: HTMLElement, done: string, failed: (e: unknown) => void): void => {
  void Promise.resolve()
    .then(text)
    .then(t => copyText(t, btn, done))
    .catch(failed);
};

/** The task queue of the open course (#/claude). */
export class NoemaLangClaude extends NoemaScreen {
  static override properties = {
    port: { attribute: false },
    lines: { state: true },
    pasting: { state: true },
    more: { state: true },
  };
  declare port: ClaudePort | null;
  /** what happened on this page, newest first */
  declare lines: string[];
  /** the tasks whose paste box is open, and what the check said */
  declare pasting: Record<string, { errors: readonly string[] | null }>;
  /** the folded lists the learner opened */
  declare more: Record<string, boolean>;

  constructor() {
    super();
    this.port = null;
    this.lines = [];
    this.pasting = {};
    this.more = {};
  }

  /** a failure the learner is told in the page's log */
  readonly #failed = (e: unknown): void => {
    this.say('⚠️ ' + this.i18n.err(e));
  };

  say(line: string): void {
    this.lines = [line, ...this.lines];
  }

  #kind(t: ClaudeTaskRow): string {
    const s = KIND_SIGN[t.kind];
    return s ? `${s} ${this.t('lang.claude.kind.' + t.kind)}` : t.kind; // lang.claude.kind.<kind>
  }

  #status(t: ClaudePastTask): string {
    const s = STATUS_SIGN[t.status];
    return s ? `${s} ${this.t('lang.claude.status.' + t.status)}` : t.status; // lang.claude.status.<status>
  }

  #error(t: ClaudePastTask): string | null {
    const i = t.errorInfo;
    return i?.code && this.i18n.has('err.' + i.code) ? this.i18n.err(i) : t.error;
  }

  #logLine(l: LangLogLine): string {
    const at = this.i18n.format.date(l.t, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    return `${at} — ${l.k ? '✓ ' + this.t(l.k, l.p as MessageParams | undefined) : (l.m ?? '')}`; // l.m: English (the connector, older entries); l.k, l.p: the learner's words
  }

  /** a list folded after FOLD items (the frame's "More") */
  #folded<T>(key: string, items: readonly T[], item: (x: T, hide: boolean) => TemplateResult): TemplateResult {
    const fold = items.length > FOLD + 1 && !this.more[key];
    return html`<ul class="lx-list">
        ${items.map((x, i) => item(x, fold && i >= FOLD))}
      </ul>
      ${
        fold
          ? html`<button
              class="btn ghost small lx-fmorebtn"
              type="button"
              @click=${(e: Event) => {
                e.stopPropagation();
                this.more = { ...this.more, [key]: true };
              }}
            >
              ${this.t('lang.frame.more', { n: items.length - FOLD, what: 'items' })}
            </button>`
          : nothing
      }`;
  }

  #taskRow(P: ClaudePort, t: ClaudeTaskRow, key: boolean, primary: boolean): TemplateResult {
    const box = this.pasting[t.id];
    return html`<div class="lx-card lj-task" data-task=${t.id}>
      <div class="lj-taskhead">
        <b>${this.#kind(t)}</b> <code>${t.id}</code>${t.night ? html`<span class="lx-badge">🌙</span>` : nothing}${
          t.claimed ? html`<span class="lx-badge ctx">✍️ ${this.t('lang.claude.claimedByRun')}</span>` : nothing
        }
      </div>
      <div class="row">
        ${
          key
            ? html`<button
                class=${'btn small lj-run' + (primary ? ' primary' : '')}
                type="button"
                @click=${async (e: Event) => {
                  (e.currentTarget as HTMLButtonElement).disabled = true;
                  try {
                    await P.runTask(t.id, x => {
                      this.say(x);
                    });
                  } catch (x) {
                    this.say('⚠️ ' + this.i18n.err(x));
                  }
                  P.redraw();
                }}
              >
                ${this.t('lang.claude.writeNow')}
              </button>`
            : nothing
        }
        <button
          class="btn small lj-copy"
          type="button"
          @click=${(e: Event) => {
            copyOr(() => P.copyTask(t.id), e.currentTarget as HTMLElement, this.t('lang.claude.copied'), this.#failed);
          }}
        >
          ${this.t('lang.claude.copyTask')}
        </button>
        <button
          class="btn small lj-paste"
          type="button"
          @click=${() => {
            this.pasting = { ...this.pasting, [t.id]: { errors: null } };
            void this.updateComplete.then(() => {
              this.querySelector<HTMLTextAreaElement>(`.lj-task[data-task="${CSS.escape(t.id)}"] .lj-answer`)?.focus();
            });
          }}
        >
          ${this.t('lang.claude.pasteAnswer')}
        </button>
      </div>
      ${
        box
          ? html`<div class="lj-pastebox">
              <textarea
                class="lj-text lj-answer"
                rows="8"
                placeholder=${this.t('lang.claude.pastePh')}
                aria-label=${this.t('lang.claude.answerLabel')}
              ></textarea>
              <div class="row">
                <button
                  class="btn small primary lj-check"
                  type="button"
                  @click=${async (e: Event) => {
                    const ta = (e.currentTarget as HTMLElement).closest('.lj-pastebox')?.querySelector('textarea');
                    const r = await P.paste(t.id, ta?.value ?? '');
                    if ('errors' in r) {
                      this.pasting = { ...this.pasting, [t.id]: { errors: r.errors } };
                      return;
                    }
                    P.toast('✓ ' + r.line);
                    P.redraw();
                  }}
                >
                  ✓ ${this.t('lang.claude.checkAdd')}
                </button>
              </div>
              <div class="lj-errs" role="status">
                ${
                  box.errors
                    ? html`<b>❌ ${this.t('lang.claude.problems', { n: box.errors.length })}</b>
                        <ul class="lx-list">
                          ${box.errors.slice(0, 30).map(x => html`<li>${x}</li>`)}
                        </ul>`
                    : nothing
                }
              </div>
            </div>`
          : nothing
      }
    </div>`;
  }

  override render(): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    const m = P.queue(),
      w = m.work;
    const head = html`<h1 class="lj-h1">${this.t('lang.view.claude')}</h1>
      <p class="lx-sub">${this.t(m.account ? 'lang.claude.subAccount' : 'lang.claude.subLibrary')}</p>`;
    if (!w)
      return html`${head}
        <p class="lx-note">${this.t('lang.claude.nothingQueued')}</p>`;
    const nd = m.needs,
      runAll = m.hasKey && w.queued > 0;
    const queueBtns = m.account
      ? html`<div class="row lj-queue">
          ${
            nd
              ? html`<button
                    class="btn small"
                    type="button"
                    ?disabled=${!nd.nodes}
                    @click=${() => {
                      P.queueNext();
                    }}
                  >
                    ${this.t('lang.claude.queueNext')}
                  </button>
                  <button
                    class="btn small lj-night"
                    type="button"
                    ?disabled=${!(nd.nodes || nd.functions)}
                    @click=${() => {
                      const n = P.queueNight();
                      P.toast('🌙 ' + this.t('lang.claude.nightQueued', { n }));
                    }}
                  >
                    ${this.t('lang.claude.queueAll', { n: nd.nodes + nd.functions })}
                  </button>
                  <button
                    class="btn small"
                    type="button"
                    ?disabled=${!nd.compare}
                    @click=${() => {
                      P.queueCompare();
                    }}
                  >
                    ⇄ ${this.t('lang.claude.queueCmp', { n: nd.compare })}
                  </button>`
              : nothing
          }
        </div>`
      : nothing;
    return html`${head}
      <div class="lx-card lj-ways2">
        <div class="lj-stats">
          <span class="lx-badge">${this.t('lang.claude.nQueued', { n: w.queued })}</span>${
            w.claimed ? html`<span class="lx-badge ctx">${this.t('lang.claude.nClaimed', { n: w.claimed })}</span>` : nothing
          }<span class="lx-badge reg">${this.t('lang.claude.nDone', { n: w.done })}</span>${
            w.refused ? html`<span class="lx-badge new">${this.t('lang.claude.nRefused', { n: w.refused })}</span>` : nothing
          }
        </div>
        ${queueBtns}
        <div class="row">
          ${
            runAll
              ? html`<button
                  class="btn primary lj-runall"
                  type="button"
                  @click=${async (e: Event) => {
                    if (running) {
                      running.abort();
                      return;
                    }
                    const ctl = (running = new AbortController());
                    (e.currentTarget as HTMLElement).textContent = '■ ' + this.t('lang.sess.stop');
                    try {
                      await P.runAll(x => {
                        this.say(x);
                      }, ctl.signal);
                    } catch (x) {
                      this.#failed(x);
                    } finally {
                      running = null;
                    }
                  }}
                >
                  ${this.t('lang.claude.runAll', { n: w.queued })}
                </button>`
              : nothing
          }
          ${
            w.queued
              ? html`<button
                  class="btn small lj-msgbtn"
                  type="button"
                  @click=${(e: Event) => {
                    copyOr(() => P.message(), e.currentTarget as HTMLElement, this.t('lang.claude.copied'), this.#failed);
                  }}
                >
                  ${this.t('lang.claude.copyForApp')}
                </button>`
              : nothing
          }
          ${
            m.signedIn
              ? html`<button
                  class="btn small lj-poll"
                  type="button"
                  @click=${async () => {
                    const n = await P.fetch();
                    this.say(n ? '✓ ' + this.t('lang.claude.nMerged', { n }) : this.t('lang.claude.noAnswers'));
                    if (n) P.redraw();
                  }}
                >
                  ${this.t('lang.claude.fetch')}
                </button>`
              : nothing
          }
          ${
            m.account
              ? html`<button
                  class="btn small ghost"
                  type="button"
                  @click=${() => {
                    const f = P.courseFile(),
                      a = this.ownerDocument.createElement('a'),
                      url = URL.createObjectURL(new Blob([f.json], { type: 'application/json' }));
                    a.href = url;
                    a.download = f.name;
                    this.ownerDocument.body.append(a);
                    a.click();
                    a.remove();
                    setTimeout(() => {
                      URL.revokeObjectURL(url);
                    }, 4000);
                  }}
                >
                  ${this.t('lang.claude.courseFile')}
                </button>`
              : nothing
          }
        </div>
        ${m.hasKey ? nothing : html`<p class="tiny">▶ ${this.t('lang.claude.withKey')}</p>`}
        <div class="lj-log" role="log" aria-live="polite">${this.lines.map(l => html`<div>${l}</div>`)}</div>
      </div>
      <h2 class="lx-h2">${this.t('lang.claude.queue')}</h2>
      ${
        m.open.length
          ? html`<div class="lj-tasks">${m.open.map((t, i) => this.#taskRow(P, t, m.hasKey, !runAll && i === 0))}</div>`
          : html`<p class="tiny">
              ${m.account && nd && !nd.nodes ? '🎉 ' + this.t('lang.claude.allWritten') : this.t('lang.claude.nothingInQueue')}
            </p>`
      }
      ${
        m.past.length
          ? html`<details class="lx-sec">
              <summary>${this.t('lang.claude.past')}</summary>
              ${this.#folded(
                'past',
                m.past,
                (t, hide) =>
                  html`<li class=${hide ? 'lx-fhide' : ''} data-task=${t.id}>
                    ${this.#status(t)} <code>${t.id}</code>${t.error ? html`<div class="tiny">${this.#error(t)}</div>` : nothing}
                  </li>`,
              )}
            </details>`
          : nothing
      }
      ${
        m.log.length
          ? html`<details class="lx-sec">
              <summary>${this.t('lang.claude.wrote')}</summary>
              ${this.#folded('log', m.log, (l, hide) => html`<li class=${hide ? 'lx-fhide' : ''}>${this.#logLine(l)}</li>`)}
            </details>`
          : nothing
      }`;
  }
}

/** Under a grammar page: the comparison Claude wrote, and the sentences that fit the learner's words (✨ more in ⋮). */
export class NoemaLangRefill extends NoemaScreen {
  static override properties = { port: { attribute: false }, fn: { type: String }, code: { type: String } };
  declare port: ClaudePort | null;
  declare fn: string;
  declare code: string;

  constructor() {
    super();
    this.port = null;
    this.fn = '';
    this.code = '';
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed);
    const P = this.port,
      card = P?.refill(this.fn, this.code || null)?.card;
    if (!P || !card || card.state === 'absent') return;
    P.menu([
      {
        label: this.t(card.state === 'ready' ? 'lang.claude.askEvenMore' : 'lang.claude.askMore'),
        icon: 'spark',
        run: () => {
          const id = P.askMore(this.fn, this.code || null);
          P.toast('✨ ' + this.t('lang.claude.asked', { id }));
          P.go('#/claude');
        },
      },
    ]);
  }

  override render(): TemplateResult {
    const P = this.port,
      m = P?.refill(this.fn, this.code || null);
    if (!P || !m) return html``;
    const cmp = m.compare,
      f = m.card;
    const light = f
      ? {
          ready: () => '🟢 ' + this.t('lang.feas.ready'),
          thin: () => '🟡 ' + this.t('lang.claude.thinN', { n: f.sentences }),
          locked: () =>
            '🔒 ' +
            (f.lockedBy.length
              ? this.t('lang.feas.needsNode', { node: this.i18n.format.list(f.lockedBy) })
              : this.t('lang.feas.needsWords')),
          absent: () => '—',
        }[f.state]()
      : '';
    return html`${
      cmp
        ? html`<div class="lx-card lj-cmp">
            <h3>⇄ ${this.t('lang.claude.acrossLangs', { title: cmp.title })}</h3>
            <div class="lx-compare">
              <table>
                <thead>
                  <tr>
                    <th></th>
                    ${cmp.langs.map(l => html`<th>${l.flag} ${l.label}</th>`)}
                  </tr>
                </thead>
                <tbody>
                  ${cmp.rows.map(
                    row =>
                      html`<tr>
                        <th>${row.aspect}</th>
                        ${cmp.langs.map(l => {
                          const c = row.cells[l.code];
                          return html`<td lang=${l.code} dir=${l.dir}>${c ? P.cellWords(l.code, c) : '—'}</td>`;
                        })}
                      </tr>`,
                  )}
                </tbody>
              </table>
            </div>
          </div>`
        : nothing
    }
    ${
      f
        ? html`<div class="lx-card lj-refill" data-state=${f.state}>
            <div>
              <b>${this.t('lang.claude.withYourWords') + ' '}</b>${light}<span class="tiny">
                · ${this.t('lang.claude.usable', { n: f.sentences })}</span
              >
            </div>
            ${f.queued ? html`<p class="tiny lj-queued">⏳ ${this.t('lang.claude.askedAlready', { id: f.queued })}</p>` : nothing}
            ${f.state === 'absent' ? nothing : html`<div class="row"></div>`}
          </div>`
        : nothing
    }`;
  }
}

/** The course settings' panel of the languages a package added (§10.2), each with Remove. */
export class NoemaLangAdded extends NoemaScreen {
  static override properties = { port: { attribute: false } };
  declare port: ClaudePort | null;

  constructor() {
    super();
    this.port = null;
  }

  override render(): TemplateResult {
    const P = this.port,
      added = P?.added() ?? [];
    if (!P || !added.length) return html``;
    return html`<section class="ns-panel lx-fpanel">
      <span class="ns-label">${this.t('lang.claude.addedTitle')}</span>
      <div class="lj-added">
        ${added.map(
          a =>
            html`<div class="row lj-addedrow" data-lang=${a.code}>
              <span
                >${a.flag}
                <b>${a.name}</b
                >${a.built ? html`<span class="tiny"> · ${this.t('lang.claude.made', { date: a.built })}</span>` : nothing}</span
              >
              <button
                class="btn small ghost lj-remove"
                type="button"
                data-lang=${a.code}
                @click=${() => {
                  P.removeAdded(a.code).catch((e: unknown) => {
                    P.toast('⚠️ ' + this.i18n.err(e));
                  });
                }}
              >
                ${this.t('lang.frame.removeLang')}
              </button>
            </div>`,
        )}
      </div>
    </section>`;
  }
}

/** What the ✨ dialog shows: the form, the brief for Cowork, or the course waiting for the Claude app. */
type Stage =
  | { readonly k: 'form' }
  | { readonly k: 'cowork'; readonly text: string }
  | { readonly k: 'waiting'; readonly id: string; readonly title: string; readonly languages: readonly string[]; readonly message: string };

/** ✨ A new language course (through Claude): its own overlay; Escape or a click beside it closes it (the opener makes the
    box a modal dialog of the page: src/composition/shell/languages.ts openNewCourse, shell/modal.ts). */
export class NoemaLangNewCourse extends NoemaScreen {
  static override properties = {
    port: { attribute: false },
    stage: { state: true },
    chosen: { state: true },
    typed: { state: true },
    way: { state: true },
    msg: { state: true },
    busy: { state: true },
  };
  declare port: NewCoursePort | null;
  /** the course is made: { id, title, languages } (the dialog is closed) */
  onCreated: (r: { readonly id: string; readonly title: string; readonly languages: readonly string[] }) => void = () => undefined;
  /** the dialog closed (by the learner, or after the course was made) */
  onClose: () => void = () => undefined;
  declare stage: Stage;
  declare chosen: readonly string[];
  /** the "more" field: languages by their codes */
  declare typed: string;
  declare way: string;
  declare msg: string;
  declare busy: boolean;
  readonly #depth: Record<string, number> = {};
  readonly #esc = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.close();
  };

  constructor() {
    super();
    this.port = null;
    this.stage = { k: 'form' };
    this.chosen = [];
    this.typed = '';
    this.way = 'claudeapp';
    this.msg = '';
    this.busy = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.ownerDocument.addEventListener('keydown', this.#esc);
  }

  override disconnectedCallback(): void {
    this.ownerDocument.removeEventListener('keydown', this.#esc);
    super.disconnectedCallback();
  }

  protected override firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed);
    this.#focus();
  }

  #focus(): void {
    setTimeout(() => {
      this.querySelector<HTMLElement>('.lj-box input, .lj-box button')?.focus();
    }, 30);
  }

  close(): void {
    this.remove();
    this.onClose();
  }

  #langs(): string[] {
    const more = this.typed
      .split(/[\s,;]+/)
      .map(x => x.trim().toLowerCase())
      .filter(x => /^[a-z]{2,3}$/.test(x));
    return [...this.chosen, ...more].filter((x, i, a) => a.indexOf(x) === i);
  }

  #value(sel: string): string {
    return this.querySelector<HTMLInputElement | HTMLSelectElement>(sel)?.value ?? '';
  }

  async #create(P: NewCoursePort): Promise<void> {
    const langs = this.#langs(),
      title = this.#value('.lj-title').trim();
    const o: NewCourseOptions = {
      title,
      languages: langs,
      explainLang: this.#value('.lj-explain') || 'en',
      depth: Object.fromEntries(langs.map(c => [c, this.#depth[c] ?? 3])),
      knownLanguages: this.#value('.lj-known')
        .split(/[\s,;]+/)
        .filter(Boolean),
      provider: this.way,
    };
    if (!o.title) {
      this.msg = '⚠️ ' + this.t('lang.claude.needTitle');
      this.querySelector<HTMLInputElement>('.lj-title')?.focus();
      return;
    }
    if (!langs.length) {
      this.msg = '⚠️ ' + this.t('lang.claude.needLang');
      return;
    }
    if (this.way === 'cowork') {
      this.msg = '';
      this.stage = { k: 'cowork', text: P.coworkBrief(o) };
      this.#focus();
      return;
    }
    this.busy = true;
    this.msg = '⏳ ' + this.t('lang.claude.creating');
    try {
      const r = await P.create(o, line => {
        this.msg = line;
      });
      if (this.way === 'claude') {
        this.close();
        this.onCreated(r);
        return;
      }
      this.msg = '';
      this.stage = { k: 'waiting', ...r };
      this.#focus();
    } catch (e) {
      this.busy = false;
      this.msg = '⚠️ ' + this.i18n.err(e);
    }
  }

  #copyBtn(text: string, label: string): TemplateResult {
    return html`<button
      class="btn"
      type="button"
      @click=${(e: Event) => {
        copyOr(
          () => text,
          e.currentTarget as HTMLElement,
          this.t('lang.claude.copied'),
          (x: unknown) => {
            this.msg = '⚠️ ' + this.i18n.err(x);
          },
        );
      }}
    >
      📋 ${label}
    </button>`;
  }

  /** a failed copy, under the text to copy */
  #note(): TemplateResult | typeof nothing {
    return this.msg ? html`<div class="lj-msg" role="status">${this.msg}</div>` : nothing;
  }

  #box(P: NewCoursePort): TemplateResult {
    const s = this.stage;
    const textBox = (t: string): TemplateResult =>
      html`<textarea class="lj-text" readonly rows="8" aria-label=${this.t('lang.claude.textToCopy')} .value=${t}></textarea>`;
    if (s.k === 'cowork')
      return html`<h2>🧑‍💻 ${this.t('lang.claude.coworkTitle')}</h2>
        <p>${this.t('lang.claude.coworkHow')}</p>
        ${textBox(s.text)}${this.#note()}
        <div class="row">
          ${this.#copyBtn(s.text, this.t('lang.claude.copy'))}
          <button
            class="btn ghost"
            type="button"
            @click=${() => {
              this.close();
            }}
          >
            ${this.t('lang.tutor.close')}
          </button>
        </div>`;
    if (s.k === 'waiting')
      return html`<h2>✨ ${this.t('lang.claude.waiting', { title: s.title })}</h2>
        <p>${this.t('lang.claude.waitingHow')}</p>
        ${textBox(s.message)}${this.#note()}
        <div class="row">
          ${this.#copyBtn(s.message, this.t('lang.claude.copyMsg'))}
          <button
            class="btn primary"
            type="button"
            @click=${() => {
              this.close();
              this.onCreated(s);
            }}
          >
            ${this.t('lang.claude.openCourse')}
          </button>
        </div>`;
    const key = P.hasKey(),
      langs = this.#langs();
    const ways: [string, string, string][] = [
      ['claudeapp', '💬 ' + this.t('lang.claude.wayApp'), this.t('lang.claude.wayAppSub')],
      ['claude', '▶ ' + this.t('lang.claude.wayKey'), this.t(key ? 'lang.claude.wayKeySub' : 'lang.claude.wayKeyNeeds')],
      ['cowork', '🧑‍💻 ' + this.t('lang.claude.wayCowork'), this.t('lang.claude.wayCoworkSub')],
    ];
    const lab = (l: ClaudeLang): string => `${l.flag} ${l.label}`;
    return html`<h2>✨ ${this.t('lang.claude.newTitle')}</h2>
      <p class="tiny">${this.t('lang.claude.newSub')}</p>
      <label class="lj-field"
        ><b>${this.t('lang.claude.titleLabel')}</b
        ><input
          class="noema-input lj-in lj-title"
          placeholder=${this.t('lang.claude.titlePh')}
          aria-label=${this.t('lang.claude.titleLabel')}
      /></label>
      <div class="lj-field">
        <b>${this.t('lang.shell.languages')}</b>
        <div class="lj-chips">
          ${P.langs().map(l => {
            const on = this.chosen.includes(l.code);
            return html`<button
              class=${'chip lj-lang' + (on ? ' on' : '')}
              type="button"
              data-lang=${l.code}
              aria-pressed=${on ? 'true' : 'false'}
              @click=${() => {
                this.chosen = on ? this.chosen.filter(c => c !== l.code) : [...this.chosen, l.code];
              }}
            >
              ${lab(l)}
            </button>`;
          })}
        </div>
        <input
          class="noema-input lj-in"
          placeholder=${this.t('lang.claude.morePh')}
          aria-label=${this.t('lang.claude.moreLabel')}
          @input=${(e: Event) => {
            this.typed = (e.target as HTMLInputElement).value;
          }}
        />
      </div>
      <label class="lj-field"
        ><b>${this.t('lang.claude.explainIn')}</b
        ><select class="noema-input lj-in lj-explain" aria-label=${this.t('lang.claude.explainLabel')}>
          ${P.explain().map(([v, t]) => html`<option value=${v}>${t}</option>`)}
        </select></label
      >
      <div class="lj-field">
        <b>${this.t('lang.claude.depthPer')}</b>
        <div class="lj-depths">
          ${langs.map(c => {
            const d = this.#depth[c] ?? 3;
            return html`<label class="lj-depth"
              >${lab(P.lang(c))}
              <select
                aria-label=${this.t('lang.claude.depthOf', { lang: P.langName(c) })}
                data-lang=${c}
                @change=${(e: Event) => {
                  this.#depth[c] = +(e.target as HTMLSelectElement).value;
                }}
              >
                ${[3, 2, 1].map(v => html`<option value=${v} ?selected=${d === v}>${this.t('lang.claude.depth' + String(v))}</option>`)}
              </select></label
            >`; // lang.claude.depth3 · depth2 · depth1
          })}
        </div>
      </div>
      <label class="lj-field"
        ><b>${this.t('lang.set.knowAlready')}</b
        ><input
          class="noema-input lj-in lj-known"
          placeholder=${this.t('lang.claude.knownPh')}
          aria-label=${this.t('lang.claude.knownLabel')}
      /></label>
      <div class="lj-field">
        <b>${this.t('lang.claude.whoWrites')}</b>
        <div class="cg-choices lj-ways" role="radiogroup" aria-label=${this.t('lang.claude.whoWrites')}>
          ${ways.map(
            ([v, t, d]) =>
              html`<button
                class=${'cg-choice lj-way' + (v === this.way ? ' on' : '')}
                type="button"
                role="radio"
                aria-checked=${v === this.way ? 'true' : 'false'}
                data-way=${v}
                ?disabled=${v === 'claude' && !key}
                @click=${() => {
                  this.way = v;
                }}
              >
                <b>${t}</b><span class="tiny">${d}</span>
              </button>`,
          )}
        </div>
      </div>
      <div class="lj-msg" role="status">${this.msg}</div>
      <div class="row">
        <button
          class="btn primary lj-create"
          type="button"
          ?disabled=${this.busy}
          @click=${() => {
            void this.#create(P);
          }}
        >
          ✨ ${this.t('lang.claude.create')}
        </button>
        <button
          class="btn ghost"
          type="button"
          @click=${() => {
            this.close();
          }}
        >
          ${this.t('lang.claude.cancel')}
        </button>
      </div>`;
  }

  override render(): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    return html`<div
      class="noema-overlay lj-ov"
      @click=${(e: Event) => {
        if (e.target === e.currentTarget) this.close();
      }}
    >
      <div class="noema-ovbox lj-box" role="dialog" aria-modal="true">${this.#box(P)}</div>
    </div>`;
  }
}
