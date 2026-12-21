/* An in-memory index of sources for the connector's tests: the same RagStore as services/rag.ts, with the rules of
   cloud/supabase.sql §20 that the tools rely on (shared or mine, one shared copy per file, read_at before a disposition, the
   best rank kept, hybrid search fused by RRF) — and a deterministic embedder. */
import { cosine, normalize, rrf, type JobItem } from '../../features/rag/domain/index.ts';
import type { Embedder } from '../services/embed.ts';
import type { RagChunk, RagJob, RagSource, RagStore, SearchHit } from '../services/rag.ts';

export interface FakeRag {
  store: (uid: string) => RagStore;
  sources: Map<string, RagSource>;
  chunks: Map<string, (RagChunk & { embedding: number[] | null })[]>;
  jobs: Map<string, RagJob & { user: string }>;
  items: Map<string, (JobItem & { score: number | null })[]>;
}

/** a chunk's own columns (no embedding, no lang) */
const plain = (c: RagChunk): RagChunk => ({
  source_id: c.source_id,
  ord: c.ord,
  page_from: c.page_from,
  page_to: c.page_to,
  heading: c.heading,
  content: c.content,
  tokens: c.tokens,
});
const words = (t: string): string[] => (t.toLowerCase().match(/[\p{L}\p{N}-]{2,}/gu) ?? []).map(w => w.slice(0, 6));

export function fakeRag(): FakeRag {
  const sources = new Map<string, RagSource>(),
    chunks = new Map<string, (RagChunk & { embedding: number[] | null })[]>(),
    jobs = new Map<string, RagJob & { user: string }>(),
    items = new Map<string, (JobItem & { score: number | null })[]>();
  let n = 0;
  const id = (): string => {
    n++;
    return globalThis.crypto.randomUUID();
  };
  const now = (): string => new Date(Date.now() + n).toISOString();
  const store = (uid: string): RagStore => {
    const visible = (s: RagSource): boolean => s.visibility === 'shared' || s.owner === uid;
    const mine = (sid: string): RagSource => {
      const s = sources.get(sid);
      if (!s || s.owner !== uid) throw new Error('rls: not the owner');
      return s;
    };
    const pick = (list: RagSource[]): RagSource | null =>
      list.find(s => s.owner === uid) ?? list.find(s => s.visibility === 'shared') ?? null;
    const st: RagStore = {
      bySha: sha => Promise.resolve(pick([...sources.values()].filter(s => s.sha256 === sha && visible(s)))),
      byShas(shas) {
        const out = new Map<string, RagSource>();
        for (const sha of shas) {
          const s = pick([...sources.values()].filter(x => x.sha256 === sha && visible(x)));
          if (s) out.set(sha, s);
        }
        return Promise.resolve(out);
      },
      get: sid => Promise.resolve([sources.get(sid)].find(s => s && visible(s)) ?? null),
      list: o =>
        Promise.resolve(
          [...sources.values()]
            .filter(s => visible(s) && (!o.mine || s.owner === uid) && (!o.ready || s.status === 'ready'))
            .filter(s => !o.q || `${s.title} ${s.authors ?? ''} ${s.filename ?? ''}`.toLowerCase().includes(o.q.toLowerCase()))
            .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
            .slice(0, o.ready ? undefined : (o.limit ?? 50)),
        ),
      create(row) {
        if (row.visibility === 'shared' && [...sources.values()].some(s => s.sha256 === row.sha256 && s.visibility === 'shared'))
          return Promise.reject(new Error('duplicate key: shared'));
        if ([...sources.values()].some(s => s.sha256 === row.sha256 && s.owner === uid))
          return Promise.reject(new Error('duplicate key: mine'));
        const s: RagSource = {
          id: id(),
          owner: uid,
          owner_name: uid,
          authors: null,
          filename: null,
          mime: null,
          bytes: null,
          pages: null,
          chars: null,
          extraction: {},
          status: 'awaiting_text',
          chunker: null,
          chunks: 0,
          embedded: 0,
          embed_model: null,
          embed_dims: null,
          error: null,
          revision: 1,
          created_at: now(),
          updated_at: now(),
          ...row,
        };
        sources.set(s.id, s);
        return Promise.resolve({ ...s });
      },
      update(sid, patch) {
        const old = mine(sid);
        // the guard trigger of §20: back to step 1 → a new revision
        const revision = old.revision + (patch.status === 'awaiting_text' && old.status !== 'awaiting_text' ? 1 : 0);
        sources.set(sid, { ...old, ...patch, revision, updated_at: now() });
        return Promise.resolve();
      },
      remove(sid) {
        mine(sid);
        sources.delete(sid);
        chunks.delete(sid);
        return Promise.resolve();
      },
      clearChunks(sid) {
        mine(sid);
        chunks.delete(sid);
        return Promise.resolve();
      },
      insertChunks(list) {
        for (const c of list) {
          mine(c.source_id);
          const arr = chunks.get(c.source_id) ?? [];
          arr[c.ord] = { ...plain(c), embedding: null };
          chunks.set(c.source_id, arr);
        }
        return Promise.resolve();
      },
      unembedded: (sid, limit) =>
        Promise.resolve(
          (chunks.get(sid) ?? [])
            .filter(c => !c.embedding)
            .slice(0, limit)
            .map(plain),
        ),
      setEmbeddings(list) {
        for (const c of list) {
          mine(c.source_id);
          const x = chunks.get(c.source_id)?.[c.ord];
          if (x) x.embedding = [...c.embedding];
        }
        return Promise.resolve();
      },
      countEmbedded: sid => Promise.resolve((chunks.get(sid) ?? []).filter(c => c.embedding).length),
      read: (sid, from, count) =>
        Promise.resolve(
          (chunks.get(sid) ?? [])
            .filter(c => c.ord >= from)
            .slice(0, count)
            .map(plain),
        ),
      headings: sid =>
        Promise.resolve(
          (chunks.get(sid) ?? []).map(c => ({
            source_id: c.source_id,
            ord: c.ord,
            page_from: c.page_from,
            page_to: c.page_to,
            heading: c.heading,
          })),
        ),
      ordAtPage: (sid, page) => Promise.resolve((chunks.get(sid) ?? []).find(c => c.page_to >= page)?.ord ?? null),
      search(o) {
        const pool = o.sources.flatMap(sid => {
          const s = sources.get(sid);
          return s && visible(s) ? (chunks.get(sid) ?? []).map(c => ({ c, s })) : [];
        });
        const qw = new Set(words(o.q));
        const lexical = pool
          .map(x => ({ x, n: words(x.c.heading + ' ' + x.c.content).filter(w => qw.has(w)).length }))
          .filter(y => y.n > 0)
          .sort((a, b) => b.n - a.n || a.x.c.ord - b.x.c.ord)
          .map(y => y.x);
        const q = o.embedding ? normalize([...o.embedding]) : null;
        const semantic = q
          ? pool
              .filter(x => x.c.embedding && x.s.embed_model === o.model)
              .map(x => ({ x, d: cosine(q, x.c.embedding ?? []) }))
              .sort((a, b) => b.d - a.d)
              .map(y => y.x)
          : [];
        const fused = rrf([lexical, semantic], x => `${x.c.source_id}:${String(x.c.ord)}`);
        return Promise.resolve(
          fused.slice(0, o.limit).map((f): SearchHit => ({
            ...plain(f.item.c),
            score: f.score,
            lexical_rank: f.ranks[0] ?? null,
            semantic_rank: f.ranks[1] ?? null,
          })),
        );
      },
      createJob(j) {
        const job = { id: id(), status: 'open' as const, report: null, created_at: now(), closed_at: null, user: uid, ...j };
        jobs.set(job.id, job);
        items.set(job.id, []);
        return Promise.resolve({ ...job });
      },
      getJob: jid => Promise.resolve([jobs.get(jid)].find(j => j?.user === uid) ?? null),
      scopeJob(jid, sid, lo, hi) {
        const list = items.get(jid) ?? [];
        let added = 0;
        for (const c of chunks.get(sid) ?? []) {
          if ((lo !== null && c.page_to < lo) || (hi !== null && c.page_from > hi)) continue;
          if (list.some(i => i.sourceId === sid && i.ord === c.ord)) continue;
          list.push({
            sourceId: sid,
            ord: c.ord,
            pageFrom: c.page_from,
            pageTo: c.page_to,
            readAt: null,
            rank: null,
            status: null,
            target: null,
            reason: null,
            score: null,
          });
          added++;
        }
        return Promise.resolve(added);
      },
      seen(jid, list) {
        const job = jobs.get(jid);
        if (job?.user !== uid || job.status !== 'open') return Promise.resolve();
        const arr = items.get(jid) ?? [];
        for (const x of list) {
          const i = arr.findIndex(y => y.sourceId === x.source_id && y.ord === x.ord);
          if (i < 0 && job.mode !== 'enrich') continue; // whole / range: only the chunks of its scope
          const had = i >= 0 ? arr[i] : undefined;
          const rank = had?.rank == null ? x.rank : x.rank == null ? had.rank : Math.min(had.rank, x.rank);
          const row = {
            sourceId: x.source_id,
            ord: x.ord,
            pageFrom: x.page_from,
            pageTo: x.page_to,
            readAt: had?.readAt ?? now(),
            rank,
            status: had?.status ?? null,
            target: had?.target ?? null,
            reason: had?.reason ?? null,
            score: Math.max(had?.score ?? 0, x.score ?? 0),
          };
          if (i >= 0) arr[i] = row;
          else arr.push(row);
        }
        return Promise.resolve();
      },
      items: jid =>
        Promise.resolve(
          (items.get(jid) ?? [])
            .map(i => ({
              sourceId: i.sourceId,
              ord: i.ord,
              pageFrom: i.pageFrom,
              pageTo: i.pageTo,
              readAt: i.readAt,
              rank: i.rank,
              status: i.status,
              target: i.target,
              reason: i.reason,
            }))
            .sort((a, b) => a.sourceId.localeCompare(b.sourceId) || a.ord - b.ord),
        ),
      decide(jid, sid, ords, d) {
        const done: number[] = [];
        for (const i of items.get(jid) ?? [])
          if (i.sourceId === sid && ords.includes(i.ord) && i.readAt) {
            Object.assign(i, d);
            done.push(i.ord);
          }
        return Promise.resolve(done);
      },
      closeJob(jid, report) {
        const j = jobs.get(jid);
        if (j) jobs.set(jid, { ...j, status: 'closed', report, closed_at: now() });
        return Promise.resolve();
      },
      async closedJobs(subject) {
        const list = [...jobs.values()]
          .filter(j => j.user === uid && j.subject_id === subject && j.status === 'closed')
          .sort((a, b) => (b.closed_at ?? '').localeCompare(a.closed_at ?? '')); // newest first, as services/rag.ts
        return Promise.all(list.map(async job => ({ job, items: await st.items(job.id) })));
      },
    };
    return st;
  };
  return { store, sources, chunks, jobs, items };
}

/** A deterministic embedder: a hashed bag of word stems (shared words → similar vectors). */
export function hashEmbedder(dims = 64, model = 'test-hash'): Embedder & { calls: number } {
  const vec = (t: string): number[] => {
    const v = new Array<number>(dims).fill(0);
    for (const w of words(t)) {
      let h = 2166136261;
      for (const ch of w) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
      const k = (h >>> 0) % dims;
      v[k] = (v[k] ?? 0) + 1;
    }
    return normalize(v);
  };
  const e = {
    model,
    dims,
    calls: 0,
    documents: (texts: readonly string[]) => {
      e.calls++;
      return Promise.resolve(texts.map(vec));
    },
    query: (t: string) => Promise.resolve(vec(t)),
  };
  return e;
}
