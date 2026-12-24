/* Foreign script marked in the course's views (autolang.ts, in a DOM: happy-dom): each unmarked run of Hebrew, Arabic or
   Chinese gets a span with lang + dir — the course's language of that script, the language a note is about, or the script
   alone — a run already inside such a language is left, and the observer marks what a view adds. */
import './dom.ts';
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { langOfRun, markScripts, outermost, scriptOf, scriptRuns, watchScripts } from '../screens/languages/autolang.ts';

const course = { has: (c: string) => c === 'he' || c === 'zh' };
afterEach(() => {
  document.body.replaceChildren();
});
const spans = (root: Element) =>
  [...root.querySelectorAll('.lx-autolang')].map(s => [s.textContent, s.getAttribute('lang'), s.getAttribute('dir')]);

describe('autolang', () => {
  test('the runs of a text and their scripts', () => {
    assert.deepEqual(scriptRuns('the word שלום עולם and كتاب, 你好!'), [
      { run: 'שלום עולם', at: 9 },
      { run: 'كتاب', at: 23 },
      { run: '你好', at: 29 },
    ]);
    assert.deepEqual(['שלום', 'كتاب', '你好'].map(scriptOf), ['Hebr', 'Arab', 'Hani']);
    assert.deepEqual(scriptRuns('no foreign script here'), []);
  });

  test("a run's language: the note's language, the course's, or the script alone", () => {
    assert.deepEqual(langOfRun('كتاب', 'fa', course), { lang: 'fa', dir: 'rtl' });
    assert.deepEqual(langOfRun('كتاب', 'de', course), { lang: 'und-Arab', dir: 'rtl' });
    assert.deepEqual(langOfRun('שלום', null, course), { lang: 'he', dir: 'rtl' });
    assert.deepEqual(langOfRun('你好', 'ja', course), { lang: 'ja', dir: 'ltr' });
  });

  test('markScripts: runs wrapped, marked ones and inputs left alone', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>Say שלום to <b data-for="fa">کتاب</b></p><span lang="he">כבר</span><textarea>שלום</textarea><p lang="ar">كتاب</p>';
    markScripts(root, course);
    assert.deepEqual(spans(root), [
      ['שלום', 'he', 'rtl'],
      ['کتاب', 'fa', 'rtl'],
    ]);
    assert.equal(root.querySelector('p')?.textContent, 'Say שלום to کتاب', 'the text is the same');
    markScripts(root, course);
    assert.equal(spans(root).length, 2, 'marked once');
  });

  test('outermost: a root inside another is marked with it', () => {
    const a = document.createElement('div'),
      b = document.createElement('div'),
      c = document.createElement('div');
    a.append(b);
    assert.deepEqual(outermost(new Set([a, b, c])), [a, c]);
  });

  test('watchScripts: what is drawn now and what a view adds, only while a course is open', async () => {
    const main = document.createElement('div');
    main.className = 'lx-main';
    main.innerHTML = '<p>שלום</p>';
    document.body.append(main);
    let open = true;
    watchScripts(document, () => (open ? course : null));
    assert.equal(spans(main).length, 1, 'what is already drawn');
    const p = document.createElement('p');
    p.textContent = '你好';
    main.append(p);
    await new Promise(r => setTimeout(r, 0));
    assert.deepEqual(spans(main)[1], ['你好', 'zh', 'ltr']);
    open = false;
    const q = document.createElement('p');
    q.textContent = 'עולם';
    main.append(q);
    await new Promise(r => setTimeout(r, 0));
    assert.equal(spans(main).length, 2, 'no course: nothing marked');
    const out = document.createElement('p');
    out.textContent = 'עולם';
    document.body.append(out);
    open = true;
    await new Promise(r => setTimeout(r, 0));
    assert.equal(out.querySelector('.lx-autolang'), null, 'outside the course views: left alone');
  });
});
