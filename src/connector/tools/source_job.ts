/* noema_source_job — start a reading job over indexed sources (ADR 008): whole · range · enrich, the goal, the subject it is for */
import { ID_RE } from '../util.ts';
import { JOB_MODES, type JobMode } from '../../features/rag/domain/index.ts';
import { argStr, fail, text, type Tool } from '../tool.ts';
import { findSource, ragFailure } from '../services/ragops.ts';
import type { RagJob, RagSource } from '../services/rag.ts';
import { loadCorpus, scopeBlock, sourceFile, writeSourceFile } from '../services/corpus.ts';
import { excluded, type Corpus } from '../../features/corpus/domain/index.ts';

const READ_MAX = 15;

export const tool: Tool = {
  after:
    'Returns the job id and the plan: read with noema_source_read / search with noema_source_search (both with job_id, which logs what you received), record each chunk in noema_source_ledger, close it there.',
  definition: {
    name: 'noema_source_job',
    description:
      'Start a READING JOB over indexed sources — required (with a closed ledger) before noema_finish_upload saves a pack whose new sources pass 20 pages. Pick the mode from what the learner wants: "whole" — a subject or Roadmap step from the whole source (every chunk must be read and then covered or set aside with a reason); "range" — the same for some pages (ranges); "enrich" — find what helps existing lessons (search; every relevant excerpt found must be used or rejected with a reason, and unused relevant ones are reported to the learner). Give subject_id when the result is a pack.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: [...JOB_MODES] },
        sources: { type: 'array', items: { type: 'string' }, description: 'the indexed sources: id or sha256 (noema_sources_indexed)' },
        ranges: {
          type: 'array',
          description: 'mode range: the pages to cover, per source',
          items: {
            type: 'object',
            properties: { source: { type: 'string' }, from_page: { type: 'integer' }, to_page: { type: 'integer' } },
            required: ['source', 'from_page', 'to_page'],
          },
        },
        goal: { type: 'string', description: 'what the learner asked for, in one or two sentences (enrich: which lessons, which topics)' },
        subject_id: {
          type: 'string',
          description: 'the subject (pack id) this job is for — required for the 20-page gate of noema_finish_upload',
        },
        corpus_id: {
          type: 'string',
          description:
            'a survey job of a corpus (noema_corpus): mode whole or range, no subject_id; its ledger targets name the digest parts',
        },
      },
      required: ['mode', 'sources'],
    },
  },
  async handler(args, ctx) {
    const mode = argStr(args, 'mode') as JobMode;
    if (!JOB_MODES.includes(mode)) return fail(`mode: ${JOB_MODES.join(' | ')}`);
    const refs = Array.isArray(args['sources']) ? (args['sources'] as unknown[]).map(x => String(x).trim()).filter(Boolean) : [];
    if (!refs.length) return fail('sources: at least one indexed source (id or sha256 — noema_sources_indexed)');
    const sid = argStr(args, 'subject_id');
    if (sid && !ID_RE.test(sid)) return fail('subject_id: lowercase letters, digits, hyphens');
    let goal = argStr(args, 'goal').slice(0, 2000);
    const cid = argStr(args, 'corpus_id');
    let corpus: Corpus | null = null;
    if (cid) {
      corpus = await loadCorpus(ctx, cid).catch(() => null);
      if (!corpus) return fail(`no corpus "${cid}" in this account (noema_corpus action status lists them)`);
      const q = scopeBlock(corpus);
      if (q) return text(q);
      if (mode === 'enrich') return fail('a survey job of a corpus is mode whole (every chunk) or range (the pages in scope)');
      if (sid) return fail('a survey job of a corpus has no subject_id: it ends in a digest, not a pack');
      goal = `survey of corpus ${corpus.id} “${corpus.title}”${goal ? ` — ${goal}` : ''}`.slice(0, 2000);
    }
    if (mode === 'enrich' && goal.length < 10)
      return fail('mode enrich needs goal: which lessons are enriched and with what (it goes into the report)');
    try {
      const found: RagSource[] = [];
      for (const r of refs) {
        const s = await findSource(ctx, r);
        if (!s) return fail(`no indexed source "${r}" — noema_sources_indexed lists them; noema_source_index indexes a new one`);
        if (s.status !== 'ready')
          return fail(`“${s.title}” is not ready yet (${s.status}): finish noema_source_index with sha256 "${s.sha256}" first`);
        if (corpus && !corpus.sources.some(x => x.id === s.id)) return fail(`“${s.title}” is not a source of corpus ${corpus.id}`);
        if (corpus && excluded(corpus.scope, s.id)) return fail(`“${s.title}” is excluded by the learner’s scope: it is not read`);
        if (!found.some(x => x.id === s.id)) found.push(s);
      }
      const rangeArgs = Array.isArray(args['ranges']) ? (args['ranges'] as { source: string; from_page: number; to_page: number }[]) : [];
      if (rangeArgs.length && mode !== 'range')
        return fail(
          `ranges belong to mode range: a ${mode} job covers ${mode === 'whole' ? 'every page of its sources' : 'what its searches find'} (use mode range for some pages)`,
        );
      const ranges = new Map<string, { from: number; to: number }>();
      for (const r of rangeArgs) {
        const s = await findSource(ctx, r.source);
        const of = s ? found.find(x => x.id === s.id) : undefined;
        if (!of) return fail(`ranges: "${r.source}" is not one of the job's sources`);
        if (!Number.isSafeInteger(r.from_page) || !Number.isSafeInteger(r.to_page) || r.from_page < 1 || r.to_page < r.from_page)
          return fail(`ranges: ${r.source} ${String(r.from_page)}–${String(r.to_page)} is not a page range`);
        ranges.set(of.id, { from: r.from_page, to: r.to_page });
      }
      if (mode === 'range' && !ranges.size) return fail('mode range needs ranges: [{source, from_page, to_page}] (or use mode whole)');
      const sources: RagJob['sources'] = found.map(s => ({
        id: s.id,
        from_page: ranges.get(s.id)?.from ?? null,
        to_page: ranges.get(s.id)?.to ?? null,
        revision: s.revision,
      }));
      const job = await ctx.rag.createJob({ mode, goal, subject_id: sid || null, sources });
      // each source of a corpus keeps the list of its survey jobs (one file per source: parallel workers never share one)
      if (corpus)
        for (const s of found) {
          const f = await sourceFile(ctx, corpus.id, s.id);
          await writeSourceFile(ctx, corpus.id, s.id, { ...f, jobs: [...f.jobs, job.id] });
        }
      const lines: string[] = [];
      let total = 0;
      if (mode !== 'enrich')
        for (const s of found) {
          const r = ranges.get(s.id);
          const n = await ctx.rag.scopeJob(job.id, s.id, r?.from ?? null, r?.to ?? null);
          const first = r ? await ctx.rag.ordAtPage(s.id, r.from) : 0;
          total += n;
          lines.push(
            `- “${s.title}” (${s.id}): ${String(n)} chunks${r ? `, pages ${String(r.from)}–${String(r.to)}, starting at chunk ${String(first ?? 0)}` : ''}`,
          );
        }
      else
        for (const s of found)
          lines.push(`- “${s.title}” (${s.id}): ${String(s.chunks)} chunks, ${s.embed_model ? 'hybrid' : 'lexical'} search`);
      const plan =
        mode === 'enrich'
          ? `Plan (enrich):\n1. Read the lessons being enriched first and list their concepts, examples and gaps.\n2. For each, call noema_source_search with job_id "${job.id}" (several phrasings: the learner's words, the book's terms, a definition). Every hit becomes a CANDIDATE of this job.\n3. Read around a good hit with noema_source_read (job_id, from: its chunk − 1) when you need the context.\n4. Record every candidate in noema_source_ledger: used (target: the lesson / section it goes into) or rejected (reason).\n5. Close it with noema_source_ledger close: true and show the learner its report — including the relevant excerpts that were found but not used.`
          : `Plan (${mode}): ${String(total)} chunks to read, ≈ ${String(Math.ceil(total / READ_MAX))} calls of noema_source_read (job_id "${job.id}", source, from, count ≤ ${String(READ_MAX)}), in order. After each batch (or chapter), record in noema_source_ledger which chunks you COVERED (target: the chapter / section / exercise id of the pack that teaches it) and which are OUT_OF_SCOPE (reason: preface, index, bibliography, a topic outside the goal …). The ledger refuses chunks you have not received. Close it with close: true when every chunk is decided, and show the learner the report.${sid ? ` noema_finish_upload for "${sid}" needs it closed.` : ''}${corpus ? ` This is a SURVEY of corpus ${corpus.id}: a covered chunk's target is the digest part it goes into (its title); front matter, indexes and references are out_of_scope with a reason. Once closed, noema_corpus action digest_save for each source.` : ''}`;
      return text(
        `🧾 Reading job ${job.id} (${mode})${sid ? ` for subject "${sid}"` : ''}${goal ? ` — ${goal}` : ''}:\n${lines.join('\n')}\n\n${plan}`,
      );
    } catch (e) {
      return fail(ragFailure(e));
    }
  },
};
