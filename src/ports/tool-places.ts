/**
 * ToolPlaces (docs/TOOL_TASKS.md §16, docs/adr/057; the owner's pick 3 B): where a learner does each course's tasks of a tool
 * with a free emulator — the emulator (LocalStack) or their own account — asked once per course. The choice holds no secret, so
 * it is one of the account's settings (`toolPlaces`: subject → tool → place) and follows the learner to their other devices.
 *
 * A change is ONE step of read, change and write (`set`), so that a lesson and Settings › Linked tools, or two tabs, never lose
 * each other's choice (review T30: a copy of the whole settings written back later lost the other's write).
 *
 * The contract suite every adapter passes: src/ports/contract/tool-places.contract.ts.
 */
import type { ToolPlace } from './tool.ts';

/** every course's choices: subject → tool → place */
export type ToolPlaceMap = Readonly<Record<string, Readonly<Record<string, ToolPlace>>>>;

export interface ToolPlaces {
  /** the choices as they are stored now (read again on every call: another tab or device may have changed them) */
  all(): ToolPlaceMap;
  /** sets (or, with null, forgets) one course's choice for one tool, leaving every other choice as it is stored now */
  set(subject: string, tool: string, place: ToolPlace | null): void;
}

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** the choices in a stored value, without anything else (an unknown place, a value that is not a map) */
export function readToolPlaces(v: unknown): Record<string, Record<string, ToolPlace>> {
  const out: Record<string, Record<string, ToolPlace>> = {};
  if (isObj(v))
    for (const [s, m] of Object.entries(v))
      if (isObj(m)) for (const [t, p] of Object.entries(m)) if (p === 'emulator' || p === 'account') (out[s] ??= {})[t] = p;
  return out;
}

/** the choices with one changed (pure: the adapters' shared step) */
export function withToolPlace(
  all: ToolPlaceMap,
  subject: string,
  tool: string,
  place: ToolPlace | null,
): Record<string, Record<string, ToolPlace>> {
  const next: Record<string, Record<string, ToolPlace>> = {};
  for (const [s, m] of Object.entries(all)) if (s !== subject) next[s] = { ...m };
  const mine: Record<string, ToolPlace> = Object.fromEntries(Object.entries(all[subject] ?? {}).filter(([t]) => t !== tool));
  if (place) mine[tool] = place;
  if (Object.keys(mine).length) next[subject] = mine;
  return next;
}
