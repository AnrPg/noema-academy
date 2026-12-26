/**
 * What the Docker and Kubernetes workspaces share for Workspaces.upload (docs/adr/072 "Phase 5"): the file goes to an exec
 * of `noema-put <path> <sha256> <bytes>` (src/contracts/workspaces.ts putCommand) on its stdin, in chunks, waiting for the
 * stream to drain whenever it is full (flow control: a 32 MB file never sits in the runner's buffers twice), and noema-put's
 * exit code says how it went.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, OK_VOID, type Result } from '../../kernel/result.ts';
import { PUT_EXIT, SHA256_RE, WORKSPACE_LIM, WORKSPACE_PATH_RE } from '../../contracts/workspaces.ts';

/** the chunks a file is written in */
export const UPLOAD_CHUNK = 64 * 1024;

/** why an upload is refused before any exec (null: it may go) */
export function uploadProblem(path: string, bytes: Uint8Array, sha256: string): NoemaError | null {
  if (path.length > WORKSPACE_LIM.pathChars || !WORKSPACE_PATH_RE.test(path) || path.startsWith('-'))
    return new NoemaError('input.invalid', 'the path is not a safe path under the home', { params: { path: '/path' } });
  if (!SHA256_RE.test(sha256)) return new NoemaError('input.invalid', 'sha256 is 64 hex', { params: { path: '/sha256' } });
  if (bytes.length > WORKSPACE_LIM.blobBytes)
    return new NoemaError('input.invalid', `a file is at most ${String(WORKSPACE_LIM.blobBytes >> 20)} MB`, { params: { path: '/bytes' } });
  return null;
}

/** writes the bytes in chunks: `write` answers false when its buffer is full, then `drained` resolves when it may go on;
    false when the stream ended first */
export async function pump(bytes: Uint8Array, write: (b: Uint8Array) => boolean, drained: () => Promise<boolean>): Promise<boolean> {
  for (let at = 0; at < bytes.length; at += UPLOAD_CHUNK) {
    if (!write(bytes.subarray(at, Math.min(bytes.length, at + UPLOAD_CHUNK))) && !(await drained())) return false;
  }
  return true;
}

/** noema-put's exit code (null: unknown, or it ran out of time) as the port's answer */
export function putOutcome(exitCode: number | null, timedOut: boolean, path: string, stderr: string): Result<void> {
  if (timedOut)
    return err(
      new NoemaError('dependency.timeout', `the upload of ${path} did not finish in time`, { retryable: true, params: { step: 'upload' } }),
    );
  if (exitCode === PUT_EXIT.ok) return OK_VOID;
  if (exitCode === PUT_EXIT.exists)
    return err(new NoemaError('input.constraint', `${path} is there already`, { params: { rule: 'workspace.exists', path } }));
  if (exitCode === PUT_EXIT.sha256 || exitCode === PUT_EXIT.size || exitCode === PUT_EXIT.usage)
    return err(
      new NoemaError('input.invalid', `noema-put refused ${path}: ${stderr.trim().slice(0, 200) || `exit ${String(exitCode)}`}`, {
        params: { path: exitCode === PUT_EXIT.sha256 ? '/sha256' : exitCode === PUT_EXIT.size ? '/bytes' : '/path' },
      }),
    );
  return err(
    new NoemaError('sandbox.failed', `noema-put failed (exit ${String(exitCode)}): ${stderr.trim().slice(0, 200)}`, {
      params: { step: 'upload' },
      retryable: exitCode === PUT_EXIT.write,
    }),
  );
}
