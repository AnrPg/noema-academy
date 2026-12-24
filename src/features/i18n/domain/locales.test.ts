/* The UI locales and the rules that pick one (locales.ts). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  agoParts,
  chainOf,
  draftAllowed,
  flagOf,
  isolateParams,
  isPreviewHost,
  LOCALES,
  localeOf,
  matchLocale,
  simpleArgs,
  usableIn,
} from './locales.ts';

test('the locales: endonyms, directions, family-name order', () => {
  assert.equal(LOCALES[0]?.tag, 'en');
  assert.equal(localeOf('AR-eg')?.dir, 'rtl');
  assert.equal(localeOf('ja')?.familyFirst, true);
  assert.equal(localeOf('en-XA')?.pseudo, true);
  assert.equal(localeOf('xx'), undefined);
});

test('chains: the region drops, English last, Traditional never falls to Simplified', () => {
  assert.deepEqual(chainOf('pt-PT'), ['pt-PT', 'pt', 'en']);
  assert.deepEqual(chainOf('zh-Hant'), ['zh-Hant', 'en']);
  assert.deepEqual(chainOf('en'), ['en']);
  assert.deepEqual(chainOf('ar-XB'), ['ar-XB', 'ar', 'en']);
});

test('flags: English always, el ru fr on by default, pseudo-locales only when asked, previews on preview hosts', () => {
  assert.equal(flagOf('en', {}), 'on');
  assert.equal(flagOf('el', {}), 'on');
  assert.equal(flagOf('de', {}), 'off');
  assert.equal(flagOf('de', { locales: { de: 'preview' } }), 'preview');
  assert.equal(flagOf('el', { locales: { el: 'nonsense' } }), 'off');
  assert.equal(flagOf('en-XA', { pseudoLocales: true }), 'on');
  assert.ok(
    isPreviewHost('deploy-preview-3--x.netlify.app', {}) && isPreviewHost('x', { i18nPreview: true }) && !isPreviewHost('x.app', {}),
  );
  assert.ok(usableIn('de', { locales: { de: 'preview' } }, true) && !usableIn('de', { locales: { de: 'preview' } }, false));
});

test('matching a tag: exact, by its language, Chinese scripts, nothing unusable', () => {
  const all = (): boolean => true;
  assert.equal(matchLocale('el_GR', all), 'el');
  assert.equal(matchLocale('es-MX', all), 'es-ES');
  assert.equal(matchLocale('zh-TW', all), 'zh-Hant');
  assert.equal(matchLocale('zh-CN', all), 'zh-Hans');
  assert.equal(matchLocale('ar', all), 'ar-EG');
  assert.equal(matchLocale('xx', all), null);
  assert.equal(matchLocale('', all), null);
  assert.equal(matchLocale(42, all), null);
  assert.equal(
    matchLocale('el', t => t !== 'el'),
    null,
  );
});

test('drafts: everywhere when switched on, never for a sensitive key, in on and preview locales by default', () => {
  assert.ok(draftAllowed('el', 'k', {}, []));
  assert.ok(!draftAllowed('el', 'k', { i18nDrafts: false }, []));
  assert.ok(!draftAllowed('el', 'legal', {}, ['legal']));
  assert.ok(draftAllowed('el', 'legal', { i18nDrafts: true }, ['legal']));
  assert.ok(draftAllowed('de', 'k', { locales: { de: 'preview' }, i18nDrafts: false }, []));
  assert.ok(!draftAllowed('de', 'k', {}, []));
});

test('bidi isolation of plain arguments, and the unit of “ago”', () => {
  const names = simpleArgs('{title} has {n, plural, other {# x}} and { name }');
  assert.deepEqual([...names], ['title', 'name']);
  const p = { title: 'T', n: 2, name: '' };
  assert.deepEqual(isolateParams(p, names), { title: '\u2068T\u2069', n: 2, name: '' });
  assert.equal(isolateParams({ n: 1 }, names).n, 1);
  assert.deepEqual(agoParts(-30_000), [-30, 'second']);
  assert.deepEqual(agoParts(-3 * 86_400_000), [-3, 'day']);
  assert.deepEqual(agoParts(2 * 3_600_000), [2, 'hour']);
  assert.deepEqual(agoParts(-400 * 86_400_000), [-1, 'year']);
});
