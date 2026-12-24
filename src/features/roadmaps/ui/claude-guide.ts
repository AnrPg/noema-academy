/**
 * ✨ Create with Claude and ❓ Set up Claude (docs/CLAUDE_CONNECTOR.md), in Lit (light DOM: src/features/roadmaps/ui/css/claude-guide.css styles
 * the .cg-* classes). Three ways:
 *   A. here in noema-academy with the learner's Claude API key (src/features/pack-builder) — the learner never leaves the app
 *   B. in the Claude app or website with the learner's Claude plan + the noema-academy connector (+ the optional skill)
 *   C. whole Roadmaps with the Claude plan: the learner's Claude app runs the Roadmap's agents and prepares the steps
 *
 *   new NoemaClaudeGuide(port, { acc, close, finish, way, preset })   the guide in an overlay's box (way: start on one way)
 *   new NoemaClaudeSetup(port, acc, open)                             ❓ every way, one opened (A | B | C)
 */
import { html, nothing, type TemplateResult } from 'lit';
import { attachJobFiles, startJob, type ClaudeApi, type JobRunOptions } from '../application/claude-guide.ts';
import {
  budgetOf,
  linksOf,
  nextBudget,
  raisedBudget,
  startProblem,
  tokensOf,
  unfinishedJobs,
  type ClaudeJob,
  type StartProblem,
} from '../domain/claude-guide.ts';
import { LightElement } from '../../translation/ui/light.ts';
import { KeyForm, copyButton, ext, plain, rich, step, sub, tip, type ClaudeGuidePort, type GuidePreset } from './claude-parts.ts';

/** a message the learner pastes into Claude (stays English, docs/i18n.md §5.2) */
const CLAUDE_PROMPT =
  'Create a noema-academy subject pack from the files I attached.\nSubject title: …\nLanguage of the material: …\nMy goal: exam / understanding / project\nUse the noema-pack-builder skill if you have it; otherwise use the noema-academy connector (noema_get_toolkit + noema_authoring_guide). Include every file I attached in the package — if you split a PDF, its parts, each as its own source — and save it to my noema-academy account with its source files.';
/** each language in its own name */
const ENDONYMS: readonly (readonly [string, string])[] = [
  ['en', 'English'],
  ['el', 'Ελληνικά'],
  ['de', 'Deutsch'],
  ['fr', 'Français'],
  ['es', 'Español'],
  ['it', 'Italiano'],
  ['ru', 'Русский'],
];
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.md,.csv,.json,.docx,.pptx,.xlsx';
/** the words of what keeps way A from starting */
const PROBLEM_KEY: Readonly<Record<StartProblem, string>> = {
  needKey: 'loader.cg.a.needKey',
  needFiles: 'loader.cg.a.needFiles',
  needTitle: 'loader.cg.a.needTitle',
};
/** the default answer to Claude's question (a message to Claude) */
const GO_ON = 'Continue and finish the pack.';

/** an overlay's head: the title and a line under it */
export const brandHead = (title: string, sub: string | null = null): TemplateResult =>
  html`<div class="noema-ovhead">
    <div>
      <h1>${title}</h1>
      ${sub ? html`<p class="muted">${sub}</p>` : nothing}
    </div>
  </div>`;

/* ---------------- the steps of ways B and C ---------------- */

/** Ways B and C, steps 1–4: a Claude account, code execution, the noema-academy connector, the optional skill. */
function connectSteps(port: ClaudeGuidePort): TemplateResult[] {
  const i18n = port.i18n,
    t = (k: string): string => i18n.t(k),
    mcp = port.mcpUrl(),
    cloud = !!port.cloud()?.session();
  const copy = copyButton(port, mcp, '📋 ' + t('loader.cg.copy'));
  return [
    step(
      i18n,
      t('loader.cg.account.title'),
      t('loader.cg.account.tip'),
      sub(
        rich(i18n, 'loader.cg.account.open', {
          site: ext('https://claude.ai/', 'claude.ai'),
          download: ext('https://claude.ai/download', 'claude.ai/download'),
        }),
      ),
      sub(rich(i18n, 'loader.cg.account.signUp')),
      sub(html`<span class="tiny">${t('loader.cg.account.have')}</span>`),
    ),
    step(
      i18n,
      t('loader.cg.code.title'),
      t('loader.cg.code.tip'),
      sub(rich(i18n, 'loader.cg.code.open', { link: ext('https://claude.ai/settings/capabilities', t('loader.cg.code.link')) })),
      sub(rich(i18n, 'loader.cg.code.turnOn')),
    ),
    ...(mcp
      ? [
          step(
            i18n,
            t('loader.cg.conn.title'),
            [t('loader.cg.conn.tip')],
            cloud ? null : sub(html`<span class="cg-warn">${'☁️ ' + t('loader.cg.conn.needCloud')}</span>`),
            sub(rich(i18n, 'loader.cg.conn.open')),
            sub(rich(i18n, 'loader.cg.conn.add')),
            sub(rich(i18n, 'loader.cg.conn.fields', { url: html`<code class="cg-url">${mcp}</code>` }), ' ', copy),
            sub(rich(i18n, 'loader.cg.conn.advanced')),
            sub(rich(i18n, 'loader.cg.conn.connect')),
          ),
        ]
      : []),
    step(
      i18n,
      t('loader.cg.skill.title'),
      t('loader.cg.skill.tip'),
      sub(
        rich(i18n, 'loader.cg.skill.download', {
          btn: html`<a class="btn small" href=${port.skillUrl()} download="noema-pack-builder.zip"
            >${'⬇️ ' + t('loader.cg.skill.downloadBtn')}</a
          >`,
        }),
      ),
      sub(rich(i18n, 'loader.cg.skill.upload')),
    ),
  ];
}

/** Way B (the Claude app or website + the connector): the steps and the two questions. */
function appSteps(port: ClaudeGuidePort): TemplateResult[] {
  const i18n = port.i18n,
    t = (k: string): string => i18n.t(k);
  const copy = copyButton(port, CLAUDE_PROMPT, '📋 ' + t('loader.cg.copyMessage'));
  return [
    html`<ol class="cg-steps">
      ${connectSteps(port)}
      ${step(
        i18n,
        t('loader.cg.ask.title'),
        t('loader.cg.ask.tip'),
        sub(ext('https://claude.ai/new', t('loader.cg.newChat'))),
        sub(rich(i18n, 'loader.cg.ask.attach')),
        sub(rich(i18n, 'loader.cg.ask.choose', { btn: copy })),
        sub(t('loader.cg.ask.send')),
      )}
      ${step(
        i18n,
        t('loader.cg.study.title'),
        null,
        sub(t('loader.cg.study.picker')),
        sub(rich(i18n, 'loader.cg.study.package', { file: html`<b>&lt;id&gt;.noema.zip</b>`, import: html`<b>${t('pick.import')}</b>` })),
      )}
    </ol>`,
    html`<details class="cg-faq">
      <summary>${'❓ ' + t('loader.cg.faq.skillQ')}</summary>
      <p>${t('loader.cg.faq.skillA')}</p>
    </details>`,
    html`<details class="cg-faq">
      <summary>${'❓ ' + t('loader.cg.faq.urlQ')}</summary>
      <p>${rich(i18n, 'loader.cg.faq.urlA', { url: html`<code>${port.mcpUrl() || t('loader.cg.faq.noUrl')}</code>` })}</p>
    </details>`,
  ];
}

/** Way C (Roadmaps with the Claude plan): the learner's Claude app runs the Roadmap's agents and prepares the steps. */
function curriculumSteps(port: ClaudeGuidePort): TemplateResult[] {
  const i18n = port.i18n,
    t = (k: string): string => i18n.t(k),
    r = (k: string): ReturnType<typeof rich> => rich(i18n, k);
  const roadmaps = html`<button
    class="btn small"
    @click=${(): void => {
      port.openRoadmaps();
    }}
  >
    ${t('pick.curricula')}
  </button>`;
  return [
    html`<p class="cg-recommend">⭐ ${r('loader.cg.c.recommend')}</p>`,
    html`<ol class="cg-steps">
      ${connectSteps(port)}
      ${step(
        i18n,
        t('loader.cg.c.choose.title'),
        t('loader.cg.c.choose.tip'),
        sub(
          rich(i18n, 'loader.cg.c.choose.open', {
            roadmaps,
            new: html`<b>${t('pick.newCurriculum')}</b>`,
            import: html`<b>${t('pick.importMap')}</b>`,
          }),
        ),
        sub(r('loader.cg.c.choose.which')),
        sub(r('loader.cg.c.choose.build')),
      )}
      ${step(
        i18n,
        t('loader.cg.c.paste.title'),
        t('loader.cg.c.paste.tip'),
        sub(r('loader.cg.c.paste.copy')),
        sub(rich(i18n, 'loader.cg.c.paste.chat', { link: ext('https://claude.ai/new', t('loader.cg.newChat')) })),
        sub(t('loader.cg.c.paste.send')),
      )}
      ${step(i18n, t('loader.cg.c.back.title'), t('loader.cg.c.back.tip'), sub(t('loader.cg.c.back.appears')), sub(r('loader.cg.c.back.byHand')))}
    </ol>`,
    html`<details class="cg-faq">
      <summary>${'❓ ' + t('loader.cg.c.faq.q')}</summary>
      <ul>
        <li>${r('loader.cg.c.faq.c')}</li>
        <li>${r('loader.cg.c.faq.a')}</li>
        <li>${r('loader.cg.c.faq.gemini')}</li>
        <li>${t('loader.cg.c.faq.mix')}</li>
      </ul>
    </details>`,
  ];
}

/* ---------------- ❓ Set up Claude ---------------- */

/**
 * ❓ Help › Set up Claude: every way, always there (the same steps as ✨ Create with Claude). Built only with `new` (its
 * port, account and open way are constructor arguments, like every LightElement): never by document.createElement or in
 * markup, which would construct it bare and throw.
 */
export class NoemaClaudeSetup extends LightElement {
  readonly #port: ClaudeGuidePort;
  readonly #acc: string;
  readonly #open: 'A' | 'B' | 'C';
  readonly #key: KeyForm | null;

  constructor(port: ClaudeGuidePort, acc: string, open: 'A' | 'B' | 'C' = 'A') {
    super(port.i18n);
    this.#port = port;
    this.#acc = acc;
    this.#open = open;
    const C = port.claude();
    this.#key = C ? new KeyForm(this, port, C, acc) : null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.classList.add('cg-setup');
  }

  protected override render(): TemplateResult {
    const t = (k: string): string => this.t(k),
      port = this.#port,
      open = this.#open;
    return html`<details class="cg-way" ?open=${open === 'A'}>
        <summary><b>${'🏠 ' + t('loader.cg.setup.a')}</b><span class="tiny">${' · ' + t('loader.cg.setup.aSub')}</span></summary>
        ${
          this.#key
            ? html`<ol class="cg-steps">
                ${this.#key.steps()}
              </ol>`
            : html`<p>${t('loader.cg.noModule')}</p>`
        }
        <div class="row">
          <button
            class="btn ai"
            @click=${(): void => {
              port.openGuide(this.#acc, { way: 'A' });
            }}
          >
            ${'✨ ' + t('loader.cg.setup.createThisWay')}
          </button>
          <button
            class="btn small"
            @click=${(): void => {
              port.openRoadmaps();
            }}
          >
            ${'🧭 ' + t('loader.cg.setup.roadmapsSameKey')}
          </button>
        </div>
      </details>
      <details class="cg-way" ?open=${open === 'B'}>
        <summary><b>${'💬 ' + t('loader.cg.setup.b')}</b><span class="tiny">${' · ' + t('loader.cg.setup.bSub')}</span></summary>
        ${appSteps(port)}
      </details>
      <details class="cg-way cg-way-c" ?open=${open === 'C'}>
        <summary>
          <b>${'🧭 ' + t('loader.cg.setup.c')}</b><span class="cg-badge">${'⭐ ' + t('loader.cg.setup.cBadge')}</span
          ><span class="tiny">${' · ' + t('loader.cg.setup.cSub')}</span>
        </summary>
        ${curriculumSteps(port)}
      </details>`;
  }
}

/* ---------------- ✨ Create with Claude ---------------- */

type View = 'home' | 'A' | 'B' | 'C' | 'progress';
export interface GuideCalls {
  readonly acc: string;
  /** closes the overlay */
  close(): void;
  /** a subject was made: the overlay is closed, and the subject opens (or the caller's onDone) */
  finish(subject: { id: string; title: string }): void;
  readonly way?: 'A' | 'B' | 'C' | undefined;
  readonly preset?: GuidePreset | null | undefined;
}

/** Way A's form. */
interface Form {
  files: File[];
  links: string;
  title: string;
  lang: string;
  goal: string;
  notes: string;
  budget: string;
  error: string;
  busy: boolean;
  /** the job is being made: its last line */
  making: string | null;
  dragging: boolean;
}
/** The progress of a job. */
interface Run {
  job: ClaudeJob;
  log: string[];
  ctl: AbortController | null;
  /** no key on this device: the learner pastes one, then this runs */
  needKey: ((key: string, o: JobRunOptions) => Promise<void>) | null;
  keyIn: string;
  answer: string;
  newBudget: string;
}

/**
 * ✨ Create with Claude: the guide in an overlay's box. Built only with `new` (its port and calls are constructor
 * arguments, like every LightElement): never by document.createElement or in markup, which would construct it bare and
 * throw.
 */
export class NoemaClaudeGuide extends LightElement {
  static override properties = { view: { state: true } };
  declare view: View;
  readonly #port: ClaudeGuidePort;
  readonly #c: GuideCalls;
  #unfinished: ClaudeJob[] | null = null;
  #key: KeyForm | null = null;
  #form: Form | null = null;
  #run: Run | null = null;

  constructor(port: ClaudeGuidePort, calls: GuideCalls) {
    super(port.i18n);
    this.#port = port;
    this.#c = calls;
    this.view = 'home';
    if (calls.way === 'A') this.#wayA();
    else if (calls.way) this.view = calls.way;
    else this.#home();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  get #claude(): ClaudeApi | null {
    return this.#port.claude();
  }

  #home(): void {
    this.view = 'home';
    this.#unfinished = null;
    const C = this.#claude;
    void (C ? C.jobs(this.#c.acc) : Promise.resolve([])).then(
      js => {
        this.#unfinished = unfinishedJobs(js);
        this.requestUpdate();
      },
      (e: unknown) => {
        this.#port.report(e, 'loader.claude.jobs');
        this.#unfinished = [];
        this.requestUpdate();
      },
    );
  }

  #wayA(): void {
    const C = this.#claude;
    if (this.#key) this.removeController(this.#key);
    this.#key = C ? new KeyForm(this, this.#port, C, this.#c.acc) : null;
    const p = this.#c.preset;
    this.#form = {
      files: [...(p?.files ?? [])],
      links: '',
      title: p?.title ?? '',
      lang: p?.language && ENDONYMS.some(([v]) => v === p.language) ? p.language : '',
      goal: p?.goal ?? 'exam',
      notes: p?.notes ?? '',
      budget: String(this.#port.prefs.budget(this.#c.acc)),
      error: '',
      busy: false,
      making: null,
      dragging: false,
    };
    this.view = 'A';
  }

  #back(): TemplateResult {
    return html`<button
      class="btn small ghost cg-back"
      @click=${(): void => {
        this.#home();
      }}
    >
      ${this.t('loader.back')}
    </button>`;
  }

  #foot(): TemplateResult {
    return html`<div class="row noema-ovfoot">
      <button
        class="btn small"
        @click=${(): void => {
          this.#c.close();
        }}
      >
        ${this.t('loader.close')}
      </button>
    </div>`;
  }

  protected override render(): TemplateResult {
    switch (this.view) {
      case 'A':
        return this.#renderA();
      case 'B':
        return html`${this.#back()}${brandHead('💬 ' + this.t('loader.cg.b.title'), this.t('loader.cg.b.sub'))}${appSteps(this.#port)}${this.#foot()}`;
      case 'C':
        return html`${this.#back()}${brandHead('🧭 ' + this.t('loader.cg.c.title'), this.t('loader.cg.c.sub'))}${curriculumSteps(this.#port)}${this.#foot()}`;
      case 'progress':
        return this.#renderProgress();
      case 'home':
        return this.#renderHome();
    }
  }

  /* ---------- the three ways ---------- */
  #renderHome(): TemplateResult {
    const t = (k: string): string => this.t(k),
      C = this.#claude,
      list = this.#unfinished;
    const head = brandHead('✨ ' + t('loader.cg.title'), t('loader.cg.sub'));
    if (!list) return head;
    const fmtUSD = (x: number): string => this.#usd(x);
    const choice = (
      cls: string,
      way: () => void,
      ico: string,
      title: string,
      points: readonly string[],
      badge: TemplateResult | typeof nothing,
    ): TemplateResult =>
      html`<button class=${'cg-choice' + cls} @click=${way}>
        <span class="cg-ico">${ico}</span><b>${title}</b>${badge}
        <ul>
          ${points.map(p => html`<li>${p}</li>`)}
        </ul>
      </button>`;
    return html`${head}
      ${
        list.length && C
          ? html`<div class="cg-resume">
              <b>${'⏳ ' + t('loader.cg.unfinished')}</b>${list.slice(0, 3).map(
                j =>
                  html`<div class="cg-jobrow">
                    <span
                      >${this.t('loader.cg.jobRow', { title: j.title, when: this.#when(j.created), cost: fmtUSD(C.cost(j.usage, j.model)) })}</span
                    ><button
                      class="btn small primary"
                      @click=${(): void => {
                        this.#progress(j);
                      }}
                    >
                      ${t('loader.cg.resume')}</button
                    ><button
                      class="btn small ghost"
                      @click=${async (): Promise<void> => {
                        if (!this.#port.confirm(t('loader.cg.deleteJobConfirm'))) return;
                        await C.deleteJob(j.id);
                        this.#home();
                      }}
                    >
                      ${t('loader.cg.delete')}
                    </button>
                  </div>`,
              )}
            </div>`
          : nothing
      }
      <p class="cg-q">${t('loader.cg.how')}</p>
      <div class="cg-choices">
        ${choice(
          '',
          () => {
            this.#wayA();
          },
          '🏠',
          t('loader.cg.home.a'),
          [t('loader.cg.home.a1'), t('loader.cg.home.a2'), t('loader.cg.home.a3')],
          nothing,
        )}
        ${choice(
          '',
          () => {
            this.view = 'B';
          },
          '💬',
          t('loader.cg.home.b'),
          [t('loader.cg.home.b1'), t('loader.cg.home.b2'), t('loader.cg.home.b3')],
          nothing,
        )}
        ${choice(
          ' cg-choice-c',
          () => {
            this.view = 'C';
          },
          '🧭',
          t('loader.cg.home.c'),
          [t('loader.cg.home.c1'), t('loader.cg.home.c2'), t('loader.cg.home.c3')],
          html`<span class="cg-badge">${'⭐ ' + t('loader.cg.home.cBadge')}</span>`,
        )}
      </div>
      ${this.#foot()}`;
  }

  #usd(x: number, min = 2): string {
    return this.i18n.format.number(x, { style: 'currency', currency: 'USD', minimumFractionDigits: min, maximumFractionDigits: 2 });
  }
  #when(at: number): string {
    return this.i18n.format.date(at, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
  }
  #mb(n: number): string {
    return this.i18n.format.number(n / 1048576, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' MB';
  }

  /* ---------- A: the API key, inside the app ---------- */
  #renderA(): TemplateResult {
    const t = (k: string): string => this.t(k),
      i18n = this.i18n,
      K = this.#key,
      f = this.#form;
    if (!K || !f)
      return html`${this.#back()}
        <p>${t('loader.cg.noModuleApp')}</p>`;
    const set = (patch: Partial<Form>): void => {
      Object.assign(f, patch);
      this.requestUpdate();
    };
    const addFiles = (list: FileList | null, unique: boolean): void => {
      for (const x of list ?? []) if (!unique || !f.files.some(y => y.name === x.name && y.size === x.size)) f.files.push(x);
      this.requestUpdate();
    };
    const files = html`<ul class="cg-files">
      ${f.files.map(
        (x, i) =>
          html`<li>
            ${`📄 ${x.name} · ${this.#mb(x.size)} `}<button
              class="btn small ghost"
              aria-label=${this.t('loader.cg.a.remove', { name: x.name })}
              @click=${(): void => {
                f.files.splice(i, 1);
                this.requestUpdate();
              }}
            >
              ✕
            </button>
          </li>`,
      )}
    </ul>`;
    const drop = html`<label
      class=${'cg-drop' + (f.dragging ? ' on' : '')}
      @dragover=${(e: DragEvent): void => {
        e.preventDefault();
        if (!f.dragging) set({ dragging: true });
      }}
      @dragleave=${(): void => {
        set({ dragging: false });
      }}
      @drop=${(e: DragEvent): void => {
        e.preventDefault();
        f.dragging = false;
        addFiles(e.dataTransfer?.files ?? null, false);
      }}
      ><input
        type="file"
        multiple
        accept=${ACCEPT}
        style="display:none"
        @change=${(e: Event): void => {
          const input = e.target as HTMLInputElement;
          addFiles(input.files, true);
          input.value = '';
        }}
      />${'📂 ' + t('loader.cg.a.choose')}<span class="tiny">${' ' + t('loader.cg.a.drag')}</span></label
    >`;
    const val = (k: 'links' | 'title' | 'notes' | 'budget') => (e: Event) => {
      f[k] = (e.target as HTMLInputElement).value;
    };
    const links = html`<textarea
      class="noema-input"
      rows="2"
      placeholder=${t('loader.cg.a.linksPlaceholder')}
      .value=${f.links}
      @input=${val('links')}
    ></textarea>`;
    const title = html`<input
      class="noema-input cg-title"
      placeholder=${t('loader.cg.a.titlePlaceholder')}
      .value=${f.title}
      @input=${val('title')}
    />`;
    const lang = html`<select
      class="noema-input"
      @change=${(e: Event): void => {
        f.lang = (e.target as HTMLSelectElement).value;
      }}
    >
      ${[['', t('loader.cg.a.sameLang')] as const, ...ENDONYMS].map(([v, x]) => html`<option value=${v} ?selected=${v === f.lang}>${x}</option>`)}
    </select>`;
    const GOALS = [
      ['exam', t('loader.cg.a.goalExam')],
      ['understanding', t('loader.cg.a.goalUnderstand')],
      ['project', t('loader.cg.a.goalProject')],
    ] as const;
    const goal = html`<select
      class="noema-input"
      @change=${(e: Event): void => {
        f.goal = (e.target as HTMLSelectElement).value;
      }}
    >
      ${GOALS.map(([v, x]) => html`<option value=${v} ?selected=${v === f.goal}>${x}</option>`)}
    </select>`;
    const notes = html`<textarea
      class="noema-input"
      rows="2"
      placeholder=${t('loader.cg.a.notesPlaceholder')}
      .value=${f.notes}
      @input=${val('notes')}
    ></textarea>`;
    const budget = html`<input class="noema-input cg-budget" type="number" min="1" step="1" .value=${f.budget} @input=${val('budget')} />`;
    const go = html`<button class="btn primary cg-go" ?disabled=${f.busy} @click=${(): void => void this.#start()}>
      ${f.busy ? '⏳ ' + t('loader.cg.preparing') : '🚀 ' + t('loader.cg.a.start')}
    </button>`;
    return html`${this.#back()}${brandHead('🏠 ' + t('loader.cg.a.title'), t('loader.cg.a.sub'))}
      <ol class="cg-steps">
        ${K.steps()}
        ${step(i18n, t('loader.cg.a.sources.title'), t('loader.cg.a.sources.tip'), sub(rich(i18n, 'loader.cg.a.sources.pick'), drop, files), sub(t('loader.cg.a.sources.links'), links))}
        ${step(
          i18n,
          t('loader.cg.a.describe.title'),
          t('loader.cg.a.describe.tip'),
          plain(html`<label class="cg-field">${t('loader.cg.a.fTitle')}${title}</label>`),
          plain(html`<label class="cg-field">${t('loader.cg.a.fLang')}${lang}</label>`),
          plain(html`<label class="cg-field">${t('loader.cg.a.fGoal')}${goal}</label>`),
          plain(html`<label class="cg-field">${t('loader.cg.a.fNotes')}${notes}</label>`),
        )}
        ${step(
          i18n,
          t('loader.cg.a.startTitle'),
          t('loader.cg.a.startTip'),
          sub(
            rich(i18n, 'loader.cg.a.limit', {
              field: html`<label class="cg-inline">${rich(i18n, 'loader.cg.a.limitField', { budget })}</label>`,
            }),
            tip(i18n, t('loader.cg.a.limitTip')),
          ),
          sub(rich(i18n, 'loader.cg.a.press', { go })),
          plain(html`<div class="tiny cg-kstat bad">${f.error}</div>`),
        )}
      </ol>
      ${this.#foot()}${f.making === null ? nothing : html`<div class="tiny">${f.making}</div>`}`;
  }

  async #start(): Promise<void> {
    const K = this.#key,
      f = this.#form,
      C = this.#claude;
    if (!K || !f || !C) return;
    const t = (k: string): string => this.t(k);
    const say = (error: string): void => {
      f.error = error;
      this.requestUpdate();
    };
    say('');
    if (!K.ok && !(await K.check())) {
      say('👆 ' + t('loader.cg.a.needKey'));
      K.focus();
      return;
    }
    const problem = startProblem({ keyOk: true, files: f.files.length, links: f.links, title: f.title });
    if (problem) {
      say('👆 ' + t(PROBLEM_KEY[problem]));
      if (problem === 'needTitle') this.querySelector<HTMLInputElement>('input.cg-title')?.focus();
      return;
    }
    f.busy = true;
    f.making = '';
    this.requestUpdate();
    const r = await startJob(
      {
        claude: C,
        prefs: this.#port.prefs,
        taken: id => this.#port.subjectTaken(id),
        now: () => this.#port.clock.now(),
      },
      {
        acc: this.#c.acc,
        key: K.key.trim(),
        model: K.model,
        title: f.title.trim(),
        language: f.lang,
        goal: f.goal,
        notes: f.notes.trim(),
        links: linksOf(f.links),
        files: f.files,
        budget: budgetOf(f.budget),
        brief: this.#c.preset?.brief ?? '',
      },
      line => {
        f.making = line;
        this.requestUpdate();
      },
    );
    if (r.ok) {
      this.#progress(r.value, true);
      return;
    }
    f.busy = false;
    f.making = null;
    say('❌ ' + this.i18n.err(r.error));
  }

  /* ---------- the progress of a job ---------- */
  #progress(job: ClaudeJob, start = false): void {
    this.#run = {
      job,
      log: (job.log ?? []).slice(-40).map(x => x.m),
      ctl: null,
      needKey: null,
      keyIn: '',
      answer: '',
      newBudget: String(nextBudget(job.budget)),
    };
    this.view = 'progress';
    const C = this.#claude;
    if (C && (start || job.status === 'running')) void this.#go((k, o) => C.run(job, k, o));
  }

  #addLog(line: string): void {
    const r = this.#run;
    if (!line || !r) return;
    r.log.push(line);
    if (r.log.length > 80) r.log.splice(0, r.log.length - 80);
    this.requestUpdate();
    void this.updateComplete.then(() => {
      const ol = this.querySelector('.cg-log');
      if (ol) ol.scrollTop = ol.scrollHeight;
    });
  }

  async #go(fn: (key: string, o: JobRunOptions) => Promise<void>): Promise<void> {
    const r = this.#run,
      C = this.#claude;
    if (!r || !C) return;
    const key = C.Key.get(this.#c.acc) || r.keyIn.trim();
    if (!key) {
      r.needKey = fn;
      this.requestUpdate();
      return;
    }
    r.needKey = null;
    const ctl = (r.ctl = new AbortController());
    this.requestUpdate();
    const wl = await this.#port.wakeLock();
    try {
      await fn(key, {
        onLog: line => {
          this.#addLog(line);
        },
        onUpdate: () => {
          this.requestUpdate();
        },
        signal: ctl.signal,
      });
    } catch (e) {
      this.#port.report(e, 'loader.claude.run');
    } finally {
      void wl?.release();
      r.ctl = null;
      this.requestUpdate();
    }
  }

  #jobErr(j: ClaudeJob): string {
    const code = j.errorInfo?.code;
    return code && this.i18n.has('err.' + code) ? this.i18n.err(j.errorInfo) : (j.error ?? '');
  }

  async #open(j: ClaudeJob): Promise<void> {
    const port = this.#port,
      C = this.#claude,
      t = (k: string, v?: Record<string, string | number>): string => this.t(k, v);
    if (!C || !j.pack) return;
    try {
      const s = await port.importPack(this.#c.acc, j.pack);
      const files = port.files();
      if (files) {
        const a = await attachJobFiles({ files, claude: C, report: port.report }, this.#c.acc, j);
        if (a.attached) port.toast('📎 ' + t('loader.files.attached', { n: a.attached }), 4000);
        if (a.bad.length) port.toast('⚠️ ' + t('loader.files.notAttached', { n: a.bad.length, files: a.bad.join(', ') }), 6000);
      }
      await C.deleteJob(j.id);
      port.toast('📥 ' + t('loader.explore.added', { title: s.title }));
      this.#c.finish(s);
    } catch (e) {
      port.toast('⚠️ ' + this.i18n.err(e), 5000);
    }
  }

  #renderProgress(): TemplateResult {
    const r = this.#run,
      C = this.#claude;
    if (!r || !C) return html``;
    const t = (k: string): string => this.t(k),
      j = r.job,
      running = !!r.ctl && j.status === 'running';
    const usd = C.cost(j.usage, j.model);
    const money = this.t('loader.cg.p.money', {
      cost: this.#usd(usd),
      budget: this.#usd(j.budget || 0, 0),
      k: Math.round(tokensOf(j.usage) / 1000),
      turns: j.turns ?? 0,
      model: j.model,
    });
    const TEXT: Readonly<Record<string, string>> = {
      starting: '⏳ ' + t('loader.cg.preparing'),
      running: running ? '🧠 ' + t('loader.cg.p.working') : '⏸️ ' + t('loader.cg.p.paused'),
      paused: '⏸️ ' + (this.#jobErr(j) || t('loader.cg.p.paused')),
      question: '💬 ' + t('loader.cg.p.question'),
      budget: '💰 ' + this.#jobErr(j),
      error: '⚠️ ' + this.#jobErr(j),
      failed: '❌ ' + this.#jobErr(j),
      done: '✅ ' + t('loader.cg.p.done'),
    };
    const run = (fn: (key: string, o: JobRunOptions) => Promise<void>): void => void this.#go(fn);
    const del = html`<button
      class="btn small ghost"
      @click=${async (): Promise<void> => {
        if (!this.#port.confirm(t('loader.cg.p.deleteConfirm'))) return;
        await C.deleteJob(j.id);
        this.#home();
      }}
    >
      ${'🗑 ' + t('loader.cg.delete')}
    </button>`;
    let actions: TemplateResult | typeof nothing = nothing;
    const ask =
      !running && j.status === 'question'
        ? html`<div class="cg-claudesays">${j.question ?? ''}</div>
            <textarea
              class="noema-input"
              rows="3"
              placeholder=${t('loader.cg.p.answerPlaceholder')}
              .value=${r.answer}
              @input=${(e: Event): void => {
                r.answer = (e.target as HTMLTextAreaElement).value;
              }}
            ></textarea
            ><button
              class="btn primary"
              @click=${(): void => {
                run((k, o) => C.answer(j, k, r.answer.trim() || GO_ON, o));
              }}
            >
              ${t('loader.cg.p.send')}
            </button>`
        : nothing;
    if (r.needKey) {
      const fn = r.needKey;
      actions = html`<input
          class="noema-input"
          type="password"
          placeholder=${t('loader.cg.p.keyPlaceholder')}
          .value=${r.keyIn}
          @input=${(e: Event): void => {
            r.keyIn = (e.target as HTMLInputElement).value;
          }}
        /><button
          class="btn primary"
          @click=${(): void => {
            if (!C.Key.looksValid(r.keyIn)) return;
            C.Key.set(this.#c.acc, r.keyIn, false);
            run(fn);
          }}
        >
          ${t('loader.cg.p.continue')}
        </button>`;
    } else {
      let main: TemplateResult | typeof nothing = nothing;
      if (running)
        main = html`<button
          class="btn"
          @click=${(): void => {
            r.ctl?.abort();
          }}
        >
          ${'⏹ ' + t('loader.cg.p.stop')}
        </button>`;
      else if (j.status === 'done')
        main = html`<button class="btn primary" @click=${(): void => void this.#open(j)}>${'📚 ' + t('loader.cg.p.open')}</button>`;
      else if (j.status === 'question') main = nothing;
      else if (j.status === 'budget') {
        const nb = html`<input
          class="noema-input cg-budget"
          type="number"
          min="1"
          .value=${r.newBudget}
          @input=${(e: Event): void => {
            r.newBudget = (e.target as HTMLInputElement).value;
          }}
        />`;
        main = html`<label class="tiny">${rich(this.i18n, 'loader.cg.p.newLimit', { field: nb })}</label
          ><button
            class="btn primary"
            @click=${async (): Promise<void> => {
              j.budget = raisedBudget(j.budget, r.newBudget);
              await C.saveJob(j);
              run((k, o) => C.run(j, k, o));
            }}
          >
            ${'▶ ' + t('loader.cg.p.continue')}
          </button>`;
      } else if (j.status !== 'failed')
        main = html`<button
          class="btn primary"
          @click=${(): void => {
            run((k, o) => C.run(j, k, o));
          }}
        >
          ${'▶ ' + t('loader.cg.resume')}
        </button>`;
      actions = html`${main}${!running && j.status !== 'done' ? del : nothing}`;
    }
    return html`<button
        class="btn small ghost cg-back"
        @click=${(): void => {
          if (r.ctl && !this.#port.confirm(t('loader.cg.p.leaveConfirm'))) return;
          r.ctl?.abort();
          this.#home();
        }}
      >
        ${t('loader.back')}
      </button>
      ${brandHead('✨ ' + this.t('loader.quoted', { text: j.title }), t('loader.cg.p.madeBy'))}
      <div class=${'cg-status ' + j.status}>${r.needKey ? '🔑 ' + t('loader.cg.p.pasteKey') : (TEXT[j.status] ?? j.status)}</div>
      <div class="tiny">${money}</div>
      <div>${ask}</div>
      <div class="row">${actions}</div>
      <details class="cg-logbox" open>
        <summary>${t('loader.cg.p.log')}</summary>
        <ol class="cg-log" aria-live="polite">
          ${r.log.map(x => html`<li>${x}</li>`)}
        </ol>
      </details>`;
  }
}
