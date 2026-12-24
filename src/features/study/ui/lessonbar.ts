/**
 * The lesson's buttons on a touch screen (docs/BOOKMARKS.md §2a). A screen without hover shows no 🔖 or 💡 on the parts
 * of a lesson: a tap on a part (a paragraph, a picture, a note, an exercise's question…) outlines it and opens a bar at
 * the foot of the screen with its buttons, named: Bookmark, Explain, Ask <character>. The bar's buttons press the part's
 * own buttons, which stay in the page (hidden, still reachable by the keyboard and screen readers), so they keep their
 * behaviour. A kept bookmark stays visible as a small ribbon. The first lesson shows a hint once; the setting "Always show
 * the lesson buttons" (Me › Look) brings the old buttons back. With a mouse the buttons sit in the margin beside the part
 * you hover or reach with Tab (CSS only: src/features/study/ui/css/lessonbtns.css).
 */
import { icon, type IconName } from '../../../ui/kit/icons.ts';
import type { StudyApp } from './app.ts';
import { html, nothing, render, type TemplateResult } from './lit/base.ts';

/** what a tap may select: a part of the lesson with buttons of its own */
const PART = '.xable, .has-ask, .blk, .callout, .sechead, .chhead';
/** taps that belong to something else: controls, links, words with their own card, open popovers, flashcards, lightning */
const OWN_TAP =
  'a, button, input, textarea, select, label, summary, video, audio, iframe, canvas, [role="button"], [role="link"], [role="radio"], [role="checkbox"], [role="option"], [role="slider"], [role="tab"], [contenteditable=""], [contenteditable="true"], [tabindex]:not([tabindex="-1"]), mark.bm-hl, .nw, .vx-stage[role="application"], .bm-pop, .lb-bar, .flash, .runner, .noema-overlay, .modal';
/** an open card or popover: a tap outside it only closes it */
const POPOVER = '.bm-pop, .nb-card, .glpop:not([hidden]), .modal';

/** does a tap on `t` belong to something else than the bar (a control, a link, a term, an interactive picture…)? A static
    picture's stage is the part's own: a tap on it opens the bar */
export const ownTap = (t: Element): boolean => !!t.closest(OWN_TAP);

/* ---------- which gesture a press was: only a plain single tap opens the bar ---------- */
/** a finger that moves this far was dragging or scrolling, not tapping (CSS px) */
export const MOVE_PX = 10;
/** a press held this long is a long press (the system selects a word or opens its menu) */
export const LONG_MS = 500;
/** a second tap within this time makes a double tap (the bar waits this long before it opens) */
export const DOUBLE_MS = 300;

/** one press, from the finger (or button) coming down to the click */
export interface Press {
  /** how far it moved from where it came down, at most (px) */
  readonly moved: number;
  /** how long it was held (ms) */
  readonly held: number;
  /** the most fingers on the screen at once during it */
  readonly fingers: number;
  /** the click's count: 2 for the second click of a double click */
  readonly detail: number;
  /** a modifier key was down (Shift, Ctrl, Alt, Cmd) */
  readonly mods: boolean;
  /** the button: 0 the main one */
  readonly button: number;
}
export type Gesture = 'tap' | 'double' | 'drag' | 'long' | 'multi' | 'modified' | 'other';
/** what a press was */
export function gestureOf(p: Press): Gesture {
  if (p.button !== 0) return 'other';
  if (p.mods) return 'modified';
  if (p.fingers > 1) return 'multi';
  if (p.moved > MOVE_PX) return 'drag';
  if (p.held >= LONG_MS) return 'long';
  if (p.detail > 1) return 'double';
  return 'tap';
}

/** a part's buttons, as the bar offers them */
export interface LessonAction {
  readonly kind: 'bookmark' | 'explain' | 'ask' | 'media';
  /** the part's own button (the bar presses it) */
  readonly button: HTMLElement;
  /** a bookmark already kept */
  readonly on?: boolean;
}

/** the part a button belongs to (its nearest part) */
const partOf = (b: Element): Element | null => b.parentElement?.closest(PART) ?? null;
/** the buttons of one part, its own only (not those of the parts inside it) */
function own(el: Element): LessonAction[] {
  const out: LessonAction[] = [];
  for (const b of el.querySelectorAll<HTMLElement>('study-bm .bmbtn'))
    if (partOf(b.closest('study-bm') ?? b) === el) out.push({ kind: 'bookmark', button: b, on: b.classList.contains('on') });
  for (const b of el.querySelectorAll<HTMLElement>('.xbtn')) {
    // a docked 💡 (a picture's top row) belongs to the part it explains
    const of = b.classList.contains('docked') ? b.closest('.xable') : partOf(b);
    if (of === el) out.push({ kind: 'explain', button: b });
  }
  for (const b of el.querySelectorAll<HTMLElement>('.exask')) if (b.closest('.has-ask') === el) out.push({ kind: 'ask', button: b });
  for (const b of el.querySelectorAll<HTMLElement>('.exmm')) if (b.closest('.has-ask') === el) out.push({ kind: 'media', button: b });
  return out;
}

/**
 * The buttons a tap on `start` offers: those of the innermost part, and the kinds it lacks from the parts around it (a list
 * item has its own 💡 and its block's 🔖). Empty when the tap is on no part with buttons. One of each kind, in bar order.
 */
export function lessonActions(start: Element, root: Element): { readonly part: HTMLElement; readonly actions: LessonAction[] } | null {
  let part: HTMLElement | null = null;
  const got = new Map<LessonAction['kind'], LessonAction>();
  for (let el = start.closest<HTMLElement>(PART); el && root.contains(el); el = el.parentElement?.closest<HTMLElement>(PART) ?? null) {
    const acts = own(el);
    if (!acts.length) continue;
    part ??= el;
    for (const a of acts) if (!got.has(a.kind)) got.set(a.kind, a);
  }
  if (!part) return null;
  const order: LessonAction['kind'][] = ['bookmark', 'explain', 'ask', 'media'];
  return { part, actions: order.flatMap(k => got.get(k) ?? []) };
}

/** the words of a part, short (the bar's first line) */
const gist = (el: HTMLElement): string => {
  // an exercise: its question, not its badges
  const c = (el.querySelector<HTMLElement>(':scope .q') ?? el).cloneNode(true) as HTMLElement;
  c.querySelectorAll('button, study-bm, .xbtn, .exask, .exmm, .katex-mathml, script, style').forEach(x => {
    x.remove();
  });
  const t = (c.textContent || '').replace(/\s+/g, ' ').trim();
  return t.length > 90 ? `${t.slice(0, 88).trimEnd()}…` : t;
};

let app: StudyApp | null = null;
let bar: HTMLElement | null = null;
let selected: HTMLElement | null = null;
let openedAt = 0;
let popWasOpen = false;
/** the press in progress (or the last one): where and when it came down, how far it went, how many fingers */
let press = { x: 0, y: 0, t: 0, moved: 0, held: 0, fingers: 0 };
const down = new Set<number>();
/** a single tap waits DOUBLE_MS for a second one before it opens the bar */
let pending: ReturnType<typeof setTimeout> | null = null;
const cancelPending = (): void => {
  if (pending) clearTimeout(pending);
  pending = null;
};
const touch = (): MediaQueryList => matchMedia('(hover: none)');

/** the learner wants the buttons on every part, as before */
const always = (a: StudyApp): boolean => a.state.settings['lessonButtons'] === true;

/** closes the bar (if open) */
export function closeLessonBar(): void {
  cancelPending();
  bar?.remove();
  bar = null;
  selected?.classList.remove('lb-sel');
  selected = null;
}

/** the bar at the foot of the screen, for a part */
function openBar(a: StudyApp, part: HTMLElement, actions: readonly LessonAction[]): void {
  closeLessonBar();
  selected = part;
  part.classList.add('lb-sel');
  openedAt = scrollY;
  const el = document.createElement('div');
  el.className = 'lb-bar lb-dock';
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', a.L('lb_bar'));
  const press = (x: LessonAction): void => {
    closeLessonBar();
    x.button.click();
  };
  const one = (x: LessonAction): TemplateResult => {
    const [ic, label]: [IconName, string] =
      x.kind === 'bookmark'
        ? ['bookmark', a.L(x.on ? 'lb_bookmarked' : 'lb_bookmark')]
        : x.kind === 'explain'
          ? ['bulb', a.L('lb_explain')]
          : x.kind === 'ask'
            ? ['chat', (x.button.querySelector('.lbl')?.textContent ?? '').trim() || a.L('lb_ask')]
            : ['attach', a.L('lb_media')];
    return html`<button
      type="button"
      class=${`lb-act lb-${x.kind}${x.on ? ' on' : ''}`}
      aria-pressed=${x.kind === 'bookmark' ? String(!!x.on) : nothing}
      @click=${() => {
        press(x);
      }}
    >
      ${icon(ic)}<span>${label}</span>
    </button>`;
  };
  render(
    html`<p class="lb-what">${gist(part)}</p>
      <div class="lb-acts">
        ${actions.map(one)}
        <button
          type="button"
          class="lb-act lb-close"
          @click=${() => {
            closeLessonBar();
          }}
        >
          ${icon('close')}<span>${a.L('lb_close')}</span>
        </button>
      </div>`,
    el,
  );
  document.body.append(el);
  bar = el;
}

/** the one-time hint: tap a part for its buttons */
function hint(a: StudyApp): void {
  if (document.querySelector('.lb-hint') || a.state.settings['lbHint'] === true) return;
  const main = a.host.frame.main();
  if (!main.querySelector('.reader .blk')) return;
  const el = document.createElement('div');
  el.className = 'lb-hint lb-dock';
  el.setAttribute('role', 'status');
  const done = (): void => {
    el.remove();
    a.state.settings['lbHint'] = true;
    a.host.save();
  };
  render(html`<span>${a.L('lb_hint')}</span><button type="button" class="btn small" @click=${done}>${a.L('lb_gotIt')}</button>`, el);
  document.body.append(el);
}

/** the mode of the page: taps (a touch screen) or buttons on the parts; called on every page the study area draws */
export function syncLessonButtons(a: StudyApp): void {
  app = a;
  const tap = touch().matches && !always(a);
  document.documentElement.classList.toggle('lb-tap', tap);
  document.documentElement.classList.toggle('lb-always', always(a));
  closeLessonBar();
  document.querySelector('.lb-hint')?.remove();
  if (tap)
    setTimeout(() => {
      if (app === a && document.documentElement.classList.contains('lb-tap')) hint(a);
    }, 600);
}

/** listens to the page's taps (once; the open subject's StudyApp is the one in use) */
export function wireLessonBar(a: StudyApp): void {
  const first = !app;
  app = a;
  if (!first) return;
  touch().addEventListener('change', () => {
    if (app) syncLessonButtons(app);
  });
  document.addEventListener(
    'pointerdown',
    e => {
      const t = e.target instanceof Element ? e.target : null;
      down.add(e.pointerId);
      if (down.size === 1) press = { x: e.clientX, y: e.clientY, t: e.timeStamp, moved: 0, held: 0, fingers: 1 };
      else {
        press.fingers = Math.max(press.fingers, down.size);
        cancelPending(); // a second finger: a pinch, not a tap
      }
      popWasOpen = !!document.querySelector(POPOVER) && !t?.closest(POPOVER);
      // a press on a control closes an open bar now: some controls keep their click to themselves (stopPropagation,
      // preventDefault), and a stale bar would cover what they open
      if (bar && t && !t.closest('.lb-bar, .lb-hint') && (ownTap(t) || popWasOpen)) closeLessonBar();
    },
    true,
  );
  document.addEventListener(
    'pointermove',
    e => {
      if (down.has(e.pointerId)) press.moved = Math.max(press.moved, Math.hypot(e.clientX - press.x, e.clientY - press.y));
    },
    { capture: true, passive: true },
  );
  const up = (e: PointerEvent): void => {
    if (!down.has(e.pointerId)) return;
    down.delete(e.pointerId);
    press.held = e.timeStamp - press.t;
    press.moved = Math.max(press.moved, Math.hypot(e.clientX - press.x, e.clientY - press.y));
  };
  document.addEventListener('pointerup', up, true);
  document.addEventListener(
    'pointercancel',
    e => {
      // the browser took the gesture over (a scroll, a pinch): not a tap
      if (down.delete(e.pointerId)) press.moved = Infinity;
    },
    true,
  );
  document.addEventListener('click', e => {
    const a2 = app;
    if (!a2 || !document.documentElement.classList.contains('lb-tap') || e.defaultPrevented) return;
    const t = e.target instanceof Element ? e.target : null;
    if (!t || t.closest('.lb-bar, .lb-hint')) return;
    // only a plain single tap: a double tap, a drag or scroll, a long press, a pinch or a click with a modifier key is
    // the system's or the page's (selecting a word, zooming, moving the page…)
    const g = gestureOf({ ...press, detail: e.detail, mods: e.shiftKey || e.ctrlKey || e.altKey || e.metaKey, button: e.button });
    if (g !== 'tap') {
      cancelPending();
      return;
    }
    const sel = getSelection();
    // a tap that closes a card, ends a selection or belongs to a control: no bar (an open one closes)
    if (popWasOpen || (sel && !sel.isCollapsed) || ownTap(t)) {
      closeLessonBar();
      return;
    }
    const main = a2.host.frame.main();
    const hit = main.contains(t) ? lessonActions(t, main) : null;
    if (!hit || hit.part === selected) {
      closeLessonBar();
      return;
    }
    cancelPending();
    pending = setTimeout(() => {
      pending = null;
      // still a tap: no second tap came, nothing got selected, the part is still on the page
      const s2 = getSelection();
      if ((s2 && !s2.isCollapsed) || !hit.part.isConnected || app !== a2) return;
      document.querySelector<HTMLButtonElement>('.lb-hint button')?.click();
      openBar(a2, hit.part, hit.actions);
    }, DOUBLE_MS);
  });
  document.addEventListener('dblclick', cancelPending, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && bar) closeLessonBar();
  });
  addEventListener(
    'scroll',
    () => {
      cancelPending();
      if (bar && Math.abs(scrollY - openedAt) > innerHeight * 0.8) closeLessonBar();
    },
    { passive: true },
  );
  // another page: the bar and the hint go (the hint is not acknowledged: it comes back in the next lesson)
  addEventListener('hashchange', () => {
    closeLessonBar();
    document.querySelector('.lb-hint')?.remove();
  });
}
