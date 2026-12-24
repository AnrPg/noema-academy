/* ---------- P5 — the grammar lane (docs/LANGUAGES.md §6.3, §6.4, §7.3, §7.5, §8) — P2: the feasibility light, the 📐 lane (home and
   #/grammar/<lang>), practice blocks and the session's grammar step are src/adapters/lang-legacy/grammar.ts and runs.ts
   (lang-gram.ts, lang-run.ts); the exercises themselves are noema-lang-ex (exercises.ts, lang-ex.ts). What stays here, the old
   files still call it: the widgets of the grammar exercises, for the runners of 75_vocab2, 80_poly, 85_prod and 90_script
   (exItem), and toast (95_claude, 98_speech). ---------- */
const explainAttrs = () => ({ lang: UI.C.explainLang, dir: 'ltr' });

/* ---------- widgets (exItem → WIDGETS[it.type]) ---------- */
function fbBox(ok, it) { return h('div', { class: 'lx-fb ' + (ok ? 'ok' : 'bad') }, ok ? '✅ ' : '❌ ', wordsIn(it.lang, it.why || '')); }
function checkRow(onCheck, onReveal) {
  return h('div', { class: 'row lx-checkrow' }, h('button', { class: 'btn primary lx-check', onclick: onCheck }, LT('lang.ex.check') + ' ✓'), h('button', { class: 'btn small ghost lx-reveal', onclick: onReveal }, LT('lang.ex.showMe')));
}
/** A choice inside a sentence or a row: a native select (keyboard and screen readers work), foreign options in their script. */
function selectFor(slot, { foreign, c, label }) {
  const s = h('select', { class: 'lx-sel', 'aria-label': label || LT('lang.ex.choose'), ...(foreign ? { lang: c, dir: dirOf(c) } : explainAttrs()) },
    slot.value == null ? h('option', { value: '' }, '…') : null, ...slot.options.map(o => h('option', { value: o }, foreign && LX(c).language.vowelMarks && UI.prefs.marks === false ? N.stripMarks(c, o) : o)));
  s.value = slot.value ?? '';
  return s;
}
/** A word of a sentence in a widget: font and direction, 🆕 when the learner has not learned it (meaning on hover, its card on tap). */
function unitWord(c, u, unknown) {
  const X = LX(c), isNew = u.l && unknown.includes(u.l), shown = X.language.vowelMarks && UI.prefs.marks === false ? N.stripMarks(c, u.t) : u.t;
  if (!u.l || !X.lex[u.l]) return word(c, u.t, { sub: false });
  return h('span', { class: 'lx-w lx-tok' + (isNew ? ' lx-new' : ''), lang: c, dir: dirOf(c), tabindex: '0', title: (isNew ? '🆕 ' : '') + gloss(c, u.l),
    onclick: e => { e.stopPropagation(); wordPopup(c, u.l); }, onkeydown: e => { if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); wordPopup(c, u.l); } } }, shown);
}
const FOREIGN_SLOTS = it => it.kind === 'agree' || (it.kind === 'gloss' && it.reverse);
WIDGETS.slots = (it, done) => {
  const c = it.lang, X = LX(c), box = h('div', { class: 'lx-ex lx-exslots', 'data-kind': it.kind }), un = it.unknown || [];
  noteNew(c, un);
  box.append(h('div', { class: 'lx-q' }, wordsIn(c, it.ask)));
  if (it.kind === 'analyze') box.append(h('div', { class: 'lx-prompt' }, word(c, it.prompt, { sub: false })), it.fixed ? h('div', { class: 'tiny lx-fixed' }, LT('lang.ex.given') + ' ', it.fixed) : null);
  if (it.kind === 'agree') box.append(h('div', { class: 'lx-src' }, X.sentenceById[it.sentences?.[0]] ? sentenceView(c, X.sentenceById[it.sentences[0]], un) : word(c, it.source, { sub: false })), h('div', { class: 'tiny' }, it.sourceGloss, ' → ', h('b', {}, it.gloss)));
  else if (it.gloss) box.append(h('div', { class: 'tiny lx-tr' }, '“', it.gloss, '”'));
  const sels = [], foreign = FOREIGN_SLOTS(it);
  if (it.layout === 'rows') {
    box.append(h('div', { class: 'lx-dims' }, ...it.units.map(u => { const s = selectFor(u.slot, { foreign: false, c, label: u.label }); sels.push(s); return h('label', { class: 'lx-dim' }, h('span', { class: 'lx-dimlabel' }, u.label), s); })));
  } else {
    const line = h('div', { class: 'lx-units', lang: c, dir: dirOf(c) });
    let last = null;
    for (const u of it.units) {
      if (u.p) { if (last) last.querySelector('.lx-unitw')?.append(h('span', { lang: c }, u.t)); continue; }
      const col = h('div', { class: 'lx-unit' + (u.trigger ? ' lx-trigger' : '') + (u.pre ? ' lx-pre' : '') });
      col.append(h('div', { class: 'lx-unitw' }, u.trigger ? [h('s', { lang: c }, u.from), ' → '] : null, unitWord(c, u, un), u.pre ? h('span', { class: 'tiny' }, '‑') : null));
      if (u.slot) { const s = selectFor(u.slot, { foreign, c, label: u.t }); sels.push(s); col.append(s); }
      else if (u.gloss) col.append(h('div', { class: 'lx-ugloss', ...explainAttrs() }, u.gloss));
      line.append(col); last = col;
    }
    box.append(line);
  }
  if (it.kind === 'gloss' && !it.reverse) box.append(h('div', { class: 'tiny lx-legend' }, legend(it)));
  let over = false;
  const finish = (ok, shown) => {
    over = true; sels.forEach(s => s.disabled = true);
    it.given = sels.map(s => s.value); box.dataset.given = JSON.stringify(it.given);
    box.querySelector('.lx-checkrow')?.remove();
    box.append(fbBox(ok, it)); done(ok);
  };
  const check = () => {
    if (over) return;
    const r = N.checkSlots(it, sels.map(s => s.value));
    sels.forEach((s, i) => s.classList.add(r.wrong.includes(i) ? 'wrong' : 'right'));
    finish(r.ok);
  };
  const reveal = () => {
    if (over) return;
    const want = it.combos ? it.combos[0] : it.units.filter(u => u.slot).map(u => u.slot.answer[0]);
    sels.forEach((s, i) => { if (s.value !== want[i]) s.classList.add('wrong'); s.value = want[i]; s.classList.add('shown'); });
    finish(false);
  };
  box.append(checkRow(check, reveal));
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'SELECT') { e.preventDefault(); check(); } });
  setTimeout(() => sels[0]?.focus(), 30);
  return box;
};
/** The tags of a gloss line, spelled out (ACC = accusative …). */
function legend(it) {
  const tags = uniq(it.units.filter(u => u.slot).flatMap(u => u.slot.options).flatMap(o => o.split('.').slice(1))).filter(t => /^[A-Z0-9]+$/.test(t));
  // the names of the gloss tags are langcore's (N.TAG_LABEL, keys lc.expl.tag.<TAG>): one list of tags and words for the whole module
  const lab = t => Object.prototype.hasOwnProperty.call(N.TAG_LABEL || {}, t) ? N.TAG_LABEL[t] : t;
  return tags.length ? '🔤 ' + tags.map(t => `${t} = ${lab(t)}`).join(' · ') : '';
}
/* paradigm: a table with hidden cells */
WIDGETS.table = (it, done) => {
  const c = it.lang, X = LX(c), box = h('div', { class: 'lx-ex lx-extable', 'data-kind': it.kind }), sels = [];
  box.append(h('div', { class: 'lx-q' }, wordsIn(c, it.ask)), h('div', { class: 'lx-prompt' }, word(c, it.prompt, { lex: X.lex[it.lex] })), h('div', { class: 'tiny lx-tr' }, gloss(c, it.lex)));
  const rows = it.rows.map(r => {
    let cell;
    if (r.hidden) { const s = selectFor({ options: r.options }, { foreign: true, c, label: r.label }); sels.push(s); cell = s; }
    else cell = word(c, r.form, { sub: false });
    return h('tr', {}, h('th', { scope: 'row' }, r.label), h('td', {}, cell));
  });
  box.append(h('div', { class: 'lx-ptab' }, h('table', {}, h('tbody', {}, ...rows))));
  let over = false;
  const finish = ok => { over = true; sels.forEach(s => s.disabled = true); it.given = sels.map(s => s.value); box.dataset.given = JSON.stringify(it.given); box.querySelector('.lx-checkrow')?.remove(); box.append(fbBox(ok, it)); done(ok); };
  const check = () => { if (over) return; const r = N.checkTable(it, sels.map(s => s.value)); sels.forEach((s, i) => s.classList.add(r.wrong.includes(i) ? 'wrong' : 'right')); finish(r.ok); };
  const reveal = () => { if (over) return; it.rows.filter(r => r.hidden).forEach((r, i) => { if (sels[i].value !== N.nfc(r.form)) sels[i].classList.add('wrong'); sels[i].value = N.nfc(r.form); sels[i].classList.add('shown'); }); finish(false); };
  box.append(checkRow(check, reveal));
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'SELECT') { e.preventDefault(); check(); } });
  setTimeout(() => sels[0]?.focus(), 30);
  return box;
};
/* proofread: tap the wrong word, then choose the right form */
WIDGETS.proofread = (it, done) => {
  const c = it.lang, X = LX(c), box = h('div', { class: 'lx-ex lx-exproof', 'data-kind': it.kind }), un = it.unknown || [];
  noteNew(c, un);
  box.append(h('div', { class: 'lx-q' }, LT('lang.ex.proofAsk')), h('div', { class: 'tiny lx-tr' }, '“', it.gloss, '”'));
  const line = h('div', { class: 'lx-proofline', lang: c, dir: dirOf(c) }), sp = X.language.tokenJoin !== 'none';
  let over = false, at = null;
  const btns = it.units.map((u, i) => u.p ? h('span', { lang: c }, u.t) : h('button', { class: 'lx-pword' + (u.l && un.includes(u.l) ? ' lx-new' : ''), lang: c, 'data-i': i, title: u.l && un.includes(u.l) ? '🆕 ' + gloss(c, u.l) : '', onclick: () => pick(i) },
    X.language.vowelMarks && UI.prefs.marks === false ? N.stripMarks(c, u.t) : u.t));
  btns.forEach((b, i) => line.append(i && sp && !it.units[i].p ? ' ' : '', b));
  box.append(line);
  const end = (ok, at2, fix) => {
    over = true; btns.forEach(b => { if (b.tagName === 'BUTTON') b.disabled = true; });
    it.given = { at: at2, fix }; box.dataset.given = JSON.stringify(it.given);
    box.querySelector('.lx-checkrow')?.remove(); box.append(fbBox(ok, it)); done(ok);
  };
  function pick(i) {
    if (over || at != null) return;
    at = i;
    if (i !== it.wrongAt) { btns[i].classList.add('wrong'); btns[it.wrongAt].classList.add('right'); return end(false, i, null); }
    btns[i].classList.add('found');
    const opts = it.fix.options.map(o => ({ label: word(c, o, { sub: false }), v: o, ok: it.fix.accept.includes(N.nfc(o)) }));
    box.insertBefore(h('div', { class: 'lx-q' }, LT('lang.ex.rightForm')), box.querySelector('.lx-checkrow'));
    box.insertBefore(options(opts, (o, b, wrap) => { const r = N.checkProofread(it, i, o.v); b.classList.add(r.ok ? 'right' : 'wrong'); if (!r.ok) markOpts(wrap, j => opts[j].ok); end(r.ok, i, o.v); }), box.querySelector('.lx-checkrow'));
    setTimeout(() => box.querySelector('.lx-opts .lx-opt')?.focus(), 30);
  }
  box.append(h('div', { class: 'row lx-checkrow' }, h('button', { class: 'btn small ghost lx-reveal', onclick: () => { if (over) return; btns[it.wrongAt].classList.add('right'); end(false, null, null); } }, LT('lang.ex.showMe'))));
  setTimeout(() => btns.find(b => b.tagName === 'BUTTON')?.focus(), 30);
  return box;
};
/* contrast: a meaning → which of the sentences says it, with the reason */
WIDGETS.contrast = (it, done) => {
  const c = it.lang, box = h('div', { class: 'lx-ex lx-excontrast', 'data-kind': it.kind });
  noteNew(c, it.unknown);
  const opts = it.options.map(o => ({ label: word(c, o, { sub: false }), ok: o === it.answer, v: o }));
  box.append(h('div', { class: 'lx-q' }, it.ask), h('div', { class: 'lx-prompt lx-meaning', ...explainAttrs() }, '“', it.prompt, '”'),
    options(opts, (o, b, wrap) => { b.classList.add(o.ok ? 'right' : 'wrong'); if (!o.ok) markOpts(wrap, i => opts[i].ok); it.given = o.v; box.append(fbBox(!!o.ok, it)); done(!!o.ok); }));
  return box;
};
/* morph_build and combine: tiles, as when building a sentence */
WIDGETS.morph = (it, done) => {
  const box = exBuild({ ...it, type: 'build' }, done); box.dataset.kind = 'morph';
  const q = box.querySelector('.lx-q'); if (q) q.textContent = LT('lang.ex.morphAsk');
  const p = box.querySelector('.lx-prompt'); if (p) { p.innerHTML = ''; p.append(...wordsIn(it.lang, it.gloss)); }
  return box;
};
WIDGETS.combine = (it, done) => {
  const c = it.lang, X = LX(c), box = exBuild({ ...it, type: 'build' }, done); box.dataset.kind = 'combine';
  const q = box.querySelector('.lx-q'); if (q) q.textContent = LT('lang.ex.combineAsk', { connector: it.connector, gloss: it.connectorGloss });
  const srcs = h('ol', { class: 'lx-list lx-sources' }, ...(it.sentences || []).slice(0, 2).map((id, i) => h('li', {}, X.sentenceById[id] ? sentenceView(c, X.sentenceById[id], it.unknown || []) : word(c, it.sources[i], { sub: false }), h('div', { class: 'tiny' }, it.sourceGlosses?.[i] || ''))));
  q?.after(srcs);
  return box;
};

function toast(msg) { document.querySelector('.lx-toast')?.remove(); const t = h('div', { class: 'lx-toast', role: 'status' }, msg); document.body.append(t); setTimeout(() => t.remove(), 3500); }

/* ---------- the doors into the ported lane and runs (10_shell.js home: grammarLaneHome; the browser suites: NoemaLangUI.grammar) ---------- */
/** On the home: per language, what the open lessons teach and what can be practised now (lang-gram.ts noema-lang-glane). */
function grammarLaneHome() { const e = screenEl('noema-lang-glane', { port: langPorts().grammar }); e.classList.add('lx-glane'); return e; }
Object.assign(window.NoemaLangUI, { grammar: {
  runPractice: (items, o) => langPorts().runs.practice(items, o),
  practiseFn: (c, fid) => langPorts().runs.practiseFn(c, fid),
  practiseMixed: c => langPorts().runs.practiseMixed(c),
  grammarLaneHome,
  sessionGrammarItems: plan => [...langPorts().runs.grammarItems(plan)],
  runSession } });
