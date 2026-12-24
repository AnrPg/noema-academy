/**
 * ✏️ Editing a step · 📝 reviewing its plan before it is prepared · ➕ adding a step: its name, what it teaches, its place,
 * its prerequisites and the steps it opens, a subject the learner already has (📦), the learner's own files for it (📎, at
 * their pages), its learning goals and chapters (until it is prepared), a new plan by the Roadmap's AI.
 *
 *   NoemaRoadmapStepEditor.open(port, account, cid, id, { mode: 'edit' | 'review' | 'add', onDone })
 */
import { html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { parsePageRange, stepsSharingFile } from '../../domain/dialogs.ts';
import { ROLES, type MaterialFile, type PlannedChapter, type Roadmap, type Step } from '../../domain/model.ts';
import { planLocked } from '../../domain/work.ts';
import { NoemaRoadmapAttach } from './attach.ts';
import { RoadmapDialog } from './base.ts';
import { openIn, stepAttach } from './open.ts';
import type { DialogsPort, MaterialItem } from './port.ts';
import { openMaterial } from './step-sources.ts';

type Mode = 'edit' | 'review' | 'add';
interface ChapterDraft {
  title: string;
  goals: string[];
  coverage: string[];
  [k: string]: unknown;
}
const lines = (v: string): string[] =>
  v
    .split('\n')
    .map(x => x.trim())
    .filter(Boolean);

/** the role menu's pictographs and words */
const ROLE_LABEL: Readonly<Record<string, [string, string]>> = {
  foundation: ['🧱 ', 'roadmap.map.role.foundation'],
  intro: ['🚪 ', 'roadmap.map.role.intro'],
  aspect: ['🎯 ', 'roadmap.map.rl.aspect'],
  subtopic: ['🔹 ', 'roadmap.map.rl.subtopic'],
  related: ['🔗 ', 'roadmap.map.role.related'],
  synthesis: ['🏁 ', 'roadmap.map.rl.synthesis'],
  application: ['🚀 ', 'roadmap.map.role.application'],
};

export class NoemaRoadmapStepEditor extends RoadmapDialog {
  static override properties = {
    ...RoadmapDialog.properties,
    prereqs: { state: true },
    opens: { state: true },
    chapters: { state: true },
    busy: { state: true },
    error: { state: true },
    planning: { state: true },
  };
  declare prereqs: string[];
  declare opens: string[];
  declare chapters: ChapterDraft[];
  declare busy: string;
  declare error: string;
  declare planning: boolean;
  cid = '';
  stepId: string | null = null;
  mode: Mode = 'edit';
  onDone: (id?: string | null) => void = () => undefined;

  static open(
    port: DialogsPort,
    account: string,
    cid: string,
    id: string | null,
    o: { mode?: Mode; onDone?: (id?: string | null) => void } = {},
  ): NoemaRoadmapStepEditor {
    const el = Object.assign(new NoemaRoadmapStepEditor(), {
      account,
      cid,
      stepId: id,
      mode: o.mode ?? 'edit',
      ...(o.onDone ? { onDone: o.onDone } : {}),
    });
    return openIn(port, el, ['cg-box', 'cm-editor']);
  }

  constructor() {
    super();
    this.prereqs = [];
    this.opens = [];
    this.chapters = [];
    this.busy = '';
    this.error = '';
    this.planning = false;
  }

  /** the Roadmap read once for the render under way (reading it parses the whole stored map); null between renders */
  #drawn: Roadmap | null = null;
  get #c(): Roadmap {
    if (this.#drawn) return this.#drawn;
    const c = this.data.roadmap(this.account, this.cid);
    if (!c) throw new Error(`no Roadmap ${this.cid}`);
    return c;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    this.#drawn = null;
    this.#drawn = this.#c;
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    this.#drawn = null; // handlers and saves read the stored Roadmap afresh
  }
  get #n(): Step | null {
    return this.stepId ? (this.#c.nodes[this.stepId] ?? null) : null;
  }
  /** 📦 a step taught by an attached subject keeps an editable plan */
  get #locked(): boolean {
    const n = this.#n;
    return !!n && planLocked(n);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const c = this.#c,
      id = this.stepId,
      n = this.#n;
    this.prereqs = n && id ? c.edges.filter(e => e.to === id).map(e => e.from) : [];
    this.opens = n && id ? c.edges.filter(e => e.from === id).map(e => e.to) : [];
    this.chapters = this.#copy(n?.chapters);
  }

  protected override firstUpdated(): void {
    setTimeout(
      () => (this.mode === 'review' ? this.querySelector<HTMLInputElement>('.cm-chedit input') : this.field('[name=title]'))?.focus(),
      150,
    );
  }

  #copy(chs: readonly PlannedChapter[] | undefined): ChapterDraft[] {
    return (chs ?? []).map(ch => ({ ...ch, title: ch.title, goals: [...(ch.goals ?? [])], coverage: [...(ch.coverage ?? [])] }));
  }

  #value(name: string): string {
    return this.field(`[name=${name}]`)?.value ?? '';
  }

  #collect(): Partial<Step> & { parents: string[]; children: string[] } {
    return {
      title: this.#value('title'),
      summary: this.#value('summary'),
      role: this.#value('role'),
      parents: this.prereqs,
      children: this.opens,
      ...(this.#locked ? {} : { learningGoals: this.#value('goals').split('\n'), chapters: this.chapters as PlannedChapter[] }),
    };
  }

  #save(): boolean {
    this.error = '';
    const r = this.#n && this.stepId ? this.dlg.edit.update(this.account, this.cid, this.stepId, this.#collect()) : null;
    if (r?.error) {
      this.error = '⚠️ ' + this.i18n.err(r.error);
      return false;
    }
    return true;
  }

  #title(x: string): string {
    return this.#c.nodes[x]?.title || x;
  }

  /** ⬅️ prerequisites · ➡️ the steps it opens */
  #links(label: string, cur: string[], set: (v: string[]) => void, possible: string[]): TemplateResult {
    const titles = new Map(possible.map(x => [x, this.#title(x)]));
    const opts = possible.filter(x => !cur.includes(x)).sort((a, b) => this.i18n.format.compare(titles.get(a) ?? a, titles.get(b) ?? b));
    return html`<div class="cm-links">
      <div class="cm-linkchips">
        ${cur.map(
          x =>
            html`<span class="cm-linkchip"
              >${this.#title(x)}<button
                aria-label=${this.t('roadmap.map.ed.removeAria', { title: this.#title(x) })}
                @click=${() => {
                  set(cur.filter(y => y !== x));
                }}
              >
                ✕
              </button></span
            >`,
        )}${cur.length ? nothing : html`<span class="tiny">${this.t('roadmap.map.ed.none')}</span>`}
      </div>
      <select
        class="noema-input"
        aria-label=${this.t('roadmap.map.ed.addAria', { kind: label })}
        .value=${live('')}
        @change=${(e: Event) => {
          const v = (e.target as HTMLSelectElement).value;
          if (v) set([...cur, v]);
        }}
      >
        <option value="">${'➕ ' + this.t('roadmap.map.ed.addOpt', { kind: label })}</option>
        ${opts.map(x => html`<option value=${x}>${this.#title(x)}</option>`)}
      </select>
    </div>`;
  }

  #possibleParents(): string[] {
    const c = this.#c,
      id = this.stepId;
    return (this.#n && id ? this.dlg.edit.possibleParents(c, id) : Object.keys(c.nodes)).filter(x => !this.opens.includes(x));
  }
  #possibleChildren(): string[] {
    const c = this.#c,
      id = this.stepId;
    return (this.#n && id ? this.dlg.edit.possibleChildren(c, id) : Object.keys(c.nodes)).filter(x => !this.prereqs.includes(x));
  }

  #chapterRows(): TemplateResult {
    const locked = this.#locked,
      chs = this.chapters;
    const move = (i: number, j: number): void => {
      const next = [...chs],
        a = next[i],
        b = next[j];
      if (!a || !b) return;
      next[i] = b;
      next[j] = a;
      this.chapters = next;
    };
    return html`<ol class="cm-chedit">
      ${chs.map(
        (ch, i) =>
          html`<li class="cm-chrow">
            <div class="cm-chline">
              <input
                class="noema-input"
                .value=${live(ch.title)}
                aria-label=${this.t('roadmap.map.ed.chTitleAria', { n: i + 1 })}
                ?disabled=${locked}
                @input=${(e: Event) => {
                  ch.title = (e.target as HTMLInputElement).value;
                }}
              />${
                locked
                  ? nothing
                  : html`<button
                        class="btn small ghost"
                        title=${this.t('roadmap.map.ed.up')}
                        aria-label=${this.t('roadmap.map.ed.upAria')}
                        ?disabled=${!i}
                        @click=${() => {
                          move(i - 1, i);
                        }}
                      >
                        ▲</button
                      ><button
                        class="btn small ghost"
                        title=${this.t('roadmap.map.ed.down')}
                        aria-label=${this.t('roadmap.map.ed.downAria')}
                        ?disabled=${i === chs.length - 1}
                        @click=${() => {
                          move(i, i + 1);
                        }}
                      >
                        ▼</button
                      ><button
                        class="btn small ghost"
                        title=${this.t('roadmap.map.ed.remove')}
                        aria-label=${this.t('roadmap.map.ed.removeChAria')}
                        @click=${() => {
                          this.chapters = chs.filter((_, k) => k !== i);
                        }}
                      >
                        ✕
                      </button>`
              }
            </div>
            <details>
              <summary class="tiny">${this.t('roadmap.map.ed.goalsCover')}</summary>
              <textarea
                class="noema-input"
                rows="2"
                ?disabled=${locked}
                placeholder=${this.t('roadmap.map.ed.chGoalsPh')}
                aria-label=${this.t('roadmap.map.ed.chGoalsPh')}
                .value=${live(ch.goals.join('\n'))}
                @input=${(e: Event) => {
                  ch.goals = lines((e.target as HTMLTextAreaElement).value);
                }}
              ></textarea
              ><textarea
                class="noema-input"
                rows="2"
                ?disabled=${locked}
                placeholder=${this.t('roadmap.map.ed.coverPh')}
                aria-label=${this.t('roadmap.map.ed.coverPh')}
                .value=${live(ch.coverage.join('\n'))}
                @input=${(e: Event) => {
                  ch.coverage = lines((e.target as HTMLTextAreaElement).value);
                }}
              ></textarea>
            </details>
          </li>`,
      )}${chs.length ? nothing : html`<li class="tiny cm-empty">${this.t('roadmap.map.ed.noChapters')}</li>`}
    </ol>`;
  }

  async #addMaterial(items: MaterialItem[], reading: boolean): Promise<void> {
    if (!this.stepId) return;
    this.busy = reading ? '⏳ ' + this.t('roadmap.map.mat.reading') : '⏳ …';
    const r = await this.dlg.edit.addMaterial(this.account, this.cid, this.stepId, items);
    this.busy = r.error
      ? '⚠️ ' + this.i18n.err(r.error)
      : reading
        ? '✓ ' + this.t('roadmap.map.mat.addedN', { n: r.added?.length ?? 0 })
        : '✓ ' + this.t('roadmap.map.mat.added');
  }

  /** 📎 the learner's own files for this step: the step is planned and built from them (no web research of the theory) */
  #material(): TemplateResult | typeof nothing {
    const id = this.stepId,
      cc = this.#c,
      n = this.#n;
    if (!n || !id) return nothing;
    const locked = this.#locked,
      cur = n.material?.files ?? [],
      pages = (): [number, number] | null => parsePageRange(this.field('.cm-matadd .cm-range')?.value);
    const file = (f: MaterialFile): TemplateResult => {
      const shared = stepsSharingFile(cc, id, f);
      return html`<li>
        <button
          class="linklike"
          title=${'👁 ' + this.t('roadmap.map.mat.open')}
          @click=${() => void openMaterial(this.dlg, this.i18n, this.account, cc, id, f)}
        >
          ${'📄 ' + f.name}</button
        ><span class="tiny">${f.pages ? ' · ' + this.t('roadmap.map.mat.nPages', { n: f.pages }) : ''}</span>${
          f.pages || f.range
            ? html`<label class="tiny cm-rangel"
                >${this.t('roadmap.map.mat.pagesLabel') + ' '}<input
                  class="noema-input cm-range"
                  placeholder=${this.t('roadmap.map.mat.allPages')}
                  .value=${live(f.range ? `${String(f.range[0])}–${String(f.range[1])}` : '')}
                  ?disabled=${locked}
                  aria-label=${this.t('roadmap.map.mat.pagesAria', { name: f.name })}
                  title=${this.t('roadmap.map.mat.pagesTip')}
                  @change=${(e: Event) => {
                    const r = this.dlg.edit.setMaterialRange(
                      this.account,
                      this.cid,
                      id,
                      f.srcId ?? '',
                      parsePageRange((e.target as HTMLInputElement).value),
                    );
                    this.busy = r.error ? '⚠️ ' + this.i18n.err(r.error) : '✓ ' + this.t('roadmap.map.mat.pagesSaved');
                  }}
              /></label>`
            : nothing
        }${
          shared.length
            ? html`<span class="tiny" title=${this.t('roadmap.map.mat.sameFile')}
                >${' · ' + this.t('roadmap.map.mat.alsoFor', { steps: shared.map(x => '“' + x.title + '”').join(', ') })}</span
              >`
            : nothing
        }${
          locked
            ? nothing
            : html`<button
                class="btn small ghost"
                aria-label=${this.t('roadmap.map.ed.removeAria', { title: f.name })}
                @click=${async () => {
                  await this.dlg.edit.removeMaterial(this.account, this.cid, id, f.srcId ?? '');
                  this.requestUpdate();
                }}
              >
                ✕
              </button>`
        }
      </li>`;
    };
    const known = Object.entries((cc['files'] ?? {}) as Record<string, { name: string; pages?: number }>);
    return html`<div class="cm-mat">
      ${
        cur.length
          ? html`<ul class="cm-matlist">
              ${cur.map(file)}
            </ul>`
          : html`<div class="tiny">${this.t('roadmap.map.mat.none')}</div>`
      }
      ${
        locked
          ? nothing
          : html`<div class="row cm-matadd">
              <label class="btn small"
                >${'📎 ' + this.t('roadmap.map.mat.add')}<input
                  type="file"
                  multiple
                  style="display: none"
                  @change=${(e: Event) => {
                    const inp = e.target as HTMLInputElement,
                      fs = [...(inp.files ?? [])];
                    inp.value = '';
                    if (fs.length)
                      void this.#addMaterial(
                        fs.map(f => ({ file: f, range: pages() })),
                        true,
                      );
                  }}
              /></label>
              ${
                known.length
                  ? html`<select
                      class="noema-input"
                      aria-label=${this.t('roadmap.map.mat.reuseAria')}
                      @change=${(e: Event) => {
                        const fid = (e.target as HTMLSelectElement).value;
                        if (fid) void this.#addMaterial([{ fileId: fid, range: pages() }], false);
                      }}
                    >
                      <option value="">${'📚 ' + this.t('roadmap.map.mat.reuse')}</option>
                      ${known.map(
                        ([fid, x]) =>
                          html`<option value=${fid}>
                            ${`${x.name}${x.pages ? ' (' + this.t('roadmap.map.mat.nPages', { n: x.pages }) + ')' : ''}`}
                          </option>`,
                      )}
                    </select>`
                  : nothing
              }
              <input
                class="noema-input cm-range"
                placeholder=${this.t('roadmap.map.mat.rangePh')}
                aria-label=${this.t('roadmap.map.mat.rangeAria')}
              />
            </div>`
      }
    </div>`;
  }

  async #replan(): Promise<void> {
    const id = this.stepId;
    if (!id || (this.#n && !this.#save())) return;
    this.busy = '⏳ ' + this.t('roadmap.map.ed.planning');
    this.planning = true;
    try {
      const r = await this.dlg.edit.plan(this.account, this.cid, [id], { instruction: this.#value('wish').trim() });
      if (r?.queued) {
        this.busy = '💬 ' + this.t('roadmap.map.ed.sentApp');
        this.planning = false;
        return;
      }
      const n = this.#c.nodes[id];
      this.chapters = this.#copy(n?.chapters);
      const goals = this.querySelector<HTMLTextAreaElement>('[name=goals]');
      if (goals) goals.value = (n?.learningGoals ?? []).join('\n');
      this.busy = '✓ ' + this.t('roadmap.map.ed.newPlan');
    } catch (e) {
      this.busy = '⚠️ ' + this.i18n.err(e);
    }
    this.planning = false;
  }

  /** 📦 study the step from a subject the learner already has (only this step is re-planned) · ↩ take it off */
  #own(): TemplateResult | typeof nothing {
    const n = this.#n,
      id = this.stepId;
    if (!n || !id || this.mode === 'add' || n.pack?.status === 'generating') return nothing;
    const pk = n.pack ?? {},
      name = pk.title || pk.id || '';
    return html`<div class="cg-field cm-ownfield">
      <b>${'📦 ' + (pk.assigned ? this.t('roadmap.map.own.taughtBy', { title: name }) : this.t('roadmap.map.own.have'))}</b>
      <p class="tiny">${pk.assigned ? this.t('roadmap.map.own.follows') : this.t('roadmap.map.own.instead')}</p>
      <div class="row">
        <button
          class="btn small cm-usesubject"
          @click=${() => {
            if (!this.#save()) return;
            this.close();
            void NoemaRoadmapAttach.open(this.dlg, this.account, {
              cid: this.cid,
              nid: id,
              onDone: () => {
                this.onDone();
              },
            });
          }}
        >
          ${'📦 ' + (pk.assigned ? this.t('roadmap.map.own.another') : this.t('roadmap.map.own.use'))}</button
        >${
          pk.assigned
            ? html`<button
                class="btn small ghost cm-detach"
                @click=${() => {
                  if (!this.dlg.confirm(this.t('roadmap.map.own.detachConfirm', { title: name, group: n['groupPlan'] ? 'yes' : 'no' })))
                    return;
                  const err = stepAttach(this.data, this.i18n).detach(this.account, this.cid, id);
                  if (err) {
                    this.toast('⚠️ ' + this.i18n.err(err), 5000);
                    return;
                  }
                  this.close();
                  this.onDone();
                }}
              >
                ${'↩ ' + this.t('roadmap.map.own.detach')}
              </button>`
            : nothing
        }
      </div>
    </div>`;
  }

  #buttons(): TemplateResult {
    const c = this.#c,
      acc = this.account,
      id = this.stepId,
      n = this.#n;
    if (this.mode === 'review')
      return html`<button
          class="btn primary"
          @click=${() => {
            if (!this.#save() || !id) return;
            this.close();
            const cc = this.#c;
            this.dlg.request(cc, id, { resume: true });
            this.toast(
              cc.provider === 'claudeapp'
                ? '💬 ' + this.t('roadmap.map.ed.sentAppShort')
                : '⏳ ' + this.t('roadmap.map.ed.preparing', { title: this.#value('title') }),
              5000,
            );
            this.onDone();
          }}
        >
          ${'✅ ' + (c.provider === 'claudeapp' ? this.t('roadmap.map.ed.okApp') : this.t('roadmap.map.ed.okPrepare'))}</button
        ><button
          class="btn small"
          @click=${() => {
            if (this.#save()) {
              this.close();
              this.onDone();
            }
          }}
        >
          ${this.t('roadmap.map.ed.saveOnly')}
        </button>`;
    if (this.mode === 'add')
      return html`<button class="btn primary" @click=${() => void this.#add()}>${'➕ ' + this.t('roadmap.map.ed.addStep')}</button>`;
    return html`<button
        class="btn primary"
        @click=${() => {
          if (this.#save()) {
            this.close();
            this.onDone();
            this.toast('✔ ' + this.t('roadmap.map.ed.saved'));
          }
        }}
      >
        ${this.t('roadmap.map.ed.save')}</button
      ><button
        class="btn small danger"
        @click=${async () => {
          if (!n || !id || !this.dlg.confirm(this.t('roadmap.map.ed.removeConfirm', { title: n.title }))) return;
          const pid = n.pack?.id;
          const delMat =
            pid && !n.pack?.assigned && !this.dlg.stepsOf(acc, pid).some(x => x.c.id !== this.cid || x.nid !== id)
              ? this.dlg.confirm(this.t('roadmap.map.ed.delMatConfirm'))
              : false;
          await this.dlg.edit.remove(acc, this.cid, id, { bridge: true, deleteMaterial: delMat });
          this.close();
          this.onDone(null);
          this.toast('🗑 ' + this.t('roadmap.map.ed.removed'));
        }}
      >
        ${'🗑 ' + this.t('roadmap.map.ed.removeStep')}
      </button>`;
  }

  async #add(): Promise<void> {
    this.error = '';
    const title = this.#value('title');
    if (!title.trim()) {
      this.error = '👆 ' + this.t('roadmap.map.ed.needName');
      return;
    }
    const E = this.dlg.edit,
      acc = this.account;
    const r = E.add(acc, this.cid, {
      title,
      summary: this.#value('summary'),
      role: this.#value('role'),
      parents: this.prereqs,
      children: this.opens,
    });
    if (r.error || !r.id) {
      this.error = '⚠️ ' + this.i18n.err(r.error);
      return;
    }
    const goals = this.#value('goals');
    if (this.chapters.length || goals.trim())
      E.update(acc, this.cid, r.id, { chapters: this.chapters as PlannedChapter[], learningGoals: goals.split('\n') });
    else {
      this.busy = '⏳ ' + this.t('roadmap.map.ed.planningIts');
      try {
        const pr = await E.plan(acc, this.cid, [r.id], { instruction: this.#value('wish').trim() });
        if (pr?.queued) this.toast('💬 ' + this.t('roadmap.map.ed.appPlansIts'), 4500);
      } catch (e) {
        this.toast('⚠️ ' + this.t('roadmap.map.ed.notPlanned', { err: this.i18n.err(e) }), 5000);
      }
    }
    this.close();
    this.onDone(r.id);
  }

  protected override render(): TemplateResult {
    const c = this.#c,
      n = this.#n,
      locked = this.#locked,
      role = n?.role === 'goal' ? 'intro' : n?.role || 'foundation';
    const head =
      this.mode === 'review'
        ? this.head('📝 ' + this.t('roadmap.map.ed.reviewTitle'), this.t('roadmap.map.ed.reviewLead'))
        : this.mode === 'add'
          ? this.head('➕ ' + this.t('roadmap.map.ed.addTitle'), this.t('roadmap.map.ed.addLead'))
          : this.head(
              '✏️ ' + this.t('roadmap.map.ed.editTitle'),
              locked ? this.t('roadmap.map.ed.editLocked') : this.t('roadmap.map.ed.editLead'),
            );
    return html`${head}
      <div class="noema-form">
        <label class="cg-field"
          >${this.t('roadmap.map.ed.name')}<input
            class="noema-input"
            name="title"
            .value=${n?.title ?? ''}
            placeholder=${this.t('roadmap.map.ed.namePh')}
            maxlength="120" /></label
        ><label class="cg-field"
          >${this.t('roadmap.map.ed.teaches')}<textarea
            class="noema-input"
            name="summary"
            rows="2"
            placeholder=${this.t('roadmap.map.ed.summaryPh')}
            .value=${n?.summary ?? ''}
          ></textarea></label
        ><label class="cg-field"
          >${this.t('roadmap.map.ed.place')}<select class="noema-input" name="role">
            ${ROLES.map(r => {
              const [ic, key] = ROLE_LABEL[r] ?? ['', r];
              return html`<option value=${r} ?selected=${r === role}>${ic + this.t(key)}</option>`;
            })}
          </select></label
        >
        <div class="cg-field">
          <b>${'⬅️ ' + this.t('roadmap.map.ed.prereqs')}</b>${this.#links(
            'pre',
            this.prereqs,
            v => {
              this.prereqs = v;
            },
            this.#possibleParents(),
          )}
        </div>
        <div class="cg-field">
          <b>${'➡️ ' + this.t('roadmap.map.ed.opens')}</b>${this.#links(
            'next',
            this.opens,
            v => {
              this.opens = v;
            },
            this.#possibleChildren(),
          )}
        </div>
        ${this.#own()}
        ${
          n && !n.pack?.assigned && !locked
            ? html`<div class="cg-field">
                <b>${'📎 ' + this.t('roadmap.map.mat.title')}</b>${this.tip(this.t('roadmap.map.mat.tip'))}${this.#material()}
              </div>`
            : nothing
        }
        ${
          /* a prepared step's goals and chapters are fixed: not shown here (only what can change is) */
          locked
            ? nothing
            : html`<label class="cg-field"
                  >${this.t('roadmap.map.ed.goals')}<textarea
                    class="noema-input"
                    name="goals"
                    rows="3"
                    placeholder=${this.t('roadmap.map.ed.goalsPh')}
                    .value=${(n?.learningGoals ?? []).join('\n')}
                  ></textarea>
                </label>
                <div class="cg-field">
                  <b>${'📖 ' + this.t('roadmap.map.ed.chapters')}</b>${this.#chapterRows()}
                  <div class="row">
                    <button
                      class="btn small"
                      @click=${async () => {
                        this.chapters = [...this.chapters, { title: '', goals: [], coverage: [] }];
                        await this.updateComplete;
                        this.querySelector<HTMLInputElement>('.cm-chedit li:last-child input')?.focus();
                      }}
                    >
                      ${'➕ ' + this.t('roadmap.map.ed.addChapter')}</button
                    ><button class="btn small" ?disabled=${this.planning} @click=${() => void this.#replan()}>
                      ${'✨ ' + (c.provider === 'claudeapp' ? this.t('roadmap.map.ed.replanApp') : this.t('roadmap.map.ed.replanAi'))}
                    </button>
                  </div>
                  <input
                    class="noema-input"
                    name="wish"
                    placeholder=${this.t('roadmap.map.ed.wishPh')}
                    aria-label=${this.t('roadmap.map.ed.wishLabel')}
                  />
                </div>`
        }
        <span class="tiny">${this.busy}</span>
      </div>
      <div class="tiny cg-kstat bad">${this.error}</div>
      <div class="row noema-ovfoot">${this.#buttons()}${this.closeButton('roadmap.map.cancel')}</div>`;
  }
}
