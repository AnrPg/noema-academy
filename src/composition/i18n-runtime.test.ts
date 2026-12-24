/// <reference types="node" />
/**
 * The interface-language runtime (src/features/i18n/application/runtime.ts) with the vendored intl-messageformat, over a
 * host in memory: the I18n contract through the browser adapter, then what only the runtime does (the account's and the
 * device's locale, lazy catalogs, drafts and sensitive keys, bidi isolation, digits, the older API).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { noemaI18n } from '../adapters/browser/i18n.ts';
import { i18nContract } from '../ports/contract/i18n.contract.ts';
import type { CatalogRegistry, I18nHost, LocaleConfig, MessageFormatClass } from '../ports/i18n.ts';
import { createI18nRuntime } from '../features/i18n/application/runtime.ts';

const ctx = vm.createContext({});
vm.runInContext(
  readFileSync(new URL('../../engine/vendor/intl-messageformat.iife.js', import.meta.url), 'utf8') + ';this.__M = IntlMessageFormat;',
  ctx,
);
const M0 = (ctx as { __M: { IntlMessageFormat?: MessageFormatClass; default?: MessageFormatClass } }).__M;
const IMF = (M0.IntlMessageFormat ?? M0.default) as MessageFormatClass;

interface Opts {
  catalogs?: CatalogRegistry;
  later?: CatalogRegistry;
  config?: LocaleConfig;
  languages?: string[];
  settings?: { lang?: unknown; numerals?: unknown };
  host?: string;
}
function host(o: Opts = {}) {
  const catalogs: CatalogRegistry = { ...o.catalogs },
    warned: string[] = [],
    applied: string[] = [],
    asked: string[] = [];
  const h: I18nHost = {
    catalogs,
    messageFormat: () => IMF,
    config: () => o.config ?? {},
    hostname: () => o.host ?? 'noema-academy.com',
    languages: () => o.languages ?? ['en-US'],
    settings: () => o.settings ?? {},
    loadCatalog: tag => {
      asked.push(tag);
      const c = o.later?.[tag];
      if (c) catalogs[tag] = c;
      return Promise.resolve(!!c);
    },
    apply: (L, first) => applied.push(`${L.tag}:${L.dir}${first ? ':first' : ''}`),
    now: () => Date.UTC(2026, 11, 23, 12),
    warn: m => warned.push(m),
  };
  return { h, warned, applied, asked };
}

i18nContract('the i18n runtime with intl-messageformat', catalogs => {
  const { h } = host({
    catalogs: Object.fromEntries(Object.entries(catalogs).map(([l, m]) => [l, { m }])),
    config: { locales: { el: 'on', 'ar-EG': 'on' } },
  });
  const rt = createI18nRuntime(h);
  return {
    i18n: noemaI18n(() => rt),
    use: async l => {
      await rt.use(l);
    },
  };
});

test('the locale: the account’s setting, else the device’s usable language, else English; flags and previews', async () => {
  assert.equal(createI18nRuntime(host({ languages: ['el-GR', 'en'] }).h).locale, 'el');
  assert.equal(createI18nRuntime(host({ languages: ['de-AT'] }).h).locale, 'en');
  assert.equal(createI18nRuntime(host({ languages: ['de-AT'], config: { locales: { de: 'on' } } }).h).locale, 'de');
  assert.equal(createI18nRuntime(host({ languages: ['es-MX'], config: { locales: { 'es-ES': 'preview' } } }).h).locale, 'en');
  const pv = host({ languages: ['es-MX'], config: { locales: { 'es-ES': 'preview' } }, host: 'deploy-preview-12--noema.netlify.app' });
  assert.equal(createI18nRuntime(pv.h).locale, 'es-ES');
  const acc = host({ languages: ['el-GR'], settings: { lang: 'ru' } });
  const rt = createI18nRuntime(acc.h);
  assert.equal(rt.locale, 'ru');
  assert.equal(await rt.ready, 'ru');
  assert.deepEqual(acc.asked, ['ru']);
  assert.deepEqual(acc.applied, ['ru:ltr:first']);
  assert.ok(acc.warned.includes('[i18n] no catalog for ru'));
  assert.ok(!rt.available().some(l => l.pseudo));
  assert.equal(rt.flag('en'), 'on');
  assert.equal(rt.flag('xx'), 'off');
  assert.equal(rt.match('zh-TW'), null);
  assert.equal(rt.browser(), 'el');
  assert.deepEqual(rt.LANGS[1], ['el', 'Ελληνικά']);
});

test('t: a catalog loaded on use(), drafts unless sensitive, a missing key once, the preference argument', async () => {
  const { h, warned } = host({
    catalogs: { en: { m: { a: 'A', b: 'B {n, plural, one {# day} other {# days}}', legal: 'Terms' }, s: ['legal'] } },
    later: { el: { m: { a: 'Α' }, d: { b: 'Β {n, plural, one {# μέρα} other {# μέρες}}', legal: 'Όροι' } } },
  });
  const rt = createI18nRuntime(h);
  const seen: string[] = [];
  rt.onChange(l => seen.push(l));
  assert.equal(await rt.use('el'), 'el');
  assert.deepEqual(seen, ['el']);
  assert.equal(rt.t('a'), 'Α');
  assert.equal(rt.t('b', { n: 2 }), 'Β 2 μέρες');
  assert.equal(rt.t('legal'), 'Terms', 'a sensitive key never shows a draft');
  assert.equal(rt.t('a', null, 'en'), 'A');
  assert.equal(rt.t('x.y.missing'), 'missing');
  rt.t('x.y.missing');
  assert.equal(warned.filter(w => w.includes('x.y.missing')).length, 1);
  assert.deepEqual(rt.missingKeys(), ['x.y.missing']);
  assert.ok(rt.has('a') && !rt.has('zz'));
});

test('right to left: plain arguments isolated, numbers not; Arabic digits by default and Latin on request', async () => {
  const { h, applied } = host({
    catalogs: { en: { m: { k: '{title}: {n, plural, other {# items}}' } }, 'ar-EG': { m: { k: '{title}: {n, plural, other {# عناصر}}' } } },
    config: { locales: { 'ar-EG': 'on' } },
    settings: { lang: 'ar-EG', numerals: 'arab' },
  });
  const rt = createI18nRuntime(h);
  await rt.ready;
  assert.equal(rt.dir, 'rtl');
  assert.deepEqual(applied, ['ar-EG:rtl:first']);
  assert.equal(rt.t('k', { title: 'Abc', n: 3 }), '\u2068Abc\u2069: ٣ عناصر');
  rt.setDigits('ar-EG', 'latn');
  assert.equal(rt.t('k', { title: 'Abc', n: 3 }), '\u2068Abc\u2069: 3 عناصر');
  assert.equal(rt.fmt.number(12), '12');
});

test('err and the Intl helpers', () => {
  const rt = createI18nRuntime(host({ catalogs: { en: { m: { 'err.x': 'X failed ({detail})' } } } }).h);
  assert.equal(rt.err({ code: 'x', params: { detail: 'd' } }), 'X failed (d)');
  assert.equal(rt.err({ error: { code: 'y', message: 'own words' } }), 'own words');
  assert.equal(rt.err('plain'), 'plain');
  assert.equal(rt.err(null), '');
  assert.equal(rt.fmt.date('not a date'), '');
  // an internal code the learner may be told about: its catalog key (NOTICE_KEYS), never its English details
  const rt2 = createI18nRuntime(host({ catalogs: { en: { m: { 'loader.piece.unavailable': 'Could not load: try again.' } } } }).h);
  assert.equal(rt2.err({ code: 'piece.unavailable', message: 'build/ai.js did not load' }), 'Could not load: try again.');
  assert.equal(
    rt2.err({ code: 'piece.stale', message: 'build/ai.js: another build' }),
    'build/ai.js: another build',
    'no text yet: its message',
  );
  assert.equal(rt.fmt.ago(Date.UTC(2026, 11, 20, 12)), '3 days ago');
  assert.equal(rt.fmt.ago('nope'), '');
  assert.equal(rt.fmt.list(['a', 'b', 'c']), 'a, b, and c');
  assert.ok(rt.fmt.compare('a', 'B') < 0);
  assert.equal(rt.fmt.plural(1), 'one');
  assert.equal(rt.fmt.name('Ada', 'Lovelace'), 'Ada Lovelace');
  assert.equal(rt.fmt.langName('el'), 'Greek');
  assert.equal(rt.fmt.upper('a'), 'A');
});

test('without intl-messageformat: plain {x} are filled', () => {
  const { h } = host({ catalogs: { en: { m: { k: 'Hi {name}' } } } });
  const rt = createI18nRuntime({ ...h, messageFormat: () => undefined });
  assert.equal(rt.t('k', { name: 'Ada' }), 'Hi Ada');
});
