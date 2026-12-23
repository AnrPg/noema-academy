/**
 * FileStore over Supabase Storage's REST API (plan A1-ASG, part 2, docs/adr/036), with the service key: signed uploads
 * the device sends straight to the resumable (TUS) endpoint with the token in `x-signature`, what is stored at a path
 * (HEAD), signed links to read, and removal. The service key never leaves the server; the device only gets a token for
 * one path, for two hours.
 */
import type { FileStore, SignedUpload, StoredFile } from '../../ports/files.ts';

export interface SupabaseFilesSettings {
  /** where the server reaches Storage (inside the cluster), e.g. http://noema-stg-sb-kong:8000 */
  readonly url: string;
  /** where devices reach it, e.g. https://sb.noema-staging.example.org (default: url) */
  readonly publicUrl?: string;
  readonly serviceKey: string;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly timeoutMs?: number;
}

/** Supabase's resumable uploads take chunks of exactly 6 MB. */
const CHUNK = 6 * 1024 * 1024;
const TOKEN_TTL_MS = 2 * 3_600_000;

const segments = (path: string): string => path.split('/').map(encodeURIComponent).join('/');

export function supabaseFiles(s: SupabaseFilesSettings): FileStore {
  const base = `${s.url.replace(/\/+$/, '')}/storage/v1`;
  const pub = `${(s.publicUrl ?? s.url).replace(/\/+$/, '')}/storage/v1`;
  const headers = (extra: Record<string, string> = {}): Record<string, string> => ({
    authorization: `Bearer ${s.serviceKey}`,
    apikey: s.serviceKey,
    ...extra,
  });
  const call = async (path: string, init: RequestInit): Promise<Response> =>
    s.fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(s.timeoutMs ?? 10_000) });
  const failed = async (what: string, r: Response): Promise<never> => {
    await r.body?.cancel().catch(() => undefined);
    throw new Error(`storage ${what}: ${String(r.status)}`);
  };
  return {
    async signUpload(bucket, path, now): Promise<SignedUpload> {
      const r = await call(`/object/upload/sign/${encodeURIComponent(bucket)}/${segments(path)}`, {
        method: 'POST',
        headers: headers({ 'content-type': 'application/json' }),
        body: '{}',
      });
      if (!r.ok) return failed('sign upload', r);
      const j = (await r.json()) as { url?: string; token?: string };
      const token = j.token ?? (j.url ? new URL(j.url, 'http://x').searchParams.get('token') : null);
      if (!token) throw new Error('storage sign upload: no token');
      return { endpoint: `${pub}/upload/resumable`, bucket, path, token, expiresAt: now + TOKEN_TTL_MS, chunkSize: CHUNK };
    },
    async info(bucket, path): Promise<StoredFile | null> {
      const r = await call(`/object/authenticated/${encodeURIComponent(bucket)}/${segments(path)}`, { method: 'HEAD', headers: headers() });
      if (r.status === 404 || r.status === 400) return null;
      if (!r.ok) return failed('info', r);
      const size = Number(r.headers.get('content-length') ?? NaN);
      if (!Number.isFinite(size)) throw new Error('storage info: no size');
      return { size, mime: (r.headers.get('content-type') ?? 'application/octet-stream').split(';')[0]?.trim() ?? '' };
    },
    async signDownload(bucket, path, ttlSec) {
      const r = await call(`/object/sign/${encodeURIComponent(bucket)}/${segments(path)}`, {
        method: 'POST',
        headers: headers({ 'content-type': 'application/json' }),
        body: JSON.stringify({ expiresIn: ttlSec }),
      });
      if (!r.ok) return failed('sign download', r);
      const j = (await r.json()) as { signedURL?: string; signedUrl?: string };
      const rel = j.signedURL ?? j.signedUrl;
      if (!rel) throw new Error('storage sign download: no link');
      return `${pub}${rel.startsWith('/') ? '' : '/'}${rel}`;
    },
    async remove(bucket, paths) {
      if (!paths.length) return;
      const r = await call(`/object/${encodeURIComponent(bucket)}`, {
        method: 'DELETE',
        headers: headers({ 'content-type': 'application/json' }),
        body: JSON.stringify({ prefixes: paths }),
      });
      if (!r.ok && r.status !== 404) return failed('remove', r);
      await r.body?.cancel().catch(() => undefined);
    },
  };
}
