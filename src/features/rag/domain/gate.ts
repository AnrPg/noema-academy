/**
 * The 20-page gate (ADR 008 §5): a pack whose NEW source files add up to more than RAG_PAGE_THRESHOLD pages is saved only
 * when each of those files is indexed and a closed reading job for the subject covers it, and every `covered` target
 * names something that exists in the pack. Pure: noema_finish_upload / noema_save_pack hand in what they read.
 */
import { pageEquivalents } from './pages.ts';

/** the sum of all the sources' pages above which the index and a closed reading job are required */
export const RAG_PAGE_THRESHOLD = 20;
/** files already in the learner's account before this day are not checked again */
export const RAG_GATE_SINCE = '2026-12-15';

export interface GateSource {
  readonly id: string;
  readonly sha256?: string | undefined;
  readonly pageCount?: unknown;
  readonly chars?: unknown;
  readonly size?: unknown;
  readonly mime?: unknown;
  readonly file?: unknown;
}

/** The new files of a pack and their pages; `required` when together they pass the threshold. */
export function gateScope(
  sources: readonly GateSource[],
  before: ReadonlySet<string>,
): { pages: number; required: boolean; sources: GateSource[] } {
  const fresh = sources.filter(s => !before.has(s.id));
  const pages = fresh.reduce((a, s) => a + pageEquivalents(s), 0);
  return { pages, required: pages > RAG_PAGE_THRESHOLD, sources: fresh };
}

/** Every id of a pack a `covered` target may name: chapters, their sections, blocks and exercises. */
export function packIds(pack: unknown): Set<string> {
  const ids = new Set<string>();
  const walk = (x: unknown, depth: number): void => {
    if (depth > 4 || x === null || typeof x !== 'object') return;
    if (Array.isArray(x)) {
      for (const y of x) walk(y, depth);
      return;
    }
    const o = x as Record<string, unknown>;
    if (typeof o['id'] === 'string' && o['id']) ids.add(o['id']);
    for (const k of ['sections', 'blocks', 'exercises', 'cards', 'drills']) walk(o[k], depth + 1);
  };
  const chapters = pack !== null && typeof pack === 'object' ? (pack as Record<string, unknown>)['chapters'] : null;
  walk(chapters, 0);
  return ids;
}

/** A target names the pack when one of its words is an id of the pack ("ch03", "ch03/s2", "exercise ch03-e4"). */
export function targetInPack(target: string, ids: ReadonlySet<string>): boolean {
  if (ids.has(target.trim())) return true;
  return target.split(/[\s,;/:#()]+/).some(w => ids.has(w) || ids.has(w.replace(/^(ex|sec|blk|card)[:.]/, '')));
}

export interface IndexedRef {
  readonly id: string;
  readonly status: string;
}
export interface ClosedJobs {
  /** rag source id → the closed jobs of this subject that cover it */
  readonly covering: ReadonlyMap<string, readonly string[]>;
  /** the targets of their `covered` chunks */
  readonly targets: readonly string[];
}

/** The problems that stop the save (empty: it may go on). */
export function gateProblems(
  scope: ReturnType<typeof gateScope>,
  indexed: ReadonlyMap<string, IndexedRef>,
  jobs: ClosedJobs,
  ids: ReadonlySet<string>,
): string[] {
  if (!scope.required) return [];
  const out: string[] = [];
  for (const s of scope.sources) {
    const sha = (s.sha256 ?? '').toLowerCase();
    const ref = sha ? indexed.get(sha) : undefined;
    if (!sha) out.push(`source "${s.id}": its sha256 is missing (rebuild with make_pack.py, which records it)`);
    else if (!ref) out.push(`source "${s.id}" is not indexed: noema_source_index with its sha256 ${sha.slice(0, 12)}…`);
    else if (ref.status !== 'ready') out.push(`source "${s.id}" is still being indexed (${ref.status}): call noema_source_index again`);
    else if (!jobs.covering.get(ref.id)?.length)
      out.push(
        `source "${s.id}" has no closed reading job for this subject: noema_source_job (mode whole, range or enrich, subject_id), read, write the ledger, close it`,
      );
  }
  const bad = [...new Set(jobs.targets)].filter(t => !targetInPack(t, ids));
  if (bad.length)
    out.push(
      `${String(bad.length)} ledger target(s) name nothing in this pack: ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? ', …' : ''} — use chapter, section or exercise ids of the pack (noema_source_ledger again)`,
    );
  return out;
}
