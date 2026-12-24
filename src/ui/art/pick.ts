/** A character's own picture, else the fallback one (every map has it): `_` for the things and scenes, the hedgehog for faces. */
export const pick = <T>(map: Readonly<Record<string, T>>, m: string, fallback = '_'): T => (map[m] ?? map[fallback]) as T;
