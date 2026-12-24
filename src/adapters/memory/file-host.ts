/**
 * FileHost in memory (src/ports/source-files.ts) for tests and tools: hashes with Web Crypto where there is one, has no
 * site to fetch from, keeps what would be downloaded, runs `later` at once.
 */
import type { FileHost } from '../../ports/source-files.ts';

export interface MemoryFileHost extends FileHost {
  /** what save() would have downloaded, by file name */
  readonly saved: Map<string, Blob>;
}

export function memoryFileHost(site: ReadonlyMap<string, Blob> = new Map()): MemoryFileHost {
  const saved = new Map<string, Blob>();
  return {
    saved,
    async sha256(blob) {
      const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
      if (!subtle) return null;
      const bytes = new Uint8Array(await subtle.digest('SHA-256', await blob.arrayBuffer()));
      return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
    },
    fetchSite: url => Promise.resolve(site.get(url) ?? null),
    save(blob, fileName) {
      saved.set(fileName, blob);
    },
    later(f) {
      f();
    },
    named: (blob, name, type) => Object.assign(new Blob([blob], { type }), { name }),
  };
}
