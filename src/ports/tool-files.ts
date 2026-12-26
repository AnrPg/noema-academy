/**
 * ToolFiles port (docs/adr/072 "Phase 5: starter files"): the binary starting files of a published workspace task (a Blender
 * scene, a capture), as the API fetches them before it uploads them into the learner's workspace. Publishing puts each at
 * <publisher>/<subject>/tool-files/<sha256> beside the public pack, content-addressed; the pack names it by
 * workspace.blobs {path: {sha256, bytes}}.
 *
 *   get(ref)   the file's bytes: exactly ref.bytes of them, whose sha256 is ref.sha256. The adapter builds the address itself
 *              (never from a URL a caller gives), stops reading past ref.bytes, checks the hash, and may keep recent files
 *              (an LRU by bytes). No such file: state.not_found; another size or hash: dependency.unavailable (not
 *              retryable, params.reason size or sha256); a store that is down: dependency.unavailable, retryable; a read
 *              past o.timeoutMs (the open's budget, review P10): dependency.timeout, retryable.
 * Adapters: src/adapters/storage/public-tool-files.ts (the public bucket), src/adapters/memory/tool-files.ts; contract:
 * src/ports/contract/tool-files.contract.ts.
 */
import type { AsyncResult } from '../kernel/result.ts';

export interface ToolFileRef {
  /** the publisher (a UUID) and the subject (a pack id) of the published pack */
  readonly publisher: string;
  readonly subject: string;
  readonly sha256: string;
  readonly bytes: number;
}

export interface ToolFiles {
  /** o.timeoutMs: the read is given up past it (dependency.timeout, retryable), when sooner than the adapter's own */
  get(ref: ToolFileRef, o?: { readonly timeoutMs?: number }): AsyncResult<Uint8Array>;
}
