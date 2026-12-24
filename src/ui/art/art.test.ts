/**
 * The characters' pictures stay exactly as drawn: every output of a character (its face at both sizes, its landscape, its map
 * glyph, its things and its collection at several counts) hashes to the value recorded when the pictures moved from
 * engine/art.js to TypeScript (pixel-identical screenshots, 2026-12-23). A change to a drawing updates its hash here on purpose.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CHARACTER_IDS } from '../tokens/characters.ts';
import { ART } from './index.ts';

const h = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 16);
const NS = [0, 1, 5, 12, 31, 64, 100, 200];
const sample = (m: string): string =>
  [
    ART.mascot(m),
    ART.mascot(m, 48, 44),
    ART.face(m, 'x'),
    ART.land(m),
    ART.glyph(m, 10, 20, 1.5),
    ...[0, 7, 45, 179].map(r => ART.item(m, 3, 4, r, 'red', 0.5, r % 5) + ART.item(m, 1, 2, r, 'blue', 1)),
    ...NS.flatMap(n => [0, 3].map(f => ART.collection(m, n, f))),
  ].join('\n');

/** recorded from engine/art.js before it was deleted ('?': an unknown character falls back to the hedgehog's face and land) */
const RECORDED: Readonly<Record<string, string>> = {
  hedge: 'cc120bef8f030cee',
  owl: 'ee041b676bce9cf1',
  axo: '5b0fd465a9ace08c',
  dragon: '2c79da6552cfb73a',
  alien: '0c57eafdfdf06d52',
  bear: '3a8bc39fddc55917',
  fruit: '1ecccc1e73acd303',
  knight: '5fecd3987740ad3e',
  berry: 'db796d53c34d7a7e',
  hood: 'a43025fb5b19b4e1',
  piglet: '3d87f7cc99905fa9',
  candy: '3024753478a49a7f',
  jack: '53e05cf6151993fd',
  frog: 'ffe0221c7e19b50d',
  puss: '8398b60a6b85a16f',
  wolf: 'd9a49dfd11469c41',
  eagle: '9df65b966f9ea6a8',
  robot: '8f062ab12a5a4690',
  heron: '93a093db213dd3de',
  prism: '076788b2f8017883',
  litM: 'b59f77452db18205',
  litF: '68d523bd00013281',
  techM: '67ac7d0888127b53',
  techF: 'b2887c209110504e',
  physM: 'f0741e39e38900c6',
  physF: '1e2a90eebb57a89e',
  bioM: '30d342752a735a36',
  bioF: 'f9d2634cd3a5b7f1',
  hydra: '90ffaaa2a4fa4afb',
  '?': '179ef941db8fbc23',
  icons: 'cd6a6d005e970cf9', // with the code workshop's and the institutions' icons (code, school), added to engine/art.js on main before it moved
};

test('every character has a face, a landscape and its own pictures, as in the tokens', () => {
  assert.deepEqual(Object.keys(ART.MASCOTS).sort(), [...CHARACTER_IDS].sort());
  assert.deepEqual(Object.keys(ART.LANDS).sort(), [...CHARACTER_IDS].sort());
  for (const m of CHARACTER_IDS) assert.ok(ART.has(m) && ART.mascot(m).startsWith('<svg ') && /var\(--deco/.test(ART.land(m)), m);
  assert.equal(ART.has('nope'), false);
});

test('each character draws exactly what it drew before', () => {
  for (const m of [...Object.keys(ART.MASCOTS), '?']) assert.equal(h(sample(m === '?' ? 'nope' : m)), RECORDED[m], m);
  assert.equal(
    h(
      Object.keys(ART.I)
        .map(k => k + ART.svg(k))
        .join('\n'),
    ),
    RECORDED['icons'],
    'the line icons',
  );
});

test('the collection is capped per character and the newest ones are bright', () => {
  const count = (s: string): number => (s.match(/opacity="1"/g) ?? []).length;
  assert.equal(ART.collection('robot', 500, 0), ART.collection('robot', 70, 0), 'the robot holds 70');
  assert.ok(count(ART.collection('hedge', 12, 3)) >= 3, 'three of this week');
  assert.equal(ART.collection('owl', 0, 0), ART.collection('owl'), 'nothing yet: the empty scene');
});

test('a sized face and a line icon', () => {
  assert.match(ART.mascot('owl', 48, 44), /^<svg width="48" height="44" /);
  assert.equal(ART.svg('nope'), '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"></svg>');
  assert.match(ART.svg('star', 'big'), /^<svg class="big" viewBox="0 0 24 24" aria-hidden="true"><path /);
});
