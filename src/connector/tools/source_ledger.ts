/* noema_source_ledger — the coverage ledger of a reading job (ADR 008): every chunk covered / out of scope (whole, range) or
   used / rejected (enrich), checked against what the job returned; close: true refuses while anything is open, then reports */
import { dispositionFor, gaps, itemRanges, jobReport, parseOrds, type LedgerEntry } from '../../features/rag/domain/index.ts';
import { argFlag, argStr, fail, text, type Tool } from '../tool.ts';
import { findSource, ragFailure, staleJobSource } from '../services/ragops.ts';

export const tool: Tool = {
  definition: {
    name: 'noema_source_ledger',
    description:
      'Record what you did with the chunks of a reading job (noema_source_job), then close it. Each entry: source, chunks ("0-14,17"), status and its justification — whole/range: covered (target: the chapter / section / exercise id of the pack that teaches it) or out_of_scope (reason: why it is left out); enrich: used (target: the lesson / section it went into) or rejected (reason). Only chunks the job returned to you (noema_source_read / noema_source_search with job_id) are accepted. Answers what is still open. close: true closes the job only when nothing is open and returns the REPORT — show it to the learner (what was left out and why; for enrich, the relevant excerpts that were found but not used).',
    inputSchema: {
      type: 'object',
      properties: {
        job_id: { type: 'string' },
        entries: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              source: { type: 'string', description: 'id or sha256 of the source' },
              chunks: { type: 'string', description: 'chunk numbers and ranges, e.g. "0-14,17"' },
              status: { type: 'string', enum: ['covered', 'out_of_scope', 'used', 'rejected'] },
              target: { type: 'string', description: 'covered / used: where it is taught (ids of the pack, or the lesson)' },
              reason: { type: 'string', description: 'out_of_scope / rejected: why (≥ 12 characters)' },
            },
            required: ['source', 'chunks', 'status'],
          },
        },
        close: { type: 'boolean', description: 'close the job (refused while chunks are unread or undecided)' },
      },
      required: ['job_id'],
    },
  },
  async handler(args, ctx) {
    const jobId = argStr(args, 'job_id');
    try {
      const job = jobId ? await ctx.rag.getJob(jobId) : null;
      if (!job) return fail(`no reading job "${jobId}" of this account (noema_source_job starts one)`);
      if (job.status === 'closed')
        return text(
          `Job ${job.id} is already closed (a closed ledger does not change).\n\n${job.report ?? ''}\n\nTo correct it, start a new job with noema_source_job for the same subject and sources: the gate of noema_finish_upload uses the NEWEST closed job of each source, so the new ledger replaces this one.`,
        );
      for (const x of job.sources) {
        const cur = await ctx.rag.get(x.id);
        const stale = cur ? staleJobSource(job, cur) : null;
        if (stale) return fail(stale);
      }
      const entries = Array.isArray(args['entries']) ? (args['entries'] as LedgerEntry[]) : [];
      const titles = new Map<string, string>();
      const problems: string[] = [];
      let saved = 0;
      for (const [i, e] of entries.entries()) {
        const s = await findSource(ctx, e.source);
        if (!s || !job.sources.some(x => x.id === s.id)) {
          problems.push(`entries[${String(i)}]: "${e.source}" is not a source of this job`);
          continue;
        }
        titles.set(s.id, s.title);
        const ords = parseOrds(e.chunks);
        if (!ords.ok) {
          problems.push(`entries[${String(i)}]: ${ords.problem}`);
          continue;
        }
        const d = dispositionFor(job.mode, e);
        if (!d.ok) {
          problems.push(`entries[${String(i)}]: ${d.problem}`);
          continue;
        }
        const target = d.value === 'covered' || d.value === 'used' ? (e.target ?? '').trim().slice(0, 300) : null;
        const reason = (e.reason ?? '').trim().slice(0, 600) || null;
        const took = await ctx.rag.decide(job.id, s.id, ords.value, { status: d.value, target, reason });
        saved += took.length;
        const left = ords.value.filter(o => !took.includes(o));
        if (left.length)
          problems.push(
            `entries[${String(i)}]: chunk(s) ${left.slice(0, 30).join(', ')}${left.length > 30 ? ', …' : ''} of “${s.title}” were not returned to you in this job yet — read them (noema_source_read with job_id) or find them (noema_source_search with job_id) first`,
          );
      }
      const items = await ctx.rag.items(job.id);
      for (const x of job.sources)
        if (!titles.has(x.id)) {
          const s = await ctx.rag.get(x.id);
          titles.set(x.id, s?.title ?? x.id);
        }
      const name = (id: string): string => `“${titles.get(id) ?? id}”`;
      const g = gaps(job.mode, items);
      const open =
        (g.unread.length ? `\n- unread: ${String(g.unread.length)} — ${itemRanges(g.unread, name)}` : '') +
        (g.undecided.length ? `\n- read but not decided: ${String(g.undecided.length)} — ${itemRanges(g.undecided, name)}` : '');
      const head = `${saved ? `Saved ${String(saved)} chunk disposition(s). ` : ''}Job ${job.id} (${job.mode}): ${String(g.done)} of ${String(g.total)} decided.`;
      const probs = problems.length ? `\n❌ Not saved:\n- ${problems.join('\n- ')}` : '';
      if (!argFlag(args, 'close'))
        return text(`${head}${probs}${open ? `\nStill open:${open}` : g.total ? '\nNothing is open: close it with close: true.' : ''}`);
      if (open || problems.length || (job.mode !== 'enrich' && !g.total) || (job.mode === 'enrich' && !g.total))
        return fail(
          `${head}${probs}\nThe job cannot close yet${open ? ` — still open:${open}` : g.total ? '' : ': nothing was decided (enrich: search with job_id first)'}`,
        );
      const r = jobReport(job.mode, job.goal, items, name);
      await ctx.rag.closeJob(job.id, r.text);
      return text(
        `✅ Job ${job.id} closed.${job.subject_id ? ` noema_finish_upload for "${job.subject_id}" will accept its sources (and checks that every covered target is in the pack).` : ''}\n\nREPORT — show it to the learner:\n${r.text}`,
      );
    } catch (e) {
      return fail(ragFailure(e));
    }
  },
};
