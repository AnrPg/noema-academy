/**
 * DnsTxt over Node's resolver (node:dns/promises): a name that does not resolve, or has no TXT record, answers empty; a
 * lookup is given up after a few seconds (the operation's own timeout is 5 s).
 */
import { Resolver } from 'node:dns/promises';
import type { DnsTxt } from '../../ports/dns.ts';

export function nodeDns(timeoutMs = 3000): DnsTxt {
  return {
    async txt(name) {
      const r = new Resolver({ timeout: timeoutMs, tries: 1 });
      try {
        return (await r.resolveTxt(name)).map(parts => parts.join(''));
      } catch {
        return [];
      }
    },
  };
}
