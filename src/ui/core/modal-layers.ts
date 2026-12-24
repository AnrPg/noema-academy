/**
 * The page's modal layers (a dialog of the older screens, the file viewer, the "in use on another device" cover): while
 * one is the top layer, the rest of the page is `inert` — the browser itself keeps Tab, clicks and screen readers inside
 * it, across shadow roots (a kit button inside the dialog is reached like any other control), as a native modal <dialog>
 * does. Only what is on the page when the top layer changes is made inert: what opens later on top of it (the kit's
 * <noema-dialog> in the top layer, a toast) stays usable, and a modal layer opened later takes over.
 *
 *   const release = holdModal(overlay);   // when it opens (after it is on the page)
 *   release();                            // when it closes, whatever closed it
 *
 * A cover (holdModal(host, { everything: true })) stays on top of the dialogs opened while it is shown.
 * A layer removed by other code without its release (a page clearing every overlay) lets go of the page by itself.
 */

/** never made inert: the live regions and toasts must still be heard and pressed while a dialog is open */
const KEEP = '.toasts, noema-toaster, [aria-live], [role="alert"], [role="status"]';

interface Layer {
  readonly host: Element;
  /** a cover: the toasts and live regions are inert too, and it stays the top layer while it is shown (a dialog opened
   * meanwhile waits under it, as the cover is drawn above every dialog) — "in use on another device" */
  readonly everything: boolean;
}
interface Layers {
  readonly hosts: Layer[];
  /** the elements this stack made inert (others' inert elements are left alone) */
  readonly mine: Set<Element>;
  watch: MutationObserver | null;
}
const PAGES = new WeakMap<Document, Layers>();

function layersOf(doc: Document): Layers {
  let l = PAGES.get(doc);
  if (!l) {
    l = { hosts: [], mine: new Set(), watch: null };
    PAGES.set(doc, l);
  }
  return l;
}

/** makes everything but the top layer (and the elements it sits in) inert; undoes what it did for the layer before */
/** the layer on top: the last cover, else the last layer (the ones whose host left the page are dropped first) */
function topLayer(l: Layers): Layer | undefined {
  for (let i = l.hosts.length - 1; i >= 0; i--) if (!l.hosts[i]?.host.isConnected) l.hosts.splice(i, 1);
  return l.hosts.findLast(x => x.everything) ?? l.hosts.at(-1);
}

function apply(doc: Document, l: Layers): void {
  for (const e of l.mine) e.removeAttribute('inert');
  l.mine.clear();
  const layer = topLayer(l);
  if (!layer) {
    l.watch?.disconnect();
    l.watch = null;
    return;
  }
  for (let at: Element = layer.host; at.parentElement && at !== doc.body; at = at.parentElement)
    for (const sib of at.parentElement.children)
      if (sib !== at && !sib.hasAttribute('inert') && (layer.everything || !sib.matches(KEEP))) {
        sib.setAttribute('inert', '');
        l.mine.add(sib);
      }
  const MO = doc.defaultView?.MutationObserver;
  if (!l.watch && MO) {
    const w = new MO(() => {
      if (l.hosts.some(h => !h.host.isConnected)) apply(doc, l);
    });
    w.observe(doc.body, { childList: true });
    l.watch = w;
  }
}

/** Makes `host` the page's top modal layer → its release (call it when it closes; calling it again does nothing). */
export function holdModal(
  host: Element,
  { everything = false }: { everything?: boolean } = {},
  doc: Document = host.ownerDocument,
): () => void {
  const l = layersOf(doc),
    layer: Layer = { host, everything };
  l.hosts.push(layer);
  apply(doc, l);
  return () => {
    const i = l.hosts.indexOf(layer);
    if (i < 0) return;
    l.hosts.splice(i, 1);
    apply(doc, l);
  };
}

/** The top modal layer of the page (its host), or null. */
export function topModal(doc: Document = document): Element | null {
  const l = PAGES.get(doc);
  return (l && topLayer(l)?.host) ?? null;
}

/** Whether `node` is `root` or inside it, across shadow roots (a kit control inside a dialog is inside the dialog). */
export function composedContains(root: Node, node: Node | null): boolean {
  for (let at: Node | null = node; at;) {
    if (at === root) return true;
    const up: Node | null = at.parentNode;
    at = up instanceof ShadowRoot ? up.host : up;
  }
  return false;
}
