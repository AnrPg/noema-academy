// The Companion window's words: every message of i18n/companion parses with the window's own small ICU formatter, every
// locale has every key (approved or drafted), placeholders match English, and the locale choice follows the OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, parse, pickLocale, translator, LOCALES } from '../app/i18n.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CATS = join(ROOT, 'i18n', 'companion');
const read = f => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {});
const msgs = arb => Object.fromEntries(Object.entries(arb).filter(([k]) => !k.startsWith('@')));
const en = msgs(read(join(CATS, 'en.arb')));
const args = nodes => nodes.flatMap(n => (typeof n === 'string' ? [] : n.kind === 'plain' ? (n.arg === '#' ? [] : [n.arg]) : [n.arg, ...Object.values(n.cases).flatMap(args)]));

test('the formatter: arguments, plurals with # and =N, select, quotes', () => {
  assert.equal(format('Hi {name}', { name: 'Ana' }, 'en'), 'Hi Ana');
  const m = '{n, plural, =0 {none} one {# file} other {# files}}';
  assert.equal(format(m, { n: 0 }, 'en'), 'none');
  assert.equal(format(m, { n: 1 }, 'en'), '1 file');
  assert.equal(format(m, { n: 1200 }, 'en'), '1,200 files');
  const ru = '{n, plural, one {# папка} few {# папки} many {# папок} other {# папки}}';
  assert.deepEqual([1, 3, 5, 21].map(n => format(ru, { n }, 'ru')), ['1 папка', '3 папки', '5 папок', '21 папка']);
  assert.equal(format('{x, select, a {A} other {O}}', { x: 'a' }, 'en'), 'A');
  assert.equal(format("it''s '{'literal'}'", {}, 'en'), "it's {literal}");
  assert.throws(() => parse('{n, plural, one {x}}'));
  assert.throws(() => parse('oops }'));
});

test('the locale follows the OS', () => {
  assert.equal(pickLocale('de-AT'), 'de');
  assert.equal(pickLocale('zh_TW'), 'zh-Hant');
  assert.equal(pickLocale('zh-Hant-HK'), 'zh-Hant');
  assert.equal(pickLocale('zh-CN'), 'zh-Hans');
  assert.equal(pickLocale('pt-BR'), 'pt-PT');
  assert.equal(pickLocale('es-MX'), 'es-ES');
  assert.equal(pickLocale('ar-SA'), 'ar-EG');
  assert.equal(pickLocale('en_GB.UTF-8'), 'en');
  assert.equal(pickLocale('nl-NL'), 'en');
  assert.equal(pickLocale(null), 'en');
});

test('a missing key falls back to English, then to the key', () => {
  const t = translator('de', { a: 'A-de' }, { a: 'A', b: 'B {x}' });
  assert.equal(t('a'), 'A-de');
  assert.equal(t('b', { x: 1 }), 'B 1');
  assert.equal(t('c'), 'c');
});

test('every locale has every key, and the same placeholders as English', () => {
  assert.ok(Object.keys(en).length > 30);
  for (const [k, v] of Object.entries(en)) {
    assert.ok(k.startsWith('helper.'), `${k}: the Companion's keys start with helper.`);
    parse(v);
  }
  for (const loc of LOCALES.slice(1)) {
    const m = { ...msgs(read(join(CATS, 'drafts', `${loc}.arb`))), ...msgs(read(join(CATS, `${loc}.arb`))) };
    for (const [k, v] of Object.entries(en)) {
      assert.ok(typeof m[k] === 'string' && m[k].trim(), `${loc}: ${k} is missing`);
      const want = new Set(args(parse(v))), got = new Set(args(parse(m[k])));
      assert.deepEqual([...got].sort(), [...want].sort(), `${loc}: ${k} placeholders`);
      const out = format(m[k], { origin: 'https://x', purpose: 'p', folder: '~/N', device: 'd', time: '1:00', left: 2, n: 3, date: 'today', program: 'Blender', version: '4.2', digits: '4 8 2 9 1 3', fingerprint: '3F2A 91C0 7B1E 0D44' }, loc);
      assert.ok(!/[{}]/.test(out), `${loc}: ${k} formats to ${out}`);
    }
    for (const k of Object.keys(m)) assert.ok(k in en, `${loc}: ${k} is not in English`);
  }
});

test('the tray and the window titles read their words from the catalogue, with plain {name} arguments only', () => {
  // app.rs replaces {name} itself (no plural or select there)
  const app = readFileSync(join(ROOT, 'companion', 'src-tauri', 'src', 'app.rs'), 'utf8');
  const used = [...app.matchAll(/\.get\(\s*"(helper\.[A-Za-z.-]+)"/g)].map(m => m[1]);
  for (const k of ['helper.title', 'helper.tray.quit', 'helper.tray.status', 'helper.tray.sites', 'helper.tray.folders']) assert.ok(used.includes(k), k);
  for (const k of used) {
    assert.ok(k in en, `${k} is used by app.rs but not in en.arb`);
    for (const loc of LOCALES) {
      const m = loc === 'en' ? en : { ...msgs(read(join(CATS, 'drafts', `${loc}.arb`))), ...msgs(read(join(CATS, `${loc}.arb`))) };
      assert.ok(parse(m[k]).every(n => typeof n === 'string' || n.kind === 'plain'), `${loc}: ${k} has only plain arguments`);
    }
  }
});

test('the window uses only keys that exist', () => {
  const src = readFileSync(join(ROOT, 'companion', 'app', 'main.ts'), 'utf8');
  const used = [...src.matchAll(/(?:\bt|withOrigin|marked)\('(helper\.[A-Za-z.-]+)'/g)].map(m => m[1]);
  assert.ok(used.length > 20);
  for (const k of used) assert.ok(k in en, `${k} is used by main.ts but not in en.arb`);
  for (const s of ['connected', 'installed', 'absent', 'outdated']) assert.ok(`helper.programs.addin.${s}` in en);
});

test('every folder purpose the Helper knows has its words (x-grant-purposes: helper.grant.purpose.<purpose>)', () => {
  const schema = JSON.parse(readFileSync(join(ROOT, 'companion', 'schema', 'companion-api.v1.json'), 'utf8'));
  assert.ok(schema['x-grant-purposes'].length > 0);
  for (const p of schema['x-grant-purposes']) assert.ok(`helper.grant.purpose.${p}` in en, p);
});
