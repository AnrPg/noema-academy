/* ---------- exercises of the vocabulary lane (docs/LANGUAGES.md §6.2) — P2: recognize, picture, produce and the first meeting
   are noema-lang-ex (src/adapters/lang-legacy/exercises.ts, src/ui/screens/languages/lang-ex.ts). What stays here, the old
   files still call it: the option buttons (80_poly, 85_prod). ---------- */
function options(list, onPick) {
  const wrap = h('div', { class: 'lx-opts' });
  list.forEach((o, i) => wrap.append(h('button', { class: 'lx-opt', 'data-k': i + 1, onclick: e => { if (wrap.dataset.done) return; wrap.dataset.done = 1; onPick(o, e.currentTarget, wrap); } }, h('span', { class: 'lx-k' }, i + 1), o.label)));
  return wrap;
}
function markOpts(wrap, isRight) { [...wrap.children].forEach((b, i) => { if (isRight(i)) b.classList.add('right'); }); }
