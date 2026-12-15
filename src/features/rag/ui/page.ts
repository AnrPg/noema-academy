/**
 * 📚 #/indexed-sources — the study sources already indexed on the server (docs/RAG.md §7, ADR 009): books, notes and slides
 * that Claude can search and read through the connector without extracting or indexing them again. Shared ones (every
 * account) and the learner's own; for their own: share / keep private, remove. Each row says how it can be searched (hybrid
 * or full text only), its size, and what its extraction may have lost (scanned pages, tables, figures).
 */
import { css, html, nothing, type TemplateResult } from 'lit';
import type { IndexedSourceRow } from '../../../ports/source-index.ts';
import { ask } from '../../community/ui/dialogs.ts';
import type { ScreenChrome } from '../../community/ui/host.ts';
import { CommunityScreen, type ScreenBase } from '../../community/ui/screen.ts';
import { adopt, COMMON } from '../../community/ui/styles.ts';
import { filterSources, type LibraryService } from '../application/library.ts';

export interface IndexedSourcesDeps extends ScreenBase {
  readonly library: LibraryService;
}

const CSS = css`
  .rag-head {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    align-items: baseline;
    justify-content: space-between;
  }
  .rag-head h2 {
    margin: 0;
  }
  .rag-intro {
    max-width: 68ch;
  }
  .rag-tools {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    align-items: center;
    margin: 12px 0;
  }
  .rag-tools input[type='search'] {
    flex: 1 1 220px;
    max-width: 420px;
  }
  .rag-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 10px;
  }
  .rag-row {
    border: 1px solid var(--nc-line, rgba(127, 127, 127, 0.3));
    border-radius: 10px;
    padding: 10px 12px;
  }
  .rag-row h3 {
    margin: 0 0 2px;
    font-size: 1rem;
  }
  .rag-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    align-items: center;
  }
  .rag-row details {
    margin-top: 6px;
  }
  .rag-row details ul {
    margin: 4px 0 0;
    padding-inline-start: 20px;
  }
  .rag-acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }
  .rag-legal {
    margin-top: 16px;
  }
`;

export class NoemaIndexedSourcesPage extends CommunityScreen<IndexedSourcesDeps> {
  #rows: readonly IndexedSourceRow[] | null = null;
  #failed = false;
  #q = '';
  #mine = false;

  #T(k: string, p?: Record<string, string | number>): string {
    return this.t('engine.ragLibrary.' + k, p);
  }
  protected override chrome(): ScreenChrome {
    return { tab: 'discover', crumbs: [{ label: this.#T('title') }], back: '#/discover' };
  }
  override connectedCallback(): void {
    super.connectedCallback();
    adopt(this.ownerDocument, 'indexed-sources', COMMON, CSS);
    void this.#load();
  }
  async #load(): Promise<void> {
    if (!this.deps.library.uid()) {
      this.#rows = [];
      this.requestUpdate();
      return;
    }
    const r = await this.deps.library.list();
    this.#failed = !r.ok;
    this.#rows = r.ok ? r.value : null;
    this.requestUpdate();
  }

  async #share(r: IndexedSourceRow, button: EventTarget | null): Promise<void> {
    const to = r.visibility === 'shared' ? 'private' : 'shared';
    const done = await this.busy(button, async () => {
      this.need(await this.deps.library.setVisibility(r.id, to));
    });
    if (done) {
      this.toast(this.#T(to === 'shared' ? 'nowShared' : 'nowPrivate'));
      await this.#load();
    }
  }
  async #remove(r: IndexedSourceRow, button: EventTarget | null): Promise<void> {
    const yes = await ask(this.deps, {
      heading: this.#T('removeTitle'),
      text: this.#T('removeText', { title: r.title }),
      ok: this.#T('remove'),
      cancel: this.#T('cancel'),
      danger: true,
    });
    if (!yes) return;
    const done = await this.busy(button, async () => {
      this.need(await this.deps.library.remove(r.id));
    });
    if (done) {
      this.toast(this.#T('removed'));
      await this.#load();
    }
  }

  #row(r: IndexedSourceRow, uid: string | null): TemplateResult {
    const mine = r.owner === uid;
    const risks = r.extraction?.risks ?? [];
    const how = r.status !== 'ready' ? this.#T('status.' + r.status) : r.embed_model ? this.#T('hybrid') : this.#T('lexical');
    return html`<li class="rag-row" data-source=${r.id}>
      <h3>${r.title}</h3>
      ${r.authors ? html`<p class="nc-tiny nc-muted">${r.authors}</p>` : nothing}
      <div class="rag-meta nc-tiny">
        <span class="nc-pill">${how}</span>
        <span class="nc-pill">${this.#T(r.visibility === 'shared' ? 'shared' : 'private')}</span>
        ${r.language ? html`<span>${r.language}</span>` : nothing}
        ${r.pages ? html`<span>${this.#T('pages', { n: r.pages })}</span>` : nothing}
        <span>${this.#T('chunks', { n: r.chunks ?? 0 })}</span>
        <span class="nc-muted">${mine ? this.#T('byYou') : this.#T('by', { name: r.owner_name || '—' })}</span>
        ${r.license && r.license !== 'unknown' ? html`<span class="nc-muted">${this.#T('license', { license: r.license })}</span>` : nothing}
        ${r.updated_at ? html`<span class="nc-muted">${r.updated_at.slice(0, 10)}</span>` : nothing}
      </div>
      ${
        risks.length
          ? html`<details>
              <summary class="nc-tiny">${this.#T('risks', { n: risks.length })}</summary>
              <ul class="nc-tiny">
                ${risks.map(x => html`<li>${x}</li>`)}
              </ul>
            </details>`
          : nothing
      }
      <p class="nc-tiny nc-muted"><code>sha256 ${r.sha256.slice(0, 16)}…</code></p>
      ${
        mine
          ? html`<div class="rag-acts">
              <noema-button size="sm" variant="secondary" data-act="visibility" @click=${(e: Event) => void this.#share(r, e.currentTarget)}
                >${this.#T(r.visibility === 'shared' ? 'makePrivate' : 'makeShared')}</noema-button
              >
              <noema-button size="sm" variant="quiet" data-act="remove" @click=${(e: Event) => void this.#remove(r, e.currentTarget)}
                >${this.#T('remove')}</noema-button
              >
            </div>`
          : nothing
      }
    </li>`;
  }

  override render(): TemplateResult {
    const uid = this.deps.library.uid();
    const rows = this.#rows ? filterSources(this.#rows, { q: this.#q, mine: this.#mine }, uid) : null;
    return html`<div class="nc rag-page">
      <div class="rag-head">
        <h2>${this.#T('title')}</h2>
        ${this.#rows ? html`<span class="nc-tiny nc-muted">${this.#T('count', { n: this.#rows.length })}</span>` : nothing}
      </div>
      <p class="nc-muted rag-intro">${this.#T('intro')}</p>
      ${
        !uid
          ? html`<p>${this.#T('signIn')}</p>
              <noema-button
                variant="primary"
                @click=${() => {
                  this.host.signIn();
                }}
                >${this.#T('signInButton')}</noema-button
              >`
          : html`<div class="rag-tools">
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
                <label class="nc-tiny"
                  ><input
                    type="checkbox"
                    .checked=${this.#mine}
                    @change=${(e: Event) => {
                      this.#mine = (e.target as HTMLInputElement).checked;
                      this.requestUpdate();
                    }}
                  />
                  ${this.#T('onlyMine')}</label
                >
              </div>
              ${
                this.#failed
                  ? html`<p class="nc-tiny nc-muted">${this.#T('listFailed')}</p>`
                  : rows === null
                    ? html`<p class="nc-tiny nc-muted">${this.#T('loading')}</p>`
                    : rows.length
                      ? html`<ul class="rag-list">
                          ${rows.map(r => this.#row(r, uid))}
                        </ul>`
                      : html`<p class="nc-muted">${this.#T(this.#rows?.length ? 'noMatch' : 'empty')}</p>`
              }`
      }
      <p class="nc-tiny nc-muted rag-legal">
        ${this.#T('legal')} <a href="/policy" target="_blank" rel="noopener">${this.#T('policy')}</a> ·
        <a href="/terms" target="_blank" rel="noopener">${this.#T('terms')}</a>
      </p>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'noema-indexed-sources-page': NoemaIndexedSourcesPage;
  }
}
