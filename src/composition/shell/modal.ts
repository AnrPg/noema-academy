/**
 * What makes an overlay of the older screens (`.noema-overlay > .noema-ovbox`, overlay() in core.ts) a modal dialog for
 * keyboard and screen-reader users: role="dialog" + aria-modal on the box, named by its first heading (the `<h1>` of
 * `.noema-ovhead`, or the one a Lit dialog renders later), focus moved into the box and kept there (Tab and Shift+Tab
 * wrap around), Escape closes it when it is closable (through the page's overlay stack, so a menu or tip open inside it
 * closes first), and focus goes back to the control that opened it when it closes.
 */
import { openOverlay } from '../../ui/core/overlays.ts';
import { deepActiveElement, uid } from '../../ui/core/focus.ts';

const FOCUSABLE =
  'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, audio[controls], video[controls], [contenteditable=""], [contenteditable="true"], [tabindex]';

/** the elements of `box` that Tab reaches, in order (shown, enabled, not taken out with tabindex="-1") */
export function tabbables(box: Element): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    e =>
      (e.tabIndex >= 0 || (e.localName === 'summary' && !e.hasAttribute('tabindex'))) && // a <summary> is reached (some DOMs say -1)
      !(e as HTMLButtonElement).disabled &&
      !e.closest('[inert]') &&
      e.getClientRects().length > 0 &&
      // inside a closed <details> only its <summary> is shown
      !e.closest('details:not([open]) > :not(summary)'),
  );
}

/** the open modal overlays of the page, the top one last (a menu or tip open in one does not take the keyboard from it) */
const MODALS: HTMLElement[] = [];
const topModal = (): HTMLElement | null => {
  for (let i = MODALS.length - 1; i >= 0; i--) if (!MODALS[i]?.isConnected) MODALS.splice(i, 1);
  return MODALS.at(-1) ?? null;
};

/** what had focus when each open modal overlay opened (a dialog opened from a dialog falls back to its opener's) */
const OPENERS = new WeakMap<Element, Element | null>();

/** where focus goes back to: the opener, else (it went away with the dialog it was in) the opener of that dialog … */
function backTo(opener: Element | null): HTMLElement | null {
  let at = opener;
  for (let i = 0; at && i < 20; i++) {
    if (at instanceof HTMLElement && at.isConnected && !at.closest('.noema-overlay.out')) return at;
    const ov = at.closest('.noema-overlay');
    at = ov ? (OPENERS.get(ov) ?? null) : null;
  }
  return null;
}

export interface Modal {
  /** call when the overlay closes (whatever closed it): leaves the stack, gives focus back */
  release(): void;
}

/**
 * Makes `overlay` (holding `box`) modal. `close` is the overlay's own close (Escape uses it when `closable`).
 */
export function makeModal(overlay: HTMLElement, box: HTMLElement, close: () => void, closable: boolean): Modal {
  const doc = overlay.ownerDocument,
    win = doc.defaultView;
  const opener = deepActiveElement(doc);
  OPENERS.set(overlay, opener);
  MODALS.push(overlay);
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.tabIndex = -1;

  /** the box is named by its first heading (Lit dialogs render theirs after the overlay is on the page) */
  const name = (): void => {
    const hd = box.querySelector('h1, h2');
    if (!hd) {
      box.removeAttribute('aria-labelledby');
      return;
    }
    if (!hd.id) hd.id = uid('ovh');
    if (box.getAttribute('aria-labelledby') !== hd.id) box.setAttribute('aria-labelledby', hd.id);
  };
  name();
  const watch = win ? new win.MutationObserver(name) : null;
  watch?.observe(box, { childList: true, subtree: true });

  const leave = openOverlay(
    {
      host: overlay,
      lightDismiss: false,
      escape: closable,
      close: () => {
        close();
      },
    },
    doc,
  );

  const onKey = (e: KeyboardEvent): void => {
    if (!overlay.isConnected) {
      // removed by other code without closing: nothing to keep focus in any more
      doc.removeEventListener('keydown', onKey, true);
      watch?.disconnect();
      return;
    }
    if (e.key !== 'Tab' || e.defaultPrevented || topModal() !== overlay) return;
    const list = tabbables(box);
    const at = deepActiveElement(doc);
    if (!list.length) {
      e.preventDefault();
      box.focus({ preventScroll: true });
      return;
    }
    const first = list[0] as HTMLElement,
      last = list[list.length - 1] as HTMLElement;
    const inside = !!at && box.contains(at);
    if (!inside || at === box || (e.shiftKey && at === first) || (!e.shiftKey && at === last)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };
  doc.addEventListener('keydown', onKey, true);

  // focus into the box once its content is drawn, unless the dialog put it somewhere inside already (autofocus)
  win?.setTimeout(() => {
    if (!overlay.isConnected) return;
    const at = deepActiveElement(doc);
    if (!at || !box.contains(at)) box.focus({ preventScroll: true });
  }, 0);

  let done = false;
  return {
    release(): void {
      if (done) return;
      done = true;
      const wasTop = topModal() === overlay;
      const i = MODALS.indexOf(overlay);
      if (i >= 0) MODALS.splice(i, 1);
      leave();
      watch?.disconnect();
      doc.removeEventListener('keydown', onKey, true);
      const at = deepActiveElement(doc);
      // only the top dialog gives focus back (one opened on top of it keeps it), and only from inside itself or nowhere
      if (!wasTop || (at && at !== doc.body && !overlay.contains(at))) return;
      const back = backTo(opener);
      if (back) {
        back.focus({ preventScroll: true });
        return;
      }
      // nothing left of where it came from: the dialog under this one, if any, takes focus
      topModal()?.querySelector<HTMLElement>('.noema-ovbox')?.focus({ preventScroll: true });
    },
  };
}
