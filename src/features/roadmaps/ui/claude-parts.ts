/**
 * The parts of the ✨ Claude guides (claude-guide.ts) and the screens of connecting Claude (claude-connect.ts): their port,
 * a message with elements inside it, a numbered step with its ⓘ and its numbered small actions, and way A's key form (the
 * Console account, credit, the API key, paste + check), which ✨ Create with Claude and ❓ Help › Set up Claude share.
 * Light DOM: the page's sheet (src/features/roadmaps/ui/css/claude-guide.css, .cg-*) styles the classes the browser suites read.
 */
import { html, nothing, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit';
import type { Clock } from '../../../ports/clock.ts';
import type { I18n, MessageParams } from '../../../ports/i18n.ts';
import type { ClaudeApi, ClaudeModel, ClaudePrefs, CloudAuth, Report, SourceFiles } from '../application/claude-guide.ts';
import { richParts, slotMarks, type JobPack } from '../domain/claude-guide.ts';
import { LightElement } from '../../translation/ui/light.ts';

/** Options of the ✨ Create with Claude guide. `preset`: 📚 From your sources' confirmed chapter plan for one subject. */
export interface GuideOptions {
  readonly way?: 'A' | 'B' | 'C';
  readonly onDone?: (subject: { id: string; title: string }) => void;
  readonly preset?: GuidePreset | null;
}
export interface GuidePreset {
  readonly files?: readonly File[];
  readonly title?: string;
  readonly language?: string;
  readonly goal?: string;
  readonly notes?: string;
  readonly brief?: string;
}

/** What the Claude screens need of the app. The Claude API, the source files and the cloud are null when the page has
    none of them (an older script missing, a page without the cloud). */
export interface ClaudeGuidePort {
  readonly i18n: I18n;
  readonly clock: Clock;
  claude(): ClaudeApi | null;
  files(): SourceFiles | null;
  cloud(): CloudAuth | null;
  /** the connector's address on this site ('' when the site has no address: no connector step) */
  mcpUrl(): string;
  /** the skill's download */
  skillUrl(): string;
  readonly prefs: ClaudePrefs & { budget(acc: string): number; model(acc: string): string | null };
  /** a subject of the library has this id already */
  subjectTaken(id: string): boolean;
  /** imports a finished job's pack into the learner's subjects */
  importPack(acc: string, pack: JobPack): Promise<{ id: string; title: string }>;
  toast(text: string, ms?: number): void;
  confirm(text: string): boolean;
  /** copies the text (the clipboard, else a box to copy it from): → it was put on the clipboard */
  copy(text: string): Promise<boolean>;
  /** 🧭 the Roadmaps */
  openRoadmaps(): void;
  /** ✨ Create with Claude (from ❓ Set up Claude) */
  openGuide(acc: string, o: GuideOptions): void;
  /** leaves the page for another address (the OAuth server's answer) */
  navigate(url: string): void;
  /** the app's own address (the way out of a consent that cannot go on) */
  appHref(): string;
  /** the screen stays on while a job runs (null: the browser cannot) */
  wakeLock(): Promise<{ release(): unknown } | null>;
  report: Report;
}

/* ---------------- a message with elements inside it ---------------- */

type Kid = TemplateResult | string | Node | typeof nothing;
const tagged = (tag: 'b' | 'i' | 'code' | 'kbd', text: string): TemplateResult => {
  switch (tag) {
    case 'b':
      return html`<b>${text}</b>`;
    case 'i':
      return html`<i>${text}</i>`;
    case 'code':
      return html`<code>${text}</code>`;
    case 'kbd':
      return html`<kbd>${text}</kbd>`;
  }
};
/** The message `key` with its {placeholders} named in `slots` filled with those parts (<b> <i> <code> <kbd> as elements). */
export function rich(i18n: I18n, key: string, slots: Readonly<Record<string, Kid>> = {}, vars: MessageParams = {}): Kid[] {
  const names = Object.keys(slots);
  return richParts(i18n.t(key, { ...vars, ...slotMarks(names) }), names).map(p =>
    p.kind === 'text' ? p.text : p.kind === 'tag' ? tagged(p.tag, p.text) : (slots[p.name] ?? nothing),
  );
}

/* ---------------- the steps ---------------- */

/** ⓘ — a small info toggle that works with mouse, touch and keyboard. */
export const tip = (i18n: I18n, body: Kid | readonly Kid[]): TemplateResult =>
  html`<details class="cg-tip">
    <summary title=${i18n.t('loader.moreInfo')} aria-label=${i18n.t('loader.moreInfo')}>i</summary>
    <div class="cg-tipbody">${body}</div>
  </details>`;
/** a link that opens another site */
export const ext = (href: string, label: string): TemplateResult =>
  html`<a class="btn small" href=${href} target="_blank" rel="noopener">${label + ' ↗'}</a>`;
/** one small action of a step (numbered) */
export const sub = (...kids: readonly (Kid | readonly Kid[])[]): TemplateResult => html`<li>${kids}</li>`;
/** a form field inside a step (not numbered) */
export const plain = (...kids: readonly (Kid | readonly Kid[])[]): TemplateResult => html`<li class="cg-plain">${kids}</li>`;
/** One numbered step: a bold title (+ ⓘ), then a numbered list of small actions. */
export function step(
  i18n: I18n,
  title: string,
  info: Kid | readonly Kid[] | null,
  ...subs: readonly (TemplateResult | null)[]
): TemplateResult {
  const list = subs.filter((s): s is TemplateResult => s !== null);
  return html`<li class="cg-step">
    <div class="cg-steptitle"><b>${title}</b>${info === null ? nothing : tip(i18n, info)}</div>
    ${
      list.length
        ? html`<ol class="cg-sub">
            ${list}
          </ol>`
        : nothing
    }
  </li>`;
}

/** A button that copies a text and says so for a moment. */
export class NoemaCopyButton extends LightElement {
  static override properties = { copied: { state: true } };
  declare copied: boolean;
  readonly #port: ClaudeGuidePort;
  readonly #text: string;
  readonly #label: string;

  constructor(port: ClaudeGuidePort, text: string, label: string) {
    super(port.i18n);
    this.#port = port;
    this.#text = text;
    this.#label = label;
    this.copied = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  async #copy(): Promise<void> {
    if (!(await this.#port.copy(this.#text))) return;
    this.copied = true;
    setTimeout(() => {
      this.copied = false;
    }, 1600);
  }

  protected override render(): TemplateResult {
    return html`<button class="btn small" @click=${(): void => void this.#copy()}>
      ${this.copied ? '✓ ' + this.t('loader.copied') : this.#label}
    </button>`;
  }
}
/** the copy button of a text (a new one each time its step is drawn: "✓ Copied" is only for a moment) */
export const copyButton = (port: ClaudeGuidePort, text: string, label: string): NoemaCopyButton => new NoemaCopyButton(port, text, label);

/* ---------------- way A's key: steps 1–4 ---------------- */

/** The key form's state, drawn by its host (✨ the guide's way A, ❓ Set up Claude's way A). */
export class KeyForm implements ReactiveController {
  key: string;
  remember: boolean;
  models: readonly ClaudeModel[] = [];
  model = '';
  status: { readonly text: string; readonly tone: '' | 'ok' | 'bad' } = { text: '', tone: '' };
  #ok = false;
  #checked = false;
  readonly #host: ReactiveControllerHost & HTMLElement;
  readonly #port: ClaudeGuidePort;
  readonly #claude: ClaudeApi;
  readonly #acc: string;

  constructor(host: ReactiveControllerHost & HTMLElement, port: ClaudeGuidePort, claude: ClaudeApi, acc: string) {
    this.#host = host;
    this.#port = port;
    this.#claude = claude;
    this.#acc = acc;
    this.key = claude.Key.get(acc);
    this.remember = claude.Key.remembered(acc) || !this.key;
    host.addController(this);
  }

  /** a key saved before is checked at once */
  hostConnected(): void {
    if (this.#checked || !this.key) return;
    this.#checked = true;
    setTimeout(() => void this.check(), 0);
  }

  /** the key was checked and works */
  get ok(): boolean {
    return this.#ok;
  }

  #say(text: string, tone: '' | 'ok' | 'bad'): void {
    this.status = { text, tone };
    this.#host.requestUpdate();
  }

  /** checks the key with Claude (its models): → it works */
  async check(): Promise<boolean> {
    const t = (k: string): string => this.#port.i18n.t(k),
      C = this.#claude,
      k = this.key.trim();
    this.#ok = false;
    this.models = [];
    if (!C.Key.looksValid(k)) {
      this.#say('⚠️ ' + t('loader.cg.key.invalid'), 'bad');
      return false;
    }
    this.#say('⏳ ' + t('loader.cg.key.checking'), '');
    try {
      const ms = await C.models(k);
      if (!ms.length) throw new Error(t('loader.cg.key.noModels'));
      const saved = this.#port.prefs.model(this.#acc);
      this.model = saved && ms.some(m => m.id === saved) ? saved : C.defaultModel(ms);
      this.models = ms;
      C.Key.set(this.#acc, k, this.remember);
      this.#ok = true;
      this.#say('✅ ' + (this.remember ? t('loader.cg.key.worksRemembered') : t('loader.cg.key.worksTab')), 'ok');
      return true;
    } catch (e) {
      this.#say('❌ ' + this.#port.i18n.err(e), 'bad');
      return false;
    }
  }

  /** puts the cursor in the key's box */
  focus(): void {
    this.#host.querySelector<HTMLInputElement>('input.cg-key')?.focus();
  }

  /** the four steps */
  steps(): TemplateResult[] {
    const i18n = this.#port.i18n,
      t = (k: string): string => i18n.t(k),
      r = (k: string, slots?: Readonly<Record<string, Kid>>): Kid[] => rich(i18n, k, slots);
    const key = html`<input
      class="noema-input cg-key"
      type="password"
      placeholder="sk-ant-…"
      aria-label=${i18n.t('roadmap.map.new.aiName', { ai: 'claude' })}
      autocomplete="off"
      spellcheck="false"
      .value=${this.key}
      @input=${(e: Event): void => {
        this.key = (e.target as HTMLInputElement).value;
      }}
    />`;
    const model = html`<div class="cg-model" style=${this.models.length ? '' : 'display:none'}>
      <label
        >${t('loader.cg.key.model') + ' '}<select
          class="noema-input"
          @change=${(e: Event): void => {
            this.model = (e.target as HTMLSelectElement).value;
          }}
        >
          ${this.models.map(m => html`<option value=${m.id} ?selected=${m.id === this.model}>${m.name}</option>`)}
        </select>
        ${tip(i18n, t('loader.cg.key.modelTip'))}</label
      >
    </div>`;
    const check = html`<button class="btn small" @click=${(): void => void this.check()}>
      ${'✔️ ' + t('loader.cg.key.paste.checkBtn')}
    </button>`;
    return [
      step(
        i18n,
        t('loader.cg.key.console.title'),
        r('loader.cg.key.console.tip'),
        sub(r('loader.cg.key.console.open', { link: ext('https://platform.claude.com/', 'platform.claude.com') })),
        sub(r('loader.cg.key.console.signUp')),
        sub(t('loader.cg.key.console.confirm')),
        sub(html`<span class="tiny">${t('loader.cg.key.console.have')}</span>`),
      ),
      step(
        i18n,
        t('loader.cg.key.credit.title'),
        t('loader.cg.key.credit.tip'),
        sub(r('loader.cg.key.credit.open', { link: ext('https://platform.claude.com/settings/billing', t('loader.cg.key.credit.link')) })),
        sub(t('loader.cg.key.credit.buy')),
        sub(r('loader.cg.key.credit.limit')),
      ),
      step(
        i18n,
        t('loader.cg.key.create.title'),
        t('loader.cg.key.create.tip'),
        sub(r('loader.cg.key.create.open', { link: ext('https://platform.claude.com/settings/keys', t('loader.cg.key.create.link')) })),
        sub(r('loader.cg.key.create.click')),
        sub(r('loader.cg.key.create.copy')),
      ),
      step(
        i18n,
        t('loader.cg.key.paste.title'),
        t('loader.cg.key.paste.tip'),
        sub(r('loader.cg.key.paste.box'), key),
        sub(r('loader.cg.key.paste.check', { btn: check })),
        plain(
          html`<label class="tiny"
            ><input
              type="checkbox"
              .checked=${this.remember}
              @change=${(e: Event): void => {
                this.remember = (e.target as HTMLInputElement).checked;
              }}
            />${' ' + t('loader.cg.key.paste.remember')}</label
          >`,
        ),
        plain(html`<div class=${'tiny cg-kstat' + (this.status.tone ? ' ' + this.status.tone : '')}>${this.status.text}</div>`, model),
      ),
    ];
  }
}
