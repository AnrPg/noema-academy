/**
 * The little pictures on the treasure map, in one colour (and an accent), centred on 0 0.
 */
import type { Glyph } from './types.ts';

/* i18n-ignore-start — pictures only */
export const GLYPHS: Readonly<Record<string, Glyph>> = {
  hedge: fill => `<circle cx="0" cy="-12" r="10" fill="${fill}"/><rect x="-2" y="-4" width="4" height="10" fill="${fill}"/>`,
  owl: fill => `<path d="M0 -14 L3 -3 L14 0 L3 3 L0 14 L-3 3 L-14 0 L-3 -3Z" fill="${fill}"/>`,
  axo: fill =>
    `<path d="M0 6 q-8 -8 0 -14 q8 -6 0 -14" stroke="${fill}" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="8" cy="-16" r="3" fill="none" stroke="${fill}" stroke-width="1.5"/>`,
  dragon: fill => `<path d="M-8 6 l4 -16 l4 16z M0 6 l5 -22 l5 22z" fill="${fill}"/>`,
  alien: fill =>
    `<circle cx="0" cy="-6" r="7" fill="${fill}"/><ellipse cx="0" cy="-6" rx="13" ry="3.5" fill="none" stroke="${fill}" stroke-width="1.8"/>`,
  bear: fill =>
    `<path d="M0 6 q-2 -12 2 -20" stroke="${fill}" stroke-width="3" fill="none"/><path d="M2 -14 q-12 -2 -16 6 q8 -4 16 -6z M2 -14 q12 -3 16 4 q-8 -3 -16 -4z" fill="${fill}"/>`,
  fruit: (fill, alt) =>
    `<circle cx="0" cy="-12" r="11" fill="${fill}"/><rect x="-2" y="-3" width="4" height="9" fill="${fill}"/><circle cx="-4" cy="-14" r="2.2" fill="${alt}"/><circle cx="4" cy="-9" r="2.2" fill="${alt}"/>`,
  knight: fill =>
    `<rect x="-6" y="-14" width="12" height="20" fill="${fill}"/><path d="M-6 -14 h3 v-3 h3 v3 h3 v-3 h3 v3" fill="${fill}"/><path d="M0 -17 v-8 l7 3 l-7 3" fill="${fill}"/>`,
  hood: (fill, alt) =>
    `<path d="M-10 -6 q10 -16 20 0z" fill="${fill}"/><rect x="-3" y="-6" width="6" height="11" rx="2" fill="${fill}"/><circle cx="-3" cy="-10" r="1.6" fill="${alt}"/><circle cx="3" cy="-9" r="1.4" fill="${alt}"/>`,
  piglet: fill =>
    `<rect x="-11" y="-2" width="10" height="6" fill="${fill}"/><rect x="1" y="-2" width="10" height="6" fill="${fill}"/><rect x="-5" y="-9" width="10" height="6" fill="${fill}"/>`,
  candy: (fill, alt) =>
    `<rect x="-1.5" y="-6" width="3" height="12" fill="${fill}"/><circle cx="0" cy="-12" r="8" fill="${fill}"/><path d="M-4 -12 a4 4 0 1 1 4 4" stroke="${alt}" stroke-width="1.8" fill="none"/>`,
  jack: fill =>
    `<path d="M0 6 q-6 -10 2 -18 q6 -6 0 -12" stroke="${fill}" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M1 -6 q12 -2 14 -10 q-11 0 -14 10z" fill="${fill}"/><path d="M0 -14 q-11 -1 -13 -9 q10 0 13 9z" fill="${fill}"/>`,
  frog: (fill, alt) => `<path d="M0 0 L12 -3 A12 6 0 1 1 12 3Z" fill="${fill}"/><circle cx="-2" cy="-3" r="3.6" fill="${alt}"/>`,
  puss: fill =>
    `<path d="M-6 -16 h9 v13 h8 a4 4 0 0 1 4 4 v5 h-21z" fill="${fill}"/><path d="M-9 -16 h15" stroke="${fill}" stroke-width="3.5" stroke-linecap="round"/>`,
  wolf: (fill, alt) =>
    `<path d="M-14 6 L0 -16 L14 6Z" fill="${fill}"/><path d="M-4.6 -8.8 L0 -16 L4.6 -8.8 L1.6 -10 L0 -8 L-1.6 -10Z" fill="${alt}"/>`,
  eagle: fill =>
    `<ellipse cx="0" cy="-4" rx="14" ry="5.5" fill="${fill}"/><ellipse cx="-4" cy="-8" rx="7" ry="6" fill="${fill}"/><ellipse cx="5" cy="-9" rx="6" ry="5" fill="${fill}"/>`,
  berry: (f, a) =>
    `<path d="M0 -14 C-9 -15 -11 -3 0 8 C11 -3 9 -15 0 -14Z" fill="${f}"/><path d="M-6 -14 L0 -18 L6 -14" stroke="${a}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
  robot: f =>
    `<rect x="-8" y="-16" width="16" height="16" rx="2" fill="${f}"/><path d="M-5 -19v3M0 -19v3M5 -19v3M-5 0v3M0 0v3M5 0v3M-11 -13h3M-11 -8h3M-11 -3h3M8 -13h3M8 -8h3M8 -3h3" stroke="${f}" stroke-width="1.6"/>`,
  heron: f =>
    `<path d="M0 6 q-2 -12 1 -22" stroke="${f}" stroke-width="2.4" fill="none" stroke-linecap="round"/><rect x="-2.6" y="-24" width="5.2" height="11" rx="2.6" fill="${f}"/><path d="M0 6 q6 -8 9 -14" stroke="${f}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`,
  prism: f =>
    `<path d="M0 -16 L12 6 H-12Z" fill="none" stroke="${f}" stroke-width="2"/><path d="M0 -16 L3 6" stroke="${f}" stroke-width="1.2"/>`,
  litM: (f, a) =>
    `<rect x="-12" y="-1" width="24" height="7" rx="1" fill="${f}"/><rect x="-10" y="-8.5" width="20" height="7" rx="1" fill="${f}"/><rect x="-11" y="-16" width="21" height="7" rx="1" fill="${f}"/><path d="M-8 -1v7M7 -8.5v7M-7 -16v7" stroke="${a}" stroke-width="1.4"/>`,
  litF: (f, a) =>
    `<path d="M-9 6h18l-2.4 -9h-13.2z" fill="${f}"/><rect x="-4.4" y="-6.6" width="8.8" height="4" rx="1" fill="${f}"/><path d="M1 -5Q6 -17 16 -23Q13 -10 3.6 -4.4z" fill="${f}"/><path d="M1.6 -5L13 -19" stroke="${a}" stroke-width="1"/>`,
  techM: (f, a) =>
    `<rect x="-12" y="-15" width="24" height="15" rx="1.5" fill="${f}"/><path d="M-16 0h32l-3 5h-26z" fill="${f}"/><path d="M-4 -10.5l-3.2 3 3.2 3M4 -10.5l3.2 3 -3.2 3" stroke="${a}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`,
  techF: (f, a) =>
    `<ellipse cx="-1" cy="0" rx="12" ry="6.6" fill="${f}"/><circle cx="5" cy="-10" r="6" fill="${f}"/><path d="M10.4 -10.6L16.4 -8.6L10.4 -6.8z" fill="${f}"/><circle cx="6.2" cy="-11.2" r="1.3" fill="${a}"/><path d="M-9 -1q5 4 10 0" stroke="${a}" stroke-width="1.2" fill="none"/>`,
  physM: (f, a) =>
    `<g transform="translate(0 -6)">${[0, 60, -60].map(r => `<ellipse rx="15" ry="5.4" transform="rotate(${r})" stroke="${f}" stroke-width="2" fill="none"/>`).join('')}<circle r="3.6" fill="${f}"/><circle cx="15" r="2" fill="${a}"/></g>`,
  physF: (f, a) =>
    `<circle cy="-6" r="9" fill="${f}"/><path d="M-8.2 -9.6Q0 -12.4 8.2 -9.6" stroke="${a}" stroke-width="1.4" fill="none"/><ellipse cy="-6" rx="17" ry="4.6" transform="rotate(-18 0 -6)" stroke="${f}" stroke-width="2.2" fill="none"/>`,
  bioM: (f, a) =>
    `<path d="M-3.6 -18h7.2v8.4l8 13.6q1.6 3 -1.8 3h-19.6q-3.4 0 -1.8 -3l8 -13.6z" fill="${f}"/><path d="M-7.6 -1.4h15.2" stroke="${a}" stroke-width="1.6"/><circle cx="-2" cy="2.4" r="1.4" fill="${a}"/><circle cx="3" cy="3.6" r="1" fill="${a}"/>`,
  bioF: (f, a) =>
    `<path d="M-9 1L0 -10L10 -1" stroke="${f}" stroke-width="2.6" fill="none"/><circle cy="-10" r="6" fill="${f}"/><circle cx="-9" cy="1.6" r="4.6" fill="${f}"/><circle cx="10" cy="-.6" r="4.6" fill="${f}"/><circle cx="-1.6" cy="-11.8" r="1.6" fill="${a}"/>`,
  hydra: (f, a) =>
    `<path d="M-14 -20h24a3 3 0 0 1 3 3v11a3 3 0 0 1 -3 3h-13l-6 5v-5h-5a3 3 0 0 1 -3 -3v-11a3 3 0 0 1 3 -3z" fill="${f}"/><path d="M-9 -14.6h14M-9 -10h9" stroke="${a}" stroke-width="1.6" stroke-linecap="round"/>`,
};
/* i18n-ignore-end */
