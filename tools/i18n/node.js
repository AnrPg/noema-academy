/* noema-academy in Node (tests, tools, the skill's scripts): the interface texts in English, formatted exactly as the app formats
   them (docs/i18n.md). Node has no account and no screen, so its output never depends on the machine's language.
     english() → { messages, IntlMessageFormat }   the English catalog and the vendored intl-messageformat, without touching
                                                     any global (the language runtime for Node, build/langcore-node.cjs, calls it)
     load()    → NoemaI18n                          the app's runtime (src/features/i18n/application/runtime.ts, from
                                                     build/noema-tools.cjs englishI18n) in English, also set as Node's
                                                     global NoemaI18n (for a Node consumer that wants the whole runtime)
   Where the files come from: in the repo, i18n/<component>/en.arb (always current, no build needed), engine/vendor/ and
   build/noema-tools.cjs; in the skill noema-language-builder (scripts/i18n/, tools/build.py lang_builder_files) the copies
   next to this file: en.js (the built English catalog), intl-messageformat.iife.js, and ../noema-tools.cjs. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..', '..'), REPO = fs.existsSync(path.join(ROOT, 'tools', 'i18n', 'node.js')) && fs.existsSync(path.join(ROOT, 'i18n'));   // this file in the repository (not the skill's scripts/i18n/)
const first = (...ps) => ps.find(p => fs.existsSync(p)) || null;
const FILES = REPO ? {
  imf: () => first(path.join(ROOT, 'engine', 'vendor', 'intl-messageformat.iife.js')),
  arbDir: () => path.join(ROOT, 'i18n'),
  enJs: () => first(path.join(ROOT, 'engine', 'i18n', 'en.js')),
  tools: () => first(path.join(ROOT, 'build', 'noema-tools.cjs')),
} : {
  imf: () => first(path.join(__dirname, 'intl-messageformat.iife.js')),
  arbDir: () => null,
  enJs: () => first(path.join(__dirname, 'en.js')),
  tools: () => first(path.join(__dirname, '..', 'noema-tools.cjs')),
};
const need = (f, what) => { if (!f) throw new Error('i18n (Node): ' + what + ' not found next to ' + __dirname); return f; };

/** The English messages: every i18n/<component>/en.arb merged (as tools/i18n/build.js does), else the built en.js. */
function englishMessages() {
  const dir = FILES.arbDir();
  if (dir) {
    const m = {};
    for (const c of fs.readdirSync(dir).sort()) {
      const f = path.join(dir, c, 'en.arb'); if (!fs.existsSync(f)) continue;
      for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')))) if (!k.startsWith('@')) m[k] = v;
    }
    return m;
  }
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(need(FILES.enJs(), 'en.js'), 'utf8'), ctx);
  return ((ctx.window.NOEMA_I18N || {}).en || {}).m || {};
}
let IMF = null;
/** The vendored intl-messageformat class, run in its own context (no global is changed). */
function messageFormat() {
  if (IMF) return IMF;
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(need(FILES.imf(), 'intl-messageformat.iife.js'), 'utf8') + ';this.__IMF = IntlMessageFormat;', ctx);
  const M = ctx.__IMF; IMF = M.IntlMessageFormat || M.default || M;
  return IMF;
}
let EN = null;
function english() { if (!EN) EN = { messages: englishMessages(), IntlMessageFormat: messageFormat() }; return EN; }

/** The app's runtime in English, also Node's global NoemaI18n. */
function load() {
  const g = globalThis;
  if (g.NoemaI18n) return g.NoemaI18n;
  const E = english();
  g.NoemaI18n = require(need(FILES.tools(), 'noema-tools.cjs (npm run build)')).englishI18n({ messages: E.messages, IntlMessageFormat: E.IntlMessageFormat });
  return g.NoemaI18n;
}

module.exports = { english, load };
