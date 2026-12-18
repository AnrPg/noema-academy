/* The lesson's buttons on a touch screen (docs/BOOKMARKS.md §2a): which part a tap picks and which of its buttons the bar
   offers — the innermost part's own, then the kinds it lacks from the parts around it, one of each, in the bar's order. */
import '../../../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gestureOf, lessonActions, LONG_MS, MOVE_PX, ownTap, type Press } from '../lessonbar.ts';

/** the bar's offer for a tap there (it must offer something) */
const offer = (main: HTMLElement, sel: string): NonNullable<ReturnType<typeof lessonActions>> => {
  const r = lessonActions(main.querySelector(sel) as Element, main);
  assert.ok(r, `a tap on ${sel} offers buttons`);
  return r;
};

const page = (markup: string): HTMLElement => {
  const main = document.createElement('main');
  main.innerHTML = markup;
  document.body.replaceChildren(main);
  return main;
};
const kinds = (r: NonNullable<ReturnType<typeof lessonActions>>): string[] => r.actions.map(a => a.kind);

test('a paragraph: its own bookmark and explain, in the bar’s order', () => {
  const main = page(
    `<div class="reader"><div class="blk xable" id="p"><p id="t">Kinetic energy</p><button class="xbtn"></button><study-bm class="bm-blk"><button class="bmbtn on"></button></study-bm></div></div>`,
  );
  const r = offer(main, '#t');
  assert.equal(r.part.id, 'p');
  assert.deepEqual(kinds(r), ['bookmark', 'explain']);
  assert.equal(r.actions[0]?.on, true, 'a kept bookmark is said so');
});

test('a list item: its own explain, and its block’s bookmark', () => {
  const main = page(
    `<div class="blk xable" id="b"><ul><li class="xable" id="li"><span id="t">A long point of the list</span><button class="xbtn" id="x2"></button></li></ul><button class="xbtn" id="x1"></button><study-bm class="bm-blk"><button class="bmbtn" id="bm"></button></study-bm></div>`,
  );
  const r = offer(main, '#t');
  assert.equal(r.part.id, 'li', 'the innermost part is picked');
  assert.deepEqual(kinds(r), ['bookmark', 'explain']);
  assert.equal(r.actions.find(a => a.kind === 'explain')?.button.id, 'x2', 'the item’s own explain, not the block’s');
  assert.equal(r.actions.find(a => a.kind === 'bookmark')?.button.id, 'bm');
});

test('an exercise: bookmark, ask and media; a picture’s docked explain belongs to its part', () => {
  const main = page(
    `<div class="ex has-ask" id="e"><div class="q" id="t">m = 2 kg</div><button class="exask"><span class="lbl">Ask Prickles</span></button><button class="exmm"></button><study-bm><button class="bmbtn"></button></study-bm></div>
     <div class="blk xable" id="f"><div class="vx"><div class="vx-tools"><button class="xbtn docked" id="xd"></button></div><img id="img"></div></div>`,
  );
  assert.deepEqual(kinds(offer(main, '#t')), ['bookmark', 'ask', 'media']);
  const pic = offer(main, '#img');
  assert.equal(pic.part.id, 'f');
  assert.deepEqual(kinds(pic), ['explain']);
});

test('nothing to offer: a tap outside every part, or on a part without buttons', () => {
  const main = page(`<p id="a">Outside</p><div class="blk" id="b"><p id="t">No buttons here</p></div>`);
  assert.equal(lessonActions(main.querySelector('#a') as Element, main), null);
  assert.equal(lessonActions(main.querySelector('#t') as Element, main), null);
});

test('whose tap it is: controls, links, terms and interactive pictures keep theirs; a static picture opens the bar', () => {
  const main = page(
    `<div class="blk xable"><p id="p">Text <a id="a" href="#x">link</a> <span class="nb-root"><span class="nw" id="w">word</span></span></p>
     <div class="vx-stage" id="still"><img id="i1"></div><div class="vx-stage" role="application" tabindex="0" id="live"><img id="i2"></div>
     <button class="xbtn" id="b"></button></div>`,
  );
  const at = (id: string): Element => main.querySelector('#' + id) as Element;
  assert.equal(ownTap(at('p')), false, 'plain text: the bar’s');
  assert.equal(ownTap(at('i1')), false, 'a static picture: the bar’s');
  for (const id of ['a', 'w', 'i2', 'b']) assert.equal(ownTap(at(id)), true, `#${id} keeps its own tap`);
});

test('only a plain single tap is a tap: double taps, drags, long presses, pinches and modified clicks are not', () => {
  const tap: Press = { moved: 2, held: 120, fingers: 1, detail: 1, mods: false, button: 0 };
  assert.equal(gestureOf(tap), 'tap');
  assert.equal(gestureOf({ ...tap, moved: MOVE_PX }), 'tap', 'a finger that shakes a little still taps');
  assert.equal(gestureOf({ ...tap, detail: 2 }), 'double');
  assert.equal(gestureOf({ ...tap, detail: 3 }), 'double', 'a triple tap (a paragraph selected) too');
  assert.equal(gestureOf({ ...tap, moved: MOVE_PX + 1 }), 'drag');
  assert.equal(gestureOf({ ...tap, moved: Infinity }), 'drag', 'the browser took it over (a scroll)');
  assert.equal(gestureOf({ ...tap, held: LONG_MS }), 'long');
  assert.equal(gestureOf({ ...tap, fingers: 2 }), 'multi');
  assert.equal(gestureOf({ ...tap, mods: true }), 'modified');
  assert.equal(gestureOf({ ...tap, button: 2 }), 'other');
  assert.equal(gestureOf({ ...tap, moved: 40, held: 900 }), 'drag', 'a long drag is a drag (a selection being made)');
});
