/**
 * The things of each character's collection on Progress (one per completed chapter) and of its confetti: drawn at x y, turned
 * by rot, in a fill and an opacity; k picks the variety (a coin's face, a gem's colour, a fruit).
 */
import { FLAG } from './serious.ts';
import type { ItemDraw } from './types.ts';

/* i18n-ignore-start — pictures only */
/* ---- the collection, redrawn: one item per completed chapter, never one on top of another, and each thing looks like
   itself (gold coins, cut gems, real fruit, strawberries, flowers, pearls, water lilies). Piles sit above their chest,
   bowl or basket, so nothing hides behind it. Real-world things keep their real colours; k picks the variety. ---- */
const T = (x: number, y: number, r: number, op: number, body: string): string =>
  `<g transform="translate(${x} ${y})${r ? ` rotate(${r})` : ''}" opacity="${op}">${body}</g>`;
const COIN = (k: number): string =>
  k % 3 === 2
    ? '<ellipse cy="1.6" rx="7" ry="3.4" fill="#b3841f"/><ellipse rx="7" ry="3.4" fill="#efc44f"/><ellipse rx="4.6" ry="2.1" fill="none" stroke="#c8962a" stroke-width=".7"/><path d="M-4.4 -1.4q2 -1.4 5 -1.5" stroke="#fff6cf" stroke-width=".9" fill="none" stroke-linecap="round"/>'
    : '<circle r="7" fill="#c08d22"/><circle r="6.1" fill="#efc44f"/><circle r="4.5" fill="none" stroke="#c8962a" stroke-width=".8"/><path d="M0 -2.7L.8 -.9L2.7 -.8L1.2 .5L1.7 2.4L0 1.4L-1.7 2.4L-1.2 .5L-2.7 -.8L-.8 -.9Z" fill="#c8962a"/><path d="M-4.7 -2A5 5 0 0 1 -2 -4.7" stroke="#fff6cf" stroke-width="1.1" fill="none" stroke-linecap="round"/>';
const GEMC: readonly (readonly [string, string])[] = [
  ['#d8435a', '#8f1f33'],
  ['#2e9e6c', '#185c3e'],
  ['#3d6fd4', '#213f8c'],
  ['#9a58d4', '#5e2e8f'],
  ['#f0a52e', '#a8661a'],
  ['#4cc3d3', '#217c88'],
];
const GEM = (k: number): string => {
  const [f, d] = GEMC[k % GEMC.length]!;
  return k % 2
    ? `<path d="M-4 -6H4L6 -4V4L4 6H-4L-6 4V-4Z" fill="${f}"/><path d="M-2.4 -3.6H2.4L3.6 -2.4V2.4L2.4 3.6H-2.4L-3.6 2.4V-2.4Z" fill="#fff" fill-opacity=".25" stroke="${d}" stroke-width=".5"/><path d="M-4 -6L-2.4 -3.6M4 -6L2.4 -3.6M6 4L3.6 2.4M-6 4L-3.6 2.4M4 6L2.4 3.6M-4 6L-2.4 3.6M6 -4L3.6 -2.4M-6 -4L-3.6 -2.4" stroke="${d}" stroke-width=".5"/><path d="M-6 3V-4L-4 -6H3" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".7"/>`
    : `<path d="M-4 -5H4L7 -1.5L0 7L-7 -1.5Z" fill="${f}"/><path d="M-4 -5H4L7 -1.5H-7Z" fill="#fff" fill-opacity=".3"/><path d="M0 -1.5H7L0 7Z" fill="${d}" fill-opacity=".35"/><path d="M-7 -1.5H7M-4 -5L-2 -1.5L0 7L2 -1.5L4 -5M-2 -1.5L0 -5L2 -1.5" stroke="${d}" stroke-width=".55" fill="none"/><path d="M-3 -3.7l1.4 1" stroke="#fff" stroke-width=".9" stroke-linecap="round"/>`;
};
const FRUIT: readonly string[] = [
  '<circle r="6.2" fill="#f08a24"/><circle cx="-2.2" cy="-2" r="1.7" fill="#fff" opacity=".3"/><g fill="#c96a14" opacity=".45"><circle cx="2.2" cy="1" r=".5"/><circle cx="-.8" cy="2.8" r=".5"/><circle cx="3.2" cy="-2.2" r=".5"/><circle cx="-3" cy="1.4" r=".5"/></g><path d="M0 -6q.5 -1.4 0 -2.2" stroke="#6b4a2a" stroke-width="1" fill="none"/><path d="M.3 -7.4q3.8 -2.6 6 0q-3.4 2 -6 0z" fill="#4f9a45"/>', // a mandarin
  '<path d="M0 -4.2C-3 -7 -7.4 -5 -7 -.6C-6.6 4 -3.4 7 0 6.2C3.4 7 6.6 4 7 -.6C7.4 -5 3 -7 0 -4.2Z" fill="#d63c3a"/><path d="M-4.6 -2.4q-1 2 .4 4.2" stroke="#fff" stroke-opacity=".45" stroke-width="1.2" fill="none" stroke-linecap="round"/><path d="M0 -4.2q.4 -2.4 1.6 -3.6" stroke="#6b4a2a" stroke-width="1.1" fill="none" stroke-linecap="round"/><path d="M1.2 -6.4q3.4 -2.6 5.4 -.4q-3 2 -5.4 .4z" fill="#5aa64b"/>', // an apple
  '<path d="M0 -6.4C-2.2 -6.4 -2.6 -3 -3.2 -1C-5.6 1 -5.6 6.8 0 7C5.6 6.8 5.6 1 3.2 -1C2.6 -3 2.2 -6.4 0 -6.4Z" fill="#b8c94a"/><path d="M0 -6.4q.4 -1.6 1.4 -2.2" stroke="#6b4a2a" stroke-width="1" fill="none"/><circle cx="-2.2" cy="2.4" r="1.3" fill="#fff" opacity=".3"/><circle cx="2.6" cy="3.6" r="1" fill="#d99a3a" opacity=".35"/>', // a pear
  '<path d="M-3.2 .4Q-1.4 -5.6 2.2 -8M3.4 1.2Q2.8 -4 2.2 -8" stroke="#5c7a2e" stroke-width=".9" fill="none"/><path d="M2.2 -8q2.8 -.8 4 1q-2.6 1 -4 -1z" fill="#5aa64b"/><circle cx="-3.4" cy="3" r="3.4" fill="#b3172d"/><circle cx="3.4" cy="3.8" r="3.4" fill="#cc2138"/><circle cx="-4.4" cy="2" r=".9" fill="#fff" opacity=".5"/><circle cx="2.4" cy="2.8" r=".9" fill="#fff" opacity=".5"/>', // two cherries
  '<path d="M0 -5.4V-8" stroke="#6b4a2a" stroke-width="1" fill="none"/><path d="M.2 -7q3 -2 5 .2q-2.8 1.4 -5 -.2z" fill="#5aa64b"/><g fill="#7a4ba3">' +
    [
      [-3.4, -3.4],
      [0, -3.8],
      [3.4, -3.4],
      [-1.7, -0.4],
      [1.7, -0.4],
      [-3.4, 2.4],
      [3.4, 2.4],
      [0, 2.8],
      [0, 5.6],
    ]
      .map(([a, b]) => `<circle cx="${a}" cy="${b}" r="2.1" stroke="#5c357f" stroke-width=".4"/>`)
      .join('') +
    '</g><g fill="#fff" opacity=".35"><circle cx="-.6" cy="-4.4" r=".7"/><circle cx="1.1" cy="-1.4" r=".7"/></g>', // grapes
  '<path d="M-7.4 0C-6.6 -.6 -6 -4.6 0 -4.8C6 -4.6 6.6 -.6 7.4 0C6.6 .6 6 4.6 0 4.8C-6 4.6 -6.6 .6 -7.4 0Z" fill="#f1d23b"/><path d="M-3.6 -2.6q2.6 -1.2 5 -.6" stroke="#fff" stroke-opacity=".55" stroke-width="1.1" fill="none" stroke-linecap="round"/>', // a lemon
];
const BERRYI =
  '<path d="M0 -4.4C-4.2 -6 -7.2 -3 -6.4 .6C-5.6 4 -2.4 7 0 7.6C2.4 7 5.6 4 6.4 .6C7.2 -3 4.2 -6 0 -4.4Z" fill="#e0353f"/><path d="M-4.4 -1.6q-.6 2.6 1.4 5" stroke="#fff" stroke-opacity=".3" stroke-width="1.1" fill="none" stroke-linecap="round"/><g fill="#f6e27a">' +
  [
    [-3.4, -1.4],
    [0, -0.6],
    [3.4, -1.4],
    [-2, 2],
    [2, 2],
    [-4.4, 1.6],
    [4.4, 1.6],
    [0, 4],
    [-1.8, 5.2],
    [1.8, 5.2],
  ]
    .map(([a, b]) => `<ellipse cx="${a}" cy="${b}" rx=".45" ry=".7"/>`)
    .join('') +
  '</g><path d="M0 -4.6L-4.8 -6L-2.2 -3.8L-4.4 -2.4L-.8 -3.2L0 -1.4L.8 -3.2L4.4 -2.4L2.2 -3.8L4.8 -6Z" fill="#3f9142"/><path d="M0 -5V-7.8" stroke="#3f9142" stroke-width="1.1" stroke-linecap="round"/>';
const FLOWERC: readonly (readonly [string, string])[] = [
  ['#d9453f', '#2e2320'],
  ['#f6f3ec', '#f2c94c'],
  ['#5b7fd6', '#2f3f75'],
  ['#f2c94c', '#c9822a'],
  ['#e88fb6', '#f2c94c'],
]; // poppy, daisy, cornflower, buttercup, pink
const FLOWER = (k: number): string => {
  const [p, m] = FLOWERC[k % FLOWERC.length]!;
  return (
    [0, 72, 144, 216, 288]
      .map(
        a =>
          `<ellipse cy="-3.5" rx="2.7" ry="3.5" fill="${p}" stroke="#000" stroke-opacity=".14" stroke-width=".5" transform="rotate(${a})"/>`,
      )
      .join('') + `<circle r="2" fill="${m}"/>`
  );
};
const LILY = (k: number, r: number): string => {
  const a = (18 * Math.PI) / 180,
    P = (s: number): string => `${(7.4 * Math.cos(s * a)).toFixed(2)} ${(7.4 * Math.sin(s * a)).toFixed(2)}`;
  let out = `<g transform="rotate(${r})"><path d="M0 0L${P(-1)}A7.4 7.4 0 1 0 ${P(1)}Z" fill="#5d9c47"/><path d="M0 0L-6.6 -1.6M0 0L-5 4.4M0 0L-2 -6.8M0 0L1.6 6.8M0 0L4.6 -5.4M0 0L5 4.8" stroke="#3f7a31" stroke-width=".55" stroke-opacity=".7"/></g>`;
  if (k % 3 === 0)
    out +=
      [0, 45, 90, 135, 180, 225, 270, 315]
        .map(
          t =>
            `<path d="M0 0C-1.8 -1.8 -1.5 -4.4 0 -5.8C1.5 -4.4 1.8 -1.8 0 0Z" fill="#f2a3c3" stroke="#d4769c" stroke-width=".35" transform="rotate(${t + 22})"/>`,
        )
        .join('') +
      [0, 60, 120, 180, 240, 300]
        .map(t => `<path d="M0 0C-1.2 -1.2 -1 -3 0 -3.8C1 -3 1.2 -1.2 0 0Z" fill="#fbd8e6" transform="rotate(${t})"/>`)
        .join('') +
      '<circle r="1.3" fill="#f2c94c"/>';
  return out;
};
const PEARLC = ['#f1e9de', '#f3e0e2', '#e6e8ec', '#efe4cc'];
const PEARL = (k: number): string =>
  `<circle r="4.8" fill="${PEARLC[k % 4]!}"/><path d="M-4.6 1.2A4.8 4.8 0 0 0 4.6 1.2A6 4 0 0 1 -4.6 1.2Z" fill="#000" opacity=".1"/><circle r="4.8" fill="none" stroke="#000" stroke-opacity=".1" stroke-width=".6"/><circle cx="-1.6" cy="-1.8" r="1.5" fill="#fff" opacity=".9"/>`;
const LEAF = (f: string): string =>
  `<path d="M-7 0C-4 -4.4 3 -4.6 7 0C3 4.6 -4 4.4 -7 0Z" fill="${f}"/><path d="M-7 0H6M-3 0l2 -2.4M1 0l2 -2.2M-3 0l2 2.4M1 0l2 2.2" stroke="#fff" stroke-opacity=".45" stroke-width=".6" fill="none"/>`;

/* the professions' things (the serious characters) */
const IT: Readonly<Record<string, (c: string) => string>> = {
  book: c =>
    `<rect x="-6" y="-10" width="12" height="20" rx="1.5" fill="${c}"/><rect x="-6" y="-7" width="12" height="1.6" fill="#e2c27a"/><rect x="-6" y="5" width="12" height="1.6" fill="#e2c27a"/><rect x="-6" y="-10" width="2.4" height="20" fill="#000" opacity=".15"/>`,
  quill: c =>
    `<path d="M-7 10 Q-3 -2 9 -11 Q6 2 -5 9Z" fill="${c}" stroke="#0002" stroke-width=".6"/><path d="M-8 11 L6 -7" stroke="#0003" stroke-width=".8"/>`,
  chip: c =>
    `<path d="M-4 -10v3M0 -10v3M4 -10v3M-4 7v3M0 7v3M4 7v3M-10 -4h3M-10 0h3M-10 4h3M7 -4h3M7 0h3M7 4h3" stroke="#3a414a" stroke-width="1.6"/><rect x="-7" y="-7" width="14" height="14" rx="2" fill="#3a414a"/><rect x="-3.5" y="-3.5" width="7" height="7" rx="1" fill="${c}"/>`,
  duck: c =>
    `<ellipse cx="-1" cy="4" rx="9" ry="6" fill="${c}"/><circle cx="4" cy="-4" r="5" fill="${c}"/><path d="M8.5 -4.6 L12.5 -3 L8.5 -1.6Z" fill="#e98a3a"/><circle cx="5" cy="-5" r=".9" fill="#222"/>`,
  atom: c =>
    `${[0, 60, -60].map(a => `<ellipse rx="10" ry="3.6" transform="rotate(${a})" stroke="${c}" stroke-width="1.3" fill="none"/>`).join('')}<circle r="2.6" fill="#e28b6b"/>`,
  planet: c =>
    `<circle r="6.5" fill="${c}"/><ellipse rx="11.5" ry="3.4" transform="rotate(-20)" stroke="#8a7aa8" stroke-width="1.4" fill="none"/><path d="M-5 -2 Q0 -4 5 -2" stroke="#fff" stroke-opacity=".4" fill="none"/>`,
  flask: c =>
    `<path d="M-2.5 -10 H2.5 V-3 L8 7 Q9 10 6 10 H-6 Q-9 10 -8 7 L-2.5 -3Z" fill="#fff" stroke="#b9c8cf"/><path d="M-5.3 3 H5.3 L8 7 Q9 10 6 10 H-6 Q-9 10 -8 7Z" fill="${c}"/>`,
  mol: c =>
    `<path d="M-6 3 L0 -4 L7 3" stroke="#b5aabf" stroke-width="2"/><circle cx="0" cy="-4" r="4.6" fill="${c}"/><circle cx="-6.5" cy="4" r="3.4" fill="#f7f4f8" stroke="#cfc8d6"/><circle cx="7" cy="4" r="3.4" fill="#f7f4f8" stroke="#cfc8d6"/>`,
  stamp: f =>
    `<rect x="-10" y="-11" width="20" height="22" fill="#fff" stroke="#c9d3d0" stroke-dasharray="1.6 1.2"/><g transform="translate(-8 -8) scale(.8 2)">${FLAG[f]!(0, 0)}</g>`,
};
const V: Readonly<Record<string, readonly string[]>> = {
  litM: ['#8c3b3b', '#3f5f7a', '#5e7a4d', '#c9a65a', '#7a4f6b', '#a8603c'],
  litF: ['#e8efe9', '#d4a64a', '#c98b6b', '#9fb4d8', '#e8c9d6', '#b9cbbf'],
  techM: ['#7fd1a8', '#e3c56b', '#8ab4e8', '#d98f8f', '#b49be6', '#7fd1a8'],
  techF: ['#f4d24a', '#b49be6', '#7fd1a8', '#f2a3b8', '#8ab4e8', '#f4d24a'],
  physM: ['#6e95c8', '#3d6b58', '#c98bd0', '#d9a54e', '#6e95c8', '#3d6b58'],
  physF: ['#e8c9a0', '#a8c4e8', '#e8a5a5', '#c9b6e8', '#a8dcb0', '#f0d48f'],
  bioM: ['#8fd0a8', '#e48fb0', '#8fb8e4', '#f0d48f', '#c9a3e0', '#8fd0a8'],
  bioF: ['#5f5a66', '#d6403a', '#3f62a8', '#5e8f3e', '#d9a54e', '#b0506e'],
  hydra: ['gr', 'uk', 'cn', 'fr', 'ru'],
};
const KIND: Readonly<Record<string, string>> = {
  litM: 'book',
  litF: 'quill',
  techM: 'chip',
  techF: 'duck',
  physM: 'atom',
  physF: 'planet',
  bioM: 'flask',
  bioF: 'mol',
  hydra: 'stamp',
};
// the item's tilt from the rotation it is given: books, chips, flasks and planets stand straight, quills point away from the inkwell
const TILT: Readonly<Record<string, (r: number) => number>> = {
  litF: r => r,
  physM: r => r % 60,
  bioF: r => (r % 20) - 10,
  hydra: r => (r % 10) - 5,
};
const SIZE: Readonly<Record<string, number>> = { duck: 0.7 };

const DRAWN: Record<string, ItemDraw> = {
  owl: (x, y, rot, fill, op) =>
    `<rect x="${x - 4}" y="${y - 6}" width="8" height="12" rx="1.5" fill="${fill}" opacity="${op}" transform="rotate(${rot} ${x} ${y})"/>`,
  knight: (x, y, rot, fill, op) =>
    `<path d="M${x - 4} ${y - 6} h8 v12 l-4 -3 l-4 3z" fill="${fill}" opacity="${op}" transform="rotate(${(rot % 60) - 30} ${x} ${y})"/>`,
  piglet: (x, y, rot, fill, op) =>
    `<rect x="${x - 6}" y="${y - 3}" width="12" height="6" rx="1" fill="${fill}" opacity="${op}" transform="rotate(${rot} ${x} ${y})"/>`,
  candy: (x, y, rot, fill, op) =>
    `<g opacity="${op}" transform="rotate(${rot} ${x} ${y})"><circle cx="${x}" cy="${y}" r="3.8" fill="${fill}"/><path d="M${x - 3.4} ${y} l-3.8 -3.2 v6.4z M${x + 3.4} ${y} l3.8 -3.2 v6.4z" fill="${fill}"/></g>`,
  jack: (x, y, rot, fill, op) =>
    `<path d="M${x} ${y + 5} C${x - 7} ${y} ${x - 5} ${y - 6} ${x} ${y - 3} C${x + 5} ${y - 6} ${x + 7} ${y} ${x} ${y + 5}Z" fill="${fill}" opacity="${op}" transform="rotate(${(rot % 90) - 45} ${x} ${y})"/>`,
  puss: (x, y, rot, fill, op) =>
    `<g opacity="${op}" transform="rotate(${rot} ${x} ${y})"><ellipse cx="${x}" cy="${y}" rx="2.6" ry="7.5" fill="${fill}"/><path d="M${x} ${y + 8} V${y - 6}" stroke="#fff" stroke-opacity=".55" stroke-width=".7"/></g>`,
  wolf: (x, y, rot, fill, op) =>
    `<g opacity="${op}"><path d="M${x - 2.6} ${y + 6} V${y - 6}" stroke="var(--ink2)" stroke-width="1.1"/><path d="M${x - 2.2} ${y - 6} L${x + 5} ${y - 3.4} L${x - 2.2} ${y - 0.8}Z" fill="${fill}"/></g>`,
  eagle: (x, y, rot, fill, op) =>
    `<path d="M${x} ${y - 5} L${x + 1.3} ${y - 1.3} L${x + 5} ${y} L${x + 1.3} ${y + 1.3} L${x} ${y + 5} L${x - 1.3} ${y + 1.3} L${x - 5} ${y} L${x - 1.3} ${y - 1.3}Z" fill="${fill}" opacity="${op}"/>`,
  _: (x, y, rot, fill, op) => `<circle cx="${x}" cy="${y}" r="5" fill="${fill}" opacity="${op}"/>`,
  robot: (x, y, rot, f, op) =>
    `<g opacity="${op}"><rect x="${x - 4}" y="${y - 4}" width="8" height="8" rx="1" fill="${f}"/><path d="M${x - 2} ${y - 6}v2M${x + 2} ${y - 6}v2M${x - 2} ${y + 4}v2M${x + 2} ${y + 4}v2" stroke="${f}" stroke-width=".9"/></g>`,
  heron: (x, y, rot, f, op) =>
    `<g opacity="${op}"><path d="M${x} ${y + 7} V${y - 4}" stroke="var(--ink3)" stroke-width=".9"/><rect x="${x - 1.7}" y="${y - 7}" width="3.4" height="6.4" rx="1.7" fill="${f}"/></g>`,
  prism: (x, y, rot, f, op) =>
    `<path d="M${x} ${y - 5} L${x + 4.6} ${y + 3.6} H${x - 4.6}Z" fill="${f}" opacity="${op}" transform="rotate(${rot % 120} ${x} ${y})"/>`,
  bear: (x, y, rot, f, op, k = rot | 0) => T(x, y, 0, op, COIN(k)),
  dragon: (x, y, rot, f, op, k = rot | 0) => T(x, y, (rot % 30) - 15, op, GEM(k)),
  fruit: (x, y, rot, f, op, k = rot | 0) => T(x, y, (rot % 40) - 20, op, FRUIT[k % FRUIT.length]!),
  berry: (x, y, rot, f, op) => T(x, y, (rot % 50) - 25, op, BERRYI),
  hood: (x, y, rot, f, op, k = rot | 0) => T(x, y, rot % 72, op, FLOWER(k)),
  frog: (x, y, rot, f, op, k = rot | 0) => T(x, y, 0, op, LILY(k, rot)),
  axo: (x, y, rot, f, op, k = rot | 0) => T(x, y, 0, op, PEARL(k)),
  hedge: (x, y, rot, f, op) => T(x, y, rot, op, LEAF(f)),
  alien: (x, y, rot, f, op) =>
    T(
      x,
      y,
      0,
      op,
      `<circle r="4.4" fill="${f}"/><path d="M-4.2 1.4A4.4 4.4 0 0 0 4.2 1.4" stroke="#000" stroke-opacity=".15" stroke-width="1.6" fill="none"/>`,
    ),
};
for (const [m, kind] of Object.entries(KIND)) {
  const tilt = TILT[m],
    it = IT[kind]!,
    v = V[m]!;
  DRAWN[m] = (x, y, rot, f, op, k = rot | 0) =>
    T(x, y, tilt ? tilt(rot) : 0, op, `<g transform="scale(${SIZE[kind] || 0.8})">${it(v[k % v.length]!)}</g>`);
}
/* i18n-ignore-end */

export const ITEMS: Readonly<Record<string, ItemDraw>> = DRAWN;
