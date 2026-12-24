/* ---------- P6 — the polyglot layer (docs/LANGUAGES.md §6.6, §8, §9): what the older views of other files still call ----------
   The ⇄ compare lane, the 🏋️ polyglot drills, the exercises of the polyglot items, the word card's bridges and the function
   page's strip are Lit (src/ui/screens/languages/lang-poly.ts, lang-polyex.ts; their models in src/adapters/lang-legacy/
   polyprod.ts, polyprod-ex.ts). What stays here, until the home (10_shell.js) and its arrangement (99_qa.js, 99z_frame.js)
   are ported: today's languages and the home's polyglot part, the direction of a language (70_grammar2.js), and the elements
   of this group that older views put on their pages. */
const RTL_CODES = ['ar', 'he', 'fa', 'ur', 'yi', 'ps', 'sd', 'ug', 'dv', 'ku-Arab'];
const dirOf = code => UI.C.lang[code] ? (LX(code).language.dir || 'ltr') : RTL_CODES.includes(code) ? 'rtl' : 'ltr';
const flagName = c => [info(c).flag, ' ', info(c).label];

/* ---------- today's languages (§9.6): chosen on the home among the active ones, for today only ---------- */
function todayLangs() {
  if (UI.scope) return [UI.scope];   // the page is about one language
  const act = activeLangs(), t = UI.prefs.today;
  if (!t || t.day !== today()) return act;
  const l = act.filter(c => (t.langs || []).includes(c));
  return l.length ? l : act;
}
function todayPicker() {
  const act = activeLangs(); if (act.length < 2) return null;
  const cur = todayLangs();
  return h('div', { class: 'row lx-today', role: 'group', 'aria-label': LT('lang.poly.todayLabel') }, h('span', { class: 'tiny' }, '📅 ' + LT('lang.poly.today') + ' '),
    ...act.map(c => h('button', { class: 'chip lx-todaychip' + (cur.includes(c) ? ' on' : ''), 'data-lang': c, 'aria-pressed': cur.includes(c) ? 'true' : 'false',
      title: LT(cur.includes(c) ? 'lang.poly.leaveOut' : 'lang.poly.takeToo', { lang: info(c).name }), onclick: () => {
        const s = new Set(cur); if (s.has(c)) s.delete(c); else s.add(c); if (!s.size) return;
        UI.prefs.today = { day: today(), langs: act.filter(x => s.has(x)) }; save(); render();
      } }, ...flagName(c))),
    cur.length < act.length ? h('span', { class: 'tiny' }, ' — ' + LT('lang.poly.tomorrowAll')) : null);
}
/** The home's polyglot part: today's languages, the compare lane and the polyglot drills. */
function polyHome() {
  const box = h('div', { class: 'lx-polyhome' });
  box.append(todayPicker() || '');
  if (activeLangs().length > 1) box.append(h('div', { class: 'row lx-polydrills' }, h('span', { class: 'tiny' }, '🌐 ' + LT('lang.poly.acrossLabel') + ' '),
    h('button', { class: 'btn small', 'data-icon': 'globe', onclick: () => go('#/cmp') }, '⇄ ' + LT('lang.view.cmp')),
    ...POLY_DRILLS().map(([t, label]) => h('button', { class: 'btn ghost small', 'data-type': t, 'data-icon': POLY_ICON[t] || 'globe', onclick: () => go('#/poly/' + t) }, label))));
  return box;
}
const POLY_SIGN = { which_language: '🔤', cognate_bridge: '🌉', parallel_translate: '🔀', parallel_align: '🧷', compare_rule: '⚖️' };
const POLY_ICON = { parallel_translate: 'edit' };   // the frame's line icon of a polyglot drill (99z_frame.js data-icon; the others: globe)
/** The polyglot drills: [type, sign + name] (lang.poly.drill.<type>). */
const POLY_DRILLS = () => Object.keys(POLY_SIGN).map(t => [t, POLY_SIGN[t] + ' ' + LT('lang.poly.drill.' + t)]);

/** The ports of this group's screens (the legacy adapter, src/adapters/lang-legacy/polyprod.ts). */
const polyPort = () => window.NoemaShell?.area5?.now()?.langPorts().polyprod || null;
/** A screen element of this group made by an older view: this group's port and the course's (the words). */
function polyEl(tag, props = {}) {
  const e = document.createElement(tag);
  Object.assign(e, { port: polyPort(), course: coursePort(), ...props });
  return e;
}
/** The word card's 🌐 across your languages (words-card.ts), null when the word has no bridge. */
const polyWordExtras = (c, lid) => polyPort()?.wordBridges(c, lid) ? polyEl('noema-lang-polywords', { code: c, lex: lid }) : null;
/** The bridges among the words of one concept (under the flag card's ⇄ table) and the way to the compare lane. */
const polyConceptStrip = cid => polyEl('noema-lang-polystrip', { concept: cid });
/** Under a function page (grammar.ts): its comparison strip, folded; null when fewer than two languages have it. */
const polyFnStrip = fid => polyPort()?.fnStrip(fid) ? polyEl('noema-lang-fnstrip', { fn: fid }) : null;

window.NoemaLangUI.poly = { runSession, todayLangs, polyWordExtras, cmpLangs: () => polyPort()?.comparedLangs() || activeLangs() };
