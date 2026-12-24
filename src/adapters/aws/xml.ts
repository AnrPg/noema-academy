/**
 * A small XML reader for AWS's answers (S3 and IAM speak XML): elements, text, CDATA and the five entities and character
 * references. No DTD, no external entity, no processing of anything but elements (so nothing in an answer can reach out).
 * Attributes are read and kept; a namespace prefix is dropped from names.
 */

export interface XmlEl {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: XmlEl[];
  text: string;
}

const MAX = 4 * 1024 * 1024;
const ENT: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string): string =>
  s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-z]{2,4});/g, (m, e: string) => {
    if (e.startsWith('#x')) return String.fromCodePoint(Number.parseInt(e.slice(2), 16));
    if (e.startsWith('#')) return String.fromCodePoint(Number.parseInt(e.slice(1), 10));
    return ENT[e] ?? m;
  });
const local = (n: string): string => n.slice(n.indexOf(':') + 1);

/** parseXml(text) → the root element, or null when the text is not well-formed XML this reader understands */
export function parseXml(src: string): XmlEl | null {
  if (src.length > MAX) return null;
  const root: XmlEl = { name: '#document', attrs: {}, children: [], text: '' };
  const stack: XmlEl[] = [root];
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    const top = stack[stack.length - 1] ?? root;
    if (lt < 0) {
      if (src.slice(i).trim()) return null;
      break;
    }
    if (lt > i) top.text += unescape(src.slice(i, lt));
    if (src.startsWith('<?', lt)) {
      const e = src.indexOf('?>', lt);
      if (e < 0) return null;
      i = e + 2;
    } else if (src.startsWith('<!--', lt)) {
      const e = src.indexOf('-->', lt);
      if (e < 0) return null;
      i = e + 3;
    } else if (src.startsWith('<![CDATA[', lt)) {
      const e = src.indexOf(']]>', lt);
      if (e < 0) return null;
      top.text += src.slice(lt + 9, e);
      i = e + 3;
    } else if (src.startsWith('<!', lt))
      return null; // a DTD: refused
    else if (src.startsWith('</', lt)) {
      const e = src.indexOf('>', lt);
      if (e < 0) return null;
      const name = local(src.slice(lt + 2, e).trim());
      const open = stack.pop();
      if (!open || open.name !== name || stack.length === 0) return null;
      i = e + 1;
    } else {
      const e = src.indexOf('>', lt);
      if (e < 0) return null;
      let body = src.slice(lt + 1, e);
      const selfClosing = body.endsWith('/');
      if (selfClosing) body = body.slice(0, -1);
      const m = /^([A-Za-z_][\w.:-]*)([\s\S]*)$/.exec(body.trim());
      if (!m) return null;
      const attrs: Record<string, string> = {};
      for (const a of (m[2] ?? '').matchAll(/([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g))
        attrs[a[1] ?? ''] = unescape(a[3] ?? a[4] ?? '');
      const el: XmlEl = { name: local(m[1] ?? ''), attrs, children: [], text: '' };
      top.children.push(el);
      if (!selfClosing) stack.push(el);
      i = e + 1;
    }
  }
  if (stack.length !== 1 || root.children.length !== 1) return null;
  return root.children[0] ?? null;
}

/** the first child of that name */
export const child = (el: XmlEl | null | undefined, name: string): XmlEl | null => el?.children.find(c => c.name === name) ?? null;
/** every child of that name */
export const kids = (el: XmlEl | null | undefined, name: string): XmlEl[] => el?.children.filter(c => c.name === name) ?? [];
/** the trimmed text of the first child of that name, or null */
export const textOf = (el: XmlEl | null | undefined, name: string): string | null => {
  const c = child(el, name);
  return c ? c.text.trim() : null;
};
/** follow a path of child names */
export const at = (el: XmlEl | null | undefined, ...names: string[]): XmlEl | null =>
  names.reduce<XmlEl | null>((e, n) => child(e, n), el ?? null);
