/** DnsTxt from a fixed table (tests, and a server without network): name → its TXT records. */
import type { DnsTxt } from '../../ports/dns.ts';

export function fixedDns(
  records: Map<string, readonly string[]> = new Map(),
): DnsTxt & { readonly records: Map<string, readonly string[]> } {
  return {
    records,
    txt: name => Promise.resolve(records.get(name.toLowerCase()) ?? []),
  };
}
