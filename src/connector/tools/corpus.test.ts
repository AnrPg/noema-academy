/* A corpus of indexed sources → ONE Roadmap with proven coverage (docs/CORPUS_ROADMAP.md), end to end through the
   connector's tools on four synthetic documents: the scope question first and at every entry point, the read gate, the
   digests, the draft gate (a source left out of the plan), coverage with a gap, the fix by a new part, the probe, the
   prepare gate, the learner's approval, the plan check on indexed pages; the relevant mode; the waiver. It also measures
   what the agent reads (docs/CORPUS_ROADMAP.md §8). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as contracts from '../../contracts/index.ts';
import * as bridges from '../../features/bridges/domain/lookup.ts';
import * as langApi from '../../features/languages/domain/lang-api.ts';
import * as roadmaps from '../../features/roadmaps/domain/index.ts';
import { engineFrom } from '../engine/index.ts';
import type { Curriculum, EngineApi, NoemaImgLib } from '../engine/api.ts';
import { NoemaError } from '../../kernel/errors.ts';
import { err } from '../../kernel/result.ts';
import { curState } from '../services/curricula.ts';
import type { PipelineFlow, PipelineStep } from '../env.ts';
import { callTool } from '../router.ts';
import { KvStore } from '../services/kv.ts';
import { Sagas } from '../services/sagas.ts';
import { fakeRag, hashEmbedder, type FakeRag } from '../testing/fake_rag.ts';
import { fakeStorage, type FakeStorage } from '../testing/fake_storage.ts';
import { fakeSupabase, type FakeDb } from '../testing/fake_supabase.ts';
import type { Tool, ToolContext } from '../tool.ts';
import { TOOLS } from './index.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
/** no picture is searched or fetched here */
const NO_PICTURES: NoemaImgLib = {
  searchImages: () => Promise.resolve({ results: [], errors: {} }),
  fetchPicture: () => Promise.resolve(err(new NoemaError('img.unreachable', 'no web in this test'))),
  previewUrl: () => null,
};
let engine: EngineApi | null = null;
const theEngine = (): EngineApi =>
  (engine ??= engineFrom(
    NO_PICTURES,
    Object.freeze({
      version: 1,
      contracts,
      engines: { expr: null, loaded: () => null } /* no pack is checked here */,
      roadmaps: Object.freeze({ ...roadmaps }),
      bridges: Object.freeze({ ...bridges }),
    }),
    { ...langApi } /* the language courses' runtime (not used here) */,
  ));
const PIPES = path.join(ROOT, 'tools', 'pipelines');
const STEPS = (JSON.parse(fs.readFileSync(path.join(PIPES, 'steps.json'), 'utf8')) as { steps: Record<string, PipelineStep> }).steps;
const FLOWS = Object.fromEntries(
  fs
    .readdirSync(PIPES)
    .filter(f => f !== 'steps.json' && f.endsWith('.json'))
    .map(f => JSON.parse(fs.readFileSync(path.join(PIPES, f), 'utf8')) as PipelineFlow)
    .map(f => [f.id, f]),
);

const tool = (name: string): Tool => {
  const t = TOOLS.find(x => x.definition.name === name);
  if (!t) throw new Error('no tool ' + name);
  return t;
};

interface World {
  ctx: ToolContext;
  rag: FakeRag;
  st: FakeStorage;
  db: FakeDb;
  /** every character the tools answered (what the agent reads), and the part that was source text */
  read: { all: number; chunks: number; orchestrator: number };
}
function world(): World {
  const { sb, db } = fakeSupabase('u1');
  const rag = fakeRag(),
    st = fakeStorage();
  const ctx = {
    uid: 'u1',
    user: { id: 'u1' },
    sb,
    kv: new KvStore(sb, 'u1'),
    sagas: new Sagas(sb, 'u1'),
    storage: st.storage,
    env: {
      config: { siteUrl: 'https://noema.test', supabaseUrl: 'https://sb.test', supabaseKey: 'pk' },
      docs: { pipelineSteps: STEPS, pipelineFlows: FLOWS, rules: 'RULES' },
    },
    engine: theEngine(),
    rag: rag.store('u1'),
    embedder: hashEmbedder(),
  } as unknown as ToolContext;
  return { ctx, rag, st, db, read: { all: 0, chunks: 0, orchestrator: 0 } };
}
async function call(w: World, name: string, args: Record<string, unknown>): Promise<{ text: string; error: boolean }> {
  const r = await callTool(tool(name), args, w.ctx);
  const t = r.content.map(c => (c.type === 'text' ? c.text : '')).join('\n');
  w.read.all += t.length;
  if (name === 'noema_source_read') w.read.chunks += t.length;
  // the survey workers read, decide and digest; everything else is the orchestrator's context
  if (
    !['noema_source_read', 'noema_source_job', 'noema_source_ledger'].includes(name) &&
    !(name === 'noema_corpus' && args['action'] === 'digest_save')
  )
    w.read.orchestrator += t.length;
  return { text: t, error: r.isError === true };
}
const ok = (r: { text: string; error: boolean }, what: string): string => {
  assert.ok(!r.error, `${what}: ${r.text}`);
  return r.text;
};

/* ---------- four synthetic documents ---------- */

const para = (topic: string, n: number): string =>
  Array.from(
    { length: n },
    (_, i) => `The ${topic} idea, point ${String(i)}, explains how ${topic} behaves in practice and why it matters.`,
  ).join(' ');
interface Doc {
  sha: string;
  title: string;
  pages: { n: number; text: string }[];
}
const DOCS: Doc[] = [
  {
    sha: 'a'.repeat(64),
    title: 'Networks',
    pages: [
      { n: 1, text: 'PREFACE\n\n' + para('reader guidance', 6) },
      { n: 2, text: 'Chapter 1 Flow control\n\n' + para('sliding window', 16) },
      { n: 3, text: para('sliding window', 16) },
      { n: 4, text: 'Chapter 2 Congestion\n\n' + para('slow start', 16) },
      { n: 5, text: 'Chapter 3 Routing\n\n' + para('routing table', 16) },
      { n: 6, text: para('distance vector', 16) },
    ],
  },
  {
    sha: 'b'.repeat(64),
    title: 'Cryptography notes',
    pages: [
      { n: 1, text: 'Chapter 1 Ciphers\n\n' + para('block cipher', 16) },
      { n: 2, text: para('stream cipher', 16) },
      { n: 3, text: 'Chapter 2 Signatures\n\n' + para('digital signature', 16) },
      { n: 4, text: 'References\n\nA list of papers and books.' },
    ],
  },
  {
    sha: 'c'.repeat(64),
    title: 'Databases paper',
    pages: [
      { n: 1, text: 'Chapter 1 Transactions\n\n' + para('isolation level', 16) },
      { n: 2, text: 'Chapter 2 Indexes\n\n' + para('b-tree index', 16) },
    ],
  },
  {
    sha: 'd'.repeat(64),
    title: 'Garden diary',
    pages: [
      { n: 1, text: 'Chapter 1 Tomatoes\n\n' + para('tomato pruning', 16) },
      { n: 2, text: 'Chapter 2 Compost\n\n' + para('compost heat', 16) },
    ],
  },
];

async function indexAll(w: World): Promise<string[]> {
  const ids: string[] = [];
  for (const d of DOCS) {
    const pages = d.pages.length;
    await call(w, 'noema_source_index', { sha256: d.sha, title: d.title, filename: d.title + '.pdf', pages, language: 'en' });
    w.st.files.set(
      `u1/rag/${d.sha}/pages.json`,
      JSON.stringify({
        format: 'noema.source-pages/v1',
        sha256: d.sha,
        filename: d.title + '.pdf',
        pageCount: pages,
        method: 'pdftotext',
        pages: d.pages,
      }),
    );
    await call(w, 'noema_source_index', { sha256: d.sha });
    ok(await call(w, 'noema_source_index', { sha256: d.sha, acknowledged: true }), 'index ' + d.title);
    const s = [...w.rag.sources.values()].find(x => x.sha256 === d.sha);
    assert.ok(s?.status === 'ready');
    ids.push(s.id);
  }
  w.read = { all: 0, chunks: 0, orchestrator: 0 }; // indexing is not part of planning
  return ids;
}

const isQuestion = (r: { text: string }): boolean => r.text.startsWith('❓ SCOPE NEEDED') && !/\(noema_/.test(r.text);

/** Read a source whole through a survey job of the corpus, decide every chunk, close the job. */
async function survey(w: World, cid: string, id: string, o: { leaveOne?: boolean; frontMatter?: boolean } = {}): Promise<number> {
  const job = ok(await call(w, 'noema_source_job', { mode: 'whole', sources: [id], corpus_id: cid }), 'survey job');
  assert.match(job, /This is a SURVEY of corpus/);
  const jobId = /Reading job (\S+)/.exec(job)?.[1] ?? '';
  const n = w.rag.sources.get(id)?.chunks ?? 0;
  for (let from = 0; from < n; from += 15) await call(w, 'noema_source_read', { job_id: jobId, from, count: 15 });
  const last = o.leaveOne ? n - 2 : n - 1;
  const entries = o.frontMatter
    ? [
        { source: id, chunks: '0', status: 'out_of_scope', reason: 'front matter: preface and contents' },
        ...(last >= 1 ? [{ source: id, chunks: `1-${String(last)}`, status: 'covered', target: 'digest: the chapters' }] : []),
      ]
    : [{ source: id, chunks: `0-${String(last)}`, status: 'covered', target: 'digest: the chapters' }];
  await call(w, 'noema_source_ledger', { job_id: jobId, entries });
  const closed = await call(w, 'noema_source_ledger', { job_id: jobId, close: true });
  if (!o.leaveOne) ok(closed, 'close the survey job');
  return n;
}
/** A digest whose outline is the source's own top-level parts (front matter set aside when asked). */
function digestOf(w: World, id: string, o: { frontMatter?: boolean; skip?: number } = {}): string {
  const chunks = w.rag.chunks.get(id) ?? [];
  const parts = new Map<string, number[]>();
  for (const c of chunks) {
    if (o.skip === c.ord) continue;
    const k = (c.heading.split(' › ')[0] ?? '') || 'start';
    parts.set(k, [...(parts.get(k) ?? []), c.ord]);
  }
  const outline = [...parts].map(([title, ords]) => ({
    chunks: `${String(Math.min(...ords))}-${String(Math.max(...ords))}`,
    title,
    ...(o.frontMatter && ords.includes(0)
      ? { out_of_scope: 'front matter: preface and contents' }
      : { concepts: [title.replace(/^Chapter \d+ /, '')] }),
  }));
  return JSON.stringify({
    outline,
    concepts: outline.flatMap(x => ('concepts' in x ? x.concepts : [])),
    prerequisites: ['reading'],
    level: 'introductory',
    kind: 'textbook',
    overlaps: [],
    caveats: [],
  });
}

test('corpus → Roadmap: the scope first, every gate refuses what is missing, coverage proven, then prepared', async () => {
  const w = world();
  const [A = '', B = '', C = '', D = ''] = await indexAll(w);

  // inventory: the corpus; its ONLY answer is the scope question
  const made = await call(w, 'noema_corpus', { action: 'create', title: 'Computing basics', sources: [A, B, C, D] });
  assert.ok(isQuestion(made), made.text);
  const cid = /corpus_id "(k[a-z0-9]{8})"/.exec(made.text)?.[1] ?? '';
  assert.ok(cid);

  // every entry point answers only the question while the scope is unset
  for (const [name, args] of [
    ['noema_corpus', { action: 'outline', corpus_id: cid }],
    ['noema_corpus', { action: 'status', corpus_id: cid }],
    ['noema_corpus', { action: 'coverage', corpus_id: cid }],
    ['noema_source_job', { mode: 'whole', sources: [A], corpus_id: cid }],
    ['noema_create_roadmap', { plan_json: '{"title":"x","steps":[]}', corpus_id: cid, prepare: false }],
    ['noema_pipeline', { action: 'next', corpus_id: cid }],
    ['noema_pipeline', { action: 'detect', corpus_id: cid, facts: { corpus: true } }],
  ] as const)
    assert.ok(isQuestion(await call(w, name, args)), `${name} ${JSON.stringify(args)} answers only the question`);

  // the scope is stored only from the learner's own words
  for (const bad of ['', 'The user wants everything covered', 'yes', 'Assume everything by default'])
    assert.ok(
      (await call(w, 'noema_corpus', { action: 'scope', corpus_id: cid, mode: 'everything', learner_reply: bad })).error,
      `refused: "${bad}"`,
    );
  ok(
    await call(w, 'noema_corpus', {
      action: 'scope',
      corpus_id: cid,
      mode: 'everything',
      learner_reply: 'Everything, please — all of it.',
    }),
    'scope',
  );
  assert.ok(
    (await call(w, 'noema_corpus', { action: 'scope', corpus_id: cid, mode: 'relevant', learner_reply: 'only crypto' })).error,
    'a stored scope changes only as a new question',
  );

  // the outline: compact, no model
  const outline = ok(await call(w, 'noema_corpus', { action: 'outline', corpus_id: cid }), 'outline');
  assert.match(outline, /Networks.*6 pp\..*top-level parts: .*Chapter 1 Flow control/);
  assert.match(
    ok(await call(w, 'noema_corpus', { action: 'outline', corpus_id: cid, source: A, depth: 2 }), 'outline A'),
    /Chapter 3 Routing · chunks \d+(–\d+)? · pp\. 5–6/,
  );
  assert.match(
    ok(await call(w, 'noema_pipeline', { action: 'next', corpus_id: cid }), 'next'),
    /next: survey \[Sonnet · corpus-surveyor\]/,
  );
  assert.match((await call(w, 'noema_pipeline', { action: 'next', corpus_id: cid, step: 'corpus_dag' })).text, /step “survey” is not done/);

  // the read gate: no digest for a source not read whole
  const early = await call(w, 'noema_corpus', { action: 'digest_save', corpus_id: cid, source: D, digest_json: digestOf(w, D) });
  assert.ok(early.error && /not read yet/.test(early.text), early.text);
  await survey(w, cid, D, { leaveOne: true });
  const half = await call(w, 'noema_corpus', { action: 'digest_save', corpus_id: cid, source: D, digest_json: digestOf(w, D) });
  assert.ok(half.error && /not read and decided|still open/.test(half.text), half.text);
  await survey(w, cid, D);
  // a digest must account for every chunk
  const holey = await call(w, 'noema_corpus', {
    action: 'digest_save',
    corpus_id: cid,
    source: D,
    digest_json: digestOf(w, D, { skip: 0 }),
  });
  assert.ok(holey.error && /unaccounted for/.test(holey.text), holey.text);
  ok(await call(w, 'noema_corpus', { action: 'digest_save', corpus_id: cid, source: D, digest_json: digestOf(w, D) }), 'digest D');
  // the synthesis waits for every digest
  const synthEarly = await call(w, 'noema_corpus', { action: 'synthesis_save', corpus_id: cid, synthesis_json: '{}' });
  assert.ok(synthEarly.error && /waits for the survey/.test(synthEarly.text));
  await survey(w, cid, A, { frontMatter: true });
  ok(
    await call(w, 'noema_corpus', { action: 'digest_save', corpus_id: cid, source: A, digest_json: digestOf(w, A, { frontMatter: true }) }),
    'digest A',
  );
  for (const id of [B, C]) {
    await survey(w, cid, id);
    ok(await call(w, 'noema_corpus', { action: 'digest_save', corpus_id: cid, source: id, digest_json: digestOf(w, id) }), 'digest');
  }
  assert.match(ok(await call(w, 'noema_corpus', { action: 'digest_get', corpus_id: cid }), 'digest index'), /Garden diary.*saved/);
  const synth = {
    domains: [
      { name: 'Networks', sources: [A], concepts: ['Flow control', 'Congestion', 'Routing'] },
      { name: 'Security and data', sources: [B, C], concepts: ['Ciphers', 'Signatures', 'Transactions', 'Indexes'] },
      { name: 'Gardening', sources: [D], concepts: ['Tomatoes', 'Compost'] },
    ],
    inventory: 9,
  };
  ok(await call(w, 'noema_corpus', { action: 'synthesis_save', corpus_id: cid, synthesis_json: JSON.stringify(synth) }), 'synthesis');

  // the draft gate
  const P = (n: number): number =>
    DOCS.find(d => [...w.rag.sources.values()].find(s => s.id === [A, B, C, D][n])?.sha256 === d.sha)?.pages.length ?? 0;
  const plan = (withD: boolean): string =>
    JSON.stringify({
      title: 'Computing basics',
      levels: 'difficulty',
      steps: [
        {
          ref: 'net',
          title: 'Flow control and congestion',
          role: 'foundation',
          level: 'introductory',
          prerequisites: [],
          files: [`rag:${A} pp. 2–4`],
        },
        {
          ref: 'cry',
          title: 'Ciphers and signatures',
          role: 'aspect',
          level: 'intermediate',
          prerequisites: ['net'],
          files: [`rag:${B} pp. 1–4`],
        },
        {
          ref: 'db',
          title: 'Transactions and indexes',
          role: 'aspect',
          level: 'intermediate',
          prerequisites: ['net'],
          files: [`rag:${C}`],
        },
        ...(withD
          ? [{ ref: 'gd', title: 'The garden', role: 'related', level: 'introductory', prerequisites: [], files: [`rag:${D}`] }]
          : []),
      ],
      files: [{ source: A }, { source: B }, { source: C }, ...(withD ? [{ source: D }] : [])],
    });
  const noPrep = await call(w, 'noema_create_roadmap', { plan_json: plan(true), corpus_id: cid, language: 'en' });
  assert.ok(noPrep.error && /prepare: false/.test(noPrep.text), noPrep.text);
  const leftOut = await call(w, 'noema_create_roadmap', { plan_json: plan(false), corpus_id: cid, language: 'en', prepare: false });
  assert.ok(leftOut.error && /missing: “Garden diary”/.test(leftOut.text), leftOut.text);
  const bypass = await call(w, 'noema_create_roadmap', { plan_json: plan(true), language: 'en', prepare: false });
  assert.ok(bypass.error && /belong to corpus/.test(bypass.text), bypass.text);
  // a step's source missing from "files" would escape the page-bound check (pages 1–999 of a 6-page source)
  const noFiles = JSON.parse(plan(true)) as { files: unknown[]; steps: { files: string[] }[] };
  noFiles.files = noFiles.files.slice(1);
  if (noFiles.steps[0]) noFiles.steps[0].files = [`rag:${A} pp. 1–999`];
  const unbounded = await call(w, 'noema_create_roadmap', {
    plan_json: JSON.stringify(noFiles),
    corpus_id: cid,
    language: 'en',
    prepare: false,
  });
  assert.ok(unbounded.error && /list it in the plan's "files"/.test(unbounded.text), unbounded.text);
  assert.ok(P(0) === 6);
  const draft = ok(
    await call(w, 'noema_create_roadmap', { plan_json: plan(true), corpus_id: cid, language: 'en', prepare: false }),
    'draft',
  );
  assert.match(draft, /DRAFT of corpus/);
  const rid = /\(([a-z0-9]+)\) is in the learner/.exec(draft)?.[1] ?? '';
  assert.ok(rid);

  // the prepare gate: nothing is planned or prepared before the audit and the learner's approval
  const tooSoon = await call(w, 'noema_curriculum_task', { curriculum_id: rid, want: 'plan' });
  assert.ok(tooSoon.error && /step “coverage” is not done/.test(tooSoon.text), tooSoon.text);

  // coverage: Routing (A pp. 5–6) is in no step
  const cov1 = ok(await call(w, 'noema_corpus', { action: 'coverage', corpus_id: cid }), 'coverage 1');
  assert.match(cov1, /GAPS — round 1 of 3/);
  assert.match(cov1, /“Networks” \(.*\) pp\. 5–6/);
  assert.match(cov1, /“Networks”.*1 set aside/);
  const probe1 = ok(
    await call(w, 'noema_corpus', { action: 'probe', corpus_id: cid, concepts: ['routing table distance vector'] }),
    'probe 1',
  );
  assert.match(probe1, /MISS\(ES\)/);
  assert.match(probe1, /- routing table distance vector: “Networks” pp\. [56]/);
  assert.match(probe1, /nearest: “Flow control and congestion”/);

  // the fix: a new part, never a second Roadmap
  const rec = JSON.parse(String(w.db.kv.get(`a:curriculum:${rid}`)?.value)) as { nodes: Record<string, { title: string }> };
  const netId = Object.entries(rec.nodes).find(([, n]) => n.title.startsWith('Flow control'))?.[0] ?? '';
  ok(
    await call(w, 'noema_extend_roadmap', {
      curriculum_id: rid,
      plan_json: JSON.stringify({
        part: 'Routing',
        steps: [
          { ref: 'rt', title: 'Routing', role: 'aspect', level: 'intermediate', prerequisites: [`@${netId}`], files: [`rag:${A} pp. 5–6`] },
        ],
        files: [{ source: A }],
      }),
    }),
    'extend',
  );
  const cov2 = ok(await call(w, 'noema_corpus', { action: 'coverage', corpus_id: cid }), 'coverage 2');
  assert.match(cov2, /0 gap page\(s\)/);
  assert.match(cov2, /No gap\. Next: action probe/);
  const probe2 = ok(await call(w, 'noema_corpus', { action: 'probe', corpus_id: cid }), 'probe 2');
  assert.match(probe2, /No miss\. ✅ AUDITED/);
  const report = ok(await call(w, 'noema_corpus', { action: 'report', corpus_id: cid }), 'report');
  assert.match(report, /REPORT — show it to the learner/);
  assert.match(report, /Everything, please — all of it\./);
  assert.match(report, /front matter: preface and contents/);
  assert.match(report, /State: audited/);

  // approval is the learner's, in the app: until then nothing is prepared
  assert.match((await call(w, 'noema_curriculum_task', { curriculum_id: rid })).text, /step “approve” is not done/);
  // …or in the chat, in the learner's own words (a refusal in any script is not a yes)
  assert.ok((await call(w, 'noema_corpus', { action: 'approve', corpus_id: cid, learner_reply: 'Нет' })).error, 'Нет is no approval');
  assert.ok((await call(w, 'noema_corpus', { action: 'approve', corpus_id: cid, learner_reply: 'Όχι ακόμα' })).error, 'Όχι is no approval');
  assert.match(
    ok(await call(w, 'noema_corpus', { action: 'approve', corpus_id: cid, learner_reply: 'The map looks right, approved.' }), 'approve'),
    /Map approved/,
  );
  assert.match(ok(await call(w, 'noema_pipeline', { action: 'next', corpus_id: cid }), 'next'), /every step passes/);
  const recNow = JSON.parse(String(w.db.kv.get(`a:curriculum:${rid}`)?.value)) as { nodes: Record<string, { reviewed?: string }> };
  const first = Object.values(recNow.nodes)[0];
  if (first) first.reviewed = new Date(Date.now() + 1000).toISOString();
  await w.ctx.kv.put(`a:curriculum:${rid}`, recNow);
  assert.match(ok(await call(w, 'noema_pipeline', { action: 'next', corpus_id: cid }), 'next'), /every step passes/);
  const task = ok(await call(w, 'noema_curriculum_task', { curriculum_id: rid, want: 'plan' }), 'plan task');
  assert.match(task, /Indexed sources — THE sources of these steps/);
  assert.match(task, /noema_source_read/);

  // a chapter plan must cite every indexed page of its step
  const tid = /task (plan:\S+)/.exec(task)?.[1] ?? '';
  const ids = tid.slice(5).split('@')[0]?.split(',') ?? [];
  const ch = (i: number, material: string): Record<string, unknown> => ({
    ref: `c${String(i)}`,
    title: `Part ${String(i)}`,
    teachingGoals: ['Explain the ideas'],
    requiredCoverage: ['the ideas of these pages'],
    material,
  });
  // the map as it will be (the new part still waits in the app's inbox)
  const nodes = (await curState(w.ctx, JSON.parse(String(w.db.kv.get(`a:curriculum:${rid}`)?.value)) as Curriculum)) as unknown as {
    nodes: Record<string, { chatFiles?: string[] }>;
  };
  const answer = (cut: boolean): string =>
    JSON.stringify({
      schemaVersion: 1,
      stage: 'chapter_planner',
      plans: ids.map(id => {
        const f = nodes.nodes[id]?.chatFiles?.[0] ?? '';
        const m = cut ? f.replace(/pp\. (\d+)–\d+/, 'pp. $1–$1') : f;
        return { nodeId: id, learningGoals: ['Use the ideas', 'Judge the trade-offs'], chapters: [1, 2, 3, 4].map(i => ch(i, m)) };
      }),
    });
  const multi = ids.some(id => /pp\. (\d+)–(?!\1\b)\d+/.test(nodes.nodes[id]?.chatFiles?.[0] ?? ''));
  const cut = await call(w, 'noema_curriculum_submit', { curriculum_id: rid, task_id: tid, result_json: answer(true) });
  if (multi)
    assert.ok(cut.error && /no chapter covers|pages/.test(cut.text), 'a plan that leaves indexed pages out is refused: ' + cut.text);
  ok(
    await call(w, 'noema_curriculum_submit', { curriculum_id: rid, task_id: tid, result_json: answer(false) }),
    'a plan citing every page',
  );

  // what the agent read: everything once, by the survey workers; the orchestrator only outlines, digests and reports
  const corpusChars = DOCS.reduce((a, d) => a + d.pages.reduce((b, p) => b + p.text.length, 0), 0);
  console.log(
    `[corpus] the agents read ${String(w.read.all)} characters in all: ${String(w.read.chunks)} of source chunks (the survey workers), ${String(w.read.orchestrator)} in the orchestrator's context — for a corpus of ${String(corpusChars)} characters`,
  );
  assert.ok(w.read.chunks >= corpusChars * 0.9, 'every page was read once by the survey');
});

test('relevant scope: a proposal waits for the learner’s yes; an excluded source is never required', async () => {
  const w = world();
  const [A = '', B = '', C = '', D = ''] = await indexAll(w);
  const made = await call(w, 'noema_corpus', { action: 'create', title: 'Computing basics', sources: [A, B, C, D], background: [C] });
  const cid = /corpus_id "(k[a-z0-9]{8})"/.exec(made.text)?.[1] ?? '';
  const desc = 'I only care about networking and crypto, skip the garden and the references';
  assert.ok(
    (
      await call(w, 'noema_corpus', {
        action: 'scope',
        corpus_id: cid,
        mode: 'relevant',
        learner_reply: desc,
        statement: 'Networking and cryptography.',
      })
    ).error,
    'every source is named',
  );
  const prop = ok(
    await call(w, 'noema_corpus', {
      action: 'scope',
      corpus_id: cid,
      mode: 'relevant',
      learner_reply: desc,
      statement: 'Networking and cryptography only; the garden diary and reference lists are out.',
      include: { [A]: 'all', [B]: ['1-3'], [C]: 'all', [D]: 'none' },
    }),
    'proposal',
  );
  assert.match(prop, /PROPOSAL/);
  assert.match(prop, /Garden diary.*EXCLUDED/);
  assert.ok(isQuestion(await call(w, 'noema_corpus', { action: 'outline', corpus_id: cid })), 'a proposal is not a scope');
  assert.ok(
    (await call(w, 'noema_corpus', { action: 'scope', corpus_id: cid, confirm: true, learner_reply: 'No, keep the garden' })).error,
  );
  ok(await call(w, 'noema_corpus', { action: 'scope', corpus_id: cid, confirm: true, learner_reply: 'Yes, that is right' }), 'confirm');
  assert.ok((await call(w, 'noema_source_job', { mode: 'whole', sources: [D], corpus_id: cid })).error, 'an excluded source is not read');
  for (const id of [A, B, C]) {
    await survey(w, cid, id);
    ok(await call(w, 'noema_corpus', { action: 'digest_save', corpus_id: cid, source: id, digest_json: digestOf(w, id) }), 'digest');
  }
  const st = ok(await call(w, 'noema_corpus', { action: 'status', corpus_id: cid }), 'status');
  assert.match(st, /✓ survey: 3 source\(s\) read and digested/);
  ok(
    await call(w, 'noema_corpus', {
      action: 'synthesis_save',
      corpus_id: cid,
      synthesis_json: JSON.stringify({
        domains: [
          { name: 'Networks', sources: [A], concepts: ['x'] },
          { name: 'Crypto', sources: [B], concepts: ['y'] },
        ],
        inventory: 2,
      }),
    }),
    'synthesis without the background source',
  );
  // the plan needs A and B (C is background, D excluded)
  const r = await call(w, 'noema_create_roadmap', {
    corpus_id: cid,
    prepare: false,
    language: 'en',
    plan_json: JSON.stringify({
      title: 'Net and crypto',
      steps: [
        { ref: 'a', title: 'Networks', role: 'foundation', prerequisites: [], files: [`rag:${A}`] },
        { ref: 'b', title: 'Crypto', role: 'aspect', prerequisites: ['a'], files: [`rag:${B} pp. 1–3`] },
      ],
      files: [{ source: A }, { source: B }],
    }),
  });
  ok(r, 'draft');
  const cov = ok(await call(w, 'noema_corpus', { action: 'coverage', corpus_id: cid }), 'coverage');
  assert.match(cov, /Garden diary.*EXCLUDED/);
  assert.match(cov, /“Cryptography notes”.*0 gap pages/);
  assert.match(cov, /No gap/);
});

test('after 3 rounds with gaps only the learner can waive what is left, in their own words', async () => {
  const w = world();
  const [A = '', B = '', C = ''] = await indexAll(w);
  const made = await call(w, 'noema_corpus', { action: 'create', title: 'Two books', sources: [A, B] });
  const cid = /corpus_id "(k[a-z0-9]{8})"/.exec(made.text)?.[1] ?? '';
  ok(await call(w, 'noema_corpus', { action: 'scope', corpus_id: cid, mode: 'everything', learner_reply: 'All of both books.' }), 'scope');
  for (const id of [A, B]) {
    await survey(w, cid, id);
    ok(await call(w, 'noema_corpus', { action: 'digest_save', corpus_id: cid, source: id, digest_json: digestOf(w, id) }), 'digest');
  }
  ok(
    await call(w, 'noema_corpus', {
      action: 'synthesis_save',
      corpus_id: cid,
      synthesis_json: JSON.stringify({
        domains: [
          { name: 'N', sources: [A], concepts: ['x'] },
          { name: 'C', sources: [B], concepts: ['y'] },
        ],
        inventory: 2,
      }),
    }),
    'synthesis',
  );
  const draft = ok(
    await call(w, 'noema_create_roadmap', {
      corpus_id: cid,
      prepare: false,
      language: 'en',
      plan_json: JSON.stringify({
        title: 'Two books',
        steps: [
          { ref: 'a', title: 'Networks', role: 'foundation', prerequisites: [], files: [`rag:${A} pp. 1–2`] },
          { ref: 'b', title: 'Crypto', role: 'aspect', prerequisites: ['a'], files: [`rag:${B} pp. 1–1`] },
        ],
        files: [{ source: A }, { source: B }],
      }),
    }),
    'draft',
  );
  const rid = /\(([a-z0-9]+)\) is in the learner/.exec(draft)?.[1] ?? '';
  const rec = JSON.parse(String(w.db.kv.get(`a:curriculum:${rid}`)?.value)) as { nodes: Record<string, { title: string }> };
  const aId = Object.entries(rec.nodes).find(([, n]) => n.title === 'Networks')?.[0] ?? '';
  // three rounds, each on a new map that still has gaps
  for (const [i, pages] of [['3–3'], ['4–4'], ['5–5']].entries()) {
    const cov = await call(w, 'noema_corpus', { action: 'coverage', corpus_id: cid });
    assert.match(cov.text, new RegExp(`round ${String(i + 1)} of 3`));
    assert.ok((await call(w, 'noema_corpus', { action: 'waive', corpus_id: cid, learner_reply: 'Fine, skip them' })).error || i === 2);
    ok(
      await call(w, 'noema_extend_roadmap', {
        curriculum_id: rid,
        plan_json: JSON.stringify({
          part: `More ${String(i)}`,
          steps: [
            {
              ref: `m${String(i)}`,
              title: `More ${String(i)}`,
              role: 'aspect',
              prerequisites: [`@${aId}`],
              files: [`rag:${A} pp. ${pages[0] ?? ''}`],
            },
          ],
          files: [{ source: A }],
        }),
      }),
      'extend',
    );
  }
  const cov = ok(await call(w, 'noema_corpus', { action: 'coverage', corpus_id: cid }), 'coverage 4');
  assert.match(cov, /rounds found gaps: fix them, or show the learner this list/);
  assert.ok(
    (await call(w, 'noema_corpus', { action: 'waive', corpus_id: cid, learner_reply: 'The learner agreed to skip them' })).error,
    'a report about the learner is not their words',
  );
  const wv = ok(
    await call(w, 'noema_corpus', { action: 'waive', corpus_id: cid, learner_reply: 'Skip the rest of both books, I know it already.' }),
    'waive',
  );
  assert.match(wv, /Waiver stored/);
  assert.match(wv, /counts as audited/);
  assert.match(ok(await call(w, 'noema_corpus', { action: 'report', corpus_id: cid }), 'report'), /WAIVED by the learner/);
  // a new source is a new question: until the learner answers it, every entry point of the corpus answers only the question
  assert.ok(isQuestion(await call(w, 'noema_corpus', { action: 'add_sources', corpus_id: cid, sources: [C] })));
  assert.ok(isQuestion(await call(w, 'noema_curriculum_task', { curriculum_id: rid })), 'curriculum_task');
  assert.ok(isQuestion(await call(w, 'noema_extend_roadmap', { curriculum_id: rid, plan_json: '{}' })), 'extend_roadmap');
  assert.ok(isQuestion(await call(w, 'noema_pipeline', { action: 'next', corpus_id: cid })), 'pipeline next');
});
