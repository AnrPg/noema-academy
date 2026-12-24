/* The catalogs of the language runtime's words: the page's (over NoemaI18n, English before it is up) and Node's English. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { englishFormatter, englishLangTexts, pageLangTexts, type MessageFormatCtor } from './langcore-texts.ts';

/** A stand-in for intl-messageformat: "{name}" placeholders; "BAD" cannot be parsed. */
const FakeIMF = class {
  readonly msg: string;
  constructor(msg: string) {
    if (msg === 'BAD') throw new Error('parse');
    this.msg = msg;
  }
  format(params: Readonly<Record<string, unknown>>): unknown {
    return this.msg.replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k]));
  }
} as unknown as MessageFormatCtor;

test('English: the catalog formatted, a missing key as its last segment, a broken message as written', () => {
  const en = englishFormatter({ 'lc.a': 'Hello {name}', 'lc.b': 'BAD' }, FakeIMF);
  assert.equal(en('lc.a', { name: 'Ana' }), 'Hello Ana');
  assert.equal(en('lc.ui.missing', {}), 'missing');
  assert.equal(en('lc.b', {}), 'BAD');
  const t = englishLangTexts(en);
  assert.equal(t.t('lc.a', { name: 'x' }, 'el'), 'Hello x');
  assert.equal(t.locale(), 'en');
  assert.equal(t.match('el'), null);
});

test('the page: English from the built catalog until NoemaCore.i18nRuntime is up, then it in the UI or the asked locale', () => {
  const g: Parameters<typeof pageLangTexts>[0] = {
    NOEMA_I18N: { en: { m: { 'lc.a': 'Hi {n}' } } },
    IntlMessageFormat: { default: FakeIMF },
  };
  const t = pageLangTexts(g);
  assert.equal(t.t('lc.a', { n: 1 }), 'Hi 1');
  assert.equal(t.locale(), 'en');
  g.NoemaCore = { i18nRuntime: { t: (k, _p, loc) => `${loc ?? 'ui'}/${k}`, match: l => (l === 'el' ? 'el' : null), locale: 'de' } };
  assert.equal(t.t('lc.a', {}), 'ui/lc.a');
  assert.equal(t.t('lc.a', {}, 'el'), 'el/lc.a');
  assert.equal(t.match('el'), 'el');
  assert.equal(t.locale(), 'de');
  assert.equal(t.en('lc.a', { n: 2 }), 'Hi 2');
  assert.equal(pageLangTexts({}).en('lc.x.y', {}), 'y');
});
