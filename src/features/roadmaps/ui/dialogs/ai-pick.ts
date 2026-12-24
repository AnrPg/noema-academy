/**
 * The AI of a Roadmap, as small parts the dialogs put where they want them:
 *   <noema-roadmap-keys>     ✅/➖ Claude and Gemini on this device, a Claude key to use (fires roadmap-keys-changed)
 *   <noema-roadmap-ai-pick>  "Use": the Claude app first (usually the cheapest), then the keys; what each needs
 *   <noema-roadmap-claude-setup>  🤖 the Claude setup's steps in a dialog
 */
import { html, nothing, type TemplateResult } from 'lit';
import { defaultProvider } from '../../domain/dialogs.ts';
import { RoadmapDialog } from './base.ts';
import { openIn } from './open.ts';
import type { DialogsPort } from './port.ts';

export class NoemaRoadmapKeys extends RoadmapDialog {
  static override properties = { ...RoadmapDialog.properties, status: { state: true } };
  declare status: string;

  constructor() {
    super();
    this.status = '';
  }

  async #useKey(): Promise<void> {
    const k = (this.field('.cm-keys input[type=password]')?.value ?? '').trim();
    const C = this.dlg.claudeKey;
    if (!C.looksValid(k)) {
      this.status = '⚠️ ' + this.t('roadmap.map.keys.notClaude');
      return;
    }
    this.status = '⏳';
    try {
      await C.check(k);
      C.set(this.account, k);
      this.status = '';
      this.requestUpdate();
      this.emit('roadmap-keys-changed');
    } catch (e) {
      this.status = '❌ ' + this.i18n.err(e);
    }
  }

  protected override render(): TemplateResult {
    const a = this.data.sources.keys(this.account);
    // i18n-ignore-start (Claude, Gemini: product names)
    return html`<div class="cm-keys">
      <div class="cm-keyrow">
        <b>${a.claude ? '✅ Claude' : '➖ Claude'}</b
        ><span class="tiny">${a.claude ? this.t('roadmap.map.keys.claudeOn') : this.t('roadmap.map.keys.claudeOff')}</span>${this.tip(
          this.t('roadmap.map.keys.claudeTip'),
        )}
      </div>
      ${
        a.claude
          ? nothing
          : html`<div class="row">
              <input
                class="noema-input"
                type="password"
                placeholder=${this.t('roadmap.map.keys.claudePh')}
                aria-label=${this.t('roadmap.map.new.aiName', { ai: 'claude' })}
                autocomplete="off"
              /><button class="btn small" @click=${() => void this.#useKey()}>${this.t('roadmap.map.keys.useKey')}</button
              ><span class="tiny">${this.status}</span>
            </div>`
      }
      <div class="cm-keyrow">
        <b>${a.gemini ? '✅ Gemini' : '➖ Gemini'}</b
        ><span class="tiny">${a.gemini ? this.t('roadmap.map.keys.geminiOn') : this.t('roadmap.map.keys.geminiOff')}</span>${this.tip(
          this.t('roadmap.map.keys.geminiTip'),
        )}
      </div>
    </div>`;
    // i18n-ignore-end
  }
}

export class NoemaRoadmapAiPick extends RoadmapDialog {
  static override properties = { ...RoadmapDialog.properties, what: { type: String }, value: { type: String } };
  /** build (a new Roadmap) · plan (an imported one) */
  declare what: string;
  /** the AI chosen: claudeapp · auto · claude · gemini */
  declare value: string;

  constructor() {
    super();
    this.what = 'build';
    this.value = '';
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.value) {
      const acc = this.account;
      this.value = defaultProvider(this.dlg.prefs(acc).curProvider, {
        cloud: this.data.cloudOn(acc),
        anyKey: !!this.dlg.pick(acc, 'auto'),
      });
    }
  }

  protected override render(): TemplateResult {
    const acc = this.account,
      app = this.value === 'claudeapp',
      cloud = this.data.cloudOn(acc);
    const [before = '', after = ''] = this.t('roadmap.map.ai.firstTime', { link: '\u0001' }).split('\u0001');
    return html`<div>
      <label class="cg-field"
        >${this.t('roadmap.map.ai.use')}<select
          class="noema-input cm-provider"
          .value=${this.value}
          @change=${(e: Event) => {
            this.value = (e.target as HTMLSelectElement).value;
          }}
        >
          <option value="claudeapp" ?selected=${this.value === 'claudeapp'}>${'💬 ' + this.t('roadmap.map.ai.app')}</option>
          <option value="auto" ?selected=${this.value === 'auto'}>${this.t('roadmap.map.ai.auto')}</option>
          <option value="claude" ?selected=${this.value === 'claude'}>${this.t('roadmap.map.ai.claude')}</option>
          <option value="gemini" ?selected=${this.value === 'gemini'}>${this.t('roadmap.map.ai.gemini')}</option>
        </select></label
      >
      <div class="cm-appinfo" style=${app ? '' : 'display: none'}>
        <p>${this.bold('roadmap.map.ai.appIntro', { what: this.what })}</p>
        <ul class="tiny">
          <li>${this.t('roadmap.map.ai.appCheaper')}</li>
          <li>
            ${cloud ? '☁️ ' + this.t('roadmap.map.ai.cloudOk') : html`<span class="cg-warn">${'☁️ ' + this.t('roadmap.map.ai.cloudNeeded')}</span>`}
          </li>
          <li>
            ${before}<button
              class="linklike"
              @click=${(e: Event) => {
                e.preventDefault();
                NoemaRoadmapClaudeSetup.open(this.dlg, acc);
              }}
            >
              ${this.t('roadmap.map.ai.setupLink')}</button
            >${after}
          </li>
        </ul>
      </div>
      <noema-roadmap-keys .account=${acc} style=${app ? 'display: none' : 'display: contents'}></noema-roadmap-keys>
    </div>`;
  }
}

/** 🤖 Set up Claude (the Claude app or a key): the setup's own steps in a dialog. */
export class NoemaRoadmapClaudeSetup extends RoadmapDialog {
  static open(port: DialogsPort, account: string): void {
    const view = port.claudeSetup(account);
    if (!view) return;
    openIn(port, Object.assign(new NoemaRoadmapClaudeSetup(), { account, view }), []);
  }
  view: HTMLElement | null = null;

  protected override render(): TemplateResult {
    return html`${this.head('🤖 ' + this.t('roadmap.map.ai.setupTitle'), this.t('roadmap.map.ai.setupSub'))}${this.view ?? nothing}
      <div class="row noema-ovfoot">${this.closeButton()}</div>`;
  }
}
