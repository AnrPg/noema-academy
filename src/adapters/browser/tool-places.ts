/**
 * ToolPlaces in the account's settings (src/ports/tool-places.ts): the key `toolPlaces` of the account's settings record
 * (`noema1:<account>:a:settings`, synced like every setting), read and written in ONE step on the device's key-value store —
 * the store is synchronous, so nothing runs between the read and the write. Every other setting stays exactly as stored. The
 * page's open lesson keeps a copy of the settings (the engine's S.settings): `mirror` tells it the new value at once, so its
 * next save writes the same choice, not an older one (review T30).
 */
import type { ToolPlaces } from '../../ports/tool-places.ts';
import { readToolPlaces, withToolPlace } from '../memory/tool-places.ts';

/** what the adapter needs of the account's store (NoemaCore's kv: Noema.kv) */
export interface SettingsKv {
  get(key: string): string | null;
  set(key: string, value: string): unknown;
}

export const TOOL_PLACES_SETTING = 'toolPlaces';

export function settingsToolPlaces(o: {
  readonly kv: SettingsKv;
  /** the key of the account's settings record, or null when no account is open */
  readonly key: () => string | null;
  /** the new choices, for the copies of the settings a page holds */
  readonly mirror?: (value: Readonly<Record<string, unknown>>) => void;
}): ToolPlaces {
  const read = (key: string): Record<string, unknown> => {
    try {
      const v = JSON.parse(o.kv.get(key) ?? '{}') as unknown;
      return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };
  return {
    all() {
      const key = o.key();
      return key ? readToolPlaces(read(key)[TOOL_PLACES_SETTING]) : {};
    },
    set(subject, tool, place) {
      const key = o.key();
      if (!key) return;
      const s = read(key);
      const next = withToolPlace(readToolPlaces(s[TOOL_PLACES_SETTING]), subject, tool, place);
      o.kv.set(key, JSON.stringify({ ...s, [TOOL_PLACES_SETTING]: next }));
      o.mirror?.(next);
    },
  };
}
