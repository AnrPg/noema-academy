/* What the tools of the index of sources share (docs/RAG.md): finding a source by id or file hash, the indexing steps (text →
   report → chunks → embeddings, each call continuing where the last stopped), and how chunks are shown to the agent. */
import {
  chunkPages,
  contextualText,
  CHUNKER,
  extractionReport,
  ftsConfig,
  parsePages,
  type ExtractionReport,
} from '../../features/rag/domain/index.ts';
import { siteFile } from '../env.ts';
import type { ToolContext } from '../tool.ts';
import { message } from '../util.ts';
import { EMBED_BATCH, EmbedError } from './embed.ts';
import { notInstalled, type RagChunk, type RagJob, type RagSource } from './rag.ts';

/** how long one call may index before it answers "call again" (Netlify's synchronous limit, with room to answer) */
export const INDEX_BUDGET_MS = 18_000;
export const SHA_RE = /^[0-9a-f]{64}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const INSTALL_HINT =
  'The index of sources is not installed on this noema-academy cloud project yet: its owner runs cloud/supabase.sql (section 20) in the Supabase SQL editor once (docs/RAG.md §8).';

export const pagesPath = (uid: string, sha: string): string => `${uid}/rag/${sha}/pages.json`;

/** A source by its id or its file's sha256 (or a unique start of either, ≥ 8 characters). */
export async function findSource(ctx: ToolContext, ref: string): Promise<RagSource | null> {
  const r = ref.trim().toLowerCase();
  if (UUID_RE.test(r)) return ctx.rag.get(r);
  if (SHA_RE.test(r)) return ctx.rag.bySha(r);
  if (r.length >= 8) {
    const list = await ctx.rag.list({ limit: 200 });
    const hits = list.filter(s => s.id.startsWith(r) || s.sha256.startsWith(r));
    return hits.length === 1 ? (hits[0] ?? null) : null;
  }
  return null;
}

export const pagesOf = (c: { page_from: number; page_to: number }): string =>
  c.page_from === c.page_to ? `p. ${String(c.page_from)}` : `pp. ${String(c.page_from)}–${String(c.page_to)}`;

/** One chunk as the agent reads it: its number, pages and heading, then its text. */
export const showChunk = (c: RagChunk, extra = ''): string =>
  `[#${String(c.ord)} · ${pagesOf(c)}${c.heading ? ' · ' + c.heading : ''}${extra}]\n${c.content}`;

export const sourceLine = (s: RagSource, uid: string): string =>
  `• ${s.title}${s.authors ? ` — ${s.authors}` : ''} · id ${s.id} · sha256 ${s.sha256.slice(0, 12)}… · ${s.language} · ${s.pages ? String(s.pages) + ' pages · ' : ''}${String(s.chunks)} chunks · ${s.status}${s.status === 'ready' ? (s.embed_model ? (s.embedded < s.chunks ? ` (hybrid search; ${String(s.embedded)} of ${String(s.chunks)} chunks embedded)` : ' (hybrid search)') : ' (lexical search only)') : ''} · ${s.visibility}${s.owner === uid ? ' (yours)' : s.owner_name ? ` (by ${s.owner_name})` : ''}${s.license && s.license !== 'unknown' ? ` · licence ${s.license}` : ''}`;

export function reportText(s: RagSource, r: ExtractionReport): string {
  return (
    `Extraction report for “${s.title}” (${String(r.pages)} pages, ${String(r.chars)} characters, read with ${r.method || 'an unknown method'}):\n` +
    (r.risks.length
      ? r.risks.map(x => `- ${x}`).join('\n')
      : '- Every page has a text layer; no tables or figures were detected. Nothing is expected to be lost.')
  );
}

/** Step 1: the commands that extract the text in the sandbox and upload pages.json. */
export async function uploadStep(ctx: ToolContext, s: RagSource, problems: string[] = []): Promise<string> {
  const url = await ctx.storage.uploadUrl(pagesPath(ctx.uid, s.sha256));
  const script = siteFile(ctx.env.config, 'downloads/source_pages.py');
  return (
    (problems.length ? `❌ The uploaded pages.json was refused:\n- ${problems.join('\n- ')}\n\n` : '') +
    `📚 “${s.title}” — step 1 of 3: extract its text in your sandbox and upload it (the link is valid 2 h).\n\n` +
    `python3 scripts/source_pages.py "/path/to/${s.filename || 'FILE'}" --out pages.json\n` +
    `   (no skill installed? curl -sSL -o source_pages.py "${script}" and run python3 source_pages.py …; add --ocr for scanned pages when Tesseract is installed; --lang ell+eng for its languages)\n` +
    `curl -sS -X PUT -H "x-upsert: true" -H "content-type: application/json" -H "apikey: ${ctx.sb.key}" --data-binary @pages.json "${url}"\n\n` +
    `The script prints the file's sha256: it must be ${s.sha256}. Then call noema_source_index with sha256 "${s.sha256}" again — the server checks the text and writes the extraction report.`
  );
}

export interface IndexOutcome {
  done: boolean;
  text: string;
}

/** Step 3: chunk (once) and embed until the time budget is spent. The caller has checked that the source is the learner's. */
export async function indexStep(ctx: ToolContext, s: RagSource, t0: number): Promise<IndexOutcome> {
  let src = s;
  if (src.status === 'awaiting_ack') {
    const raw = await ctx.storage.text(pagesPath(ctx.uid, src.sha256));
    const parsed = parsePages(raw ? (JSON.parse(raw) as unknown) : null, { sha256: src.sha256, pageCount: src.pages });
    if (!parsed.ok) {
      await ctx.rag.update(src.id, { status: 'awaiting_text', error: parsed.problems.join('; ').slice(0, 900) });
      return { done: false, text: await uploadStep(ctx, src, parsed.problems) };
    }
    const chunks = chunkPages(parsed.value.pages);
    if (!chunks.length) {
      await ctx.rag.update(src.id, { status: 'failed', error: 'no text in any page (a scanned file without OCR?)' });
      return {
        done: false,
        text: `❌ “${src.title}” has no text in any page — it is probably scanned. Run scripts/source_pages.py with --ocr (Tesseract installed in the sandbox), upload pages.json again and call noema_source_index with reindex: true.`,
      };
    }
    const lang = ftsConfig(src.language);
    await ctx.rag.clearChunks(src.id);
    await ctx.rag.insertChunks(
      chunks.map(c => ({
        source_id: src.id,
        ord: c.ord,
        page_from: c.pageFrom,
        page_to: c.pageTo,
        heading: c.heading,
        content: c.text,
        tokens: c.tokens,
        lang,
      })),
    );
    const patch = {
      status: 'indexing' as const,
      chunker: CHUNKER,
      chunks: chunks.length,
      embedded: 0,
      chars: parsed.value.pages.reduce((a, p) => a + p.text.length, 0),
      embed_model: ctx.embedder?.model ?? null,
      embed_dims: ctx.embedder?.dims ?? null,
      error: null,
    };
    await ctx.rag.update(src.id, patch);
    src = { ...src, ...patch };
  }
  if (!ctx.embedder || !src.embed_model) {
    await ctx.rag.update(src.id, { status: 'ready', embed_model: null, embed_dims: null });
    return {
      done: true,
      text: `✅ “${src.title}” is indexed: ${String(src.chunks)} chunks, lexical (full-text) search only — the server has no Gemini key (NOEMA_GEMINI_API_KEY), so there are no embeddings. Search and reading work; meaning-based search will be added with reindex: true once the key is set.`,
    };
  }
  if (src.embed_model !== ctx.embedder.model)
    return {
      done: false,
      text: `“${src.title}” was being embedded with ${src.embed_model}, the server now uses ${ctx.embedder.model}: call noema_source_index with reindex: true to start again.`,
    };
  let embedded = await ctx.rag.countEmbedded(src.id);
  try {
    while (Date.now() - t0 < INDEX_BUDGET_MS) {
      const batch = await ctx.rag.unembedded(src.id, EMBED_BATCH);
      if (!batch.length) break;
      const vectors = await ctx.embedder.documents(
        batch.map(c => contextualText({ heading: c.heading, pageFrom: c.page_from, pageTo: c.page_to, text: c.content }, src.title)),
        t0 + INDEX_BUDGET_MS,
      );
      const lang = ftsConfig(src.language);
      await ctx.rag.setEmbeddings(batch.map((c, i) => ({ ...c, lang, embedding: vectors[i] ?? [] })));
      embedded += batch.length;
    }
  } catch (e) {
    const why = e instanceof EmbedError ? e.message : message(e);
    // its chunks are stored: it is usable now with full-text search (ADR 007 §7); the next call goes on embedding
    await ctx.rag.update(src.id, { status: 'ready', embedded, error: why.slice(0, 900) });
    return {
      done: false,
      text: `⏸ Embedding “${src.title}” paused at ${String(embedded)} of ${String(src.chunks)} chunks (${why.slice(0, 200)}). It is ready for full-text search and reading jobs already; meaning-based search covers the embedded chunks only. Call noema_source_index with sha256 "${src.sha256}" again later to finish the embeddings.`,
    };
  }
  const done = embedded >= src.chunks;
  await ctx.rag.update(src.id, { embedded, ...(done ? { status: 'ready', error: null } : {}) });
  return done
    ? {
        done: true,
        text: `✅ “${src.title}” is indexed: ${String(src.chunks)} chunks, hybrid search (full text + ${ctx.embedder.model} embeddings).`,
      }
    : {
        done: false,
        text: `⏳ “${src.title}”: ${String(embedded)} of ${String(src.chunks)} chunks embedded. Call noema_source_index with sha256 "${src.sha256}" again now to continue (each call goes on where the last one stopped). Lexical search already works.`,
      };
}

/** A job's source was indexed again since the job started (its text, chunks and their numbers may differ): the job is of the old
    text and no longer counts (ADR 008 §5) → why, or null. */
export const staleJobSource = (job: RagJob, s: RagSource): string | null => {
  const x = job.sources.find(y => y.id === s.id);
  return x && (x.revision ?? 1) !== s.revision
    ? `“${s.title}” was indexed again after job ${job.id} started, so this job is of its old text — start a new one with noema_source_job`
    : null;
};

/** A failure of the index's tables → the install hint; anything else → its message. */
export const ragFailure = (e: unknown): string => (notInstalled(e) ? INSTALL_HINT : message(e).slice(0, 300));
export const reportOf = (s: RagSource): ExtractionReport | null => {
  const r = s.extraction as Partial<ExtractionReport>;
  return Array.isArray(r.risks) ? (r as ExtractionReport) : null;
};
export { extractionReport };
