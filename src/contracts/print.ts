/**
 * A document laid out for print (plan U1-GRAD, docs/adr/102): pages of text runs, rules and filled boxes at fixed places, in PDF
 * points from the page's lower left corner. A domain lays it out; a DocumentPrinter (src/ports/printer.ts) writes it
 * as PDF. The same document always prints the same bytes.
 */
export interface PrintText {
  readonly kind: 'text';
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly text: string;
  readonly bold?: boolean;
}
export interface PrintRule {
  readonly kind: 'rule';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly width: number;
}
/** a filled rectangle (a QR code's dark modules, C1-CRED) */
export interface PrintBox {
  readonly kind: 'box';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
export type PrintItem = PrintText | PrintRule | PrintBox;

export interface PrintDocument {
  /** the document's title and author in its metadata */
  readonly title: string;
  readonly author: string;
  /** the language of its text (BCP 47) */
  readonly language: string;
  /** page size in points (A4: 595.28 × 841.89) */
  readonly width: number;
  readonly height: number;
  readonly pages: readonly (readonly PrintItem[])[];
  /** more metadata kept in the PDF's information dictionary (keys: letters only) */
  readonly meta: Readonly<Record<string, string>>;
}

export const A4 = Object.freeze({ width: 595.28, height: 841.89 });
