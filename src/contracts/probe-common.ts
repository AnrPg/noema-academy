/* noema-academy — what the image probes of phase 5 share (docs/adr/072 "Phase 5"): an image's own probe (Blender's, Wireshark's)
   prints ONE line `NOEMA-PROBE <nonce> <json>` on its stdout; the pure, bounded readers here take that line and keep of its
   JSON only what a shape names: unknown keys dropped, texts and lists cut, numbers rounded to 4 decimals, lists sorted (but
   for a list whose order means something, `ordered`: an object's material slots, the recent filters; review P18).
   Pure (no I/O). The shapes are src/contracts/probe-blender.ts and probe-wireshark.ts; a shape also gives the key paths of
   the tool's snapshot (TOOL_CATALOG paths), so a task's checks and the probe never drift apart. */
import type { Json } from './tool-task.ts';

/** a value's shape: a text, a number (rounded), a whole number, a yes/no, a list of numbers or texts or yes/nos, an object of
    named fields, or a list of one shape (at most `max`, sorted by a field or by itself, or kept in its order: `ordered`) */
export type Shape =
  | 'str'
  | 'num'
  | 'int'
  | 'bool'
  | 'nums'
  | 'strs'
  | 'bools'
  | { readonly obj: Readonly<Record<string, Shape>> }
  | { readonly list: Shape; readonly max: number; readonly sortBy?: string; readonly ordered?: true };

export const PROBE_TEXT_CHARS = 256;
/** a list of numbers, texts or yes/nos (a vector, a colour, a list of names) keeps this many */
export const PROBE_SMALL_LIST = 64;

/** the probe line's JSON for this nonce, or why there is none: no line (missing), two lines (forged), not JSON (unreadable) */
export function probeLine(
  out: string,
  nonce: string,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly why: string } {
  const lead = `NOEMA-PROBE ${nonce} `;
  let found: string | null = null;
  for (const line of out.split('\n')) {
    const l = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (!l.startsWith(lead)) continue;
    if (found !== null) return { ok: false, why: 'twice' };
    found = l.slice(lead.length);
  }
  if (found === null) return { ok: false, why: 'missing' };
  try {
    return { ok: true, value: JSON.parse(found) as unknown };
  } catch {
    return { ok: false, why: 'unreadable' };
  }
}

const round = (n: number): number => Math.round(n * 1e4) / 1e4 + 0;
const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);
const cmp = (a: Json, b: Json): number => {
  const x = typeof a === 'string' || typeof a === 'number' ? a : JSON.stringify(a);
  const y = typeof b === 'string' || typeof b === 'number' ? b : JSON.stringify(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

/** a value kept as its shape says (null: not of that shape; an object's missing or wrong field is left out) */
export function shaped(v: unknown, s: Shape): Json {
  if (s === 'str') return typeof v === 'string' ? v.slice(0, PROBE_TEXT_CHARS) : null;
  if (s === 'num') return typeof v === 'number' && Number.isFinite(v) ? round(v) : null;
  if (s === 'int') return typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : null;
  if (s === 'bool') return typeof v === 'boolean' ? v : null;
  if (s === 'nums' || s === 'strs' || s === 'bools') {
    if (!Array.isArray(v)) return null;
    const one = s === 'nums' ? 'num' : s === 'strs' ? 'str' : 'bool';
    return (v as unknown[]).slice(0, PROBE_SMALL_LIST).map(x => shaped(x, one));
  }
  if ('obj' in s) {
    if (!isObj(v)) return null;
    const out: Record<string, Json> = {};
    for (const [k, ks] of Object.entries(s.obj)) {
      if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
      const x = shaped(v[k], ks);
      if (x !== null || v[k] === null) out[k] = x;
    }
    return out;
  }
  if (!Array.isArray(v)) return null;
  // an ordered list keeps its first `max`; another is sorted whole, then cut, so which items stay never depends on the
  // probe's own order (review P18); the input is bounded by the probe's output cap
  const all = s.ordered ? (v as unknown[]).slice(0, s.max) : (v as unknown[]);
  const items = all.map(x => shaped(x, s.list)).filter(x => x !== null);
  if (s.ordered) return items;
  const by = s.sortBy;
  return (
    by
      ? items.sort((a, b) =>
          cmp(isObj(a) ? ((a as Record<string, Json>)[by] ?? null) : a, isObj(b) ? ((b as Record<string, Json>)[by] ?? null) : b),
        )
      : s.list === 'str' || s.list === 'num'
        ? items.sort(cmp)
        : items
  ).slice(0, s.max);
}

/** the key paths of a shape from `prefix` (TOOL_CATALOG paths): every field of every object, lists not written */
export function shapePaths(prefix: string, s: Shape): string[] {
  if (typeof s === 'string') return [prefix];
  if ('list' in s) return shapePaths(prefix, s.list);
  const out: string[] = [];
  for (const [k, ks] of Object.entries(s.obj)) out.push(...shapePaths(`${prefix}.${k}`, ks));
  return out;
}
