/**
 * The pictures of the characters (their colours and names are src/ui/tokens and src/features/shell/domain/characters.ts): the
 * mascots (the tutor's face), the still landscape at the foot of every page, the glyphs on the map, the collection on
 * Progress, and the line icons. Plain SVG strings; colours come from the theme tokens, so each picture follows its character.
 * The lazy piece build/art.js carries them (src/composition/art.ts); build/ui.js has only the door (src/composition/art-door.ts).
 */
import { collection } from './collection.ts';
import { GLYPHS } from './glyphs.ts';
import { ICONS } from './icons.ts';
import { ITEMS } from './items.ts';
import { LANDS } from './lands.ts';
import { MASCOTS } from './mascots.ts';
import { pick } from './pick.ts';
import type { Art } from './types.ts';

export type { Art } from './types.ts';

/* i18n-ignore-start — pictures only */
const mascot = (m: string, w?: number, h?: number): string => {
  const s = pick(MASCOTS, m, 'hedge');
  return w ? s.replace('<svg ', `<svg width="${w}" height="${String(h)}" `) : s;
};

export const ART: Art = Object.freeze({
  MASCOTS,
  LANDS,
  I: ICONS,
  svg: (k: string, cls = 'i'): string => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] ?? ''}</svg>`,
  mascot,
  face: (m: string, cls = ''): string => `<span class="ns-face ${cls}" aria-hidden="true">${mascot(m)}</span>`,
  land: (m: string): string =>
    `<svg viewBox="0 0 1200 260" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${pick(LANDS, m, 'hedge')}</svg>`,
  glyph: (m: string, x: number, y: number, s = 1, fill = 'var(--deco3)', alt = 'var(--deco1)'): string =>
    `<g transform="translate(${x} ${y}) scale(${s})">${pick(GLYPHS, m, 'hedge')(fill, alt)}</g>`,
  item: (m: string, x: number, y: number, rot: number, fill: string, op: number, k?: number): string =>
    pick(ITEMS, m)(x, y, rot, fill, op, k),
  collection,
  has: (m: string): boolean => !!MASCOTS[m],
});
/* i18n-ignore-end */
