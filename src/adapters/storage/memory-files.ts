/**
 * FileStore in memory (tests, and an API without a file store configured): a signed upload is a token for one path;
 * `put` stands for the device's upload to that token.
 */
import type { FileStore, StoredFile } from '../../ports/files.ts';

export interface MemoryFiles extends FileStore {
  /** the device sends the file (refused without the path's live token) */
  put(token: string, bytes: number, mime: string, now: number): boolean;
  readonly files: ReadonlyMap<string, StoredFile>;
}

export function memoryFiles(): MemoryFiles {
  const files = new Map<string, StoredFile>();
  const tokens = new Map<string, { key: string; until: number }>();
  let n = 0;
  return {
    files,
    signUpload(bucket, path, now) {
      const token = `tok${String(++n)}`;
      tokens.set(token, { key: `${bucket}/${path}`, until: now + 2 * 3_600_000 });
      return Promise.resolve({
        endpoint: 'memory://upload',
        bucket,
        path,
        token,
        expiresAt: now + 2 * 3_600_000,
        chunkSize: 6 * 1024 * 1024,
      });
    },
    put(token, bytes, mime, now) {
      const t = tokens.get(token);
      if (!t || t.until < now) return false;
      files.set(t.key, { size: bytes, mime });
      return true;
    },
    info(bucket, path) {
      return Promise.resolve(files.get(`${bucket}/${path}`) ?? null);
    },
    signDownload(bucket, path, ttlSec) {
      return Promise.resolve(`memory://${bucket}/${path}?ttl=${String(ttlSec)}`);
    },
    remove(bucket, paths) {
      for (const p of paths) files.delete(`${bucket}/${p}`);
      return Promise.resolve();
    },
  };
}
