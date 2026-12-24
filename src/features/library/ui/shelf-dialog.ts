/**
 * 📚 The Shelf on its own, as a classic dialog (from the Roadmaps and ⚙️ → Subjects on the classic screens): its search
 * and its chips; a subject chosen opens.
 */
import { html, nothing, type TemplateResult } from 'lit';
import type { SubjectEntry } from '../domain/model.ts';
import { LibraryElement } from './element.ts';
import { overlayHead } from './overlay-head.ts';
import type { ChipActions } from './port.ts';

export interface ShelfDialogPort {
  readonly chips: ChipActions;
  /** the subjects on the Shelf now */
  load(): Promise<readonly SubjectEntry[]>;
  /** null: no Roadmaps on the page */
  readonly roadmaps: (() => void) | null;
  close(): void;
}

export class NoemaShelfDialog extends LibraryElement {
  static override properties = {
    ...LibraryElement.properties,
    port: { attribute: false },
    subjects: { state: true },
    term: { state: true },
  };
  declare port: ShelfDialogPort | undefined;
  declare subjects: readonly SubjectEntry[] | null;
  declare term: string;

  constructor() {
    super();
    this.subjects = null;
    this.term = '';
  }
  override connectedCallback(): void {
    super.connectedCallback();
    void this.reload();
  }
  /** the Shelf again (after an edit or a subject put on a map) */
  async reload(): Promise<void> {
    if (this.port) this.subjects = await this.port.load();
  }
  override render(): TemplateResult {
    const P = this.port,
      subs = this.subjects;
    if (!P || !subs) return html``;
    return html`${overlayHead(this.t('pick.shelf', { n: subs.length }), this.t('pick.shelfSub'))}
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
      <div class="row noema-ovfoot">
        ${
          P.roadmaps
            ? html`<button
                class="btn small"
                @click=${(): void => {
                  P.close();
                  P.roadmaps?.();
                }}
              >
                ${this.t('pick.curricula')}
              </button>`
            : nothing
        }<button
          class="btn small"
          @click=${(): void => {
            P.close();
          }}
        >
          ${this.t('pick.close')}
        </button>
      </div>`;
  }
}
