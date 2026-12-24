/* A course's title in the interface language: a one-language course named after its language is named in the UI's
   language; any other title is the course's own words. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { courseTitleIn } from '../screens/languages/study-chooser.ts';

test('a one-language course named after its language is named in the interface language', () => {
  assert.equal(courseTitleIn('German', ['de'], 'el'), 'Γερμανικά');
  assert.equal(courseTitleIn('german ', ['de'], 'fr'), 'Allemand');
});
test('any other title is shown as written', () => {
  assert.equal(courseTitleIn('Polyglot: Semitic, Chinese, German', ['ar', 'he', 'zh', 'de'], 'el'), 'Polyglot: Semitic, Chinese, German');
  assert.equal(courseTitleIn('My German', ['de'], 'el'), 'My German');
});
