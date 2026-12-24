/**
 * 🧠 A Roadmap being planned (the agents' progress): its stages, the progress bar, the status, what waits for the Claude
 * app (<noema-roadmap-inbox>), the actions (stop, go on, use a key, attach the learner's subjects first, open the map,
 * delete) and the log. Runs the planning here when asked (start) or when the Roadmap is building.
 *
 *   NoemaRoadmapProgress.open(port, account, c, { start })
 */
import { html, type PropertyValues, type TemplateResult } from 'lit';
import type { Unsubscribe } from '../../../../ports/common.ts';
import { buildStages, buildStatus, pct, planNowPatch, type StageKey } from '../../domain/dialogs.ts';
import type { Roadmap } from '../../domain/model.ts';
import { RoadmapDialog } from './base.ts';
import { NoemaRoadmapAttachMany } from './attach.ts';
import { openIn } from './open.ts';
import type { DialogsPort } from './port.ts';

const MAX_LOG = 120;

export class NoemaRoadmapProgress extends RoadmapDialog {
  static override properties = {
    ...RoadmapDialog.properties,
    roadmap: { attribute: false },
    running: { state: true },
    lines: { state: true },
    progress: { state: true },
  };
  declare roadmap: Roadmap;
  declare running: boolean;
  declare lines: string[];
  declare progress: number;
  /** plan it as soon as it opens */
  start = false;
  #ctl: AbortController | null = null;
  #seen = 0;
  #off: Unsubscribe | null = null;

  static open(port: DialogsPort, account: string, c: Roadmap, o: { start?: boolean } = {}): NoemaRoadmapProgress {
    const el = openIn(port, Object.assign(new NoemaRoadmapProgress(), { account, roadmap: c, start: !!o.start }), ['cg-box'], {
      closable: false,
    });
    return el;
  }

  /** ▶ The learner is done attaching: the other steps are planned now (by the Claude app, or here). */
  static planNow(port: DialogsPort, t: (key: string) => string, account: string, c: Roadmap | null): void {
    if (!c) return;
    const how = planNowPatch(c);
    port.save(account, c);
    if (how === 'app') {
      port.push(account);
      port.toast('💬 ' + t('roadmap.map.att.appPlans'), 5000);
      port.openMap(c.id, { app: false });
      return;
    }
    NoemaRoadmapProgress.open(port, account, c, { start: true });
  }

  constructor() {
    super();
    this.running = false;
    this.lines = [];
    this.progress = 0;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const c = this.roadmap;
    this.lines = (c.log ?? []).slice(-30).map(x => x.m);
    this.#seen = (c.log ?? []).length;
    this.#off ??= this.dlg.onSaved((_a, cur) => {
      if (cur?.id !== this.roadmap.id || this.running) return;
      this.roadmap = cur;
      this.#add(...(cur.log ?? []).slice(this.#seen).map(x => x.m));
      this.#seen = (cur.log ?? []).length;
    });
    this.data.app.start(this.account);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#off?.();
    this.#off = null;
  }

  protected override firstUpdated(): void {
    if (this.start || this.roadmap.status === 'building') void this.run();
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    const log = this.querySelector('.cg-log');
    if (log && changed.has('lines')) log.scrollTop = log.scrollHeight;
  }

  #add(...m: string[]): void {
    if (!m.length) return;
    this.lines = [...this.lines, ...m].slice(-MAX_LOG);
  }

  /** plan it here, now */
  async run(): Promise<void> {
    const ctl = new AbortController();
    this.#ctl = ctl;
    this.running = true;
    const release = await this.dlg.wakeLock();
    try {
      this.roadmap = await this.dlg.build(this.account, this.roadmap, {
        signal: ctl.signal,
        onLog: (m, cur, extra) => {
          this.roadmap = cur;
          this.#add(m);
          if (extra?.progress) this.progress = extra.progress;
        },
      });
    } finally {
      release?.();
      this.#ctl = null;
      this.running = false;
    }
    if (this.roadmap.status === 'ready') this.dlg.kick();
  }

  #delete(): void {
    if (!this.dlg.confirm(this.t('roadmap.map.build.deleteConfirm'))) return;
    this.dlg.remove(this.account, this.roadmap.id);
    this.close();
    this.dlg.openLibrary();
  }

  #openMap(): void {
    this.close();
    this.dlg.openMap(this.roadmap.id);
  }

  #actions(): TemplateResult {
    const c = this.roadmap,
      acc = this.account,
      del = html`<button
        class="btn small ghost"
        @click=${() => {
          this.#delete();
        }}
      >
        ${'🗑 ' + this.t('roadmap.map.delete')}
      </button>`;
    if (c.status === 'waiting')
      return html`<button
          class="btn small"
          title=${this.t('roadmap.map.build.useKeyTip')}
          @click=${() => {
            if (!this.dlg.pick(acc, 'auto')) {
              this.toast(this.t('roadmap.map.build.needKey'), 4000);
              return;
            }
            const cur = this.data.roadmap(acc, c.id) ?? c;
            cur.provider = 'auto';
            cur.status = 'building';
            this.dlg.save(acc, cur);
            this.roadmap = cur;
            void this.run();
          }}
        >
          ${this.t('roadmap.map.build.useKey')}</button
        >${del}`;
    if (this.running)
      return html`<button
        class="btn"
        @click=${() => {
          this.#ctl?.abort();
        }}
      >
        ${'⏹ ' + this.t('roadmap.map.build.stop')}
      </button>`;
    if (c.status === 'ready')
      return html`<button
        class="btn primary"
        @click=${() => {
          this.#openMap();
        }}
      >
        ${'🗺️ ' + this.t('roadmap.map.build.open')}
      </button>`;
    if (c.status === 'attach')
      return html`<button
          class="btn primary cm-attachsubs"
          @click=${() => {
            void NoemaRoadmapAttachMany.open(this.dlg, acc, c.id, {
              onDone: () => {
                this.roadmap = this.data.roadmap(acc, c.id) ?? this.roadmap;
              },
            });
          }}
        >
          ${'📦 ' + this.t('roadmap.map.build.attachSubs')}</button
        ><button
          class="btn cm-plannow"
          @click=${() => {
            this.close();
            NoemaRoadmapProgress.planNow(this.dlg, k => this.t(k), acc, this.data.roadmap(acc, c.id));
          }}
        >
          ${'▶ ' + this.t('roadmap.map.build.planNow')}</button
        ><button
          class="btn small"
          @click=${() => {
            this.#openMap();
          }}
        >
          ${'🗺️ ' + this.t('roadmap.map.build.open')}
        </button>`;
    return html`<button class="btn primary" @click=${() => void this.run()}>${'▶ ' + this.t('roadmap.map.build.continue')}</button>${del}`;
  }

  #status(): string {
    const c = this.roadmap;
    switch (buildStatus(c, this.running)) {
      case 'working':
        return '🧠 ' + this.t('roadmap.map.build.working');
      case 'attach':
        return '📦 ' + this.t('roadmap.map.build.attach');
      case 'ready':
        return '✅ ' + this.t('roadmap.map.build.ready');
      case 'waiting':
        return '💬 ' + this.t('roadmap.map.build.waiting');
      case 'failed':
        return '⚠️ ' + (c['error'] ? this.storedErr(c['errorInfo'], c['error']) : this.t('roadmap.map.build.stopped'));
      case 'paused':
        return '⏸️ ' + this.t('roadmap.map.build.paused');
      case '':
        return '';
    }
  }

  #sub(): string {
    const c = this.roadmap,
      lang = this.langLabel(c.language ?? 'en'),
      who = typeof c['learner'] === 'string' && c['learner'] ? c['learner'] : this.t('roadmap.map.build.fromBasics');
    return c['imported']
      ? `${lang} · ` + this.t('roadmap.map.build.yours', { n: Object.keys(c.nodes).length }) + ` · ${who}`
      : `${lang} · ${this.t('roadmap.map.build.depth', { d: typeof c['depth'] === 'string' ? c['depth'] : '' })} · ${who}`;
  }

  protected override render(): TemplateResult {
    const c = this.roadmap;
    const NAMES: Record<StageKey, string> = {
      dag: '🧭 ' + this.t('roadmap.map.stage.dag'),
      audit: '🔍 ' + this.t('roadmap.map.stage.audit'),
      expand: '🎯 ' + this.t('roadmap.map.stage.expand'),
      plan: '📚 ' + this.t('roadmap.map.stage.plan'),
      import: '📥 ' + this.t('roadmap.map.stage.import'),
    };
    const app = c.provider === 'claudeapp';
    return html`${this.backToLibrary(() => {
        if (this.running && !this.dlg.confirm(this.t('roadmap.map.build.leaveConfirm'))) return false;
        this.#ctl?.abort();
        return true;
      })}${this.head(`🧭 “${c.title || c.goal || ''}”`, this.#sub())}
      <ol class="cm-stages">
        ${buildStages(c, this.running).map(s => html`<li class=${s.state}>${s.mark + NAMES[s.key]}</li>`)}
      </ol>
      <div class="cm-bar"><i style=${this.progress ? `width: ${pct(this.progress)}` : ''}></i></div>
      <div class=${'cg-status ' + (c.status ?? '')}>${this.#status()}</div>
      ${
        app
          ? html`<noema-roadmap-inbox
              .account=${this.account}
              .roadmapId=${c.id}
              style=${c.status === 'waiting' ? '' : 'display: none'}
            ></noema-roadmap-inbox>`
          : html`<div style="display: none"></div>`
      }
      <div class="row">${this.#actions()}</div>
      <details class="cg-logbox" open>
        <summary>${this.t('roadmap.map.build.log')}</summary>
        <ol class="cg-log" aria-live="polite">
          ${this.lines.map(m => html`<li>${m}</li>`)}
        </ol>
      </details> `;
  }
}
