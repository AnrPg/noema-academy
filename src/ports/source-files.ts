/**
 * What the source files need from the device (docs/SOURCES.md): the files kept here, packages (zip), a file's SHA-256, a
 * file of the site, and saving a file for the learner. Adapters: src/adapters/browser/source-files.ts (IndexedDB
 * "noema-files", the viewer's JSZip, crypto.subtle, fetch, a download link).
 */

/** A file kept on this device: a source's file (blob) or an activity's .h5p file (bytes: WebKit refuses a Blob in places). */
export interface DeviceFile {
  readonly blob?: Blob;
  readonly bytes?: ArrayBuffer;
  readonly name?: string;
  readonly type?: string;
  readonly id?: string;
  readonly size: number;
  readonly added: string;
}

export interface DeviceFiles {
  /** The file kept under the key, or null (also when the store cannot be opened). */
  get(key: string): Promise<DeviceFile | null>;
  /** Keeps it (rejects when the store is full or off). */
  put(key: string, file: DeviceFile): Promise<void>;
  /** Missing is fine. */
  delete(key: string): Promise<void>;
}

/** A package opened for reading. */
export interface ZipArchive {
  /** Every file's path (folders left out). */
  readonly paths: readonly string[];
  text(path: string): Promise<string | null>;
  blob(path: string): Promise<Blob | null>;
}

export interface Packages {
  /** Opens a zip (rejects when it is not one). */
  read(data: ArrayBuffer): Promise<ZipArchive>;
  /** Writes a zip of these files (`store`: kept as they are, else deflated). */
  write(files: ReadonlyArray<{ readonly path: string; readonly data: Blob | Uint8Array | string; readonly store: boolean }>): Promise<Blob>;
}

export interface FileHost {
  /** The SHA-256 of the bytes as hex, or null when the browser cannot hash. */
  sha256(data: Blob): Promise<string | null>;
  /** A file of the site (same origin), or null. */
  fetchSite(url: string): Promise<Blob | null>;
  /** Saves the file for the learner (a download). */
  save(blob: Blob, fileName: string): void;
  /** Runs `f` soon, off the current task. */
  later(f: () => void): void;
  /** The bytes under a file name (a File where the platform has one). */
  named(data: Blob, name: string, type: string): Blob & { readonly name: string };
}
