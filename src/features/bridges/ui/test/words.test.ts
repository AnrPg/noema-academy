/* 文A word linking on a page (ui/words.ts) in a DOM (happy-dom): the words wrapped with their gloss, never inside code,
   an exercise or a formula, the offsets in the block, and the plain text back. */
import '../../../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { index } from '../../domain/words.ts';
import { decorate, undecorate } from '../words.ts';

afterEach(() => {
  document.body.replaceChildren();
});

function page(html: string): HTMLElement {
  const el = document.createElement('div');
  el.innerHTML = html;
  document.body.append(el);
  return el;
}

test('decorate wraps the words (with a gloss under them) and skips code, exercises and formulas', () => {
  const root = page('<p data-bid="b1">A snapshot, $snapshot$ and <code>snapshot</code></p><div class="ex">snapshot</div>');
  const seen: { offset: number; blockText?: string | undefined }[] = [];
  const n = decorate(root, index([{ k: 'snapshot' }]), {
    pick: (e, ctx) => {
      seen.push({ offset: ctx.offset, blockText: ctx.blockText });
      return { sense: '1', gloss: 'снимок', glossLang: 'ru', cls: 'nw-key' };
    },
  });
  assert.equal(n, 1);
  const w = root.querySelector('.nw') as HTMLElement;
  assert.equal(w.className, 'nw nw-g nw-key');
  assert.equal(w.dataset['k'], 'snapshot');
  assert.equal(w.dataset['s'], '1');
  assert.equal(w.getAttribute('role'), 'button');
  assert.equal(w.querySelector('.nw-rt')?.textContent, 'снимок');
  assert.equal(w.querySelector('.nw-rt')?.getAttribute('lang'), 'ru');
  assert.deepEqual(seen, [{ offset: 2, blockText: 'A snapshot, $snapshot$ and snapshot' }]);
  assert.equal(root.querySelector('code')?.textContent, 'snapshot');
});

test('a pick that answers null leaves the word; undecorate puts the plain text back', () => {
  const root = page('<p>data and data</p>');
  let first = true;
  const n = decorate(root, index([{ k: 'data' }]), {
    pick: () => {
      const p = first ? null : { sense: null };
      first = false;
      return p;
    },
  });
  assert.equal(n, 1);
  assert.equal(root.querySelectorAll('.nw').length, 1);
  undecorate(root);
  assert.equal(root.querySelectorAll('.nw').length, 0);
  assert.equal(root.innerHTML, '<p>data and data</p>');
});

test('extra places to skip, and nothing to do without an index', () => {
  const root = page('<p class="mine">data</p><p>data</p>');
  assert.equal(decorate(root, index([{ k: 'data' }]), { skip: '.mine' }), 1);
  assert.equal(decorate(root, index([])), 0);
  assert.equal(decorate(null, index([{ k: 'data' }])), 0);
});
