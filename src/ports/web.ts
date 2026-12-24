/**
 * Web port: one GET to a public address on the web (docs/adr/062). What the picture finder (src/features/images) reads of the
 * web — search pages, the collections' APIs, a picture and the page it is on — goes through it, so the code that decides what
 * to ask and how to read the answer is tested with a scripted web. The adapter (src/adapters/web/fetch-web.ts) is the
 * platform's fetch; it never decides which addresses may be asked (the caller checks them first).
 */

export interface WebGetOptions {
  readonly headers?: Readonly<Record<string, string>>;
  /** Give up after this long (ms); the answer is then a rejection with a TimeoutError. */
  readonly timeoutMs?: number;
  /** 'manual': a redirect comes back as it is (its status and Location), for the caller to check the next address. */
  readonly redirect?: 'follow' | 'manual';
}

/** The answer: its status and headers at once, the body read once by one of text, json or bytes. */
export interface WebResponse {
  readonly status: number;
  readonly ok: boolean;
  /** A header (any case), or null. */
  header(name: string): string | null;
  text(): Promise<string>;
  json(): Promise<unknown>;
  bytes(): Promise<Uint8Array>;
}

export interface Web {
  /** Rejects when the address cannot be reached (network, timeout): the caller turns that into its own error. */
  get(url: string, options?: WebGetOptions): Promise<WebResponse>;
}
