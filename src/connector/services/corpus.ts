/* Corpora as the connector keeps them (docs/CORPUS_ROADMAP.md): the record in the learner's private storage
   (<uid>/corpus/<id>.json, one writer: the orchestrating chat), and per source the files parallel survey workers write
   without touching the record (<uid>/corpus/<id>/src-<source>.json: its reading jobs; digest-<source>.json: its digest),
   plus the synthesis. Every state a gate needs (read, digested, covered, audited, approved) is computed here from what is
   stored — the index's jobs and ledger, the digests, the Roadmap's map — never taken from the agent. */
import {
  CORPUS_FORMAT,
  CORPUS_RE,
  checks,
  chunksInRanges,
  conceptPages,
  coverageOf,
  digestOutOfScope,
  excluded,
  inScope,
  mapKey,
  refuseLater,
  scopeQuestion,
  scopeSet,
  stepRefs,
  type Corpus,
  type FlowState,
  type Head,
  type RoadmapState,
  type SourceCoverage,
  type SourceState,
  type StepCheck,
  type StepRef,
  type StoredDigest,
  type Synthesis,
} from '../../features/corpus/domain/index.ts';
import { pageRanges } from '../../features/rag/domain/index.ts';
import type { Curriculum } from '../engine/api.ts';
import type { ToolContext } from '../tool.ts';
import { hash36 } from '../util.ts';
import { curState, curricula } from './curricula.ts';
import { findSource } from './ragops.ts';

const base = (uid: string): string => `${uid}/corpus/`;
export const corpusPath = (uid: string, id: string): string => `${base(uid)}${id}.json`;
const srcPath = (uid: string, id: string, sid: string): string => `${base(uid)}${id}/src-${sid}.json`;
const digestPath = (uid: string, id: string, sid: string): string => `${base(uid)}${id}/digest-${sid}.json`;
const synthPath = (uid: string, id: string): string => `${base(uid)}${id}/synthesis.json`;

export async function loadCorpus(ctx: ToolContext, id: string): Promise<Corpus | null> {
  if (!CORPUS_RE.test(id)) return null;
  const c = await ctx.storage.json<Corpus>(corpusPath(ctx.uid, id));
  return c?.format === CORPUS_FORMAT ? c : null;
}
export async function saveCorpus(ctx: ToolContext, c: Corpus): Promise<Corpus> {
  const out = { ...c, updated: new Date().toISOString() };
  await ctx.storage.writeJson(corpusPath(ctx.uid, c.id), JSON.stringify(out), { noCache: true });
  return out;
}
export async function listCorpora(ctx: ToolContext): Promise<Corpus[]> {
  const objs = await ctx.storage.list(base(ctx.uid), 200);
  const out: Corpus[] = [];
  for (const o of objs.filter(x => /^k[a-z0-9]{8}\.json$/.test(x.name))) {
    const c = await loadCorpus(ctx, o.name.replace(/\.json$/, ''));
    if (c) out.push(c);
  }
  return out.sort((a, b) => b.updated.localeCompare(a.updated));
}
/** The corpus a Roadmap was drafted from (null: none). */
export async function corpusOfRoadmap(ctx: ToolContext, curriculumId: string): Promise<Corpus | null> {
  return (await listCorpora(ctx)).find(c => !!c.roadmaps[curriculumId]) ?? null;
}

/** The scope question when the scope is not stored from a learner's reply; null when it is. */
export const scopeBlock = (c: Corpus): string | null => (scopeSet(c) ? null : scopeQuestion(c));

/* ---------- per source ---------- */

interface SourceFile {
  outlined: string | null;
  jobs: string[];
}
export async function sourceFile(ctx: ToolContext, cid: string, sid: string): Promise<SourceFile> {
  const f = await ctx.storage.json<SourceFile>(srcPath(ctx.uid, cid, sid));
  return { outlined: f?.outlined ?? null, jobs: Array.isArray(f?.jobs) ? f.jobs : [] };
}
export async function writeSourceFile(ctx: ToolContext, cid: string, sid: string, f: SourceFile): Promise<void> {
  await ctx.storage.writeJson(srcPath(ctx.uid, cid, sid), JSON.stringify(f), { noCache: true });
}

const headCache = new WeakMap<ToolContext, Map<string, Head[]>>();
/** a source's chunks without their text (cached for one call) */
export async function headsOf(ctx: ToolContext, sid: string): Promise<Head[]> {
  let m = headCache.get(ctx);
  if (!m) headCache.set(ctx, (m = new Map<string, Head[]>()));
  const have = m.get(sid);
  if (have) return have;
  const hs = (await ctx.rag.headings(sid)).map(h => ({ ord: h.ord, pageFrom: h.page_from, pageTo: h.page_to, heading: h.heading }));
  m.set(sid, hs);
  return hs;
}

/** The chunks of a source the scope keeps. */
export async function chunksNeeded(ctx: ToolContext, c: Corpus, sid: string): Promise<Set<number>> {
  return chunksInRanges(await headsOf(ctx, sid), inScope(c.scope, sid));
}

/** Read: every chunk in scope was received through a closed reading job of this corpus, at the source's current revision,
    and has a disposition. → ok, or what is missing. */
export async function readState(ctx: ToolContext, c: Corpus, sid: string): Promise<{ ok: boolean; missing: string }> {
  const s = c.sources.find(x => x.id === sid);
  if (!s) return { ok: false, missing: 'not a source of this corpus' };
  const cur = await ctx.rag.get(sid);
  if (!cur) return { ok: false, missing: 'the source is gone from the index' };
  const need = await chunksNeeded(ctx, c, sid);
  if (!need.size) return { ok: true, missing: '' };
  const f = await sourceFile(ctx, c.id, sid);
  const done = new Set<number>();
  let open = 0;
  for (const jid of f.jobs) {
    const j = await ctx.rag.getJob(jid);
    const js = j?.sources.find(x => x.id === sid);
    if (!j || !js || (js.revision ?? 1) !== cur.revision) continue;
    if (j.status !== 'closed') {
      open++;
      continue;
    }
    for (const it of await ctx.rag.items(jid)) if (it.sourceId === sid && it.readAt && it.status) done.add(it.ord);
  }
  const left = [...need].filter(n => !done.has(n));
  if (!left.length) return { ok: true, missing: '' };
  return {
    ok: false,
    missing: `${String(left.length)} of ${String(need.size)} chunk(s) in scope are not read and decided in a closed reading job of this corpus (chunks ${pageRanges(left, 8)})${open ? `; ${String(open)} job(s) still open — finish the ledger and close them` : f.jobs.length ? '' : ' — start one with noema_source_job, corpus_id and source'}`,
  };
}

/** the chunks a digest must account for, as a key: a scope that keeps other pages makes the digest stale */
const needKey = async (ctx: ToolContext, c: Corpus, sid: string): Promise<string> =>
  hash36([...(await chunksNeeded(ctx, c, sid))].sort((a, b) => a - b).join(','));
type Kept<T> = T & { need?: string };
export async function getDigest(ctx: ToolContext, c: Corpus, sid: string): Promise<StoredDigest | null> {
  const d = await ctx.storage.json<Kept<StoredDigest>>(digestPath(ctx.uid, c.id, sid));
  const s = c.sources.find(x => x.id === sid);
  return d && s && d.revision === s.revision && d.need === (await needKey(ctx, c, sid)) ? d : null;
}
export async function putDigest(ctx: ToolContext, c: Corpus, d: StoredDigest): Promise<void> {
  const kept: Kept<StoredDigest> = { ...d, need: await needKey(ctx, c, d.source) };
  await ctx.storage.writeJson(digestPath(ctx.uid, c.id, d.source), JSON.stringify(kept), { noCache: true });
}
/** what a synthesis was made from: the scope, the sources and their digests — any change asks for a new synthesis */
async function synthBasis(ctx: ToolContext, c: Corpus): Promise<string> {
  const parts = await Promise.all(
    c.sources.map(async s => `${s.id}:${excluded(c.scope, s.id) ? 'x' : ((await getDigest(ctx, c, s.id))?.saved ?? '-')}`),
  );
  return hash36(`${String(c.scope?.version ?? 0)}|${parts.sort().join('|')}`);
}
export async function getSynthesis(ctx: ToolContext, c: Corpus): Promise<(Synthesis & { saved: string }) | null> {
  const s = await ctx.storage.json<Kept<Synthesis & { saved: string }>>(synthPath(ctx.uid, c.id));
  return s && s.need === (await synthBasis(ctx, c)) ? s : null;
}
export async function putSynthesis(ctx: ToolContext, c: Corpus, s: Synthesis): Promise<void> {
  const kept = { ...s, saved: new Date().toISOString(), need: await synthBasis(ctx, c) };
  await ctx.storage.writeJson(synthPath(ctx.uid, c.id), JSON.stringify(kept), { noCache: true });
}

export async function sourceStates(ctx: ToolContext, c: Corpus): Promise<SourceState[]> {
  return Promise.all(
    c.sources.map(async s => {
      const ex = excluded(c.scope, s.id);
      const [f, r, d] = await Promise.all([
        sourceFile(ctx, c.id, s.id),
        ex ? Promise.resolve({ ok: true, missing: '' }) : readState(ctx, c, s.id),
        ex ? Promise.resolve(null) : getDigest(ctx, c, s.id),
      ]);
      return {
        id: s.id,
        title: s.title,
        role: s.role,
        excluded: ex,
        outlined: !!f.outlined,
        read: r.ok,
        readMissing: r.missing,
        digested: ex || !!d,
      };
    }),
  );
}

/* ---------- the Roadmap ---------- */

export interface MapNow {
  cur: Curriculum;
  refs: StepRef[];
  mapHash: string;
}
export async function mapNow(ctx: ToolContext, c: Corpus, curriculumId: string): Promise<MapNow | null> {
  const raw = (await curricula(ctx)).find(x => x.id === curriculumId);
  if (!raw) return null;
  const cur = await curState(ctx, raw, ctx.uid);
  const pages = new Map(c.sources.map(s => [s.id, s.pages]));
  const refs = stepRefs(cur.nodes, id => pages.get(id) ?? 0);
  // the audit is of one map under one scope: a new scope (asked again), a new step, link or level reopens it
  const shape = [
    ...Object.keys(cur.nodes)
      .sort()
      .map(id => `${id}@${JSON.stringify((cur.nodes[id] as { level?: unknown } | undefined)?.level ?? '')}`),
    ...cur.edges.map(e => `${e.from}>${e.to}`).sort(),
  ].join(',');
  return { cur, refs, mapHash: hash36(`${mapKey(refs)}#s${String(c.scope?.version ?? 0)}#m${shape}`) };
}
/** the latest Roadmap drafted from the corpus (or the one named) */
export function roadmapId(c: Corpus, given = ''): string | null {
  if (given) return c.roadmaps[given] ? given : null;
  const all = Object.values(c.roadmaps).sort((a, b) => b.created.localeCompare(a.created));
  return all[0]?.id ?? null;
}

/** Coverage of every source by the map, as the server computes it. */
export async function coverageRows(ctx: ToolContext, c: Corpus, m: MapNow): Promise<SourceCoverage[]> {
  const entry = c.roadmaps[m.cur.id];
  return Promise.all(
    c.sources.map(async s => {
      const heads = await headsOf(ctx, s.id);
      const d = await getDigest(ctx, c, s.id);
      return coverageOf(
        { source: s, heads, scope: inScope(c.scope, s.id), digestOut: d ? digestOutOfScope(d, heads) : new Map() },
        m.refs,
        entry?.outOfScope ?? [],
        c.scope?.statement ?? '',
      );
    }),
  );
}

/** concept → where it is taught (steps), for the report */
export async function conceptSteps(ctx: ToolContext, c: Corpus, m: MapNow): Promise<{ mapped: number; unmapped: string[]; total: number }> {
  const seen = new Set<string>(),
    unmapped: string[] = [];
  let mapped = 0;
  for (const s of c.sources) {
    if (excluded(c.scope, s.id)) continue;
    const d = await getDigest(ctx, c, s.id);
    if (!d) continue;
    for (const [concept, pages] of conceptPages(d, await headsOf(ctx, s.id))) {
      const k = concept.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      if (m.refs.some(r => r.source === s.id && [...pages].some(p => p >= r.from && p <= r.to))) mapped++;
      else unmapped.push(concept);
    }
  }
  return { mapped, unmapped, total: seen.size };
}

async function roadmapState(ctx: ToolContext, c: Corpus, cid: string): Promise<RoadmapState | null> {
  const entry = c.roadmaps[cid];
  const m = entry ? await mapNow(ctx, c, cid) : null;
  if (!entry || !m) return null;
  const cited = new Set(m.refs.map(r => r.source));
  const sourcesMissing = c.sources.filter(s => s.role === 'main' && !excluded(c.scope, s.id) && !cited.has(s.id)).map(s => s.id);
  const after = entry.audited?.at ?? '9';
  const approved =
    entry.approved?.mapHash === m.mapHash ||
    Object.values(m.cur.nodes).some(n => {
      const q = (n.pack as { queuedAt?: unknown } | null | undefined)?.queuedAt;
      return (typeof n.reviewed === 'string' && n.reviewed > after) || (typeof q === 'string' && q > after);
    });
  return { id: cid, entry, mapHash: m.mapHash, sourcesMissing, approved, reported: entry.reported?.mapHash === m.mapHash };
}

export async function flowState(ctx: ToolContext, c: Corpus, curriculumId = ''): Promise<FlowState> {
  const rid = roadmapId(c, curriculumId);
  const [sources, synth, roadmap] = await Promise.all([
    scopeSet(c) ? sourceStates(ctx, c) : Promise.resolve([] as SourceState[]),
    getSynthesis(ctx, c),
    rid ? roadmapState(ctx, c, rid) : Promise.resolve(null),
  ]);
  return { corpus: c, sources, synthesis: !!synth, roadmap };
}
export async function flowChecks(ctx: ToolContext, c: Corpus, curriculumId = ''): Promise<StepCheck[]> {
  return checks(await flowState(ctx, c, curriculumId));
}

/* ---------- indexed sources in a Roadmap plan ---------- */

/** A plan's indexed sources (docs/CORPUS_ROADMAP.md §6): a "files" entry { "source": "<id or sha256>" } (or a path
    "rag:<id>") becomes { path: "rag:<uuid>", pages } with the pages the index knows; a step's "rag:<id…> pp. a–b" gets the
    full id. The rest of the plan is checked as before (every file used, pages inside their file). Changes `d` in place. */
export async function indexedPlanFiles(ctx: ToolContext, d: unknown): Promise<{ sources: string[]; problems: string[] }> {
  const plan = d && typeof d === 'object' ? (d as { files?: unknown; steps?: unknown }) : {};
  const problems: string[] = [],
    ids = new Map<string, string>();
  const resolve = async (ref: string): Promise<string | null> => {
    const r = ref.trim().toLowerCase();
    const have = ids.get(r);
    if (have) return have;
    const s = await findSource(ctx, r);
    if (!s || s.status !== 'ready') return null;
    ids.set(r, s.id);
    ids.set(s.id, s.id);
    pagesOf.set(s.id, s.pages ?? 0);
    return s.id;
  };
  const pagesOf = new Map<string, number>(),
    listed = new Set<string>();
  if (Array.isArray(plan.files))
    for (const [i, f] of (plan.files as unknown[]).entries()) {
      const o = f && typeof f === 'object' ? (f as Record<string, unknown>) : null;
      if (!o) continue;
      const ref =
        typeof o['source'] === 'string' ? o['source'] : typeof o['path'] === 'string' && /^rag:/i.test(o['path']) ? o['path'].slice(4) : '';
      if (!ref) continue;
      const id = await resolve(ref);
      if (!id) {
        problems.push(`files[${String(i)}]: no indexed, ready source "${ref}" (noema_sources_indexed)`);
        continue;
      }
      listed.add(id);
      delete o['source'];
      o['path'] = `rag:${id}`;
      o['pages'] = pagesOf.get(id) ?? 0;
    }
  if (Array.isArray(plan.steps))
    for (const st of plan.steps as unknown[]) {
      const s = st && typeof st === 'object' ? (st as { ref?: unknown; files?: unknown }) : null;
      if (!s || !Array.isArray(s.files)) continue;
      const out: unknown[] = [];
      for (const f of s.files as unknown[]) {
        const m = typeof f === 'string' ? /^rag:([0-9a-f-]{8,64})(.*)$/i.exec(f.trim()) : null;
        if (!m) {
          out.push(f);
          continue;
        }
        const id = await resolve(m[1] ?? '');
        if (!id) problems.push(`step ${String(s.ref)}: no indexed, ready source "${m[1] ?? ''}"`);
        // the inventory bounds the pages: a source cited by a step and not listed in "files" would go unchecked
        else if (!listed.has(id))
          problems.push(`step ${String(s.ref)} cites "${id}": list it in the plan's "files" as { "source": "${id}" }`);
        // a whole source is cited with its pages, so a plan check can see them
        const rest = (m[2] ?? '').trim() || (id && pagesOf.get(id) ? `pp. 1–${String(pagesOf.get(id))}` : '');
        out.push(`rag:${id ?? m[1] ?? ''}${rest ? ' ' + rest : ''}`);
      }
      s.files = out;
    }
  return { sources: [...new Set(ids.values())], problems };
}

/** The gate of a tool that works on a corpus: null when it may go on; else the scope question, or the refusal that names
    what is missing. want: dag (drafting the Roadmap: plan sources given), extend (a new part), prepare (plans and steps). */
export async function corpusGate(
  ctx: ToolContext,
  c: Corpus,
  want: 'dag' | 'extend' | 'prepare',
  planSources: readonly string[] = [],
  curriculumId = '',
): Promise<{ question: boolean; text: string } | null> {
  const q = scopeBlock(c);
  if (q) return { question: true, text: q };
  if (want === 'extend') return null;
  const cs = await flowChecks(ctx, c, curriculumId);
  if (want === 'dag') {
    const no = refuseLater(cs, 'dag');
    if (no) return { question: false, text: `${no} (corpus ${c.id}; noema_pipeline action next names the next step)` };
    const stray = planSources.filter(id => !c.sources.some(s => s.id === id));
    const live = c.sources.filter(s => s.role === 'main' && !excluded(c.scope, s.id));
    const left = live.filter(s => !planSources.includes(s.id));
    const out: string[] = [];
    if (stray.length) out.push(`the plan cites indexed sources that are not in corpus ${c.id}: ${stray.join(', ')}`);
    if (left.length)
      out.push(
        `"files" must list every source of the corpus in scope, each used by a step — missing: ${left
          .slice(0, 10)
          .map(s => `“${s.title}” ({ "source": "${s.id}" })`)
          .join(', ')}`,
      );
    return out.length ? { question: false, text: `The draft gate refuses this plan:\n- ${out.join('\n- ')}` } : null;
  }
  const open = cs.find(x => !x.ok);
  return open
    ? {
        question: false,
        text: `Roadmap of corpus ${c.id}: no chapter plan or step is prepared before the map is audited, reported and approved by the learner — step “${open.step}” is not done: ${open.detail}.`,
      }
    : null;
}
