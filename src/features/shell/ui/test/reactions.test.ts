/* The character's reactions on a page (happy-dom): the stage with the character and its props, the message only when
   still, the hop on the tutor button, the message bubble, Esc, the day's start. The rules: ../../domain/reactions.test.ts;
   in a real browser with the frame: tests/shell.js (F. reactions). */
import '../../../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createReactions, type ReactionsDeps } from '../reactions.ts';

afterEach(() => {
  document.body.replaceChildren();
  document.body.className = '';
});

function page(o: Partial<ReactionsDeps> = {}) {
  document.body.innerHTML = '<div id="ns-fx"></div><div id="ns-fab"><span class="ns-fabface"></span></div>';
  const kv = new Map<string, string>();
  let now = 1e9;
  const R = createReactions({
    doc: document,
    character: () => 'hedge',
    game: () => 'playful',
    tone: () => 'warm',
    mascot: () => '<svg class="mascot"></svg>',
    item: () => '<circle r="1"/>',
    say: (k, v) => (k === 'chapter' ? 'Chapter done!|Well done' : k === 'signText' ? 'Oops <3' : `${k}${v ? JSON.stringify(v) : ''}`),
    now: () => now,
    random: () => 0,
    today: () => '2026-12-23',
    kv: { get: k => kv.get(k) ?? null, set: (k, v) => kv.set(k, v) },
    streak: () => 7,
    report: () => undefined,
    ...o,
  });
  return { R, kv, tick: (ms: number) => (now += ms) };
}

test('a big one: the stage with the character, its props and one of the texts; Esc sends it away', () => {
  const { R } = page();
  assert.equal(R.big('chapter'), 'dance');
  const c = document.querySelector('#ns-fx .ns-cele.v-dance');
  assert.ok(c && c.getAttribute('role') === 'status');
  assert.equal(c.querySelector('.cb')?.textContent, 'Chapter done!');
  assert.ok(c.querySelector('.stage .ns-face.wiggle svg.mascot') && c.querySelectorAll('.stage .cf').length === 14);
  assert.ok(document.body.classList.contains('celeon'));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  assert.ok(c.classList.contains('out'));
});

test('a strict character or game off: the message only, without the stage; the sign escapes its words', () => {
  const strict = page({ tone: () => 'strict' });
  strict.R.big('level');
  assert.ok(document.querySelector('.ns-cele.still') && !document.querySelector('.ns-cele .stage'));
  const p = page();
  p.R.play('sign', 'x');
  assert.match(document.querySelector('.ns-cele .stage')?.innerHTML ?? '', /Oops &lt;3/);
});

test('small: a hop on the tutor button and the message in a bubble', () => {
  const { R } = page();
  R.react('ok', 'Right!');
  assert.ok(document.querySelector('#ns-fab .ns-fabface')?.classList.contains('hop'));
  assert.equal(document.querySelector('#ns-fx .ns-say')?.textContent, 'Right!');
});

test('the first open of a day: once, a 7-day streak plays after a moment', () => {
  const { R, kv } = page();
  R.dayStart('a1');
  assert.equal(kv.get('noema1:a1:meta:lastOpenDay'), '2026-12-23');
  assert.equal(kv.get('noema1:a1:meta:lastOpen'), '1000000000');
  kv.set('noema1:a1:meta:lastOpen', 'x');
  R.dayStart('a1');
  assert.equal(kv.get('noema1:a1:meta:lastOpen'), 'x');
});
