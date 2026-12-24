/* ---------- exercises of the vocabulary lane (docs/LANGUAGES.md §6.2) — P2: recognize, picture, produce and the first meeting
   are noema-lang-ex (src/adapters/lang-legacy/exercises.ts, src/ui/screens/languages/lang-ex.ts). What stays here, the old
   files still call it: the option buttons (80_poly, 85_prod) and the first meeting, which 98_speech.js wraps (until its port). ---------- */
function options(list, onPick) {
  const wrap = h('div', { class: 'lx-opts' });
  list.forEach((o, i) => wrap.append(h('button', { class: 'lx-opt', 'data-k': i + 1, onclick: e => { if (wrap.dataset.done) return; wrap.dataset.done = 1; onPick(o, e.currentTarget, wrap); } }, h('span', { class: 'lx-k' }, i + 1), o.label)));
  return wrap;
}
function markOpts(wrap, isRight) { [...wrap.children].forEach((b, i) => { if (isRight(i)) b.classList.add('right'); }); }

/** The first meeting with a word: everything needed to recognize it, briefly. */
function exIntro(c, lid, done) {
  const X = LX(c), me = X.lex[lid], card = N.wordCard(UI.C, UI.L, c, lid);
  const e1 = card.examples[0];
  const box = h('div', { class: 'lx-ex lx-intro' },
    h('div', { class: 'lx-q' }, LT('lang.ex.newIn', { lang: info(c).flag + ' ' + info(c).label })),
    h('div', { class: 'lx-prompt' }, word(c, me.lemma, { lex: me })),
    h('div', { class: 'lx-meaning' }, me.senses?.[0] ? conceptPic(me.senses[0], 'lx-exemoji') : '', ' ', card.gloss),
    card.params?.length ? paramsBlock(c, card.params, { compact: true, max: 5 })   // R3: the word's main parameters
      : card.parts.length ? h('dl', { class: 'lx-parts' }, ...card.parts.slice(0, 4).flatMap(([k, val]) => [h('dt', {}, k), h('dd', {}, /[֐-ۿ一-鿿]/.test(val) ? word(c, val, { sub: false }) : val)])) : null,
    e1 ? h('div', { class: 'lx-ex1' }, word(c, e1.text, { sub: false }), h('div', { class: 'tiny' }, e1.tr)) : null,
    card.sections.find(s => s.key === 'pitfalls') ? h('div', { class: 'lx-warn tiny' }, '⚠️ ', card.sections.find(s => s.key === 'pitfalls').items[0]) : null,
    h('div', { class: 'row' }, h('button', { class: 'btn primary lx-next', onclick: () => done(true) }, LT('lang.ex.gotIt') + ' ' + arrowOn())));
  return box;
}
