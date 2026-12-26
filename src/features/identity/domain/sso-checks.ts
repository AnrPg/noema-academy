/**
 * What iam.test_sso checks (plan S1-SSO, docs/adr/079), pure: a SAML provider's metadata (its entity id, an https
 * sign-in address, a signing certificate and when it ends), an OpenID provider's discovery document (the issuer it
 * names, https endpoints, its keys), and each e-mail domain's ownership record. The application fetches; this file only
 * reads what came back.
 */
import { fromBase64 } from '../../../kernel/bytes.ts';
import { SSO_LIMITS, PUBLIC_MAIL_DOMAINS, type SsoCheck } from '../../../contracts/sso.ts';
import { cleanDomain } from '../../org/domain/branding.ts';

const DAY = 86_400_000;

/** An e-mail domain as kept, or why not: null when it is no host name, 'public' for a public mail service. */
export function ssoDomain(raw: string): string | null {
  const d = cleanDomain(raw.replace(/^@/, ''));
  if (d === null) return null;
  return PUBLIC_MAIL_DOMAINS.has(d) ? 'public' : d;
}

/** The notAfter of an X.509 certificate in DER (null: not read). A small DER walk: tbsCertificate → validity. */
export function certificateEnds(der: Uint8Array): number | null {
  let i = 0;
  const head = (): { tag: number; len: number; start: number } | null => {
    const tag = der[i];
    let len = der[i + 1];
    if (tag === undefined || len === undefined) return null;
    i += 2;
    if (len & 0x80) {
      const n = len & 0x7f;
      if (n < 1 || n > 4) return null;
      len = 0;
      for (let k = 0; k < n; k++) len = len * 256 + (der[i++] ?? 0);
    }
    return { tag, len, start: i };
  };
  const skip = (): boolean => {
    const h = head();
    if (!h) return false;
    i = h.start + h.len;
    return true;
  };
  if (head()?.tag !== 0x30) return null; // Certificate
  if (head()?.tag !== 0x30) return null; // tbsCertificate
  if (der[i] === 0xa0 && !skip()) return null; // [0] version
  for (let k = 0; k < 3; k++) if (!skip()) return null; // serial, signature, issuer
  if (head()?.tag !== 0x30) return null; // validity
  if (!skip()) return null; // notBefore
  const t = head();
  if (!t || (t.tag !== 0x17 && t.tag !== 0x18)) return null;
  const s = String.fromCharCode(...der.slice(t.start, t.start + t.len));
  const m =
    t.tag === 0x17 ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(s) : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const year = t.tag === 0x17 ? (y >= 50 ? 1900 + y : 2000 + y) : y;
  return Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

const attr = (xml: string, el: string, name: string): string | null => {
  const m = new RegExp(`<(?:\\w+:)?${el}\\b[^>]*\\b${name}="([^"]*)"`).exec(xml);
  return m?.[1] ?? null;
};

/** The checks of a SAML provider's metadata. */
export function samlChecks(xml: string | null, now: number): SsoCheck[] {
  if (xml === null) return [{ code: 'metadata_reachable', status: 'failed' }];
  if (xml.length > SSO_LIMITS.maxMetadataBytes || !/<(?:\w+:)?EntityDescriptor\b/.test(xml))
    return [{ code: 'metadata_reachable', status: 'failed' }];
  const out: SsoCheck[] = [{ code: 'metadata_reachable', status: 'ok' }];
  const entity = attr(xml, 'EntityDescriptor', 'entityID');
  out.push(entity ? { code: 'entity_id', status: 'ok', params: { entityId: entity } } : { code: 'entity_id', status: 'failed' });
  const sso = attr(xml, 'SingleSignOnService', 'Location');
  out.push({ code: 'sso_url_https', status: sso?.startsWith('https://') ? 'ok' : 'failed' });
  const certs = [...xml.matchAll(/<(?:\w+:)?X509Certificate>([^<]+)<\/(?:\w+:)?X509Certificate>/g)].map(m =>
    (m[1] ?? '').replace(/\s+/g, ''),
  );
  const ends = certs
    .map(c => fromBase64(c))
    .map(d => (d ? certificateEnds(d) : null))
    .filter((t): t is number => t !== null);
  if (!ends.length) out.push({ code: 'certificate', status: 'failed', params: { reason: 'missing' } });
  else {
    const last = Math.max(...ends);
    const day = new Date(last).toISOString().slice(0, 10);
    if (last <= now) out.push({ code: 'certificate', status: 'failed', params: { reason: 'expired', until: day } });
    else if (last - now < SSO_LIMITS.certificateWarnDays * DAY)
      out.push({ code: 'certificate', status: 'warning', params: { reason: 'ends_soon', until: day } });
    else out.push({ code: 'certificate', status: 'ok', params: { until: day } });
  }
  return out;
}

/** The checks of an OpenID provider's discovery document (/.well-known/openid-configuration). */
export function oidcChecks(doc: unknown, issuer: string): SsoCheck[] {
  if (!doc || typeof doc !== 'object') return [{ code: 'metadata_reachable', status: 'failed' }];
  const d = doc as Record<string, unknown>;
  const https = (k: string): boolean => {
    const v = d[k];
    return typeof v === 'string' && v.startsWith('https://');
  };
  return [
    { code: 'metadata_reachable', status: 'ok' },
    { code: 'oidc_issuer', status: d['issuer'] === issuer ? 'ok' : 'failed' },
    { code: 'oidc_endpoints', status: https('authorization_endpoint') && https('token_endpoint') && https('jwks_uri') ? 'ok' : 'failed' },
  ];
}

/** Whether every check passed (warnings pass). */
export const passed = (checks: readonly SsoCheck[]): boolean => checks.every(c => c.status !== 'failed');
