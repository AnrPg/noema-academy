/* An overlay of the older screens made modal (modal.ts): a dialog named by its heading (or its data-dialog-name), focus
   moved in, the rest of the page inert while it is the top layer (kit controls in shadow roots stay reachable: the
   browser keeps Tab inside), Escape closes a closable one only (a menu open inside closes first), focus goes back to the
   opener. In a real browser: tests/a11y.js (Tab walks) and every suite that opens a dialog. */
import '../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { openOverlay, openOverlays } from '../../ui/core/overlays.ts';
import { holdModal, topModal } from '../../ui/core/modal-layers.ts';
import { makeModal } from './modal.ts';

afterEach(() => {
  document.body.replaceChildren();
});

const wait = (ms = 5): Promise<void> =>
  new Promise(r => {
    setTimeout(r, ms);
  });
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

const inert = (e: Element | null | undefined): boolean => !!e?.hasAttribute('inert');

test('a dialog named by its heading, focus moved into it, the rest of the page inert while it is open', async () => {
  const app = document.createElement('main'),
    opener = document.createElement('button'),
    toasts = Object.assign(document.createElement('div'), { className: 'toasts' }),
    gone = document.createElement('aside');
  gone.setAttribute('inert', ''); // made inert by someone else: left alone
  app.append(opener);
  document.body.append(app, toasts, gone);
  opener.focus();
  const d = open();
  const { box } = d;
  assert.equal(box.getAttribute('role'), 'dialog');
  assert.equal(box.getAttribute('aria-modal'), 'true');
  const h = box.querySelector('h1');
  assert.ok(h?.id && box.getAttribute('aria-labelledby') === h.id, 'named by its heading');
  assert.ok(inert(app), 'the page under it is inert: Tab, clicks and screen readers stay in the dialog');
  assert.ok(!inert(d.o) && !inert(toasts), 'not the dialog, not the toasts');
  await wait();
  assert.equal(document.activeElement, box, 'focus moved into the dialog');
  d.close();
  assert.ok(!inert(app), 'closed: the page is usable again');
  assert.ok(inert(gone), 'what someone else made inert stays inert');
  assert.equal(document.activeElement, opener, 'focus is back on the opener');
});

test('a control inside a shadow root of the dialog is inside it: the focus it took is kept', async () => {
  const d = open(true, '<h1>Title</h1><span id="host"></span>');
  const host = d.box.querySelector('#host') as HTMLElement;
  const root = host.attachShadow({ mode: 'open' });
  const btn = document.createElement('button');
  root.append(btn);
  btn.focus();
  await wait();
  assert.equal(root.activeElement, btn, 'the kit button keeps the focus (not taken over by the box)');
  assert.ok(!inert(d.o) && !inert(host));
});

test('data-dialog-name names the dialog when its heading says something else', async () => {
  const { box } = open(true, '<h1>Data engineer</h1><div></div>');
  box.querySelector('div')?.setAttribute('data-dialog-name', 'Settings: Data engineer');
  await wait();
  assert.equal(box.getAttribute('aria-label'), 'Settings: Data engineer');
  assert.equal(box.getAttribute('aria-labelledby'), null);
});

test('a layer opened on top (the file viewer, another dialog) takes over; closing it gives the dialog back', async () => {
  const d = open();
  await wait();
  const viewer = document.createElement('div');
  document.body.append(viewer);
  const leave = openOverlay({ host: viewer, lightDismiss: false, close: () => undefined }),
    letGo = holdModal(viewer);
  assert.equal(topModal(), viewer);
  assert.ok(inert(d.o), 'the dialog under the viewer is inert: Tab cannot go under it');
  esc();
  assert.equal(d.closed(), 0, 'Escape belongs to the viewer, not to the dialog under it');
  letGo();
  leave();
  viewer.remove();
  assert.ok(!inert(d.o) && topModal() === d.o, 'the dialog is the top layer again');
  esc();
  assert.equal(d.closed(), 1);
});

test('a cover ("in use on another device") stays on top of a dialog opened while it is shown, toasts included', async () => {
  const toasts = Object.assign(document.createElement('div'), { className: 'toasts' }),
    cover = document.createElement('div');
  document.body.append(toasts, cover);
  const letGo = holdModal(cover, { everything: true });
  assert.ok(inert(toasts), 'nothing under a cover is used, not even a toast');
  const d = open();
  await wait();
  assert.equal(topModal(), cover, 'the dialog opened meanwhile waits under the cover');
  assert.ok(inert(d.o) && !inert(cover));
  assert.notEqual(document.activeElement, d.box, 'and does not take the focus');
  letGo();
  assert.equal(topModal(), d.o, 'the cover gone: the dialog is the top layer');
  assert.ok(!inert(d.o) && !inert(toasts));
});

test('a dialog removed by other code without closing lets go of the page', async () => {
  const app = document.createElement('main');
  document.body.append(app);
  const d = open();
  assert.ok(inert(app));
  d.o.remove();
  await wait();
  assert.ok(!inert(app), 'the page is usable again');
  assert.equal(topModal(), null);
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

test('an older screen’s own modal opened over a stack overlay keeps its Escape (the stack steps aside)', () => {
  let closed = 0;
  const host = document.createElement('div');
  document.body.append(host);
  const off = openOverlay({
    host,
    lightDismiss: false,
    close: () => {
      closed++;
      off();
    },
  });
  const own = document.createElement('div');
  own.setAttribute('aria-modal', 'true');
  document.body.append(own);
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(closed, 0, 'focus on the page, a foreign modal opened later: not the stack’s Escape');
  own.remove();
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(closed, 1, 'without it, Escape closes the stack’s top');
});
