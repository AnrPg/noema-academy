/// <reference types="node" />
/** courseRedirect: the one rule langBoot and the hashchange listener use to open a course's own address in the frame. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { courseAddress, courseRedirect } from './course-redirect.ts';

// the frame's own pages (not the open subject's): #/ (Today), #/me, #/learn …; 'run' is a page of the subject, so not here
const FRAME = new Set(['', 'me', 'learn', 'lang', 'progress', 'help', 'map']);
const framePage = (k: string): boolean => FRAME.has(k);
const go = (hash: string, empty?: 'keep' | 'bare' | 'root'): string | null => courseRedirect(hash, 'de-en', framePage, empty);

test('courseAddress: a course view without its #/ (home is the course home), null for any other address', () => {
  assert.equal(courseAddress('#/grammar/de'), 'grammar/de');
  assert.equal(courseAddress('#/home'), '');
  assert.equal(courseAddress('#/home/x'), '');
  assert.equal(courseAddress('#/lesson/fd.01?x=1'), 'lesson/fd.01?x=1');
  assert.equal(courseAddress('#/me'), null);
  assert.equal(courseAddress('#/'), null);
  assert.equal(courseAddress('#/lang/x/grammar'), null);
});

test('courseRedirect: the table of addresses an address followed later gives (the listener)', () => {
  const table: [string, string | null][] = [
    ['#/', null],
    ['#', null],
    ['', null],
    ['#/home', '#/lang/de-en'],
    ['#/home/x', '#/lang/de-en'],
    ['#/lesson/fd.01?x=1', '#/lang/de-en/lesson/fd.01?x=1'],
    ['#/grammar/de', '#/lang/de-en/grammar/de'],
    ['#/c/veg.carrot', '#/lang/de-en/c/veg.carrot'],
    ['#/settings', '#/lang/de-en/settings'],
    ['#/me', null],
    ['#/learn', null],
    ['#/run', '#/lang/de-en/run'],
    ['#/run/s01', '#/lang/de-en/run/s01'],
    ['#/lang/x/grammar', null],
    ['#/lang/de-en', null],
    ['#/lang/de-en/lesson/s01', null],
  ];
  for (const [hash, want] of table) assert.equal(go(hash), want, hash);
});

test('courseRedirect: an empty address opens the course only at the start ("bare": the remembered course, "root": ?subject)', () => {
  assert.equal(go('', 'bare'), '#/lang/de-en');
  assert.equal(go('#', 'bare'), '#/lang/de-en');
  assert.equal(go('#/', 'bare'), null); // Today, asked for by name
  assert.equal(go('', 'root'), '#/lang/de-en');
  assert.equal(go('#/', 'root'), '#/lang/de-en');
  assert.equal(go('#/grammar/de', 'bare'), '#/lang/de-en/grammar/de');
  assert.equal(go('#/me', 'root'), null);
});

test('courseRedirect: a page of the frame named like a course view keeps its address', () => {
  assert.equal(
    courseRedirect('#/settings', 'de-en', k => k === 'settings'),
    null,
  );
});

test('courseRedirect never loops: the address it gives maps to nothing again', () => {
  for (const h of ['#/home', '#/lesson/a', '#/run/x', '#/grammar/de', '', '#/']) {
    const to = go(h, 'root');
    if (to !== null) assert.equal(go(to, 'root'), null, h);
  }
  assert.equal(courseRedirect('#/lesson/a', 'a b', framePage), '#/lang/a%20b/lesson/a');
  assert.equal(courseRedirect('#/lang/a%20b/lesson/a', 'a b', framePage), null);
});
