/**
 * DnsTxt port (plan S1-HIER, docs/adr/076): the TXT records of a DNS name, for verifying a tenant's own domain
 * (platform.verify_domain looks for `_noema-verify.<domain>` saying `noema-verify=<token>`). Node: src/adapters/dns/node-dns.ts;
 * tests: src/adapters/dns/fixed-dns.ts.
 */
export interface DnsTxt {
  /** The TXT records of a name, each joined from its strings (empty: none, or the name does not resolve). */
  txt(name: string): Promise<readonly string[]>;
}
