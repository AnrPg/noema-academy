/**
 * DocumentPrinter (plan U1-GRAD, docs/adr/099): writes a document laid out for print (src/contracts/print.ts) as PDF.
 * The same document always gives the same bytes (no clock, no random identifier inside).
 */
import type { PrintDocument } from '../contracts/print.ts';

export interface DocumentPrinter {
  print(doc: PrintDocument): Promise<Uint8Array>;
}
