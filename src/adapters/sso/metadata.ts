/**
 * MetadataReader over the server's pinned fetch (plan S1-SSO, docs/adr/079): a provider's SAML metadata or OpenID
 * discovery document, ten seconds at most, never longer than SSO_LIMITS.maxMetadataBytes.
 */
import { SSO_LIMITS } from '../../contracts/sso.ts';
import type { MetadataReader } from '../../ports/sso.ts';
import type { ToolFetch } from '../tool-http/rest.ts';

export function metadataReader(fetch: ToolFetch): MetadataReader {
  return {
    async read(url) {
      try {
        const r = await fetch(url, {
          method: 'GET',
          headers: { accept: 'application/xml, application/json' },
          signal: AbortSignal.timeout(10_000),
        });
        if (r.status !== 200) return null;
        const t = await r.text();
        return t.length > SSO_LIMITS.maxMetadataBytes ? null : t;
      } catch {
        // no answer in time, or an address the pinned fetch refuses: the check says the metadata is not reachable
        return null;
      }
    },
  };
}
