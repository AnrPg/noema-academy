/**
 * FileStore port (plan A1-ASG, part 2, docs/adr/036): the server's store of large files (Supabase Storage in the
 * cluster). The API never carries a file's bytes: it signs an upload the device sends straight to the store (resumable,
 * TUS), checks what arrived, and signs short-lived links to read it.
 */
export interface SignedUpload {
  /** the TUS endpoint the device sends the file to, in chunks */
  readonly endpoint: string;
  readonly bucket: string;
  readonly path: string;
  /** goes in the upload's `x-signature` header */
  readonly token: string;
  readonly expiresAt: number;
  /** the chunk size the store asks for */
  readonly chunkSize: number;
}

export interface StoredFile {
  readonly size: number;
  readonly mime: string;
}

export interface FileStore {
  signUpload(bucket: string, path: string, now: number): Promise<SignedUpload>;
  /** What is stored at the path (null: nothing). */
  info(bucket: string, path: string): Promise<StoredFile | null>;
  /** A link to read the file for `ttlSec` seconds. */
  signDownload(bucket: string, path: string, ttlSec: number): Promise<string>;
  /** Remove files (paths that are not there are fine). */
  remove(bucket: string, paths: readonly string[]): Promise<void>;
}
