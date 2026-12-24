/* ---------- grammar (§6.7, D10) — P2: the page of a function (#/fn), its cards, the typology and the grammar exercises are
   src/adapters/lang-legacy/grammar.ts and exercises.ts (lang-gram.ts, lang-ex.ts). What stays here, the old files still call it:
   the status of a point (80_poly), foreign runs in a text (wordsIn: 46_notes, 80_poly, 85_prod, 98_speech; rt), the widgets other
   files register (WIDGETS: 75_vocab2, 80_poly, 85_prod, 90_script, 98_speech; exItem: 90_script, rt) and exBuild (85_prod). ---------- */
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
/* ---------- building a sentence from tiles (§6.7): 85_prod.js's translate (until its port; the item itself is noema-lang-ex) ---------- */
function exBuild(it, done) {
  const X = LX(it.lang), box = h('div', { class: 'lx-ex lx-exbuild', 'data-kind': it.kind });
  if (it.kind === 'transform') box.append(h('div', { class: 'lx-q' }, it.change), h('div', { class: 'lx-prompt' }, word(it.lang, it.source, { sub: false })), h('div', { class: 'tiny' }, it.sourceGloss));
  else box.append(h('div', { class: 'lx-q' }, LT('lang.gram.buildIn', { lang: info(it.lang).name })), h('div', { class: 'lx-prompt lx-meaning' }, it.gloss));
  noteNew(it.lang, it.unknown);
  if ((it.unknown || []).length) box.append(h('div', { class: 'tiny lx-newwords' }, '🆕 ', ...it.unknown.flatMap((l, i) => [i ? ' · ' : '', h('button', { class: 'btn ghost small', onclick: () => wordPopup(it.lang, l) }, X.lex[l].lemma), ' = ' + gloss(it.lang, l)])));
  const built = [], slot = h('div', { class: 'lx-slot', lang: it.lang, dir: X.language.dir }), pool = h('div', { class: 'lx-tiles', lang: it.lang, dir: X.language.dir });
  const join = () => N.joinTokens(built.map(b => ({ t: b.t })), it.join || X.language.tokenJoin);   // it.join: pieces of one word (P5 morph_build)
  const draw = () => { slot.textContent = built.length ? join() + (built.length === it.size ? it.punct : '') : '…'; };
  let over = false;
  const check = () => {
    over = true; const ok = N.checkBuilt(UI.C, it.lang, it, built.map(b => b.t));
    slot.classList.add(ok ? 'right' : 'wrong'); [...pool.children].forEach(b => b.disabled = true);
    box.append(h('div', { class: 'lx-fb ' + (ok ? 'ok' : 'bad') }, ok ? '✅ ' : '❌ ', word(it.lang, it.answers[0], { sub: false }), h('div', { class: 'tiny' }, it.gloss))); done(ok);
  };
  it.tiles.forEach((t, i) => pool.append(h('button', { class: 'lx-tile1', 'data-i': i, onclick: e => { if (over || e.currentTarget.disabled) return; built.push({ t, i }); e.currentTarget.disabled = true; draw(); if (built.length === it.size) check(); } }, t)));
  const undo = h('button', { class: 'btn small ghost', onclick: () => { if (over || !built.length) return; const b = built.pop(); pool.children[b.i].disabled = false; draw(); } }, '⌫');
  const giveUp = h('button', { class: 'btn small ghost', onclick: () => { if (!over) { over = true; slot.classList.add('wrong'); box.append(h('div', { class: 'lx-fb bad' }, '❌ ', word(it.lang, it.answers[0], { sub: false }))); done(false); } } }, LT('lang.ex.showMe'));
  draw(); box.append(slot, pool, h('div', { class: 'row' }, undo, giveUp));
  return box;
}
/** The widgets other files register for their item types, until their ports: WIDGETS[it.type] = (it, done) => element. The
    langcore items (choose, build, the grammar widgets) are noema-lang-ex; exItem draws only the registered ones (90_script.js,
    exercises.ts's legacy task). */
const WIDGETS = {};
const exItem = (it, done) => { if (!WIDGETS[it.type]) throw new Error('no widget for the item type ' + it.type); return WIDGETS[it.type](it, done); };
