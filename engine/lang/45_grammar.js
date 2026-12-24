/* ---------- grammar: the page of a function in one language, with the same point in the other languages (§6.7, D10) ---------- */
const STATUS_LABEL = new Proxy({}, { get: (o, s) => s === 'realized' ? '' : s === 'periphrastic' ? '≈ ' + LT('lang.gram.periphrastic') : s === 'absent' ? '— ' + LT('lang.gram.absent') : undefined });

/** Content blocks (tools/CONTENT_SPEC.md) — the kinds the grammar files use. Foreign text inside is shown in the language's font and direction. */
function blocks(c, list) {
  const t = s => wordsIn(c, s);
  return (list || []).map(b => {
    const el = block1(c, b, t);
    if (!el || !b) return el;
    const notes = notesSections(b.notes, c, { compact: true }), from = N.familiarFrom(UI.C, b.typology, knowsL(c));   // R1: from the learner's languages · among the languages they learn
    const body = notes.length ? h('div', {}, el, ...notes) : el;
    // D18: a part the learner knows from their native / C1 / C2 languages is folded into one line
    return from.length ? h('details', { class: 'lx-familiar' }, h('summary', {}, '✓ ' + LT('lang.gram.familiarShow', { from: LLIST(from) })), body) : body;
  });
}
function block1(c, b, t) {
  {
    if (b.t === 'p') return h('p', {}, t(b.text));
    if (b.t === 'list') return h(b.ordered ? 'ol' : 'ul', { class: 'lx-list' }, ...(b.items || []).map(x => h('li', {}, t(x))));
    if (b.t === 'table') return h('div', { class: 'lx-compare' }, h('table', {}, b.head ? h('thead', {}, h('tr', {}, ...b.head.map(x => h('th', {}, t(x))))) : null,
      h('tbody', {}, ...(b.rows || []).map(r => h('tr', {}, ...r.map(x => h('td', {}, t(x))))))), b.caption ? h('div', { class: 'tiny' }, b.caption) : null);
    if (b.t === 'callout') return h('div', { class: 'lx-callout k-' + (b.kind || 'key') }, b.title ? h('b', {}, b.title + ' ') : null, t(b.text));
    if (b.t === 'compare') return h('div', { class: 'lx-cmpblk' }, ...(b.items || []).map(it => h('div', {}, h('b', {}, t(it.title)), h('ul', { class: 'lx-list' }, ...(it.points || []).map(x => h('li', {}, mdView(x, { forLang: c, inline: true })))))));   // R2
    if (b.t === 'flow') return h('div', { class: 'lx-flow' }, ...(b.items || []).map((x, i) => [i ? h('span', { class: 'lx-arrow' }, '→') : null, h('span', { class: 'chip' }, t(x))]));
    if (b.t === 'ask') return h('div', { class: 'lx-callout k-tip', 'data-sec': 'ask' }, h('b', {}, (b.title || LE('lang.expl.askYourself')) + ' '), h('ul', { class: 'lx-list' }, ...(b.questions || []).map(x => h('li', {}, t(x)))));
    if (b.t === 'terms') return h('dl', { class: 'lx-parts' }, ...(b.items || []).flatMap(x => [h('dt', {}, x.term), h('dd', {}, t(x.def))]));
    if (b.t === 'reveal') return h('details', { class: 'lx-sec' }, h('summary', {}, b.label), h('p', {}, t(b.text)));
    return b.text ? h('p', {}, t(b.text)) : null;
  }
}
/** Comparison notes (R1): the two sections — from the learner's languages (native first, then C1 / C2) and among the languages they
 *  learn (with the links to them: seeAlso) — and, on request, Claude / Gemini for a native language the course has no note for. Until
 *  the native language is known only the second section. → [element …] */
function notesView(c, notes, fid, seeAlso = []) {
  const all = [...(notes || []), ...((UI.prefs.aiNotes || {})[c + '|' + fid] || [])];
  const nat = nativeL();
  const wantAI = UI.L.settings.aiNotes && NoemaCore.languages.claude.provider(UI.acc);
  const missing = nat && !all.some(n => (n.ai || nat.supported) && (n.for === nat.code || n.for === nat.name)) ? [nat] : [];   // D18: Claude / Gemini may write one for the learner's own language
  const btn = wantAI && fid && missing.length ? h('button', { class: 'btn small', onclick: e => aiNotes(c, fid, missing, e.target) }, '✨ ' + LT('lang.gram.notesFor', { langs: LLIST(missing.map(k => k.name || langName(k.code))) })) : null;
  return contrastView(contrastL(all, c, seeAlso), { fid, tail: btn });
}
/** D18: Claude / Gemini write notes for the learner's languages that the course has none for — only on request, with their key. */
async function aiNotes(c, fid, langsWanted, btn) {
  btn.disabled = true; btn.textContent = '✨ ' + LT('lang.gram.writing');
  try {
    const notes = await NoemaCore.languages.claude.notes(UI.acc, UI.C, UI.L, c, fid,
      langsWanted.map(k => ({ ...(k.code ? { code: k.code } : {}), name: k.name || profileOf(k.code)?.name || langDisplay(k.code) })), { langName: langDisplay(c), native: nativeL() });
    UI.prefs.aiNotes = { ...(UI.prefs.aiNotes || {}), [c + '|' + fid]: [...((UI.prefs.aiNotes || {})[c + '|' + fid] || []), ...notes] }; save();
    btn.replaceWith(...contrastView(N.contrastFor(notes, nativeL()), { compact: true }));
  } catch (e) { btn.disabled = false; btn.textContent = '✨ ' + ((window.NoemaI18n ? NoemaI18n.err(e) : e.message) || LT('lang.gram.failed')); }
}
/** Mixed text: runs of Arabic, Hebrew or Chinese script get their own span (font, direction), the rest stays as it is. */
function wordsIn(c, s) {
  s = String(s ?? '');
  const re = /([֐-׿יִ-ﭏ]+(?:[\s֐-׿יִ-ﭏ]*[֐-׿יִ-ﭏ])?|[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]+(?:[\s؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]*[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿])?|[㐀-鿿豈-﫿　-〿＀-￯]+)/g;
  const out = []; let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const run = m[0], code = /[֐-׿יִ-ﭏ]/.test(run) ? 'he' : /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/.test(run) ? 'ar' : 'zh';
    out.push(UI.C.lang[code] ? word(code, run, { sub: false }) : h('span', { lang: code, dir: code === 'zh' ? 'ltr' : 'rtl' }, run));
    last = m.index + run.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
const firstSentence = s => (String(s || '').match(/^.*?[.!?](\s|$)/) || [s || ''])[0].trim();

/** The same teaching point in every course language: status + the first sentence, each a link to that language's page. */
function acrossLanguages(fid, current, onPick) {
  if (UI.C.languages.length < 2) return null;   // D21: one language studied
  const rows = UI.C.languages.map(c => {
    const g = LX(c).grammar[fid];
    return h('tr', { class: c === current ? 'on' : '' }, h('th', {}, h('button', { class: 'btn ghost small', onclick: () => onPick(c) }, info(c).flag + ' ' + info(c).label)),
      h('td', {}, !g ? h('i', { class: 'tiny' }, LT('lang.state.unprepared')) : [g.status !== 'realized' ? h('span', { class: 'lx-badge reg' }, STATUS_LABEL[g.status]) : null, ' ', wordsIn(c, firstSentence(g.summary))]));
  });
  return h('div', { class: 'lx-compare lx-across' }, h('div', { class: 'tiny' }, '⇄ ' + LT('lang.gram.sameInOthers')), h('table', {}, h('tbody', {}, ...rows)));
}

/** One function in one language: the explanation, the checklist, the traps, sentences of the bank, the other languages. */
function grammarCard(c, fid, { compact = false, onPick = null } = {}) {
  const g = LX(c).grammar[fid], fn = UI.C.functions[fid] || { title: fid };
  if (!g) return h('div', { class: 'lx-card' }, h('h3', {}, fn.title), h('p', { class: 'lx-note' }, '⏳ ' + LT('lang.card.unwrittenIn', { lang: info(c).name })));
  if (fn.category === 'overview') return overviewCard(c, g);
  const k = N.known(UI.C, UI.L, c);
  const ex = N.selectSentences(UI.C, c, { known: k.R, functions: [fid], maxUnknown: 'auto' }).slice(0, compact ? 3 : 8);
  ex.forEach(s => noteNew(c, s.unknown));
  const from = Array.isArray(g.typology) ? N.familiarFrom(UI.C, g.typology, knowsL(c)) : [];
  const asp = typeof aspectOf === 'function' ? aspectOf(fid) : null;
  return h('article', { class: 'lx-card lx-gram' + (asp ? ' lx-asp lx-asp-' + asp : ''), lang: UI.C.explainLang, 'data-fn': fid, 'data-lang': c, 'data-aspect': asp || null },
    h('div', { class: 'lx-cardtop' }, h('h3', {}, info(c).flag, ' ', fn.title), asp ? aspectLabel(fid) : null, g.status !== 'realized' ? h('span', { class: 'lx-badge reg' }, STATUS_LABEL[g.status]) : null),
    from.length ? h('div', { class: 'tiny lx-familiarline' }, '✓ ' + LT('lang.gram.worksAsIn', { from: LLIST(from) })) : null,
    typeof feasibilityBar === 'function' ? feasibilityBar(c, fid, compact) : null,   // P5: the feasibility light (§7.3) and ▶ practise
    h('p', { class: 'lx-summary' }, wordsIn(c, g.summary)),
    ...blocks(c, g.blocks),
    g.procedure?.askYourself?.length ? h('div', { class: 'lx-callout k-tip', 'data-sec': 'ask' }, h('b', {}, '🤔 ' + LT('lang.gram.askYourself') + ' '), h('ol', { class: 'lx-list' }, ...g.procedure.askYourself.map(x => h('li', {}, wordsIn(c, x))))) : null,
    g.traps?.length ? h('div', { class: 'lx-callout k-pitfall' }, h('b', {}, '⚠️ ' + LT('lang.gram.traps') + ' '), h('ul', { class: 'lx-list' }, ...g.traps.map(x => h('li', {}, mdView(x, { forLang: c, inline: true }))))) : null,
    ex.length ? h('details', { class: 'lx-sec', open: compact ? null : true }, h('summary', {}, LT('lang.gram.inSentences') + ' ', h('span', { class: 'tiny' }, LNUM(ex.length))),
      ...ex.map(s => h('div', { class: 'lx-ex' }, h('div', { class: 'lx-extext' }, sentenceView(c, s, s.unknown)), h('div', { class: 'lx-tr' }, s.gloss), s.unknown.length ? h('div', { class: 'tiny' }, '🆕 ', s.unknown.map(l => LX(c).lex[l].lemma + ' = ' + gloss(c, l)).join(' · ')) : h('div', { class: 'tiny' }, '✓ ' + LT('lang.gram.fitsWords'))))) : null,
    ...notesView(c, g.notes, fid, (g.seeAlso || []).filter(x => x.lang !== c)),   // R1: the links to the other course languages sit with their notes
    (g.seeAlso || []).some(x => x.lang === c) ? h('div', { class: 'lx-callout k-key', 'data-sec': 'also' }, h('b', {}, '🔗 ' + LT('lang.gram.seeAlso') + ' '), h('ul', { class: 'lx-list' }, ...g.seeAlso.filter(x => x.lang === c).map(x => h('li', {},
      h('button', { class: 'btn ghost small', onclick: () => go(`#/fn/${encodeURIComponent(x.fn || fid)}/${x.lang}`) }, info(x.lang).flag + ' ' + (UI.C.functions[x.fn || fid]?.title || x.fn)), ' ', x.note ? mdView(x.note, { forLang: c, inline: true }) : '')))) : null,
    acrossLanguages(fid, c, onPick || (x => go(`#/fn/${encodeURIComponent(fid)}/${x}`))),
    polyFnStrip(fid));   // P6: the comparison strip, the compare lane
}

/** Lesson S00: the four types of languages (shared) and this language at a glance (D11). */
function typologyCard() {
  const T = UI.C.data.typology; if (!T) return null;
  return h('article', { class: 'lx-card lx-typology' }, h('h3', {}, '🧬 ' + LE('lang.expl.fourWays')), h('p', {}, T.intro),
    ...T.types.map(t => h('details', { class: 'lx-sec', open: true, 'data-type': t.id }, h('summary', {}, h('b', {}, t.name), ' ', UI.C.languages.filter(c => LX(c).typology === t.id).map(c => info(c).flag).join(' ')),
      h('p', {}, t.summary), t.learnFirst ? h('p', { class: 'tiny' }, '🧭 ' + LE('lang.expl.learnFirst') + ' ', t.learnFirst) : null,
      ...t.examples.map(e => h('div', { class: 'lx-ex' }, h('div', { class: 'lx-extext' }, info(e.lang).flag, ' ', UI.C.lang[e.lang] ? word(e.lang, e.text, { sub: false }) : h('span', { lang: e.lang }, e.text)), e.tr ? h('div', { class: 'lx-tr' }, e.tr) : null, h('div', { class: 'tiny' }, scriptRuns(e.analysis, e.lang)))),
      t.languages ? h('p', { class: 'tiny' }, LE('lang.expl.languages') + ' ', t.languages) : null)),
    T.spectrum ? h('div', { class: 'lx-callout k-key' }, h('b', {}, LE('lang.expl.spectrum') + ' '), T.spectrum) : null,
    ...contrastView(contrastL(T.notes, null)));   // R1: the four types seen from the learner's languages and the ones they learn
}
function overviewCard(c, g) {
  const T = UI.C.data.typology, type = T?.types.find(t => t.id === g.typology?.type);
  const others = UI.C.languages.filter(x => x !== c);
  return h('article', { class: 'lx-card lx-overview', 'data-lang': c },
    h('h3', {}, info(c).flag, ' ', LT('lang.gram.atAGlance', { lang: info(c).name })), h('p', { class: 'lx-summary' }, wordsIn(c, g.summary)),
    h('dl', { class: 'lx-parts' }, ...(g.facts || []).flatMap(f => [h('dt', {}, f.label), h('dd', {}, wordsIn(c, f.value))])),
    h('div', { class: 'lx-callout k-key' }, h('b', {}, LE('lang.expl.type', { type: type?.name || g.typology?.type }) + ' '), wordsIn(c, g.typology?.why), g.typology?.alsoShows ? h('div', { class: 'tiny' }, LE('lang.expl.also') + ' ', wordsIn(c, g.typology.alsoShows)) : null),
    h('h4', {}, '✨ ' + LT('lang.gram.special')),
    h('ul', { class: 'lx-list' }, ...(g.peculiarities || []).map(p => h('li', {}, h('b', {}, p.title), ' — ', wordsIn(c, p.text)))),
    g.pathNote ? h('div', { class: 'lx-callout k-tip' }, h('b', {}, '🛤️ ' + LT('lang.gram.path') + ' '), wordsIn(c, g.pathNote)) : null,
    ...notesView(c, g.notes, 'fn.overview', g.seeAlso || []),
    h('p', {}, h('button', { class: 'btn small', onclick: () => go('#/peculiar/' + c) }, '📚 ' + LT('lang.gram.library', { lang: info(c).name }))),
    learnerView(c),
    others.length ? h('p', { class: 'tiny' }, LT('lang.gram.sameOverview') + ' ', ...others.map(x => h('button', { class: 'btn ghost small', onclick: () => go(`#/fn/fn.overview/${x}`) }, info(x).flag + ' ' + info(x).label))) : null);
}
/** D16 — computed, not written from one point of view: what is new and what is familiar for this learner, from the languages they know. */
function learnerView(c) {
  const knows = knowsL(), r = N.forLearner(UI.C, c, knows);
  if (!r || !knows.length) return null;
  const name = k => langName(k);
  const item = (x, extra) => h('li', {}, h('b', {}, x.p.kind === 'lacks' ? '∅ ' + x.p.title : x.p.title), ' — ', wordsIn(c, x.p.what || ''), extra);
  return h('div', { class: 'lx-forlearner' },
    h('h4', {}, '🧭 ' + LT('lang.gram.newFamiliar')),
    h('p', { class: 'tiny' }, r.unknownLangs.length
      ? LT('lang.gram.computedNoProfile', { langs: LLIST(r.knownProfiles.map(name)) || '—', unknown: LLIST(r.unknownLangs), nNew: r.new.length, nFam: r.familiar.length })
      : LT('lang.gram.computed', { langs: LLIST(r.knownProfiles.map(name)) || '—', nNew: r.new.length, nFam: r.familiar.length })),
    h('details', { class: 'lx-sec', open: true }, h('summary', {}, '✨ ' + LT('lang.gram.newForYou', { n: r.new.length })),
      h('ul', { class: 'lx-list' }, ...r.new.map(x => item(x, x.notes.length ? h('div', { class: 'tiny' }, ...x.notes.map(n => h('div', {}, '↳ ', h('b', {}, n.title + ': '), n.value, n.note ? ' — ' + n.note : ''))) : null)))),
    h('details', { class: 'lx-sec' }, h('summary', {}, '🤝 ' + LT('lang.gram.familiarFromYours', { n: r.familiar.length })),
      h('ul', { class: 'lx-list' }, ...r.familiar.map(x => item(x, h('span', { class: 'tiny' }, ' ' + LT('lang.gram.asIn', { langs: LLIST(x.from.map(name)) })))))));
}
VIEWS.fn = (v, r) => {
  const fid = r.arg, c = r.arg2 && UI.C.lang[r.arg2] ? r.arg2 : UI.lang; if (!UI.C.functions[fid]) return VIEWS.home(v);
  v.append(h('div', { class: 'lx-back' }, h('button', { class: 'btn ghost small', onclick: () => history.length > 1 ? history.back() : go('#/') }, arrowBack() + ' ' + LT('lang.card.back'))),
    h('div', { class: 'row' }, flagRail(null, c, x => go(`#/fn/${encodeURIComponent(fid)}/${x}`))),
    fid === 'fn.overview' ? typologyCard() : null, grammarCard(c, fid));
};

/* ---------- exercises from langcore.exercises (§6.7): choose one, build a sentence ---------- */
function exChoose(it, done) {
  const box = h('div', { class: 'lx-ex lx-exchoose', 'data-kind': it.kind });
  noteNew(it.lang, it.unknown);
  const prompt = it.kind === 'quiz' ? h('div', { class: 'lx-prompt lx-quizq' }, wordsIn(it.lang, it.prompt))
    : it.sentence ? h('div', { class: 'lx-prompt' }, sentenceView(it.lang, LX(it.lang).sentenceById[it.sentence], it.unknown))
    : h('div', { class: 'lx-prompt' }, word(it.lang, it.prompt, { lex: it.lex ? LX(it.lang).lex[it.lex] : null }));
  const opt = o => ['gender', 'word', 'meaning', 'quiz'].includes(it.kind) ? wordsIn(it.lang, o) : word(it.lang, o, { sub: false });
  const opts = it.options.map(o => ({ label: opt(o), ok: o === it.answer }));
  box.append(it.ask ? h('div', { class: 'lx-q' }, it.ask) : null, prompt,
    options(opts, (o, b, wrap) => { b.classList.add(o.ok ? 'right' : 'wrong'); if (!o.ok) markOpts(wrap, i => opts[i].ok);
      box.append(h('div', { class: 'lx-fb ' + (o.ok ? 'ok' : 'bad') }, o.ok ? '✅ ' : '❌ ', wordsIn(it.lang, it.why || it.answer))); done(!!o.ok); }));
  return box;
}
function exBuild(it, done) {
  const X = LX(it.lang), box = h('div', { class: 'lx-ex lx-exbuild', 'data-kind': it.kind });
  if (it.kind === 'transform') box.append(h('div', { class: 'lx-q' }, it.change), h('div', { class: 'lx-prompt' }, word(it.lang, it.source, { sub: false })), h('div', { class: 'tiny' }, it.sourceGloss));
  else box.append(h('div', { class: 'lx-q' }, LT('lang.gram.buildIn', { lang: info(it.lang).name })), h('div', { class: 'lx-prompt lx-meaning' }, it.gloss));
  noteNew(it.lang, it.unknown);
  if ((it.unknown || []).length) box.append(h('div', { class: 'tiny lx-newwords' }, '🆕 ', ...it.unknown.flatMap((l, i) => [i ? ' · ' : '', h('button', { class: 'btn ghost small', onclick: () => wordPopup(it.lang, l) }, X.lex[l].lemma), ' = ' + gloss(it.lang, l)])));
  const built = [], slot = h('div', { class: 'lx-slot', lang: it.lang, dir: X.language.dir }), pool = h('div', { class: 'lx-tiles', lang: it.lang, dir: X.language.dir });
  const join = () => N.joinTokens(built.map(b => ({ t: b.t })), it.join || X.language.tokenJoin);   // it.join: pieces of one word (P5 morph_build)
  const draw = () => { slot.textContent = built.length ? join() + (built.length === it.size ? it.punct : '') : '…'; };
  let over = false;
  const check = () => {
    over = true; const ok = N.checkBuilt(UI.C, it.lang, it, built.map(b => b.t));
    slot.classList.add(ok ? 'right' : 'wrong'); [...pool.children].forEach(b => b.disabled = true);
    box.append(h('div', { class: 'lx-fb ' + (ok ? 'ok' : 'bad') }, ok ? '✅ ' : '❌ ', word(it.lang, it.answers[0], { sub: false }), h('div', { class: 'tiny' }, it.gloss))); done(ok);
  };
  it.tiles.forEach((t, i) => pool.append(h('button', { class: 'lx-tile1', 'data-i': i, onclick: e => { if (over || e.currentTarget.disabled) return; built.push({ t, i }); e.currentTarget.disabled = true; draw(); if (built.length === it.size) check(); } }, t)));
  const undo = h('button', { class: 'btn small ghost', onclick: () => { if (over || !built.length) return; const b = built.pop(); pool.children[b.i].disabled = false; draw(); } }, '⌫');
  const giveUp = h('button', { class: 'btn small ghost', onclick: () => { if (!over) { over = true; slot.classList.add('wrong'); box.append(h('div', { class: 'lx-fb bad' }, '❌ ', word(it.lang, it.answers[0], { sub: false }))); done(false); } } }, LT('lang.ex.showMe'));
  draw(); box.append(slot, pool, h('div', { class: 'row' }, undo, giveUp));
  return box;
}
/** Widgets for item types added by later phases: WIDGETS[it.type] = (it, done) => element. */
const WIDGETS = {};
const exItem = (it, done) => WIDGETS[it.type] ? WIDGETS[it.type](it, done) : it.type === 'build' ? exBuild(it, done) : exChoose(it, done);
