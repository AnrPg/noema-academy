/**
 * The digest of one source (docs/CORPUS_ROADMAP.md §4): what a survey worker writes after reading the source whole — its
 * outline with chunk ranges, the concepts of each part, assumed prerequisites, level, kind, overlaps and caveats — and the
 * synthesis over all digests. Checked by the server: size, shape, and that the outline accounts for every chunk in scope
 * (front matter, indexes and references listed out of scope with a reason). Pure.
 */
import { MIN_REASON, OUT_OF_SCOPE_WARN } from '../../rag/domain/index.ts';
import { pagesOfChunks, parseChunkSpan, rangesText, toRanges, type Head } from './outline.ts';

export const DIGEST_MAX_CHARS = 30_000;
export const SYNTHESIS_MAX_CHARS = 30_000;

export interface DigestPart {
  readonly chunks: string;
  readonly title: string;
  readonly concepts?: readonly string[];
  /** set: this part is left out, and why */
  readonly out_of_scope?: string;
}
export interface Digest {
  readonly outline: readonly DigestPart[];
  readonly concepts: readonly string[];
  readonly prerequisites: readonly string[];
  readonly level: string;
  readonly kind: string;
  readonly overlaps: readonly { readonly source: string; readonly topic: string }[];
  readonly caveats: readonly string[];
}

/** a digest as stored: the checked digest plus what the server computed from it */
export interface StoredDigest {
  readonly source: string;
  readonly revision: number;
  readonly saved: string;
  readonly digest: Digest;
  /** chunk ords of the parts left out → their reason */
  readonly outOfScope: readonly { readonly chunks: string; readonly reason: string }[];
  readonly chars: number;
}

const strs = (x: unknown, max: number, each = 300): string[] | null =>
  Array.isArray(x) && x.every(v => typeof v === 'string')
    ? x
        .map(v => v.trim().slice(0, each))
        .filter(Boolean)
        .slice(0, max)
    : x === undefined
      ? []
      : null;

/** Check a digest against the source's chunks (only the chunks in `need` must be accounted for). → the digest or problems. */
export function checkDigest(
  raw: unknown,
  heads: readonly Head[],
  need: ReadonlySet<number>,
): { ok: true; value: Digest; outOfScope: { chunks: string; reason: string }[]; warnings: string[] } | { ok: false; problems: string[] } {
  const p: string[] = [];
  const d = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!d)
    return { ok: false, problems: ['digest_json: ONE JSON object { outline, concepts, prerequisites, level, kind, overlaps, caveats }'] };
  const max = heads.length ? (heads[heads.length - 1]?.ord ?? 0) : 0;
  const outline: DigestPart[] = [];
  const seen = new Set<number>(),
    oos = new Set<number>();
  const oosOut: { chunks: string; reason: string }[] = [];
  if (!Array.isArray(d['outline']) || !d['outline'].length)
    p.push('outline: the parts of the source, each { chunks: "a-b", title, concepts?, out_of_scope? }');
  for (const [i, x] of (Array.isArray(d['outline']) ? (d['outline'] as unknown[]) : []).entries()) {
    const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : {};
    const span = typeof o['chunks'] === 'string' ? parseChunkSpan(o['chunks'], max) : null;
    const title = typeof o['title'] === 'string' ? o['title'].trim().slice(0, 200) : '';
    if (!span) {
      p.push(`outline[${String(i)}].chunks: chunk numbers like "4-17" inside 0–${String(max)}`);
      continue;
    }
    if (!title) p.push(`outline[${String(i)}].title is missing`);
    const reason = typeof o['out_of_scope'] === 'string' ? o['out_of_scope'].trim() : '';
    if (o['out_of_scope'] !== undefined && reason.length < MIN_REASON)
      p.push(`outline[${String(i)}].out_of_scope: a reason of at least ${String(MIN_REASON)} characters (why it is left out)`);
    const concepts = strs(o['concepts'], 80);
    if (concepts === null) p.push(`outline[${String(i)}].concepts: a list of strings`);
    for (const n of span) {
      seen.add(n);
      if (reason) oos.add(n);
    }
    if (reason) oosOut.push({ chunks: String(o['chunks']), reason: reason.slice(0, 300) });
    outline.push({
      chunks: String(o['chunks']).trim(),
      title,
      ...(concepts?.length ? { concepts } : {}),
      ...(reason ? { out_of_scope: reason.slice(0, 300) } : {}),
    });
  }
  const missing = [...need].filter(n => !seen.has(n));
  if (missing.length)
    p.push(
      `outline leaves ${String(missing.length)} chunk(s) of the scope unaccounted for: ${rangesText(toRanges(missing))} — every chunk belongs to a part, or to a part marked out_of_scope with a reason (front matter, index, references…)`,
    );
  const concepts = strs(d['concepts'], 400, 160);
  if (!concepts?.length) p.push('concepts: the deduplicated list of the concepts the source teaches (strings)');
  const prerequisites = strs(d['prerequisites'], 120, 200);
  if (prerequisites === null) p.push('prerequisites: a list of strings (what the source assumes the reader knows)');
  const caveats = strs(d['caveats'], 60, 300);
  if (caveats === null) p.push('caveats: a list of strings (OCR pages, tables, figures that carry meaning, errata…)');
  const level = typeof d['level'] === 'string' ? d['level'].trim().slice(0, 80) : '';
  const kind = typeof d['kind'] === 'string' ? d['kind'].trim().slice(0, 80) : '';
  if (!level) p.push('level: e.g. introductory, intermediate, advanced, mixed');
  if (!kind) p.push('kind: e.g. textbook, paper, lecture notes, slides, reference, exercises');
  const overlaps: { source: string; topic: string }[] = [];
  if (d['overlaps'] !== undefined && !Array.isArray(d['overlaps'])) p.push('overlaps: a list of { source, topic }');
  for (const x of Array.isArray(d['overlaps']) ? (d['overlaps'] as unknown[]) : []) {
    const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : {};
    if (typeof o['source'] === 'string' && typeof o['topic'] === 'string')
      overlaps.push({ source: o['source'].slice(0, 80), topic: o['topic'].slice(0, 200) });
    else p.push('overlaps: each { source: id of another source of the corpus, topic }');
  }
  if (p.length) return { ok: false, problems: p };
  const warnings: string[] = [];
  const inNeed = [...need].filter(n => oos.has(n)).length;
  if (need.size && inNeed / need.size > OUT_OF_SCOPE_WARN)
    warnings.push(
      `${String(Math.round((100 * inNeed) / need.size))} % of the source is marked out of scope — show the reasons to the learner`,
    );
  return {
    ok: true,
    value: {
      outline,
      concepts: concepts ?? [],
      prerequisites: prerequisites ?? [],
      level,
      kind,
      overlaps,
      caveats: caveats ?? [],
    },
    outOfScope: oosOut,
    warnings,
  };
}

/** The pages a digest leaves out: those whose every chunk is in a part marked out of scope. → page → reason */
export function digestOutOfScope(sd: StoredDigest, heads: readonly Head[]): Map<number, string> {
  const max = heads.length ? (heads[heads.length - 1]?.ord ?? 0) : 0;
  const reasonOf = new Map<number, string>();
  for (const o of sd.outOfScope) for (const n of parseChunkSpan(o.chunks, max) ?? []) reasonOf.set(n, o.reason);
  const out = new Map<number, string>();
  const byPage = new Map<number, Head[]>();
  for (const h of heads) for (let p = h.pageFrom; p <= h.pageTo; p++) byPage.set(p, [...(byPage.get(p) ?? []), h]);
  for (const [page, hs] of byPage) if (hs.every(h => reasonOf.has(h.ord))) out.set(page, reasonOf.get(hs[0]?.ord ?? -1) ?? '');
  return out;
}

/** concept → the pages of the part(s) that teach it (parts left out of scope excluded) */
export function conceptPages(sd: StoredDigest, heads: readonly Head[]): Map<string, Set<number>> {
  const max = heads.length ? (heads[heads.length - 1]?.ord ?? 0) : 0;
  const out = new Map<string, Set<number>>();
  for (const part of sd.digest.outline) {
    if (part.out_of_scope) continue;
    const span = parseChunkSpan(part.chunks, max);
    if (!span) continue;
    const pages = pagesOfChunks(heads, span);
    for (const c of part.concepts ?? []) out.set(c, new Set([...(out.get(c) ?? []), ...pages]));
  }
  return out;
}

/* ---------- the synthesis ---------- */

export interface Synthesis {
  readonly domains: readonly { readonly name: string; readonly sources: readonly string[]; readonly concepts: readonly string[] }[];
  readonly inventory: number;
  readonly notes: string;
}

/** Check the synthesis: 2–20 domains, each with sources of the corpus and concepts; every main source in scope in one. */
export function checkSynthesis(
  raw: unknown,
  sources: ReadonlySet<string>,
  required: ReadonlySet<string>,
): { ok: true; value: Synthesis } | { ok: false; problems: string[] } {
  const d = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!d) return { ok: false, problems: ['synthesis_json: ONE JSON object { domains: [{ name, sources, concepts }], inventory, notes }'] };
  const p: string[] = [];
  const domains: { name: string; sources: string[]; concepts: string[] }[] = [];
  const list = Array.isArray(d['domains']) ? (d['domains'] as unknown[]) : [];
  if (list.length < 2 || list.length > 20) p.push('domains: 2 to 20 domains (aim for 8–14 on a large corpus)');
  for (const [i, x] of list.entries()) {
    const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : {};
    const name = typeof o['name'] === 'string' ? o['name'].trim().slice(0, 120) : '';
    const srcs = strs(o['sources'], 200, 80) ?? [];
    const concepts = strs(o['concepts'], 300, 160) ?? [];
    if (!name) p.push(`domains[${String(i)}].name is missing`);
    const bad = srcs.filter(s => !sources.has(s));
    if (!srcs.length || bad.length)
      p.push(
        `domains[${String(i)}].sources: ids of sources of this corpus${bad.length ? ` (not in it: ${bad.slice(0, 5).join(', ')})` : ''}`,
      );
    if (!concepts.length) p.push(`domains[${String(i)}].concepts: the inventory concepts of this domain`);
    domains.push({ name, sources: srcs, concepts });
  }
  const used = new Set(domains.flatMap(x => x.sources));
  const left = [...required].filter(s => !used.has(s));
  if (left.length) p.push(`sources in scope that no domain names: ${left.slice(0, 10).join(', ')}`);
  const inventory = Number(d['inventory']);
  if (!Number.isInteger(inventory) || inventory < 1) p.push('inventory: how many deduplicated concepts the inventory holds');
  if (p.length) return { ok: false, problems: p };
  return { ok: true, value: { domains, inventory, notes: typeof d['notes'] === 'string' ? d['notes'].slice(0, 4000) : '' } };
}
