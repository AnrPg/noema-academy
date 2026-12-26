/** ToolPlaces in memory (src/ports/tool-places.ts): the reference adapter and the tests' stand-in, with the pure steps every
    adapter of the port shares (review 2 U15: not in the port's module). */
import { TOOL_PLACES, type ToolPlace } from '../../ports/tool.ts';
import type { ToolPlaceMap, ToolPlaces } from '../../ports/tool-places.ts';

const isObj = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** the choices in a stored value, without anything else (an unknown place, a value that is not a map) */
export function readToolPlaces(v: unknown): Record<string, Record<string, ToolPlace>> {
  const out: Record<string, Record<string, ToolPlace>> = {};
  if (isObj(v))
    for (const [s, m] of Object.entries(v))
      if (isObj(m))
        for (const [t, p] of Object.entries(m)) if ((TOOL_PLACES as readonly unknown[]).includes(p)) (out[s] ??= {})[t] = p as ToolPlace;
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

export function memoryToolPlaces(): ToolPlaces {
  let all: Record<string, Record<string, ToolPlace>> = {};
  return {
    all: () => readToolPlaces(all),
    set(subject, tool, place) {
      all = withToolPlace(all, subject, tool, place);
    },
  };
}
