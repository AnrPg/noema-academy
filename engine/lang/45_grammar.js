/* ---------- grammar (§6.7, D10) — P2: the page of a function (#/fn), its cards, the typology and the grammar exercises are
   src/adapters/lang-legacy/grammar.ts and exercises.ts (lang-gram.ts, lang-ex.ts). What stays here, the old files still call it:
   the status of a point (rt), foreign runs in a text (wordsIn: 98_speech; rt), the widgets other files register (WIDGETS:
   75_vocab2; rt) and exItem (rt). ---------- */
const STATUS_LABEL = new Proxy({}, { get: (o, s) => s === 'realized' ? '' : s === 'periphrastic' ? '≈ ' + LT('lang.gram.periphrastic') : s === 'absent' ? '— ' + LT('lang.gram.absent') : undefined });

/** Mixed text: runs of Arabic, Hebrew or Chinese script get their own span (font, direction), the rest stays as it is. */
function wordsIn(c, s) {
  s = String(s ?? '');
  const re = /([֐-׿יִ-ﭏ]+(?:[\s֐-׿יִ-ﭏ]*[֐-׿יִ-ﭏ])?|[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]+(?:[\s؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]*[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿])?|[㐀-鿿豈-﫿　-〿＀-￯]+)/g;
  const out = []; let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const run = m[0], code = /[֐-׿יִ-ﭏ]/.test(run) ? 'he' : /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/.test(run) ? 'ar' : 'zh';
    out.push(UI.C.lang[code] ? word(code, run, { sub: false }) : h('span', { lang: code, dir: code === 'zh' ? 'ltr' : 'rtl' }, run));
    last = m.index + run.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
/** The widgets other files register for their item types, until their ports: WIDGETS[it.type] = (it, done) => element. The
    langcore items (choose, build, the grammar widgets) are noema-lang-ex; exItem draws only the registered ones (90_script.js,
    exercises.ts's legacy task). */
const WIDGETS = {};
const exItem = (it, done) => { if (!WIDGETS[it.type]) throw new Error('no widget for the item type ' + it.type); return WIDGETS[it.type](it, done); };
