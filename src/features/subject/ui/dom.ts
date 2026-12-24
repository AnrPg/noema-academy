/**
 * The element builder the older screens of the open subject draw with (engine/src: `h`, `$`, `$$`): `h(tag, attrs, ...kids)`
 * builds an element — `class`, `html` (markup the caller made safe: fmt), `style` as an object, `on<event>` listeners, any
 * other attribute (true: present) — with its children (one level of lists flattened; null and false skipped; anything else
 * as text). The typed screens use src/features/study/ui/dom.ts.
 */

export type Kid = Node | string | number | boolean | null | undefined;
export type Attrs = Readonly<Record<string, unknown>> | null | undefined;

export function h(tag: string, attrs?: Attrs, ...kids: readonly (Kid | readonly Kid[])[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v as string;
    else if (k === 'html') el.innerHTML = v as string;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else el.setAttribute(k, v === true ? '' : (v as string));
  }
  for (const kid of kids.flat())
    if (kid != null && kid !== false) el.append(typeof kid === 'object' ? kid : document.createTextNode(String(kid)));
  return el;
}

export const $ = (selector: string, root: ParentNode = document): Element | null => root.querySelector(selector);
export const $$ = (selector: string, root: ParentNode = document): Element[] => [...root.querySelectorAll(selector)];
