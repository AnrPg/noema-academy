/**
 * An activity on the page (docs/INTERACTIVE.md): the box its runtime draws in, the bar (Start, Restart, full screen), the note
 * (loading, why it stopped), the screen reader's line, a skip link past it and its caption. A light-DOM Lit element, the
 * activity core's SessionView (application/ports.ts): the core says what to show, the element draws it. The box belongs to the
 * runtime: the template never puts anything in it (it is found by its class: a ref is not set before the element is on the page); only the fallback (its picture and text) is drawn there by this element.
 */
import { html, nothing, StudyElement, tag, unsafeHTML, type TemplateResult } from '../../study/ui/lit/base.ts';
import { fmt } from '../../study/ui/text.ts';
import type { BarButton, SessionView } from '../application/ports.ts';

/* i18n-ignore-start */ // class names, not text

/** what the element needs from the page */
export interface ActivityViewDeps {
  /** the app's words (engine.act.*) */
  t(key: string): string;
  /** the pack's picture of a fallback as a figure (the study area's), or null where it has none */
  figure(media: string): HTMLElement | null;
  /** reports a failure the learner need not see */
  report(e: unknown, where: string): void;
}

const CLS: Readonly<Record<BarButton['kind'], string>> = { primary: 'btn primary small', ghost: 'btn ghost small', plain: 'btn small' };

export class ActivityElement extends StudyElement implements SessionView<HTMLElement> {
  readonly #deps: ActivityViewDeps;
  readonly #caption: string | null;
  #note = '';
  #live = '';
  #buttons: readonly BarButton[] = [];
  #announceT: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: ActivityViewDeps, activityId: string, o: { readonly exercise: boolean; readonly caption?: unknown }) {
    super();
    this.#deps = deps;
    this.#caption = typeof o.caption === 'string' && o.caption ? o.caption : null;
    this.className = 'act' + (o.exercise ? ' act-ex' : '');
    this.dataset['activity'] = activityId;
    this.redraw();
  }

  override render(): TemplateResult {
    return html`<a
        class="act-skip"
        href="#"
        @click=${(e: Event) => {
          e.preventDefault();
          this.querySelector<HTMLElement>(':scope > .act-after')?.focus();
        }}
        >${this.#deps.t('engine.act.skip')}</a
      >
      <div class="act-box"></div>
      <div class="act-bar">
        ${this.#buttons.map(
          b =>
            html`<button
              class=${CLS[b.kind]}
              type="button"
              .textContent=${b.label}
              @click=${() => {
                b.run();
              }}
            ></button>`,
        )}
      </div>
      <div class="act-note" role="status" aria-live="polite">${this.#note}</div>
      <div class="act-sr" aria-live="polite">${this.#live}</div>
      <span class="act-after" tabindex="-1"></span
      >${this.#caption ? html`<div class="caption">${unsafeHTML(fmt(this.#caption))}</div>` : nothing}`;
  }

  /* ---------- SessionView ---------- */
  get box(): HTMLElement {
    const box = this.querySelector<HTMLElement>(':scope > .act-box');
    if (!box) throw new Error('the activity box is not drawn yet');
    return box;
  }
  get root(): HTMLElement {
    return this;
  }
  fallback(o: { readonly media: string | null; readonly text: string; readonly why: string | null }): void {
    const box = this.box;
    box.replaceChildren();
    box.classList.add('act-fallback');
    box.style.height = '';
    const fig = o.media ? this.#deps.figure(o.media) : null;
    if (fig) box.append(fig);
    if (o.text) {
      const p = document.createElement('p');
      p.className = 'act-fbtext';
      p.innerHTML = fmt(o.text); // markdown-lite made safe (text.ts fmt escapes every character first)
      box.append(p);
    }
    if (o.why) this.note(o.why);
  }
  clear(how: 'teardown' | 'loading' | 'running'): void {
    const box = this.box;
    box.replaceChildren();
    box.classList.remove('act-running');
    if (how !== 'teardown') box.classList.remove('act-fallback');
    if (how === 'running') box.classList.add('act-running');
  }
  size(o: { readonly height?: string; readonly aspectRatio?: string }): void {
    if (o.height !== undefined) this.box.style.height = o.height;
    if (o.aspectRatio !== undefined) this.box.style.aspectRatio = o.aspectRatio;
  }
  note(text: string): void {
    this.#note = text;
    this.redraw();
  }
  /** the line read out: emptied first, so the same words are read again */
  announce(text: string): void {
    this.#live = '';
    this.redraw();
    if (this.#announceT) clearTimeout(this.#announceT);
    this.#announceT = setTimeout(() => {
      this.#live = text;
      this.redraw();
    }, 30);
  }
  bar(buttons: readonly BarButton[]): void {
    this.#buttons = buttons;
    this.redraw();
  }
  connected(): boolean {
    return this.isConnected;
  }
  get fullscreen(): { toggle(): void } | null {
    if (!document.fullscreenEnabled) return null;
    return {
      toggle: () => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else
          this.requestFullscreen().catch((e: unknown) => {
            this.#deps.report(e, 'engine.act.fullscreen');
          });
      },
    };
  }
  watch(seen: (visible: boolean) => void): (() => void) | null {
    if (typeof IntersectionObserver === 'undefined') return null;
    const io = new IntersectionObserver(
      es => {
        for (const e of es) seen(e.isIntersecting);
      },
      { threshold: 0.15 },
    );
    io.observe(this);
    return () => {
      io.disconnect();
    };
  }
}
tag('noema-activity', ActivityElement);
/* i18n-ignore-end */
