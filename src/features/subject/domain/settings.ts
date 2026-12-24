/**
 * The open subject's copy of the account's settings (a:settings) and how a save writes it back. a:settings has other
 * writers too (the character, the menus' language, the native language, a course…): the page keeps what it last read or
 * wrote, key by key, and a save writes only the keys changed HERE, so it can never put an older copy back over a choice
 * made elsewhere (a new character chosen in the frame while this subject was open). Pure.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';

export type Settings = Record<string, unknown>;

/** the page's defaults (apiKey: the device's Gemini key, else the site's default key) */
export const SETTINGS_DEFAULT: Readonly<Settings> = Object.freeze({
  model: '',
  models: [],
  theme: 'auto',
  sound: true,
  goal: 120,
  chunk: true,
});

/** a:settings as stored (text) → its object; never the API key (it stays on the device). An empty store is {}. */
export function readSettings(text: string | null | undefined): Result<Settings> {
  let v: unknown;
  try {
    v = JSON.parse(text || '{}') as unknown;
  } catch (e) {
    return err(NoemaError.from(e));
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return ok({});
  const s = { ...(v as Settings) };
  delete s.apiKey;
  return ok(s);
}

/** The page's settings: the defaults, the account's, this subject's source filter and this device's key. */
export function pageSettings(o: {
  readonly stored: Readonly<Settings>;
  readonly defaultKey: string;
  readonly srcOn: unknown;
  readonly deviceKey: string;
}): Settings {
  return { ...SETTINGS_DEFAULT, apiKey: o.defaultKey, ...o.stored, srcOn: o.srcOn, ...(o.deviceKey ? { apiKey: o.deviceKey } : {}) };
}
/** What the page has seen of each key (its JSON), to tell later what changed here. */
export function seen(settings: Readonly<Settings>): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const k of Object.keys(settings)) out[k] = json(settings[k]);
  return out;
}

/** JSON of a value (undefined for undefined, as JSON.stringify gives it) */
const json = (v: unknown): string | undefined => (v === undefined ? undefined : JSON.stringify(v));

/** The parts of the page's settings that a save writes to different places: this subject's source filter (the log), the
    Gemini key (this device), and the account's keys. `mt` is the translation service's own (src/features/translation):
    never written back from this copy. */
export function splitForSave(settings: Readonly<Settings>): { srcOn: unknown; apiKey: string; account: Settings } {
  const { srcOn, apiKey } = settings;
  const account = Object.fromEntries(Object.entries(settings).filter(([k]) => k !== 'srcOn' && k !== 'apiKey' && k !== 'mt'));
  return { srcOn: srcOn ?? null, apiKey: typeof apiKey === 'string' ? apiKey : '', account };
}

/** The account's settings to store: the stored ones, with each key of the page that is new there or was changed HERE. */
export function mergeForSave(
  account: Readonly<Settings>,
  seenKeys: Readonly<Record<string, string | undefined>>,
  stored: Readonly<Settings>,
): Settings {
  const out: Settings = { ...stored };
  delete out.apiKey;
  for (const k of Object.keys(account)) if (!(k in out) || json(account[k]) !== seenKeys[k]) out[k] = account[k];
  return out;
}

/** Did the page's source filter change from the one the log keeps? */
export const srcOnChanged = (page: unknown, logged: unknown): boolean => json(page ?? null) !== json(logged ?? null);
