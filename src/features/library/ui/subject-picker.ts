/**
 * "What do you want to learn?" — the subject picker (a classic dialog): the way to study (Roadmaps, and the language courses
 * when there are any), the shares that wait, the learner's Roadmaps, 📚 the Shelf (folded away once the learner has a map:
 * it remembers, per device, whether it was left open), and Create with Claude · Explore · Import · Switch profile.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { SubjectEntry } from '../domain/model.ts';
import { LibraryElement } from './element.ts';
import { overlayHead } from './overlay-head.ts';
import type { ChipActions } from './port.ts';

/** A Roadmap as the picker lists it. */
export interface PickerRoadmap {
  readonly id: string;
  readonly title: string;
  readonly shared: boolean;
  /** ready: its steps' counts; null: still being made (⏳) */
  readonly summary: { readonly mastered: number; readonly total: number; readonly open: number } | null;
  open(): void;
}
export interface PickerPort {
  readonly account: { readonly name: string; readonly emoji?: string };
  readonly chips: ChipActions;
  /** the subjects on the Shelf now */
  load(): Promise<readonly SubjectEntry[]>;
  /** the language courses are offered too */
  readonly languages: boolean;
  pickLanguage(): void;
  /** the learner's Roadmaps (null: no Roadmaps on the page) and their changes */
  roadmaps(): readonly PickerRoadmap[] | null;
  onRoadmaps(f: () => void): () => void;
  /** the Roadmap dialogs are there (New, Import a map) */
  readonly canMake: boolean;
  allRoadmaps(): void;
  newRoadmap(): void;
  importMap(): void;
  /** the shares that wait (their 🔔 rows), as they change */
  onShares(f: (rows: readonly Node[]) => void): void;
  /** the Shelf left open or folded on this device (null: never chosen) */
  shelfOpen(): boolean | null;
  rememberShelf(open: boolean): void;
  create(): void;
  explore(): void;
  /** a file to import: the subject it added (null: something else was attached, the Shelf is drawn again) */
  importFile(f: File): Promise<SubjectEntry | null>;
  switchProfile(): void;
  /** null: the picker must be answered */
  readonly close: (() => void) | null;
  /** a subject chosen */
  choose(s: SubjectEntry): void;
  fail(e: unknown): void;
}

export class NoemaSubjectPicker extends LibraryElement {
  static override properties = {
    ...LibraryElement.properties,
    port: { attribute: false },
    subjects: { state: true },
    term: { state: true },
    shares: { state: true },
    open: { state: true },
  };
  declare port: PickerPort | undefined;
  declare subjects: readonly SubjectEntry[] | null;
  declare term: string;
  declare shares: readonly Node[];
  declare open: boolean;
  #off: (() => void) | null = null;

  constructor() {
    super();
    this.subjects = null;
    this.term = '';
    this.shares = [];
    this.open = false;
  }
  override connectedCallback(): void {
    super.connectedCallback();
    const P = this.port;
    if (!P) return;
    void this.reload(true);
    P.onShares(rows => {
      this.shares = rows;
    });
    this.#off = P.onRoadmaps(() => {
      this.requestUpdate();
    });
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#off?.();
    this.#off = null;
  }
  /** the Shelf again (after an edit, an import, a subject put on a map) */
  async reload(first = false): Promise<void> {
    const P = this.port;
    if (!P) return;
    this.subjects = await P.load();
    if (first) {
      const remembered = P.shelfOpen();
      this.open = remembered ?? (!(P.roadmaps() ?? []).length || !P.canMake);
      if (this.open && this.subjects.length > 8)
        setTimeout(() => {
          this.renderRoot.querySelector<HTMLInputElement>('.pick-shelf .noema-search')?.focus();
        }, 300);
    }
    this.requestUpdate();
  }

  #roadmaps(P: PickerPort): TemplateResult {
    const list = P.roadmaps() ?? [];
    if (!list.length)
      return html`<div class="tiny pick-nocur">
        ${this.t('pick.noCurricula')}
        ${
          P.canMake
            ? html`<button
                  class="btn small"
                  @click=${(): void => {
                    P.newRoadmap();
                  }}
                >
                  ${this.t('pick.newCurriculum')}
                </button>
                <button
                  class="btn small ghost"
                  @click=${(): void => {
                    P.importMap();
                  }}
                >
                  ${this.t('pick.importMap')}
                </button>`
            : nothing
        }
      </div>`;
    return html`${list.slice(0, 6).map(
      c =>
        html`<button
          class="pick-cur"
          @click=${(): void => {
            c.open();
          }}
        >
          <b>${(c.shared ? '👥 ' : '🧭 ') + c.title}</b
          ><span class="tiny">${c.summary ? this.t('loader.pick.curSummary', { ...c.summary }) : '⏳'}</span>
        </button>`,
    )}${
      list.length > 6
        ? html`<button
            class="pick-cur"
            @click=${(): void => {
              P.allRoadmaps();
            }}
          >
            <b>+${list.length - 6}</b><span class="tiny">${this.t('pick.curricula')}</span>
          </button>`
        : nothing
    }`;
  }

  override render(): TemplateResult {
    const P = this.port,
      subs = this.subjects;
    if (!P || !subs) return html``;
    const n = subs.length;
    return html`${overlayHead(this.t('pick.what'), `${P.account.emoji || ''} ${P.account.name}`)}
      <div class="cm-modes" role="tablist">
        <button
          class="cm-mode on"
          role="tab"
          aria-selected="true"
          @click=${(): void => {
            P.allRoadmaps();
          }}
        >
          ${this.t('pick.curricula')}<small>${this.t('pick.curriculaSub')}</small></button
        >${
          P.languages
            ? html`<button
                class="cm-mode"
                role="tab"
                aria-selected="false"
                @click=${(): void => {
                  P.pickLanguage();
                }}
              >
                ${'🌍 ' + this.t('loader.pick.languages')}<small>${this.t('loader.pick.languagesSub')}</small>
              </button>`
            : nothing
        }
      </div>
      ${
        this.shares.length
          ? html`<div class="nx-reqs">
              <div class="nx-lbl">${this.t('pick.shared', { n: this.shares.length })}</div>
              ${this.shares}
            </div>`
          : nothing
      }
      <div class="pick-curs">${this.#roadmaps(P)}</div>
      <details
        class="pick-shelf"
        ?open=${this.open}
        @toggle=${(e: Event): void => {
          this.open = (e.target as HTMLDetailsElement).open;
        }}
      >
        <summary
          @click=${(): void => {
            // only the learner's own choice is remembered
            setTimeout(() => {
              const d = this.renderRoot.querySelector<HTMLDetailsElement>('.pick-shelf');
              if (!d) return;
              P.rememberShelf(d.open);
              if (d.open && n > 8) this.renderRoot.querySelector<HTMLInputElement>('.pick-shelf .noema-search')?.focus();
            }, 0);
          }}
        >
          ${this.t('pick.shelf', { n })}
        </summary>
        <p class="tiny">${this.t('pick.shelfSub')}</p>
        <input
          class="noema-input noema-search"
          placeholder=${this.t('pick.search')}
          aria-label=${this.t('pick.search').replace(/^\P{L}+/u, '')}
          .value=${this.term}
          @input=${(e: Event): void => {
            this.term = (e.target as HTMLInputElement).value;
          }}
        />
        <noema-shelf-chips .actions=${P.chips} .subjects=${subs} .term=${this.term}></noema-shelf-chips>
      </details>
      <div class="row noema-ovfoot">
        <button
          class="btn small ai"
          @click=${(): void => {
            P.create();
          }}
        >
          ${this.t('pick.create')}</button
        ><button
          class="btn small"
          @click=${(): void => {
            P.explore();
          }}
        >
          ${this.t('pick.explore')}</button
        ><label class="btn small"
          >${this.t('pick.import')}<input
            type="file"
            accept=".zip,.json,.noemapack"
            style="display:none"
            @change=${(e: Event): void => {
              const f = (e.target as HTMLInputElement).files?.[0];
              if (f)
                void P.importFile(f).then(
                  s => {
                    if (s) P.choose(s);
                    else void this.reload();
                  },
                  (er: unknown) => {
                    P.fail(er);
                  },
                );
            }} /></label
        ><button
          class="btn small ghost"
          @click=${(): void => {
            P.switchProfile();
          }}
        >
          ${this.t('pick.switchProfile')}</button
        >${
          P.close
            ? html`<button
                class="btn small"
                @click=${(): void => {
                  P.close?.();
                }}
              >
                ${this.t('pick.close')}
              </button>`
            : nothing
        }
      </div>`;
  }
}
