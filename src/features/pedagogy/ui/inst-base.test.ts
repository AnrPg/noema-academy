import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EXCLUSIVE_RULES, FORBIDDEN_RULES, REASON_CODES } from '../../../contracts/pedagogy-runtime.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import { pickText, readFailure } from './inst-base.ts';

test('a failed read of the catalogue: not found for an unknown or malformed id, offline for an outage', () => {
  assert.equal(readFailure(new NoemaError('state.not_found', 'x')), 'missing');
  assert.equal(readFailure(new NoemaError('input.invalid', 'x')), 'missing');
  assert.equal(readFailure(new NoemaError('dependency.unavailable', 'x')), 'offline');
  assert.equal(readFailure({ code: 'internal.unexpected', status: 503 }), 'offline');
  assert.equal(readFailure(new TypeError('Failed to fetch')), 'offline');
  assert.equal(readFailure(new NoemaError('auth.forbidden', 'x')), 'other');
});

test('a catalogue text in the reader’s language first, else English, with the language it is in', () => {
  assert.deepEqual(pickText({ en: 'Term', el: 'Όρος' }, ['el']), { text: 'Όρος', lang: 'el' });
  assert.deepEqual(pickText({ en: 'Term', el: 'Όρος' }, ['de-AT']), { text: 'Term', lang: 'en' });
  assert.equal(pickText(undefined, ['en']), null);
});

test('every backend reason code and rule code the policy screen shows has its words in en, el, ru, de, fr', () => {
  const dir = new URL('../../../../i18n/inst-pedagogy/', import.meta.url);
  const release = JSON.parse(readFileSync(new URL('../../../../library/pedagogy/1.2.0.json', import.meta.url), 'utf8')) as {
    bindings: { rules: string[] }[];
  };
  const rules = new Set([...FORBIDDEN_RULES, ...EXCLUSIVE_RULES.flat(), ...release.bindings.flatMap(b => b.rules)]);
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const words = JSON.parse(readFileSync(new URL(lang === 'en' ? 'en.arb' : `drafts/${lang}.arb`, dir), 'utf8')) as Record<
      string,
      unknown
    >;
    for (const code of REASON_CODES) assert.equal(typeof words['inst.pedagogy.reason.' + code], 'string', `${lang}: reason ${code}`);
    for (const code of rules) assert.equal(typeof words['inst.pedagogy.rule.' + code], 'string', `${lang}: rule ${code}`);
  }
});
