/**
 * Me › Data and sync › the cloud (<noema-acc-cloud>): what to do when the site has no cloud (the owner's and GitHub's
 * guides), signing in, a profile of this device while signed in (open the cloud account, or copy this profile into it),
 * and the signed-in account: its sync status, sync now, a snapshot, a database file, signing out, the connection check,
 * the snapshots (download, restore, delete) and the friends' guide.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { CloudSnapshotRow, CloudStatusView, SelfTestStep } from '../../../ports/account-data.ts';
import { snapshotLabelKey } from '../domain/account.ts';
import { AccountElement } from './base.ts';

export class NoemaAccCloud extends AccountElement {
  static override properties = {
    ...AccountElement.properties,
    status: { state: true },
    snaps: { state: true },
    snapErr: { state: true },
    checks: { state: true },
    checking: { state: true },
  };
  declare status: CloudStatusView | null;
  declare snaps: readonly CloudSnapshotRow[] | null;
  declare snapErr: unknown;
  declare checks: { rows: readonly SelfTestStep[]; bad: number | null } | null;
  declare checking: boolean;
  #wired = false;
  /** stops the status listener: called when the element leaves the page (each visit of Me › Data makes a new one) */
  #off: (() => void) | null = null;

  constructor() {
    super();
    this.status = null;
    this.snaps = null;
    this.snapErr = null;
    this.checks = null;
    this.checking = false;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
    const C = this.E.data.cloud,
      sess = C.configured() ? C.session() : null;
    if (sess && this.E.account().kind === 'cloud' && !this.#wired) {
      this.#wired = true;
      this.#off = C.onStatus(s => {
        this.status = { ...s };
      });
      this.status = { ...C.status() };
      void this.drawSnaps();
    }
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#off?.();
    this.#off = null;
    this.#wired = false;
  }
  private async drawSnaps(): Promise<void> {
    try {
      this.snaps = await this.E.data.cloud.listSnapshots();
      this.snapErr = null;
    } catch (e) {
      this.snapErr = e;
    }
  }
  private snapLabel(l: string): string {
    const k = snapshotLabelKey(l);
    return k ? this.t(k) : l;
  }
  private warn(e: unknown, ms?: number): void {
    this.E.toast('⚠️ ' + this.errText(e), ms);
  }

  private async runChecks(): Promise<void> {
    this.checking = true;
    const rows = new Map<string, SelfTestStep>();
    this.checks = { rows: [], bad: null };
    try {
      const res = await this.E.data.cloud.selfTest(st => {
        rows.set(st.name, st);
        this.checks = { rows: [...rows.values()], bad: null };
      });
      this.checks = { rows: [...rows.values()], bad: res.filter(r => !r.ok).length };
    } finally {
      this.checking = false;
    }
  }
  private selfTestBox(): TemplateResult {
    const c = this.checks;
    return html`<div>
      <p class="tiny">${this.t('engine.cl.checkNote')}</p>
      <button class="btn primary" ?disabled=${this.checking} @click=${this.guard('account.selftest', () => this.runChecks())}>
        🩺 ${this.t('engine.cl.runCheck')}
      </button>
      <div class="selftest">
        ${(c?.rows ?? []).map(
          st =>
            html`<div class=${'strow ' + (st.running ? 'run' : st.ok ? 'ok' : 'bad')}>
              <span class="sti">${st.running ? '⏳' : st.ok ? '✅' : '❌'}</span><b>${st.name}</b>${
                st.ms != null
                  ? html`<span class="tiny"> ${this.t('engine.cl.ms', { n: st.ms })} ${st.note ? '· ' + st.note : ''}</span>`
                  : nothing
              }${st.error ? html`<div class="tiny">⚠️ ${this.errText(st.error)}</div>` : nothing}${
                st.hint ? html`<div class="tiny sthint">👉 ${st.hint}</div>` : nothing
              }
            </div>`,
        )}
        ${
          c && c.bad !== null
            ? html`<div class=${'fb ' + (c.bad ? 'bad' : 'ok')}>
                ${c.bad ? this.t('engine.cl.checksFailed', { n: c.bad }) : this.t('engine.cl.allWorks')}
              </div>`
            : nothing
        }
      </div>
    </div>`;
  }

  private snapsBody(): TemplateResult {
    const E = this.E,
      D = E.data,
      acc = E.account().id;
    if (this.snapErr) return html`<p class="tiny">⚠️ ${this.errText(this.snapErr)}</p>`;
    const list = this.snaps ?? [];
    return html`${this.snaps && !list.length ? html`<p class="tiny">${this.t('engine.cl.noSnaps')}</p>` : nothing}
    ${list.map(
      sn =>
        html`<div class="subrow">
          <div class="grow">
            <b>${this.snapLabel(sn.label)}</b>
            <div class="tiny">${this.when(sn.created_at)} · ${this.bytes(sn.size_bytes ?? 0)}</div>
          </div>
          <button class="btn small" @click=${this.guard('account.snapshot.download', () => D.downloadSnapshot(sn.id))}>⬇️</button>
          <button
            class="btn small"
            @click=${() => {
              E.confirm(
                this.t('engine.cl.restoreSnapConfirm'),
                this.guard('account.snapshot.restore', async () => {
                  await D.restoreSnapshot(sn.id, acc, this.t('engine.cl.snapBeforeRestore'));
                  E.toast(this.t('engine.bk.restored'));
                  E.reload(900);
                }),
              );
            }}
          >
            ${this.t('engine.bk.restore')}
          </button>
          <button
            class="iconbtn"
            @click=${this.guard('account.snapshot.delete', async () => {
              await D.cloud.deleteSnapshot(sn.id);
              await this.drawSnaps();
            })}
          >
            🗑️
          </button>
        </div>`,
    )}`;
  }

  override render(): unknown {
    const E = this.E,
      D = E.data,
      C = D.cloud,
      acc = E.account();
    if (!C.configured())
      return html`<div class="callout warn">
          <span class="ci">☁️</span><b class="t">${this.t('engine.cl.notSetUp')}</b>
          <div>${this.t('engine.cl.notSetUpNote')}</div>
        </div>
        ${this.section('🛠️', this.t('engine.cl.secOwner'), E.guideBody('cloudOwner', true), { open: true })}
        ${this.section('🐙', this.t('engine.cl.secGithub'), E.guideBody('github', true))}`;
    const sess = C.session();
    if (!sess)
      return html`<p>${this.t('engine.cl.signInIntro')}</p>
        <button
          class="btn ai"
          @click=${() => {
            E.close();
            E.openAccountPicker();
          }}
        >
          ☁️ ${this.t('engine.cl.signIn')}
        </button>
        ${this.section('☁️', this.t('engine.cl.secHow'), E.guideBody('cloudUser', true))}
        ${this.section('👥', this.t('engine.cl.secFriends'), E.guideBody('friends', true))}`;
    if (acc.kind !== 'cloud')
      return html`<p>${this.t('engine.cl.localWhileSignedIn', { email: sess.user.email, name: acc.name })}</p>
        <div class="row">
          <button
            class="btn primary"
            @click=${() => {
              D.open('u_' + sess.user.id, E.subject().id);
            }}
          >
            ${this.t('engine.cl.switchToCloud')}
          </button>
          <button
            class="btn"
            @click=${() => {
              E.confirm(
                this.t('engine.cl.copyConfirm', { name: acc.name }),
                this.guard('account.copyToCloud', async () => {
                  const target = await D.copyToCloud(acc.id, sess.user.id, this.t('engine.cl.snapBeforeCopy', { name: acc.name }));
                  E.toast(this.t('engine.cl.copied'));
                  D.open(target, E.subject().id);
                }),
              );
            }}
          >
            ⬆️ ${this.t('engine.cl.copyBtn')}
          </button>
        </div>`;
    const s = this.status ?? {};
    return html`<p class="tiny">${this.t('engine.cl.signedInAs', { email: sess.user.email })}</p>
      <div>
        <div class="row">
          <span class=${'pill ' + (s.error ? '' : 'c')}
            >${
              s.error
                ? '⚠️ ' + this.errText(s.error)
                : s.syncing
                  ? '🔄 ' + this.t('engine.cl.syncing')
                  : '✅ ' + this.t('engine.cl.synced', { time: s.lastSync ? this.time(s.lastSync) : '' })
            }</span
          >
          ${s.pending ? html`<span class="pill">${this.t('engine.cl.pending', { n: s.pending })}</span>` : nothing}
        </div>
      </div>
      <div class="row" style="margin:10px 0">
        <button
          class="btn"
          @click=${async () => {
            try {
              const n = await D.syncNow(acc.id);
              E.toast(n ? this.t('engine.cl.pulled', { n }) : this.t('engine.cl.upToDate'));
              if (n) E.reload(800);
            } catch (e) {
              this.warn(e);
            }
          }}
        >
          🔄 ${this.t('engine.cl.syncNow')}
        </button>
        <button
          class="btn"
          @click=${async () => {
            try {
              await C.snapshot();
              E.toast('📸 ' + this.t('engine.cl.snapSaved'));
              await this.drawSnaps();
            } catch (e) {
              this.warn(e);
            }
          }}
        >
          📸 ${this.t('engine.cl.takeSnap')}
        </button>
        <label class="btn"
          >🗄️ ${this.t('engine.cl.uploadDb')}<input
            type="file"
            accept=".db,.sqlite,.gz,.zip,.json"
            style="display:none"
            @change=${async (e: Event) => {
              const f = (e.target as HTMLInputElement).files?.[0];
              if (!f) return;
              try {
                await C.uploadFile('db', f);
                E.toast('☁️ ' + this.t('engine.cl.dbUploaded'));
              } catch (er) {
                this.warn(er, 4000);
              }
            }}
        /></label>
        <button
          class="btn ghost"
          @click=${this.guard('account.signout', async () => {
            if (!(await D.signOut(acc.id))) return; // the person chose to stay signed in
            E.reload();
          })}
        >
          ${this.t('engine.cl.signOut')}
        </button>
      </div>
      ${this.section('🩺', this.t('engine.cl.secCheck'), this.selfTestBox(), { info: this.t('engine.cl.checkInfo') })}
      ${this.section('📸', this.t('engine.cl.secSnaps'), this.snapsBody(), { open: true, info: this.t('engine.cl.snapsInfo') })}
      ${this.section('👥', this.t('engine.cl.secFriends'), E.guideBody('friends', true))}`;
  }
}
