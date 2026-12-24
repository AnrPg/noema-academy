/**
 * Me › Data and sync › Backup & restore (<noema-acc-backup>): download a backup, the automatic backup to a folder, restore
 * from a file (replace, merge, or as a new profile), this device's restore points, the outside activities let open
 * without asking, the space on this device and, where Python activities can run, Python for offline. Every way back goes
 * through the account's use cases (src/features/account/application), which never lose packs or progress.
 */
import { html, nothing, render, type TemplateResult } from 'lit';
import type { BackupFile, FolderHandle, RestorePointRow } from '../../../ports/account-data.ts';
import { restorePointName } from '../domain/account.ts';
import { AccountElement } from './base.ts';

interface FolderState {
  readonly supported: boolean;
  readonly hd: FolderHandle | null;
  readonly ok: boolean;
  readonly last: number;
}

export class NoemaAccBackup extends AccountElement {
  static override properties = { ...AccountElement.properties, st: { state: true } };
  declare st: { folder: FolderState; points: readonly RestorePointRow[]; convs: number; lastDl: number } | null;
  /** the folder's status when the page opened (the section's pill) */
  #fs0: FolderState | null = null;
  #secrets = false;

  constructor() {
    super();
    this.st = null;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents'; // its sections are the page's own items (.ns-accbody's gap)
    void this.load();
  }
  private async folder(): Promise<FolderState> {
    const A = this.E.data.autoBackup,
      acc = this.E.account().id;
    const supported = A.supported();
    const hd = supported ? await A.handle(acc) : null;
    return { supported, hd, ok: hd ? await A.permitted(hd) : false, last: this.E.data.backup.lastFolder(acc) };
  }
  private async load(): Promise<void> {
    const acc = this.E.account().id,
      B = this.E.data.backup;
    try {
      const folder = await this.folder();
      this.#fs0 = folder;
      this.st = { folder, points: await B.listRestorePoints(acc), convs: await B.conversations(acc), lastDl: B.lastDownload(acc) };
    } catch (e) {
      this.E.report(e, 'account.backup.load');
      this.E.toast('⚠️ ' + this.errText(e));
    }
  }
  private async redrawFolder(): Promise<void> {
    if (this.st) this.st = { ...this.st, folder: await this.folder() };
  }
  /** after a restore the page starts again on the restored data */
  private restored(key: string): void {
    this.E.toast(this.t(key));
    this.E.reload(700);
  }

  private folderBody(f: FolderState): TemplateResult {
    const E = this.E,
      A = E.data.autoBackup,
      acc = E.account().id;
    if (!f.supported)
      return html`<p class="tiny">${this.t('engine.bk.noFolders')}</p>
        ${E.guideButton('backupFolder', '📁 ' + this.t('engine.bk.howFolders'))}`;
    const hd = f.hd;
    if (!hd)
      return html`${E.guideBody('backupFolder', true)}<button
          class="btn primary"
          @click=${async () => {
            try {
              const n = await A.choose(acc);
              E.toast('✅ ' + this.t('engine.bk.autoTo', { folder: n }));
              await this.redrawFolder();
            } catch (e) {
              if ((e as { name?: string } | null)?.name !== 'AbortError') E.toast('⚠️ ' + this.errText(e));
            }
          }}
        >
          📁 ${this.t('engine.bk.chooseFolder')}
        </button>`;
    return html`<div class="row">
        <span class=${'pill ' + (f.ok ? 'c' : 'warnpill')}
          >${f.ok ? '✅ ' + this.t('engine.bk.onFolder', { folder: hd.name }) : '⏸️ ' + this.t('engine.bk.pausedFolder', { folder: hd.name })}</span
        >
        ${
          f.ok
            ? html`<button
                class="btn small"
                @click=${this.guard('account.folder.run', async () => {
                  await A.run(acc, true);
                  E.toast('💾 ' + this.t('engine.bk.backedUp'));
                  await this.redrawFolder();
                })}
              >
                ${this.t('engine.bk.backUpNow')}
              </button>`
            : html`<button
                class="btn small primary"
                @click=${this.guard('account.folder.resume', async () => {
                  if (await A.permitted(hd, true)) {
                    await A.start(acc);
                    await A.run(acc, true);
                    E.toast('✅ ' + this.t('engine.bk.resumed'));
                  }
                  await this.redrawFolder();
                })}
              >
                ${this.t('engine.bk.resume')}
              </button>`
        }
        <button
          class="btn small ghost"
          @click=${this.guard('account.folder.off', async () => {
            await A.disable(acc);
            await this.redrawFolder();
          })}
        >
          ${this.t('engine.bk.turnOff')}
        </button>
      </div>
      <div class="tiny" style="margin-top:6px">${this.t('engine.bk.lastFolder', { when: this.when(f.last), folder: hd.name })}</div>`;
  }

  private pointsBody(pts: readonly RestorePointRow[]): TemplateResult {
    const E = this.E,
      D = E.data,
      acc = E.account();
    if (!pts.length) return html`<p class="tiny">${this.t('engine.bk.noPoints')}</p>`;
    return html`${pts.map(p => {
      const n = restorePointName(p, k => this.i18n.has(k));
      return html`<div class="subrow">
        <div class="grow">
          <b>${'key' in n ? this.t(n.key, n.params as Record<string, string>) : n.text}</b>
          <div class="tiny">${this.when(p.at)} · ${this.bytes(p.size)}</div>
        </div>
        <button class="btn small" @click=${this.guard('account.restorePoint.download', () => D.downloadRestorePoint(p.key))}>⬇️</button>
        <button
          class="btn small"
          @click=${() => {
            E.confirm(
              this.t(acc.kind === 'cloud' ? 'engine.bk.goBackCloud' : 'engine.bk.goBack'),
              this.guard('account.restorePoint', async () => {
                await D.restorePoint(p.key, acc.id);
                this.restored('engine.bk.restored');
              }),
            );
          }}
        >
          ${this.t('engine.bk.restore')}
        </button>
      </div>`;
    })}`;
  }

  /** a backup file chosen: what it holds, and the three ways to restore it */
  private async chooseFile(input: HTMLInputElement): Promise<void> {
    const E = this.E,
      D = E.data,
      acc = E.account();
    const f = input.files?.[0];
    if (!f) return;
    let obj: BackupFile;
    try {
      obj = D.readFile(await f.text(), () => new Error(this.t('loader.backup.notBackup')));
    } catch (er) {
      E.toast('⚠️ ' + this.errText(er), 4000);
      return;
    }
    E.modal((box, close) => {
      const go = (fn: () => Promise<void>) => () => {
        close();
        void fn().catch((e: unknown) => {
          E.report(e, 'account.restore');
          E.toast('⚠️ ' + this.errText(e), 4000);
        });
      };
      render(
        html`<h3>${this.t('engine.bk.restoreTitle')}</h3>
          <p class="muted">
            ${this.t('engine.bk.fileInfo', {
              name: obj.account.name ?? '',
              when: this.when(obj.createdAt),
              items: Object.keys(obj.data).length,
              convs: (obj.conversations ?? []).length,
            })}
          </p>
          ${acc.kind === 'cloud' ? html`<p class="tiny">${this.t('engine.bk.cloudWarn')}</p>` : nothing}
          <div style="display:grid;gap:8px">
            <button
              class="btn primary"
              @click=${go(async () => {
                await D.restore(obj, acc.id, 'replace');
                this.restored('engine.bk.restored');
              })}
            >
              ♻️ ${this.t('engine.bk.replace', { name: acc.name })}
            </button>
            <button
              class="btn"
              @click=${go(async () => {
                await D.restore(obj, acc.id, 'merge');
                this.restored('engine.bk.merged');
              })}
            >
              🔀 ${this.t('engine.bk.merge')}
            </button>
            <button
              class="btn"
              @click=${go(async () => {
                const name = this.t('engine.bk.restoredName', { name: obj.account.name || this.t('engine.bk.restoredDefault') });
                const id = await D.restoreAsNew(obj, name);
                D.open(id, null);
              })}
            >
              ➕ ${this.t('engine.bk.asNew')}
            </button>
            <button class="btn ghost" @click=${close}>${this.t('engine.core.cancel')}</button>
          </div>`,
        box,
      );
    });
  }

  private embedRow(): TemplateResult | typeof nothing {
    const E = this.E,
      s = E.settings() as { embedOk?: unknown };
    const ids = s.embedOk && typeof s.embedOk === 'object' ? Object.keys(s.embedOk) : [];
    if (!ids.length) return nothing;
    const providers = E.embedProviders();
    const names = ids.map(id => providers.find(p => p.id === id)?.name ?? id);
    return html`<div class="subrow embedconsent" data-embed-consent="">
      <span class="grow tiny"
        >${this.t('engine.act.embed.settings', { names: E.listFormat(names) })} ${this.tip(this.t('engine.act.embed.settingsTip'))}</span
      >
      <button
        class="btn small ghost"
        type="button"
        @click=${() => {
          s.embedOk = {};
          E.save();
          this.requestUpdate();
          E.toast(this.t('engine.act.embed.forgotten'));
        }}
      >
        ${this.t('engine.act.embed.forget')}
      </button>
    </div>`;
  }

  override render(): unknown {
    const st = this.st,
      E = this.E;
    if (!st) return nothing;
    const acc = E.account(),
      f0 = this.#fs0 ?? st.folder;
    return html`<p class="tiny" style="margin:0 0 10px">
        ${this.t(acc.kind === 'cloud' ? 'engine.bk.introCloud' : 'engine.bk.intro', { n: st.convs })}
      </p>
      ${this.section(
        '⬇️',
        this.t('engine.bk.secDownload'),
        html`<div class="row">
          <button
            class="btn primary"
            @click=${this.guard('account.download', async () => {
              E.flushSave();
              E.data.backup.download(await E.data.backup.collect(acc.id, { includeSecrets: this.#secrets }));
            })}
          >
            💾 ${this.t('engine.bk.download')}
          </button>
          <label class="row tiny"
            ><input
              type="checkbox"
              @change=${(e: Event) => {
                this.#secrets = (e.target as HTMLInputElement).checked;
              }}
            />${this.t('engine.bk.includeKey')}${this.tip(this.t('engine.bk.includeKeyTip'))}</label
          >
        </div>`,
        {
          status: st.lastDl ? { ok: true, text: this.t('engine.bk.lastOn', { date: this.day(st.lastDl) }) } : null,
          info: this.t('engine.bk.downloadInfo'),
        },
      )}
      ${this.section('📁', this.t('engine.bk.secFolder'), this.folderBody(st.folder), {
        status: !f0.supported
          ? { ok: false, text: this.t('engine.bk.notInBrowser') }
          : f0.hd
            ? f0.ok
              ? { ok: true, text: this.t('engine.bk.on') }
              : { ok: false, text: this.t('engine.bk.paused') }
            : { ok: false, text: this.t('engine.bk.off') },
        info: this.t('engine.bk.folderInfo'),
      })}
      ${this.section(
        '⬆️',
        this.t('engine.bk.secRestore'),
        html`<p class="tiny">${this.t('engine.bk.oldFile')}</p>
          <label class="btn"
            >📂 ${this.t('engine.bk.chooseFile')}<input
              type="file"
              accept=".json"
              style="display:none"
              @change=${(e: Event) => void this.chooseFile(e.target as HTMLInputElement)}
          /></label>
          ${E.guideButton('restore', '♻️ ' + this.t('engine.bk.howRestore'))}`,
        { info: this.t('engine.bk.restoreInfo') },
      )}
      ${this.section('🕘', this.t('engine.bk.secPoints'), this.pointsBody(st.points), {
        status: { ok: true, text: this.nf(st.points.length) },
        info: this.t('engine.bk.pointsInfo'),
      })}
      ${this.embedRow()} ${E.space() ? html`<noema-acc-space .env=${E}></noema-acc-space>` : nothing}
      ${E.python().enabled ? html`<noema-acc-python .env=${E}></noema-acc-python>` : nothing}`;
  }
}
