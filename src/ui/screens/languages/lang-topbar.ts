/**
 * The top bar of a language course that takes the whole page (shell: false; inside the app's frame the frame has the title,
 * ⚙️ and the other courses, and the strip of languages is lang-strip.ts): the course's title (home), the language it explains
 * in (D19), a chip per language studied with the ring of its words known, ⚙️ settings and 📚 another subject.
 *
 *   <noema-lang-topbar .port=${shellPort}></noema-lang-topbar>      (redraw with requestUpdate() as the page changes)
 */
import { html, type TemplateResult } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { NoemaScreen } from '../screen.ts';
import type { CourseShellPort } from '../../../ports/lang-screens/shell.ts';

export class NoemaLangTopbar extends NoemaScreen {
  static override properties = { port: { attribute: false } };
  declare port: CourseShellPort | null;

  constructor() {
    super();
    this.port = null;
  }

  override render(): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    const m = P.topbar();
    return html`<div
        class="brand"
        @click=${() => {
          P.go('#/');
        }}
      >
        <div class="logo">🌍</div>
        <span class="lx-title">${m.title}</span>
      </div>
      <span class="spacer"></span
      ><span class="chip lx-explain" title=${this.t('lang.shell.explainTitle')}>${'💬 ' + m.explainName}</span>${m.chips.map(
        c =>
          html`<button
            class=${'chip lx-flagchip' + (c.on ? ' on' : '')}
            data-lang=${c.code}
            title=${this.t('lang.shell.chipKnown', { lang: c.name, kn: c.known, total: c.total })}
            @click=${() => {
              P.pickLang(c.code);
            }}
          >
            <span class="lx-flag">${c.flag}</span>${c.code.toUpperCase()}<span
              class="lx-ring"
              style=${styleMap({ '--p': String(c.total ? Math.round((c.known / c.total) * 100) : 0) })}
            ></span>
          </button>`,
      )}<button
        class="iconbtn"
        title=${this.t('lang.shell.settings')}
        @click=${() => {
          P.go('#/settings');
        }}
      >
        ⚙️</button
      ><button
        class="iconbtn"
        title=${this.t('lang.shell.otherSubject')}
        @click=${() => {
          P.openSubjects();
        }}
      >
        📚
      </button>`;
  }
}
