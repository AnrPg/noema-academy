/**
 * The pictures of the characters for build/ui.js (src/ui/art: the mascots, the landscapes, the map's glyphs, the collection
 * and the line icons). They are the lazy piece build/art.js (src/composition/art.ts, about 175 KB), so build/ui.js stays
 * small: the page starts loading it as soon as build/ui.js runs, and the app's start waits for it before the frame draws its
 * first face (ui-root.ts). Until then every picture is empty.
 *
 *   window.NoemaArt — the older screens' door, the same API as before (engine/app/study.js, src/features/shell's reactions, src/composition/subject-engine.ts
 *   and src/features/account, engine/lang/85_prod.js, src/composition/roadmaps-ui.ts): MASCOTS · LANDS · I · svg · mascot · face · land ·
 *   glyph · item · collection · has
 */
import type { Art } from '../ui/art/types.ts';
import type { ShellArt } from '../ui/screens/shell/base.ts';
import { pieceLoader } from './pieces.ts';

/** Where build/art.js leaves the pictures (src/composition/art.ts). */
export const ART_PIECE_KEY = '__noemaArtPiece';

export interface ArtDoor {
  /** runs build/art.js once (again after a failed load) */
  load(): Promise<Art>;
  /** the shell's view of them (empty pictures until they are in) */
  shell(): ShellArt;
  /** window.NoemaArt */
  readonly legacy: Art;
}

const EMPTY: ShellArt = Object.freeze({ svg: () => '', mascot: () => '', land: () => '', collection: () => '', has: () => false });
const NONE: Readonly<Record<string, string>> = Object.freeze({});

/** The door; `script` is build/ui.js's own address (the piece is next to it). */
export function artDoor(script: string | undefined): ArtDoor {
  const run = pieceLoader<Art>(script, 'art', ART_PIECE_KEY);
  let art: Art | null = null,
    shell: ShellArt = EMPTY;
  const load = async (): Promise<Art> => {
    if (art) return art;
    const a = await run();
    shell = Object.freeze({
      svg: (k: string, cls?: string) => a.svg(k, cls),
      mascot: (m: string, w?: number, h?: number) => a.mascot(m, w, h),
      land: (m: string) => a.land(m),
      collection: (m: string, n: number, fresh: number) => a.collection(m, n, fresh),
      has: (k: string) => !!a.I[k],
    });
    return (art = a);
  };
  const legacy: Art = Object.freeze({
    get MASCOTS() {
      return art?.MASCOTS ?? NONE;
    },
    get LANDS() {
      return art?.LANDS ?? NONE;
    },
    get I() {
      return art?.I ?? NONE;
    },
    svg: (k: string, cls?: string) => art?.svg(k, cls) ?? '',
    mascot: (m: string, w?: number, h?: number) => art?.mascot(m, w, h) ?? '',
    face: (m: string, cls?: string) => art?.face(m, cls) ?? '',
    land: (m: string) => art?.land(m) ?? '',
    glyph: (m: string, x: number, y: number, s?: number, fill?: string, alt?: string) => art?.glyph(m, x, y, s, fill, alt) ?? '',
    item: (m: string, x: number, y: number, rot: number, fill: string, op: number, k?: number) =>
      art?.item(m, x, y, rot, fill, op, k) ?? '',
    collection: (m: string, n?: number, fresh?: number) => art?.collection(m, n, fresh) ?? '',
    has: (m: string) => art?.has(m) ?? false,
  });
  return Object.freeze({ load, shell: () => shell, legacy });
}
