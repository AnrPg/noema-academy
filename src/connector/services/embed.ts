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
  /** documents: their contextual text (title: … | text: …), one vector each, in order */
  documents(texts: readonly string[]): Promise<number[][]>;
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

/** gemini-embedding-2 takes the task as a text prefix; gemini-embedding-001 as taskType (both: outputDimensionality). */
export function geminiEmbedder(o: {
  key: string;
  fetch: typeof fetch;
  model?: string;
  dims?: number;
  sleep?: (ms: number) => Promise<void>;
}): Embedder {
  const model = o.model || EMBED_MODEL,
    dims = o.dims || EMBED_DIMS;
  const old = /embedding-001|text-embedding/.test(model);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents`;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  async function batch(texts: readonly string[], task: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY'): Promise<number[][]> {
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
      // rate limits and a busy service: wait and try again (twice), then give up for this call (the next call continues)
      if ((r.status === 429 || r.status >= 500) && attempt < 2) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      throw new EmbedError(r.status, detail);
    }
  }
  return {
    model,
    dims,
    documents: texts => batch(texts, 'RETRIEVAL_DOCUMENT'),
    async query(text) {
      const [v] = await batch([old ? text : `task: search result | query: ${text}`], 'RETRIEVAL_QUERY');
      return v ?? [];
    },
  };
}
