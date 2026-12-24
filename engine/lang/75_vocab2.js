/* ---------- P5v — vocabulary depth (docs/LANGUAGES.md §6.2 “Deepening”): the pages 🏋️ practise this word (#/deep/<lang>/<lexeme>) and
   🏋️ deepen (#/deepen/<node>/<lang>) and the item widgets are Lit (src/ui/screens/languages/lang-deep.ts; their models in
   src/adapters/lang-legacy/words-deep.ts). Kept here, until the ports of their callers: the labels of the kinds and the session's items
   (50_session.js), the count on the node and lesson pages (55_lesson.js), the wait for the word profiles (13_aspects.js), and the
   item widgets of the session runner (45_grammar.js exItem → WIDGETS[it.type]). ---------- */
const DEEP_SIGN = { root_family: '🌳', compound_split: '🧱', sense_split: '🔀', collocation: '🤝', confusables: '👯', intensity_scale: '📶', register_pick: '🎭', nuance_pick: '🔍', connotation: '💭',
  idiom_meaning: '🗝️', example_cloze: '✏️', sense_pick: '🧭', etymology_link: '🏺' };
const DEEP_LABEL = new Proxy({}, { get: (o, k) => typeof k === 'string' && DEEP_SIGN[k] ? DEEP_SIGN[k] + ' ' + LT('lang.deep.kind.' + k) : undefined });   // lang.deep.kind.<kind>
const MET_DEEP = ['seen', 'learning', 'known_r', 'known_p', 'mastered'];
/** The word profiles arrive after the course opens: wait for them (a few seconds at most), then draw. */
function whenProfiles(c, draw, v) {
  const ready = () => UI.profiles || Object.values(LX(c).lex).some(x => x.profile);
  if (ready()) return draw();
  v.append(h('p', { class: 'lx-note lx-wait' }, '⏳ ' + LT('lang.deep.loading')));
  const hash = location.hash; let n = 0;
  const t = setInterval(() => { if (location.hash !== hash) return clearInterval(t); if (ready() || ++n > 50) { clearInterval(t); render(); } }, 200);
}
const hasDepthData = x => !!(x.profile || x.root || x.compound || (x.contrasts || []).length);
/** 🏋️ deepen on a node or lesson page: when the learner has met some of its words in this language. */
function deepenCount(nid, c) {
  const k = N.known(UI.C, UI.L, c);
  return (LX(c).byNode[nid] || []).filter(id => MET_DEEP.includes(k.state[id]) && hasDepthData(LX(c).lex[id])).length;
}
/** The session's deepening items: noema-lang-deep-item (lang-deep.ts) answers through the runner's done (a sorting item: each word's own result). */
for (const t of ['vpick', 'vsort', 'vorder', 'vsteps']) WIDGETS[t] = (it, done) => wordsEl('noema-lang-deep-item', { code: it.lang, item: it, done: (ok, perLex) => { if (perLex) it.perLex = perLex; done(ok); } });
/** The daily session (§7.5): 1–3 deepening items for words already known, at the end (not in “learn / review this node”). */
function sessionDeep(plan, only) {
  if (only) return [];
  const minutes = UI.L.settings.minutes || 20, n = minutes >= 20 ? 3 : minutes >= 10 ? 2 : 1;
  return N.deepenPlan(UI.C, UI.L, { day: today(), languages: activeLangs(), n }).map(d => ({ kind: 'deep', lang: d.lang, lex: d.lex, it: d.item }));
}
