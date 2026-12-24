/* ---------- P9 — Listening and speaking: what stays of 98_speech.js (docs/LANGUAGES.md §3.9, §6.8, §7.5, §8) ----------
   The speech services are a port (src/ports/speech.ts, ADR 058); the 🎧 lane, the speech exercises (and their widgets for
   exItem), the session's step, ⚙️ › 🎧 and every 🔊 (noema-lang-speakers, mounted by src/composition/lang-activities-root.ts)
   are Lit screens over src/adapters/lang-legacy/speech.ts. What stays here is what the older files' own functions need:
   the texts' data-say (00_base.js word and sentenceView, 45_grammar.js wordsIn) and the 🎧 row of the home (10_shell.js).
   It goes with those files. */

/* ---------- 🔊 everywhere: the texts get data-say (the stored text, not the faded display); noema-lang-speakers adds the buttons ---------- */
{
  const w0 = word; word = (code, text, o = {}) => { const e = w0(code, text, o); if (e && text != null && e.dataset) { e.dataset.say = N.nfc(String(text)); e.dataset.sayl = code; } return e; };
  const s0 = sentenceView; sentenceView = (c, s, unknown = []) => { const e = s0(c, s, unknown); if (e?.dataset && s?.text) { e.dataset.say = s.text; e.dataset.sayl = c; } return e; };
  const i0 = wordsIn; wordsIn = (c, s) => { const out = i0(c, s); for (const x of out) if (x && x.dataset) x.dataset.inline = '1'; return out; };   // runs inside prose: no button (but examples are spoken)
}

/* ---------- 🎧 on the home ---------- */
function speechLanes() {
  return h('div', { class: 'lx-speechlanes' }, h('h2', { class: 'lx-h2' }, '🎧 ' + LT('lang.listen.listening') + ' · 🗣️ ' + LT('lang.listen.speaking')),
    h('div', { class: 'lx-lanes' }, ...activeLangs().map(c => h('div', { class: 'lx-lanerow', 'data-lang': c },
      h('span', { class: 'lx-flag' }, info(c).flag), h('b', {}, info(c).label),
      h('button', { class: 'btn small lx-tolisten', 'data-icon': 'mic', onclick: () => go('#/listen/' + c) }, '🎧 ' + LT('lang.view.listen'))))));
}
{
  const home = VIEWS.home;
  VIEWS.home = (v, r) => { home(v, r); if (UI.scope) return; const after = v.querySelector('.lx-prodlanes'), lanes = speechLanes(); if (after) after.after(lanes); else { const map = v.querySelector('.lx-maphead') || [...v.querySelectorAll('h2')].find(x => /The map/.test(x.textContent)); map ? map.before(lanes) : v.append(lanes); } };   // i18n-ignore (found by its class)
}
