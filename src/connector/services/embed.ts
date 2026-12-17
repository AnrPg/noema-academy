/* The anti-corruption layer to the Gemini embeddings API (ADR 007 §6): texts in, unit vectors of EMBED_DIMS out. The key is
   the server's (NOEMA_GEMINI_API_KEY, read by the composition root); it never appears in an answer or an error. */
import { normalize } from '../../features/rag/domain/index.ts';

export const EMBED_MODEL = 'gemini-embedding-2';
export const EMBED_DIMS = 768;
/** the texts sent in one batchEmbedContents request */
export const EMBED_BATCH = 50;

export interface Embedder {
  readonly model: string;
  readonly dims: number;
  /** documents: their contextual text (title: … | text: …), one vector each, in order; no retry wait ends after
      `deadline` (epoch ms), so a caller with a time budget keeps time to save its progress */
  documents(texts: readonly string[], deadline?: number): Promise<number[][]>;
  query(text: string): Promise<number[]>;
}

export class EmbedError extends Error {
  readonly status: number;
  constructor(status: number, detail: string) {
    super(`Gemini embeddings ${String(status)}: ${detail.slice(0, 200)}`);
    this.name = 'EmbedError';
    this.status = status;
  }
}

interface BatchAnswer {
  embeddings?: { values?: number[] }[];
}

/** the longest wait the adapter accepts inside one call; a longer one pauses the call (the next call continues) */
export const EMBED_MAX_WAIT_MS = 8_000;

/** The query's task prefix (gemini-embedding-2): a question asks for the passage that answers it, anything else for the
    passages about it. Both are asymmetric retrieval tasks over the same document form (title: … | text: …), so the choice
    is per query and needs no re-embedding. Question marks: ? ？ ؟ and the Greek ; (U+037E or ASCII). */
export function queryPrefix(text: string): string {
  return /[?\uFF1F\u061F\u037E;]\s*$/u.test(text) ? 'task: question answering | query: ' : 'task: search result | query: ';
}

/** How long Google asks to wait before retrying: google.rpc.RetryInfo's retryDelay ("13s", "0.5s"), else Retry-After
    (seconds or an HTTP date). */
export function retryDelayMs(body: string, retryAfter: string | null, now: number = Date.now()): number | null {
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body);
  if (m?.[1]) return Math.ceil(Number(m[1]) * 1000);
  const h = retryAfter?.trim() ?? '';
  if (!h) return null;
  if (/^\d+(?:\.\d+)?$/.test(h)) return Math.ceil(Number(h) * 1000);
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

/** gemini-embedding-2 takes the task as a text prefix; gemini-embedding-001 as taskType (both: outputDimensionality). */
export function geminiEmbedder(o: {
  key: string;
  fetch: typeof fetch;
  model?: string;
  dims?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Embedder {
  const model = o.model || EMBED_MODEL,
    dims = o.dims || EMBED_DIMS;
  const old = /embedding-001|text-embedding/.test(model);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents`;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const now = o.now ?? Date.now;
  async function batch(texts: readonly string[], task: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY', deadline: number): Promise<number[][]> {
    const body = {
      requests: texts.map(t => ({
        model: `models/${model}`,
        content: { parts: [{ text: t.slice(0, 24_000) }] },
        outputDimensionality: dims,
        ...(old ? { taskType: task } : {}),
      })),
    };
    for (let attempt = 0; ; attempt++) {
      const r = await o.fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': o.key },
        body: JSON.stringify(body),
      });
      if (r.ok) {
        const a = (await r.json()) as BatchAnswer;
        const out = (a.embeddings ?? []).map(e => normalize(e.values ?? []));
        if (out.length !== texts.length || out.some(v => v.length !== dims))
          throw new EmbedError(502, `expected ${String(texts.length)} vectors of ${String(dims)}`);
        return out;
      }
      const detail = (await r.text().catch(() => '')).replaceAll(o.key, '…');
      // rate limits and a busy service: wait as long as Google asks (else 2 s, then 5 s) and try again, twice; a longer wait
      // than EMBED_MAX_WAIT_MS, or one that would end after the caller's deadline, gives up for this call instead (the next
      // call continues)
      if ((r.status === 429 || r.status >= 500) && attempt < 2) {
        const t = now();
        const wait = retryDelayMs(detail, r.headers.get('retry-after'), t) ?? (attempt ? 5000 : 2000);
        if (wait <= EMBED_MAX_WAIT_MS && t + wait <= deadline) {
          await sleep(wait);
          continue;
        }
      }
      throw new EmbedError(r.status, detail);
    }
  }
  return {
    model,
    dims,
    documents: (texts, deadline) => batch(texts, 'RETRIEVAL_DOCUMENT', deadline ?? now() + EMBED_MAX_WAIT_MS),
    async query(text) {
      const [v] = await batch([old ? text : queryPrefix(text) + text], 'RETRIEVAL_QUERY', now() + EMBED_MAX_WAIT_MS);
      return v ?? [];
    },
  };
}
