/* An overlay of the older screens made modal (modal.ts): a dialog named by its heading, focus moved in and kept there,
   Escape closes a closable one only (a menu open inside closes first), focus goes back to the opener. In a real browser:
   tests/a11y.js and every suite that opens a dialog. */
import '../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { openOverlay, openOverlays } from '../../ui/core/overlays.ts';
import { makeModal, tabbables } from './modal.ts';

afterEach(() => {
  document.body.replaceChildren();
});

const wait = (ms = 5): Promise<void> =>
  new Promise(r => {
    setTimeout(r, ms);
  });
const tab = (shift = false): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e;
};
const esc = (): void => {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
};

function open(
  closable = true,
  inner = '<h1>Title</h1><button id="a">A</button><details><summary>More</summary><button id="hid">H</button></details><button id="b">B</button>',
) {
  const o = document.createElement('div'),
    box = document.createElement('div');
  o.className = 'noema-overlay';
  box.className = 'noema-ovbox';
  box.innerHTML = inner;
  o.append(box);
  document.body.append(o);
  let closed = 0;
  // eslint-disable-next-line prefer-const -- the modal is made after the close it calls
  let m: ReturnType<typeof makeModal>;
  const close = (): void => {
    closed++;
    m.release();
    o.remove();
  };
  m = makeModal(o, box, close, closable);
  return { o, box, close, closed: () => closed };
}

test('a dialog named by its heading, focus moved into it, Tab and Shift+Tab wrap inside it', async () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const { box } = open();
  assert.equal(box.getAttribute('role'), 'dialog');
  assert.equal(box.getAttribute('aria-modal'), 'true');
  const h = box.querySelector('h1');
  assert.ok(h?.id && box.getAttribute('aria-labelledby') === h.id, 'named by its heading');
  await wait();
  assert.equal(document.activeElement, box, 'focus moved into the dialog');
  assert.deepEqual(
    tabbables(box).map(e => e.id || e.tagName),
    ['a', 'SUMMARY', 'b'],
    'a button inside a closed <details> is not reached',
  );
  assert.ok(tab().defaultPrevented);
  assert.equal(document.activeElement.id, 'a', 'Tab from the box: the first control');
  (box.querySelector('#b') as HTMLElement).focus();
  assert.ok(tab().defaultPrevented);
  assert.equal(document.activeElement.id, 'a', 'Tab on the last control wraps to the first');
  assert.ok(tab(true).defaultPrevented);
  assert.equal(document.activeElement.id, 'b', 'Shift+Tab on the first wraps to the last');
  (box.querySelector('summary') as HTMLElement).focus();
  assert.equal(tab().defaultPrevented, false, 'in the middle the browser moves focus');
  const tip = document.createElement('span');
  box.append(tip);
  const rm = openOverlay({ host: tip, lightDismiss: true, close: () => undefined });
  (box.querySelector('#b') as HTMLElement).focus();
  assert.ok(tab().defaultPrevented, 'a tip open inside it does not take the keyboard from the dialog');
  assert.equal(document.activeElement.id, 'a');
  rm();
});

test('a heading drawn later (a Lit dialog) still names it', async () => {
  const { box } = open(true, '<div></div>');
  assert.equal(box.getAttribute('aria-labelledby'), null);
  box.firstElementChild?.append(Object.assign(document.createElement('h1'), { textContent: 'Later' }));
  await wait();
  const h = box.querySelector('h1');
  assert.ok(h?.id && box.getAttribute('aria-labelledby') === h.id);
});

test('Escape closes a closable dialog, a menu open inside it first; focus goes back to the opener', async () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const d = open();
  await wait();
  const menu = document.createElement('div');
  d.box.append(menu);
  let menuClosed = 0;
  const rm = openOverlay({
    host: menu,
    lightDismiss: true,
    close: () => {
      menuClosed++;
      rm();
    },
  });
  esc();
  assert.equal(menuClosed, 1, 'the menu closes first');
  assert.equal(d.closed(), 0);
  esc();
  assert.equal(d.closed(), 1, 'then the dialog');
  assert.equal(document.activeElement, opener, 'focus is back on the opener');
  assert.equal(openOverlays(), 0);
});

test('a dialog that must be answered ignores Escape; one removed by other code leaves the stack', async () => {
  const d = open(false);
  await wait();
  esc();
  assert.equal(d.closed(), 0);
  d.o.remove(); // removed without closing (some pages clear every overlay)
  assert.equal(openOverlays(), 0, 'the stack forgets it');
});

test('a dialog opened from another one: closing the first leaves focus alone, the second gives it back to the first one’s opener', async () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const a = open();
  await wait();
  (a.box.querySelector('#a') as HTMLElement).focus();
  const b = open();
  await wait();
  a.close(); // the first steps aside while the second is open
  assert.ok(b.box.contains(document.activeElement), 'focus stays in the second dialog');
  b.close();
  assert.equal(document.activeElement, opener, 'its opener went away with the first dialog: focus back where the first came from');
});
