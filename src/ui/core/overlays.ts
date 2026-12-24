/**
 * The stack of open overlays of a page (menus, tips, popovers, dialogs, sheets): one Escape closes the top one only (a
 * menu inside a dialog closes before the dialog), and a press outside the top light-dismiss overlay closes it (a modal
 * one is never closed from outside: the learner answers it). The listeners are installed once per document, in the
 * capture phase, so a component's own handlers never see an Escape the stack has used.
 *
 *   const close = openOverlay({ host, close: reason => …, lightDismiss: true });   // when it opens
 *   close();                                                                       // when it closed by itself
 */
export type CloseReason = 'escape' | 'outside';

export interface Overlay {
  /** the element whose composed subtree belongs to the overlay (a press inside it is not "outside") */
  readonly host: Element;
  /** other elements a press on is not "outside" either (the button that opened it) */
  readonly keep?: readonly Element[];
  /** closes on a press outside (menus, tips); false for a dialog */
  readonly lightDismiss: boolean;
  /** false: Escape does not close it (a dialog that must be answered) */
  readonly escape?: boolean;
  close(reason: CloseReason): void;
}

interface Stack {
  readonly items: Overlay[];
}
const STACKS = new WeakMap<Document, Stack>();

/** drops the overlays whose host left the page without closing (removed by other code): they cannot be closed any more */
function prune(s: Stack): void {
  for (let i = s.items.length - 1; i >= 0; i--) if (!s.items[i]?.host.isConnected) s.items.splice(i, 1);
}

/** Whether the keyboard belongs to an aria-modal dialog that is not on the stack: the event passes through one that is
    neither an overlay of the stack nor inside one, or (focus on the page itself) one was opened after the stack's top. */
function foreignModal(path: readonly EventTarget[], s: Stack, top: Overlay, doc: Document): boolean {
  const hosts = s.items.flatMap(o => [o.host, ...(o.keep ?? [])]);
  const ours = (el: Element): boolean => hosts.some(h => h === el || h.contains(el));
  const i = path.findIndex(t => t instanceof Element && t.getAttribute('aria-modal') === 'true');
  if (i >= 0) return !path.slice(i).some(t => hosts.includes(t as Element));
  if (path[0] !== doc.body && path[0] !== doc.documentElement && path[0] !== doc) return false;
  return [...doc.querySelectorAll('[aria-modal="true"]')].some(
    el => !ours(el) && (top.host.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  );
}

function stackOf(doc: Document): Stack {
  let s = STACKS.get(doc);
  if (s) {
    prune(s);
    return s;
  }
  const made: Stack = { items: [] };
  s = made;
  STACKS.set(doc, made);
  doc.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      prune(made);
      const top = made.items.at(-1);
      if (!top) return;
      // the keyboard is in a modal dialog that is not on this stack (an older screen's own dialog opened over ours, which
      // closes on Escape itself): that Escape is its own, not the stack's
      if (foreignModal(e.composedPath(), made, top, doc)) return;
      e.preventDefault(); // also stops a native <dialog> from closing on its own: the stack decides
      e.stopPropagation();
      if (top.escape !== false) top.close('escape');
    },
    true,
  );
  doc.addEventListener(
    'pointerdown',
    e => {
      prune(made);
      const path = e.composedPath();
      // from the top down: close every light-dismiss overlay the press is outside of, stop at the first it is inside of
      for (const o of [...made.items].reverse()) {
        const inside = path.includes(o.host) || (o.keep ?? []).some(k => path.includes(k));
        if (inside || !o.lightDismiss) return;
        o.close('outside');
      }
    },
    true,
  );
  return made;
}

/** Puts an overlay on top of the page's stack; → removes it (call it when it closed, whatever closed it). */
export function openOverlay(o: Overlay, doc: Document = o.host.ownerDocument): () => void {
  const s = stackOf(doc);
  s.items.push(o);
  return () => {
    const i = s.items.indexOf(o);
    if (i >= 0) s.items.splice(i, 1);
  };
}

/** How many overlays are open on the page (tests, and the frame: no auto-hiding of the top bar under an open one). */
export const openOverlays = (doc: Document = document): number => stackOf(doc).items.length;

/** The host of the top overlay of the page (the one Escape and the keyboard belong to), or null. */
export const topOverlay = (doc: Document = document): Element | null => stackOf(doc).items.at(-1)?.host ?? null;
