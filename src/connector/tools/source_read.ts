/* noema_source_read — the chunks of an indexed source in order (≤ 15 a call); within a job each one is logged as read */
import { argStr, fail, text, type Tool } from '../tool.ts';
import { findSource, ragFailure, showChunk, staleJobSource } from '../services/ragops.ts';
import type { RagSource } from '../services/rag.ts';

export const READ_MAX = 15;

export const tool: Tool = {
  definition: {
    name: 'noema_source_read',
    description:
      'Read an indexed source chunk by chunk, in order: chunks [from, from + count) with their pages and heading (≤ 15 a call, ~27 000 characters). With job_id (noema_source_job) every chunk returned is logged as read for that job — the ledger accepts only chunks you received. Start at a page with page instead of from. The answer ends with the next "from" and, in a job, how much is still unread.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'id or sha256 of the indexed source (optional in a job with one source)' },
        from: { type: 'integer', description: 'the first chunk (default 0)' },
        page: { type: 'integer', description: 'start at the first chunk of this page (instead of from)' },
        count: { type: 'integer', description: 'how many chunks (default 10, ≤ 15)' },
        job_id: { type: 'string', description: 'the reading job this is for' },
      },
    },
  },
  async handler(args, ctx) {
    try {
      const jobId = argStr(args, 'job_id');
      const job = jobId ? await ctx.rag.getJob(jobId) : null;
      if (jobId && !job) return fail(`no reading job "${jobId}" of this account`);
      if (job?.status === 'closed') return fail(`job ${job.id} is closed — start a new one with noema_source_job`);
      let s: RagSource | null = null;
      const ref = argStr(args, 'source');
      if (ref) s = await findSource(ctx, ref);
      else if (job && job.sources.length === 1) s = await ctx.rag.get(job.sources[0]?.id ?? '');
      if (!s) return fail(ref ? `no indexed source "${ref}"` : 'source: the id or sha256 of the indexed source');
      if (job && !job.sources.some(x => x.id === s.id)) return fail(`“${s.title}” is not a source of job ${job.id}`);
      const stale = job ? staleJobSource(job, s) : null;
      if (stale) return fail(stale);
      const count = typeof args['count'] === 'number' ? Math.max(1, Math.min(READ_MAX, args['count'])) : 10;
      let from = typeof args['from'] === 'number' ? Math.max(0, args['from']) : 0;
      if (typeof args['page'] === 'number') {
        const at = await ctx.rag.ordAtPage(s.id, args['page']);
        if (at === null) return fail(`“${s.title}” has no chunk at page ${String(args['page'])} (it has ${String(s.pages ?? '?')} pages)`);
        from = at;
      }
      const chunks = await ctx.rag.read(s.id, from, count);
      if (!chunks.length)
        return text(
          `“${s.title}” has ${String(s.chunks)} chunks (0–${String(s.chunks - 1)}): nothing from ${String(from)} on — the end of the source.`,
        );
      if (job)
        await ctx.rag.seen(
          job.id,
          chunks.map(c => ({ source_id: s.id, ord: c.ord, page_from: c.page_from, page_to: c.page_to, rank: null, score: null })),
        );
      const last = chunks[chunks.length - 1]?.ord ?? from;
      let tail =
        last + 1 < s.chunks
          ? `\n\n→ next: from ${String(last + 1)} (of ${String(s.chunks)} chunks)`
          : `\n\n→ the end of “${s.title}” (${String(s.chunks)} chunks).`;
      if (job) {
        const items = await ctx.rag.items(job.id);
        const scope = job.mode === 'enrich' ? items : items.filter(i => i.sourceId === s.id);
        const unread = scope.filter(i => !i.readAt).length,
          undecided = scope.filter(i => i.readAt && !i.status).length;
        tail += `\nJob ${job.id}: ${job.mode === 'enrich' ? '' : `${String(unread)} chunk(s) of this source still unread, `}${String(undecided)} read but not yet in the ledger (noema_source_ledger).`;
      }
      return text(`📖 “${s.title}” — chunks ${String(from)}–${String(last)}:\n\n${chunks.map(c => showChunk(c)).join('\n\n')}${tail}`);
    } catch (e) {
      return fail(ragFailure(e));
    }
  },
};
