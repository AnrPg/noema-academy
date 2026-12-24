/**
 * 📚 The classic Shelf's chips by group (the subject picker, the Shelf on its own): tap = study it; ✏️ edit · 🔗 share ·
 * 🧭 put it on a map; the language of its content, its 文A help, where it came from, a new version waiting, how much is done.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { groupSubjects } from '../domain/subjects.ts';
import type { SubjectEntry } from '../domain/model.ts';
import { LibraryElement } from './element.ts';
import type { ChipActions } from './port.ts';

const originMark = (s: SubjectEntry): string => (s.origin === 'private' ? '🔒' : s.sharedBy ? '🤝' : s.publicFrom ? '🌍' : '📥');

export class NoemaShelfChips extends LibraryElement {
  static override properties = {
    ...LibraryElement.properties,
    subjects: { attribute: false },
    term: { attribute: false },
    actions: { attribute: false },
  };
  declare subjects: readonly SubjectEntry[];
  declare term: string;
  declare actions: ChipActions | undefined;

  constructor() {
    super();
    this.subjects = [];
    this.term = '';
  }

  #chip(s: SubjectEntry, n: number, A: ChipActions): TemplateResult {
    const pct = Math.round(A.progress(s) * 100);
    const from = s.sharedBy
      ? this.t('loader.chip.sharedBy', { name: s.sharedBy })
      : s.publicOwner
        ? this.t('loader.chip.from', { name: s.publicOwner })
        : '';
    const stop = (e: Event, f: () => void): void => {
      e.stopPropagation();
      f();
    };
    const toMap = A.toMap;
    // (an emoji the frame takes away is no text node at all: the math typesetter drops empty ones, and the chip redraws)
    return html`<span class="noema-chipwrap"
      ><button
        class=${'noema-chip' + (s.id === A.current() ? ' on' : '')}
        style=${`animation-delay:${String(n * 35)}ms`}
        title=${s.description || ''}
        @click=${(): void => {
          A.pick(s);
        }}
      >
        <span class="e">${A.plain(s.emoji || '📘') || nothing}</span
        ><span class="t">${s.title}</span>${A.langTag(s) ?? nothing}${A.bridgeTag(s) ?? nothing}${
          s.origin !== 'library' ? html`<span class="o" title=${from}>${A.plain(originMark(s)) || nothing}</span>` : nothing
        }${s.updateAvailable ? html`<span class="o" title=${this.t('loader.chip.update')}>✨</span>` : nothing}${
          pct ? html`<span class="p">${this.i18n.format.percent(pct / 100)}</span>` : nothing
        }</button
      ><button
        class="noema-editbtn"
        title=${this.t('loader.chip.editTip')}
        aria-label=${this.t('loader.chip.editLabel', { title: s.title ?? s.id })}
        @click=${(e: Event): void => {
          stop(e, () => {
            A.edit(s);
          });
        }}
      >
        ✏️</button
      >${
        s.origin === 'library'
          ? nothing
          : html`<button
              class="noema-sharebtn"
              title=${this.t('loader.edit.share')}
              aria-label=${this.t('loader.chip.shareLabel', { title: s.title ?? s.id })}
              @click=${(e: Event): void => {
                stop(e, () => {
                  A.share(s);
                });
              }}
            >
              🔗
            </button>`
      }${
        toMap
          ? html`<button
              class="noema-mapbtn"
              title=${this.t('pick.putOnMap')}
              aria-label=${`${this.t('pick.putOnMap')} ${s.title ?? ''}`}
              @click=${(e: Event): void => {
                stop(e, () => {
                  toMap(s);
                });
              }}
            >
              🧭
            </button>`
          : nothing
      }</span
    >`;
  }

  override render(): TemplateResult {
    const A = this.actions;
    if (!A) return html``;
    let n = 0;
    const groups = groupSubjects(A.groups, this.subjects, this.term);
    if (!groups.length)
      return html`<div>
        <div class="empty">
          <div class="e">📭</div>
          <p>${this.subjects.length ? this.t('pick.noMatch') : this.t('pick.none')}</p>
        </div>
      </div>`;
    return html`<div>
      ${groups.map(
        ({ group, items }) =>
          html`<div class="noema-group">
            <div class="noema-grouphead">${`${group.emoji || ''} ${A.groupTitle(group)}`}</div>
            <div class="noema-chips">${items.map(s => this.#chip(s, ++n, A))}</div>
          </div>`,
      )}
    </div>`;
  }
}
