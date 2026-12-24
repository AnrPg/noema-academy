/**
 * What makes an overlay of the older screens (`.noema-overlay > .noema-ovbox`, overlay() in core.ts) a modal dialog for
 * keyboard and screen-reader users: role="dialog" + aria-modal on the box, named by its first heading (the `<h1>` of
 * `.noema-ovhead`, or the one a Lit dialog renders later; an element with `data-dialog-name` names it instead), focus
 * moved into the box, the rest of the page inert while it is the top modal layer (ui/core/modal-layers.ts: the browser
 * keeps Tab inside, kit controls in shadow roots included, and a viewer or kit dialog opened on top of it takes over),
 * Escape closes it when it is closable (through the page's overlay stack, so a menu or tip open inside it closes first),
 * and focus goes back to the control that opened it when it closes.
 */
import { openOverlay } from '../../ui/core/overlays.ts';
import { deepActiveElement, uid } from '../../ui/core/focus.ts';
import { composedContains, holdModal, topModal } from '../../ui/core/modal-layers.ts';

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
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.tabIndex = -1;

  /** named by its `data-dialog-name` (what the dialog is, when its heading says something else), else its first heading */
  const name = (): void => {
    const named = box.querySelector('[data-dialog-name]')?.getAttribute('data-dialog-name');
    if (named) {
      box.removeAttribute('aria-labelledby');
      if (box.getAttribute('aria-label') !== named) box.setAttribute('aria-label', named);
      return;
    }
    box.removeAttribute('aria-label');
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
  watch?.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-dialog-name'] });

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
  const letGo = holdModal(overlay, {}, doc); // the rest of the page inert while this is the top layer

  // focus into the box once its content is drawn, unless the dialog put it somewhere inside already (autofocus, also a
  // field inside a shadow root)
  win?.setTimeout(() => {
    if (!overlay.isConnected || topModal(doc) !== overlay) return;
    if (!composedContains(box, deepActiveElement(doc))) box.focus({ preventScroll: true });
  }, 0);

  let done = false;
  return {
    release(): void {
      if (done) return;
      done = true;
      const wasTop = topModal(doc) === overlay;
      letGo();
      leave();
      watch?.disconnect();
      const at = deepActiveElement(doc);
      // only the top dialog gives focus back (one opened on top of it keeps it), and only from inside itself or nowhere
      if (!wasTop || (at && at !== doc.body && !composedContains(overlay, at))) return;
      const back = backTo(opener);
      if (back) {
        back.focus({ preventScroll: true });
        return;
      }
      // nothing left of where it came from: the dialog under this one, if any, takes focus
      const under = topModal(doc);
      (under?.querySelector<HTMLElement>('.noema-ovbox') ?? (under instanceof HTMLElement ? under : null))?.focus({ preventScroll: true });
    },
  };
}
