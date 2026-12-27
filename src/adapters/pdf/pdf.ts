/**
 * A DocumentPrinter writing PDF 1.7 (ISO 32000-1) with no dependency (plan U1-GRAD, docs/adr/102): text runs, rules and filled
 * boxes at fixed places, every stream deflated (node:zlib), no clock and no random identifier, so the same document always gives
 * the same bytes.
 *
 *  · With a TrueType font (NOEMA_PDF_FONT: a .ttf file, such as Liberation Sans or Noto Sans), the font is embedded whole
 *    as a CIDFontType2 with Identity-H, the text written as glyph ids from the font's cmap and a ToUnicode map, so any
 *    script the font has (Greek, Cyrillic, Latin) prints and is copied as text. Bold is the font stroked a little.
 *  · Without one, the standard Helvetica and Helvetica-Bold with WinAnsiEncoding: Western European text only; a character
 *    outside it prints as "?" (the composition warns once at start).
 */
import { deflateSync } from 'node:zlib';
import type { PrintDocument, PrintItem } from '../../contracts/print.ts';
import type { DocumentPrinter } from '../../ports/printer.ts';

/* ── TrueType: what embedding needs ───────────────────────────────────────────────────────────────────────────────── */

export interface TrueType {
  readonly bytes: Uint8Array;
  readonly unitsPerEm: number;
  readonly bbox: readonly [number, number, number, number];
  readonly ascent: number;
  readonly descent: number;
  readonly capHeight: number;
  readonly italicAngle: number;
  /** glyph id of a code point (0: none) */
  readonly glyph: (cp: number) => number;
  /** advance width of a glyph, in font units */
  readonly advance: (gid: number) => number;
}

/** Read the tables of a TrueType font that embedding needs; throws when it is not one. */
export function readTrueType(bytes: Uint8Array): TrueType {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sfnt = v.getUint32(0);
  if (sfnt !== 0x00010000 && sfnt !== 0x74727565) throw new Error('not a TrueType font');
  const tables = new Map<string, { off: number; len: number }>();
  const count = v.getUint16(4);
  for (let i = 0; i < count; i++) {
    const r = 12 + i * 16;
    const tag = String.fromCharCode(v.getUint8(r), v.getUint8(r + 1), v.getUint8(r + 2), v.getUint8(r + 3));
    tables.set(tag, { off: v.getUint32(r + 8), len: v.getUint32(r + 12) });
  }
  const t = (tag: string): number => {
    const x = tables.get(tag);
    if (!x) throw new Error(`the font has no ${tag} table`);
    return x.off;
  };
  const head = t('head');
  const unitsPerEm = v.getUint16(head + 18);
  const bbox = [v.getInt16(head + 36), v.getInt16(head + 38), v.getInt16(head + 40), v.getInt16(head + 42)] as const;
  const hhea = t('hhea');
  const ascent = v.getInt16(hhea + 4);
  const descent = v.getInt16(hhea + 6);
  const numH = v.getUint16(hhea + 34);
  const hmtx = t('hmtx');
  const advance = (gid: number): number => v.getUint16(hmtx + Math.min(gid, numH - 1) * 4);
  const os2 = tables.get('OS/2');
  const capHeight = os2 && v.getUint16(os2.off) >= 2 && os2.len >= 90 ? v.getInt16(os2.off + 88) : ascent;
  const post = tables.get('post');
  const italicAngle = post ? v.getInt32(post.off + 4) / 65536 : 0;
  // cmap: Windows Unicode full (3,10) format 12, else BMP (3,1) or Unicode (0,x) format 4
  const cmap = t('cmap');
  let f12 = -1;
  let f4 = -1;
  for (let i = 0; i < v.getUint16(cmap + 2); i++) {
    const r = cmap + 4 + i * 8;
    const pid = v.getUint16(r);
    const eid = v.getUint16(r + 2);
    const sub = cmap + v.getUint32(r + 4);
    const format = v.getUint16(sub);
    if (format === 12 && (pid === 3 || pid === 0)) f12 = sub;
    if (format === 4 && ((pid === 3 && eid === 1) || pid === 0)) f4 = sub;
  }
  let glyph: (cp: number) => number;
  if (f12 >= 0) {
    const groups = v.getUint32(f12 + 12);
    glyph = cp => {
      for (let i = 0; i < groups; i++) {
        const g = f12 + 16 + i * 12;
        const start = v.getUint32(g);
        if (cp >= start && cp <= v.getUint32(g + 4)) return v.getUint32(g + 8) + (cp - start);
      }
      return 0;
    };
  } else if (f4 >= 0) {
    const segX2 = v.getUint16(f4 + 6);
    const ends = f4 + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    glyph = cp => {
      if (cp > 0xffff) return 0;
      for (let i = 0; i < segX2; i += 2) {
        if (cp > v.getUint16(ends + i)) continue;
        const start = v.getUint16(starts + i);
        if (cp < start) return 0;
        const delta = v.getUint16(deltas + i);
        const ro = v.getUint16(ranges + i);
        if (ro === 0) return (cp + delta) & 0xffff;
        const at = ranges + i + ro + (cp - start) * 2;
        const g = v.getUint16(at);
        return g === 0 ? 0 : (g + delta) & 0xffff;
      }
      return 0;
    };
  } else throw new Error('the font has no Unicode cmap');
  return { bytes, unitsPerEm, bbox, ascent, descent, capHeight, italicAngle, glyph, advance };
}

/* ── writing ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

const num = (n: number): string => {
  const s = (Math.round(n * 100) / 100).toFixed(2);
  return s.replace(/\.?0+$/, '') || '0';
};
const hex = (bytes: readonly number[]): string =>
  bytes
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
/** a text string of the information dictionary: UTF-16BE with its byte order mark, as hex */
const textString = (s: string): string => {
  const out = [0xfe, 0xff];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out.push(c >> 8, c & 0xff);
  }
  return `<${hex(out)}>`;
};
const pdfName = (s: string): string => s.replace(/[^A-Za-z0-9]/g, '');

/** cp1252's characters above 0x7f that are not Latin-1 */
const CP1252: Readonly<Record<number, number>> = {
  0x20ac: 0x80,
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84,
  0x2026: 0x85,
  0x2020: 0x86,
  0x2021: 0x87,
  0x02c6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c,
  0x017d: 0x8e,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95,
  0x2013: 0x96,
  0x2014: 0x97,
  0x02dc: 0x98,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c,
  0x017e: 0x9e,
  0x0178: 0x9f,
};
const winAnsi = (s: string): number[] => {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 63;
    out.push((c >= 0x20 && c < 0x7f) || (c >= 0xa0 && c <= 0xff) ? c : (CP1252[c] ?? 63));
  }
  return out;
};

export interface PdfOptions {
  /** a TrueType font to embed (null: the standard Helvetica, Western European text only) */
  readonly font?: TrueType | null;
}

export function pdfBytes(doc: PrintDocument, o: PdfOptions = {}): Uint8Array {
  const font = o.font ?? null;
  const objects: (string | { dict: string; data: Uint8Array })[] = [];
  const add = (x: string | { dict: string; data: Uint8Array }): number => {
    objects.push(x);
    return objects.length;
  };
  const stream = (dict: string, raw: Uint8Array): { dict: string; data: Uint8Array } => {
    const data = new Uint8Array(deflateSync(raw, { level: 9 }));
    return { dict: `<< ${dict}${dict ? ' ' : ''}/Filter /FlateDecode /Length ${String(data.length)} >>`, data };
  };
  const catalog = add('');
  const pagesObj = add('');
  // the text: glyph ids of the font, or WinAnsi bytes
  const used = new Map<number, number>(); // gid → code point
  const encode = (s: string): string => {
    if (!font) return `<${hex(winAnsi(s))}>`;
    const out: number[] = [];
    for (const ch of s) {
      const cp = ch.codePointAt(0) ?? 63;
      const gid = font.glyph(cp);
      if (!used.has(gid)) used.set(gid, cp);
      out.push(gid >> 8, gid & 0xff);
    }
    return `<${hex(out)}>`;
  };
  const content = (items: readonly PrintItem[]): string => {
    const ops: string[] = [];
    for (const it of items) {
      if (it.kind === 'rule') {
        ops.push(`${num(it.width)} w ${num(it.x1)} ${num(it.y1)} m ${num(it.x2)} ${num(it.y2)} l S`);
        continue;
      }
      if (it.kind === 'box') {
        ops.push(`${num(it.x)} ${num(it.y)} ${num(it.w)} ${num(it.h)} re f`);
        continue;
      }
      const f = font ? '/F1' : it.bold ? '/F2' : '/F1';
      const mode = font && it.bold ? ` 2 Tr ${num(it.size / 30)} w` : ' 0 Tr';
      ops.push(`BT ${f} ${num(it.size)} Tf${mode} ${num(it.x)} ${num(it.y)} Td ${encode(it.text)} Tj ET`);
    }
    return ops.join('\n');
  };
  const pageIds: number[] = [];
  const contents = doc.pages.map(p => content(p));
  // fonts (after the text is encoded: the widths and ToUnicode of the glyphs used)
  let fonts: string;
  if (font) {
    const scale = 1000 / font.unitsPerEm;
    const gids = [...used.keys()].sort((a, b) => a - b);
    const w = gids.map(g => `${String(g)} [${num(font.advance(g) * scale)}]`).join(' ');
    const file = add(stream(`/Length1 ${String(font.bytes.length)}`, font.bytes));
    const descriptor = add(
      `<< /Type /FontDescriptor /FontName /NoemaEmbedded /Flags 32 /FontBBox [${font.bbox.map(b => num(b * scale)).join(' ')}] /ItalicAngle ${num(font.italicAngle)} /Ascent ${num(font.ascent * scale)} /Descent ${num(font.descent * scale)} /CapHeight ${num(font.capHeight * scale)} /StemV 80 /FontFile2 ${String(file)} 0 R >>`,
    );
    const cid = add(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NoemaEmbedded /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${String(descriptor)} 0 R /DW 1000 /W [${w}] /CIDToGIDMap /Identity >>`,
    );
    const lines: string[] = [];
    for (let i = 0; i < gids.length; i += 100) {
      const part = gids.slice(i, i + 100);
      lines.push(`${String(part.length)} beginbfchar`);
      for (const g of part) {
        const cp = used.get(g) ?? 63;
        const u = String.fromCodePoint(cp);
        const units: number[] = [];
        for (let j = 0; j < u.length; j++) units.push(u.charCodeAt(j) >> 8, u.charCodeAt(j) & 0xff);
        lines.push(`<${hex([g >> 8, g & 0xff])}> <${hex(units)}>`);
      }
      lines.push('endbfchar');
    }
    const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${lines.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
    const toUnicode = add(stream('', new TextEncoder().encode(cmap)));
    const type0 = add(
      `<< /Type /Font /Subtype /Type0 /BaseFont /NoemaEmbedded /Encoding /Identity-H /DescendantFonts [${String(cid)} 0 R] /ToUnicode ${String(toUnicode)} 0 R >>`,
    );
    fonts = `<< /F1 ${String(type0)} 0 R >>`;
  } else {
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    fonts = `<< /F1 ${String(f1)} 0 R /F2 ${String(f2)} 0 R >>`;
  }
  for (const c of contents) {
    const s = add(stream('', new TextEncoder().encode(c)));
    pageIds.push(
      add(
        `<< /Type /Page /Parent ${String(pagesObj)} 0 R /MediaBox [0 0 ${num(doc.width)} ${num(doc.height)}] /Resources << /Font ${fonts} >> /Contents ${String(s)} 0 R >>`,
      ),
    );
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${String(pagesObj)} 0 R /Lang ${textString(doc.language)} >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map(i => `${String(i)} 0 R`).join(' ')}] /Count ${String(pageIds.length)} >>`;
  const meta = Object.keys(doc.meta)
    .sort()
    .map(k => `/${pdfName(k)} ${textString(doc.meta[k] ?? '')}`)
    .join(' ');
  const info = add(
    `<< /Title ${textString(doc.title)} /Author ${textString(doc.author)} /Producer ${textString('Noema Academy')} ${meta} >>`,
  );

  // the file: header, objects, cross-reference table, trailer
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let length = 0;
  const push = (b: Uint8Array): void => {
    chunks.push(b);
    length += b.length;
  };
  push(enc.encode('%PDF-1.7\n'));
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(length);
    if (typeof o === 'string') push(enc.encode(`${String(i + 1)} 0 obj\n${o}\nendobj\n`));
    else {
      push(enc.encode(`${String(i + 1)} 0 obj\n${o.dict}\nstream\n`));
      push(o.data);
      push(enc.encode('\nendstream\nendobj\n'));
    }
  });
  const xref = length;
  const rows = offsets.map(off => `${String(off).padStart(10, '0')} 00000 n \n`).join('');
  push(
    enc.encode(
      `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${String(objects.length + 1)} /Root ${String(catalog)} 0 R /Info ${String(info)} 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`,
    ),
  );
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** The DocumentPrinter (a font read once; none: Helvetica). */
export function pdfPrinter(o: PdfOptions = {}): DocumentPrinter {
  return { print: doc => Promise.resolve(pdfBytes(doc, o)) };
}
