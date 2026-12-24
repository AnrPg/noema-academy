/* ---------- ⚙️ settings, ⏱️ name them all and the peculiarities are Lit screens (src/ui/screens/languages/lang-vocab.ts,
   lang-peculiar.ts; their models in src/adapters/lang-legacy/words-vocab.ts). Kept here for the course's home and the frame
   (10_shell.js, 99z_frame.js), until their port: the two questions on the home and the chooser of languages in a sheet. ---------- */
/** D19: asked once in a language course while the native language is not known (until then: no comparisons, general texts only). */
function nativeAsk() {
  if (nativeL() || UI.prefs.nativeAsked || !UI.C.data.world) return null;
  const box = h('div', { class: 'lx-card lx-native-ask', 'data-ask': 'native' }, h('b', {}, '🧭 ' + LT('lang.native.ask')), h('p', { class: 'tiny' }, LT('lang.native.askWhy')),
    wordsEl('noema-lang-native', { beforePick: () => { UI.prefs.nativeAsked = true; save(); } }),   // src/ui/screens/languages/lang-vocab.ts
    h('button', { class: 'btn ghost small lx-nativelater', onclick: () => { UI.prefs.nativeAsked = true; save(); box.remove(); } }, LT('lang.native.later')));
  return box;
}
/** D21: “Which languages do you want to study?” (loader.js studyChooser: every language the app offers, one, several or all). On the
    home until the learner answers (until then the course teaches what it taught before); none: the learner chose languages this
    course does not have — it asks for its own and shows nothing else. */
function studyAsk(none = false) {
  if (!none && (studyAnswer() || offeredLangs().length < 2)) return null;
  const box = h('div', { class: 'lx-card lx-study-ask', 'data-ask': 'study' });
  screenPart(box, 'study-chooser', 'lx-studypart', { course: UI.id, none, onDone: () => restudy() });
  return box;
}
/** The same question at any time (⚙️ Settings, the frame's ⋮): in a sheet inside the frame, else over the page. */
function studySheet() {
  if (FR.on && window.NoemaShell?.sheet) return NoemaShell.sheet(LT('lang.study.menu'), (body, close) => screenPart(body, 'study-chooser', 'lx-studypart', { course: UI.id, onDone: () => { close(); restudy(); } }));
  document.querySelector('.lx-pop')?.remove();
  const box = h('div', { class: 'lx-popbox' }, h('div', { class: 'row' }, h('b', {}, LT('lang.study.menu')), h('button', { class: 'btn ghost small', 'aria-label': LT('lang.study.close'), onclick: () => pop.remove() }, '✕')));
  const pop = h('div', { class: 'lx-pop', role: 'dialog', onclick: e => { if (e.target === pop) pop.remove(); } }, box);
  screenPart(box, 'study-chooser', 'lx-studypart', { course: UI.id, onDone: () => { pop.remove(); restudy(); } });
  document.body.append(pop);
}
