/* ---------- P7 — production and reading (docs/LANGUAGES.md §6.5, §8 Tutor): what the older views of other files still call ----------
   The ✍️ writing and 📖 reading lanes, their runs, the exercises of their items and the 🎓 tutor's drawer are Lit
   (src/ui/screens/languages/lang-prod.ts, lang-polyex.ts; their models in src/adapters/lang-legacy/polyprod.ts,
   polyprod-ex.ts; every AI call through NoemaCore.languages.claude, the learner's own key on this device). What stays here,
   until the home (10_shell.js) and the frame (99z_frame.js) are ported: a run in place of the page (98_speech.js), the
   tutor's name, face, drawer and row for the frame and the older pages, the ✍️ 📖 🎓 lanes on the home. */
/** An AI can answer now (the learner's key on this device): 99z_frame.js's “Ask”. */
const aiVendor = () => !!polyPort()?.aiReady();

/** A run of production items in place of the page (98_speech.js's listening sets; the tests). */
function runProd(items, { title, back = '#/', lang }) {
  const m = $('.lx-main'), v = m.querySelector(':scope > .lx-view') || m.appendChild(h('div', { class: 'view lx-view' }));
  const el = polyEl('noema-lang-prodrun', { model: { title, back, lang: lang || '', items } });
  v.className = 'view lx-view'; v.replaceChildren(el); el.drawNow?.();
}

/* ---------- 🎓 the tutor in a language (§8) ---------- */
/** The tutor is the learner's character (main: NoemaThemes.current() everywhere): its name and face (99z_frame.js's “Ask”). */
function tutorNameNow() { return polyPort()?.tutorName() || ''; }
function tutorFaceNow() { return polyPort()?.tutorFace() || null; }
/** Opens the tutor's drawer (src/ui/screens/languages/lang-prod.ts NoemaLangTutor, one on the page). */
function openLangTutor(ctx) {
  const P = polyPort(); if (!P) return;
  let el = document.querySelector('noema-lang-tutor');
  if (!el) { el = document.createElement('noema-lang-tutor'); document.body.append(el); }
  Object.assign(el, { port: P, course: coursePort() });
  P.openTutor(ctx || {});
}
function closeLangTutor() { polyPort()?.closeTutor(); }
function sendTutor(text) { return polyPort()?.sendTutor(text); }
const INTENT_SIGN = { explain: '📘', compare: '⇄', quiz: '❓', chat: '💬' };
const INTENT_LABEL = new Proxy({}, { get: (o, x) => typeof x === 'string' && INTENT_SIGN[x] ? INTENT_SIGN[x] + ' ' + LT('lang.tutor.intent.' + x) : undefined });   // lang.tutor.intent.<intent>

/* ---------- the ✍️ 📖 🎓 lanes on the home (10_shell.js VIEWS.home, until its port; 98_speech.js, 99_qa.js and 99z_frame.js
   arrange the home around .lx-prodlanes) ---------- */
function prodLanes() {
  return h('div', { class: 'lx-prodlanes' }, h('h2', { class: 'lx-h2' }, '✍️ ' + LT('lang.view.write') + ' · 📖 ' + LT('lang.view.read')),
    h('div', { class: 'lx-lanes' }, ...activeLangs().map(c => h('div', { class: 'lx-lanerow', 'data-lang': c },
      h('span', { class: 'lx-flag' }, info(c).flag), h('b', {}, info(c).label),
      h('button', { class: 'btn small lx-towrite', 'data-icon': 'edit', onclick: () => go('#/write/' + c) }, '✍️ ' + LT('lang.view.write')),
      h('button', { class: 'btn small lx-toread', 'data-icon': 'book', onclick: () => go('#/read/' + c) }, '📖 ' + LT('lang.view.read')),
      h('button', { class: 'btn ghost small lx-totutor', 'data-icon': 'chat', onclick: () => openLangTutor({ lang: c, intent: 'chat' }) }, '🎓 ' + LT('lang.frame.tutor'))))));
}
{
  const home = VIEWS.home;
  VIEWS.home = (v, r) => { home(v, r); if (UI.scope) return; const map = v.querySelector('.lx-maphead') || [...v.querySelectorAll('h2')].find(x => /The map/.test(x.textContent)); const lanes = prodLanes(); map ? map.before(lanes) : v.append(lanes); };   // i18n-ignore (the map's head is found by its class)
}

/* ---------- the tutor's row (its intents for a page): the grammar, lesson and node pages hand them to the frame's ⋮ (grammar.ts
   tutorActs, lessons.ts, words-vocab.ts) ---------- */
const tutorRow = (ctx, intents) => h('div', { class: 'row lx-tutorrow' }, h('span', { class: 'tiny' }, '🎓 ' + LT('lang.tutor.rowLabel') + ' '),
  ...intents.map(x => h('button', { class: 'btn ghost small', 'data-intent': x, onclick: () => openLangTutor({ ...ctx, intent: x }) }, INTENT_LABEL[x])));
Object.assign(window.NoemaLangUI || {}, { prod: { runProd, openLangTutor, closeLangTutor, sendTutor } });
