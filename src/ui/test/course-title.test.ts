/* A course's title in the interface language: a one-language course named after its language is named in the UI's
   language; any other title is the course's own words. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { courseTitleIn } from '../screens/languages/study-chooser.ts';

test('a one-language course named after its language is named in the interface language', () => {
  assert.equal(
    courseTitleIn('German', ['de'], () => 'Γερμανικά'),
    'Γερμανικά',
  );
  assert.equal(
    courseTitleIn('german ', ['de'], () => 'Allemand'),
    'Allemand',
  );
});
test("a title made of its languages' names is said name by name", () => {
  const el = (c: string): string => ({ ar: 'Αραβικά', he: 'Εβραϊκά', zh: 'Κινεζικά', de: 'Γερμανικά' })[c] ?? c;
  assert.equal(
    courseTitleIn('Arabic · Hebrew · Chinese · German', ['ar', 'he', 'zh', 'de'], el),
    'Αραβικά · Εβραϊκά · Κινεζικά · Γερμανικά',
  );
});
test('any other title is shown as written', () => {
  assert.equal(
    courseTitleIn('Polyglot: Semitic, Chinese, German', ['ar', 'he', 'zh', 'de'], c => c),
    'Polyglot: Semitic, Chinese, German',
  );
  assert.equal(
    courseTitleIn('My German', ['de'], c => c),
    'My German',
  );
});
