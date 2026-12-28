/**
 * The part of the screen the learner actually sees, and what floats over the page kept inside it.
 *
 * On a phone the browser's address bar, its bottom toolbar, the system's navigation bar and the on-screen keyboard take
 * part of the window: `innerHeight` and `vh` can be taller than what shows, and a menu or a dialog measured by them is cut
 * at the screen's foot (or its top), with the text or the buttons out of reach. `visualViewport` says what shows; the
 * safe-area insets (a notch, the home indicator) come off it too. Two pieces use it:
 *
 *  - trackVisibleArea(window): the visible height as the CSS variable --vvh on <html>, which fit.css and the kit's dialog
 *    read (`var(--fit-h)`): every dialog, sheet and window is at most that tall and scrolls inside, its actions in view;
 *  - watchFloating(document): every menu, list, tip or popover that opens (the older screens' ⋮ lists, the tool tasks' and
 *    the institutions' menus, the glossary's and the bookmarks' popovers …, FLOATING below) is moved inside the visible
 *    area when part of it falls outside: above its button when there is more room there, else shorter with its own
 *    scroll. The kit's own menus and tips place themselves with place() and visibleArea().
 *
 * Installed once by build/ui.js (src/composition/ui.ts). docs/UI_MAP.md "Small screens".
 */
import { place, type Box } from './place.ts';

/** The space kept free between a floating panel and the edges of the visible area, in px. */
export const EDGE = 8;

/**
 * The floating panels watchFloating() keeps inside the visible area (in the page and in the shadow roots a press went
 * through). A new kind of popover either uses the kit (place()) or gets `data-fit` (or one of these roles).
 */
export const FLOATING = [
  '[data-fit]',
  '[role="menu"]',
  '[role="listbox"]',
  '.ns-pop',
  '.htipbox',
  '.nb-card',
  '.cm-hintbody',
  '.glpop',
  '.vx-tip',
  '.bm-pop',
  '.tt-menu',
  '.ia-menu-list',
  '.lx-lhover',
].join(', ');

/** what a panel is never moved for: the kit's own panels place themselves, a native <select>'s list is the browser's */
const NOT_FLOATING = 'noema-menu, noema-tip, select, [data-fit="off"]';

interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}
const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const INSETS = new WeakMap<Document, { el: HTMLElement; at: number; v: Insets }>();

/** the safe-area insets (a notch, the home indicator): a hidden probe padded by env(), read at most once a frame */
function safeInsets(win: Window): Insets {
  const doc = win.document,
    body = doc.querySelector('body'); // (none yet while the page's head runs)
  if (!body) return NO_INSETS;
  let probe = INSETS.get(doc);
  if (!probe?.el.isConnected) {
    const el = doc.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText =
      'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1;' +
      'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    body.append(el);
    probe = { el, at: -1, v: NO_INSETS };
    INSETS.set(doc, probe);
  }
  const now = Math.floor(win.performance.now() / 16);
  if (probe.at !== now) {
    const cs = win.getComputedStyle(probe.el);
    const n = (s: string): number => Number.parseFloat(s) || 0;
    probe.v = { top: n(cs.paddingTop), right: n(cs.paddingRight), bottom: n(cs.paddingBottom), left: n(cs.paddingLeft) };
    probe.at = now;
  }
  return probe.v;
}

/**
 * The visible part of the window, in the coordinates of getBoundingClientRect() and `position: fixed`: the visual
 * viewport (without the browser's bars and the keyboard) less the safe-area insets.
 */
export function visibleArea(win: Window): Box {
  const de = win.document.documentElement;
  const W = Math.min(win.innerWidth, de.clientWidth || win.innerWidth),
    H = win.innerHeight;
  const vv = win.visualViewport;
  let top = 0,
    left = 0,
    width = W,
    height = H;
  if (vv && vv.width > 0 && vv.height > 0) {
    top = Math.max(0, vv.offsetTop);
    left = Math.max(0, vv.offsetLeft);
    width = Math.min(vv.width, W - left);
    height = Math.min(vv.height, H - top);
  }
  const s = safeInsets(win);
  return {
    top: top + s.top,
    left: left + s.left,
    width: Math.max(0, width - s.left - s.right),
    height: Math.max(0, height - s.top - s.bottom),
  };
}

/**
 * Keeps --vvh (the visible height, px) and --vvt (its top) on <html> while the bars and the keyboard come and go;
 * fit.css builds --fit-h from them. → stops.
 */
export function trackVisibleArea(win: Window): () => void {
  const de = win.document.documentElement;
  let frame = 0,
    last = '';
  const write = (): void => {
    frame = 0;
    const vv = win.visualViewport;
    const h = Math.round(vv && vv.height > 0 ? Math.min(vv.height, win.innerHeight) : win.innerHeight),
      t = Math.round(vv ? Math.max(0, vv.offsetTop) : 0);
    const key = `${String(h)}/${String(t)}`;
    if (key === last || h <= 0) return;
    last = key;
    de.style.setProperty('--vvh', `${String(h)}px`);
    de.style.setProperty('--vvt', `${String(t)}px`);
  };
  const later = (): void => {
    if (!frame) frame = win.requestAnimationFrame(write);
  };
  write();
  const vv = win.visualViewport;
  win.addEventListener('resize', later);
  win.addEventListener('orientationchange', later);
  vv?.addEventListener('resize', later);
  vv?.addEventListener('scroll', later);
  return () => {
    win.removeEventListener('resize', later);
    win.removeEventListener('orientationchange', later);
    vv?.removeEventListener('resize', later);
    vv?.removeEventListener('scroll', later);
    if (frame) win.cancelAnimationFrame(frame);
  };
}

/** What fitInside() decides for a panel: how far to move it, and the height it may have (null: its own). */
export interface Fit {
  readonly dx: number;
  readonly dy: number;
  readonly maxHeight: number | null;
}

/**
 * Where a floating panel goes so that it is whole inside the visible area. Pure: `panel` is where it is now (drawn by its
 * own code), `full` the height its content wants, `anchor` the control that opened it (if known). With an anchor the panel
 * stays on the side of the control it was drawn on when it fits there, else goes to the side with more room (place());
 * without one it is only pushed inside. A panel taller than the room it gets keeps that room and scrolls.
 */
export function fitInside(panel: Box, full: number, area: Box, anchor: Box | null, margin = EDGE): Fit {
  const top = area.top + margin,
    bottom = area.top + area.height - margin,
    leftEdge = area.left + margin,
    rightEdge = area.left + area.width - margin;
  const want = Math.max(panel.height, full);
  // across: inside the visible width (a panel wider than it is narrowed by the screens' own rules: nothing scrolls sideways)
  let dx = 0;
  if (panel.left + panel.width > rightEdge) dx = rightEdge - (panel.left + panel.width);
  if (panel.left + dx < leftEdge) dx = leftEdge - panel.left;
  let y: number, h: number;
  const pinned = anchor && anchor.top + anchor.height > area.top && anchor.top < area.top + area.height;
  if (anchor && pinned) {
    const wasAbove = panel.top + panel.height <= anchor.top + anchor.height / 2;
    const at = place(anchor, { width: panel.width, height: want }, area, {
      dir: 'ltr',
      side: wasAbove ? 'above' : 'below',
      gap: gapOf(panel, anchor, wasAbove),
      margin,
    });
    h = Math.min(want, at.maxHeight);
    y = at.top;
    // never over the far edge (a control near the very top or foot leaves little room on both sides)
    y = Math.min(Math.max(y, top), Math.max(top, bottom - h));
  } else {
    h = Math.min(want, bottom - top);
    y = Math.min(Math.max(panel.top, top), bottom - h);
  }
  const maxHeight = h < want - 0.5 || h < panel.height - 0.5 ? Math.max(0, Math.floor(h)) : null;
  return { dx: Math.round(dx), dy: Math.round(y - panel.top), maxHeight };
}

/** the gap the panel's own code left between it and its control (kept when it moves to the other side) */
function gapOf(panel: Box, anchor: Box, above: boolean): number {
  const g = above ? anchor.top - (panel.top + panel.height) : panel.top - (anchor.top + anchor.height);
  return g >= 0 && g <= 24 ? g : 6;
}

const box = (r: DOMRect): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height });

/** what watchFloating() changed on a panel, to undo before it measures again */
const MOVED = new WeakMap<HTMLElement, { translate: string; maxHeight: string; overflowY: string }>();

function undo(el: HTMLElement): void {
  const was = MOVED.get(el);
  if (!was) return;
  el.style.translate = was.translate;
  el.style.maxHeight = was.maxHeight;
  el.style.overflowY = was.overflowY;
  MOVED.delete(el);
}

function shown(el: HTMLElement, win: Window): boolean {
  if (!el.isConnected || el.hidden) return false;
  const cs = win.getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  if (cs.position !== 'absolute' && cs.position !== 'fixed') return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/** Moves one floating panel inside the visible area if part of it is outside (see fitInside). */
export function fitFloating(el: HTMLElement, anchor: Element | null, win: Window = el.ownerDocument.defaultView ?? window): void {
  undo(el);
  if (!shown(el, win)) return;
  const area = visibleArea(win);
  const r = box(el.getBoundingClientRect());
  const slack = 0.5;
  const inside =
    r.top >= area.top - slack &&
    r.left >= area.left - slack &&
    r.top + r.height <= area.top + area.height + slack &&
    r.left + r.width <= area.left + area.width + slack;
  if (inside) return;
  // the height its content wants: a panel that already scrolls inside (its own max-height) may grow back to it
  const full = r.height + Math.max(0, el.scrollHeight - el.clientHeight);
  const a = anchor && !el.contains(anchor) ? box(anchor.getBoundingClientRect()) : null;
  const fit = fitInside(r, full, area, a && a.width > 0 ? a : null);
  if (!fit.dx && !fit.dy && fit.maxHeight === null) return;
  MOVED.set(el, { translate: el.style.translate, maxHeight: el.style.maxHeight, overflowY: el.style.overflowY });
  if (fit.dx || fit.dy) el.style.translate = `${String(fit.dx)}px ${String(fit.dy)}px`;
  if (fit.maxHeight !== null) {
    el.style.maxHeight = `${String(fit.maxHeight)}px`;
    el.style.overflowY = 'auto';
  } else if (full > r.height + slack) el.style.maxHeight = `${String(Math.ceil(full))}px`; // (whole where it goes now)
}

/** the control that opened a panel: the one pressed just before, else the expanded button next to it */
function anchorOf(el: HTMLElement, pressed: Element | null): Element | null {
  if (pressed?.isConnected && !el.contains(pressed)) return pressed;
  const id = el.id;
  const root = el.getRootNode() as Document | ShadowRoot;
  if (id) {
    const by = root.querySelector(`[aria-controls="${CSS.escape(id)}"]`);
    if (by) return by;
  }
  const near = el.parentElement?.querySelector(':scope > [aria-expanded="true"], :scope > * > [aria-expanded="true"]');
  return near && !el.contains(near) ? near : null;
}

/**
 * Keeps every floating panel of the page (FLOATING) inside the visible area: the ones put on the page or shown (class,
 * hidden, open), the ones a press opened in the shadow roots it went through, and all of them again when the visible
 * area changes (a phone turned, the keyboard, the bars). → stops.
 */
export function watchFloating(doc: Document): () => void {
  const win = doc.defaultView;
  if (!win) return () => undefined;
  let pressed: Element | null = null,
    pressedAt = 0;
  const pending = new Set<HTMLElement>();
  let frame = 0;
  const known = new Set<HTMLElement>();

  const run = (): void => {
    frame = 0;
    const recent = win.performance.now() - pressedAt < 1500 ? pressed : null;
    for (const el of pending) {
      if (!el.isConnected) {
        known.delete(el);
        continue;
      }
      known.add(el);
      fitFloating(el, anchorOf(el, recent), win);
    }
    pending.clear();
    mo.takeRecords(); // (the styles just written here: not a reason to fit again)
  };
  const queue = (el: Element): void => {
    if (!(el instanceof win.HTMLElement) || el.closest(NOT_FLOATING)) return;
    pending.add(el);
    if (!frame) frame = win.requestAnimationFrame(run);
  };
  const scan = (root: ParentNode): void => {
    if (root instanceof win.Element && root.matches(FLOATING)) queue(root);
    root.querySelectorAll(FLOATING).forEach(queue);
  };

  const mo = new win.MutationObserver(records => {
    for (const m of records) {
      if (m.type === 'childList') {
        m.addedNodes.forEach(n => {
          if (n instanceof win.Element) scan(n);
        });
      } else if (m.target instanceof win.Element && m.target.matches(FLOATING)) queue(m.target);
    }
  });
  mo.observe(doc.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'hidden', 'open', 'style'],
  });

  // a press: the panel it opens may be drawn a little later (an animation, a fetch) and in a shadow root
  const onPress = (e: Event): void => {
    const path = e.composedPath();
    pressed = (path.find(t => t instanceof win.Element && t.matches('button, a, [role="button"], summary, input, [tabindex]')) ??
      path[0] ??
      null) as Element | null;
    pressedAt = win.performance.now();
    const roots = new Set<ParentNode>([doc]);
    for (const t of path) if (t instanceof win.ShadowRoot) roots.add(t);
    const look = (): void => {
      roots.forEach(scan);
    };
    win.requestAnimationFrame(() => win.requestAnimationFrame(look));
    win.setTimeout(look, 320);
  };
  doc.addEventListener('click', onPress, true);
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') onPress(e);
  };
  doc.addEventListener('keydown', onKey, true);

  // the visible area changed: every panel that is open fits again
  const again = (): void => {
    known.forEach(el => {
      if (el.isConnected) queue(el);
      else known.delete(el);
    });
  };
  win.addEventListener('resize', again);
  win.visualViewport?.addEventListener('resize', again);

  scan(doc);
  return () => {
    mo.disconnect();
    doc.removeEventListener('click', onPress, true);
    doc.removeEventListener('keydown', onKey, true);
    win.removeEventListener('resize', again);
    win.visualViewport?.removeEventListener('resize', again);
    if (frame) win.cancelAnimationFrame(frame);
  };
}
