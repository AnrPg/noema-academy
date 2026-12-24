/* noema_corpus — a corpus of indexed sources → ONE Roadmap with proven coverage (docs/CORPUS_ROADMAP.md): the learner's
   scope first, then the outline, the digests, the synthesis, and the server-computed coverage, probe, waiver and report. */
import {
  CORPUS_FORMAT,
  DIGEST_MAX_CHARS,
  MAX_ROUNDS,
  MAX_SOURCES,
  SYNTHESIS_MAX_CHARS,
  checkDigest,
  checkSynthesis,
  conceptPages,
  coverageTable,
  excluded,
  firstOpen,
  needsWaiver,
  newCorpusId,
  newRoadmapEntry,
  outlineLine,
  outlineOf,
  parseInclusion,
  probeMisses,
  rangesText,
  replyProblem,
  scopeLines,
  scopeQuestion,
  scopeSet,
  type Corpus,
  type CorpusSource,
  type Inclusion,
  type OutOfScopeRange,
  type ProbeHit,
  type RoadmapEntry,
  type Scope,
  type SourceCoverage,
} from '../../features/corpus/domain/index.ts';
import { MIN_REASON } from '../../features/rag/domain/index.ts';
import { argFlag, argStr, fail, text, type Args, type Tool, type ToolContext, type ToolResult } from '../tool.ts';
import { findSource, ragFailure } from '../services/ragops.ts';
import {
  conceptSteps,
  coverageRows,
  flowChecks,
  getDigest,
  getSynthesis,
  headsOf,
  chunksNeeded,
  listCorpora,
  loadCorpus,
  mapNow,
  putDigest,
  putSynthesis,
  readState,
  roadmapId,
  saveCorpus,
  scopeBlock,
  sourceFile,
  writeSourceFile,
  type MapNow,
} from '../services/corpus.ts';
import { hash36 } from '../util.ts';

const ACTIONS = [
  'create',
  'status',
  'scope',
  'outline',
  'digest_save',
  'digest_get',
  'synthesis_save',
  'coverage',
  'probe',
  'waive',
  'report',
  'approve',
  'add_sources',
] as const;
const LIST_MAX = 20;
const PROBE_MAX = 15;
const ANSWER_MAX = 30_000;

const now = (): string => new Date().toISOString();
const cap = (t: string): string =>
  t.length > ANSWER_MAX ? t.slice(0, ANSWER_MAX - 80) + '\n… (cut at 30 000 characters: ask for less)' : t;
const list = (x: unknown): string[] => (Array.isArray(x) ? (x as unknown[]).map(v => String(v).trim()).filter(Boolean) : []);
const json = (x: unknown): unknown => {
  if (typeof x !== 'string') return x;
  try {
    return JSON.parse(x) as unknown;
  } catch {
    return undefined;
  }
};

export const tool: Tool = {
  after:
    'Steps in order, each refused until the one before it passes: create → scope (the learner’s own words) → outline → per source a reading job (noema_source_job with corpus_id) and digest_save → synthesis_save → noema_create_roadmap with corpus_id and prepare: false → coverage + probe, fix with noema_extend_roadmap / noema_link_roadmap_steps (≤ 3 rounds) → report → the learner approves the map in the app. noema_pipeline action next with corpus_id names the next step.',
  definition: {
    name: 'noema_corpus',
    description:
      'A corpus of indexed sources → ONE Roadmap with coverage proven page by page (docs/CORPUS_ROADMAP.md). Pick an action; answers are compact (counts, the first 20, a cursor). status with no corpus_id lists the corpora.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: [...ACTIONS] },
        corpus_id: { type: 'string' },
        title: { type: 'string', description: 'create: the corpus name' },
        sources: { type: 'array', items: { type: 'string' }, description: 'create / add_sources: indexed source ids or sha256' },
        background: { type: 'array', items: { type: 'string' }, description: 'create: those of sources that only fill prerequisites' },
        mode: { type: 'string', enum: ['everything', 'relevant'], description: 'scope' },
        learner_reply: { type: 'string', description: "scope / waive / approve: the learner's message, verbatim" },
        statement: { type: 'string', description: 'scope relevant: the scope statement to show back' },
        include: { type: 'object', description: 'scope relevant: source id → "all" | "none" | ["12-30", …]' },
        confirm: { type: 'boolean', description: 'scope relevant: the learner said yes to the statement' },
        change: { type: 'boolean', description: 'scope: replace a stored scope (asked again)' },
        source: { type: 'string', description: 'outline / digest_save / digest_get: one source ("synthesis" for digest_get)' },
        depth: { type: 'integer', description: 'outline: heading levels (default 2)' },
        from: { type: 'integer', description: 'cursor of a long list' },
        digest_json: { type: 'string', description: 'digest_save: { outline, concepts, prerequisites, level, kind, overlaps, caveats }' },
        synthesis_json: { type: 'string', description: 'synthesis_save: { domains: [{ name, sources, concepts }], inventory, notes }' },
        curriculum_id: {
          type: 'string',
          description: 'coverage / probe / waive / report / approve: the Roadmap (default: the latest of the corpus)',
        },
        out_of_scope: {
          type: 'array',
          description: 'coverage: ranges set aside, each with its reason',
          items: {
            type: 'object',
            properties: {
              source: { type: 'string' },
              from_page: { type: 'integer' },
              to_page: { type: 'integer' },
              reason: { type: 'string' },
            },
            required: ['source', 'from_page', 'to_page', 'reason'],
          },
        },
        concepts: {
          type: 'array',
          items: { type: 'string' },
          description: 'probe: concepts to look for (≤ 15; default 10 from the digests)',
        },
        random: { type: 'integer', description: 'probe: random chunks per source (default 3)' },
      },
      required: ['action'],
    },
  },
  async handler(args, ctx) {
    const act = argStr(args, 'action');
    try {
      if (act === 'create') return await create(args, ctx);
      if (act === 'status' && !argStr(args, 'corpus_id')) return await index(ctx);
      const c = await loadCorpus(ctx, argStr(args, 'corpus_id'));
      if (!c)
        return fail(
          `no corpus "${argStr(args, 'corpus_id')}" in this account — noema_corpus action status lists them; action create makes one`,
        );
      if (act === 'scope') return await scope(args, ctx, c);
      if (act === 'add_sources') return await addSources(args, ctx, c);
      const q = scopeBlock(c);
      if (q) return text(q);
      switch (act) {
        case 'status':
          return await status(ctx, c);
        case 'outline':
          return await outline(args, ctx, c);
        case 'digest_save':
          return await digestSave(args, ctx, c);
        case 'digest_get':
          return await digestGet(args, ctx, c);
        case 'synthesis_save':
          return await synthesisSave(args, ctx, c);
        case 'coverage':
          return await coverage(args, ctx, c);
        case 'probe':
          return await probe(args, ctx, c);
        case 'waive':
          return await waive(args, ctx, c);
        case 'report':
          return await report(args, ctx, c);
        case 'approve':
          return await approve(args, ctx, c);
        default:
          return fail(`action: ${ACTIONS.join(' | ')}`);
      }
    } catch (e) {
      return fail(ragFailure(e));
    }
  },
};

/* ---------- create, index, scope ---------- */

async function resolveSources(
  ctx: ToolContext,
  refs: string[],
): Promise<{ ok: true; value: CorpusSource[] } | { ok: false; problem: string }> {
  const out: CorpusSource[] = [];
  for (const r of refs) {
    const s = await findSource(ctx, r);
    if (!s)
      return {
        ok: false,
        problem: `no indexed source "${r}" — noema_sources_indexed lists them (mine: true); noema_source_index indexes a new one`,
      };
    if (s.status !== 'ready')
      return { ok: false, problem: `“${s.title}” is not indexed yet (${s.status}): finish noema_source_index first` };
    if (!out.some(x => x.id === s.id))
      out.push({ id: s.id, title: s.title, pages: s.pages ?? 0, chunks: s.chunks, revision: s.revision, role: 'main' });
  }
  return { ok: true, value: out };
}

async function create(args: Args, ctx: ToolContext): Promise<ToolResult> {
  const title = argStr(args, 'title').slice(0, 160);
  if (!title) return fail('title: a name for the corpus (what the Roadmap will teach, in the learner’s words)');
  const refs = list(args['sources']);
  if (!refs.length) return fail('sources: the indexed sources of this corpus (ids or sha256 from noema_sources_indexed)');
  if (refs.length > MAX_SOURCES) return fail(`sources: at most ${String(MAX_SOURCES)}`);
  const r = await resolveSources(ctx, refs);
  if (!r.ok) return fail(r.problem);
  const bg = await resolveSources(ctx, list(args['background']));
  if (!bg.ok) return fail(bg.problem);
  const bgIds = new Set(bg.value.map(s => s.id));
  const stray = [...bgIds].filter(id => !r.value.some(s => s.id === id));
  if (stray.length) return fail(`background: name sources that are also in sources (${stray.join(', ')})`);
  const at = now();
  const c: Corpus = {
    format: CORPUS_FORMAT,
    id: newCorpusId(),
    title,
    created: at,
    updated: at,
    sources: r.value.map(s => (bgIds.has(s.id) ? { ...s, role: 'background' as const } : s)),
    scope: null,
    scopes: [],
    roadmaps: {},
  };
  await saveCorpus(ctx, c);
  return text(scopeQuestion(c));
}

async function index(ctx: ToolContext): Promise<ToolResult> {
  const all = await listCorpora(ctx);
  if (!all.length) return text('No corpus in this account yet. noema_corpus action create with title and sources makes one.');
  return text(
    all
      .slice(0, LIST_MAX)
      .map(
        c =>
          `${c.id} · “${c.title}” · ${String(c.sources.length)} source(s) · scope: ${scopeSet(c) ? (c.scope?.mode ?? '') : 'NOT SET'} · Roadmaps: ${Object.keys(c.roadmaps).join(', ') || 'none'}`,
      )
      .join('\n') + (all.length > LIST_MAX ? `\n… ${String(all.length - LIST_MAX)} more` : ''),
  );
}

async function scope(args: Args, ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const mode = argStr(args, 'mode'),
    reply = argStr(args, 'learner_reply'),
    q = scopeQuestion(c);
  const confirm = argFlag(args, 'confirm');
  if (scopeSet(c) && !argFlag(args, 'change'))
    return fail(
      `The scope of “${c.title}” is stored already (${c.scope?.mode ?? ''}, from the learner’s words). Changing it is a NEW question to the learner: ask them, then call scope again with change: true and their reply — the gates it affects reopen.`,
    );
  // a proposal waiting for its yes keeps its number; any other new scope is the next one
  const top = Math.max(0, c.scope?.version ?? 0, ...c.scopes.map(x => x.version));
  const version = c.scope && !c.scope.confirmed ? c.scope.version : top + 1;
  const keep = (s: Scope): Corpus => ({ ...c, scope: s, scopes: c.scope && scopeSet(c) ? [...c.scopes, c.scope] : c.scopes });
  if (confirm) {
    const s = c.scope;
    if (!s || s.mode !== 'relevant' || s.confirmed)
      return fail('confirm: there is no scope statement waiting for the learner’s yes (scope mode relevant first)');
    const p = replyProblem(reply, 'confirm', q);
    if (p) return fail(p);
    await saveCorpus(ctx, { ...c, scope: { ...s, confirmed: now(), replies: [...s.replies, { at: now(), quote: reply, via: 'quote' }] } });
    return text(
      `✅ Scope confirmed by the learner: ${s.statement}\n${scopeLines(c).join('\n')}\nNext: noema_corpus action outline (corpus_id "${c.id}").`,
    );
  }
  if (mode === 'everything') {
    const p = replyProblem(reply, 'answer', q);
    if (p) return fail(p);
    const s: Scope = {
      mode: 'everything',
      statement: 'everything in the sources',
      include: {},
      replies: [{ at: now(), quote: reply, via: 'quote' }],
      confirmed: now(),
      version,
    };
    await saveCorpus(ctx, keep(s));
    return text(
      `✅ Scope stored: everything in the ${String(c.sources.length)} source(s), from the learner’s words “${reply.slice(0, 200)}”. Every gate runs over every page.\nNext: noema_corpus action outline (corpus_id "${c.id}").`,
    );
  }
  if (mode !== 'relevant') return fail('mode: everything or relevant — as the learner answered the scope question');
  const p = replyProblem(reply, 'description', q);
  if (p) return fail(p);
  const statement = argStr(args, 'statement').slice(0, 2000);
  if (statement.length < 20)
    return fail('statement: the scope statement in full sentences (what is in, what is out, why), to show back to the learner');
  const inc = args['include'] && typeof args['include'] === 'object' ? (args['include'] as Record<string, unknown>) : {};
  const include: Record<string, Inclusion> = {};
  const problems: string[] = [];
  for (const [k, v] of Object.entries(inc)) {
    const s = c.sources.find(x => x.id === k || x.id.startsWith(k.toLowerCase()));
    if (!s) {
      problems.push(`include: "${k}" is not a source of this corpus`);
      continue;
    }
    const r = parseInclusion(v, s.pages);
    if (r.ok) include[s.id] = r.value;
    else problems.push(`include “${s.title}”: ${r.problem}`);
  }
  const unnamed = c.sources.filter(s => !(s.id in include));
  if (unnamed.length)
    problems.push(
      `include: say for EVERY source what the statement keeps ("all", "none" or page ranges) — not named: ${unnamed
        .slice(0, 8)
        .map(s => `“${s.title}” (${s.id})`)
        .join(', ')}`,
    );
  if (problems.length) return fail(problems.join('\n'));
  const s: Scope = { mode: 'relevant', statement, include, replies: [{ at: now(), quote: reply, via: 'quote' }], confirmed: null, version };
  const nc = keep(s);
  await saveCorpus(ctx, nc);
  return text(
    `Scope statement stored as a PROPOSAL — show it to the learner word for word and ask for their yes; nothing starts before it:\n\n“${statement}”\n${scopeLines(nc).join('\n')}\n\nA source marked none is recorded as excluded, with this statement as the reason. When the learner says yes, call scope with confirm: true and learner_reply = their reply verbatim; if they change it, call scope mode relevant again with the new statement.`,
  );
}

async function addSources(args: Args, ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const r = await resolveSources(ctx, list(args['sources']));
  if (!r.ok) return fail(r.problem);
  const fresh = r.value.filter(s => !c.sources.some(x => x.id === s.id));
  if (!fresh.length) return fail('sources: no new source (they are in the corpus already)');
  if (c.sources.length + fresh.length > MAX_SOURCES) return fail(`a corpus holds at most ${String(MAX_SOURCES)} sources`);
  const nc: Corpus = { ...c, sources: [...c.sources, ...fresh], scope: null, scopes: c.scope ? [...c.scopes, c.scope] : c.scopes };
  await saveCorpus(ctx, nc);
  // a new source is a new question: the scope is asked again and every gate it touches reopens
  return text(scopeQuestion(nc));
}

/* ---------- status, outline ---------- */

async function status(ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const cs = await flowChecks(ctx, c);
  const open = firstOpen(cs);
  return text(
    `Corpus ${c.id} “${c.title}” — scope: ${c.scope?.mode ?? ''}${c.scope?.mode === 'relevant' ? ` (${c.scope.statement.slice(0, 200)})` : ''}\n` +
      cs.map(x => `${x.ok ? '✓' : '○'} ${x.step}: ${x.detail}`).join('\n') +
      (open ? `\nNext: ${open.step}.` : '\nEvery step passes.'),
  );
}

async function outline(args: Args, ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const ref = argStr(args, 'source');
  const depth = typeof args['depth'] === 'number' ? Math.max(1, Math.min(6, args['depth'])) : 2;
  if (!ref) {
    const lines: string[] = [];
    for (const s of c.sources) {
      if (excluded(c.scope, s.id)) {
        lines.push(`• “${s.title}” (${s.id}) — excluded by the learner’s scope`);
        continue;
      }
      const top = outlineOf(await headsOf(ctx, s.id), 1);
      const f = await sourceFile(ctx, c.id, s.id);
      if (!f.outlined) await writeSourceFile(ctx, c.id, s.id, { ...f, outlined: now() });
      lines.push(
        `• “${s.title}” (${s.id}${s.role === 'background' ? ', background' : ''}) · ${String(s.pages)} pp. · ${String(s.chunks)} chunks · ${String(top.length)} top-level parts: ${top
          .slice(0, 8)
          .map(e => `${e.title} (pp. ${String(e.pages[0])}–${String(e.pages[1])})`)
          .join('; ')}${top.length > 8 ? `; … ${String(top.length - 8)} more` : ''}`,
      );
    }
    return text(cap(`Outline of corpus ${c.id} (top level; source and depth show more):\n${lines.join('\n')}`));
  }
  const s = c.sources.find(x => x.id === ref.toLowerCase() || x.id.startsWith(ref.toLowerCase()));
  if (!s) return fail(`"${ref}" is not a source of corpus ${c.id}`);
  const all = outlineOf(await headsOf(ctx, s.id), depth);
  const from = typeof args['from'] === 'number' ? Math.max(0, args['from']) : 0;
  const page = all.slice(from, from + 60);
  const f = await sourceFile(ctx, c.id, s.id);
  if (!f.outlined) await writeSourceFile(ctx, c.id, s.id, { ...f, outlined: now() });
  return text(
    cap(
      `Outline of “${s.title}” (${s.id}) to depth ${String(depth)} — ${String(all.length)} entries, ${String(s.chunks)} chunks, ${String(s.pages)} pages:\n${page.map(outlineLine).join('\n')}` +
        (from + 60 < all.length ? `\n… ${String(all.length - from - 60)} more: from ${String(from + 60)}` : ''),
    ),
  );
}

/* ---------- digests and the synthesis ---------- */

function sourceOf(c: Corpus, ref: string): CorpusSource | undefined {
  const r = ref.toLowerCase();
  return c.sources.find(x => x.id === r) ?? c.sources.find(x => r.length >= 8 && x.id.startsWith(r));
}

async function digestSave(args: Args, ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const s = sourceOf(c, argStr(args, 'source'));
  if (!s) return fail('source: a source of this corpus');
  if (excluded(c.scope, s.id)) return fail(`“${s.title}” is excluded by the learner’s scope: it needs no digest`);
  const raw = typeof args['digest_json'] === 'string' ? args['digest_json'] : '';
  if (raw.length > DIGEST_MAX_CHARS) return fail(`digest_json: at most ${String(DIGEST_MAX_CHARS)} characters — summaries, not the text`);
  const read = await readState(ctx, c, s.id);
  if (!read.ok) return fail(`“${s.title}” is not read yet, so no digest can be saved: ${read.missing}`);
  const heads = await headsOf(ctx, s.id);
  const r = checkDigest(json(raw), heads, await chunksNeeded(ctx, c, s.id));
  if (!r.ok) return fail(`The digest of “${s.title}” has ${String(r.problems.length)} problem(s):\n- ${r.problems.join('\n- ')}`);
  const unknown = r.value.overlaps.filter(o => !c.sources.some(x => x.id === o.source || x.id.startsWith(o.source.toLowerCase())));
  await putDigest(ctx, c, {
    source: s.id,
    revision: s.revision,
    saved: now(),
    digest: r.value,
    outOfScope: r.outOfScope,
    chars: raw.length,
  });
  const left: string[] = [];
  for (const x of c.sources) if (!excluded(c.scope, x.id) && !(await getDigest(ctx, c, x.id))) left.push(x.id);
  return text(
    `✅ Digest of “${s.title}” saved (${String(r.value.concepts.length)} concepts, ${String(r.value.outline.length)} parts${r.outOfScope.length ? `, ${String(r.outOfScope.length)} set aside` : ''}).` +
      [...r.warnings, ...(unknown.length ? [`overlaps name sources outside the corpus: ${unknown.map(o => o.source).join(', ')}`] : [])]
        .map(w => `\n⚠️ ${w}`)
        .join('') +
      (left.length
        ? `\n${String(left.length)} source(s) still without a digest.`
        : '\nEvery source in scope has its digest: next, synthesis_save.'),
  );
}

async function digestGet(args: Args, ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const ref = argStr(args, 'source');
  if (ref === 'synthesis') {
    const s = await getSynthesis(ctx, c);
    return s ? text(JSON.stringify(s)) : fail('no synthesis saved yet (synthesis_save)');
  }
  if (ref) {
    const s = sourceOf(c, ref);
    if (!s) return fail(`"${ref}" is not a source of corpus ${c.id}`);
    const d = await getDigest(ctx, c, s.id);
    return d ? text(JSON.stringify({ source: s.id, title: s.title, ...d.digest })) : fail(`“${s.title}” has no digest yet`);
  }
  const from = typeof args['from'] === 'number' ? Math.max(0, args['from']) : 0;
  const rows: string[] = [];
  for (const s of c.sources.slice(from, from + LIST_MAX)) {
    const d = excluded(c.scope, s.id) ? null : await getDigest(ctx, c, s.id);
    rows.push(
      `- “${s.title}” (${s.id}): ${excluded(c.scope, s.id) ? 'excluded' : d ? `saved · ${String(d.chars)} chars · ${String(d.digest.concepts.length)} concepts · ${d.digest.level} · ${d.digest.kind}` : 'MISSING'}`,
    );
  }
  const syn = await getSynthesis(ctx, c);
  return text(
    `Digests of corpus ${c.id} (source: one in full; "synthesis": the synthesis):\n${rows.join('\n')}` +
      (c.sources.length > from + LIST_MAX
        ? `\n… ${String(c.sources.length - from - LIST_MAX)} more: from ${String(from + LIST_MAX)}`
        : '') +
      `\nSynthesis: ${syn ? `saved (${String(syn.domains.length)} domains, ${String(syn.inventory)} concepts)` : 'not yet'}`,
  );
}

async function synthesisSave(args: Args, ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const cs = await flowChecks(ctx, c);
  const survey = cs.find(x => x.step === 'survey');
  if (!survey?.ok) return fail(`The synthesis waits for the survey: ${survey?.detail ?? ''}`);
  const raw = typeof args['synthesis_json'] === 'string' ? args['synthesis_json'] : '';
  if (raw.length > SYNTHESIS_MAX_CHARS) return fail(`synthesis_json: at most ${String(SYNTHESIS_MAX_CHARS)} characters`);
  const live = c.sources.filter(s => !excluded(c.scope, s.id));
  const r = checkSynthesis(json(raw), new Set(live.map(s => s.id)), new Set(live.filter(s => s.role === 'main').map(s => s.id)));
  if (!r.ok) return fail(`The synthesis has ${String(r.problems.length)} problem(s):\n- ${r.problems.join('\n- ')}`);
  await putSynthesis(ctx, c, r.value);
  return text(
    `✅ Synthesis saved: ${String(r.value.domains.length)} domains, ${String(r.value.inventory)} concepts. Next: noema_create_roadmap with corpus_id "${c.id}", prepare: false, every step's files citing indexed sources as "rag:<source id> pp. a–b" (files: [{ "source": "<id>" }] for each source).`,
  );
}

/* ---------- coverage, probe, waiver, report ---------- */

async function theMap(args: Args, ctx: ToolContext, c: Corpus): Promise<{ m: MapNow; e: RoadmapEntry } | { error: string }> {
  const rid = roadmapId(c, argStr(args, 'curriculum_id'));
  if (!rid)
    return { error: `no Roadmap drafted from corpus ${c.id} yet: noema_create_roadmap with corpus_id "${c.id}" and prepare: false` };
  const m = await mapNow(ctx, c, rid);
  if (!m) return { error: `the Roadmap ${rid} is gone from this account` };
  return { m, e: c.roadmaps[rid] ?? newRoadmapEntry(rid, c.scope?.version ?? 1, now()) };
}
const required = (rows: readonly SourceCoverage[]): SourceCoverage[] => rows.filter(r => r.required);
const gapCount = (rows: readonly SourceCoverage[]): number => required(rows).reduce((a, r) => a + r.gapPages, 0);

/** Write the entry; a map that still has gaps or misses counts as one round (once per map). */
async function settle(
  ctx: ToolContext,
  c: Corpus,
  m: MapNow,
  e: RoadmapEntry,
  gaps: number,
): Promise<{ c: Corpus; e: RoadmapEntry; audited: boolean }> {
  const misses = e.probe?.mapHash === m.mapHash ? e.probe.misses.length : 0;
  let ne = e;
  const probed = e.probe?.mapHash === m.mapHash;
  if ((gaps || misses) && !e.rounds.some(r => r.mapHash === m.mapHash))
    ne = { ...ne, rounds: [...ne.rounds, { at: now(), mapHash: m.mapHash, gaps, misses }] };
  const waived = e.waiver?.mapHash === m.mapHash;
  const audited = (!gaps && probed && !misses) || waived;
  if (audited && ne.audited?.mapHash !== m.mapHash) ne = { ...ne, audited: { at: now(), mapHash: m.mapHash, waived } };
  // a check of this map that fails now takes back its audit, its report and its approval
  if (!audited && ne.audited?.mapHash === m.mapHash) ne = { ...ne, audited: null, reported: null, approved: null };
  const nc = await saveCorpus(ctx, { ...c, roadmaps: { ...c.roadmaps, [e.id]: ne } });
  return { c: nc, e: ne, audited };
}

async function coverage(args: Args, ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const t = await theMap(args, ctx, c);
  if ('error' in t) return fail(t.error);
  let e = t.e;
  const decl = Array.isArray(args['out_of_scope']) ? (args['out_of_scope'] as Record<string, unknown>[]) : [];
  const problems: string[] = [];
  const added: OutOfScopeRange[] = [];
  for (const [i, d] of decl.entries()) {
    const s = sourceOf(c, typeof d['source'] === 'string' ? d['source'] : '');
    const a = Number(d['from_page']),
      b = Number(d['to_page']),
      reason = (typeof d['reason'] === 'string' ? d['reason'] : '').trim();
    if (!s) problems.push(`out_of_scope[${String(i)}]: not a source of this corpus`);
    else if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || (s.pages && b > s.pages))
      problems.push(`out_of_scope[${String(i)}]: pages ${String(a)}–${String(b)} are not inside 1–${String(s.pages)}`);
    else if (reason.length < MIN_REASON) problems.push(`out_of_scope[${String(i)}]: a reason of at least ${String(MIN_REASON)} characters`);
    else added.push({ source: s.id, from: a, to: b, reason: reason.slice(0, 300) });
  }
  if (problems.length) return fail(problems.join('\n'));
  if (added.length) e = { ...e, outOfScope: [...e.outOfScope, ...added] };
  const c1 = added.length ? { ...c, roadmaps: { ...c.roadmaps, [e.id]: e } } : c;
  const rows = await coverageRows(ctx, c1, t.m);
  const gaps = gapCount(rows);
  const st = await settle(ctx, c1, t.m, e, gaps);
  const from = typeof args['from'] === 'number' ? Math.max(0, args['from']) : 0;
  const shown = rows.slice(from, from + LIST_MAX);
  const gapList = required(rows)
    .flatMap(r => r.gaps.map(g => `“${r.title}” (${r.id}) pp. ${rangesText([g])}`))
    .slice(0, LIST_MAX);
  const head = `Coverage of corpus ${c.id} by Roadmap ${e.id} (computed from the map${added.length ? `; ${String(added.length)} range(s) set aside now` : ''}): ${String(gaps)} gap page(s) in ${String(required(rows).filter(r => r.gapPages).length)} source(s).`;
  const verdict = st.audited
    ? `\n✅ AUDITED${st.e.audited?.waived ? ' (gaps waived by the owner)' : ''}: every page is in a step or set aside with a reason, and the last probe found nothing missing. Next: action report.`
    : gaps
      ? `\nGAPS — round ${String(st.e.rounds.length)} of ${String(MAX_ROUNDS)}. Assign each range to a step (noema_extend_roadmap for new steps; a step's files cannot change, so add a step or a part) or set it aside here with out_of_scope and a reason; then coverage again.${needsWaiver(st.e) ? ` ${String(st.e.rounds.length)} rounds found gaps: fix them, or show the learner this list and, if THEY waive them, call action waive with their words.` : ''}\nFirst gaps:\n- ${gapList.join('\n- ')}`
      : `\nNo gap. Next: action probe on this map (concepts from the digests and random chunks).`;
  return text(
    cap(
      `${head}\n${coverageTable(shown)}${rows.length > from + LIST_MAX ? `\n… ${String(rows.length - from - LIST_MAX)} more sources: from ${String(from + LIST_MAX)}` : ''}${verdict}`,
    ),
  );
}

/** a deterministic pick of n of xs for this map */
function pick<T>(xs: readonly T[], n: number, seed: string): T[] {
  const order = xs.map((x, i) => ({ x, k: hash36(`${seed}:${String(i)}`) })).sort((a, b) => a.k.localeCompare(b.k));
  return order.slice(0, n).map(o => o.x);
}

async function probe(args: Args, ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const t = await theMap(args, ctx, c);
  if ('error' in t) return fail(t.error);
  const rows = await coverageRows(ctx, c, t.m);
  const cov = new Map(rows.map(r => [r.id, r]));
  const req = required(rows);
  if (!req.length) return fail('no source of the corpus is required by the scope: nothing to probe');
  // the concepts: given, else a sample of the digests' inventory (its own pages are not used: the search decides)
  let concepts = list(args['concepts']).slice(0, PROBE_MAX);
  if (!concepts.length) {
    const inv: string[] = [];
    for (const r of req) {
      const d = await getDigest(ctx, c, r.id);
      if (d) for (const k of [...d.digest.concepts, ...conceptPages(d, await headsOf(ctx, r.id)).keys()]) if (!inv.includes(k)) inv.push(k);
    }
    concepts = pick(inv, 10, t.m.mapHash);
  }
  const ids = req.map(r => r.id);
  const results: { concept: string; hits: ProbeHit[] }[] = [];
  for (const q of concepts) {
    let embedding: number[] | null = null;
    if (ctx.embedder)
      try {
        embedding = await ctx.embedder.query(q);
      } catch {
        embedding = null;
      }
    const hits = await ctx.rag.search({ q, embedding, model: ctx.embedder?.model ?? null, sources: ids, limit: 3 });
    results.push({ concept: q, hits: hits.map(h => ({ source: h.source_id, pageFrom: h.page_from, pageTo: h.page_to })) });
  }
  const per = typeof args['random'] === 'number' ? Math.max(0, Math.min(10, args['random'])) : 3;
  const chunks: ProbeHit[] = [];
  for (const r of req) {
    const heads = await headsOf(ctx, r.id);
    for (const h of pick(heads, per, `${t.m.mapHash}:${r.id}`)) chunks.push({ source: r.id, pageFrom: h.pageFrom, pageTo: h.pageTo });
  }
  const misses = probeMisses(results, chunks, cov, t.m.refs);
  const e: RoadmapEntry = { ...t.e, probe: { at: now(), mapHash: t.m.mapHash, concepts: concepts.length, chunks: chunks.length, misses } };
  const st = await settle(ctx, c, t.m, e, gapCount(rows));
  const head = `Probe of Roadmap ${e.id}: ${String(concepts.length)} concept(s), ${String(chunks.length)} random chunk(s).`;
  if (!misses.length)
    return text(
      `${head} No miss.${st.audited ? ' ✅ AUDITED: next, action report.' : gapCount(rows) ? ' Coverage still has gaps: action coverage lists them.' : ''}`,
    );
  return text(
    cap(
      `${head} ${String(misses.length)} MISS(ES) — pages no step cites:\n${misses
        .slice(0, LIST_MAX)
        .map(x => `- ${x.concept}: “${c.sources.find(s => s.id === x.source)?.title ?? x.source}” pp. ${x.pages} — nearest: ${x.nearest}`)
        .join(
          '\n',
        )}${misses.length > LIST_MAX ? `\n… ${String(misses.length - LIST_MAX)} more` : ''}\nFix (a new step or part with noema_extend_roadmap, or set aside with a reason in action coverage), then coverage and probe again.`,
    ),
  );
}

async function waive(args: Args, ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const t = await theMap(args, ctx, c);
  if ('error' in t) return fail(t.error);
  if (!needsWaiver(t.e))
    return fail(
      `A waiver is for gaps left after ${String(MAX_ROUNDS)} audit rounds; this Roadmap had ${String(t.e.rounds.length)}. Fix the gaps instead.`,
    );
  const reply = argStr(args, 'learner_reply');
  const p = replyProblem(reply, 'waiver');
  if (p) return fail(p);
  const rows = await coverageRows(ctx, c, t.m);
  const gaps = required(rows)
    .filter(r => r.gapPages)
    .map(r => `“${r.title}” pp. ${rangesText(r.gaps, 20)}`)
    .join('; ');
  const misses = t.e.probe?.mapHash === t.m.mapHash ? t.e.probe.misses.length : 0;
  const e: RoadmapEntry = {
    ...t.e,
    waiver: {
      at: now(),
      mapHash: t.m.mapHash,
      quote: reply,
      gaps: `${gaps || 'no page gap'}${misses ? `; ${String(misses)} probe miss(es)` : ''}`.slice(0, 4000),
    },
  };
  const st = await settle(ctx, c, t.m, e, gapCount(rows));
  return text(
    `✅ Waiver stored with the learner’s words “${reply.slice(0, 200)}” and what it waives: ${e.waiver?.gaps ?? ''}.${st.audited ? ' The map counts as audited. Next: action report.' : ''}`,
  );
}

/** The learner approves the audited, reported map in the chat, in their own words (the prepare gate opens). */
async function approve(args: Args, ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const t = await theMap(args, ctx, c);
  if ('error' in t) return fail(t.error);
  const cs = await flowChecks(ctx, c, t.e.id);
  const open = cs.find(x => x.step !== 'approve' && !x.ok);
  if (open) return fail(`The map cannot be approved yet — ${open.step}: ${open.detail}`);
  const reply = argStr(args, 'learner_reply');
  const p = replyProblem(reply, 'confirm');
  if (p) return fail(p);
  await saveCorpus(ctx, {
    ...c,
    roadmaps: { ...c.roadmaps, [t.e.id]: { ...t.e, approved: { at: now(), mapHash: t.m.mapHash, quote: reply.slice(0, 4000) } } },
  });
  return text(
    `✅ Map approved with the learner’s words “${reply.slice(0, 200)}”. noema_curriculum_task now hands out chapter plans and steps to prepare. A later change to the map asks for a new audit and approval.`,
  );
}

async function report(args: Args, ctx: ToolContext, c: Corpus): Promise<ToolResult> {
  const t = await theMap(args, ctx, c);
  if ('error' in t) return fail(t.error);
  const rows = await coverageRows(ctx, c, t.m);
  const cs = await flowChecks(ctx, c, t.e.id);
  const cov = cs.find(x => x.step === 'coverage');
  const concepts = await conceptSteps(ctx, c, t.m);
  const cur = t.m.cur;
  const lv = (cur.levels as { id: string }[] | undefined) ?? [];
  const reasons = rows
    .flatMap(r => r.reasons.slice(0, 3).map(x => `“${r.title}”: ${x.reason} (pp. ${rangesText(x.ranges, 6)})`))
    .slice(0, LIST_MAX);
  const text0 =
    `REPORT — show it to the learner.\nRoadmap “${cur.title ?? cur.id}” (${cur.id}) from corpus “${c.title}” (${c.id}): ${String(Object.keys(cur.nodes).length)} steps, ${String(cur.edges.length)} links${lv.length ? `, levels ${lv.map(l => l.id).join(' · ')}` : ''}.\n` +
    `Scope: ${c.scope?.mode ?? ''}${c.scope?.mode === 'relevant' ? ` — “${c.scope.statement}”` : ''}. The learner’s words: ${(c.scope?.replies ?? []).map(r => `“${r.quote.slice(0, 300)}”`).join(' / ')}.\n` +
    `Coverage per source:\n${coverageTable(rows.slice(0, LIST_MAX))}${rows.length > LIST_MAX ? `\n… ${String(rows.length - LIST_MAX)} more sources` : ''}\n` +
    `Concepts of the digests: ${String(concepts.total)}, ${String(concepts.mapped)} in a step${concepts.unmapped.length ? `, ${String(concepts.unmapped.length)} only on pages set aside (${concepts.unmapped.slice(0, 8).join('; ')})` : ''}.\n` +
    `Audit rounds: ${t.e.rounds.length ? t.e.rounds.map((r, i) => `${String(i + 1)}. ${r.at.slice(0, 16)} — ${String(r.gaps)} gap pages, ${String(r.misses)} probe misses`).join('; ') : 'none needed'}.` +
    (t.e.waiver ? `\nWAIVED by the learner (“${t.e.waiver.quote.slice(0, 200)}”): ${t.e.waiver.gaps}` : '') +
    (reasons.length ? `\nSet aside, and why:\n- ${reasons.join('\n- ')}` : '') +
    (rows.some(r => r.flag)
      ? `\n⚠️ Risks: over 40 % set aside in ${rows
          .filter(r => r.flag)
          .map(r => `“${r.title}”`)
          .join(', ')}.`
      : '') +
    `\nState: ${cov?.ok ? 'audited' : `NOT audited — ${cov?.detail ?? ''}`}.\n` +
    `What the learner must do: review the map in noema-academy (Roadmaps › “${cur.title ?? cur.id}”), then approve it — in this chat in their own words (noema_corpus action approve with learner_reply), or in the app by reviewing or queuing a step; no step is prepared before that.`;
  if (cov?.ok)
    await saveCorpus(ctx, { ...c, roadmaps: { ...c.roadmaps, [t.e.id]: { ...t.e, reported: { at: now(), mapHash: t.m.mapHash } } } });
  return text(cap(text0));
}
