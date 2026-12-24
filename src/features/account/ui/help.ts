/**
 * Help (#/help, <noema-acc-help>): every setup guide in its own section, with "done" or "not set up yet" where the app can
 * tell; ✨ Set up Claude shows the same numbered steps as "Create with Claude" (both ways), built when it is first opened.
 */
import { html } from 'lit';
import { AccountElement } from './base.ts';

export interface SetupState {
  readonly gemini: boolean;
  readonly backupFolder: boolean;
  readonly cloudUser: boolean;
  readonly cloudOwner: boolean;
  readonly claude: boolean;
}

export class NoemaAccHelp extends AccountElement {
  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }
  private state(): SetupState {
    const E = this.E,
      acc = E.account();
    return {
      gemini: !!E.settings().apiKey,
      backupFolder: !!E.data.backup.lastFolder(acc.id),
      cloudUser: acc.kind === 'cloud',
      cloudOwner: E.data.cloud.configured(),
      claude: !!E.claude()?.Key.get(acc.id),
    };
  }
  override render(): unknown {
    const E = this.E,
      st = this.state(),
      acc = E.account().id;
    return html`<p class="tiny" style="margin:0 0 10px">${this.t('engine.help.intro')}</p>
      ${E.guides().map(g => {
        const view = E.claudeSetupView;
        if (g.id !== 'claude' || !view) {
          const done = g.id in st ? st[g.id as keyof SetupState] : null;
          return this.section(g.icon, g.title, E.guideBody(g.id), {
            status:
              done === null
                ? null
                : done
                  ? { ok: true, text: this.t('engine.help.done') }
                  : { ok: false, text: this.t('engine.help.notSetUp') },
          });
        }
        const holder = document.createElement('div');
        holder.className = 'claudesetup';
        return this.section(g.icon, g.title, html`<div>${E.guideBody(g.id)}${holder}</div>`, {
          status: st.claude ? { ok: true, text: this.t('engine.help.apiKeyHere') } : null,
          onToggle: d => {
            if (d.open && !holder.firstChild) holder.append(view(acc));
          },
        });
      })}`;
  }
}
