/* noema-academy · language courses — the UI (docs/LANGUAGES.md §8). Built by tools/build.py into engine/langui.js.
   It runs instead of the subject engine when a language course is open; the runtime logic lives in engine/langcore.js. */
const N = window.NoemaLang;
const UI = { acc: null, id: null, C: null, L: null, lang: null, view: 'home', arg: null, prefs: {}, day: 0 };
/* ---------- inside the frame (docs/LANGUAGES.md §8, docs/NEW_FRAME_AND_LANGUAGES.md): the course is drawn into a host element and
   its addresses live under #/lang/<course>/… — every view keeps writing the course's own addresses (#/c/…, #/fn/…), mapped both ways here ---------- */
const FR = { on: false, base: '', host: null, onRoute: null };
/** A course address (#/c/<id>) as the address bar holds it: #/lang/<course>/c/<id> inside the frame, unchanged without it. */
function toHash(inner) {
  if (!FR.on) return inner || '#/';
  const rest = String(inner || '#/').replace(/^#\/?/, '');
  return FR.base + (rest ? '/' + rest : '');
}
/** The course address of the address bar (#/c/<id>), or null when the frame shows something else. */
function innerHash(full = location.hash) {
  if (!FR.on) return full || '#/';
  if (full === FR.base || full === FR.base + '/') return '#/';
  return full.startsWith(FR.base + '/') ? '#/' + full.slice(FR.base.length + 1) : null;
}

/* ---------- tiny DOM helper ---------- */
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'href' && typeof v === 'string' && v.startsWith('#/')) e.setAttribute(k, toHash(v));   // links inside the course keep working in the frame
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(9)) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
const $ = (s, r = document) => r.querySelector(s);
/* ---------- the three languages (docs/i18n.md §1): the UI language (menus, buttons, labels, messages: the catalog i18n/lang/, keys
   lang.*) · the course's speaker language (UI.C.explainLang: the course's own explanations come from its data; the few explanations
   this code writes itself are lang.expl.* and follow it when it is a UI locale) · the learned languages (never translated) ---------- */
const LT = (k, p) => window.NoemaI18n ? NoemaI18n.t(k, p) : k;
/* an arrow written into a text points along the reading direction: mirrored in a right-to-left interface (docs/i18n.md §5) */
const arrowBack = () => window.NoemaI18n?.dir === 'rtl' ? '→' : '←';
const LE = (k, p) => !window.NoemaI18n ? k : UI.C?.explainLang && NoemaI18n.match(UI.C.explainLang) ? NoemaI18n.t(k, p, UI.C.explainLang) : NoemaI18n.t(k, p);
/** A list in the UI locale (“a, b, c” in English, as the course always wrote it; “a, b и c” in Russian …). */
const LLIST = items => window.NoemaI18n && NoemaI18n.locale !== 'en' ? NoemaI18n.fmt.list(items.map(String)) : items.join(', ');
/** A message with elements inside (a link, a bold word): LTE('lang.x', { link: element, n: 3 }) → [text, element, text …], the
    element where the message puts its placeholder (ICU formats the rest). */
const LTE = (k, p = {}) => {
  const els = {}, q = {};
  for (const [n, v] of Object.entries(p)) if (typeof Node !== 'undefined' && v instanceof Node) { els[n] = v; q[n] = '\u0001' + n + '\u0001'; } else q[n] = v;
  return LT(k, q).split('\u0001').map((x, i) => i % 2 ? (els[x] || x) : x).filter(x => x !== '');
};
/** A language's name for a lang.expl.* message: in the language that message is shown in (the explanation language when it is a UI locale). */
const explName = code => { try { const loc = window.NoemaI18n && UI.C?.explainLang && NoemaI18n.match(UI.C.explainLang) ? UI.C.explainLang : (window.NoemaI18n?.locale || 'en'); return new Intl.DisplayNames([loc, 'en'], { type: 'language' }).of(code) || code; } catch (e) { return code; } };
/** A number in the UI locale's digits. */
const LNUM = n => window.NoemaI18n ? NoemaI18n.fmt.number(n) : String(n);
const shuffle = a => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [b[i], b[j]] = [b[j], b[i]]; } return b; };
const uniq = a => [...new Set(a)];

/* ---------- languages: names, flags, scripts ---------- */
const LANG_INFO = {   // the names come from Intl in the UI language (uiLangName)
  ar: { flag: '🇸🇦', font: "'Noto Naskh Arabic'" }, he: { flag: '🇮🇱', font: "'Noto Sans Hebrew'" },   // i18n-ignore
  zh: { flag: '🇨🇳', font: "'Noto Sans SC'" }, de: { flag: '🇩🇪' }, el: { flag: '🇬🇷' },   // i18n-ignore
  en: { flag: '🇬🇧' }, ru: { flag: '🇷🇺' }, tr: { flag: '🇹🇷' }, hi: { flag: '🇮🇳' },
  fr: { flag: '🇫🇷' }, es: { flag: '🇪🇸' }, it: { flag: '🇮🇹' }, ja: { flag: '🇯🇵' },
  pt: { flag: '🇵🇹' }, ko: { flag: '🇰🇷' }, fa: { flag: '🇮🇷' }, nl: { flag: '🇳🇱' }, pl: { flag: '🇵🇱' }, sw: { flag: '🇹🇿' }, vi: { flag: '🇻🇳' }, uk: { flag: '🇺🇦' }, fi: { flag: '🇫🇮' }, hu: { flag: '🇭🇺' },
};
/** A language's name in the UI language (Intl knows them all; English when the runtime is missing). */
const LANG_DN = (() => { try { return new Intl.DisplayNames(['en'], { type: 'language' }); } catch (e) { return null; } })();
const langDisplay = code => { try { return LANG_DN?.of(code) || code; } catch (e) { return code; } };
const uiLangName = code => window.NoemaI18n ? NoemaI18n.fmt.langName(code) : langDisplay(code);
/** A language: its flag, its name in the UI language (name: inside a sentence) and as a label of its own (label: “Arabe”, not “arabe”). */
const capFirst = s => { const a = [...String(s || '')]; return a.length ? (window.NoemaI18n ? NoemaI18n.fmt.upper(a[0]) : a[0].toUpperCase()) + a.slice(1).join('') : ''; };
const info = code => ({ flag: '🏳️', ...(LANG_INFO[code] || {}), name: uiLangName(code), get label() { return capFirst(this.name); }, ...((UI.C?.data.course.flags || {})[code] ? { flag: UI.C.data.course.flags[code] } : {}) });
const LX = code => UI.C.lang[code];
const SUB_EMOJI = { root: '🥕', bulb: '🧅', stem: '🌿', leafy: '🥬', brassica: '🥦', fruitveg: '🍅', cucurbit: '🎃', legume: '🫛', flower: '🌸', sea: '🌊', pron: '👤', verb: '🏃', func: '🔤' };
const conceptEmoji = cid => SUB_EMOJI[UI.C.concepts[cid]?.subgroup] || '🔹';
/** The picture of a concept (core/media, docs/LANGUAGES.md §4.3) — its emoji when it has none or the file can't be loaded. */
function conceptPic(cid, cls = 'lx-temoji') {
  const con = UI.C.concepts[cid], m = con?.media && UI.C.data.media?.[con.media];
  const emo = h('span', { class: cls }, conceptEmoji(cid)); if (!m) return emo;
  const img = h('img', { class: cls + ' lx-pic', src: (UI.C.data.mediaBase || '') + m.file, alt: m.alt || con.gloss, loading: 'lazy', title: `📷 ${m.credit || ''} · ${m.license || ''}` });
  img.addEventListener('error', () => img.replaceWith(emo));
  return img;
}

/** D24: how a written word is read, in Latin letters: the stored romanization of its lexeme when the text is its lemma, pinyin for Chinese words, else
    rules for pointed Hebrew / vowelled Arabic (langcore romanize); null where the language has none (Latin script). */
function romanTok(code, text, lexId) {
  const X = LX(code), lj = X.language; if (!lj || lj.script === 'Latn' || !lj.romanization) return null;
  const lx = lexId && X.lex[lexId], nt = N.nfc(String(text));
  if (lx && code === 'zh') return lx.pinyin ? lx.pinyin.replace(/\s+/g, '') : null;
  if (lx && lx.translit && (N.nfc(lx.lemma || '') === nt || (!/\p{M}/u.test(nt) && N.stripMarks(code, lx.lemma || '') === nt))) return lx.translit;   // the lemma, or its plain spelling
  return N.romanize(code, nt) || (lx && lx.translit) || null;
}
const wantRoman = code => UI.prefs.translit !== false || needTranslit(code);   // the learner's setting, but always until the letters are known (§5.5)
/** D23: does a studied language have a line under its foreign words (transliteration / pinyin)? Then the lesson's Aa· switch shows it. */
const hasTranslit = () => activeLangs().some(c => LX(c).language.script !== 'Latn' && LX(c).language.romanization);
/** D23: show or hide that line (the switch on a lesson's page, src/ui/screens/languages/lang-lesson-head.ts). */
function setTranslit(on) {
  UI.prefs.translit = on; UI.prefs.pinyin = on; save(); document.body.classList.toggle('lx-nohelp', !on); if (!$('.lx-session')) render();
}
/** A foreign word as the learner should see it: right font and direction; vowel marks on/off; transliteration or pinyin under it;
    its words open their cards — noema-lang-word (src/ui/screens/languages/lang-word.ts, answered by the course port's word, src/adapters/lang-legacy/course.ts). It holds
    the plain text until it is drawn. */
function word(code, text, { lex = null, cls = '', sub = true, marks = null, plain = false } = {}) {
  const e = document.createElement('noema-lang-word');
  Object.assign(e, { port: coursePort(), code, text: text == null ? '' : String(text), lex: lex ? lex.id || '' : '', cls: cls || '', sub: !!sub, marks: marks || '', plain: !!plain });
  e.append(shownMarks(code, text, lex, marks) ?? '');
  return e;
}
/** The word as the element draws it (the course port's word): its marks, its reading under it, the words of the run when they may link. */
function wordView(code, text, { lex = null, sub = true, marks = null, link = false, quiet = false } = {}) {
  const X = UI.C?.lang[code]; if (!X) return null;
  const lx = lex && X.lex[lex] || null, t = String(text ?? '');
  const help = !sub || !lx ? null : code === 'zh' ? (UI.prefs.pinyin !== false && lx.pinyin && t === lx.lemma ? { text: lx.pinyin.replace(/\s+/g, ''), lang: 'zh-Latn-pinyin' } : null)
    : (UI.prefs.translit !== false || needTranslit(code)) ? (r => r ? { text: r, lang: 'und-Latn' } : null)(romanTok(code, t, lx.id)) : null;   // always until the letters are known (§5.5)
  const view = { lang: code, dir: X.language.dir || 'ltr', shown: shownMarks(code, t, lx, marks), help, run: null };
  if (link && t.trim()) {
    const toks = runTokens(code, t, { quiet: quiet || !!help || !wantRoman(code) });   // the word's own box already has its reading
    view.run = { title: info(code).label + (toks?.some(k => k.lex) ? '' : ' · ' + LT('lang.prod.notInCourseTitle')), tokens: toks || [{ text: view.shown }] };   // what the coloured underline means; no card to open
  }
  return view;
}
/* ---------- the learner's native language (D19, docs/language-packs.md §2.2) and words met before they are learned (D20) ---------- */
/** The account's settings (a:settings: synced; the native language lives there, for every course). */
const accSettings = () => { try { return JSON.parse(NoemaCore.storage.kv.get(`noema1:${UI.acc}:a:settings`) || '{}') || {}; } catch (e) { return {}; } };
function putAccSettings(patch) {
  if (window.NoemaThemes?.putSettings) return NoemaThemes.putSettings(patch, UI.acc);
  const k = `noema1:${UI.acc}:a:settings`, s = Object.assign(accSettings(), patch); Object.keys(patch).forEach(x => patch[x] === undefined && delete s[x]);
  if (window.Noema?.kv) Noema.kv.set(k, JSON.stringify(s)); else try { NoemaCore.storage.kv.set(k, JSON.stringify(s)); } catch (e) { }
}
let nativeMemo = null;
/** The learner's native language: a:settings.native, else the course's settings.knows entry at level native → {code?, name, type, family, branch, supported} | null. */
const nativeL = () => {
  const raw = (NoemaCore.storage.kv.get(`noema1:${UI.acc}:a:settings`) || '') + '|' + JSON.stringify(UI.L?.settings.knows || null);
  if (nativeMemo && nativeMemo.raw === raw && nativeMemo.C === UI.C) return nativeMemo.v;
  const v = N.nativeOf(UI.C, accSettings().native, UI.L?.settings.knows); nativeMemo = { raw, C: UI.C, v }; return v;
};
/** The languages that decide what is familiar (D18, R1: the native language and the ones spoken at C1 / C2); without = the language on screen, never “familiar” from itself. */
const knowsL = (without = null) => [...N.nativeKnows(nativeL()), ...N.speaksOf(UI.L?.settings.knows, nativeL()).map(s => ({ ...s, level: s.level }))].filter(k => (k.code || k.name) !== without);
const profileOf = code => (UI.C.data.world?.languages || []).find(l => l.code === code) || null;
/** A learner's language by name: a group (type:… / family:…), else the course profile's (English) name in an English UI, else the UI language's name. */
const langName = code => code?.startsWith('type:') ? LT('lang.base.langGroup', { group: code.slice(5) }) : code?.startsWith('family:') ? LT('lang.base.langGroup', { group: code.slice(7) }) : code?.startsWith('branch:') ? LT('lang.base.langGroup', { group: code.slice(7) })
  : (() => { const ui = info(code).name; return (!window.NoemaI18n || NoemaI18n.locale === 'en' || ui === code) && profileOf(code)?.name || ui || code; })();   // Intl without a name: the profile's
/** A bank sentence, word by word: every word shows its meaning on hover and opens its card on tap; unknown words carry 🆕. */
function sentenceView(c, s, unknown = []) {
  if (!s?.tokens) return word(c, s?.text || '', { sub: false });
  const X = LX(c), un = new Set(unknown), parts = [];
  for (const k of s.tokens) {
    const l = k.l || (k.parts || []).map(p => p.l).filter(x => x && X.lex[x]).slice(-1)[0];
    if (k.p || !l || !X.lex[l]) {
      const rm0 = !k.p && wantRoman(c) && /\p{M}/u.test(k.t) ? N.romanize(c, N.nfc(k.t)) : null;   // not in the course: still read by rule (Hebrew / Arabic with vowel marks)
      parts.push({ t: k.t, el: rm0 ? h('ruby', { class: 'lx-ru', lang: c }, k.t, h('rt', { class: 'lx-help', lang: 'und-Latn', dir: 'ltr' }, rm0)) : h('span', { lang: c }, k.t) }); continue;
    }
    const isNew = un.has(l), rm = wantRoman(c) ? romanTok(c, k.t, l) : null;
    const el = h(rm ? 'ruby' : 'span', { class: 'lx-w lx-tok' + (isNew ? ' lx-new' : ''), lang: c, title: (isNew ? '🆕 ' : '') + gloss(c, l), tabindex: '0',
      onclick: e => { e.stopPropagation(); wordPopup(c, l); } }, shownMarks(c, k.t, X.lex[l]), rm ? h('rt', { class: 'lx-help', lang: 'und-Latn', dir: 'ltr' }, rm) : null);
    parts.push({ t: k.t, el });
  }
  const sp = X.language.tokenJoin !== 'none';
  return h('span', { class: 'lx-sent', lang: c, dir: X.language.dir || 'ltr' }, ...parts.flatMap((p, i) => i && sp && !/^[.,!?;:،؟。，！？、)」]/.test(p.t) ? [' ', p.el] : [p.el]));
}
/** The card of a word over the page (translation first, then everything about it). */
function wordPopup(c, lid) {
  document.querySelector('.lx-pop')?.remove();
  const pop = h('div', { class: 'lx-pop', role: 'dialog', onclick: e => { if (e.target === pop) pop.remove(); } },
    h('div', { class: 'lx-popbox' }, h('div', { class: 'row' }, h('b', {}, gloss(c, lid)), h('button', { class: 'btn ghost small', onclick: () => pop.remove() }, '✕')), wordCardView(c, lid)));
  document.body.append(pop);
}
const formsMemo = new WeakMap();
/** A word of the course → every way the course writes it (its lemma and its forms; runTokens). */
function formsOf(X, l) {
  let m = formsMemo.get(X);
  if (!m) { m = new Map(); for (const [f, ms] of X.forms) for (const x of ms) (m.get(x.l) || m.set(x.l, []).get(x.l)).push(f); formsMemo.set(X, m); }
  return [X.lex[l]?.lemma, ...(m.get(l) || [])].filter(Boolean);
}
/** Two spellings of a word agree: the same letters, and where both carry vowel marks the same vowels (the marks of the last letter —
 *  the case ending — and the marks that only double or close a letter left aside). كِتَاب agrees with كِتَابٌ, كَتَبَ not with كُتُب. */
const NO_VOWEL = /[\u0651\u0652\u0670\u05BC\u05BD\u05BF\u05C1\u05C2]/gu;
function sameWord(code, a, b) {
  const sk = t => N.stripMarks(code, t);
  if (sk(a) !== sk(b)) return false;
  const cells = t => { const out = []; for (const ch of N.nfc(t)) { if (/\p{M}/u.test(ch)) { if (out.length) out[out.length - 1] += ch.replace(NO_VOWEL, ''); } else out.push(''); } return out; };
  const x = cells(a), y = cells(b);
  return x.every((v, i) => i === x.length - 1 || !v || !y[i] || [...v].sort().join('') === [...y[i]].sort().join(''));
}
/** The words of a course language anywhere on screen (every .lx-w: word(), the runs in explanations and notes, examples, lists …):
 *  the coloured underline is the language's colour (§9.5). runTokens finds the words the course knows in such a text (.lx-rw), so that
 *  noema-lang-word can make them open their card. A word of several readings: the one written exactly so, else the one whose spelling agrees
 *  (vowel marks included), else the first; a vocalized spelling that agrees with none (كَتَبَ “he wrote” against كُتُب “books”) stays plain. */
function wordOf(code, X, t, matches) {
  const ls = [...new Set(matches.map(m => m.l))].filter(l => X.lex[l]); if (!ls.length) return null;
  const nt = N.nfc(t), lemmaIs = l => N.nfc(X.lex[l].lemma || '') === nt;
  if (!/\p{M}/u.test(nt)) return ls.find(lemmaIs) || ls.find(l => N.stripMarks(code, X.lex[l].lemma || '') === nt) || ls[0];
  const ok = ls.filter(l => formsOf(X, l).some(f => /\p{M}/u.test(f) && sameWord(code, nt, f)));   // the unvocalized keys of the form index agree with anything
  return ok.find(lemmaIs) || ok[0] || null;
}
/** The words of a run the course knows (they open their card) and the words read by rule, with their readings → [{ text, lex?, ruled?, reading?, fresh?, gloss? }],
 *  or null when nothing in it is a word (the run is shown whole). quiet: no readings (the word's own box already has one). */
function runTokens(code, text, { quiet = false } = {}) {
  const X = LX(code), s = N.nfc(text);
  let toks = null; try { toks = N.tokenize(UI.C, code, s); } catch (err) { }
  if (!toks) return null;
  let kn = null; const fresh = l => { try { kn = kn || N.known(UI.C, UI.L, code); return kn.state[l] === 'locked' || kn.state[l] === 'ready'; } catch (err) { return false; } };   // D23: not taught to this learner yet
  const parts = []; let at = 0;
  const plainText = x => parts.push({ text: shownMarks(code, x, null) });
  for (const k of toks) {
    if (k.p) continue;
    const i = s.indexOf(k.t, at); if (i < 0) return null;
    const last = k.parts ? k.parts[k.parts.length - 1] : k, l = k.unknown ? null : wordOf(code, X, last.t, last.matches || []);
    if (!l) {   // not in the course: no card, but the learner still gets its reading (rule-based, Hebrew / Arabic)
      if (quiet || !/\p{L}/u.test(k.t) || !/\p{M}/u.test(k.t) || !N.romanize(code, N.nfc(k.t))) continue;   // only words that carry their vowel marks can be read by rule
      if (i > at) plainText(s.slice(at, i));
      parts.push({ text: shownMarks(code, k.t, null), ruled: true, reading: romanTok(code, k.t, null) || undefined }); at = i + k.t.length; continue;
    }
    if (i > at) plainText(s.slice(at, i));
    parts.push({ text: shownMarks(code, k.t, X.lex[l]), lex: l, reading: (quiet ? null : romanTok(code, k.t, l)) || undefined, fresh: fresh(l), gloss: gloss(code, l) }); at = i + k.t.length;
  }
  if (!parts.length) return null;
  if (at < s.length) plainText(s.slice(at));
  return parts;
}
/** Words met before they were learned (D20): remembered per session, listed at the end of a lesson. */
const metNew = new Map();
function noteNew(c, ids) { for (const l of ids || []) metNew.set(c + '|' + l, { c, l }); }
function newWordsList(title = '🆕 ' + LT('lang.base.metBefore')) {
  if (!metNew.size) return null;
  const items = [...metNew.values()];
  return h('details', { class: 'lx-sec lx-newlist', open: true }, h('summary', {}, title, h('span', { class: 'tiny' }, ' ' + LNUM(items.length))),
    h('ul', { class: 'lx-list' }, ...items.map(({ c, l }) => h('li', {}, info(c).flag, ' ', h('button', { class: 'btn ghost small', onclick: () => wordPopup(c, l) }, LX(c).lex[l].lemma), ' — ', gloss(c, l), paramsLine(c, l)))));
}
/** What a word means, in the explanation language. */
function gloss(code, lid) {
  const x = LX(code).lex[lid], c = (x.senses || [])[0];
  return c ? UI.C.concepts[c]?.gloss || c : (x.role || '');
}
/** The state of a word or a step: its sign + its name in the UI language (STATE_LABEL[state], read at draw time). */
const STATE_SIGN = { locked: '🔒', ready: '○', seen: '◔', learning: '◑', known_r: '◕', known_p: '●', mastered: '★', absent: '—', unprepared: '⏳', open: '○', known: '●', skipped: '⤼', passed: '✔' };
const STATE_LABEL = new Proxy({}, { get: (o, s) => s === 'na' ? '—' : typeof s === 'string' && STATE_SIGN[s] ? STATE_SIGN[s] + ' ' + LT('lang.state.' + s) : undefined });

/* ---------- learner state: on the learning log (ADR 053, NoemaCore.languages.progress), scheduled by FSRS-6 ----------
   Every change the runtime makes to UI.L (review, introduce, recordCheck, recordStep, practiceFunction, reviewGlyph,
   introduceGlyph) is recorded as an event at once through the runtime's progress hook; save() records the course's settings
   and the screens' preferences. The old records (one key per (language, node) and per (language, function), §5.6) were moved
   into the log once and stay in the KV as a backup; without the log (it could not be opened) the page works on this device's
   copy (the old records with what was saved since over them) and every change made then is kept for the next open, which
   records it on top of the log (P1-R2-01) — the s:lang: rows are never written over, so a stale copy never wins there. */
const P = () => `noema1:${UI.acc}:s:lang:${UI.id}:`;
/** The progress on the learning log when it is open on this account (null: the KV records, as before the log). */
const LP = () => { const p = window.NoemaCore?.languages?.progress; return p && UI.acc && p.isOpen(UI.acc) ? p : null; };
/** The progress while it is not open on this account: its offline copy (null: no progress in this page, the KV rows). */
const OFF = () => { const p = window.NoemaCore?.languages?.progress; return p && p.offlineRecords && !LP() ? p : null; };
/** The course's stored records as langcore toKV wrote them, prefs included (a copy). */
function storedRecords() {
  const lp = LP(); if (lp) return lp.records(UI.id);
  const off = OFF(); if (off) return off.offlineRecords(UI.acc, UI.id);
  const kv = {}, p = P();
  for (const k of NoemaCore.storage.kv.keys(p)) { try { kv[k.slice(p.length)] = JSON.parse(NoemaCore.storage.kv.get(k)); } catch (e) { } }
  return kv;
}
function loadLearner() {
  const kv = storedRecords();
  UI.prefs = kv.prefs || {};
  const L = N.fromKV(UI.C, kv);
  L.settings.languages = UI.C.languages.slice();   // D21: the course's settings say what it teaches now (the others' progress stays stored)
  return L;
}
let saveTimer = null;
function save(now = false) {
  clearTimeout(saveTimer); saveTimer = null;
  const lp = LP(); if (lp) { lp.saveSettings(UI.id, UI.L.settings, UI.prefs); return; }   // at once (only what changed is recorded): the progress itself is already in the log
  const go = () => {
    saveTimer = null;
    const kv = N.toKV(UI.C, UI.L); kv.prefs = UI.prefs;
    const off = OFF(); if (off) { off.offlineSave(UI.acc, UI.id, kv); return; }   // this device's copy, its changes kept for the next open
    for (const [k, v] of Object.entries(kv)) {
      const key = P() + k, val = JSON.stringify(v);
      if (window.Noema?.kv) Noema.kv.set(key, val); else NoemaCore.storage.kv.set(key, val);   // Noema.kv marks the key for cloud sync
    }
  };
  if (now) go(); else saveTimer = setTimeout(go, 250);
}
/** The learner read again in place (a running session keeps writing into UI.L), then what follows from it. */
function relearn(kv) {
  const L2 = N.fromKV(UI.C, kv); UI.L.settings = L2.settings; UI.L.langs = L2.langs; UI.prefs = kv.prefs || UI.prefs;
  if (!studyAnswer()) { const ch = studyChoice(); if (ch.langs.join() !== UI.C.languages.join() && !document.querySelector('.lx-session')) { save(true); return restudy(); } }   // another device chose other languages (before D21's answer)
  UI.L.settings.languages = UI.C.languages.slice();
  save();
  if (!document.querySelector('.lx-session')) render();
  UI.remoteFolds = (UI.remoteFolds || 0) + 1;
}
/** Another device or tab changed this course's progress (its events came through the log's sync, docs/SYNC.md, or an older
    app's records were moved in): the learner as the log folds it now. */
function foldRemote(courses) {
  if (!UI.C || !UI.L || !courses.includes(UI.id) || !LP()) return;
  if (saveTimer) save(true);   // this page's settings first, so the fold has them
  relearn(storedRecords());
}
/** Without the log: the stored copies another device changed folded into what this page holds, so the next save keeps both
    (the same rules as the cloud: NoemaCloud.mergeValue on s:lang:… keys). */
function foldRemoteKV(e) {
  if (!UI.C || e.detail?.acc !== UI.acc || LP()) return;
  const p = P(), keys = (e.detail.keys || []).filter(k => k.startsWith(p)); if (!keys.length) return;
  const kv = N.toKV(UI.C, UI.L); kv.prefs = UI.prefs;
  for (const full of keys) {
    const k = full.slice(p.length), raw = NoemaCore.storage.kv.get(full); if (raw == null) continue;
    let stored; try { stored = JSON.parse(raw); } catch (x) { continue; }
    if (kv[k] === undefined) { kv[k] = stored; continue; }
    const m = window.NoemaCloud?.mergeValue ? NoemaCloud.mergeValue('s:lang:' + UI.id + ':' + k, JSON.stringify(kv[k]), raw, true).value : raw;
    try { kv[k] = JSON.parse(m); } catch (x) { }
  }
  relearn(kv);
}
addEventListener('noema:remote', foldRemoteKV);
if (window.NoemaCore?.languages?.progress) {
  NoemaCore.languages.progress.live(L => L === UI.L, () => UI.acc);   // only the open course's learner is recorded (not a copy for a what-if)
  NoemaCore.languages.progress.onChange(foldRemote);
}
const today = () => N.dayNumber();
/** D25: the course's title names only the languages the learner studies (a title made of language names is rebuilt from them). */
/** The course's title in the interface language: a library title made of its languages' English names ("Arabic · Hebrew · Chinese · German")
    becomes the names of the languages studied, in the interface language; any other title is the course's own words. */
const enLangName = x => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(x) || x; } catch (e) { return x; } };   // a code Intl cannot name: itself
const courseTitle = () => { if (UI.scope) return info(UI.scope).label; const c = UI.C.data.course, names = (UI.C.languages || []).map(x => info(x).label), all = (c.languages || []).map(enLangName); return all.length && all.every(n => c.title.includes(n)) && names.length ? names.join(' · ') : c.title; };
const activeLangs = () => (UI.L.settings.languages || UI.C.languages).filter(c => UI.C.lang[c]);
/* ---------- D21: the learner chooses the languages to study (docs/LANGUAGES.md §8 *Languages to study*) ----------
   One answer for the whole app: a:settings.studyLangs (synced, in backups) — the languages the learner studies, in every course
   that has them. The course is built with only those (N.course(data, {languages})), so every view, session, generator, compare
   table and bridge knows only them; the progress of the others stays stored (one key per language and node, §5.6) and is back as
   soon as they are chosen again. Before the learner answers, a course teaches what it taught before (its settings.languages, else all). */
/** The stored settings of the open course (before the learner state is loaded). */
const storedCourseSettings = () => { const lp = LP(); if (lp) return lp.records(UI.id).settings || {}; const off = OFF(); if (off) return off.offlineRecords(UI.acc, UI.id).settings || {}; try { return JSON.parse(NoemaCore.storage.kv.get(P() + 'settings') || '{}') || {}; } catch (e) { return {}; } };
/** The account's answer (codes) or null when the learner has not answered yet. */
const studyAnswer = () => { const s = accSettings().studyLangs; return Array.isArray(s) ? s : null; };
/** N.studyLangs for the open course: {langs, chosen, none}. */
const studyChoice = (data = UI.data) => N.studyLangs(data.course.languages, studyAnswer(), UI.L && UI.L.course === UI.id ? UI.L.settings.languages : storedCourseSettings().languages);
/** Every language the app offers to study (the library's courses and the learner's own, loader.js), this course's first. */
const offeredLangs = () => uniq([...(UI.data?.course.languages || []), ...NoemaCore.languages.offered(UI.acc).map(x => x.code)]);
/** Store a new answer (codes, in any order) for the whole app. */
function putStudy(codes) {
  const all = offeredLangs(), want = all.filter(c => codes.includes(c)).concat(codes.filter(c => !all.includes(c)));
  NoemaCore.languages.setStudy(UI.acc, want);
}
/** Study / stop studying one language of this course (⚙️ Settings): the answer so far (all the app's languages before the first
    one) with this language in or out — a course never ends up with none. */
function toggleStudy(code, on) {
  const cur = studyAnswer() || offeredLangs().filter(c => !UI.data.course.languages.includes(c) || UI.C.languages.includes(c));
  const next = on ? uniq([...cur, code]) : cur.filter(c => c !== code);
  if (!UI.data.course.languages.some(c => next.includes(c))) return false;
  putStudy(next); restudy(); return true;
}

/* ---------- moved from 20_cards.js, 45_grammar.js, 70_grammar2.js, 75_vocab2.js, 80_poly.js, 85_prod.js, 90_script.js and
   98_speech.js (lead step): what the older files still call by name. Their views are Lit (src/ui/screens/languages), their
   models the legacy adapter (src/adapters/lang-legacy; parts.ts makes the pieces those files made for it). ---------- */
/** The ports of the open course (src/adapters/lang-legacy/index.ts). */
const wordsPorts = () => window.NoemaShell.area5.now().langPorts();
/** An element of the words with the ports of the open course (the words' and the course's). */
function wordsEl(tag, props = {}) {
  const P = wordsPorts(), e = document.createElement(tag);
  Object.assign(e, { words: P.words, port: P.course, ...props });
  return e;
}
/** One line of a word's first parameters (newWordsList). */
const paramsLine = (c, lid) => wordsEl('noema-lang-paramline', { code: c, lex: lid });
/** Everything about one word, over the page (wordPopup). */
const wordCardView = (c, lid, concept = null) => wordsEl('noema-lang-wordcard', { code: c, lex: lid, concept: concept || '' });
/** A text in the Markdown subset (R2; 13_aspects.js). inline: one plain paragraph comes back as a span. */
const mdView = (text, { forLang = null, inline = false, cls = '' } = {}) => wordsEl('noema-lang-md', { text: String(text ?? ''), forLang: forLang || '', inline, cls });

const CONNOTATION = { positive: '🙂', negative: '🙁', neutral: '😐', mixed: '🤔' };   // + lang.card.conn.<connotation> (13_aspects.js)
/** A code of a word profile in words of the explanation language (a value the catalog does not know stays as the course wrote it):
    registers lc.expl.reg.*, phrase kinds lc.expl.phraseKind.* (langcore's words), status lang.expl.status.*, domains lang.expl.domain.* (13_aspects.js). */
const codeWord = (prefix, v) => v != null && v !== '' && window.NoemaI18n && NoemaI18n.has(prefix + v) ? LE(prefix + v) : v;
const regWord = r => codeWord('lc.expl.reg.', r), regWords = rs => [].concat(rs || []).map(regWord).join(', ');
/** The word profiles arrive after the course opens (13_aspects.js): wait for them (a few seconds at most), then draw. */
function whenProfiles(c, draw, v) {
  const ready = () => wordsPorts().words.profilesReady(c);
  if (ready()) return draw();
  v.append(h('p', { class: 'lx-note lx-wait' }, '⏳ ' + LT('lang.deep.loading')));
  const hash = location.hash; let n = 0;
  const t = setInterval(() => { if (location.hash !== hash) return clearInterval(t); if (ready() || ++n > 50) { clearInterval(t); render(); } }, 200);
}

/** The text of a word as it should be shown: all its marks, fewer as the word becomes known ("fading"), or none. force = 'full' for drills about the marks. */
const shownMarks = (c, text, lex, force) => text == null ? text : NoemaCore.languages.translit.shown(UI.C, UI.L, UI.prefs, c, text, lex ? lex.id || lex : null, force);
/** Until the letter stage is complete, Arabic and Hebrew words show their transliteration (§5.5). */
const needTranslit = c => NoemaCore.languages.translit.needs(UI.C, UI.L, c);
/** 🔊 everywhere: the texts get data-say (the stored text, not the faded display); noema-lang-speakers adds the buttons. */
{
  const w0 = word; word = (code, text, o = {}) => { const e = w0(code, text, o); if (e && text != null && e.dataset) { e.dataset.say = N.nfc(String(text)); e.dataset.sayl = code; } return e; };
  const s0 = sentenceView; sentenceView = (c, s, unknown = []) => { const e = s0(c, s, unknown); if (e?.dataset && s?.text) { e.dataset.say = s.text; e.dataset.sayl = c; } return e; };
}

/* ---------- the course's home (10_shell.js VIEWS.home) and the frame (99z_frame.js) ---------- */
/** D19: asked once in a language course while the native language is not known (until then: no comparisons, general texts only). */
const nativeAsk = () => wordsPorts().words.askNative() ? wordsEl('noema-lang-native-ask') : null;
/** D21: “Which languages do you want to study?” (loader.js studyChooser: every language the app offers, one, several or all). On the
    home until the learner answers (until then the course teaches what it taught before); none: the learner chose languages this
    course does not have — it asks for its own and shows nothing else. */
function studyAsk(none = false) {
  if (!none && (studyAnswer() || offeredLangs().length < 2)) return null;
  const box = h('div', { class: 'lx-card lx-study-ask', 'data-ask': 'study' });
  screenPart(box, 'study-chooser', 'lx-studypart', { course: UI.id, none, onDone: () => restudy() });
  return box;
}
/** The same question at any time (the frame's ⋮): in a sheet. */
const studySheet = () => wordsPorts().words.studyAll();
/** Today's languages (§9.6): chosen on the home among the active ones, for today only. */
function todayLangs() {
  if (UI.scope) return [UI.scope];   // the page is about one language
  const act = activeLangs(), t = UI.prefs.today;
  if (!t || t.day !== today()) return act;
  const l = act.filter(c => (t.langs || []).includes(c));
  return l.length ? l : act;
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
/** A part of the home (src/ui/screens/languages/lang-homeparts.ts, lang-gram.ts): drawn as it joins the page. */
const homePart = (tag, props = {}) => Object.assign(document.createElement(tag), { course: wordsPorts().course, ...props });
/** The home's polyglot part: today's languages, the compare lane and the polyglot drills. */
const polyHome = () => homePart('noema-lang-polyhome', { port: wordsPorts().polyprod });
/** The 🔤 buttons among the home's drills, one per language. */
const scriptHomeButtons = () => [homePart('noema-lang-scriptbtns', { port: wordsPorts().script })];
/** The lanes after the home's drills, before its map: 📐 grammar (what the open lessons teach and what can be practised now),
    ✍️ 📖 🎓 writing, reading and the tutor, 🎧 listening — a row per language each (99_qa.js and 99z_frame.js arrange them). */
function grammarLaneHome() {
  const P = wordsPorts(), f = document.createDocumentFragment(), g = document.createElement('noema-lang-glane');
  g.port = P.grammar;
  f.append(g, homePart('noema-lang-prodlanes', { port: P.polyprod }), homePart('noema-lang-speechlanes'));
  return f;
}

/* ---------- the polyglot and production group for the older views (14_screens.js, 99z_frame.js; the tests) ---------- */
/** The ports of this group's screens (the legacy adapter, src/adapters/lang-legacy/polyprod.ts). */
const polyPort = () => window.NoemaShell?.area5?.now()?.langPorts().polyprod || null;
/** A screen element of this group made by an older view: this group's port and the course's (the words). */
function polyEl(tag, props = {}) {
  const e = document.createElement(tag);
  Object.assign(e, { port: polyPort(), course: wordsPorts().course, ...props });
  return e;
}
/** The bridges among the words of one concept (under the flag card's ⇄ table) and the way to the compare lane. */
const polyConceptStrip = cid => polyEl('noema-lang-polystrip', { concept: cid });
/** An AI can answer now (the learner's key on this device): 99z_frame.js's “Ask”. */
const aiVendor = () => !!polyPort()?.aiReady();
/** A run of production items in place of the page (the 🎧 lane's sets, speech.ts; the tests). */
function runProd(items, { title, back = '#/', lang }) {
  const m = $('.lx-main'), v = m.querySelector(':scope > .lx-view') || m.appendChild(h('div', { class: 'view lx-view' }));
  const el = polyEl('noema-lang-prodrun', { model: { title, back, lang: lang || '', items } });
  v.className = 'view lx-view'; v.replaceChildren(el); el.drawNow?.();
}
/** The tutor is the learner's character (main: NoemaThemes.current() everywhere): its name and face (99z_frame.js's “Ask”). */
function tutorNameNow() { return polyPort()?.tutorName() || ''; }
function tutorFaceNow() { return polyPort()?.tutorFace() || null; }
/** Opens the tutor's drawer (src/ui/screens/languages/lang-prod.ts NoemaLangTutor, one on the page). */
function openLangTutor(ctx) {
  const P = polyPort(); if (!P) return;
  let el = document.querySelector('noema-lang-tutor');
  if (!el) { el = document.createElement('noema-lang-tutor'); document.body.append(el); }
  Object.assign(el, { port: P, course: wordsPorts().course });
  P.openTutor(ctx || {});
}
function closeLangTutor() { polyPort()?.closeTutor(); }
function sendTutor(text) { return polyPort()?.sendTutor(text); }
/** What the page reads of this group as window.NoemaLangUI.poly and .prod (99zz_rt.js hands them over; the shell's “Ask”, the tests). */
const POLY_API = { runSession: (plan, o = {}) => wordsPorts().runs.session(plan, o), todayLangs, cmpLangs: () => polyPort()?.comparedLangs() || activeLangs() };
const PROD_API = { runProd, openLangTutor, closeLangTutor, sendTutor };
/* ---------- moved from 10_shell.js, 14_screens.js, 50_session.js and 55_lesson.js (lead step): the page shell of the open course is
   src/adapters/lang-legacy/shell.ts (its router, start, home, top bar, the screens' hosts, the runs' doors). The older files left
   and the adapter's modules (rt.<name>, 99zz_rt.js) call it by these names, each a thin door, until they go. ---------- */
const SH = () => window.NoemaShell.area5.now().langShell();
/** The older views by name (VIEWS.aspects …); a Lit view is served before them, VIEWS.home is the shell's home (the files that
    add to the home wrap it). */
const VIEWS = { home: (v, r) => SH().home(v, r) };
const go = hash => SH().go(hash);
const render = () => SH().render();
const restudy = () => SH().restudy();
const applyExplanationLocale = () => SH().applyExplanationLocale();
const buildCourse = data => SH().buildCourse(data);
const explanationLocales = () => SH().explanationLocales();
const facadeProfMap = map => SH().facadeProfMap(map);
const frameMenu = acts => SH().frameMenu(acts);
const railModel = (cid, current, onPick) => SH().railModel(cid, current, onPick);
const courseLang = c => SH().courseLang(c);
const planFor = langs => SH().planFor(langs);
const scopeLangs = () => SH().scopeLangs();
const screenPart = (v, name, cls, options) => SH().screenPart(v, name, cls, options);
const screenEl = (tag, props) => SH().screenEl(tag, props);
const coursePort = () => SH().coursePort();
const langPorts = () => SH().langPorts();
const runSession = (plan, o) => SH().runSession(plan, o);
const runLesson = (nid, langs, o) => SH().runLesson(nid, langs, o);
const stepLabel = n => SH().stepLabel(n);
const lessonLangs = nid => SH().lessonLangs(nid);
/** The course runtime of the page: the frame opens a course with start, the tests read its state. */
window.NoemaLangUI = { titleOf: id => (UI.id === id && UI.C ? courseTitle() : null), start: o => SH().start(o), render, go, toHash, innerHash, FR, UI, addProfiles: map => SH().addProfiles(map), save, foldRemote };
/* ---------- moved from 13_aspects.js, 36_lanes.js and 99z_frame.js (lead step): the names 10_shell.js and 14_screens.js still
   call. The aspects, the lanes, the course's home and the frame's calm style are TS now (src/adapters/lang-legacy/aspects.ts,
   lanes.ts, home.ts; src/ui/screens/languages/lang-frame-home.ts, frame-plain.ts): these hand the old names over to them. ---------- */
const ASPECT_OF_CAT = { phonology: 'sounds', morphology: 'grammar', morphosyntax: 'grammar', syntax: 'grammar', semantics: 'meaning', lexicon: 'meaning', pragmatics: 'use' };
/** The aspect of a grammar function (by its category), or null (14_screens.js langAspects; aspects.ts and grammar.ts through rt). */
const aspectOf = fid => ASPECT_OF_CAT[UI.C.functions[fid]?.category] || null;
/** 14_screens.js COURSE_PORT: the course's port answers these itself (aspects.ts, lanes.ts). */
const searchFold = x => langPorts().course.fold(x), aspectPage = (c, a) => langPorts().course.aspect(c, a);
const lanesModel = () => langPorts().course.lanes(), laneInfo = (c, nid) => langPorts().course.laneInfo(c, nid), laneOpen = (c, nid) => langPorts().course.openStep(c, nid);
/** render() (10_shell.js) asks the frame to tidy a view: every view is a Lit screen that draws the frame's look itself and hands
    its ⋮ through frameMenu; what is left is the strip of languages, hidden with one language studied. → no actions of its own */
function frameTidy() { const sub = FR.host?.querySelector('.lx-subbar'); if (sub) sub.hidden = activeLangs().length < 2; return []; }
/** start() (10_shell.js): the course drawn into the frame keeps its chrome plain (frame-plain.ts). */
const frameWatch = host => NoemaShell.area5.now().framePlain(host);
/** VIEWS.home (10_shell.js), the whole page's map: ⫴ the parallel lanes, a quiet button next to it (two or more languages). */
const lanesButton = () => UI.C.languages.length > 1 ? h('button', { class: 'btn ghost small lx-tolanes', onclick: () => go('#/lanes') }, '⫴ ' + LT('lang.view.lanes')) : null;
