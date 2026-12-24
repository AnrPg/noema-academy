/**
 * AWS Signature Version 4 (https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html),
 * header form, over the kernel's SHA-256 and HMAC (src/kernel/bytes.ts): no SDK and no new dependency (docs/adr/057). It
 * signs the few calls the AWS tool makes (S3 REST, IAM query, Lambda REST-JSON, DynamoDB JSON) and is checked against the AWS
 * test suite's vectors and botocore's own signatures (sigv4.test.ts). The secret is used here and nowhere kept.
 */
import { hmacSha256Hex, sha256Hex, utf8Bytes } from '../../kernel/bytes.ts';

export interface AwsKeys {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken?: string;
}

export interface SignInput {
  readonly method: string;
  /** the whole URL: https://host/path?query */
  readonly url: string;
  /** the request's headers (any case); host, x-amz-date and the rest are added */
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly region: string;
  readonly service: string;
  /** the time of the request (epoch ms) */
  readonly now: number;
}

const hexBytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], h => Number.parseInt(h, 16));

/** RFC 3986 encoding as SigV4 wants it: every byte but A–Z a–z 0–9 - _ . ~ as %XX (upper case) */
export function uriEncode(s: string, keepSlash = false): string {
  let out = '';
  for (const b of utf8Bytes(s)) {
    const c = String.fromCharCode(b);
    if (/[A-Za-z0-9\-_.~]/.test(c) || (keepSlash && c === '/')) out += c;
    else out += '%' + b.toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}

/** "20150830T123600Z" */
export const amzDate = (now: number): string =>
  new Date(now)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

const decode = (s: string): string => {
  try {
    return decodeURIComponent(s.replace(/\+/g, '%20'));
  } catch {
    return s;
  }
};

/** the canonical query: every pair decoded then encoded again, sorted by key then value */
function canonicalQuery(search: string): string {
  if (!search || search === '?') return '';
  const pairs = search
    .replace(/^\?/, '')
    .split('&')
    .filter(Boolean)
    .map(p => {
      const i = p.indexOf('=');
      return i < 0 ? [decode(p), ''] : [decode(p.slice(0, i)), decode(p.slice(i + 1))];
    })
    .map(([k, v]) => [uriEncode(k ?? ''), uriEncode(v ?? '')] as const);
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return pairs.map(([k, v]) => `${k}=${v}`).join('&');
}

/** the canonical path: S3 encodes each segment once, the other services twice (the path as sent is already encoded once) */
function canonicalPath(pathname: string, service: string): string {
  const raw = pathname || '/';
  const segs = raw.split('/').map(decode);
  const once = segs.map(s => uriEncode(s)).join('/');
  return service === 's3'
    ? once
    : once
        .split('/')
        .map(s => uriEncode(s))
        .join('/');
}

/** sign(request, keys) → the headers to send (the request's own, plus host, x-amz-date, x-amz-content-sha256 for S3,
    x-amz-security-token with a session, and Authorization) */
export function sign(req: SignInput, keys: AwsKeys): Record<string, string> {
  const u = new URL(req.url);
  const date = amzDate(req.now);
  const day = date.slice(0, 8);
  const payload = sha256Hex(req.body ?? '');
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers ?? {})) headers[k.toLowerCase()] = v;
  headers.host = u.host;
  headers['x-amz-date'] = date;
  if (req.service === 's3') headers['x-amz-content-sha256'] = payload;
  if (keys.sessionToken) headers['x-amz-security-token'] = keys.sessionToken;
  const names = Object.keys(headers).sort();
  const canonHeaders = names.map(n => `${n}:${(headers[n] ?? '').trim().replace(/\s+/g, ' ')}\n`).join('');
  const signed = names.join(';');
  const canonical = [
    req.method.toUpperCase(),
    canonicalPath(u.pathname, req.service),
    canonicalQuery(u.search),
    canonHeaders,
    signed,
    payload,
  ].join('\n');
  const scope = `${day}/${req.region}/${req.service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', date, scope, sha256Hex(canonical)].join('\n');
  const kDate = hexBytes(hmacSha256Hex('AWS4' + keys.secretAccessKey, day));
  const kRegion = hexBytes(hmacSha256Hex(kDate, req.region));
  const kService = hexBytes(hmacSha256Hex(kRegion, req.service));
  const kSigning = hexBytes(hmacSha256Hex(kService, 'aws4_request'));
  const signature = hmacSha256Hex(kSigning, toSign);
  const out: Record<string, string> = { ...headers };
  delete out.host; // fetch sets it from the URL
  out.authorization = `AWS4-HMAC-SHA256 Credential=${keys.accessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`;
  return out;
}
