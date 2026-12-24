/**
 * Me › My subjects (#/subjects): every subject grouped by Roadmap › station › chapter, then the Shelf and the language
 * courses, every group folded until opened (the groups open stay open when the list is drawn again); a subject opens, or
 * its ⋮ (study, Roadmap, edit, share, export, hide / show); its chapters open where they are. Create with Claude · the
 * Shelf · Import under it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { chapterRows, subjectTree, type Station, type TreeGroup, type TreeRoadmaps } from '../domain/tree.ts';
import type { SubjectEntry } from '../domain/model.ts';
import { LibraryElement } from './element.ts';
import type { FrameKit, MenuEntry, SubjectLook } from './port.ts';

export interface SubjectsPagePort {
  readonly kit: FrameKit;
  readonly look: SubjectLook;
  /** every subject of the account (fresh) */
  load(): Promise<readonly SubjectEntry[]>;
  /** the learner's Roadmaps (null: none on the page) */
  roadmaps(): TreeRoadmaps | null;
  /** the subjects the learner hid */
  hidden(): readonly string[];
  /** the ids of the sections read in a subject */
  read(subject: string): readonly string[];
  open(id: string, hash?: string): void;
  go(hash: string): void;
  create(): void;
  importFile(): void;
  /** a subject's ⋮ with hide / show (refresh: the list again after a change) */
  menu(s: SubjectEntry, refresh: () => void): readonly MenuEntry[];
}

export class NoemaSubjectsPage extends LibraryElement {
  static override properties = {
    ...LibraryElement.properties,
    port: { attribute: false },
    groups: { state: true },
  };
  declare port: SubjectsPagePort | undefined;
  declare groups: readonly TreeGroup[] | null;

  constructor() {
    super();
    this.groups = null;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    void this.draw();
  }
  override firstUpdated(): void {
    const P = this.port;
    if (!P) return;
    const row = this.renderRoot.querySelector<HTMLElement>('.ns-fitrow');
    if (row) P.kit.fitting(row);
    const tips: Record<string, string> = { create: this.L('createClaudeSub'), shelf: this.L('bShelfTip'), import: this.L('importFileSub') };
    for (const b of this.renderRoot.querySelectorAll<HTMLElement>('.ns-fitrow [data-act]'))
      P.kit.tipped(b, tips[b.dataset['act'] ?? ''] ?? '');
  }
  /** the list again (the groups open now stay open) */
  readonly draw = async (): Promise<void> => {
    const P = this.port;
    if (!P) return;
    this.groups = subjectTree(await P.load(), P.roadmaps());
  };

  #fold(k: string, head: TemplateResult, kids: TemplateResult): TemplateResult {
    const was = this.renderRoot.querySelector<HTMLDetailsElement>(`details[data-k="${CSS.escape(k)}"]`);
    return html`<details class="ns-dom ns-sgrp" data-k=${k} ?open=${!!was?.open}>
      <summary>${head}<span class="ns-domchev" aria-hidden="true">›</span></summary>
      ${kids}
    </details>`;
  }

  #block(st: Station, P: SubjectsPagePort): TemplateResult {
    const s = st.subject,
      chs = chapterRows(s, st.planned, P.read(s.id)),
      hid = P.hidden().includes(s.id),
      pct = Math.round(P.look.progress(s) * 100);
    return this.#fold(
      st.key,
      html`${this.icoTxt(this.initial(s), 2, 'emo')}<span class="ns-sst"
          ><b>${st.title}</b>${st.title !== s.title ? html`<small>${s.title}</small>` : nothing}</span
        >${hid ? html`<span class="ns-hid" title=${this.L('subjHidden')}>${this.icon('eye')}</span>` : nothing}${
          pct ? this.pill(String(pct) + '%', 2) : chs.length ? this.pill(this.L('nChapters', { n: chs.length }), 2) : nothing
        }`,
      html`<div class="ns-sbody">
        <div class="ns-itemwrap noema-chipwrap">
          <button
            class="ns-item ns-subj"
            data-subject=${s.id}
            @click=${(): void => {
              P.open(s.id);
            }}
          >
            <span class="t"><b>${s.title}</b>${s.description ? html`<small>${s.description}</small>` : nothing}</span
            ><span class="ns-pill">${this.L('subjOpen')}</span></button
          >${P.kit.menu(() => P.menu(s, () => void this.draw()), this.L('moreFor', { title: s.title ?? s.id }))}
        </div>
        ${
          chs.length
            ? html`<ol class="ns-schs">
                ${chs.map(
                  c =>
                    html`<li>
                      <button
                        class=${'ns-sch' + (c.done ? ' done' : '')}
                        @click=${(): void => {
                          P.open(s.id, '#/ch/' + c.id);
                        }}
                      >
                        <span class="n">${String(c.num)}</span><span class="grow">${c.title}</span>${c.done ? this.icon('check') : nothing}
                      </button>
                    </li>`,
                )}
              </ol>`
            : nothing
        }
      </div>`,
    );
  }

  #group(g: TreeGroup, P: SubjectsPagePort): TemplateResult {
    const stations = html`<div class="ns-sstations">${g.stations.map(st => this.#block(st, P))}</div>`;
    if (g.kind === 'roadmap')
      return this.#fold(
        g.key,
        html`${this.ico('map', 1)}<span class="ns-domt">${g.title}</span>${this.pill(this.L('subjStations', { n: g.stations.length }), 1)}`,
        stations,
      );
    if (g.kind === 'shelf')
      return this.#fold(
        g.key,
        html`${this.ico('shelf', 3)}<span class="ns-domt">${this.L('shelf')}</span>${this.pill(String(g.stations.length), 3)}`,
        stations,
      );
    return this.#fold(
      g.key,
      html`${this.icoTxt('文A', 4)}<span class="ns-domt">${this.L('languages')}</span>${this.pill(String(g.stations.length), 4)}`,
      stations,
    );
  }

  override render(): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    const g = this.groups;
    return html`<h1>${this.L('mySubjects')}</h1>
      <p class="ns-muted">${this.L('subjLead')}</p>
      <div class="ns-doms ns-subjtree">
        ${
          g === null
            ? html`<p class="ns-muted">${this.L('loading')}</p>`
            : g.length
              ? g.map(x => this.#group(x, P))
              : html`<div class="ns-panel ns-empty">
                  ${this.face(undefined, 'breathe')}
                  <p>${this.L('subjNone')}</p>
                </div>`
        }
      </div>
      <div class="ns-fitrow">
        <button
          class="btn"
          data-act="create"
          @click=${(): void => {
            P.create();
          }}
        >
          ${this.icon('spark')}${this.L('bCreate')}</button
        ><button
          class="btn"
          data-act="shelf"
          @click=${(): void => {
            P.go('#/shelf');
          }}
        >
          ${this.icon('shelf')}${this.L('bShelf')}</button
        ><button
          class="btn"
          data-act="import"
          @click=${(): void => {
            P.importFile();
          }}
        >
          ${this.icon('upload')}${this.L('bImport')}
        </button>
      </div>`;
  }
}
