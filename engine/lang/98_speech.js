/* ---------- P9 — Listening and speaking: what stays of 98_speech.js (docs/LANGUAGES.md §3.9, §6.8, §7.5, §8) ----------
   The speech services are a port now (src/ports/speech.ts, the browser's own in src/adapters/browser/speech.ts: no server, no key),
   and the 🎧 lane, the speech exercises, ⚙️ › 🎧, the reader's ▶ and every 🔊 are Lit screens (src/ui/screens/languages/
   lang-listen.ts, lang-speech-ex.ts over src/adapters/lang-legacy/speech.ts, P2 of the redesign). What stays here is what the
   older files still need by name, each a thin door to those screens: the texts' data-say (word, sentenceView, wordsIn), the
   auto-play of a new word (exIntro), the speech WIDGETS (exItem), the 🎧 row of the home, the settings' and the reader's parts,
   and the session's step (50_session). It goes when those files have their ports. */
const speechPort = () => window.NoemaShell.area5.now().langPorts().speech;
/** A Lit screen of the course, made at once (its port set); `done` (when given) hears its lang-ex-done {ok}. */
function speechEl(tag, props, done) {
  const el = document.createElement(tag);
  Object.assign(el, { port: speechPort(), ...props });
  if (done) el.addEventListener('lang-ex-done', e => done(!!e.detail?.ok), { once: true });
  return el;
}

/* ---------- 🔊 everywhere: the texts get data-say (the stored text, not the faded display); noema-lang-speakers adds the buttons ---------- */
{
  const w0 = word; word = (code, text, o = {}) => { const e = w0(code, text, o); if (e && text != null && e.dataset) { e.dataset.say = N.nfc(String(text)); e.dataset.sayl = code; } return e; };
  const s0 = sentenceView; sentenceView = (c, s, unknown = []) => { const e = s0(c, s, unknown); if (e?.dataset && s?.text) { e.dataset.say = s.text; e.dataset.sayl = c; } return e; };
  const i0 = wordsIn; wordsIn = (c, s) => { const out = i0(c, s); for (const x of out) if (x && x.dataset) x.dataset.inline = '1'; return out; };   // runs inside prose: no button (but examples are spoken)
}
/** The 🔊 of the page (one element for the whole page: it decorates what is drawn, speaks on a click, r replays). */
let speakers = null;
window.NoemaShell?.area5.load().then(() => {
  if (speakers?.isConnected) return;
  speakers = speechEl('noema-lang-speakers', {});
  document.body.append(speakers);
}).catch(e => NoemaCore.errors.report(e, { where: 'lang.speech.speakers', severity: 'warning' }));
const decorate = root => speakers?.decorate(root);

/* ---------- the speech exercises (§6.8): noema-lang-speech-ex records the answer itself, then says lang-ex-done ---------- */
for (const type of ['listen_pick', 'listen_tone', 'dictation', 'listen_meaning', 'shadowing', 'speak'])
  WIDGETS[type] = (it, done) => speechEl('noema-lang-speech-ex', { item: it }, done);

/* ---------- auto-play of a new word (setting) ---------- */
{
  const i0 = exIntro;
  exIntro = (c, lid, done) => { const box = i0(c, lid, done); speechPort().introduced(c, lid, box); return box; };
}

/* ---------- 🎧 on the home, ⚙️ › 🎧, the reader's ▶ the whole text ---------- */
function speechLanes() {
  return h('div', { class: 'lx-speechlanes' }, h('h2', { class: 'lx-h2' }, '🎧 ' + LT('lang.listen.listening') + ' · 🗣️ ' + LT('lang.listen.speaking')),
    h('div', { class: 'lx-lanes' }, ...activeLangs().map(c => h('div', { class: 'lx-lanerow', 'data-lang': c },
      h('span', { class: 'lx-flag' }, info(c).flag), h('b', {}, info(c).label),
      h('button', { class: 'btn small lx-tolisten', 'data-icon': 'mic', onclick: () => go('#/listen/' + c) }, '🎧 ' + LT('lang.view.listen'))))));
}
/** The session's step (§7.5 step 6): up to two items, in today's languages that have a voice. */
const sessionSpeechItems = plan => speechPort().sessionItems(plan.day).map(it => ({ kind: 'item', it, lang: it.lang }));
{
  const home = VIEWS.home;
  VIEWS.home = (v, r) => { home(v, r); if (UI.scope) return; const after = v.querySelector('.lx-prodlanes'), lanes = speechLanes(); if (after) after.after(lanes); else { const map = v.querySelector('.lx-maphead') || [...v.querySelectorAll('h2')].find(x => /The map/.test(x.textContent)); map ? map.before(lanes) : v.append(lanes); } };   // i18n-ignore (found by its class)
  const settings = VIEWS.settings;
  VIEWS.settings = (v, r) => {
    settings(v, r);
    const tail = [...v.children].reverse().find(x => x.tagName === 'P');
    const s = [h('h3', { class: 'lx-h3' }, '🎧 ' + LT('lang.view.listen')), speechEl('noema-lang-speech-settings', {})];
    tail ? tail.before(...s) : v.append(...s);
  };
  const read = VIEWS.read;
  VIEWS.read = (v, r) => { read(v, r); if (!r.arg2) return; const c = UI.C.lang[r.arg] ? r.arg : UI.lang, reader = v.querySelector('.lx-reader'); if (reader) reader.before(speechEl('noema-lang-read-aloud', { code: c })); };
}
Object.assign(window.NoemaLangUI || {}, { speech: {
  say: (c, text, { slow = false } = {}) => speechPort().say(c, text, slow),
  loadVoices: () => speechPort().ready(),
  speechCaps: () => speechPort().caps(),
  sessionSpeechItems, decorate,
} });
