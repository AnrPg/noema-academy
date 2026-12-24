/**
 * The seams of the subject's files (src/ports/source-files.ts) in the browser: packages are read and written with JSZip
 * (the page's, else the viewer's loader: NoemaCore.viewer), hashes with WebCrypto, a file of the site with fetch, a save
 * with a download link.
 */
import { NoemaError } from '../../kernel/errors.ts';
import type { FileHost, Packages, ZipArchive } from '../../ports/source-files.ts';

interface ZipEntry {
  readonly dir?: boolean;
  async(type: 'string'): Promise<string>;
  async(type: 'blob'): Promise<Blob>;
}
interface Zip {
  readonly files: Readonly<Record<string, ZipEntry>>;
  file(path: string): ZipEntry | null;
  file(path: string, data: Blob | Uint8Array | string, o: { compression: 'STORE' | 'DEFLATE' }): unknown;
  generateAsync(o: { type: 'blob'; mimeType: string }): Promise<Blob>;
}
interface ZipLib {
  new (): Zip;
  loadAsync(data: ArrayBuffer): Promise<Zip>;
}
interface PageZip {
  JSZip?: ZipLib;
  NoemaCore?: { viewer?: { jszip(): Promise<unknown>; loadZip(data: ArrayBuffer): Promise<Zip> } };
}

const archive = (z: Zip): ZipArchive => ({
  paths: Object.keys(z.files).filter(p => !z.files[p]?.dir),
  text: async p => (await z.file(p)?.async('string')) ?? null,
  blob: async p => (await z.file(p)?.async('blob')) ?? null,
});

export function browserPackages(page: () => PageZip = () => globalThis as PageZip): Packages {
  return {
    async read(data) {
      const p = page();
      if (p.JSZip) return archive(await p.JSZip.loadAsync(data));
      const viewer = p.NoemaCore?.viewer;
      if (!viewer) throw new NoemaError('files.no_reader', 'The package reader is not available.');
      return archive(await viewer.loadZip(data));
    },
    async write(files) {
      let Z = page().JSZip;
      if (!Z && page().NoemaCore?.viewer) {
        await page().NoemaCore?.viewer?.jszip();
        Z = page().JSZip;
      }
      if (!Z) throw new NoemaError('files.no_writer', 'The package writer is not available.');
      const z = new Z();
      for (const f of files) z.file(f.path, f.data, { compression: f.store ? 'STORE' : 'DEFLATE' });
      return z.generateAsync({ type: 'blob', mimeType: 'application/zip' });
    },
  };
}

const hex = (b: ArrayBuffer): string => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');

export function browserFileHost(): FileHost {
  return {
    async sha256(blob) {
      const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
      if (!subtle) return null;
      return hex(await subtle.digest('SHA-256', await blob.arrayBuffer()));
    },
    fetchSite: url =>
      fetch(url, { credentials: 'same-origin' })
        .then(r => (r.ok ? r.blob() : null))
        .catch(() => null), // not on the site (or offline): the caller tries no further
    save(blob, fileName) {
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = fileName;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => {
        URL.revokeObjectURL(u);
      }, 10000);
    },
    later(f) {
      setTimeout(f, 0);
    },
    named: (blob, name, type) => new File([blob], name, { type }),
  };
}
