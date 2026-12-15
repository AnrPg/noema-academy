/* The index of sources through the connector's tools (docs/RAG.md): indexing in steps with the extraction report first, the
   shared library, reading jobs and their ledger, hybrid search, and the 20-page gate of noema_finish_upload. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pack } from '../engine/api.ts';
import { callTool } from '../router.ts';
import { ragGate } from '../services/raggate.ts';
import type { SourceFileMeta } from '../services/rows.ts';
import { fakeRag, hashEmbedder, type FakeRag } from '../testing/fake_rag.ts';
import type { Tool, ToolContext } from '../tool.ts';
import { TOOLS } from './index.ts';

const SHA = 'c'.repeat(64);
const tool = (name: string): Tool => {
  const t = TOOLS.find(x => x.definition.name === name);
  if (!t) throw new Error('no tool ' + name);
  return t;
};
const para = (topic: string, n: number): string =>
  Array.from({ length: n }, (_, i) => `The ${topic} mechanism step ${String(i)} keeps the receiver from overflowing in networks.`).join(
    ' ',
  );
const PAGES = {
  format: 'noema.source-pages/v1',
  sha256: SHA,
  filename: 'net.pdf',
  pageCount: 6,
  method: 'pdftotext',
  pages: [
    { n: 1, text: 'Chapter 1 Flow control\n\n' + para('window', 14) },
    { n: 2, text: para('window', 14) },
    { n: 3, text: '', images: 1 },
    { n: 4, text: 'Chapter 2 Congestion\n\n' + para('congestion', 14), tables: 1 },
    { n: 5, text: para('slow start', 14) },
    { n: 6, text: 'Chapter 3 Routing\n\n' + para('routing table', 14) },
  ],
};

interface World {
  rag: FakeRag;
  files: Map<string, string>;
  ctx: (uid: string, o?: { embed?: boolean; sourceFiles?: Record<string, SourceFileMeta> }) => ToolContext;
}
function world(): World {
  const rag = fakeRag(),
    files = new Map<string, string>();
  const ctx = (uid: string, o: { embed?: boolean; sourceFiles?: Record<string, SourceFileMeta> } = {}): ToolContext =>
    ({
      uid,
      user: { id: uid },
      env: { config: { siteUrl: 'https://noema.test', supabaseUrl: 'https://sb.test', supabaseKey: 'pk' } },
      sb: { key: 'pk' },
      storage: {
        uploadUrl: (p: string) => Promise.resolve('https://sb.test/storage/v1/upload/' + p),
        text: (p: string) => Promise.resolve(files.get(p) ?? null),
        remove: (ps: string[]) => {
          for (const p of ps) files.delete(p);
          return Promise.resolve();
        },
      },
      sourceFiles: { of: () => Promise.resolve(o.sourceFiles ?? {}) },
      rag: rag.store(uid),
      embedder: o.embed === false ? null : hashEmbedder(),
    }) as unknown as ToolContext;
  return { rag, files, ctx };
}
const call = async (ctx: ToolContext, name: string, args: Record<string, unknown>): Promise<{ text: string; error: boolean }> => {
  const r = await callTool(tool(name), args, ctx);
  return { text: r.content.map(c => (c.type === 'text' ? c.text : '')).join('\n'), error: r.isError === true };
};

/** index the test book for uid → its source id */
async function indexBook(w: World, uid: string, o: { embed?: boolean } = {}): Promise<string> {
  const ctx = w.ctx(uid, o);
  const first = await call(ctx, 'noema_source_index', { sha256: SHA, title: 'Networks', filename: 'net.pdf', pages: 6, language: 'en' });
  assert.match(first.text, /step 1 of 3/);
  assert.match(first.text, /source_pages\.py/);
  assert.match(first.text, /curl -sS -X PUT/);
  w.files.set(`${uid}/rag/${SHA}/pages.json`, JSON.stringify(PAGES));
  const report = await call(ctx, 'noema_source_index', { sha256: SHA });
  assert.match(report.text, /Extraction report/);
  assert.match(report.text, /no text layer \(scanned or pictures: 3\)/);
  assert.match(report.text, /Tables on 1 pages \(4\)/);
  assert.match(report.text, /BEFORE indexing: tell the learner/);
  const wait = await call(ctx, 'noema_source_index', { sha256: SHA });
  assert.match(wait.text, /Waiting for acknowledged: true/);
  const done = await call(ctx, 'noema_source_index', { sha256: SHA, acknowledged: true });
  assert.match(done.text, /✅ .*indexed/);
  const s = [...w.rag.sources.values()].find(x => x.sha256 === SHA && x.owner === uid);
  assert.ok(s && s.status === 'ready' && s.chunks > 3);
  return s.id;
}

test('indexing: upload step, extraction report before chunking, then ready; shared with other accounts at once', async () => {
  const w = world();
  const id = await indexBook(w, 'ada');
  const s = w.rag.sources.get(id);
  assert.equal(s?.embedded, s?.chunks, 'every chunk is embedded');
  assert.equal(s?.visibility, 'shared');
  const other = await call(w.ctx('bo'), 'noema_source_index', { sha256: SHA, title: 'x', filename: 'x.pdf' });
  assert.match(other.text, /Already indexed — shared by/);
  const list = await call(w.ctx('bo'), 'noema_sources_indexed', {});
  assert.match(list.text, /Networks/);
  assert.match(list.text, /hybrid search/);
  // the owner makes it private: the other account no longer sees it
  await call(w.ctx('ada'), 'noema_source_index', { sha256: SHA, visibility: 'private' });
  assert.match((await call(w.ctx('bo'), 'noema_sources_indexed', {})).text, /empty/);
});

test('indexing without the Gemini key: lexical search only, still ready', async () => {
  const w = world();
  const id = await indexBook(w, 'ada', { embed: false });
  assert.equal(w.rag.sources.get(id)?.embed_model, null);
  const hits = await call(w.ctx('ada', { embed: false }), 'noema_source_search', { query: 'routing table' });
  assert.match(hits.text, /full-text search only/);
  assert.match(hits.text, /Routing/);
});

test('a refused pages.json gives the problems and the upload command again', async () => {
  const w = world();
  const ctx = w.ctx('ada');
  await call(ctx, 'noema_source_index', { sha256: SHA, title: 'Networks', filename: 'net.pdf', pages: 6 });
  w.files.set(`ada/rag/${SHA}/pages.json`, JSON.stringify({ ...PAGES, sha256: 'd'.repeat(64) }));
  const r = await call(ctx, 'noema_source_index', { sha256: SHA });
  assert.match(r.text, /was refused/);
  assert.match(r.text, /not the file/);
});

test('a whole job: read everything, the ledger refuses unread chunks, close only when all is decided, report', async () => {
  const w = world();
  const id = await indexBook(w, 'ada');
  const ctx = w.ctx('ada');
  const n = w.rag.sources.get(id)?.chunks ?? 0;
  const job = await call(ctx, 'noema_source_job', {
    mode: 'whole',
    sources: [id],
    subject_id: 'net',
    goal: 'a subject from the whole book',
  });
  assert.match(job.text, new RegExp(`${String(n)} chunks to read`));
  const jobId = /Reading job (\S+)/.exec(job.text)?.[1] ?? '';
  const early = await call(ctx, 'noema_source_ledger', {
    job_id: jobId,
    entries: [{ source: id, chunks: '0', status: 'covered', target: 'ch01' }],
  });
  assert.match(early.text, /were not returned to you/);
  const read = await call(ctx, 'noema_source_read', { job_id: jobId, from: 0, count: 15 });
  assert.match(read.text, /\[#0 · p\. 1 · Chapter 1 Flow control\]/);
  assert.match(read.text, /0 chunk\(s\) of this source still unread/);
  const notYet = await call(ctx, 'noema_source_ledger', { job_id: jobId, close: true });
  assert.ok(notYet.error);
  assert.match(notYet.text, /read but not decided/);
  const last = n - 1;
  const lazy = await call(ctx, 'noema_source_ledger', {
    job_id: jobId,
    entries: [{ source: id, chunks: String(last), status: 'out_of_scope', reason: 'no' }],
  });
  assert.match(lazy.text, /reason of at least 12 characters/);
  const ok = await call(ctx, 'noema_source_ledger', {
    job_id: jobId,
    entries: [
      { source: id, chunks: `0-${String(last - 1)}`, status: 'covered', target: 'ch01' },
      { source: id, chunks: String(last), status: 'out_of_scope', reason: 'routing is the next course' },
    ],
  });
  assert.match(ok.text, /Nothing is open/);
  const closed = await call(ctx, 'noema_source_ledger', { job_id: jobId, close: true });
  assert.ok(!closed.error, closed.text);
  assert.match(closed.text, /REPORT — show it to the learner/);
  assert.match(closed.text, /routing is the next course — 1 chunk/);
  assert.match((await call(ctx, 'noema_source_read', { job_id: jobId })).text, /is closed/);
});

test('an enrich job: search hits are candidates; unused relevant excerpts are reported', async () => {
  const w = world();
  const id = await indexBook(w, 'ada');
  const ctx = w.ctx('ada');
  assert.ok((await call(ctx, 'noema_source_job', { mode: 'enrich', sources: [id], goal: 'x' })).error, 'a goal is required');
  const job = await call(ctx, 'noema_source_job', { mode: 'enrich', sources: [id], goal: 'enrich lesson 2 on congestion' });
  const jobId = /Reading job (\S+)/.exec(job.text)?.[1] ?? '';
  const hits = await call(ctx, 'noema_source_search', { job_id: jobId, query: 'congestion slow start', limit: 3 });
  assert.match(hits.text, /as candidates/);
  assert.match(hits.text, /Congestion/);
  const items = w.rag.items.get(jobId) ?? [];
  assert.equal(items.length, 3);
  const [a, b, c] = items.sort((x, y) => (x.rank ?? 99) - (y.rank ?? 99));
  const open = await call(ctx, 'noema_source_ledger', { job_id: jobId, close: true });
  assert.ok(open.error);
  await call(ctx, 'noema_source_ledger', {
    job_id: jobId,
    entries: [
      { source: id, chunks: String(a?.ord), status: 'used', target: 'lesson 2, section 3' },
      { source: id, chunks: `${String(b?.ord)},${String(c?.ord)}`, status: 'rejected', reason: 'repeats what lesson 2 already says' },
    ],
  });
  const closed = await call(ctx, 'noema_source_ledger', { job_id: jobId, close: true });
  assert.ok(!closed.error, closed.text);
  assert.match(closed.text, /Relevant excerpts found but not used/);
});

test('the 20-page gate of noema_finish_upload', async () => {
  const w = world();
  const pack = (target = 'ch01'): Pack =>
    ({
      subject: { id: 'net', title: 'Networks' },
      chapters: [{ id: 'ch01', sections: [{ id: 's1' }] }],
      sources: {
        sources: [
          { id: 'book', file: 'sources/net.pdf', fileName: 'net.pdf', size: 1000, sha256: SHA, mime: 'application/pdf', pageCount: 30 },
        ],
      },
      target,
    }) as unknown as Pack;
  const small = {
    ...pack(),
    sources: { sources: [{ id: 'book', file: 'sources/net.pdf', size: 1000, sha256: SHA, mime: 'application/pdf', pageCount: 12 }] },
  } as unknown as Pack;
  assert.equal(await ragGate(w.ctx('ada'), 'net', small), null, '12 pages: no gate');
  const old = await ragGate(
    w.ctx('ada', { sourceFiles: { book: { name: 'net.pdf', type: '', size: 1000, added: '2026-01-01T00:00:00Z', cloud: true } } }),
    'net',
    pack(),
  );
  assert.equal(old, null, 'a file in the account before the gate is not checked again');
  const none = await ragGate(w.ctx('ada'), 'net', pack());
  assert.match(none ?? '', /is not indexed/);
  const id = await indexBook(w, 'ada');
  const ctx = w.ctx('ada');
  assert.match((await ragGate(ctx, 'net', pack())) ?? '', /no closed reading job/);
  const job = await call(ctx, 'noema_source_job', { mode: 'whole', sources: [SHA], subject_id: 'net' });
  const jobId = /Reading job (\S+)/.exec(job.text)?.[1] ?? '';
  const n = w.rag.sources.get(id)?.chunks ?? 0;
  for (let from = 0; from < n; from += 15) await call(ctx, 'noema_source_read', { job_id: jobId, from, count: 15 });
  await call(ctx, 'noema_source_ledger', {
    job_id: jobId,
    entries: [{ source: id, chunks: `0-${String(n - 1)}`, status: 'covered', target: 'lesson about windows' }],
    close: true,
  });
  assert.match((await ragGate(ctx, 'net', pack())) ?? '', /name nothing in this pack: lesson about windows/);
  const job2 = await call(ctx, 'noema_source_job', { mode: 'whole', sources: [SHA], subject_id: 'net2' });
  assert.match(job2.text, /for subject "net2"/);
});

/** a closed whole job for subject sid over the test book, every chunk covered with target → the job id */
async function closedWholeJob(w: World, uid: string, id: string, sid: string, target: string): Promise<string> {
  const ctx = w.ctx(uid);
  const job = await call(ctx, 'noema_source_job', { mode: 'whole', sources: [id], subject_id: sid });
  const jobId = /Reading job (\S+)/.exec(job.text)?.[1] ?? '';
  const n = w.rag.sources.get(id)?.chunks ?? 0;
  for (let from = 0; from < n; from += 15) await call(ctx, 'noema_source_read', { job_id: jobId, from, count: 15 });
  const r = await call(ctx, 'noema_source_ledger', {
    job_id: jobId,
    entries: [{ source: id, chunks: `0-${String(n - 1)}`, status: 'covered', target }],
    close: true,
  });
  assert.ok(!r.error, r.text);
  return jobId;
}
const bigPack = (): Pack =>
  ({
    subject: { id: 'net', title: 'Networks' },
    chapters: [{ id: 'ch01', sections: [{ id: 's1' }] }],
    sources: {
      sources: [
        { id: 'book', file: 'sources/net.pdf', fileName: 'net.pdf', size: 1000, sha256: SHA, mime: 'application/pdf', pageCount: 30 },
      ],
    },
  }) as unknown as Pack;

test('the gate uses the newest closed job of each source: a corrected ledger replaces a mistyped one', async () => {
  const w = world();
  const id = await indexBook(w, 'ada');
  await closedWholeJob(w, 'ada', id, 'net', 'lesson about windows');
  assert.match((await ragGate(w.ctx('ada'), 'net', bigPack())) ?? '', /name nothing in this pack/);
  const again = await call(w.ctx('ada'), 'noema_source_ledger', { job_id: [...w.rag.jobs.keys()][0] ?? '' });
  assert.match(again.text, /NEWEST closed job/);
  await closedWholeJob(w, 'ada', id, 'net', 'ch01');
  assert.equal(await ragGate(w.ctx('ada'), 'net', bigPack()), null);
});

test('reindexing: a fresh upload link, and the jobs of the old text no longer count', async () => {
  const w = world();
  const id = await indexBook(w, 'ada');
  await closedWholeJob(w, 'ada', id, 'net', 'ch01');
  const ctx = w.ctx('ada');
  const open = await call(ctx, 'noema_source_job', { mode: 'whole', sources: [id], subject_id: 'net' });
  const openId = /Reading job (\S+)/.exec(open.text)?.[1] ?? '';
  const re = await call(ctx, 'noema_source_index', { sha256: SHA, reindex: true });
  assert.match(re.text, /step 1 of 3/, 'a new upload link');
  assert.match(re.text, /just call noema_source_index/);
  await call(ctx, 'noema_source_index', { sha256: SHA });
  await call(ctx, 'noema_source_index', { sha256: SHA, acknowledged: true });
  assert.equal(w.rag.sources.get(id)?.status, 'ready');
  assert.match((await ragGate(ctx, 'net', bigPack())) ?? '', /no closed reading job/, 'the old job is of the old text');
  const stale = await call(ctx, 'noema_source_read', { job_id: openId, from: 0 });
  assert.ok(stale.error);
  assert.match(stale.text, /indexed again/);
  await closedWholeJob(w, 'ada', id, 'net', 'ch01');
  assert.equal(await ragGate(ctx, 'net', bigPack()), null);
});

test('a range job: reading outside its pages adds nothing to close; ranges only in mode range', async () => {
  const w = world();
  const id = await indexBook(w, 'ada');
  const ctx = w.ctx('ada');
  const bad = await call(ctx, 'noema_source_job', { mode: 'whole', sources: [id], ranges: [{ source: id, from_page: 1, to_page: 2 }] });
  assert.ok(bad.error);
  assert.match(bad.text, /ranges belong to mode range/);
  const job = await call(ctx, 'noema_source_job', { mode: 'range', sources: [id], ranges: [{ source: id, from_page: 1, to_page: 2 }] });
  const jobId = /Reading job (\S+)/.exec(job.text)?.[1] ?? '';
  const scoped = (w.rag.items.get(jobId) ?? []).length;
  assert.ok(scoped > 0);
  await call(ctx, 'noema_source_read', { job_id: jobId, from: 0, count: 15 });
  await call(ctx, 'noema_source_search', { job_id: jobId, query: 'routing table' });
  assert.equal((w.rag.items.get(jobId) ?? []).length, scoped, 'no new mandatory items outside its pages');
});

test('an embedding failure leaves the source ready for full-text search; the next call finishes the embeddings', async () => {
  const w = world();
  const ctx = w.ctx('ada');
  await call(ctx, 'noema_source_index', { sha256: SHA, title: 'Networks', filename: 'net.pdf', pages: 6, language: 'en' });
  w.files.set(`ada/rag/${SHA}/pages.json`, JSON.stringify(PAGES));
  await call(ctx, 'noema_source_index', { sha256: SHA });
  const failing = { ...hashEmbedder(), documents: () => Promise.reject(new Error('quota')) };
  const paused = await call({ ...ctx, embedder: failing }, 'noema_source_index', { sha256: SHA, acknowledged: true });
  assert.match(paused.text, /paused at 0 of/);
  const s = [...w.rag.sources.values()][0];
  assert.ok(s);
  assert.equal(s.status, 'ready');
  assert.ok((await call(ctx, 'noema_source_job', { mode: 'whole', sources: [SHA] })).text.includes('Reading job'), 'usable at once');
  const done = await call(ctx, 'noema_source_index', { sha256: SHA });
  assert.match(done.text, /hybrid search/);
  assert.equal(w.rag.sources.get(s.id)?.embedded, s.chunks);
});
