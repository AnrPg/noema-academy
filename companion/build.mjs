/* The Companion's frontend build (plan phase 6 §7, W4): companion/app → companion/dist, and its catalogues
   i18n/companion/<locale>.arb (+ drafts/) → companion/i18n/<locale>.json → companion/dist/i18n/.
   A locale's file holds its approved messages over Claude's drafts; the window falls back to English per key.
   Usage: node build.mjs [--check]   (--check: build into a temporary folder and only report errors) */
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const CATS = join(ROOT, 'i18n', 'companion');
/** The 15 UI languages, in the order of tools/i18n/icu.js. */
export const LOCALES = ['en', 'el', 'ru', 'fr', 'ar-EG', 'de', 'hi', 'zh-Hans', 'zh-Hant', 'ja', 'it', 'es-ES', 'sq', 'pt-PT', 'tr'];

const check = process.argv.includes('--check');
const OUT = check ? mkdtempSync(join(tmpdir(), 'companion-dist-')) : join(HERE, 'dist');
const I18N = check ? join(OUT, 'i18n-src') : join(HERE, 'i18n');

const readArb = f => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {});
const messagesOf = arb => Object.fromEntries(Object.entries(arb).filter(([k, v]) => !k.startsWith('@') && typeof v === 'string'));

/** {locale: {key: message}}: approved over drafted, only keys English has. */
export function catalogues() {
  const en = messagesOf(readArb(join(CATS, 'en.arb')));
  if (!Object.keys(en).length) throw new Error('i18n/companion/en.arb is missing or empty');
  const out = { en };
  for (const loc of LOCALES.slice(1)) {
    const m = { ...messagesOf(readArb(join(CATS, 'drafts', `${loc}.arb`))), ...messagesOf(readArb(join(CATS, `${loc}.arb`))) };
    out[loc] = Object.fromEntries(Object.entries(m).filter(([k]) => k in en));
  }
  return out;
}

async function main() {
  rmSync(join(OUT, 'assets'), { recursive: true, force: true });
  mkdirSync(join(OUT, 'assets'), { recursive: true });
  mkdirSync(join(OUT, 'i18n'), { recursive: true });
  mkdirSync(I18N, { recursive: true });
  for (const f of readdirSync(join(OUT, 'i18n'))) rmSync(join(OUT, 'i18n', f));
  await build({
    entryPoints: [join(HERE, 'app', 'main.ts')],
    outfile: join(OUT, 'assets', 'main.js'),
    bundle: true,
    format: 'iife',
    target: ['es2020', 'safari15'],
    minify: !check,
    legalComments: 'none',
    logLevel: 'warning',
  });
  cpSync(join(HERE, 'app', 'index.html'), join(OUT, 'index.html'));
  cpSync(join(HERE, 'app', 'style.css'), join(OUT, 'assets', 'style.css'));
  const cats = catalogues();
  for (const [loc, m] of Object.entries(cats)) {
    const body = JSON.stringify(m, null, 1) + '\n';
    writeFileSync(join(I18N, `${loc}.json`), body);
    writeFileSync(join(OUT, 'i18n', `${loc}.json`), body);
  }
  const n = Object.keys(cats.en).length;
  console.log(`companion → ${check ? OUT : 'dist/'}: ${n} keys · ` + LOCALES.slice(1).map(l => `${l} ${Object.keys(cats[l]).length}`).join(' · '));
  if (check) rmSync(OUT, { recursive: true, force: true });
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
