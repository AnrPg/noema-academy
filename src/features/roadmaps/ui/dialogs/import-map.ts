/**
 * 📥 Import a map the learner already has: 1 its text (an outline, arrows, Mermaid or JSON; read by the parser or by the AI)
 * shown as a small picture with its branches and joins, 2 its name, language and where the learner starts, 3 the material
 * (files and folders, matched to steps by the map, the folders, numbers and names; dropped on a step; pages per step),
 * 4 the AI that plans the steps without a plan, 5 the learner's own subjects first, 6 import.
 *
 *   NoemaRoadmapImport.open(port, account)
 */
import { html, nothing, svg, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import {
  addFileTarget,
  addNewFiles,
  assignmentsOf,
  budgetOf,
  defaultLanguage,
  fileTabs,
  filesOfStep,
  hiddenPath,
  MINI,
  miniEdge,
  miniLayout,
  parsePageRange,
  formatPageRange,
  PREFETCH_CHOICES,
  rematch,
  relPath,
  type FileAssignment,
  type FileTarget,
} from '../../domain/dialogs.ts';
import { layout } from '../../domain/graph.ts';
import { holding, work } from '../../domain/work.ts';
import type { NoemaRoadmapAiPick } from './ai-pick.ts';
import { NoemaRoadmapAttachMany } from './attach.ts';
import { aheadOptions, iconOf, RoadmapDialog } from './base.ts';
import { importGuides } from './import-guides.ts';
import { openIn } from './open.ts';
import type { DialogsPort, ParsedMap } from './port.ts';
import { NoemaRoadmapProgress } from './progress.ts';

type Tab = 'all' | 'check' | 'unused';

export class NoemaRoadmapImport extends RoadmapDialog {
  static override properties = {
    ...RoadmapDialog.properties,
    parsed: { state: true },
    files: { state: true },
    sel: { state: true },
    tab: { state: true },
    info: { state: true },
    perr: { state: true },
    mapName: { state: true },
    language: { state: true },
    aiBusy: { state: true },
    busy: { state: true },
    error: { state: true },
    going: { state: true },
    tick: { state: true },
  };
  declare parsed: ParsedMap | null;
  declare files: File[];
  declare sel: string | null;
  declare tab: Tab;
  declare info: string;
  declare perr: string;
  /** the Roadmap's name (taken from the map until the learner types one) */
  declare mapName: string;
  declare language: string;
  declare aiBusy: boolean;
  declare busy: string;
  declare error: string;
  declare going: boolean;
  /** the assignments changed (a redraw) */
  declare tick: number;
  #aiParsed: ParsedMap | null = null;
  #titleAuto = true;
  #A = new Map<File, FileAssignment>();
  #dragging: number | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;

  static open(port: DialogsPort, account: string): NoemaRoadmapImport {
    return openIn(port, Object.assign(new NoemaRoadmapImport(), { account }), ['cg-box', 'cm-import']);
  }

  constructor() {
    super();
    this.parsed = null;
    this.files = [];
    this.sel = null;
    this.tab = 'all';
    this.info = '';
    this.perr = '';
    this.mapName = '';
    this.language = '';
    this.aiBusy = false;
    this.busy = '';
    this.error = '';
    this.going = false;
    this.tick = 0;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.language ||= defaultLanguage(globalThis.navigator.language, this.data.sources.languages());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.#timer);
  }

  protected override firstUpdated(): void {
    setTimeout(() => this.querySelector<HTMLTextAreaElement>('.cm-maptext')?.focus(), 200);
  }

  get #text(): string {
    return this.querySelector<HTMLTextAreaElement>('.cm-maptext')?.value ?? '';
  }
  get #provider(): string {
    return this.querySelector<NoemaRoadmapAiPick>('noema-roadmap-ai-pick')?.value ?? 'claudeapp';
  }
  #redraw(): void {
    this.tick++;
  }
  #T(id: string): string {
    return this.parsed?.nodes[id]?.title || id;
  }

  /* ---- reading the map ---- */
  #reparse(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      const text = this.#text;
      if (!text.trim()) {
        this.#show(null);
        return;
      }
      if (this.#aiParsed) {
        this.#show(this.#aiParsed);
        return;
      }
      const opt = (s: string): boolean => !!this.field(s)?.checked;
      try {
        this.#show(
          this.dlg.importer.parse(text, {
            mode: this.querySelector<HTMLSelectElement>('[name=mode]')?.value ?? 'sequence',
            reverse: opt('[name=reverse]'),
            keepCaps: opt('[name=keepCaps]'),
          }),
        );
      } catch (e) {
        this.parsed = null;
        this.info = '';
        this.perr = '⚠️ ' + this.i18n.err(e) + (this.dlg.pick(this.account, this.#provider) ? ' — ' + this.t('roadmap.map.imp.orAi') : '');
        this.#redraw();
      }
    }, 250);
  }

  #show(g: ParsedMap | null): void {
    this.parsed = g;
    this.perr = '';
    if (this.sel && !g?.nodes[this.sel]) this.sel = null;
    if (!g) {
      this.info = '';
      this.#redraw();
      return;
    }
    const s = g.stats ?? {},
      planned = Object.values(g.nodes).filter(n => n.chapters?.length).length,
      FMT: Record<string, string> = {
        outline: this.t('roadmap.map.imp.fmtOutline'),
        arrows: this.t('roadmap.map.imp.fmtArrows'),
        mermaid: this.t('roadmap.map.imp.fmtMermaid'),
        json: 'JSON',
        ai: this.t('roadmap.map.imp.fmtAi'),
      };
    this.info =
      '✓ ' +
      this.t('roadmap.map.imp.detected', { format: FMT[g.format] ?? g.format, steps: s.steps, links: s.links }) +
      (s.branches ? ' · ' + this.t('roadmap.map.imp.branches', { n: s.branches }) : '') +
      (s.joins ? ' · ' + this.t('roadmap.map.imp.joins', { n: s.joins }) : '') +
      ((s.starts ?? 0) > 1 ? ' · ' + this.t('roadmap.map.imp.starts', { n: s.starts }) : '') +
      (planned ? ' · ' + this.t('roadmap.map.imp.planned', { n: planned }) : '') +
      (s.named ? ' · ' + this.t('roadmap.map.imp.named', { n: s.named }) : '');
    if (!this.mapName.trim() || this.#titleAuto) {
      this.mapName = g.title ?? '';
      this.#titleAuto = true;
    }
    if (g.language && this.data.sources.languages()[g.language]) this.language = g.language;
    this.#rematch();
    this.#redraw();
  }

  async #aiRead(): Promise<void> {
    this.perr = '';
    const text = this.#text,
      provider = this.#provider;
    if (!text.trim()) {
      this.perr = '👆 ' + this.t('roadmap.map.imp.pasteFirst');
      return;
    }
    if (!this.dlg.pick(this.account, provider === 'claudeapp' ? 'auto' : provider)) {
      this.perr = '👆 ' + this.t('roadmap.map.imp.aiNeedsKey');
      return;
    }
    this.aiBusy = true;
    this.info = '✨ ' + this.t('roadmap.map.imp.aiReading');
    try {
      this.#aiParsed = await this.dlg.importer.aiRead(this.account, text, {
        provider,
        onLog: m => {
          this.info = m;
        },
      });
      this.#show(this.#aiParsed);
    } catch (e) {
      this.perr = '⚠️ ' + this.i18n.err(e);
      this.info = '';
    }
    this.aiBusy = false;
  }

  #tryIt(code: string): void {
    const ta = this.querySelector<HTMLTextAreaElement>('.cm-maptext');
    if (!ta) return;
    ta.value = code;
    this.#aiParsed = null;
    this.#reparse();
    ta.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  /* ---- the files ---- */
  /** automatic matches for the files the learner has not touched (their own choices stay) */
  #rematch(): void {
    if (!this.files.length) return;
    const p = this.parsed;
    const auto = p
      ? this.dlg.importer.matchFiles(p, this.files)
      : this.files.map(f => ({ file: f, targets: [], confidence: 'none', alts: [] }));
    rematch(this.#A, auto, p ? id => !!p.nodes[id] : null);
  }

  async #addFiles(fs: readonly File[], toStep?: string): Promise<void> {
    const added: File[] = [],
      files = [...this.files];
    for (const f of fs) {
      if (/\.zip$/i.test(f.name)) {
        try {
          added.push(...addNewFiles(files, await this.dlg.importer.unzip(f)));
        } catch (e) {
          this.toast('⚠️ ' + f.name + ': ' + this.i18n.err(e), 4000);
        }
        continue;
      }
      added.push(...addNewFiles(files, [f]));
    }
    this.files = files;
    this.#rematch();
    if (toStep) for (const f of added) addFileTarget(this.#A.get(f), toStep);
    this.#redraw();
  }

  #addTarget(f: File, id: string): void {
    if (addFileTarget(this.#A.get(f), id)) this.#redraw();
  }

  #rangeInput(f: File, t: FileTarget): TemplateResult {
    return html`<label class="tiny cm-rangel"
      >${' ' + this.t('roadmap.map.mat.pagesLabel') + ' '}<input
        class="noema-input cm-range"
        .value=${live(formatPageRange(t.range))}
        placeholder=${this.t('roadmap.map.imp.all')}
        aria-label=${this.t('roadmap.map.imp.pagesFor', { name: f.name, title: this.#T(t.id) })}
        @change=${(e: Event) => {
          t.range = parsePageRange((e.target as HTMLInputElement).value);
          const a = this.#A.get(f);
          if (a) a.manual = true;
        }}
    /></label>`;
  }

  /** the map as a picture: branches and joins are visible; drop a file on a step */
  #graph(): TemplateResult | typeof nothing {
    const p = this.parsed;
    if (!p) return nothing;
    const L = miniLayout(layout({ nodes: p.nodes, edges: p.edges })),
      { NW, NH } = MINI;
    const box = this.querySelector('.cm-miniscroll');
    const narrow = (box?.clientWidth || globalThis.innerWidth - 64) < L.width; // a phone: the steps wrap in their order instead of a picture wider than the screen
    const sel = this.sel;
    return html`<div
      class=${'cm-mini' + (narrow ? ' cm-mini-flow' : '')}
      style=${narrow ? '' : `width: ${String(L.width)}px; height: ${String(L.height)}px`}
    >
      ${
        narrow
          ? nothing
          : html`<svg width=${L.width} height=${L.height} class="cm-edges">
              ${p.edges.map(e => {
                const a = L.at[e.from],
                  b = L.at[e.to];
                return a && b
                  ? svg`<path d=${miniEdge(a, b)} class=${sel && (e.from === sel || e.to === sel) ? 'hl' : ''}></path>`
                  : nothing;
              })}
            </svg>`
      }
      ${p.order.map(id => {
        const n = p.nodes[id],
          at = L.at[id] ?? { x: 0, y: 0 },
          k = filesOfStep(this.#A, id),
          ins = p.edges.filter(e => e.to === id).length,
          outs = p.edges.filter(e => e.from === id).length;
        const tip =
          `${n?.title ?? id}${ins > 1 ? ' · ' + this.t('roadmap.map.imp.join', { n: ins }) : ''}${outs > 1 ? ' · ' + this.t('roadmap.map.imp.branch', { n: outs }) : ''}\n${
            k ? '📎 ' + this.t('roadmap.map.imp.nFiles', { n: k }) : this.t('roadmap.map.imp.noFiles')
          }\n` + this.t('roadmap.map.imp.dropHere');
        return html`<button
          class=${'cm-mnode cm-r-' + (n?.role ?? '') + (sel === id ? ' sel' : '') + (k ? ' has' : '')}
          data-id=${id}
          style=${`left: ${String(at.x)}px; top: ${String(at.y)}px; width: ${String(NW)}px; height: ${String(NH)}px`}
          title=${tip}
          @click=${() => {
            this.sel = this.sel === id ? null : id;
          }}
          @dragover=${(e: DragEvent) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).classList.add('over');
          }}
          @dragleave=${(e: DragEvent) => {
            (e.currentTarget as HTMLElement).classList.remove('over');
          }}
          @drop=${(e: DragEvent) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).classList.remove('over');
            const dt = e.dataTransfer,
              raw = dt?.getData('text/noema-file') || dt?.getData('text/plain') || '',
              i = /^\d+$/.test(raw) ? Number(raw) : (this.#dragging ?? -1);
            this.#dragging = null;
            const f = this.files[i];
            if (f) this.#addTarget(f, id);
            else if (dt?.files.length) void this.#addFiles([...dt.files], id);
          }}
        >
          <span class="cm-ic">${iconOf(n?.role)}</span
          ><span class="cm-t">${n?.title ?? id}</span>${k ? html`<span class="cm-mbadge">${'📎' + String(k)}</span>` : nothing}
        </button>`;
      })}
    </div>`;
  }

  /** the selected step: its files (pages per step), add one */
  #node(): TemplateResult | typeof nothing {
    const p = this.parsed,
      sel = this.sel;
    if (!p || !sel || !p.nodes[sel]) return nothing;
    const mine = [...this.#A.entries()].filter(([, a]) => a.targets.some(t => t.id === sel));
    return html`<div class="cm-nodehead">
        <b>${'📎 ' + this.#T(sel)}</b
        ><button
          class="btn small ghost"
          aria-label=${this.t('roadmap.map.close')}
          @click=${() => {
            this.sel = null;
          }}
        >
          ✕
        </button>
      </div>
      ${
        mine.length
          ? html`<ul class="cm-matlist">
              ${mine.map(([f, a]) => {
                const t = a.targets.find(x => x.id === sel);
                if (!t) return nothing;
                return html`<li>
                  ${'📄 ' + relPath(f)}${this.#rangeInput(f, t)}<button
                    class="btn small ghost"
                    aria-label=${this.t('roadmap.map.imp.removeFromStep', { name: f.name })}
                    @click=${() => {
                      a.targets = a.targets.filter(x => x !== t);
                      a.manual = true;
                      this.#redraw();
                    }}
                  >
                    ✕
                  </button>
                </li>`;
              })}
            </ul>`
          : html`<div class="tiny">${this.t('roadmap.map.imp.stepNoFiles')}</div>`
      }
      <select
        class="noema-input"
        aria-label=${this.t('roadmap.map.imp.giveAria')}
        .value=${live('')}
        @change=${(e: Event) => {
          const f = this.files[Number((e.target as HTMLSelectElement).value)];
          if (f && (e.target as HTMLSelectElement).value !== '') this.#addTarget(f, sel);
        }}
      >
        <option value="">${this.files.length ? '＋ ' + this.t('roadmap.map.imp.giveOpt') : this.t('roadmap.map.imp.addBelow')}</option>
        ${this.files.map((f, i) => html`<option value=${String(i)}>${relPath(f)}</option>`)}
      </select>`;
  }

  #fileTable(): TemplateResult | typeof nothing {
    if (!this.files.length) return nothing;
    const p = this.parsed,
      tabs = fileTabs(this.files, this.#A),
      rows = tabs[this.tab];
    const BADGE: Record<string, [string, string]> = {
      high: ['✓', this.t('roadmap.map.imp.cHigh')],
      medium: ['≈', this.t('roadmap.map.imp.cMedium')],
      low: ['?', this.t('roadmap.map.imp.cLow')],
      check: ['⚠️', this.t('roadmap.map.imp.cCheck')],
      none: ['—', this.t('roadmap.map.imp.cNone')],
    };
    const HOW: Record<string, string> = {
      map: this.t('roadmap.map.imp.howMap'),
      folder: this.t('roadmap.map.imp.howFolder'),
      number: this.t('roadmap.map.imp.howNumber'),
      name: this.t('roadmap.map.imp.howName'),
      you: this.t('roadmap.map.imp.howYou'),
    };
    const tabList: [Tab, string][] = [
      ['all', this.t('roadmap.map.imp.tabAll', { n: tabs.all.length })],
      ['check', '⚠️ ' + this.t('roadmap.map.imp.tabCheck', { n: tabs.check.length })],
      ['unused', this.t('roadmap.map.imp.tabUnused', { n: tabs.unused.length })],
    ];
    return html`<div class="cm-filetabs" role="tablist">
        ${tabList.map(
          ([k, l]) =>
            html`<button
              class=${'fchip' + (this.tab === k ? ' on' : '')}
              role="tab"
              @click=${() => {
                this.tab = k;
              }}
            >
              ${l}
            </button>`,
        )}
      </div>
      <table class="cm-filetable">
        <tbody>
          ${rows.map(({ f, i, a }) => {
            const conf = a.manual ? ['✓', this.t('roadmap.map.imp.setByYou')] : (BADGE[a.confidence] ?? BADGE['none'] ?? ['—', '']);
            const path = relPath(f);
            return html`<tr
              draggable="true"
              @dragstart=${(e: DragEvent) => {
                this.#dragging = i;
                e.dataTransfer?.setData('text/noema-file', String(i));
                e.dataTransfer?.setData('text/plain', String(i));
                if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
              }}
              @dragend=${() => {
                setTimeout(() => {
                  this.#dragging = null;
                }, 0);
              }}
            >
              <td>
                <span class=${'cm-conf c-' + (a.manual ? 'high' : a.confidence)} title=${conf[1] ?? ''}>${conf[0]}</span>${' 📄 '}<b
                  >${f.name}</b
                >
                <div class="tiny">
                  ${path !== f.name ? path.replace(/[^/]+$/, '') + ' · ' : ''}${
                    this.t('roadmap.map.imp.mb', { n: f.size / 1048576 }) +
                    (a.targets.length ? ' · ' + (a.manual ? (HOW['you'] ?? '') : (HOW[a.how] ?? '')) : '')
                  }
                </div>
              </td>
              <td>
                <div class="cm-chips">
                  ${a.targets.map(
                    t =>
                      html`<span class="cm-tchip"
                        ><button
                          class="linklike"
                          @click=${() => {
                            this.sel = t.id;
                            this.querySelector(`.cm-miniscroll [data-id="${CSS.escape(t.id)}"]`)?.scrollIntoView({
                              block: 'nearest',
                              inline: 'center',
                            });
                          }}
                        >
                          ${this.#T(t.id)}</button
                        >${this.#rangeInput(f, t)}<button
                          class="btn small ghost"
                          aria-label=${this.t('roadmap.map.imp.removeFrom', { name: f.name, title: this.#T(t.id) })}
                          @click=${() => {
                            a.targets = a.targets.filter(x => x !== t);
                            a.manual = true;
                            this.#redraw();
                          }}
                        >
                          ✕
                        </button></span
                      >`,
                  )}
                </div>
                ${
                  !a.manual && a.alts.length
                    ? html`<div class="tiny">
                        ${this.t('roadmap.map.imp.or') + ' '}${a.alts.map(
                          (id, k) =>
                            html`${k ? ', ' : ''}<button
                                class="linklike"
                                @click=${() => {
                                  a.targets = [{ id, range: null }];
                                  a.manual = true;
                                  this.#redraw();
                                }}
                              >
                                ${this.#T(id)}
                              </button>`,
                        )}
                      </div>`
                    : nothing
                }
                <select
                  class="noema-input cm-addstep"
                  aria-label=${this.t('roadmap.map.imp.stepForAria', { more: a.targets.length ? 'yes' : 'no', name: f.name })}
                  .value=${live('')}
                  @change=${(e: Event) => {
                    const v = (e.target as HTMLSelectElement).value;
                    if (v) {
                      if (!this.#A.has(f)) this.#A.set(f, { targets: [], how: '', confidence: 'none', alts: [], manual: false });
                      this.#addTarget(f, v);
                    }
                  }}
                >
                  <option value="">
                    ${a.targets.length ? '＋ ' + this.t('roadmap.map.imp.alsoFor') : '— ' + this.t('roadmap.map.imp.chooseStep') + ' —'}
                  </option>
                  ${p ? p.order.filter(id => !a.targets.some(t => t.id === id)).map(id => html`<option value=${id}>${this.#T(id)}</option>`) : nothing}
                </select>
              </td>
              <td>
                <button
                  class="btn small ghost"
                  aria-label=${this.t('roadmap.map.ed.removeAria', { title: f.name })}
                  @click=${() => {
                    this.files = this.files.filter(x => x !== f);
                    this.#A.delete(f);
                    this.#redraw();
                  }}
                >
                  ✕
                </button>
              </td>
            </tr>`;
          })}
        </tbody>
      </table>`;
  }

  #fileSum(): string {
    if (!this.files.length) return '';
    const p = this.parsed,
      tabs = fileTabs(this.files, this.#A),
      withFiles = p ? p.order.filter(id => filesOfStep(this.#A, id)).length : 0;
    return (
      this.t('roadmap.map.imp.fileSum', { n: this.files.length, with: withFiles, total: p ? p.order.length : 0 }) +
      (tabs.check.length ? ' · ⚠️ ' + this.t('roadmap.map.imp.toCheckN', { n: tabs.check.length }) : '') +
      (tabs.unused.length ? ' · ' + this.t('roadmap.map.imp.unusedN', { n: tabs.unused.length }) : '')
    );
  }

  /* ---- 📥 import ---- */
  async #go(): Promise<void> {
    this.error = '';
    const p = this.parsed,
      acc = this.account,
      provider = this.#provider,
      D = this.dlg;
    if (!p) {
      this.error = '👆 ' + this.t('roadmap.map.imp.needParsed');
      return;
    }
    const needPlan = Object.values(p.nodes).some(n => !n.chapters?.length);
    if (needPlan && provider !== 'claudeapp' && !D.pick(acc, provider)) {
      this.error = '👆 ' + this.t('roadmap.map.imp.planNeedsKey');
      return;
    }
    const big = this.files.find(f => f.size > D.maxFileSize());
    if (big) {
      this.error = '⚠️ ' + this.t('roadmap.map.imp.tooBig', { name: big.name });
      return;
    }
    this.going = true;
    const v = (n: string): string => this.field(`[name=${n}]`)?.value ?? '';
    try {
      let c = await D.importer.create(acc, p, {
        title: this.mapName.trim(),
        language: this.language,
        learner: v('learner'),
        provider,
        prefetch: Number(v('prefetch')),
        nodeBudget: budgetOf(v('budget')),
        assignments: assignmentsOf(this.files, this.#A, id => !!p.nodes[id]),
        source: this.#text,
        onLog: m => {
          this.busy = m;
        },
      });
      if (this.field('.cm-attachfirst')?.checked) {
        // 📦 open the map and attach the learner's own subjects first; the other steps are planned afterwards (▶ Plan the steps now)
        c.attachFirst = true;
        if (holding(c)) c.status = c.provider === 'claudeapp' ? 'ready' : 'attach';
        D.save(acc, c);
        c = this.data.roadmap(acc, c.id) ?? c;
        if (holding(c)) {
          const id = c.id;
          this.close();
          D.push(acc);
          D.openMap(id);
          setTimeout(() => void NoemaRoadmapAttachMany.open(D, acc, id), 350);
          return;
        }
      }
      if (c.provider === 'claudeapp') {
        const r = await D.build(acc, c);
        this.close();
        D.push(acc);
        D.kick();
        D.openMap(r.id, { app: !work(r).done });
        return;
      }
      this.close();
      if (c.status === 'ready') {
        D.kick();
        D.openMap(c.id);
      } else NoemaRoadmapProgress.open(D, acc, c, { start: true });
    } catch (e) {
      this.error = '⚠️ ' + this.i18n.err(e);
      this.going = false;
    }
  }

  protected override render(): TemplateResult {
    const L = this.data.sources.languages(),
      p = this.parsed;
    const [mapGuide, filesGuide] = importGuides(this.t.bind(this), code => {
      this.#tryIt(code);
    });
    const step = (key: string, tip: TemplateResult | null, ...body: unknown[]): TemplateResult =>
      html`<li class="cg-step">
        <div class="cg-steptitle"><b>${this.t(key)}</b>${tip ?? nothing}</div>
        ${body}
      </li>`;
    const budget = budgetOf(this.dlg.prefs(this.account).curBudget as string | number | undefined);
    return html`${this.backToLibrary()}${this.head('📥 ' + this.t('roadmap.map.lib.import'), this.t('roadmap.map.imp.lead'))}
      <ol class="cg-steps">
        ${step(
          'roadmap.map.imp.s1',
          this.tip(mapGuide),
          html`<textarea
            class="noema-input cm-maptext"
            rows="12"
            spellcheck="false"
            placeholder=${this.t('roadmap.map.imp.textPh')}
            @input=${() => {
              this.#aiParsed = null;
              this.#reparse();
            }}
          ></textarea>`,
          html`<div class="row">
            <label class="btn small"
              >${'📄 ' + this.t('roadmap.map.imp.openFile')}<input
                type="file"
                accept=".txt,.md,.markdown,.json,.mmd,.mermaid"
                style="display: none"
                @change=${async (e: Event) => {
                  const f = (e.target as HTMLInputElement).files?.[0],
                    ta = this.querySelector<HTMLTextAreaElement>('.cm-maptext');
                  if (f && ta) {
                    ta.value = await f.text();
                    this.#aiParsed = null;
                    this.#reparse();
                  }
                }}
            /></label>
            <button class="btn small ai" ?disabled=${this.aiBusy} @click=${() => void this.#aiRead()}>
              ${'✨ ' + this.t('roadmap.map.imp.aiRead')}
            </button>
          </div>`,
          html`<details class="cg-faq">
            <summary>${this.t('roadmap.map.imp.howRead')}</summary>
            <label class="cg-field"
              >${this.t('roadmap.map.imp.sameLevel')}<select
                class="noema-input"
                name="mode"
                @change=${() => {
                  this.#reparse();
                }}
              >
                <option value="sequence">${this.t('roadmap.map.imp.seq')}</option>
                <option value="parallel">${this.t('roadmap.map.imp.par')}</option>
              </select></label
            ><label class="tiny"
              ><input
                type="checkbox"
                name="reverse"
                @change=${() => {
                  this.#reparse();
                }}
              />${' ⇄ ' + this.t('roadmap.map.imp.reverse')}</label
            ><label class="tiny"
              ><input
                type="checkbox"
                name="keepCaps"
                @change=${() => {
                  this.#reparse();
                }}
              />${' ' + this.t('roadmap.map.imp.keepCaps')}</label
            >
          </details>`,
          html`<div class="tiny cm-detect">${this.info}</div>
            <div class="tiny cg-kstat bad">${this.perr}</div>
            <div class="tiny cm-warns">${(p?.warnings ?? []).slice(0, 6).map(w => html`<div>${'⚠️ ' + w}</div>`)}</div>
            <div class="cm-miniscroll" aria-label=${this.t('roadmap.map.imp.previewAria')}>${this.#graph()}</div>
            <div class="cm-nodebox">${this.#node()}</div>
            <details class="cg-faq">
              <summary>${this.t('roadmap.map.imp.asList')}</summary>
              <ol class="cm-preview">
                ${(p?.order ?? []).map(id => {
                  const ps = (p?.edges ?? []).filter(e => e.to === id).map(e => this.#T(e.from));
                  return html`<li>
                    <span class="cm-ic">${iconOf(p?.nodes[id]?.role)}</span> <b>${this.#T(id)}</b>${
                      ps.length
                        ? html`<span class="tiny">${'  ← ' + ps.join(', ')}</span>`
                        : html`<span class="tiny">${'  ' + this.t('roadmap.map.imp.startsHere')}</span>`
                    }
                  </li>`;
                })}
              </ol>
            </details>`,
        )}
        ${step(
          'roadmap.map.imp.s2',
          null,
          html`<label class="cg-field"
              >${this.t('roadmap.map.ed.name')}<input
                class="noema-input"
                name="title"
                placeholder=${this.t('roadmap.map.imp.namePh')}
                .value=${live(this.mapName)}
                @input=${(e: Event) => {
                  this.mapName = (e.target as HTMLInputElement).value;
                  this.#titleAuto = false;
                }} /></label
            ><label class="cg-field"
              >${this.t('roadmap.map.new.lang')}<select
                class="noema-input"
                name="language"
                @change=${(e: Event) => {
                  this.language = (e.target as HTMLSelectElement).value;
                }}
              >
                ${Object.keys(L).map(v => html`<option value=${v} ?selected=${v === this.language}>${this.langLabel(v)}</option>`)}
              </select></label
            ><label class="cg-field"
              >${this.t('roadmap.map.new.start')}<input
                class="noema-input"
                name="learner"
                placeholder=${this.t('roadmap.map.imp.learnerPh')}
            /></label>`,
        )}
        ${step(
          'roadmap.map.imp.s3',
          this.tip(filesGuide),
          html`<label
              class="cg-drop"
              @dragover=${(e: DragEvent) => {
                e.preventDefault();
              }}
              @drop=${(e: DragEvent) => {
                e.preventDefault();
                if (e.dataTransfer?.files.length) void this.#addFiles([...e.dataTransfer.files]);
              }}
              >${'📎 ' + this.t('roadmap.map.imp.addMaterial')}<input
                type="file"
                multiple
                @change=${(e: Event) => {
                  const inp = e.target as HTMLInputElement;
                  void this.#addFiles([...(inp.files ?? [])]);
                  inp.value = '';
                }}
            /></label>
            <div class="row">
              <label class="btn small"
                >${'📁 ' + this.t('roadmap.map.imp.addFolder')}<input
                  type="file"
                  multiple
                  webkitdirectory
                  style="display: none"
                  @change=${(e: Event) => {
                    const inp = e.target as HTMLInputElement;
                    void this.#addFiles([...(inp.files ?? [])].filter(f => !hiddenPath(f.webkitRelativePath || f.name)));
                    inp.value = '';
                  }}
              /></label>
            </div>
            <div class="tiny cm-filesum">${this.#fileSum()}</div>
            <div class="cm-files">${this.#fileTable()}</div>`,
        )}
        ${step(
          'roadmap.map.imp.s4',
          this.tip(
            html`<div>
              <p>${this.t('roadmap.map.imp.s4used')}</p>
              <p>${this.bold('roadmap.map.imp.s4app')}</p>
              <p>${this.bold('roadmap.map.imp.s4key')}</p>
            </div>`,
          ),
          html`<noema-roadmap-ai-pick .account=${this.account} what="plan"></noema-roadmap-ai-pick
            ><label class="cg-field"
              >${this.t('roadmap.map.new.prepAhead')}<select class="noema-input" name="prefetch">
                ${aheadOptions(this.t.bind(this), 'roadmap.map.new.ahead', PREFETCH_CHOICES, 3)}
              </select></label
            ><label class="cg-field"
              >${this.t('roadmap.map.new.budget')}<input
                class="noema-input cg-budget"
                name="budget"
                type="number"
                min="1"
                .value=${String(budget)}
            /></label>`,
        )}
        ${step(
          'roadmap.map.imp.s5',
          this.tip(this.t('roadmap.map.imp.s5tip')),
          html`<label class="tiny"><input type="checkbox" class="cm-attachfirst" />${' ' + this.t('roadmap.map.imp.attachFirst')}</label>`,
        )}
        ${step(
          'roadmap.map.imp.s6',
          null,
          html`<button class="btn primary cg-go" ?disabled=${this.going} @click=${() => void this.#go()}>
              ${'📥 ' + this.t('roadmap.map.imp.go')}
            </button>
            <div class="tiny">${this.busy}</div>
            <div class="tiny cg-kstat bad">${this.error}</div>`,
        )}
      </ol>
      <div class="row noema-ovfoot">${this.closeButton()}</div>`;
  }
}
