/**
 * 📚 Knowledge › Shelf (#/shelf, docs/CURRICULUM.md §9): the subjects that teach no step of any Roadmap, with a search
 * from eight on, each one's ⋮ (study, put it on a Roadmap, edit, share, export, the learning record) and a link to the
 * hidden ones.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { matches } from '../domain/subjects.ts';
import type { SubjectEntry } from '../domain/model.ts';
import { LibraryElement } from './element.ts';
import type { FrameKit, MenuEntry, SubjectLook } from './port.ts';

export interface ShelfPagePort {
  readonly kit: FrameKit;
  readonly look: SubjectLook;
  /** the subjects on the Shelf (no language course) */
  load(): Promise<readonly SubjectEntry[]>;
  /** how many subjects the learner hid */
  hiddenCount(): Promise<number>;
  open(id: string): void;
  go(hash: string): void;
  /** a subject's ⋮ (refresh: the Shelf again after a change) */
  menu(s: SubjectEntry, refresh: () => void): readonly MenuEntry[];
}

export class NoemaShelfPage extends LibraryElement {
  static override properties = {
    ...LibraryElement.properties,
    port: { attribute: false },
    list: { state: true },
    hiddenN: { state: true },
    term: { state: true },
  };
  declare port: ShelfPagePort | undefined;
  declare list: readonly SubjectEntry[] | null;
  declare hiddenN: number;
  declare term: string;

  constructor() {
    super();
    this.list = null;
    this.hiddenN = 0;
    this.term = '';
  }
  override connectedCallback(): void {
    super.connectedCallback();
    const P = this.port;
    if (!P) return;
    void P.load().then(l => {
      this.list = l;
      return P.hiddenCount().then(n => {
        this.hiddenN = n;
      });
    });
  }
  #hint: HTMLElement | null = null;
  readonly #refresh = (): void => {
    void this.port?.load().then(l => {
      this.list = l;
    });
  };

  #item(s: SubjectEntry, i: number, P: ShelfPagePort): TemplateResult {
    const pct = Math.round(P.look.progress(s) * 100);
    const small = [
      s.counts?.chapters ? this.L('nChapters', { n: s.counts.chapters }) : null,
      s.sharedBy
        ? this.L('sharedBy', { who: s.sharedBy })
        : s.publicOwner
          ? this.L('from', { who: s.publicOwner })
          : s.origin === 'private'
            ? this.L('privateSubj')
            : null,
    ]
      .filter(Boolean)
      .join(' · ');
    return html`<div class="ns-itemwrap noema-chipwrap">
      <button
        class="ns-item ns-subj"
        data-subject=${s.id}
        style=${`animation-delay:${String(i * 25)}ms`}
        title=${s.description || ''}
        @click=${(): void => {
          P.open(s.id);
        }}
      >
        ${this.icoTxt(this.initial(s), (i % 4) + 1, 'emo')}<span class="t"
          ><b
            >${s.title}${P.look.langTag(s) ?? ''}${P.look.bridgeTag(s) ?? ''}${
              s.updateAvailable ? html`<span class="ns-upd" title=${this.L('updateWaiting')}> ${this.icon('spark')}</span>` : ''
            }</b
          ><small>${small}</small></span
        >${pct ? this.pill(String(pct) + '%', 2) : this.chev()}</button
      >${P.kit.menu(() => P.menu(s, this.#refresh), this.L('moreFor', { title: s.title ?? s.id }))}
    </div>`;
  }

  override render(): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    const list = this.list ?? [],
      items = list.filter(s => !this.term.trim() || matches(s, this.term));
    return html`<div>
        <span class="ns-label">${this.L('shelf')} ${(this.#hint ??= P.kit.hint(this.L('shelfTip')))}</span>
        <h1>${this.L('shelfTitle')}</h1>
      </div>
      <input
        class="noema-input ns-search"
        type="search"
        placeholder=${this.L('searchSubjects')}
        aria-label=${this.L('searchSubjects')}
        ?hidden=${list.length < 8}
        .value=${this.term}
        @input=${(e: Event): void => {
          this.term = (e.target as HTMLInputElement).value;
        }}
      />
      <div class="ns-list ns-shelflist">
        ${
          this.list === null
            ? nothing
            : items.length
              ? items.map((s, i) => this.#item(s, i, P))
              : html`<div class="ns-item ns-muted">${list.length ? this.L('noMatch') : this.L('shelfEmpty')}</div>`
        }
      </div>
      ${
        this.hiddenN
          ? html`<button
              class="ns-shelflink"
              @click=${(): void => {
                P.go('#/subjects');
              }}
            >
              ${this.icon('eye')} ${this.L('hiddenN', { n: this.hiddenN })}
            </button>`
          : nothing
      }`;
  }
}
