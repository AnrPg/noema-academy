/* noema_source_index — index ONE source once, on the server (docs/RAG.md §3, ADR 007): text → extraction report → chunks →
   embeddings, each call continuing where the last stopped; a file indexed before (by anyone, when shared) is ready at once. */
import { extractionReport, ftsConfig, parsePages } from '../../features/rag/domain/index.ts';
import { argFlag, argStr, fail, text, type Tool } from '../tool.ts';
import { indexStep, pagesPath, ragFailure, reportOf, reportText, SHA_RE, sourceLine, uploadStep } from '../services/ragops.ts';

export const tool: Tool = {
  definition: {
    name: 'noema_source_index',
    description:
      'Index ONE study source (a book, notes, slides — a file the learner attached) on the noema-academy server, once and for good, so it can be searched (noema_source_search) and read chunk by chunk (noema_source_read). REQUIRED before building or enriching lessons when the attached sources together have more than 20 pages (noema_finish_upload refuses otherwise). First check noema_sources_indexed: the file may be indexed already. Call it with the file\'s sha256 (+ title, filename, pages, language the first time) and follow each answer: (1) it gives the command that extracts the text in your sandbox (scripts/source_pages.py) and uploads pages.json; (2) it returns the EXTRACTION REPORT — scanned pages, tables, figures, what may be lost — which you MUST tell the learner before going on, then call again with acknowledged: true; (3) it chunks and embeds; call again while it says "call again" until it is ✅ ready. Indexed sources are kept and shared with every account (visibility "private" keeps one to yours).',
    inputSchema: {
      type: 'object',
      properties: {
        sha256: {
          type: 'string',
          description:
            "the SHA-256 of the file (64 hex characters; source_pages.py prints it; make_pack.py records it as the source's sha256)",
        },
        title: { type: 'string', description: 'the first call: the title of the book / document' },
        filename: { type: 'string', description: 'the first call: the file name' },
        pages: { type: 'integer', description: 'the first call: its pages (a PDF), or its page equivalents (source_pages.py prints them)' },
        language: {
          type: 'string',
          description: 'the first call: its main language, ISO 639-1 (el, en, ru, de, fr …) — it decides the full-text stemming',
        },
        authors: { type: 'string' },
        license: {
          type: 'string',
          description: 'its licence if known: public-domain, cc-by, cc-by-sa, own-notes, publisher … (default unknown)',
        },
        visibility: {
          type: 'string',
          enum: ['shared', 'private'],
          description: 'shared (default): every account may use the index; private: only yours. Also changes it later (owner only).',
        },
        bytes: { type: 'integer' },
        mime: { type: 'string' },
        acknowledged: { type: 'boolean', description: 'true once you have told the learner what the extraction report says' },
        reindex: { type: 'boolean', description: 'start again from step 1 (a better extraction, OCR, or embeddings added)' },
        delete: { type: 'boolean', description: 'remove this source and its chunks from the index (owner only)' },
      },
      required: ['sha256'],
    },
  },
  async handler(args, ctx) {
    const t0 = Date.now();
    const sha = argStr(args, 'sha256').toLowerCase();
    if (!SHA_RE.test(sha))
      return fail(
        "sha256: the 64 hexadecimal characters of the file's SHA-256 (python3 scripts/source_pages.py FILE prints it; sha256sum FILE)",
      );
    try {
      let s = await ctx.rag.bySha(sha);
      if (!s) {
        const title = argStr(args, 'title'),
          filename = argStr(args, 'filename');
        if (!title || !filename) return fail('A new source: give title and filename (and pages, language) with its sha256.');
        const language = (argStr(args, 'language') || 'en').toLowerCase();
        const vis = argStr(args, 'visibility') === 'private' ? 'private' : 'shared';
        const n = (k: string): number | undefined => {
          const v = args[k];
          return typeof v === 'number' && v > 0 ? v : undefined;
        };
        const pages = n('pages'),
          bytes = n('bytes');
        s = await ctx.rag.create({
          sha256: sha,
          title: title.slice(0, 300),
          language,
          lang: ftsConfig(language),
          visibility: vis,
          license: (argStr(args, 'license') || 'unknown').slice(0, 120),
          filename: filename.slice(0, 300),
          ...(argStr(args, 'authors') ? { authors: argStr(args, 'authors').slice(0, 300) } : {}),
          ...(argStr(args, 'mime') ? { mime: argStr(args, 'mime').slice(0, 120) } : {}),
          ...(pages ? { pages: Math.min(pages, 5000) } : {}),
          ...(bytes ? { bytes } : {}),
        });
        return text(await uploadStep(ctx, s));
      }
      if (s.owner !== ctx.uid) {
        if (s.status === 'ready')
          return text(
            `✅ Already indexed — shared by ${s.owner_name || 'another account'}; nothing to do. Use it with noema_source_search / noema_source_read / noema_source_job (source "${s.id}").\n${sourceLine(s, ctx.uid)}`,
          );
        return text(
          `⏳ This file is being indexed by ${s.owner_name || 'another account'} (${s.status}). Use it when it is ready (noema_sources_indexed), or, to index your own copy now, ask its owner — or call again later.`,
        );
      }
      if (argFlag(args, 'delete')) {
        await ctx.rag.remove(s.id);
        await ctx.storage.remove([pagesPath(ctx.uid, sha)]).catch(() => undefined);
        return text(`🗑 “${s.title}” and its ${String(s.chunks)} chunks were removed from the index.`);
      }
      const vis = argStr(args, 'visibility');
      const patch = {
        ...(vis && vis !== s.visibility ? { visibility: vis === 'private' ? ('private' as const) : ('shared' as const) } : {}),
        ...(argStr(args, 'license') && argStr(args, 'license') !== s.license ? { license: argStr(args, 'license').slice(0, 120) } : {}),
        ...(argStr(args, 'authors') && argStr(args, 'authors') !== s.authors ? { authors: argStr(args, 'authors').slice(0, 300) } : {}),
        ...(argStr(args, 'title') && argStr(args, 'title') !== s.title ? { title: argStr(args, 'title').slice(0, 300) } : {}),
      };
      if (Object.keys(patch).length) {
        await ctx.rag.update(s.id, patch);
        s = { ...s, ...patch };
      }
      if (argFlag(args, 'reindex')) {
        await ctx.rag.clearChunks(s.id);
        await ctx.rag.update(s.id, { status: 'awaiting_text', chunks: 0, embedded: 0, embed_model: null, embed_dims: null, error: null });
        s = { ...s, status: 'awaiting_text', chunks: 0, embedded: 0, revision: s.revision + 1 };
        // a fresh upload link: a better extraction (OCR) replaces pages.json; to keep the text (only add embeddings) call again
        return text(
          (await uploadStep(ctx, s)) +
            `\n\nTo index the SAME text again (for example only to add embeddings), skip the upload and just call noema_source_index with sha256 "${sha}" again. Reading jobs of the old text no longer count: start new ones once it is ready.`,
        );
      }
      if (s.status === 'awaiting_text' || s.status === 'failed') {
        const raw = await ctx.storage.text(pagesPath(ctx.uid, sha));
        if (raw === null) return text(await uploadStep(ctx, s));
        let data: unknown = null;
        try {
          data = JSON.parse(raw);
        } catch {
          return text(await uploadStep(ctx, s, ['pages.json is not valid JSON']));
        }
        const parsed = parsePages(data, { sha256: sha, pageCount: s.pages });
        if (!parsed.ok) return text(await uploadStep(ctx, s, parsed.problems));
        const report = extractionReport(parsed.value);
        await ctx.rag.update(s.id, {
          status: 'awaiting_ack',
          pages: parsed.value.pageCount,
          chars: report.chars,
          extraction: { ...report },
          error: null,
        });
        s = { ...s, status: 'awaiting_ack', pages: parsed.value.pageCount };
        return text(
          `📋 Step 2 of 3. ${reportText(s, report)}\n\n` +
            `BEFORE indexing: tell the learner, in their language and in plain words, what this report says — which pages are scanned and need OCR, where tables and figures may lose content — and what you will do about it (OCR first, or go on and read those pages in the original). Then call noema_source_index with sha256 "${sha}" and acknowledged: true.`,
        );
      }
      if (s.status === 'awaiting_ack' && !argFlag(args, 'acknowledged')) {
        const r = reportOf(s);
        return text(
          `📋 Waiting for acknowledged: true.${r ? '\n' + reportText(s, r) : ''}\n\nTell the learner what this report says first, then call noema_source_index with sha256 "${sha}" and acknowledged: true.`,
        );
      }
      if (s.status === 'ready' && s.embed_model && s.embedded < s.chunks && ctx.embedder) return text((await indexStep(ctx, s, t0)).text); // embeddings paused earlier (a quota, an outage): go on
      if (s.status === 'ready')
        return text(
          `✅ Indexed and ready.\n${sourceLine(s, ctx.uid)}${!s.embed_model && ctx.embedder ? '\nLexical search only: call with reindex: true to add embeddings (meaning-based search).' : ''}`,
        );
      const out = await indexStep(ctx, s, t0);
      return text(out.text);
    } catch (e) {
      return fail(ragFailure(e));
    }
  },
};
