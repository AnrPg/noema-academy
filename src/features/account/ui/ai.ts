/**
 * Me › AI (<noema-acc-ai>): Gemini (the tutor and every in-app AI helper: the key, the model, find the models, a test
 * call), Claude (optional: the API key for ✨ Create with Claude and Roadmaps, never synced; the model, the spending limits,
 * the AI that builds Roadmaps) and the language of the AI conversations; "Save settings" writes them all.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { AccountElement } from './base.ts';

type Models = readonly { readonly id: string; readonly name: string }[];

export class NoemaAccAi extends AccountElement {
  static override properties = {
    ...AccountElement.properties,
    gstat: { state: true },
    gmodels: { state: true },
    cstat: { state: true },
    cmodels: { state: true },
    hasKey: { state: true },
  };
  /** the Gemini line under the model; the models found */
  declare gstat: string | null;
  declare gmodels: readonly string[] | null;
  /** the Claude line under the key; the models the key can use (null: not asked yet) */
  declare cstat: string;
  declare cmodels: { list: Models; def: string } | null;
  declare hasKey: boolean;

  constructor() {
    super();
    this.gstat = null;
    this.gmodels = null;
    this.cstat = '';
    this.cmodels = null;
    this.hasKey = false;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
    const CL = this.E.claude();
    this.hasKey = !!CL?.Key.get(this.E.account().id);
    if (this.hasKey) setTimeout(() => void this.checkClaude(), 0);
  }
  private q(f: string): HTMLInputElement | null {
    return this.querySelector<HTMLInputElement>(`[data-f="${f}"]`);
  }
  private qs(f: string): HTMLSelectElement | null {
    return this.querySelector<HTMLSelectElement>(`[data-f="${f}"]`);
  }
  /** an account key's JSON value (null: none, or unreadable) */
  private jget(k: string): unknown {
    try {
      const v = this.E.kv.get(k);
      return v == null ? null : (JSON.parse(v) as unknown);
    } catch {
      return null; // an unreadable value: the default
    }
  }
  private budget(): number {
    const b = this.jget('claudeBudget');
    return typeof b === 'number' ? b : 15;
  }
  /** checks the Claude key in the field (none: forgets it) → whether the settings may be saved */
  private async checkClaude(): Promise<boolean> {
    const CL = this.E.claude(),
      acc = this.E.account().id;
    if (!CL) return true;
    const k = (this.q('ckey')?.value ?? '').trim();
    if (!k) {
      CL.Key.forget(acc);
      this.cstat = this.t('engine.acc.noClaudeKey');
      return true;
    }
    if (!CL.Key.looksValid(k)) {
      this.cstat = '⚠️ ' + this.t('engine.acc.notClaudeKey');
      return false;
    }
    this.cstat = '⏳ ' + this.t('engine.acc.checking');
    try {
      const ms = await CL.models(k);
      this.cmodels = { list: ms, def: CL.defaultModel(ms) };
      const remember = !!this.q('remember')?.checked;
      CL.Key.set(acc, k, remember);
      this.hasKey = true;
      this.cstat = '✅ ' + (remember ? this.t('engine.acc.keyWorksRemembered') : this.t('engine.acc.keyWorksTab'));
      return true;
    } catch (e) {
      this.cstat = '❌ ' + this.errText(e);
      return false;
    }
  }
  private async detect(): Promise<void> {
    const E = this.E,
      S = E.settings();
    S.apiKey = (this.q('key')?.value ?? '').trim();
    this.gstat = this.t('engine.acc.detecting');
    try {
      const ms = await E.gemini.detect();
      this.gmodels = ms;
      this.gstat = this.t('engine.acc.foundModels', { n: ms.length, model: S.model ?? '' });
    } catch (e) {
      this.gstat = '⚠️ ' + this.errText(e);
    }
  }
  private async test(): Promise<void> {
    const E = this.E,
      S = E.settings();
    S.apiKey = (this.q('key')?.value ?? '').trim();
    S.model = this.qs('model')?.value ?? S.model;
    E.save();
    this.gstat = this.t('engine.acc.testing');
    try {
      const t = await E.gemini.test('Reply with exactly: ' + this.t('engine.acc.testReply')); // i18n-ignore (a prompt)
      this.gstat = '✅ ' + t.trim().slice(0, 80);
    } catch (e) {
      this.gstat = '⚠️ ' + this.errText(e);
    }
  }
  private async saveAll(): Promise<void> {
    const E = this.E,
      S = E.settings(),
      CL = E.claude(),
      acc = E.account().id;
    S.apiKey = (this.q('key')?.value ?? '').trim();
    S.model = this.qs('model')?.value ?? S.model;
    S.chatLang = this.qs('chatLang')?.value ?? S.chatLang;
    E.save();
    const prov = this.qs('curProv')?.value ?? '';
    E.putAccountSettings({ curProvider: prov || undefined, curBudget: Math.max(1, +(this.q('nbudget')?.value ?? '') || 8) });
    if (CL) {
      E.kv.set('claudeBudget', JSON.stringify(Math.max(1, +(this.q('cbudget')?.value ?? '') || 15)));
      const cm = this.qs('cmodel')?.value ?? '';
      if (cm) E.kv.set('claudeModel', JSON.stringify(cm));
      else E.kv.del('claudeModel');
      const k = (this.q('ckey')?.value ?? '').trim();
      if (k !== CL.Key.get(acc) || !!this.q('remember')?.checked !== CL.Key.remembered(acc)) {
        if (!(await this.checkClaude())) return;
      }
    }
    E.close();
    E.route();
    E.toast(this.t('engine.acc.saved'));
  }

  private geminiBox(): TemplateResult {
    const E = this.E,
      S = E.settings();
    const models = this.gmodels ?? (S.models.length ? S.models : E.gemini.fallbackModels);
    return html`<div>
      ${
        !S.apiKey
          ? html`<div class="callout warn">
              <span class="ci">🔑</span><b class="t">${this.t('engine.acc.noGeminiKey')}</b>
              <div>
                ${this.t('engine.acc.freeTwoMin') + ' '}<button
                  class="linkish"
                  @click=${() => {
                    E.openGuide('gemini');
                  }}
                >
                  ${this.t('engine.acc.showMeHow')}
                </button>
              </div>
            </div>`
          : nothing
      }
      <div class="field">
        <label>${this.t('engine.acc.geminiKey') + ' '}${this.tip(this.t('engine.acc.geminiKeyTip'))}</label>
        <input
          data-f="key"
          type="password"
          .value=${S.apiKey ?? ''}
          placeholder="AIza…"
          autocomplete="off"
          aria-label=${this.t('engine.acc.geminiKey')}
        />
        <div class="tiny">${E.account().kind === 'cloud' ? this.t('engine.acc.keyStoredCloud') : this.t('engine.acc.keyStoredLocal')}</div>
      </div>
      <div class="field">
        <label>${this.t('engine.acc.geminiModel')}</label>
        <select data-f="model" aria-label=${this.t('engine.acc.geminiModel')}>
          ${models.map(m => html`<option value=${m} ?selected=${m === S.model}>${m}</option>`)}
        </select>
        <div class="row">
          <button class="btn small" @click=${() => void this.detect()}>🔍 ${this.t('engine.acc.detectModels')}</button>
          <button class="btn small" @click=${() => void this.test()}>🧪 ${this.t('engine.acc.test')}</button>
        </div>
        <div class="tiny">
          ${this.gstat ?? (S.model ? this.t('engine.acc.currentModel', { model: S.model }) : this.t('engine.acc.modelOnFirstUse'))}
        </div>
      </div>
    </div>`;
  }

  private claudeBox(): TemplateResult {
    const E = this.E,
      CL = E.claude(),
      acc = E.account().id;
    if (!CL) return html`<p class="tiny">${this.t('engine.acc.noClaudeModule')}</p>`;
    const set = E.accountSettings();
    const sm = this.jget('claudeModel'),
      savedModel = typeof sm === 'string' ? sm : '';
    const prov = typeof set['curProvider'] === 'string' ? set['curProvider'] : '';
    const provs: readonly (readonly [string, string])[] = [
      ['', this.t('engine.acc.prov_rec')],
      ['claudeapp', '💬 ' + this.t('engine.acc.prov_claudeapp')],
      ['auto', this.t('engine.acc.prov_auto')],
      ['claude', this.t('engine.acc.prov_claude')],
      ['gemini', this.t('engine.acc.prov_gemini')],
    ];
    const cm = this.cmodels;
    return html`<div>
      <p class="tiny">${this.t('engine.acc.claudeIntro')}</p>
      <div class="field">
        <label>${this.t('engine.acc.claudeKey') + ' '}${this.tip(this.t('engine.acc.claudeKeyTip'))}</label>
        <input
          data-f="ckey"
          type="password"
          .value=${CL.Key.get(acc)}
          placeholder="sk-ant-…"
          autocomplete="off"
          spellcheck="false"
          aria-label=${this.t('engine.acc.claudeKey')}
        />
        <label class="row tiny"
          ><input
            data-f="remember"
            type="checkbox"
            .checked=${CL.Key.remembered(acc) || !CL.Key.get(acc)}
          />${this.t('engine.acc.remember')}</label
        >
        <div class="row">
          <button class="btn small" @click=${() => void this.checkClaude()}>✔️ ${this.t('engine.acc.checkKey')}</button>
          ${
            this.hasKey
              ? html`<button
                  class="btn small ghost"
                  @click=${() => {
                    CL.Key.forget(acc);
                    const k = this.q('ckey');
                    if (k) k.value = '';
                    this.cstat = '🗑 ' + this.t('engine.acc.keyRemoved');
                  }}
                >
                  ${this.t('engine.acc.removeKey')}
                </button>`
              : nothing
          }
        </div>
        <div class="tiny">${this.cstat}</div>
      </div>
      <div class="field">
        <label>${this.t('engine.acc.claudeModel') + ' '}${this.tip(this.t('engine.acc.claudeModelTip'))}</label>
        <select data-f="cmodel" aria-label=${this.t('engine.acc.claudeModel')}>
          <option value="">${this.t('engine.acc.newestSonnet') + (cm ? ' — ' + cm.def : '')}</option>
          ${
            cm
              ? cm.list.map(m => html`<option value=${m.id} ?selected=${m.id === savedModel}>${m.name}</option>`)
              : savedModel
                ? html`<option value=${savedModel} selected>${savedModel}</option>`
                : nothing
          }
        </select>
      </div>
      <div class="row">
        <div class="field">
          <label>${this.t('engine.acc.limitSubject')}</label
          ><input
            data-f="cbudget"
            type="number"
            min="1"
            step="1"
            .value=${String(this.budget())}
            style="width:90px"
            aria-label=${this.t('engine.acc.limitSubjectAria')}
          />
        </div>
        <div class="field">
          <label>${this.t('engine.acc.limitStep')}</label
          ><input
            data-f="nbudget"
            type="number"
            min="1"
            step="1"
            .value=${String(typeof set['curBudget'] === 'number' ? set['curBudget'] : 8)}
            style="width:90px"
            aria-label=${this.t('engine.acc.limitStepAria')}
          />
        </div>
      </div>
      <div class="field">
        <label>${this.t('engine.acc.curAI') + ' '}${this.tip(this.t('engine.acc.curAITip'))}</label>
        <select data-f="curProv" aria-label=${this.t('engine.acc.curAI')}>
          ${provs.map(([v, l]) => html`<option value=${v} ?selected=${prov === v}>${l}</option>`)}
        </select>
      </div>
      <div class="row">
        <button
          class="btn small"
          @click=${() => {
            E.close();
            E.claudeGuide();
          }}
        >
          ✨ ${this.t('engine.acc.createWithClaude')}
        </button>
        <button
          class="btn small"
          @click=${() => {
            E.openMenu('help');
          }}
        >
          ❓ ${this.t('engine.acc.howClaude')}
        </button>
      </div>
    </div>`;
  }

  /** 🗣 the language of the AI conversations: automatic, the course's language, every UI language (the tutor's choices) */
  private langBox(): TemplateResult {
    const E = this.E,
      S = E.settings(),
      sub = E.subject();
    return html`<div>
      <div class="field">
        <label>${this.t('engine.acc.chatLang') + ' '}${this.tip(this.t('engine.acc.chatLangTip'))}</label>
        <select data-f="chatLang" title=${this.t('engine.tutor.chatLangTip')} aria-label=${this.t('engine.tutor.chatLangAria')}>
          ${E.chatLangs().map(
            ([v, l]) => html`<option value=${v} ?selected=${E.chatLangIs(v) || (!v && !S.chatLang)} lang=${v || nothing}>🗣 ${l}</option>`,
          )}
        </select>
        <div class="tiny">${this.t('engine.acc.chatLangNote', { title: sub.title, lang: E.langName(sub.language || 'en') })}</div>
      </div>
    </div>`;
  }

  override render(): unknown {
    const E = this.E,
      S = E.settings(),
      chat = S.chatLang ?? '';
    return html`${this.section('🤖', this.t('engine.acc.secGemini'), this.geminiBox(), {
        status: { ok: !!S.apiKey, text: S.apiKey ? this.t('engine.acc.keySet') : this.t('engine.acc.noKey') },
        open: !S.apiKey,
      })}
      ${this.section('✨', this.t('engine.acc.secClaude'), this.claudeBox(), {
        status: { ok: true, text: this.hasKey ? this.t('engine.acc.claudeOnDevice') : this.t('engine.acc.claudeAppNoKey') },
        info: this.t('engine.acc.secClaudeInfo'),
      })}
      ${this.section('🗣️', this.t('engine.acc.chatLang'), this.langBox(), {
        status: { ok: true, text: chat ? E.langName(chat) : this.t('engine.acc.chatLangAuto', { lang: E.langName(E.uiLang()) }) },
      })}
      <div class="row" style="justify-content:flex-end;margin-top:16px">
        <button class="btn primary" data-act="save-settings" @click=${() => void this.saveAll()}>
          ${this.t('engine.acc.saveSettings')}
        </button>
      </div>`;
  }
}
