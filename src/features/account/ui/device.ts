/**
 * Two sections of Me › Data and sync about this device:
 *   <noema-acc-space>  "Space on this device": what the app keeps here and what the browser allows (NoemaCore.storage), and
 *                      whether it promised to keep it (persist); a button asks it to. The account itself is in IndexedDB,
 *                      which grows with the device's free space (src/adapters/browser/kv-mirror.ts).
 *   <noema-acc-python> "Prepare Python for offline": the core, numpy, scipy and the allow-listed extras, with progress and
 *                      what is on the device (one line; the details per part in its ⓘ). Only where Python activities can
 *                      run; the service is the runtime's own (src/runtimes/py-module), loaded when the section is drawn.
 */
import { html, nothing } from 'lit';
import type { PyNeed, PyService } from './env.ts';
import { AccountElement } from './base.ts';

export class NoemaAccSpace extends AccountElement {
  static override properties = { ...AccountElement.properties, est: { state: true }, busy: { state: true } };
  declare est: { usage?: number | null; quota?: number | null; persisted?: boolean } | null | undefined;
  declare busy: boolean;
  constructor() {
    super();
    this.est = undefined;
    this.busy = false;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
    void this.draw();
  }
  private async draw(): Promise<void> {
    const ST = this.E.space();
    this.est = ST ? await ST.estimate().catch(() => null) : null; // no estimate: the section says it does not know
  }
  private async keep(): Promise<void> {
    const ST = this.E.space();
    if (!ST) return;
    this.busy = true;
    const yes = await ST.persist().catch(() => false); // a refusal and a failure read the same: not kept
    this.busy = false;
    if (!yes) this.E.toast(this.t('engine.space.refused'), 5000);
    await this.draw();
  }
  override render(): unknown {
    const e = this.est,
      known = e !== undefined,
      kept = !!e?.persisted;
    const line = !known
      ? '…' // i18n-ignore (a placeholder)
      : e?.usage == null
        ? this.t('engine.space.unknown')
        : e.quota
          ? this.t('engine.space.used', { used: this.bytes(e.usage), quota: this.bytes(e.quota) })
          : this.t('engine.space.usedOnly', { used: this.bytes(e.usage) });
    return this.section(
      { line: 'download' },
      this.t('engine.space.title'),
      html`<div class="act-spaceset" data-space="section">
        <div class="row"><span class="tiny">${line}</span></div>
        <div class="row">
          <span class="tiny muted">${known ? this.t(kept ? 'engine.space.keptLine' : 'engine.space.notKeptLine') : ''}</span>
        </div>
        <div class="row">
          <button
            class="btn small"
            type="button"
            data-space="keep"
            ?hidden=${!known || kept}
            ?disabled=${this.busy}
            @click=${() => void this.keep()}
          >
            ${this.t('engine.space.keep')}
          </button>
        </div>
      </div>`,
      {
        status: { ok: kept, text: known ? this.t(kept ? 'engine.space.kept' : 'engine.space.mayEvict') : '…' }, // i18n-ignore (a placeholder)
        info: this.t('engine.space.info'),
      },
    );
  }
}

interface PyView {
  readonly need: PyNeed | null;
  readonly parts: string;
  readonly kept: boolean;
}

export class NoemaAccPython extends AccountElement {
  static override properties = {
    ...AccountElement.properties,
    view: { state: true },
    progress: { state: true },
    note: { state: true },
    saveData: { state: true },
  };
  declare view: PyView | undefined;
  /** 0…1 while preparing; null otherwise */
  declare progress: number | null;
  /** a line that replaces the status line (progress, a failure, the save-data warning) */
  declare note: string | null;
  declare saveData: boolean;
  #all: string[] | null = null;
  #busy = false;
  constructor() {
    super();
    this.view = undefined;
    this.progress = null;
    this.note = null;
    this.saveData = false;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
    void this.draw();
  }
  private service(): Promise<PyService | null> {
    return this.E.python()
      .service()
      .catch(() => null); // no runtime: the section says Python is not ready
  }
  private async draw(): Promise<void> {
    let need: PyNeed | null = null,
      st: Awaited<ReturnType<PyService['status']>> | null = null;
    try {
      const PY = await this.service();
      if (!PY) throw new Error('no python'); // i18n-ignore (never shown)
      const man = await PY._manifest();
      this.#all = ['numpy', 'scipy', ...Object.keys(man.wheels ?? {})];
      need = await PY.need(this.#all);
      st = await PY.status();
    } catch {
      need = null; // no files to prepare (offline, no manifest): the section says so
    }
    if (!this.isConnected && need === null) return;
    const G = st?.groups ?? {};
    const parts = Object.entries(G)
      .map(([k, g]) => `${k === 'core' ? 'Python' : k} ${this.bytes(g.bytes)} ${g.ready ? '✓' : '—'}`) // i18n-ignore (names and marks)
      .join(' · ');
    this.view = { need, parts, kept: !!st?.persisted };
  }
  private async prepare(force: boolean): Promise<void> {
    this.#busy = true;
    this.saveData = false;
    this.progress = 0;
    let r: { ok: boolean; failed?: readonly unknown[]; code?: string };
    try {
      const PY = await this.service();
      if (!PY) throw Object.assign(new Error('no python'), { code: 'unavailable' }); // i18n-ignore (never shown)
      r = await PY.prepareOffline({
        include: this.#all ?? ['numpy', 'scipy'],
        force,
        onProgress: d => {
          if (d.totalBytes) {
            this.progress = d.bytes / d.totalBytes;
            this.note = this.t('engine.py.progress', { done: this.bytes(d.bytes), total: this.bytes(d.totalBytes) });
          }
        },
      });
    } catch (e) {
      r = { ok: false, failed: [{}], code: (e as { code?: string } | null)?.code ?? '' };
    }
    this.progress = null;
    this.#busy = false;
    if (r.code === 'save-data') {
      this.note = this.t('engine.py.saveData');
      this.saveData = true;
      return;
    }
    this.note = null;
    await this.draw();
    if (!r.ok) this.note = this.t('engine.py.failed', { n: (r.failed ?? []).length || 1 });
  }
  override render(): unknown {
    const v = this.view,
      n = v?.need ?? null;
    const ready = !!n && n.missing === 0;
    const pill = !v
      ? { ok: false, text: '…' } // i18n-ignore (a placeholder)
      : !n
        ? { ok: false, text: this.t('engine.py.notReady') }
        : {
            ok: ready,
            text: ready ? this.t('engine.py.ready') : n.missing < n.files ? this.t('engine.py.partly') : this.t('engine.py.notReady'),
          };
    const line =
      this.note ??
      (!v
        ? this.t('engine.py.checking')
        : !n
          ? this.t('engine.py.noFiles')
          : ready
            ? this.t('engine.py.have', { size: this.bytes(n.bytes) })
            : this.t('engine.py.part', { have: this.bytes(n.bytes - n.missingBytes), total: this.bytes(n.bytes) }));
    const info = v && n ? this.tip(v.parts + '\n' + (v.kept ? this.t('engine.py.kept') : this.t('engine.py.mayEvict'))) : nothing;
    const btn = this.saveData
      ? html`<button class="btn small" type="button" data-py="anyway" @click=${() => void this.prepare(true)}>
          ${this.t('engine.py.anyway')}
        </button>`
      : html`<button
          class="btn small"
          type="button"
          data-py="prepare"
          ?hidden=${!n || ready}
          ?disabled=${this.#busy}
          @click=${() => void this.prepare(false)}
        >
          ${n ? this.t('engine.py.prepare', { size: this.bytes(n.missingBytes) }) : ''}
        </button>`;
    return this.section(
      { line: 'download' },
      this.t('engine.py.title'),
      html`<div class="act-pyset">
        <div class="row"><span class="tiny">${line}</span><span>${info}</span></div>
        <div class="row">
          ${btn}<progress class="act-pybar" max="1" .value=${this.progress ?? 0} ?hidden=${this.progress === null}></progress>
        </div>
      </div>`,
      { status: pill, info: this.t('engine.py.info') },
    );
  }
}
