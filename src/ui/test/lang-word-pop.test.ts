/* The card of a word over the page (lang-word-pop.ts) in a DOM (happy-dom): a modal dialog named by the word's meaning,
   focus on ✕ when it opens, Escape (the page's overlay stack), ✕ or a press beside the card closes it and the focus goes
   back to the word that opened it; one card at a time. */
import './dom.ts';
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import type { CoursePort } from '../../ports/lang-screens/course.ts';
import type { WordsPort } from '../../ports/lang-screens/words.ts';
import { openWordCard } from '../screens/languages/lang-word-pop.ts';

afterEach(() => {
  document.body.replaceChildren();
});

const opts = { words: {} as WordsPort, course: {} as CoursePort, code: 'de', lex: 'de.hund', title: 'dog', closeLabel: 'Close' };
const opener = (): HTMLButtonElement => {
  const b = document.createElement('button');
  b.textContent = 'Hund';
  document.body.append(b);
  b.focus();
  return b;
};
const escape = (): void => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
};

describe('the card of a word over the page', () => {
  test('a modal dialog named by its meaning, focus on ✕; Escape closes it and gives the focus back', () => {
    const b = opener();
    const pop = openWordCard(document, opts);
    assert.equal(pop.getAttribute('role'), 'dialog');
    assert.equal(pop.getAttribute('aria-modal'), 'true');
    assert.equal(pop.getAttribute('aria-label'), 'dog');
    const x = pop.querySelector<HTMLButtonElement>('.lx-popbox .row button');
    assert.equal(x?.getAttribute('aria-label'), 'Close');
    assert.equal(document.activeElement, x, 'focus on ✕');
    const card = pop.querySelector('noema-lang-wordcard') as (Element & Record<string, unknown>) | null;
    assert.deepEqual([card?.['code'], card?.['lex'], card?.['words'], card?.['port']], ['de', 'de.hund', opts.words, opts.course]);
    escape();
    assert.equal(pop.isConnected, false, 'Escape closes it');
    assert.equal(document.activeElement, b, 'the focus goes back to the word');
  });

  test('✕ and a press beside the card close it; one card at a time', () => {
    const b = opener();
    const one = openWordCard(document, opts);
    const two = openWordCard(document, { ...opts, lex: 'de.katze', title: 'cat' });
    assert.equal(one.isConnected, false);
    assert.equal(document.querySelectorAll('.lx-pop').length, 1);
    two.querySelector<HTMLButtonElement>('.lx-popbox .row button')?.click();
    assert.equal(two.isConnected, false);
    const three = openWordCard(document, opts);
    three.querySelector('.lx-popbox')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    assert.equal(three.isConnected, true, 'a press inside the card keeps it');
    three.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    assert.equal(three.isConnected, false, 'a press beside it closes it');
    assert.equal(document.activeElement, b);
    escape(); // nothing open: the stack has nothing to close
  });
});
