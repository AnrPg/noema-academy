/**
 * Settings from the environment that the API (./api.ts) and the worker (./noema-worker-node.ts) both read: the file store
 * and the OpenTelemetry headers. Their own module, so the worker does not load the API's whole composition for them
 * (phase-5 review 2 S1-R2-15).
 */
import { supabaseFiles } from '../adapters/storage/supabase-files.ts';
import type { FileStore } from '../ports/files.ts';

/** The file store from the environment, or none. */
export function filesFrom(env: {
  readonly NOEMA_STORAGE_URL?: string;
  readonly NOEMA_STORAGE_PUBLIC_URL?: string;
  readonly NOEMA_STORAGE_SERVICE_KEY?: string;
}): FileStore | null {
  if (!env.NOEMA_STORAGE_URL || !env.NOEMA_STORAGE_SERVICE_KEY) return null;
  return supabaseFiles({
    url: env.NOEMA_STORAGE_URL,
    ...(env.NOEMA_STORAGE_PUBLIC_URL ? { publicUrl: env.NOEMA_STORAGE_PUBLIC_URL } : {}),
    serviceKey: env.NOEMA_STORAGE_SERVICE_KEY,
    fetch: (input, init) => fetch(input, init),
  });
}

/** The OpenTelemetry headers setting ("k=v,k2=v2", values URL-encoded as the OTel spec allows). */
export function otlpHeaders(setting: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of (setting ?? '').split(',')) {
    const i = pair.indexOf('=');
    if (i <= 0) continue;
    const key = pair.slice(0, i).trim();
    const raw = pair.slice(i + 1).trim();
    // a value that is not valid URL encoding is taken as written
    const value = /%(?![0-9A-Fa-f]{2})/.test(raw) ? raw : decodeURIComponent(raw);
    if (key) out[key] = value;
  }
  return out;
}
