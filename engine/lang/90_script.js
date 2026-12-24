/* ---------- P4 — Scripts and input: what stays of 90_script.js (docs/LANGUAGES.md §5.5, §6.1, §8) ----------
   The 🔤 lane, its drills, the glyph cards, the script exercises, the vowel-mark levels and the answer field in any script are
   Lit screens over src/adapters/lang-legacy/script.ts (its widgets for exItem and the session's letters too); the reading
   help is NoemaCore.languages.translit (src/features/languages/application/translit.ts). What stays here is what the older
   files still call by name, each a thin door: shownMarks / needTranslit (00_base.js), scriptHomeButtons /
   scriptSessionSteps (10_shell.js's home), produceTyping and its scriptInput (through rt: the exercises group's
   produce exercise, the words group). It goes with those files. */

/** The text of a word as it should be shown: all its marks, fewer as the word becomes known ("fading"), or none. force = 'full' for drills about the marks. */
const shownMarks = (c, text, lex, force) => text == null ? text : NoemaCore.languages.translit.shown(UI.C, UI.L, UI.prefs, c, text, lex ? lex.id || lex : null, force);
/** Until the letter stage is complete, Arabic and Hebrew words show their transliteration (§5.5). */
const needTranslit = c => NoemaCore.languages.translit.needs(UI.C, UI.L, c);

/** An answer field for language c → {el, input, insert} (noema-lang-typein: the field exists at once; its keyboard draws with the element). */
function scriptInput(c, { placeholder = '', onEnter = null, cls = '', autofocus = false } = {}) {
  const el = document.createElement('noema-lang-typein');
  Object.assign(el, { port: window.NoemaShell.area5.now().langPorts().script, code: c, placeholder, onEnter, cls, autofocus });
  return { el, input: el.input, insert: s => el.insert(s) };
}
/** Typing in the production exercise (exercises.ts produce): offered once the letter stage is complete (ar, he: tiles until then, §5.5),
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
