/**
 * The certificate as it prints (plan C1-CRED, docs/adr/104): one A4 page, the institution, the title, the holder, what
 * they achieved (ECTS, EQF level, the outcomes), the dates, the signature's key and value, the code, and a QR code that
 * opens the public check page (NOEMA_SITE_URL/#/check/<code>). Pure: the same credential always gives the same document,
 * so the PDF is the same bytes every time it is printed.
 */
import { A4, type PrintDocument, type PrintItem } from '../../../../contracts/print.ts';
import type { Achievement, CertificateWord, CredentialKind } from '../../../../contracts/credentials.ts';
import { qrEncode } from './qr.ts';

export interface CertificateFacts {
  readonly id: string;
  readonly kind: CredentialKind;
  readonly institution: string;
  readonly holderName: string;
  readonly achievement: Achievement;
  readonly language: string;
  /** YYYY-MM-DD in the institution's time */
  readonly issuedOn: string;
  readonly validUntil: string | null;
  readonly words: Readonly<Record<CertificateWord, string>>;
  /** the key and the signature (base64url) of the credential's VC-JWT, printed for a reader without the app */
  readonly kid: string;
  readonly signature: string;
  readonly checkUrl: string;
  /** a preview: marked as such, no signature */
  readonly preview: boolean;
}

const MARGIN = 60;
const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** a text wrapped into lines of at most n characters, by words */
function wrap(s: string, n: number, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const w of s.split(/\s+/).filter(Boolean)) {
    if ((line ? `${line} ${w}` : w).length > n) {
      if (line) lines.push(line);
      line = w.length > n ? cut(w, n) : w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  return lines.length > max ? [...lines.slice(0, max - 1), cut(lines.slice(max - 1).join(' '), n)] : lines;
}
const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function certificateDocument(c: CertificateFacts): PrintDocument {
  const w = c.words;
  const page: PrintItem[] = [];
  let y = A4.height - 80;
  const text = (x: number, size: number, t: string, bold = false): void => {
    page.push({ kind: 'text', x, y, size, text: t, ...(bold ? { bold: true } : {}) });
  };
  if (c.preview) {
    text(MARGIN, 12, w.preview, true);
    y -= 26;
  }
  text(MARGIN, 18, cut(c.institution, 50), true);
  y -= 40;
  text(MARGIN, 26, cut(c.kind === 'micro' ? w.title_micro : w.title, 34), true);
  y -= 44;
  text(MARGIN, 11, w.awarded_to);
  y -= 26;
  text(MARGIN, 22, cut(c.holderName, 40), true);
  y -= 34;
  text(MARGIN, 11, w.for);
  y -= 22;
  for (const l of wrap(c.achievement.name, 48, 2)) {
    text(MARGIN, 16, l, true);
    y -= 20;
  }
  y -= 4;
  for (const l of wrap(c.achievement.description, 95, 4)) {
    text(MARGIN, 9, l);
    y -= 12;
  }
  const facts: string[] = [];
  if (c.achievement.ects !== null) facts.push(`${w.ects}: ${fmt(c.achievement.ects)}`);
  if (c.achievement.eqfLevel !== null) facts.push(`${w.level}: ${String(c.achievement.eqfLevel)}`);
  if (facts.length) {
    y -= 6;
    text(MARGIN, 10, facts.join(' · '));
    y -= 14;
  }
  if (c.achievement.outcomes.length) {
    y -= 8;
    text(MARGIN, 10, w.outcomes, true);
    y -= 14;
    for (const o of c.achievement.outcomes.slice(0, 12)) {
      text(MARGIN + 8, 9, `• ${cut(`${o.code ? `${o.code} ` : ''}${o.text}`, 92)}`);
      y -= 12;
    }
    if (c.achievement.outcomes.length > 12) {
      text(MARGIN + 8, 9, `… +${String(c.achievement.outcomes.length - 12)}`);
      y -= 12;
    }
  }
  // the dates, the code, the signature; the QR code in the lower right corner
  y = 230;
  text(MARGIN, 10, `${w.issued}: ${c.issuedOn}`);
  if (c.validUntil) {
    y -= 14;
    text(MARGIN, 10, `${w.valid_until}: ${c.validUntil}`);
  }
  y -= 20;
  text(MARGIN, 10, `${w.code}: ${c.id}`, true);
  if (!c.preview) {
    y -= 18;
    text(MARGIN, 8, `${w.signed}: Ed25519 · ${cut(c.kid, 60)}`);
    for (let i = 0; i < c.signature.length; i += 64) {
      y -= 10;
      text(MARGIN, 7, c.signature.slice(i, i + 64));
    }
  }
  y = 60;
  text(MARGIN, 8, `${w.check}: ${cut(c.checkUrl, 90)}`);
  const qr = qrEncode(c.checkUrl, 'M');
  if (qr) {
    const side = 120;
    const cell = side / (qr.size + 8);
    const x0 = A4.width - MARGIN - side;
    const y0 = 60;
    qr.modules.forEach((row, r) => {
      row.forEach((dark, col) => {
        if (dark) page.push({ kind: 'box', x: x0 + (col + 4) * cell, y: y0 + side - (r + 5) * cell, w: cell, h: cell });
      });
    });
  }
  return {
    title: `${c.kind === 'micro' ? w.title_micro : w.title} · ${c.achievement.name}`,
    author: c.institution,
    language: c.language,
    width: A4.width,
    height: A4.height,
    pages: [page],
    meta: { NoemaCredential: c.id, ...(c.preview ? { NoemaPreview: 'true' } : { NoemaKey: c.kid }) },
  };
}

/** the longest hex string a credential's code can be in a PDF: (2 + 67 × 2) bytes */
const MAX_CODE_HEX = (2 + 67 * 2) * 2;

/** The credential's code read from a certificate's PDF (its information dictionary), or null. */
export function credentialIdInPdf(pdf: Uint8Array): string | null {
  const text = new TextDecoder('latin1').decode(pdf);
  const m = /\/NoemaCredential\s*(?:\((cr_[A-Za-z0-9_-]{16,64})\)|<([0-9A-Fa-f\s]+)>)/.exec(text);
  if (!m) return null;
  if (m[1]) return m[1];
  const hex = (m[2] ?? '').replace(/\s+/g, '');
  // a code is at most 67 characters: as UTF-16BE with its byte-order mark, 272 hex digits; a longer string is not one
  // (and is never decoded: phase-5 review S1-17)
  if (hex.length > MAX_CODE_HEX || hex.length % 2) return null;
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], h => Number.parseInt(h, 16));
  // a text string written as UTF-16BE with its byte-order mark
  const s =
    bytes[0] === 0xfe && bytes[1] === 0xff
      ? new TextDecoder('utf-16be').decode(bytes.subarray(2))
      : new TextDecoder('latin1').decode(bytes);
  return /^cr_[A-Za-z0-9_-]{16,64}$/.test(s) ? s : null;
}
