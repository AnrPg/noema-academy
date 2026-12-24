/**
 * Discover (#/discover): everything that adds something new — 🌍 Explore the shared subjects (and Roadmaps), from your
 * sources, a new Roadmap, create with Claude, a new language, import a file or a map — and, with Claude, the Claude app and
 * the key, and the indexed sources. What shows follows the world the learner is in (knowledge, languages or both).
 */
import { html, nothing, type TemplateResult } from 'lit';
import { ShellElement } from '../../../ui/screens/shell/base.ts';

export interface DiscoverPort {
  /** 'know', 'lang' or both ('all') */
  world(): string;
  /** a new language can be made here */
  readonly newLanguage: boolean;
  go(hash: string): void;
  fromSources(): void;
  newRoadmap(): void;
  createWithClaude(): void;
  createLanguage(): void;
  importFile(): void;
  importMap(): void;
  claudeApp(): void;
  /** the words of the indexed sources (engine.ragLibrary.<key>) */
  rag(key: string): string;
}

export class NoemaDiscover extends ShellElement {
  static override properties = {
    ...ShellElement.properties,
    port: { attribute: false },
  };
  declare port: DiscoverPort | undefined;

  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }

  #item(ic: TemplateResult, title: string, sub: string, run: () => void, cls = ''): TemplateResult {
    return html`<button class=${'ns-item ' + cls} @click=${run}>
      ${ic}<span class="t"><b>${title}</b><small>${sub}</small></span
      >${this.chev()}
    </button>`;
  }

  override render(): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    const w = P.world(),
      know = w !== 'lang';
    return html`<h1>${this.L('discover')}</h1>
      <div class="ns-list">
        ${this.#item(
          this.ico('search', 4),
          this.L('exploreShared'),
          w === 'lang' ? this.L('exploreLangSub') : this.L('exploreSub'),
          () => {
            P.go('#/explore/subjects');
          },
          'ns-explore',
        )}${
          know
            ? this.#item(
                this.ico('people', 2),
                this.L('exploreRoadmaps'),
                this.L('exploreRoadmapsSub'),
                () => {
                  P.go('#/explore');
                },
                'ns-explorerm',
              )
            : nothing
        }${
          know
            ? this.#item(
                this.ico('upload', 3),
                this.L('fromSources'),
                this.L('fromSourcesSub'),
                () => {
                  P.fromSources();
                },
                'ns-fromsrc',
              )
            : nothing
        }${
          know
            ? this.#item(
                this.ico('map', 1),
                this.L('newRoadmap'),
                this.L('newRoadmapSub'),
                () => {
                  P.newRoadmap();
                },
                'ns-create',
              )
            : nothing
        }${
          know
            ? this.#item(this.ico('spark', 2), this.L('createClaude'), this.L('createClaudeSub'), () => {
                P.createWithClaude();
              })
            : nothing
        }${
          w !== 'know' && P.newLanguage
            ? this.#item(this.icoTxt('文A', 3), this.L('newLanguage'), this.L('newLanguageSub'), () => {
                P.createLanguage();
              })
            : nothing
        }${this.#item(this.ico('upload', 1), this.L('importFile'), this.L('importFileSub'), () => {
          P.importFile();
        })}${
          know
            ? this.#item(this.ico('download', 4), this.L('importMap'), this.L('importMapSub'), () => {
                P.importMap();
              })
            : nothing
        }
      </div>
      <span class="ns-label">${this.L('withClaude')}</span>
      <div class="ns-list">
        ${this.#item(this.ico('chat', 4), this.L('claudeApp'), this.L('claudeAppSub'), () => {
          P.claudeApp();
        })}${this.#item(this.ico('key', 2), this.L('claudeKey'), this.L('claudeKeySub'), () => {
          P.go('#/me/ai');
        })}${
          know
            ? this.#item(
                this.ico('search', 3),
                P.rag('title'),
                P.rag('discoverSub'),
                () => {
                  P.go('#/indexed-sources');
                },
                'ns-indexed',
              )
            : nothing
        }
      </div>`;
  }
}
