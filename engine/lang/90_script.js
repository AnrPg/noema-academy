/* ---------- P4 — Scripts and input: what stays of 90_script.js (docs/LANGUAGES.md §5.5, §6.1, §8) ----------
   The 🔤 lane, its drills, the glyph cards, the script exercises and the answer field in any script are Lit screens now
   (src/ui/screens/languages/lang-script.ts, lang-script-ex.ts, lang-typein.ts over src/adapters/lang-legacy/script.ts, P2 of the
   redesign). What stays here is what the older files still call by name, each a thin door to those screens:
   shownMarks / needTranslit (00_base, 20_cards), marksSettings (30_vocab), scriptInput (30_vocab), produceTyping (40_ex),
   scriptSessionSteps / scriptStep (10_shell, 50_session), scriptHomeButtons (10_shell's home) and the script WIDGETS (exItem).
   It goes when those files have their ports. */

/* ---------- vowel marks: full · fading · none, per language ---------- */
const markPref = c => UI.prefs.marks === false ? 'none' : ((UI.prefs.markLevel || {})[c] || 'full');
/** The text of a word as it should be shown: all its marks, fewer as the word becomes known ("fading"), or none. force = 'full' for drills about the marks. */
function shownMarks(c, text, lex, force) {
  const X = LX(c); if (!X?.language.vowelMarks || force === 'full' || text == null) return text;
  const pref = markPref(c);
  if (pref === 'full') return text;
  if (pref === 'none') return N.stripMarks(c, text);
  const lv = lex ? N.markLevel(UI.C, UI.L, c, lex.id || lex, pref) : N.textMarkLevel(UI.C, UI.L, c, text, pref);
  return N.fadeMarks(c, text, lv);
}
/** Until the letter stage is complete, Arabic and Hebrew words show their transliteration (§5.5). */
const needTranslit = c => { try { return N.needsTranslit(UI.C, UI.L, c); } catch (e) { return false; } };

/** The ports of the open course's Lit screens (the piece is on the page before the course draws: engine/app/languages.js). */
const scriptPorts = () => window.NoemaShell.area5.now().langPorts();
/** A Lit screen of the course, made at once (its port set); `done` (when given) hears its lang-ex-done {ok}. */
function scriptEl(tag, props, done) {
  const el = document.createElement(tag);
  Object.assign(el, props);
  if (done) el.addEventListener('lang-ex-done', e => done(!!e.detail?.ok), { once: true });
  return el;
}
/** ⚙️ the vowel marks per language (noema-lang-mark-levels), or null when no language of the course has them. */
function marksSettings() {
  if (!UI.C.languages.some(c => LX(c).language.vowelMarks)) return null;
  return scriptEl('noema-lang-mark-levels', { port: scriptPorts().script });
}

/* ---------- typing in any script: on-screen keyboards, pinyin input, umlauts (§8) — noema-lang-typein ---------- */
/** An answer field for language c → {el, input, insert} (the field exists at once; its keyboard draws with the element). */
function scriptInput(c, { placeholder = '', onEnter = null, cls = '', autofocus = false } = {}) {
  const el = scriptEl('noema-lang-typein', { port: scriptPorts().script, code: c, placeholder, onEnter, cls, autofocus });
  return { el, input: el.input, insert: s => el.insert(s) };
}
/** Typing in the production exercise (exProduce): offered once the letter stage is complete (ar, he: tiles until then, §5.5),
 *  always for Chinese (pinyin → characters) and the Latin script. onAnswer(ok, typed, check). */
function produceTyping(c, lid, onAnswer) {
  const X = LX(c), me = X.lex[lid];
  if (N.scriptModule(UI.C, c)?.kind === 'letters' && needTranslit(c)) return null;
  const si = scriptInput(c, { placeholder: LT('lang.script.orType'), cls: 'lx-typein', onEnter: v => {
    const t = N.nfc(v.trim()); if (!t) return;
    const r = N.checkTyped(UI.C, c, lid, t), ok = r.ok || (X.language.capitalizeFirst && t.toLowerCase() === N.nfc(me.lemma).toLowerCase() && me.pos !== 'NOUN');
    onAnswer(ok, t, r);
  } });
  return si.el;
}

/* ---------- the script exercises (§6.1): noema-lang-script-ex records the answer itself, then says lang-ex-done ---------- */
for (const type of ['glyph_form', 'transliterate', 'char_compose', 'vowelize', 'tone_mark', 'spell', 'trace'])
  WIDGETS[type] = (it, done) => scriptEl('noema-lang-script-ex', { port: scriptPorts().script, item: it }, done);
/** A new letter (ar, he): its shapes, sound, name and a word that has it; “Got it” introduces it. */
const glyphIntro = (c, key, done) => scriptEl('noema-lang-glyph-intro', { port: scriptPorts().script, code: c, glyph: key }, done);
/** A drill of the lane (the lane's own screen runs it). */
function runScriptDrill(c, type, { only = null } = {}) {
  const m = $('.lx-main'); if (!m) return;
  m.replaceChildren(scriptEl('noema-lang-script-run', { port: scriptPorts().script, code: c, type, only }));
}

/* ---------- the 🔤 buttons of the course's home (10_shell.js) ---------- */
function scriptHomeButtons() {
  return activeLangs().map(c => h('button', { class: 'btn ghost small lx-scriptbtn', 'data-lang': c, 'data-icon': 'doc', onclick: () => go('#/script/' + c) }, '🔤 ', info(c).flag, ' ', LT(N.scriptModule(UI.C, c) ? (N.scriptModule(UI.C, c).kind === 'chars' ? 'lang.script.characters' : 'lang.script.letters') : 'lang.script.drill.spell')));
}
/** The script part of the daily session (§5.5): a few items per language in the first weeks — never in the very first session. */
function scriptSessionSteps() {
  const out = [], day = today();
  for (const c of activeLangs()) {
    const seen = Object.values(UI.L.langs[c]?.items || {}).map(x => x.seen).filter(x => x != null);
    if (!seen.length || Math.min(...seen) >= day) continue;
    for (const x of N.scriptSession(UI.C, UI.L, c, day, { n: 3 })) out.push({ kind: 'script', lang: c, lex: null, it: x.item || null, intro: x.intro || null });
  }
  return out;
}
const scriptStep = (a, done) => a.intro ? glyphIntro(a.lang, a.intro, done) : exItem(a.it, done);
Object.assign(window.NoemaLangUI, { script: { scriptInput, shownMarks, runScriptDrill, glyphIntro, scriptSessionSteps, produceTyping } });
