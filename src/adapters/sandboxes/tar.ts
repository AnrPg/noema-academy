/**
 * A tiny tar writer (POSIX ustar), no dependencies: the job's files as one archive for the Docker Engine's
 * PUT /containers/{id}/archive (docs/adr/072). Regular files and their folders, owned by root (uid 0), files 0644 and
 * folders 0755, so the program (user 65532) reads them and cannot change them.
 */

const enc = new TextEncoder();
const BLOCK = 512;

function octal(n: number, width: number): string {
  // width - 1 digits and a NUL, as ustar wants
  return n.toString(8).padStart(width - 1, '0') + '\0';
}

function put(buf: Uint8Array, at: number, text: string, width: number): void {
  const b = enc.encode(text);
  if (b.length > width) throw new RangeError(`tar field too long: ${text}`);
  buf.set(b, at);
}

/** a path's ustar name and prefix (name ≤ 100 bytes, prefix ≤ 155, split at a "/") */
export function splitTarPath(path: string): { readonly name: string; readonly prefix: string } {
  if (enc.encode(path).length <= 100) return { name: path, prefix: '' };
  for (let i = path.indexOf('/'); i > 0; i = path.indexOf('/', i + 1)) {
    const prefix = path.slice(0, i);
    const name = path.slice(i + 1);
    if (enc.encode(prefix).length <= 155 && enc.encode(name).length <= 100) return { name, prefix };
  }
  throw new RangeError(`path too long for a tar archive: ${path}`);
}

function header(path: string, size: number, type: '0' | '5', mode: number, mtime: number): Uint8Array {
  const h = new Uint8Array(BLOCK);
  const { name, prefix } = splitTarPath(path);
  put(h, 0, name, 100);
  put(h, 100, octal(mode, 8), 8);
  put(h, 108, octal(0, 8), 8);
  put(h, 116, octal(0, 8), 8);
  put(h, 124, octal(size, 12), 12);
  put(h, 136, octal(Math.floor(mtime), 12), 12);
  // the checksum is computed with its own field as eight spaces
  put(h, 148, '        ', 8);
  h[156] = type.charCodeAt(0);
  put(h, 257, 'ustar\0', 6);
  put(h, 263, '00', 2);
  put(h, 265, 'root', 32);
  put(h, 297, 'root', 32);
  put(h, 345, prefix, 155);
  let sum = 0;
  for (const b of h) sum += b;
  put(h, 148, sum.toString(8).padStart(6, '0') + '\0 ', 8);
  return h;
}

/** the archive of path → text (folders made for every path's parents), ending with the two zero blocks */
export function tarOf(files: Readonly<Record<string, string>>, mtimeSec: number): Uint8Array {
  const parts: Uint8Array[] = [];
  const dirs = new Set<string>();
  for (const path of Object.keys(files).sort()) {
    const segs = path.split('/');
    for (let i = 1; i < segs.length; i++) {
      const dir = segs.slice(0, i).join('/') + '/';
      if (!dirs.has(dir)) {
        dirs.add(dir);
        parts.push(header(dir, 0, '5', 0o755, mtimeSec));
      }
    }
    const body = enc.encode(files[path] ?? '');
    parts.push(header(path, body.length, '0', 0o644, mtimeSec));
    parts.push(body);
    const pad = (BLOCK - (body.length % BLOCK)) % BLOCK;
    if (pad) parts.push(new Uint8Array(pad));
  }
  parts.push(new Uint8Array(BLOCK * 2));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
