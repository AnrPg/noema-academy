/**
 * The account's cloud, its pure rules (docs/SYNC.md, docs/SHARING.md): big files in parts, the names of shared files, the
 * daily snapshots, an e-mail to share with, and what a failed self-test step most likely means.
 */
import type { NoemaError } from '../../../kernel/errors.ts';

/** Supabase's free plan accepts at most 50 MB per object: big files are stored in parts of this size. */
export const CHUNK_BYTES = 45 * 1024 * 1024;

/** How many parts a file of `size` bytes is stored in (0: one object, no parts). */
export const chunksOf = (size: number, chunk = CHUNK_BYTES): number => (size > chunk ? Math.ceil(size / chunk) : 0);

/** The objects a file is stored as: its path, or its parts `<path>.p000`, `<path>.p001` … */
export const partPaths = (path: string, chunks: number): string[] =>
  chunks ? Array.from({ length: chunks }, (_, i) => `${path}.p${String(i).padStart(3, '0')}`) : [path];

/** A source id made safe for a path. */
export const safeId = (id: string): string => id.replace(/[^a-zA-Z0-9_-]/g, '_');
/** A file name's extension (lower case, at most 8 letters or digits), else "bin". */
export const extOf = (name: string): string => /\.([a-z0-9]{1,8})$/.exec(name.toLowerCase())?.[1] ?? 'bin';

/** A plausible e-mail address (the server checks the rest). */
export const isEmail = (s: string): boolean => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

/** The stored labels of snapshots: fixed English, matched here and read on every device (the screens show them translated). */
export const SNAPSHOT_MANUAL = 'Manual snapshot';
export const SNAPSHOT_DAILY = 'Daily auto-snapshot';
/** A daily snapshot at most every 20 hours; the newest 30 are kept. */
export const SNAPSHOT_EVERY_MS = 20 * 3600_000;
export const SNAPSHOTS_KEPT = 30;

/** What a failed self-test step most likely means → the key of its hint (err.ui.selftest.hint.*). */
export type SelfTestHint = 'schema' | 'session' | 'permission' | 'network' | 'unexpected';
export function hintOf(e: NoemaError): SelfTestHint {
  const c = e.code,
    m = e.message;
  if (c === 'cloud.schema_old' || /PGRST205|Could not find the table|does not exist|Bucket not found|schema cache|synced_at/i.test(m))
    return 'schema';
  if (c === 'auth.session_expired' || c === 'auth.not_signed_in' || /JWT|401|Not signed in|invalid.*token|refresh/i.test(m))
    return 'session';
  if (c === 'cloud.permission' || /row-level security|403|permission/i.test(m)) return 'permission';
  if (c === 'cloud.network' || c === 'auth.network' || /Network|Failed to fetch|offline/i.test(m)) return 'network';
  return 'unexpected';
}
