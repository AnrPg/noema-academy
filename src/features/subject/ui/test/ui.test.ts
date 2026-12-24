/* The open subject's older screens' helpers: h() as engine/src builds with it, the modal box and its yes/no question, the
   theme, the ⓘ tips (a control of their own, or inside another), the guides and the first sessions' setup banner. */
import '../../../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { $, $$, h } from '../dom.ts';
import { createFeedback } from '../feedback.ts';
import { createHelp } from '../help.ts';
import type { SetupStatus } from '../../domain/guides.ts';

test('h(): class, html, style, listeners, attributes, children', () => {
  let clicks = 0;
  const el = h(
    'div',
    {
      class: 'a b',
      title: 'T',
      hidden: true,
      skip: false,
      none: null,
      style: { marginTop: '3px' },
      onclick: () => {
        clicks++;
      },
    },
    'x',
    [h('b', {}, 1), null, false],
    0,
  );
  assert.equal(el.className, 'a b');
  assert.equal(el.getAttribute('title'), 'T');
  assert.equal(el.getAttribute('hidden'), '');
  assert.equal(el.hasAttribute('skip'), false);
  assert.equal(el.style.marginTop, '3px');
  assert.equal(el.innerHTML, 'x<b>1</b>0');
  el.click();
  assert.equal(clicks, 1);
  assert.equal(h('p', { html: '<i>i</i>' }).innerHTML, '<i>i</i>');
  document.body.append(el);
  assert.equal($('.a'), el);
  assert.equal($$('b').length, 1);
  el.remove();
});

const words = (k: string): string => '[' + k + ']';

test('the modal box, the yes/no question and the theme', () => {
  const watched: HTMLElement[] = [];
  const fb = createFeedback({
    t: words,
    watch: b => {
      watched.push(b);
    },
  });
  const close = fb.modal(b => {
    b.append(h('p', {}, 'hi'));
  });
  assert.equal(document.querySelectorAll('.modal > .box > p').length, 1);
  assert.equal(watched.length, 1);
  close();
  assert.equal(document.querySelectorAll('.modal').length, 0);
  let yes = 0;
  fb.confirmBox('Sure?', () => {
    yes++;
  });
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.modal button')];
  assert.deepEqual(
    buttons.map(b => b.textContent),
    ['[engine.core.cancel]', '[engine.core.yes]'],
  );
  buttons[1]?.click();
  assert.equal(yes, 1);
  assert.equal(document.querySelectorAll('.modal').length, 0);
  fb.applyTheme('dark');
  assert.equal(document.documentElement.dataset.theme, 'dark');
  fb.applyTheme('auto');
  assert.equal(document.documentElement.dataset.theme, undefined);
});

test('tips, guides and the setup banner', () => {
  let status: SetupStatus = { gemini: false, protectedData: false, dismissed: {} };
  const put: Record<string, unknown>[] = [],
    menus: string[] = [];
  let redraws = 0;
  const fb = createFeedback({ t: words, watch: () => undefined });
  const help = createHelp({
    t: words,
    modal: fb.modal,
    site: 'https://x.app',
    account: 'acc',
    status: () => status,
    sessions: () => 2,
    putAccountSettings: p => {
      put.push(p);
    },
    openAccountMenu: tab => {
      menus.push(tab);
    },
    redraw: () => {
      redraws++;
    },
    now: () => 42,
  });
  const off = help.closeTipsOnClick();
  const tip = help.tip('**bold**');
  document.body.append(tip);
  assert.equal(tip.getAttribute('role'), 'button');
  assert.equal(tip.getAttribute('aria-label'), '[engine.help.moreInfo]');
  assert.equal(tip.querySelector('.htipbox')?.innerHTML, '<strong>bold</strong>');
  tip.click();
  assert.ok(tip.classList.contains('show'));
  document.body.click();
  assert.ok(!tip.classList.contains('show'));
  const inner = help.tip('x', { within: true });
  assert.equal(inner.getAttribute('aria-hidden'), 'true');
  assert.equal(inner.dataset.box, inner.querySelector('.htipbox')?.id);
  off();
  assert.equal(Object.keys(help.GUIDES).length, 9);
  assert.equal(help.GUIDES['gemini']?.steps.length, 4);
  assert.equal(help.GUIDES['nope'], undefined);
  assert.equal(help.guideBody('gemini').querySelectorAll('.gsteps li').length, 4);
  assert.equal(help.guideBody('nope').childElementCount, 0);
  help.guideBtn('github').click();
  assert.equal(document.querySelector('.modal h2')?.textContent, '🐙 [engine.guide.github.title]');
  for (const m of document.querySelectorAll('.modal')) m.remove();
  const banner = help.setupBanner();
  assert.ok(banner);
  assert.equal(banner.querySelectorAll('.setuprow').length, 2);
  banner.querySelectorAll<HTMLButtonElement>('.setuprow .iconbtn')[1]?.click();
  assert.deepEqual(put, [{ dismissedSetup: { backup: 42 } }]);
  assert.equal(redraws, 1);
  banner.querySelectorAll<HTMLButtonElement>('.setuprow .btn')[1]?.click();
  assert.deepEqual(menus, ['backup']);
  status = { gemini: true, protectedData: true, dismissed: {} };
  assert.equal(help.setupBanner(), null);
});
