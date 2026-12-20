/**
 * 🔖 #/bookmarks — everything the learner kept (docs/BOOKMARKS.md): pieces of text with their highlight colour, theory blocks,
 * videos and animations, sections, chapters, exercises and traps, of every subject, newest first and grouped by subject.
 * Search in their titles, quotes and notes; filter by kind or subject; open one where it is (the subject opens at that place,
 * a kept text highlighted); write or change its note; take it away (with Undo). The list is the account's a:bookmarks
 * (synced); the study pages keep them (src/features/study/ui/bookmarks.ts).
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import type { ScreenChrome } from '../../community/ui/host.ts';
import { CommunityScreen, type ScreenBase } from '../../community/ui/screen.ts';
import { adopt, COMMON } from '../../community/ui/styles.ts';
import {
  BOOKMARK_KINDS,
  bookmarks,
  bySubject,
  compact,
  edit,
  filter,
  parseStore,
  put,
  remove,
  type Bookmark,
  type BookmarkKind,
  type BookmarkStore,
} from '../domain/bookmarks.ts';

export type BookmarksDeps = ScreenBase;

const ICON: Readonly<Record<BookmarkKind, string>> = {
  text: '🖍️',
  block: '¶',
  section: '📄',
  chapter: '📘',
  exercise: '🎯',
  card: '🃏',
  trap: '⚠️',
  drill: '🔧',
  media: '🎬',
  reply: '💬',
  subject: '📚',
};

const CSS = css`
  .bm-page h2 {
    margin: 0;
  }
  .bm-head {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    align-items: baseline;
    justify-content: space-between;
  }
  .bm-tools {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 12px;
    align-items: center;
    margin: 12px 0;
  }
  .bm-tools input[type='search'] {
    flex: 1 1 220px;
    max-width: 420px;
  }
  .bm-kinds {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .bm-chip {
    border: 1px solid var(--nc-line, rgba(127, 127, 127, 0.35));
    border-radius: 999px;
    padding: 3px 10px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
  }
  .bm-chip[aria-pressed='true'] {
    background: var(--violet-bg, rgba(99, 102, 241, 0.12));
    border-color: var(--violet, #6366f1);
  }
  .bm-group {
    margin: 18px 0 0;
  }
  .bm-group h3 {
    margin: 0 0 8px;
    font-size: 1.05rem;
  }
  .bm-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 10px;
  }
  .bm-row {
    border: 1px solid var(--nc-line, rgba(127, 127, 127, 0.3));
    border-radius: 12px;
    padding: 10px 12px;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 2px 10px;
  }
  .bm-ic {
    grid-row: span 4;
    font-size: 1.2rem;
    line-height: 1.6;
  }
  .bm-t {
    font-weight: 600;
    background: none;
    border: 0;
    padding: 0;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .bm-t:hover {
    text-decoration: underline;
  }
  .bm-q {
    display: block;
    border-inline-start: 3px solid currentColor;
    padding-inline-start: 8px;
    font-style: italic;
  }
  .bm-q mark {
    color: inherit;
    border-radius: 3px;
    padding: 0 2px;
  }
  .bm-yellow mark,
  mark.bm-yellow {
    background: rgba(250, 204, 21, 0.45);
  }
  .bm-green mark {
    background: rgba(74, 222, 128, 0.4);
  }
  .bm-blue mark {
    background: rgba(96, 165, 250, 0.4);
  }
  .bm-pink mark {
    background: rgba(244, 114, 182, 0.4);
  }
  .bm-note {
    white-space: pre-wrap;
  }
  .bm-acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 6px;
  }
  .bm-edit textarea {
    width: 100%;
    min-height: 3.2em;
    box-sizing: border-box;
  }
  .bm-undo {
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--violet-bg, rgba(99, 102, 241, 0.1));
    margin: 8px 0;
  }
  .bm-empty {
    max-width: 60ch;
  }
`;

export class NoemaBookmarksPage extends CommunityScreen {
  #q = '';
  #kinds = new Set<BookmarkKind>();
  #sj = '';
  #editing: string | null = null;
  #draft = '';
  #undo: { bookmark: Bookmark; title: string } | null = null;
  #onRemote = (e: Event): void => {
    const keys = (e as CustomEvent<{ keys?: string[] }>).detail.keys ?? [];
    if (keys.some(k => k.endsWith(':a:bookmarks'))) this.requestUpdate();
  };

  #T(k: string, p?: Record<string, string | number>): string {
    return this.t('sh.bm_' + k, p);
  }
  protected override chrome(): ScreenChrome {
    return { tab: null, crumbs: [{ label: this.#T('title') }], back: this.host.outside('#/bookmarks') };
  }
  override connectedCallback(): void {
    super.connectedCallback();
    adopt(this.ownerDocument, 'bookmarks', COMMON, CSS);
    addEventListener('noema:remote', this.#onRemote);
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    removeEventListener('noema:remote', this.#onRemote);
  }

  #store(): BookmarkStore {
    return parseStore(this.host.getAccountSetting('bookmarks'));
  }
  #save(st: BookmarkStore): void {
    this.host.setAccountSetting('bookmarks', JSON.stringify(compact(st, Date.now())));
    this.requestUpdate();
  }
  #now(): string {
    return new Date().toISOString();
  }

  #open(b: Bookmark): void {
    if (this.host.openSubjectId() === b.sj) this.host.go(b.h);
    else this.host.openSubject(b.sj, b.h);
  }
  #remove(b: Bookmark): void {
    this.#undo = { bookmark: b, title: b.title };
    this.#save(remove(this.#store(), b.id, this.#now()));
  }
  #saveNote(b: Bookmark): void {
    this.#save(edit(this.#store(), b.id, { note: this.#draft }, this.#now()));
    this.#editing = null;
  }

  #row(b: Bookmark): TemplateResult {
    const editing = this.#editing === b.id;
    const kind = this.#T('k_' + b.kind);
    return html`<li class=${`bm-row bm-${b.color ?? 'yellow'}`} data-bm=${b.id}>
      <span class="bm-ic" aria-hidden="true">${ICON[b.kind]}</span>
      <button
        class="bm-t"
        type="button"
        @click=${() => {
          this.#open(b);
        }}
      >
        ${b.kind === 'text' ? html`<q class="bm-q"><mark>${b.quote ?? b.title}</mark></q>` : b.title}
      </button>
      <span class="nc-tiny nc-muted">${[kind, ...(b.path ?? [])].join(' › ')} · ${b.at ? this.host.ago(Date.parse(b.at)) : ''}</span>
      ${
        editing
          ? html`<div class="bm-edit">
              <textarea
                class="nc-input"
                maxlength="2000"
                aria-label=${this.#T('note')}
                .value=${this.#draft}
                @input=${(e: Event) => {
                  this.#draft = (e.target as HTMLTextAreaElement).value;
                }}
              ></textarea>
              <div class="bm-acts">
                <noema-button
                  size="sm"
                  variant="primary"
                  @click=${() => {
                    this.#saveNote(b);
                  }}
                  >${this.#T('saveNote')}</noema-button
                >
                <noema-button
                  size="sm"
                  variant="quiet"
                  @click=${() => {
                    this.#editing = null;
                    this.requestUpdate();
                  }}
                  >${this.#T('cancel')}</noema-button
                >
              </div>
            </div>`
          : html`${b.note ? html`<span class="bm-note">📝 ${b.note}</span>` : nothing}
              <div class="bm-acts">
                <noema-button
                  size="sm"
                  variant="secondary"
                  data-act="open"
                  @click=${() => {
                    this.#open(b);
                  }}
                  >${this.#T('open')}</noema-button
                >
                <noema-button
                  size="sm"
                  variant="quiet"
                  data-act="note"
                  @click=${() => {
                    this.#editing = b.id;
                    this.#draft = b.note ?? '';
                    this.requestUpdate();
                  }}
                  >${this.#T(b.note ? 'editNote' : 'addNote')}</noema-button
                >
                <noema-button
                  size="sm"
                  variant="quiet"
                  data-act="remove"
                  @click=${() => {
                    this.#remove(b);
                  }}
                  >${this.#T('remove')}</noema-button
                >
              </div>`
      }
    </li>`;
  }

  override render(): TemplateResult {
    const all = this.host.account() ? bookmarks(this.#store()) : [];
    const subjects = bySubject(all);
    // a filter whose control is gone (its last bookmark removed, here or on another device) is let go, so nothing stays hidden
    if (this.#sj && (subjects.length < 2 || !subjects.some(g => g.sj === this.#sj))) this.#sj = '';
    for (const k of [...this.#kinds]) if (!all.some(b => b.kind === k)) this.#kinds.delete(k);
    const shown = filter(all, { q: this.#q, kinds: [...this.#kinds], ...(this.#sj ? { sj: this.#sj } : {}) });
    const counts = new Map<BookmarkKind, number>();
    for (const b of all) counts.set(b.kind, (counts.get(b.kind) ?? 0) + 1);
    return html`<div class="nc bm-page">
      <div class="bm-head">
        <h2>🔖 ${this.#T('title')}</h2>
        ${all.length ? html`<span class="nc-tiny nc-muted">${this.#T('count', { n: all.length })}</span>` : nothing}
      </div>
      ${
        this.#undo
          ? html`<div class="bm-undo" role="status">
              <span>${this.#T('removedOne', { title: this.#undo.title })}</span>
              <noema-button
                size="sm"
                variant="secondary"
                @click=${() => {
                  const u = this.#undo;
                  this.#undo = null;
                  if (u) this.#save(put(this.#store(), u.bookmark, this.#now())); // only that bookmark, newer than its tombstone
                }}
                >${this.#T('undo')}</noema-button
              >
            </div>`
          : nothing
      }
      ${
        !all.length
          ? html`<p class="nc-muted bm-empty">${this.#T('empty')}</p>`
          : html`<div class="bm-tools">
                <input
                  class="nc-input"
                  type="search"
                  .value=${this.#q}
                  placeholder=${this.#T('search')}
                  aria-label=${this.#T('search')}
                  @input=${(e: Event) => {
                    this.#q = (e.target as HTMLInputElement).value;
                    this.requestUpdate();
                  }}
                />
                ${
                  subjects.length > 1
                    ? html`<select
                        class="nc-input"
                        aria-label=${this.#T('subject')}
                        @change=${(e: Event) => {
                          this.#sj = (e.target as HTMLSelectElement).value;
                          this.requestUpdate();
                        }}
                      >
                        <option value="">${this.#T('allSubjects')}</option>
                        ${subjects.map(g => html`<option value=${g.sj} ?selected=${this.#sj === g.sj}>${g.title}</option>`)}
                      </select>`
                    : nothing
                }
              </div>
              <div class="bm-kinds" role="group" aria-label=${this.#T('kinds')}>
                ${BOOKMARK_KINDS.filter(k => counts.get(k)).map(
                  k =>
                    html`<button
                      type="button"
                      class="bm-chip"
                      aria-pressed=${String(this.#kinds.has(k))}
                      @click=${() => {
                        if (this.#kinds.has(k)) this.#kinds.delete(k);
                        else this.#kinds.add(k);
                        this.requestUpdate();
                      }}
                    >
                      ${ICON[k]} ${this.#T('k_' + k)} · ${counts.get(k) ?? 0}
                    </button>`,
                )}
              </div>
              ${
                shown.length
                  ? bySubject(shown).map(
                      g =>
                        html`<section class="bm-group" data-subject=${g.sj}>
                          <h3>${g.title}</h3>
                          <ul class="bm-list">
                            ${g.items.map(b => this.#row(b))}
                          </ul>
                        </section>`,
                    )
                  : html`<p class="nc-muted">${this.#T('noMatch')}</p>`
              }`
      }
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'noema-bookmarks-page': NoemaBookmarksPage;
  }
}
