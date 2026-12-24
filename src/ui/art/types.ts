/** The pictures of the characters (src/ui/art): plain SVG strings, coloured by the theme tokens where a picture follows its character. */

/** a glyph of the treasure map, centred on 0 0: (fill, accent) → SVG */
export type Glyph = (fill: string, alt: string) => string;
/** a thing of a collection at x y, turned by rot, in a fill and an opacity; k picks the variety (default: rot) */
export type ItemDraw = (x: number, y: number, rot: number, fill: string, op: number, k?: number) => string;
/** a spot [x, y] of a scene */
export type Spot = [number, number];
/** spots for an item size (the scale) */
export type SpotsAt = (sc: number) => Spot[];

/** What a collection's scene gets to place its items (collection.ts). */
export interface CollCtx {
  /** the seeded random numbers (the same picture for the same counts) */
  readonly rnd: () => number;
  /** scattered on a dome: the same as scatter */
  dome(cx: number, cy: number, rx: number, ry: number, n: number, d?: number): string;
  /** a pile on the line y = base: the bottom row first, from the middle outwards, then upwards */
  pile(cx: number, base: number, rx: number, ry: number, n: number, d?: number): string;
  scatter(cx: number, cy: number, rx: number, ry: number, n: number, d?: number): string;
  /** the spots of a honeycomb of spacing d inside a shape */
  grid(inside: (x: number, y: number) => boolean, cx: number, y0: number, y1: number, half: number, d: number): Spot[];
  shuffle<T>(a: T[]): T[];
  /** the first n spots, each with its item (jit: a random shift; sc: a scale) */
  place(pts: readonly Spot[], n: number, jit?: number, sc?: number): string;
  item: ItemDraw;
  /** the item's colour, opacity, and whether it is from this week */
  col(i: number): string;
  op(i: number): number;
  isNew(i: number): boolean;
  cap: number;
}
/** a character's collection scene: n items */
export type CollDraw = (n: number, c: CollCtx) => string;

/** The pictures, as the shell and the older screens use them (window.NoemaArt keeps this API). */
export interface Art {
  readonly MASCOTS: Readonly<Record<string, string>>;
  readonly LANDS: Readonly<Record<string, string>>;
  readonly I: Readonly<Record<string, string>>;
  /** a line icon: <svg class="cls"> */
  svg(k: string, cls?: string): string;
  /** a character's face, at a size when w and h are given (the hedgehog for an unknown one) */
  mascot(m: string, w?: number, h?: number): string;
  /** a face element (blinks; .breathe for the slow breathing) */
  face(m: string, cls?: string): string;
  /** the landscape at the foot of the page */
  land(m: string): string;
  glyph(m: string, x: number, y: number, s?: number, fill?: string, alt?: string): string;
  item(m: string, x: number, y: number, rot: number, fill: string, op: number, k?: number): string;
  /** the collection picture (300 × 230): n items (capped), fresh of them from this week */
  collection(m: string, n?: number, fresh?: number): string;
  /** is there a character m */
  has(m: string): boolean;
}
