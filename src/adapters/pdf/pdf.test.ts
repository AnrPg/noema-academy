import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { A4, type PrintDocument } from '../../contracts/print.ts';
import { pdfBytes, readTrueType } from './pdf.ts';

const doc: PrintDocument = {
  title: 'Αναλυτική βαθμολογία',
  author: 'Westbay University',
  language: 'el',
  width: A4.width,
  height: A4.height,
  pages: [
    [
      { kind: 'text', x: 50, y: 780, size: 16, text: 'Westbay University', bold: true },
      { kind: 'text', x: 50, y: 760, size: 10, text: 'Άννα Παπαδοπούλου · Анна · Café – 8.5' },
      { kind: 'rule', x1: 50, y1: 750, x2: 545, y2: 750, width: 0.6 },
    ],
    [{ kind: 'text', x: 50, y: 780, size: 10, text: 'page 2' }],
  ],
  meta: { NoemaSignature: 'EdDSA.k1.abc' },
};
const text = (b: Uint8Array): string => Buffer.from(b).toString('latin1');

/** every object the cross-reference table names starts where it says */
function checkXref(b: Uint8Array): number {
  const s = text(b);
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)?.[1]);
  const table = s.slice(start);
  const rows = [...table.matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]));
  rows.forEach((off, i) => {
    assert.ok(s.startsWith(`${String(i + 1)} 0 obj\n`, off), `object ${String(i + 1)} at ${String(off)}`);
  });
  return rows.length;
}

test('the standard fonts: a valid file, the same bytes every time, Western text in WinAnsi', () => {
  const a = pdfBytes(doc);
  assert.ok(text(a).startsWith('%PDF-1.7\n'));
  assert.deepEqual(a, pdfBytes(doc));
  assert.equal(checkXref(a), 9);
  assert.match(text(a), /\/Helvetica-Bold \/Encoding \/WinAnsiEncoding/);
  assert.match(text(a), /\/NoemaSignature <FEFF/);
});

const FONT = '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf';
test(
  'a TrueType font embedded: Greek and Cyrillic as glyphs with a ToUnicode map',
  { skip: !existsSync(FONT) && 'no Liberation Sans here' },
  () => {
    const font = readTrueType(new Uint8Array(readFileSync(FONT)));
    assert.ok(font.glyph('Ά'.codePointAt(0) ?? 0) > 0 && font.glyph('Я'.codePointAt(0) ?? 0) > 0);
    const a = pdfBytes(doc, { font });
    assert.deepEqual(a, pdfBytes(doc, { font }));
    checkXref(a);
    const s = text(a);
    assert.match(s, /\/Subtype \/CIDFontType2/);
    assert.match(s, /\/Encoding \/Identity-H/);
    // the ToUnicode map takes the glyph of Ά back to U+0386
    const streams = [...s.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map(m => {
      try {
        return Buffer.from(inflateSync(Buffer.from(m[1] ?? '', 'latin1'))).toString('latin1');
      } catch {
        return '';
      }
    });
    const gid = font.glyph(0x386).toString(16).toUpperCase().padStart(4, '0');
    assert.ok(streams.some(x => x.includes(`<${gid}> <0386>`)));
    assert.ok(streams.some(x => x.includes(`<${gid}`) && x.includes(' Tj ET')));
  },
);
