/**
 * Reading jobs and the coverage ledger (ADR 008): the use a job states (whole · range · enrich), the disposition of every
 * chunk, what is still open, and the report the learner reads when the job closes. Pure: the connector stores the rows
 * (noema_rag_jobs, noema_rag_job_items — cloud/supabase.sql §20) and calls these rules.
 */
import { pageRanges } from './pages.ts';

export const JOB_MODES = ['whole', 'range', 'enrich'] as const;
export type JobMode = (typeof JOB_MODES)[number];
export const DISPOSITIONS = ['covered', 'out_of_scope', 'used', 'rejected'] as const;
export type Disposition = (typeof DISPOSITIONS)[number];
/** a reason must say something */
export const MIN_REASON = 12;
/** a candidate this high in a search (rank ≤) that nobody used is reported as a relevant excerpt left unused */
export const RELEVANT_RANK = 5;
/** above this share of out-of-scope chunks in a whole job the report warns */
export const OUT_OF_SCOPE_WARN = 0.4;

export interface JobItem {
  readonly sourceId: string;
  readonly ord: number;
  readonly pageFrom: number;
  readonly pageTo: number;
  /** when a read or a search returned its text to the agent (null: never) */
  readonly readAt: string | null;
  /** its best rank in a search of this job (null: no search found it) */
  readonly rank: number | null;
  readonly status: Disposition | null;
  readonly target: string | null;
  readonly reason: string | null;
}
export interface LedgerEntry {
  readonly source: string;
  /** "0-14,17" or a list of numbers */
  readonly chunks: string | readonly number[];
  readonly status: string;
  readonly target?: string | undefined;
  readonly reason?: string | undefined;
}

/** "0-14, 17" → [0..14, 17] (at most 5 000 numbers), or the problem. */
export function parseOrds(spec: string | readonly number[]): { ok: true; value: number[] } | { ok: false; problem: string } {
  const out = new Set<number>();
  if (Array.isArray(spec)) {
    for (const n of spec as readonly unknown[])
      if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000) out.add(n);
      else return { ok: false, problem: `chunk numbers are whole numbers ≥ 0 (got ${JSON.stringify(n)})` };
  } else {
    for (const part of String(spec).split(',')) {
      const p = part.trim();
      if (!p) continue;
      const m = /^(\d+)\s*(?:[-–]\s*(\d+))?$/.exec(p);
      if (!m) return { ok: false, problem: `"${p}" is not a chunk number or range like 0-14` };
      const a = Number(m[1]),
        b = m[2] === undefined ? a : Number(m[2]);
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || b > 1_000_000)
        return { ok: false, problem: `"${p}": chunk numbers stop at 1 000 000` };
      if (b < a) return { ok: false, problem: `"${p}": a range goes up` };
      if (out.size + (b - a) > 5000) return { ok: false, problem: 'at most 5 000 chunks in one entry' };
      for (let i = a; i <= b; i++) out.add(i);
    }
  }
  if (!out.size) return { ok: false, problem: 'no chunk numbers' };
  return { ok: true, value: [...out].sort((x, y) => x - y) };
}

/** The status a mode accepts for an entry (enrich takes covered/out_of_scope as used/rejected), or the problem. */
export function dispositionFor(mode: JobMode, e: LedgerEntry): { ok: true; value: Disposition } | { ok: false; problem: string } {
  let s = e.status
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_') as Disposition;
  if (mode === 'enrich' && s === 'covered') s = 'used';
  if (mode === 'enrich' && s === 'out_of_scope') s = 'rejected';
  if (mode !== 'enrich' && s === 'used') s = 'covered';
  if (mode !== 'enrich' && s === 'rejected') s = 'out_of_scope';
  if (!(DISPOSITIONS as readonly string[]).includes(s))
    return { ok: false, problem: `status "${e.status}": ${mode === 'enrich' ? 'used or rejected' : 'covered or out_of_scope'}` };
  const target = (e.target ?? '').trim(),
    reason = (e.reason ?? '').trim();
  if ((s === 'covered' || s === 'used') && !target)
    return { ok: false, problem: `status ${s} needs target: where it is taught (a chapter, section or exercise id, or the lesson)` };
  if ((s === 'out_of_scope' || s === 'rejected') && reason.length < MIN_REASON)
    return { ok: false, problem: `status ${s} needs a reason of at least ${String(MIN_REASON)} characters that says why` };
  return { ok: true, value: s };
}

export interface Gaps {
  /** whole / range: chunks in scope never returned by a read or a search */
  readonly unread: readonly JobItem[];
  /** returned, but without a disposition (whole / range: every chunk; enrich: every candidate) */
  readonly undecided: readonly JobItem[];
  readonly total: number;
  readonly done: number;
}

/** What still stops a job from closing. */
export function gaps(mode: JobMode, items: readonly JobItem[]): Gaps {
  const scope = mode === 'enrich' ? items.filter(i => i.rank !== null || i.status !== null) : items;
  const unread = mode === 'enrich' ? [] : scope.filter(i => !i.readAt);
  const undecided = scope.filter(i => i.readAt && !i.status);
  return { unread, undecided, total: scope.length, done: scope.filter(i => i.status).length };
}

/** "src: 0-4, 9" lines for a list of items, grouped by source (at most `max` sources). */
export function itemRanges(items: readonly JobItem[], name: (id: string) => string, max = 8): string {
  const by = new Map<string, number[]>();
  for (const i of items) by.set(i.sourceId, [...(by.get(i.sourceId) ?? []), i.ord]);
  const lines = [...by].slice(0, max).map(([s, ords]) => `${name(s)}: chunks ${pageRanges(ords, 20)}`);
  return lines.join('; ') + (by.size > max ? '; …' : '');
}

export interface JobReport {
  readonly text: string;
  /** enrich: relevant excerpts that were not used */
  readonly unusedRelevant: readonly JobItem[];
  readonly warnings: readonly string[];
}

/** The report written when a job closes — the agent shows it to the learner (ADR 008 §4). */
export function jobReport(mode: JobMode, goal: string, items: readonly JobItem[], name: (id: string) => string): JobReport {
  const scope = mode === 'enrich' ? items.filter(i => i.status) : items;
  const count = (s: Disposition): number => scope.filter(i => i.status === s).length;
  const pagesOf = (xs: readonly JobItem[]): string =>
    pageRanges(
      xs.flatMap(i => [i.pageFrom, i.pageTo]),
      15,
    );
  const lines: string[] = [];
  const warnings: string[] = [];
  lines.push(`Reading job (${mode})${goal ? ` — ${goal}` : ''}: ${String(scope.length)} chunks decided.`);
  if (mode === 'enrich') {
    lines.push(`Used: ${String(count('used'))} · rejected: ${String(count('rejected'))}.`);
  } else {
    const out = count('out_of_scope');
    lines.push(`Covered: ${String(count('covered'))} · left out on purpose: ${String(out)}.`);
    if (mode === 'whole' && scope.length && out / scope.length > OUT_OF_SCOPE_WARN)
      warnings.push(
        `${String(Math.round((100 * out) / scope.length))} % of the source was left out — check the reasons below with the learner.`,
      );
  }
  // the reasons, grouped (a person sees a lazy reason at once)
  const reasons = new Map<string, JobItem[]>();
  for (const i of scope)
    if ((i.status === 'out_of_scope' || i.status === 'rejected') && i.reason) reasons.set(i.reason, [...(reasons.get(i.reason) ?? []), i]);
  if (reasons.size) {
    lines.push(mode === 'enrich' ? 'Not used, and why:' : 'Left out, and why:');
    for (const [r, xs] of [...reasons].sort((a, b) => b[1].length - a[1].length).slice(0, 15))
      lines.push(`- ${r} — ${String(xs.length)} chunk(s), ${itemRanges(xs, name, 3)} (pp. ${pagesOf(xs)})`);
  }
  const unusedRelevant = mode === 'enrich' ? items.filter(i => i.rank !== null && i.rank <= RELEVANT_RANK && i.status !== 'used') : [];
  if (unusedRelevant.length)
    lines.push(
      `Relevant excerpts found but not used (top ${String(RELEVANT_RANK)} of a search): ${String(unusedRelevant.length)} — ${itemRanges(unusedRelevant, name)} (pp. ${pagesOf(unusedRelevant)}). Tell the learner; they may want them in a later lesson.`,
    );
  const targets = new Set(scope.filter(i => i.target).map(i => i.target ?? ''));
  if (targets.size) lines.push(`Where it went: ${[...targets].slice(0, 20).join(', ')}${targets.size > 20 ? ', …' : ''}.`);
  return { text: [...lines, ...warnings.map(w => '⚠️ ' + w)].join('\n'), unusedRelevant, warnings };
}
