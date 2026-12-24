/* noema_sources_indexed — the library of indexed sources this account can use (shared + its own; docs/RAG.md §7, ADR 009) */
import { argFlag, argStr, fail, text, type Tool } from '../tool.ts';
import { ragFailure, sourceLine } from '../services/ragops.ts';

export const tool: Tool = {
  definition: {
    name: 'noema_sources_indexed',
    description:
      'List the study sources already indexed on the noema-academy server (books, notes, slides — shared by every account, plus the learner\'s private ones): title, authors, language, pages, chunks, status, whether search is hybrid or lexical only, id and sha256. Call it FIRST whenever the learner attaches or names a source, or asks what the app already "knows": an indexed file needs no extraction or indexing again (compare the sha256), and a book on the topic may already be there to search (noema_source_search) or read (noema_source_read).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'words of the title, authors or file name (optional)' },
        mine: { type: 'boolean', description: 'only the sources this account indexed' },
        limit: { type: 'integer', description: 'at most this many (default 50, ≤ 200)' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  async handler(args, ctx) {
    try {
      const limit = typeof args['limit'] === 'number' ? Math.max(1, Math.min(200, args['limit'])) : 50;
      const list = await ctx.rag.list({ q: argStr(args, 'query'), mine: argFlag(args, 'mine'), limit });
      if (!list.length)
        return text(
          argStr(args, 'query') || argFlag(args, 'mine')
            ? "No indexed source matches. To index one: noema_source_index with the file's sha256."
            : "The library of indexed sources is empty. To index one: noema_source_index with the file's sha256.",
        );
      const ready = list.filter(s => s.status === 'ready').length;
      return text(
        `📚 ${String(list.length)} indexed source(s) (${String(ready)} ready)${list.length === limit ? ` — the first ${String(limit)}; narrow with query` : ''}:\n` +
          list.map(s => sourceLine(s, ctx.uid)).join('\n') +
          '\n\nThe learner sees the same list in the app (📚 Indexed sources, #/indexed-sources).',
      );
    } catch (e) {
      return fail(ragFailure(e));
    }
  },
};
