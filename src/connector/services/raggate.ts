/* The 20-page gate of noema_finish_upload / noema_save_pack (ADR 008 §5, src/features/rag/domain/gate.ts): the pack's NEW source
   files past 20 pages must be indexed and covered by a closed reading job for the subject, with every covered target in the pack. */
import {
  gateProblems,
  gateScope,
  packIds,
  RAG_GATE_SINCE,
  RAG_PAGE_THRESHOLD,
  type GateSource,
  type JobItem,
} from '../../features/rag/domain/index.ts';
import type { Pack } from '../engine/api.ts';
import type { ToolContext } from '../tool.ts';
import { notInstalled } from './rag.ts';

/** null: the save may go on; else why it may not (the text the tool answers). */
export async function ragGate(ctx: ToolContext, sid: string, p: Pack): Promise<string | null> {
  const files: GateSource[] = (p.sources?.sources ?? [])
    .filter(s => s.file || s.fileName)
    .map(s => ({ id: s.id, sha256: s.sha256, pageCount: s['pageCount'], size: s.size, mime: s.mime, file: s.fileName ?? s.file }));
  if (!files.length) return null;
  const had: Record<string, { added?: string }> = await ctx.sourceFiles.of(sid).catch(() => ({}));
  const before = new Set(
    Object.entries(had)
      .filter(([, m]) => typeof m.added === 'string' && m.added < RAG_GATE_SINCE)
      .map(([k]) => k),
  );
  const scope = gateScope(files, before);
  if (!scope.required) return null;
  try {
    const shas = scope.sources.map(s => (s.sha256 ?? '').toLowerCase()).filter(Boolean);
    const found = await ctx.rag.byShas(shas);
    const indexed = new Map([...found].map(([sha, s]) => [sha, { id: s.id, status: s.status }]));
    const revision = new Map([...found.values()].map(s => [s.id, s.revision]));
    // each source counts with its NEWEST closed job of its current text (a newer ledger replaces an older one; a job of an
    // earlier revision — the source was indexed again since — no longer counts), and only the targets of those jobs are checked
    const covering = new Map<string, string[]>();
    const chosen = new Map<string, { mode: string; items: JobItem[] }>();
    for (const { job, items } of await ctx.rag.closedJobs(sid))
      // newest first
      for (const x of job.sources) {
        if (covering.has(x.id) || !revision.has(x.id) || (x.revision ?? 1) !== revision.get(x.id)) continue;
        covering.set(x.id, [job.id]);
        chosen.set(job.id, { mode: job.mode, items });
      }
    const targets: string[] = [];
    for (const [jobId, { mode, items }] of chosen)
      if (mode !== 'enrich')
        for (const i of items) if (i.status === 'covered' && i.target && covering.get(i.sourceId)?.[0] === jobId) targets.push(i.target);
    const problems = gateProblems(scope, indexed, { covering, targets }, packIds(p));
    if (!problems.length) return null;
    return (
      `The pack is valid, but its new source files have ${String(scope.pages)} pages together (more than ${String(RAG_PAGE_THRESHOLD)}), so they must go through the index of sources first (docs/RAG.md §5) — the subject is NOT saved yet:\n- ${problems.join('\n- ')}\n\n` +
      `How: noema_source_index for each file (sha256 as in the pack), tell the learner the extraction report, then noema_source_job (subject_id "${sid}", mode whole / range / enrich as the learner wants), read or search with its job_id, record every chunk in noema_source_ledger and close it. Then call this tool again.`
    );
  } catch (e) {
    if (notInstalled(e)) return null; // the index is not installed on this project yet (cloud/supabase.sql §20): no gate until it is
    throw e;
  }
}
