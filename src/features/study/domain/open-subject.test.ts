/* The open subject's rules: media words in the language shown, a card's stable key, a part of the whole pack, the learner
   profile of the prompts, the capability flags. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardKey, findInPack, learnerProfile, localizedRegistry, MEDIA_WORDS, PICTURE_WORDS, withCapability } from './open-subject.ts';

test('a registry in the language shown: words replaced, a picture only by an image data URL, the rest kept', () => {
  const all: Record<string, Record<string, unknown>> = {
    p1: { alt: 'a cell', caption: 'c', data: 'x', i18n: { el: { alt: 'ένα κύτταρο', caption: '  ', data: 'data:image/png;base64,AA' } } },
    p2: { alt: 'b', i18n: { el: { data: 'javascript:alert(1)' } } },
    p3: { alt: 'c' },
  };
  const el = localizedRegistry(all, 'el', PICTURE_WORDS);
  assert.equal(el['p1']?.['alt'], 'ένα κύτταρο');
  assert.equal(el['p1']['caption'], 'c', 'blank words keep the original');
  assert.equal(el['p1']['data'], 'data:image/png;base64,AA');
  assert.equal(el['p2']?.['data'], undefined, 'only an image data URL replaces a picture');
  assert.equal(el['p3'], all['p3']);
  assert.deepEqual(localizedRegistry(all, null, PICTURE_WORDS), all);
  const mm = localizedRegistry({ v: { title: 'T', i18n: { ru: { title: 'Т', data: 'data:image/png' } } } }, 'ru', MEDIA_WORDS);
  assert.deepEqual(mm['v'], { title: 'Т', i18n: { ru: { title: 'Т', data: 'data:image/png' } } });
});

test('a card key: its id, else its kept key, else its position', () => {
  assert.equal(cardKey('ch01', { id: 'ch01-f001' }, 0), 'ch01-f001');
  assert.equal(cardKey('ch01', { _key: 'kept' }, 3), 'kept');
  assert.equal(cardKey('ch01', {}, 3), 'ch01#3');
});

test('a part of the whole pack', () => {
  const pack = [
    { id: 'ch01', sections: [{ id: 's1' }], debug: [{ id: 'd1' }], exercises: [{ id: 'e1' }] },
    { id: 'ch02', sections: [{ id: 's2' }], debug: [], exercises: [{ id: 'e2' }] },
  ];
  assert.equal(findInPack(pack, 'chapter', 'ch02'), pack[1]);
  assert.equal(findInPack(pack, 'section', 's2'), pack[1]);
  assert.equal(findInPack(pack, 'playbook', 'd1'), pack[0]);
  assert.equal(findInPack(pack, 'exercise', 'e2'), pack[1]?.exercises[0]);
  assert.equal(findInPack(pack, 'exercise', 'nope'), null);
});

test('the learner profile and the capability flags', () => {
  assert.equal(learnerProfile('mine', 'theirs', 'A'), 'mine');
  assert.equal(learnerProfile('', 'theirs', 'A'), 'theirs');
  assert.match(learnerProfile('', '', ''), /^The learner \(the student\)/);
  assert.equal(withCapability('{"a":1}', 'b'), '{"a":1,"b":1}');
  assert.equal(withCapability('{"b":1}', 'b'), null);
  assert.equal(withCapability('oops', 'b'), '{"b":1}');
  assert.equal(withCapability(null, 'b'), '{"b":1}');
});
