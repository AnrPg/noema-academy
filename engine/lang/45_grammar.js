/* ---------- grammar (§6.7, D10) — P2: the page of a function (#/fn), its cards and the typology are src/adapters/lang-legacy/grammar.ts
   and src/ui/screens/languages/lang-gram.ts. What stays here, the old files still call it: the status of a point (80_poly),
   foreign runs in a text (wordsIn: 30_vocab, 46_notes, 75_vocab2, 80_poly, 85_prod, 90_script, 95_claude, 98_speech), the
   grammar exercises' widgets (exItem, WIDGETS, exBuild: the runners of 75_vocab2, 80_poly, 85_prod, 90_script) ---------- */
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
/** #/fn/<id>/<lang> is lang-gram.ts (an unknown function: the home). What 85_prod.js and 95_claude.js add under the page (their
    wraps of VIEWS.fn) is drawn by them into a box the page shows below its cards (grammar.ts fnPage.foreign), until their port. */
VIEWS.fn = (v, r) => { if (!UI.C.functions[r.arg]) VIEWS.home(v); };

/* ---------- exercises from langcore.exercises (§6.7): choose one, build a sentence ---------- */
function exChoose(it, done) {
  const box = h('div', { class: 'lx-ex lx-exchoose', 'data-kind': it.kind });
  noteNew(it.lang, it.unknown);
  const prompt = it.kind === 'quiz' ? h('div', { class: 'lx-prompt lx-quizq' }, wordsIn(it.lang, it.prompt))
    : it.sentence ? h('div', { class: 'lx-prompt' }, sentenceView(it.lang, LX(it.lang).sentenceById[it.sentence], it.unknown))
    : h('div', { class: 'lx-prompt' }, word(it.lang, it.prompt, { lex: it.lex ? LX(it.lang).lex[it.lex] : null }));
  const opt = o => ['gender', 'word', 'meaning', 'quiz'].includes(it.kind) ? wordsIn(it.lang, o) : word(it.lang, o, { sub: false });
  const opts = it.options.map(o => ({ label: opt(o), ok: o === it.answer }));
  box.append(it.ask ? h('div', { class: 'lx-q' }, it.ask) : null, prompt,
    options(opts, (o, b, wrap) => { b.classList.add(o.ok ? 'right' : 'wrong'); if (!o.ok) markOpts(wrap, i => opts[i].ok);
      box.append(h('div', { class: 'lx-fb ' + (o.ok ? 'ok' : 'bad') }, o.ok ? '✅ ' : '❌ ', wordsIn(it.lang, it.why || it.answer))); done(!!o.ok); }));
  return box;
}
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
/** Widgets for item types added by later phases: WIDGETS[it.type] = (it, done) => element. */
const WIDGETS = {};
const exItem = (it, done) => WIDGETS[it.type] ? WIDGETS[it.type](it, done) : it.type === 'build' ? exBuild(it, done) : exChoose(it, done);
