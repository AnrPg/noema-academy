/**
 * Coverage of a corpus by a Roadmap, computed from the stored map (never typed by the agent): per source, the pages its
 * steps cite, the pages set aside with a reason (the learner's scope, the digests, ranges declared during the audit), and
 * the gaps. And the probe: concepts and random chunks that land on no step. Pure (docs/CORPUS_ROADMAP.md §5).
 */
import { OUT_OF_SCOPE_WARN } from '../../rag/domain/index.ts';
import type { CorpusSource, OutOfScopeRange, PageRange, ProbeMiss } from './corpus.ts';
import { rangesText, textPages, toRanges, type Head } from './outline.ts';

/** "rag:<id> pp. a–b" — how a Roadmap step cites an indexed source (its files) */
export const RAG_REF = /^rag:([0-9a-f-]{36})(?:\s*(?:pp?\.?|pages?)\s*(\d{1,5})(?:\s*[-–—]\s*(\d{1,5}))?)?\s*$/i;

export interface StepRef {
  readonly step: string;
  readonly title: string;
  readonly source: string;
  readonly from: number;
  readonly to: number;
}

/** The indexed-source refs of a map's steps (whole-source refs span the source's pages). */
export function stepRefs(
  nodes: Readonly<Record<string, { readonly title?: string; readonly chatFiles?: unknown }>>,
  pagesOf: (source: string) => number,
): StepRef[] {
  const out: StepRef[] = [];
  for (const [id, n] of Object.entries(nodes)) {
    const files = Array.isArray(n.chatFiles) ? (n.chatFiles as unknown[]) : [];
    for (const f of files) {
      const m = RAG_REF.exec((typeof f === 'string' ? f : '').trim());
      if (!m) continue;
      const src = (m[1] ?? '').toLowerCase();
      const a = m[2] ? Number(m[2]) : 1,
        b = m[3] ? Number(m[3]) : m[2] ? Number(m[2]) : pagesOf(src) || 1;
      out.push({ step: id, title: n.title ?? id, source: src, from: a, to: Math.max(a, b) });
    }
  }
  return out;
}
/** what changes when the map's citations change (the audit is of one map) */
export const mapKey = (refs: readonly StepRef[]): string =>
  refs
    .map(r => `${r.step}:${r.source}:${String(r.from)}-${String(r.to)}`)
    .sort()
    .join('|');

export interface SourceInput {
  readonly source: CorpusSource;
  readonly heads: readonly Head[];
  /** the learner's scope for it: null all, [] excluded, else the pages kept */
  readonly scope: readonly PageRange[] | null;
  /** page → reason, from its digest */
  readonly digestOut: ReadonlyMap<number, string>;
}

export interface SourceCoverage {
  readonly id: string;
  readonly title: string;
  readonly role: CorpusSource['role'];
  readonly excluded: boolean;
  /** the gates require it (a main source not excluded) */
  readonly required: boolean;
  readonly pages: number;
  readonly text: number;
  readonly assigned: number;
  readonly outOfScope: number;
  readonly reasons: readonly { readonly reason: string; readonly ranges: readonly PageRange[] }[];
  readonly gaps: readonly PageRange[];
  readonly gapPages: number;
  /** share of the text pages set aside by the agent (digests, declared ranges) — not by the learner's scope */
  readonly setAsideShare: number;
  readonly flag: boolean;
  /** pages no step cites and set aside by the agent (digest / declared) */
  readonly setAside: ReadonlySet<number>;
  readonly cited: ReadonlySet<number>;
  readonly gapSet: ReadonlySet<number>;
}

export function coverageOf(
  input: SourceInput,
  refs: readonly StepRef[],
  declared: readonly OutOfScopeRange[],
  statement: string,
): SourceCoverage {
  const s = input.source;
  const text = textPages(input.heads);
  const excluded = input.scope !== null && input.scope.length === 0;
  const cited = new Set<number>();
  for (const r of refs) if (r.source === s.id) for (let p = r.from; p <= r.to; p++) cited.add(p);
  const reasonOf = new Map<number, string>();
  const scopeReason = `outside the learner's scope: ${statement || 'not chosen'}`.slice(0, 300);
  if (input.scope !== null) {
    for (const p of text) if (!input.scope.some(r => p >= r.from && p <= r.to)) reasonOf.set(p, scopeReason);
  }
  const setAside = new Set<number>();
  for (const [p, why] of input.digestOut)
    if (!reasonOf.has(p)) {
      reasonOf.set(p, why);
      setAside.add(p);
    }
  for (const d of declared)
    if (d.source === s.id)
      for (let p = d.from; p <= d.to; p++)
        if (!reasonOf.has(p)) {
          reasonOf.set(p, d.reason);
          setAside.add(p);
        }
  const gapSet = new Set<number>();
  let assigned = 0,
    oos = 0;
  const byReason = new Map<string, number[]>();
  for (const p of text) {
    if (cited.has(p)) assigned++;
    else if (reasonOf.has(p)) {
      oos++;
      const why = reasonOf.get(p) ?? '';
      byReason.set(why, [...(byReason.get(why) ?? []), p]);
    } else gapSet.add(p);
  }
  for (const p of setAside) if (cited.has(p)) setAside.delete(p);
  const required = s.role === 'main' && !excluded;
  const setAsideShare = text.size ? [...setAside].filter(p => text.has(p)).length / text.size : 0;
  return {
    id: s.id,
    title: s.title,
    role: s.role,
    excluded,
    required,
    pages: s.pages,
    text: text.size,
    assigned,
    outOfScope: oos,
    reasons: [...byReason].sort((a, b) => b[1].length - a[1].length).map(([reason, ps]) => ({ reason, ranges: toRanges(ps) })),
    gaps: toRanges(gapSet),
    gapPages: gapSet.size,
    setAsideShare,
    flag: setAsideShare > OUT_OF_SCOPE_WARN,
    setAside,
    cited,
    gapSet,
  };
}

/** The compact table: one line per source. */
export function coverageTable(rows: readonly SourceCoverage[]): string {
  return rows
    .map(
      r =>
        `- “${r.title}” (${r.id})${r.role === 'background' ? ' [background]' : ''}${r.excluded ? ' — EXCLUDED by the learner’s scope' : ''}: ${String(r.text)} text pages · ${String(r.assigned)} in steps · ${String(r.outOfScope)} set aside · ${r.required || r.gapPages ? `${String(r.gapPages)} gap pages${r.gapPages ? ` (${rangesText(r.gaps, 6)})` : ''}` : 'not required'}${r.flag ? ` · ⚠️ ${String(Math.round(r.setAsideShare * 100))} % set aside by the agent: check the reasons with the learner` : ''}`,
    )
    .join('\n');
}

/** The nearest step that cites a source to some pages. */
export function nearestStep(refs: readonly StepRef[], source: string, from: number, to: number): string {
  let best: StepRef | null = null,
    dist = Infinity;
  for (const r of refs) {
    if (r.source !== source) continue;
    const d = r.to < from ? from - r.to : r.from > to ? r.from - to : 0;
    if (d < dist) [best, dist] = [r, d];
  }
  return best
    ? `“${best.title}” (${best.step}, pp. ${String(best.from)}–${String(best.to)}${dist ? `, ${String(dist)} page(s) away` : ''})`
    : 'no step cites this source';
}

export interface ProbeHit {
  readonly source: string;
  readonly pageFrom: number;
  readonly pageTo: number;
}

/** A concept misses when its best hit lands on a gap, or when none of its best hits lands on a page a step cites and one
    lands on pages the agent set aside (the learner's own scope exclusions never count). A random chunk misses when it touches
    a gap. */
export function probeMisses(
  concepts: readonly { readonly concept: string; readonly hits: readonly ProbeHit[] }[],
  chunks: readonly ProbeHit[],
  cov: ReadonlyMap<string, SourceCoverage>,
  refs: readonly StepRef[],
): ProbeMiss[] {
  const pages = (h: ProbeHit): number[] => Array.from({ length: h.pageTo - h.pageFrom + 1 }, (_, i) => h.pageFrom + i);
  const out: ProbeMiss[] = [];
  const miss = (concept: string, h: ProbeHit): void => {
    out.push({
      concept,
      source: h.source,
      pages: h.pageFrom === h.pageTo ? String(h.pageFrom) : `${String(h.pageFrom)}–${String(h.pageTo)}`,
      nearest: nearestStep(refs, h.source, h.pageFrom, h.pageTo),
    });
  };
  for (const c of concepts) {
    const hits = c.hits.filter(h => cov.get(h.source)?.required);
    if (!hits.length) continue;
    const best = hits[0];
    const on = (h: ProbeHit, k: 'gapSet' | 'setAside' | 'cited'): boolean => pages(h).some(p => cov.get(h.source)?.[k].has(p));
    // the best hit on a gap; or the concept only on pages the agent set aside (an index page ranked first is not a miss)
    if (best && on(best, 'gapSet')) miss(c.concept, best);
    else if (!hits.some(h => on(h, 'cited'))) {
      const bad = hits.find(h => on(h, 'gapSet') || on(h, 'setAside'));
      if (bad) miss(c.concept, bad);
    }
  }
  for (const h of chunks) if (pages(h).some(p => cov.get(h.source)?.gapSet.has(p))) miss(`(random chunk)`, h);
  return out;
}
