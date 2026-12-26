/** ToolFiles in memory (src/ports/tool-files.ts): the published tool files as a map, for the tests. A file is found by its
    publisher, subject and sha256, and answered only when its size and hash are the ones asked (as the bucket's adapter). */
import { NoemaError } from '../../kernel/errors.ts';
import { sha256Hex } from '../../kernel/bytes.ts';
import { err, ok } from '../../kernel/result.ts';
import { SHA256_RE, WORKSPACE_LIM } from '../../contracts/workspaces.ts';
import type { ToolFiles } from '../../ports/tool-files.ts';

export interface MemoryToolFiles extends ToolFiles {
  /** publish a file: publisher/subject → its bytes under their sha256 (answered) */
  put(publisher: string, subject: string, bytes: Uint8Array): string;
  /** how many gets were asked */
  readonly asked: () => number;
}

export function memoryToolFiles(): MemoryToolFiles {
  const files = new Map<string, Uint8Array>();
  let asked = 0;
  return {
    put(publisher, subject, bytes) {
      const sha = sha256Hex(bytes);
      files.set(`${publisher}/${subject}/${sha}`, bytes.slice());
      return sha;
    },
    asked: () => asked,
    get(ref) {
      asked++;
      if (
        !/^[0-9a-f-]{36}$/.test(ref.publisher) ||
        !/^[a-z0-9][a-z0-9-]{1,60}$/.test(ref.subject) ||
        !SHA256_RE.test(ref.sha256) ||
        !(Number.isInteger(ref.bytes) && ref.bytes >= 0 && ref.bytes <= WORKSPACE_LIM.blobBytes)
      )
        return Promise.resolve(err(new NoemaError('input.invalid', 'a published file is named by its publisher, subject and sha256')));
      const b = files.get(`${ref.publisher}/${ref.subject}/${ref.sha256}`);
      if (!b) return Promise.resolve(err(new NoemaError('state.not_found', 'no published file of that sha256', { status: 404 })));
      if (b.length !== ref.bytes)
        return Promise.resolve(err(new NoemaError('dependency.unavailable', 'another size', { params: { reason: 'size' } })));
      if (sha256Hex(b) !== ref.sha256)
        return Promise.resolve(err(new NoemaError('dependency.unavailable', 'another sha256', { params: { reason: 'sha256' } })));
      return Promise.resolve(ok(b.slice()));
    },
  };
}
