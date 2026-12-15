/* noema_source_search — hybrid search (full text + embeddings, fused by RRF) over indexed sources; in a job, hits are candidates */
import { argStr, fail, text, type Tool } from '../tool.ts';
import { findSource, ragFailure, showChunk, staleJobSource } from '../services/ragops.ts';
import { EmbedError } from '../services/embed.ts';
import type { RagSource } from '../services/rag.ts';

export const SEARCH_MAX = 20;

export const tool: Tool = {
  definition: {
    name: 'noema_source_search',
    description:
      "Search indexed sources for a topic, concept, term or question: hybrid retrieval — full-text search in the source's language (exact terms, codes, names) and meaning-based search (Gemini embeddings), fused by reciprocal rank — returning whole chunks with their pages and heading. Use several phrasings for one need (the learner's words, the book's terms). Without sources: every source of the job, else every READY source this account can see. With job_id each hit is logged as received and, in an enrich job, becomes a candidate that the ledger must decide (used / rejected).",
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        sources: { type: 'array', items: { type: 'string' }, description: 'ids or sha256 of indexed sources (optional)' },
        job_id: { type: 'string' },
        limit: { type: 'integer', description: 'hits (default 8, ≤ 20)' },
      },
      required: ['query'],
    },
    annotations: { readOnlyHint: false },
  },
  async handler(args, ctx) {
    const q = argStr(args, 'query').slice(0, 500);
    if (!q) return fail('query: what to look for');
    try {
      const jobId = argStr(args, 'job_id');
      const job = jobId ? await ctx.rag.getJob(jobId) : null;
      if (jobId && !job) return fail(`no reading job "${jobId}" of this account`);
      if (job?.status === 'closed') return fail(`job ${job.id} is closed — start a new one with noema_source_job`);
      const refs = Array.isArray(args['sources']) ? (args['sources'] as unknown[]).map(x => String(x).trim()).filter(Boolean) : [];
      let srcs: RagSource[] = [];
      if (refs.length) {
        for (const r of refs) {
          const s = await findSource(ctx, r);
          if (!s) return fail(`no indexed source "${r}" (noema_sources_indexed)`);
          srcs.push(s);
        }
      } else if (job) srcs = (await Promise.all(job.sources.map(x => ctx.rag.get(x.id)))).filter((s): s is RagSource => s !== null);
      else srcs = await ctx.rag.list({ ready: true });
      if (job) {
        srcs = srcs.filter(s => job.sources.some(x => x.id === s.id));
        for (const s of srcs) {
          const stale = staleJobSource(job, s);
          if (stale) return fail(stale);
        }
      }
      if (!srcs.length) return fail('no indexed source to search (noema_sources_indexed; noema_source_index indexes one)');
      const limit = typeof args['limit'] === 'number' ? Math.max(1, Math.min(SEARCH_MAX, args['limit'])) : 8;
      let embedding: number[] | null = null,
        note = '';
      const semantic = srcs.some(s => s.embed_model && s.embed_model === ctx.embedder?.model);
      if (ctx.embedder && semantic)
        try {
          embedding = await ctx.embedder.query(q);
        } catch (e) {
          note = `\n(meaning-based search unavailable now: ${e instanceof EmbedError ? e.message.slice(0, 120) : 'error'} — these are full-text hits only)`;
        }
      else if (!semantic) note = '\n(full-text search only: these sources have no embeddings on this server)';
      const hits = await ctx.rag.search({ q, embedding, model: ctx.embedder?.model ?? null, sources: srcs.map(s => s.id), limit });
      if (job && hits.length)
        await ctx.rag.seen(
          job.id,
          hits.map((h, i) => ({
            source_id: h.source_id,
            ord: h.ord,
            page_from: h.page_from,
            page_to: h.page_to,
            rank: i + 1,
            score: h.score,
          })),
        );
      if (!hits.length)
        return text(
          `No chunk matches “${q}” in ${srcs.map(s => `“${s.title}”`).join(', ')}. Try other words (the book's own terms, a synonym, the other language).${note}`,
        );
      const title = new Map(srcs.map(s => [s.id, s.title]));
      const how = (lr: number | null, sr: number | null): string =>
        [lr ? `text #${String(lr)}` : '', sr ? `meaning #${String(sr)}` : ''].filter(Boolean).join(', ');
      return text(
        `🔎 “${q}” — ${String(hits.length)} hit(s)${job ? ` (logged in job ${job.id}${job.mode === 'enrich' ? ' as candidates: decide each in noema_source_ledger' : ''})` : ''}:${note}\n\n` +
          hits
            .map(
              (h, i) =>
                `${String(i + 1)}. ${srcs.length > 1 ? `“${title.get(h.source_id) ?? h.source_id}” (${h.source_id}) ` : ''}${showChunk(h, ` · ${how(h.lexical_rank, h.semantic_rank)}`)}`,
            )
            .join('\n\n'),
      );
    } catch (e) {
      return fail(ragFailure(e));
    }
  },
};
