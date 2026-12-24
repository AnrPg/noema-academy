/**
 * Me › Profile (<noema-acc-profile>): the name and emoji, "About me" (the tutor's learner profile), asking which subject on
 * start, the PIN of a profile of this device, the XP of each subject (named by its title or its Roadmap step, never by
 * its id), switch subject or profile, and — for a profile of this device — deleting it (its backup is downloaded first).
 */
import { html, nothing } from 'lit';
import { subjectLabel } from '../domain/account.ts';
import { AccountElement } from './base.ts';

/** a profile's PIN as it is kept: SHA-256 of "<id>:<pin>", hex */
async function pinHash(id: string, pin: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id + ':' + pin));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

export class NoemaAccProfile extends AccountElement {
  static override properties = { ...AccountElement.properties, subjects: { state: true } };
  declare subjects: readonly { readonly id: string; readonly title?: string }[];

  constructor() {
    super();
    this.subjects = [];
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
    const E = this.E;
    E.subjectsFor(E.account().id).then(
      l => {
        this.subjects = l;
      },
      (e: unknown) => {
        E.report(e, 'engine.acc.xpChips'); // the chips keep the names they have
      },
    );
  }
  private label(sid: string): string {
    const E = this.E,
      s = E.subject();
    const step = E.stepTitle(E.account().id, sid);
    return subjectLabel(sid, this.subjects, s, step === null ? null : { title: step });
  }
  private val(sel: string): string {
    return this.querySelector<HTMLInputElement | HTMLTextAreaElement>(sel)?.value ?? '';
  }
  private async saveProfile(): Promise<void> {
    const E = this.E,
      acc = E.account();
    const patch = { name: this.val('[data-f="name"]').trim() || acc.name, emoji: this.val('[data-f="emoji"]').trim() || acc.emoji || '🙂' };
    const learner = this.val('[data-f="learner"]').trim();
    const ask = !!this.querySelector<HTMLInputElement>('[data-f="ask"]')?.checked;
    E.putAccountSettings({ learner, askSubjectOnStart: ask });
    if (acc.kind === 'local') {
      const pin = this.val('[data-f="pin"]');
      const a = { ...acc, ...patch, ...(pin ? { pin: await pinHash(acc.id, pin) } : {}) };
      E.data.saveLocalProfile(a);
    } else {
      try {
        await E.data.saveCloudProfile({ ...patch, learner });
      } catch (e) {
        E.toast('⚠️ ' + this.errText(e));
      }
    }
    E.toast(this.t('engine.acc.savedReloading'));
    E.reload(600);
  }
  override render(): unknown {
    const E = this.E,
      acc = E.account(),
      set = E.accountSettings();
    const bySub = Object.entries(E.xpBySubject()).sort((a, b) => b[1] - a[1]);
    const askOn = typeof set['askSubjectOnStart'] === 'boolean' ? set['askSubjectOnStart'] : E.askSubjectOnStartDefault();
    const learner = typeof set['learner'] === 'string' && set['learner'] ? set['learner'] : (acc.learner ?? '');
    return html`<div class="row">
        <div class="field grow"><label>${this.t('engine.acc.name')}</label><input data-f="name" .value=${acc.name} maxlength="30" /></div>
        <div class="field">
          <label>${this.t('engine.acc.emoji')}</label
          ><input data-f="emoji" .value=${acc.emoji ?? '🙂'} maxlength="4" style="width:80px;text-align:center;font-size:22px" />
        </div>
      </div>
      <div class="field">
        <label>${this.t('engine.acc.aboutMe')} ${this.tip(this.t('engine.acc.aboutMeTip'))}</label
        ><textarea
          data-f="learner"
          class="answer"
          style="min-height:90px"
          placeholder=${this.t('engine.acc.learnerPh')}
          .value=${learner}
        ></textarea>
      </div>
      <label class="row" style="margin:8px 0"
        ><input data-f="ask" type="checkbox" .checked=${askOn} />${this.t('engine.acc.askOnStart')}</label
      >
      ${
        acc.kind === 'local'
          ? html`<div class="field">
              <label>${this.t('engine.acc.pin')}</label>
              <div class="row">
                <input
                  data-f="pin"
                  type="password"
                  inputmode="numeric"
                  maxlength="8"
                  placeholder=${acc.pin ? this.t('engine.acc.newPin') : this.t('engine.acc.optPin')}
                />
                ${
                  acc.pin
                    ? html`<button
                        class="btn small"
                        @click=${() => {
                          E.data.saveLocalProfile({ ...acc, pin: null });
                          E.toast(this.t('engine.acc.pinRemoved'));
                        }}
                      >
                        ${this.t('engine.acc.removePin')}
                      </button>`
                    : nothing
                }
              </div>
            </div>`
          : nothing
      }
      ${
        bySub.length
          ? html`<div class="field">
              <label>${this.t('engine.acc.xpBySubject')}</label>
              <div class="row">
                ${bySub.map(([sid, xp]) => html`<span class="pill" data-sid=${sid}>${this.t('engine.acc.xpChip', { title: this.label(sid), n: xp })}</span>`)}
              </div>
            </div>`
          : nothing
      }
      <div class="row" style="margin-top:14px">
        <button class="btn primary" @click=${() => void this.saveProfile()}>${this.t('engine.acc.saveProfile')}</button>
        <button
          class="btn"
          @click=${() => {
            E.close();
            E.openSubjectPicker();
          }}
        >
          📚 ${this.t('top.switchSubject')}
        </button>
        <button
          class="btn"
          @click=${() => {
            E.close();
            E.openAccountPicker();
          }}
        >
          👥 ${this.t('engine.acc.switchProfile')}
        </button>
      </div>
      ${
        acc.kind === 'local'
          ? html`<div class="dangerzone">
              <b>${this.t('engine.acc.danger')}</b>
              <p class="tiny">${this.t('engine.acc.deleteNote')}</p>
              <button
                class="btn small"
                @click=${() => {
                  E.confirm(
                    this.t('engine.acc.deleteConfirm', { name: acc.name }),
                    this.guard('account.profile.delete', async () => {
                      await E.data.deleteLocalProfile(acc.id);
                      E.reload(800);
                    }),
                  );
                }}
              >
                🗑️ ${this.t('engine.acc.deleteProfile')}
              </button>
            </div>`
          : nothing
      }`;
  }
}
