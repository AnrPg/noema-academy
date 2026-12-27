/* The interface-language runtime (src/features/i18n, window.NoemaI18n of build/app.js; docs/i18n.md) in Node: locale resolution and flags, fallback chains, ICU
   plurals per CLDR (ru, ar, fr, ja), digits, drafts and sensitive keys, pseudo-locales, missing keys; then the catalog checks. */
const fs = require('fs'),
  path = require('path'),
  vm = require('vm'),
  cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
let fails = 0;
const ok = (c, m) => {
  console.log((c ? '  ✅ ' : '  ❌ ') + m);
  if (!c) fails++;
};

cp.execFileSync('node', [path.join(ROOT, 'tools/i18n/build.js')], { stdio: 'ignore' });
/** A fresh window with the runtime, the given config, device languages and stored account settings. */
function boot({ config = {}, languages = ['en-US'], settings = null, host = 'noema-academy.com', cats = [] } = {}) {
  const store = {};
  if (settings) {
    store['noema1:current'] = JSON.stringify({ acc: 'a1' });
    store['noema1:a1:a:settings'] = JSON.stringify(settings);
  }
  const w = {
    console: { warn: (...a) => w.warned.push(a.join(' ')), log() {} },
    warned: [],
    navigator: { languages },
    location: { hostname: host },
    localStorage: {
      getItem: k => store[k] ?? null,
      setItem: (k, v) => {
        store[k] = String(v);
      },
    },
    Intl,
    Promise,
    Date,
    Array,
    Object,
    JSON,
    Math,
    String,
    Number,
    Map,
    Set,
  };
  w.window = w;
  w.NOEMA_CONFIG = config;
  vm.createContext(w);
  for (const f of [
    'engine/vendor/intl-messageformat.iife.js',
    'engine/i18n/en.js',
    ...cats.map(c => `engine/i18n/${c}.js`),
    'build/app.js',
  ])
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), w, { filename: f });
  return w;
}

console.log('resolution and flags');
let w = boot({ languages: ['el-GR', 'en'] });
ok(w.NoemaI18n.locale === 'el', 'device el-GR → el (on by default)');
w = boot({ languages: ['de-AT', 'en'] });
ok(w.NoemaI18n.locale === 'en', 'device de-AT → en while de is off');
w = boot({ languages: ['de-AT'], config: { locales: { de: 'on' } } });
ok(w.NoemaI18n.locale === 'de', 'de-AT → de once de is on');
w = boot({ languages: ['es-MX'], config: { locales: { 'es-ES': 'preview' } } });
ok(w.NoemaI18n.locale === 'en', "a 'preview' locale is not used on the live site");
w = boot({ languages: ['es-MX'], config: { locales: { 'es-ES': 'preview' } }, host: 'deploy-preview-12--noema-academy.com' });
ok(w.NoemaI18n.locale === 'es-ES', 'es-MX → es-ES on a deploy preview');
w = boot({ config: { locales: { 'zh-Hant': 'on', 'zh-Hans': 'on', 'pt-PT': 'on', 'ar-EG': 'on' } } });
const I0 = w.NoemaI18n;
ok(
  I0.match('zh-TW') === 'zh-Hant' && I0.match('zh-HK') === 'zh-Hant' && I0.match('zh-CN') === 'zh-Hans' && I0.match('zh') === 'zh-Hans',
  'zh-TW/HK → Traditional, zh-CN/zh → Simplified',
);
ok(
  I0.match('pt-BR') === 'pt-PT' && I0.match('ar-SA') === 'ar-EG' && I0.match('xx') === null,
  'pt-BR → pt-PT, ar-SA → ar-EG, unknown → null',
);
ok(
  JSON.stringify(I0.chain('zh-Hant')) === '["zh-Hant","en"]' && JSON.stringify(I0.chain('es-ES')) === '["es-ES","es","en"]',
  'chains: zh-Hant never falls to Simplified; es-ES → es → en',
);
w = boot({ languages: ['en'], settings: { lang: 'ru' }, cats: ['ru'] });
ok(w.NoemaI18n.locale === 'ru', "the account's settings.lang wins over the device");
ok(!w.NoemaI18n.available().some(l => l.pseudo), 'pseudo-locales are never offered by default');

console.log('plurals and numbers');
const I = w.NoemaI18n;
const ru = [1, 2, 5, 21, 1.5].map(n => I.t('sh.nMessages', { n }));
ok(
  /^1 /.test(ru[0]) && ru[0] !== ru[2] && ru[1] !== ru[2] && /^21 /.test(ru[3]) && ru[3].split(' ')[1] === ru[0].split(' ')[1],
  'ru: 1 / 2 / 5 / 21 use one/few/many/one: ' + ru.join(' · '),
);
ok(/1,5/.test(ru[4]), 'ru: fractions use the other form with a decimal comma: ' + ru[4]);
ok(I.fmt.number(1234567.5).replace(/\s/g, ' ') === '1 234 567,5', 'ru numbers: ' + I.fmt.number(1234567.5));
const en = I.t('sh.nMessages', { n: 1 }, 'en');
ok(en === '1 message' && I.t('sh.nMessages', { n: 1000 }, 'en') === '1,000 messages', 'en: "1 message", "1,000 messages"');

// a synthetic catalog for ar, fr, ja (the locales are off: their plural rules are what is tested)
w = boot({ config: { locales: { 'ar-EG': 'on', ja: 'on' } }, languages: ['ar-EG'] });
w.NOEMA_I18N['ar-EG'] = {
  m: { 'x.n': '{n, plural, zero {لا بطاقات} one {بطاقة واحدة} two {بطاقتان} few {# بطاقات} many {# بطاقة} other {# بطاقة}}' },
};
w.NOEMA_I18N.ja = { m: { 'x.n': '{n, plural, other {#枚のカード}}' } };
w.NOEMA_I18N.en.m['x.n'] = '{n, plural, one {# card} other {# cards}}';
const A = w.NoemaI18n;
ok(A.locale === 'ar-EG' && A.dir === 'rtl', 'ar-EG is right-to-left');
const ar = [0, 1, 2, 3, 11, 100].map(n => A.t('x.n', { n }));
ok(
  ar[0] === 'لا بطاقات' && ar[1] === 'بطاقة واحدة' && ar[2] === 'بطاقتان' && ar[3] === '٣ بطاقات' && ar[4] === '١١ بطاقة',
  'ar: zero/one/two/few/many with Arabic-Indic digits: ' + ar.join(' · '),
);
A.setDigits('ar-EG', 'latn');
ok(A.t('x.n', { n: 3 }) === '3 بطاقات' && A.fmt.number(1234) === '1,234', 'ar: Latin digits on request');
ok(A.t('x.n', { n: 5 }, 'ja') === '5枚のカード', 'ja: one form');
ok(new Intl.PluralRules('fr').select(0) === 'one' && new Intl.PluralRules('fr').select(1.5) === 'one', 'fr: 0 and 1.5 are "one" (CLDR)');

console.log('drafts, sensitive keys, missing keys, pseudo-locales');
w = boot({ languages: ['el'] });
w.NOEMA_I18N.en.m['x.d'] = 'Draft me';
w.NOEMA_I18N.en.m['x.s'] = 'Terms';
w.NOEMA_I18N.en.s = ['x.s'];
w.NOEMA_I18N.el = { m: {}, d: { 'x.d': 'Πρόχειρο', 'x.s': 'Όροι' } };
const D = w.NoemaI18n;
ok(D.t('x.d') === 'Πρόχειρο', 'a draft shows in a locale that is on');
ok(D.t('x.s') === 'Terms', 'a sensitive key never shows a draft (English instead)');
w.NOEMA_CONFIG.i18nDrafts = false;
D.setDigits('el', 'latn');
ok(D.t('x.d') === 'Draft me', 'config.i18nDrafts = false: only reviewed translations');
ok(
  D.t('nope.missing') === 'missing' && w.warned.some(x => /missing key: nope\.missing/.test(x)),
  'a missing key is logged once and never crashes',
);
w = boot({ config: { pseudoLocales: true }, languages: ['en-XA'], cats: ['en-XA'] });
const X = w.NoemaI18n.t('sh.nMessages', { n: 3 });
ok(
  w.NoemaI18n.locale === 'en-XA' && /^\[.*3.*·+\]$/.test(X) && /[ɱéš]/.test(X),
  'en-XA: accented, longer, bracketed — and still formatted: ' + X,
);
w = boot({ config: { pseudoLocales: true }, languages: ['ar-XB'], cats: ['ar-XB'] });
ok(w.NoemaI18n.dir === 'rtl' && /^‮/.test(w.NoemaI18n.t('sh.nMessages', { n: 3 })), 'ar-XB: right-to-left');

console.log('formatting helpers');
w = boot({ languages: ['el'] });
const F = w.NoemaI18n.fmt;
ok(F.list(['α', 'β', 'γ']) === 'α, β και γ', 'list in el: ' + F.list(['α', 'β', 'γ']));
ok(['ω', 'α', 'Ά'].sort(F.compare).join('') === 'αΆω', 'collation in el: ' + ['ω', 'α', 'Ά'].sort(F.compare).join(''));
ok(F.upper('άλμα') === 'ΆΛΜΑ' || F.upper('άλμα') === 'ΑΛΜΑ', 'locale-aware upper case');
ok(/πριν από 3 ημέρες|πριν 3 ημέρες/.test(F.ago(Date.now() - 3 * 86400e3)), 'relative time: ' + F.ago(Date.now() - 3 * 86400e3));
{
  let r;
  try {
    r = [F.date(undefined), F.date('not a date'), F.time(NaN), F.date(0)];
  } catch (e) {
    r = e.message;
  }
  ok(
    Array.isArray(r) && r[0] === '' && r[1] === '' && r[2] === '' && /1970/.test(r[3]),
    'a missing or broken time stamp formats as "" (no RangeError): ' + JSON.stringify(r),
  );
}
{
  const big = [...Array(3000)].map((_, i) => 'θέμα ' + ((i * 7919) % 3001)),
    t0 = Date.now();
  big.sort(F.compare);
  ok(
    big[0] === 'θέμα 0' && big[1] === 'θέμα 1' && big[2] === 'θέμα 2' && Date.now() - t0 < 1500,
    `a sort with fmt.compare is fast (${Date.now() - t0} ms for 3000) and numeric`,
  );
}

console.log('catalog checks');
const chk = cp.spawnSync('node', [path.join(ROOT, 'tools/i18n/check.js'), '--json'], { encoding: 'utf8' });
const res = JSON.parse(chk.stdout);
ok(
  !res.errors.length,
  `tools/i18n/check.js: ${res.errors.length} error(s)${res.errors.length ? ' — ' + res.errors.slice(0, 5).join(' | ') : ''}`,
);
{
  // every key the code asks for by its literal name exists in English (else the learner reads the key's last word, e.g. “noteAiBadge”)
  const EN = boot().NOEMA_I18N.en.m,
    bad = [],
    // the Roadmaps and Claude area (it was engine/app/roadmaps.js) and its Claude port; the open subject's page, its engine,
    // the activities and the account pages, the cloud, the tutor and the study area's frame (P4: they call t()/tE() with literal keys)
    AREAS = [
      'src/composition/roadmaps-area.ts',
      'src/composition/claude-ui.ts',
      'src/composition/subject-engine.ts',
      'src/composition/subject-page.ts',
      'src/composition/activities.ts',
      'src/composition/account-root.ts',
      'src/composition/cloud.ts',
      'src/composition/tutor.ts',
      'src/composition/tutor-page.ts',
      'src/composition/study-area.ts',
    ];
  // the language course's runtime and its legacy adapter (formerly engine/lang/*.js, P2: src/adapters/lang-legacy)
  const files = fs
    .readdirSync(path.join(ROOT, 'src', 'adapters', 'lang-legacy'))
    .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map(f => `src/adapters/lang-legacy/${f}`)
    // the machine translation, the 文A bridge and the viewer are typed src code now (TD-13 C); so is the Roadmap builder (TD-13)
    // the library, sharing and Explore, and the study area's frame are typed src code now (TD-13 A/B)
    // … and the language courses' runtime (lcX / lcU …: src/features/languages/domain, formerly engine/langcore.js)
    // … and the tutor (with the conversation store), the i18n runtime, the learner's AI, the pack builder, the reactions, the picture library, the cloud, the subject's files, the pack generator, the open subject's page, the account pages, the activities and the study area (P4)
    .concat(
      ...['translation', 'bridges', 'viewer', 'lesson-updates', 'roadmaps', 'library', 'community', 'languages', 'tutor', 'i18n', 'ai', 'pack-builder', 'shell', 'images', 'cloud', 'source-files', 'packgen', 'sync', 'subject', 'account', 'activities', 'study'].map(d =>
        fs
          .readdirSync(path.join(ROOT, 'src', 'features', d), { recursive: true })
          .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
          .map(f => `src/features/${d}/${f}`),
      ),
    )
    .concat(AREAS);
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const m of src.matchAll(
      /\b(?:t|tr|trx|tE|T|LT|LE|rt|lcX|lcU|lcEn|lcXP|lcUP|lcT)\(\s*'([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_-]+)+)'(?=\s*[,)])/g,
    ))
      if (EN[m[1]] == null) bad.push(`${f}: ${m[1]}`);
    if (f.startsWith('engine/app/') || AREAS.includes(f) || /^src\/features\/(library|community)\/ui\//.test(f))
      for (const m of src.matchAll(/\b(?:L|rich)\(\s*'([A-Za-z0-9_]+)'(?=\s*[,)])/g))
        if (EN['sh.' + m[1]] == null) bad.push(`${f}: sh.${m[1]}`);
  }
  ok(!bad.length, `every literal key in the code is in the English catalog${bad.length ? ' — missing: ' + bad.join(' | ') : ''}`);
}
// the register (phase-3 review S3-04): the app says du, tu, ты, εσύ; the lesson-planning screens and the Teaching page too
{
  const FORMAL = {
    de: /(?<!\p{L})(Sie|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres|Ihnen)(?!\p{L})/u,
    fr: /(?<!\p{L})(vous|votre|vos)(?!\p{L})|\p{L}+ez(?!\p{L})/iu,
    el: /(?<!\p{L})(σας|εσείς)(?!\p{L})|\p{L}+(ετε|άτε|ήστε|άστε|ίστε|έστε|ξτε|ψτε)(?!\p{L})/iu,
    ru: /(?<!\p{L})(вы|вас|вам|вами|ваш\p{L}*)(?!\p{L})|\p{L}+(ите|йте|ьте)(?!\p{L})/iu,
  };
  const formal = [];
  for (const comp of ['inst-plan', 'inst-teach'])
    for (const [lang, re] of Object.entries(FORMAL)) {
      const f = path.join(ROOT, 'i18n', comp, 'drafts', lang + '.arb');
      if (!fs.existsSync(f)) continue;
      for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8'))))
        if (!k.startsWith('@') && typeof v === 'string' && re.test(v)) formal.push(`${comp}/${lang} ${k}: ${v}`);
    }
  ok(!formal.length, `the lesson-planning words address the person informally${formal.length ? ' — formal: ' + formal.join(' | ') : ''}`);
}
// the register (S3-04): the app speaks to the person informally (du, tu, ты, εσύ); these components are checked
{
  const REGISTER_CHECKED = ['inst-pedagogy', 'inst-tdev', 'inst-school', 'inst-enrol', 'inst-library', 'inst-sso', 'inst-comm', 'inst-calendar', 'inst-exam', 'inst-diagnosis', 'inst-lti', 'inst-lrs', 'inst-programme', 'inst-wellbeing', 'inst-course', 'inst-cred', 'inst-lms', 'inst-prog', 'inst-qa', 'inst-grad', 'inst-credentials', 'inst-quality'];
  const FORMAL = {
    de: /(?<!\p{L})(Sie|Ihr|Ihre[mnrs]?|Ihnen)(?!\p{L})/u,
    fr: /(?<!\p{L})(vous|votre|vos)(?!\p{L})/iu,
    el: /(?<!\p{L})(σας|εσείς)(?!\p{L})/iu,
    ru: /(?<!\p{L})(вы|вас|вам|вами|ваш\p{L}*)(?!\p{L})/iu,
  };
  const formal = [];
  for (const c of REGISTER_CHECKED)
    for (const [lang, re] of Object.entries(FORMAL)) {
      const f = path.join(ROOT, 'i18n', c, 'drafts', lang + '.arb');
      if (!fs.existsSync(f)) continue;
      for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8'))))
        if (!k.startsWith('@') && typeof v === 'string' && re.test(v)) formal.push(`${c}/${lang} ${k}: ${v}`);
    }
  ok(!formal.length, `the informal register in ${REGISTER_CHECKED.join(', ')}${formal.length ? ' — formal: ' + formal.join(' | ') : ''}`);
}
// one word per concept in the Teaching screens (phase-3 review S3R3-10): a lesson plan is el «σχέδιο» (round 4 R4-08: never
// «πλάνο»); its draft is el «προσχέδιο»; its outcomes are el «(μαθησιακά) αποτελέσματα», ru «результаты (обучения)»; its
// phases are ru «этапы»; the words below drift
{
  const DRIFT = {
    el: [/(?<!\p{L})(πρόχειρ|προχείρ)\p{L}*/iu, /(?<!\p{L})μαθησιακ\p{L}* στόχ\p{L}*/iu, /(?<!\p{L})πλάν\p{L}*/iu],
    ru: [/(?<!\p{L})фаз\p{L}*/iu, /(?<!\p{L})цел\p{L}* обучения/iu],
  };
  const drift = [];
  for (const c of ['inst-plan', 'inst-teach', 'inst-pedagogy', 'inst-tdev'])
    for (const [lang, res] of Object.entries(DRIFT)) {
      const f = path.join(ROOT, 'i18n', c, 'drafts', lang + '.arb');
      if (!fs.existsSync(f)) continue;
      for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8'))))
        if (!k.startsWith('@') && typeof v === 'string' && res.some(re => re.test(v))) drift.push(`${c}/${lang} ${k}: ${v}`);
    }
  ok(!drift.length, `one word per concept in the Teaching screens (plan, draft, outcome, phase)${drift.length ? ' — drifts: ' + drift.join(' | ') : ''}`);
}
const icu = require(path.join(ROOT, 'tools/i18n/check.js'));
ok(
  icu.apostropheHazard("l'{x}") && !icu.apostropheHazard('l’{x}') && !icu.apostropheHazard("it''s {x}"),
  "the apostrophe check catches l'{x}",
);

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
