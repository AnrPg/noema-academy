/* ---------- P6 — the polyglot layer (docs/LANGUAGES.md §6.6, §8, §9) ----------
   Widgets of the five polyglot exercise types, the word card's bridges (“across your languages”), the strips on the flag card and the function page, today's languages
   on the home. Every answer comes from langcore (N.polyItems, N.bridges, N.compareFn): stored data only. */
const RTL_CODES = ['ar', 'he', 'fa', 'ur', 'yi', 'ps', 'sd', 'ug', 'dv', 'ku-Arab'];
const dirOf = code => UI.C.lang[code] ? (LX(code).language.dir || 'ltr') : RTL_CODES.includes(code) ? 'rtl' : 'ltr';
const flagName = c => [info(c).flag, ' ', info(c).label];
/** A word of a language outside the course (the learner's), with its language and direction. */
const otherWord = (code, text) => h('span', { class: 'lx-w lx-ow', lang: code, dir: dirOf(code) }, text);
const BRIDGE_SIGN = { cognate: '🌉', loan: '🔁', falseFriend: '⚠️' };
const BRIDGE_LABEL = new Proxy({}, { get: (o, k) => typeof k === 'string' && BRIDGE_SIGN[k] ? BRIDGE_SIGN[k] + ' ' + LT('lang.poly.bridge.' + k) : undefined });   // lang.poly.bridge.<kind>
const VIA_LABEL = new Proxy({}, { get: (o, k) => ['root', 'etymology', 'source', 'pitfall'].includes(k) ? LT('lang.poly.via.' + k) : undefined });   // lang.poly.via.<via>
/** “A and B” (English as the course always wrote it: “A and B and C”), a conjunction list in the UI locale otherwise. */
const LAND = items => window.NoemaI18n && NoemaI18n.locale !== 'en' ? NoemaI18n.fmt.list(items.map(String)) : items.join(' and ');   // i18n-ignore (English as before)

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

/* ---------- widgets (it, done) → element (docs/LANGUAGES.md §6.6) ---------- */
WIDGETS.which_language = (it, done) => {
  const box = h('div', { class: 'lx-ex lx-exwhich', 'data-kind': 'which' });
  const shown = it.sentence ? sentenceView(it.lang, LX(it.lang).sentenceById[it.sentence], it.unknown)
    : it.roman ? h('span', { class: 'lx-w lx-roman', lang: it.lang + '-Latn', dir: 'ltr' }, it.prompt) : word(it.lang, it.prompt, { sub: false });
  const holder = h('div', { class: 'lx-prompt lx-hidecol' }, shown);   // the colour of a language would give the answer away until it is given
  const opts = it.options.map(c => ({ label: h('span', { class: 'lx-langopt', 'data-lang': c }, ...flagName(c)), ok: c === it.answer }));
  box.append(h('div', { class: 'lx-q' }, LT(it.sentence ? 'lang.poly.whichSentence' : 'lang.poly.whichWord')), holder,
    options(opts, (o, b, wrap) => {
      b.classList.add(o.ok ? 'right' : 'wrong'); if (!o.ok) markOpts(wrap, i => opts[i].ok); holder.classList.remove('lx-hidecol');
      const lx = it.lex && LX(it.lang).lex[it.lex];
      box.append(h('div', { class: 'lx-fb ' + (o.ok ? 'ok' : 'bad') }, o.ok ? '✅ ' : '❌ ', ...flagName(it.answer), ': ', lx ? word(it.lang, lx.lemma, { lex: lx }) : null, ' — ', it.gloss,
        it.pair ? h('div', { class: 'tiny' }, '⇄ ' + LT('lang.poly.pairNote')) : null));
      done(!!o.ok);
    }));
  return box;
};
const lexWord = (c, id, sub = false) => { const lx = LX(c).lex[id]; return word(c, lx.lemma, { lex: sub ? lx : null, sub }); };
WIDGETS.cognate_bridge = (it, done) => {
  const box = h('div', { class: 'lx-ex lx-exbridge', 'data-kind': it.kind });
  if (it.kind === 'false_friend') {
    const opts = it.pairs.map((p, i) => ({ label: h('span', { class: 'lx-pair' }, info(p.a.lang).flag, ' ', lexWord(p.a.lang, p.a.lex), ' ⇄ ', info(p.b.lang).flag, ' ', lexWord(p.b.lang, p.b.lex)), ok: i === it.answer }));
    box.append(h('div', { class: 'lx-q' }, LT('lang.poly.falseFriendAsk')),
      options(opts, (o, b, wrap) => {
        b.classList.add(o.ok ? 'right' : 'wrong'); if (!o.ok) markOpts(wrap, i => opts[i].ok);
        box.append(h('div', { class: 'lx-fb ' + (o.ok ? 'ok' : 'bad') }, o.ok ? '✅ ' : '❌ ', wordsIn(it.lang, it.why || ''),
          h('ul', { class: 'lx-list tiny' }, ...it.pairs.map(p => h('li', {}, lexWord(p.a.lang, p.a.lex), ' = ', gloss(p.a.lang, p.a.lex), ' · ', lexWord(p.b.lang, p.b.lex), ' = ', gloss(p.b.lang, p.b.lex))))));
        done(!!o.ok);
      }));
    return box;
  }
  const prompt = it.kind === 'known'
    ? h('div', { class: 'lx-prompt' }, h('span', { class: 'tiny' }, capFirst(langName(it.other.code)) + ' '), otherWord(it.other.code, it.other.word))
    : h('div', { class: 'lx-prompt' }, info(it.from).flag, ' ', lexWord(it.from, it.lex, true), h('div', { class: 'tiny' }, gloss(it.from, it.lex)));
  const q = it.kind === 'known' ? LT('lang.poly.knownAsk', { other: langName(it.other.code), lang: info(it.lang).name }) : LT('lang.poly.relatedAsk', { lang: info(it.lang).name });
  const opts = it.options.map(id => ({ label: lexWord(it.lang, id), ok: id === it.answer }));
  box.append(h('div', { class: 'lx-q' }, q), prompt, options(opts, (o, b, wrap) => {
    b.classList.add(o.ok ? 'right' : 'wrong'); if (!o.ok) markOpts(wrap, i => opts[i].ok);
    box.append(h('div', { class: 'lx-fb ' + (o.ok ? 'ok' : 'bad') }, o.ok ? '✅ ' : '❌ ', lexWord(it.lang, it.answer, true), ' — ', gloss(it.lang, it.answer), ' ',
      it.kind !== 'known' && BRIDGE_LABEL[it.bridge] ? h('span', { class: 'lx-badge ctx' }, BRIDGE_LABEL[it.bridge]) : it.bridge === 'falseFriend' ? h('span', { class: 'lx-badge ctx' }, BRIDGE_LABEL.falseFriend) : null,
      it.why ? h('div', { class: 'tiny' }, wordsIn(it.lang, it.why)) : null));
    done(!!o.ok);
  }));
  return box;
};
/** Tiles to build a sentence (the core of exBuild): → {el, check} */
function tileBuilder(it, onDone) {
  const X = LX(it.lang), built = [], slot = h('div', { class: 'lx-slot', lang: it.lang, dir: X.language.dir }), pool = h('div', { class: 'lx-tiles', lang: it.lang, dir: X.language.dir });
  const draw = () => { slot.textContent = built.length ? N.joinTokens(built.map(b => ({ t: b.t })), X.language.tokenJoin) + (built.length === it.size ? it.punct : '') : '…'; };
  let over = false;
  const finish = ok => { over = true; slot.classList.add(ok ? 'right' : 'wrong'); [...pool.children].forEach(b => b.disabled = true); onDone(ok); };
  it.tiles.forEach((t, i) => pool.append(h('button', { class: 'lx-tile1', 'data-i': i, onclick: e => { if (over || e.currentTarget.disabled) return; built.push({ t, i }); e.currentTarget.disabled = true; draw(); if (built.length === it.size) finish(N.checkBuilt(UI.C, it.lang, it, built.map(b => b.t))); } }, t)));
  const undo = h('button', { class: 'btn small ghost', onclick: () => { if (over || !built.length) return; const b = built.pop(); pool.children[b.i].disabled = false; draw(); } }, '⌫');
  const giveUp = h('button', { class: 'btn small ghost', onclick: () => { if (!over) finish(false); } }, LT('lang.ex.showMe'));
  draw();
  return h('div', {}, slot, pool, h('div', { class: 'row' }, undo, giveUp));
}
WIDGETS.parallel_translate = (it, done) => {
  const box = h('div', { class: 'lx-ex lx-exparallel', 'data-kind': 'parallel' }), XF = LX(it.from);
  noteNew(it.from, it.unknownFrom); noteNew(it.lang, it.unknown);
  box.append(h('div', { class: 'lx-q' }, LT('lang.poly.saySame', { from: flagName(it.from).join(''), to: flagName(it.lang).join('') })),
    h('div', { class: 'lx-prompt' }, sentenceView(it.from, XF.sentenceById[it.source], it.unknownFrom)),
    h('details', { class: 'lx-hint' }, h('summary', { class: 'tiny' }, LT('lang.poly.theMeaning')), h('div', { class: 'lx-tr' }, it.gloss)));
  if ((it.unknown || []).length) box.append(h('div', { class: 'tiny lx-newwords' }, '🆕 ', ...it.unknown.flatMap((l, i) => [i ? ' · ' : '', h('button', { class: 'btn ghost small', onclick: () => wordPopup(it.lang, l) }, LX(it.lang).lex[l].lemma), ' = ' + gloss(it.lang, l)])));
  box.append(tileBuilder(it, ok => {
    box.append(h('div', { class: 'lx-fb ' + (ok ? 'ok' : 'bad') }, ok ? '✅ ' : '❌ ', sentenceView(it.lang, LX(it.lang).sentenceById[it.sentence], it.unknown), h('div', { class: 'tiny' }, it.gloss)));
    done(ok);
  }));
  return box;
};
WIDGETS.parallel_align = (it, done) => {
  const box = h('div', { class: 'lx-ex lx-exalign', 'data-kind': 'align' }), pv = it.langs[0];
  Object.entries(it.unknown || {}).forEach(([c, u]) => noteNew(c, u));
  const btns = {}, status = h('div', { class: 'lx-q lx-alignq' });
  let r = -1, mistakes = 0, over = false, need = [], found = new Set();
  const tokText = (c, t) => LX(c).language.vowelMarks && UI.prefs.marks === false ? N.stripMarks(c, t) : t;
  const lines = it.langs.map(c => {
    const X = LX(c), s = X.sentenceById[it.sentences[c]], sp = X.language.tokenJoin !== 'none'; btns[c] = {};
    const parts = s.tokens.map((t, i) => {
      if (t.p) return h('span', { class: 'lx-apunct', lang: c }, t.t);
      const b = h('button', { class: 'lx-atok', lang: c, dir: X.language.dir || 'ltr', 'data-i': i, onclick: () => pick(c, i, b) }, tokText(c, t.t));
      btns[c][i] = b; return b;
    });
    return h('div', { class: 'lx-aline', 'data-lang': c, lang: c, dir: X.language.dir || 'ltr' }, h('span', { class: 'lx-aflag', title: info(c).label }, info(c).flag),
      ...parts.flatMap((p, i) => i && sp && !/^[.,!?;:،؟。，！？、)」]/.test(p.textContent) ? [' ', p] : [p]));
  });
  const show = () => {
    r++;
    for (const c of it.langs) for (const b of Object.values(btns[c])) b.classList.remove('lx-focus');
    lines.forEach(l => l.classList.remove('lx-skip'));
    if (r >= it.rows.length) return finish();
    const row = it.rows[r], pb = btns[pv][row.pivot]; pb.classList.add('lx-focus');
    need = Object.keys(row.hits); found = new Set();
    it.langs.forEach((c, i) => { if (c !== pv && !need.includes(c)) lines[i].classList.add('lx-skip'); });
    status.textContent = LT('lang.poly.alignStep', { i: r + 1, n: it.rows.length, word: pb.textContent, langs: LAND(need.map(c => info(c).name)) });
  };
  const pick = (c, i, b) => {
    if (over || r < 0 || r >= it.rows.length || c === pv || !need.includes(c) || found.has(c)) return;
    const row = it.rows[r];
    if (row.hits[c].includes(i)) { b.classList.add('right'); b.dataset.row = r + 1; found.add(c); if (found.size === need.length) { btns[pv][row.pivot].classList.add('right'); btns[pv][row.pivot].dataset.row = r + 1; setTimeout(show, 200); } }
    else { mistakes++; b.classList.add('wrong'); setTimeout(() => b.classList.remove('wrong'), 600); status.textContent = LT('lang.poly.alignWrong', { word: btns[pv][row.pivot].textContent, gloss: row.gloss }); }
  };
  const finish = () => {
    if (over) return; over = true; status.textContent = '';
    const ok = mistakes === 0;
    box.append(h('div', { class: 'lx-fb ' + (ok ? 'ok' : 'bad') }, ok ? '✅ ' + LT('lang.poly.allMatched') : '❌ ' + LT('lang.poly.wrongTaps', { n: mistakes }), h('div', { class: 'tiny' }, it.gloss),
      h('ul', { class: 'lx-list tiny' }, ...it.rows.map(row => h('li', {}, h('b', {}, row.gloss), ': ', ...it.langs.flatMap(c => {
        const s = LX(c).sentenceById[it.sentences[c]], is = c === pv ? [row.pivot] : row.hits[c] || [];
        return is.length ? [info(c).flag, ' ', word(c, is.map(i => tokText(c, s.tokens[i].t)).join(' '), { sub: false }), ' '] : [];
    }))))));
    done(ok);
  };
  const giveUp = h('button', { class: 'btn small ghost', onclick: () => { if (over) return; mistakes++; for (let j = Math.max(r, 0); j < it.rows.length; j++) for (const [c, is] of Object.entries(it.rows[j].hits)) is.forEach(i => btns[c][i].classList.add('right')); finish(); } }, LT('lang.ex.showMe'));
  box.append(h('div', { class: 'lx-q' }, LT('lang.poly.alignAsk', { n: it.langs.length })), h('div', { class: 'lx-align' }, ...lines), status, h('div', { class: 'row' }, giveUp));
  show();
  return box;
};
WIDGETS.compare_rule = (it, done) => {
  const box = h('div', { class: 'lx-ex lx-excompare', 'data-kind': it.kind }), picks = it.statements.map(() => new Set());
  let over = false;
  const check = h('button', { class: 'btn primary small lx-check', disabled: true }, LT('lang.ex.check'));
  const rows = it.statements.map((st, i) => {
    const chips = it.langs.map(c => h('button', { class: 'chip lx-bucket', 'data-lang': c, 'aria-pressed': 'false', title: info(c).label, onclick: e => {
      if (over) return; const set = picks[i], b = e.currentTarget;
      if (!it.multi) { set.clear(); b.parentNode.querySelectorAll('.lx-bucket').forEach(x => { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); }); }
      if (set.has(c)) { set.delete(c); b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); } else { set.add(c); b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); }
      check.disabled = picks.some(p => !p.size);
    } }, info(c).flag, ' ', c.toUpperCase()));
    return h('div', { class: 'lx-stmt', 'data-i': i }, h('div', { class: 'lx-stmttext' }, wordsIn(it.lang, st.text)), h('div', { class: 'row lx-buckets' }, ...chips));
  });
  check.onclick = () => {
    if (over) return; over = true; let all = true;
    it.statements.forEach((st, i) => {
      const ok = st.holds.length === picks[i].size && st.holds.every(c => picks[i].has(c)); if (!ok) all = false;
      rows[i].classList.add(ok ? 'right' : 'wrong');
      if (!ok) rows[i].append(h('div', { class: 'tiny' }, '→ ', ...st.holds.flatMap(c => [info(c).flag, ' ', info(c).label, ' '])));
    });
    box.append(h('div', { class: 'lx-fb ' + (all ? 'ok' : 'bad') }, all ? '✅ ' : '❌ ', it.title, h('div', { class: 'tiny' }, wordsIn(it.lang, it.why || ''))));
    done(all);
  };
  box.append(h('div', { class: 'lx-q' }, LT(it.kind === 'whose' ? 'lang.poly.whoseAsk' : 'lang.poly.holdsAsk', { title: it.title })), ...rows, h('div', { class: 'row' }, check));
  return box;
};

/* ---------- the word card: across your languages (§8) ---------- */
function polyWordExtras(c, lid) {
  const bs = N.bridgesOf(UI.C, c, lid), kl = N.knownLinks(UI.C, c, lid, knowsL());
  if (!bs.length && !kl.length) return null;
  return h('details', { class: 'lx-sec lx-bridges', open: true }, h('summary', {}, '🌐 ' + LT('lang.frame.across'), h('span', { class: 'tiny' }, ' ' + LNUM(bs.length + kl.length))),
    h('ul', { class: 'lx-list' },
      ...bs.map(b => h('li', { class: b.kind === 'falseFriend' ? 'lx-ff' : null, 'data-kind': b.kind, 'data-lang': b.other.lang },
        h('span', { class: 'lx-badge ctx' }, BRIDGE_LABEL[b.kind]), ' ', info(b.other.lang).flag, ' ',
        h('button', { class: 'btn ghost small', onclick: () => wordPopup(b.other.lang, b.other.lex) }, lexWord(b.other.lang, b.other.lex)), ' — ', gloss(b.other.lang, b.other.lex), ' ',
        ...b.via.map(x => h('span', { class: 'lx-badge reg' }, VIA_LABEL[x] || x)),
        b.note ? h('div', { class: 'tiny' }, wordsIn(c, b.note)) : null)),
      ...kl.map(x => h('li', { 'data-kind': 'known', 'data-for': x.code, class: x.kind === 'falseFriend' ? 'lx-ff' : null },
        h('span', { class: 'lx-badge ctx' }, x.kind === 'falseFriend' ? BRIDGE_LABEL.falseFriend : x.kind === 'compare' ? '≈ ' + LT('lang.poly.compareBadge') : '🔗 ' + LT('lang.poly.linked')), ' ', h('b', {}, capFirst(langName(x.code))), ' ', otherWord(x.code, x.word),
        h('div', { class: 'tiny' }, wordsIn(c, x.note))))));
}
/** The bridges among the words of one concept (under the flag card's ⇄ table) and the way to the compare lane. */
function polyConceptStrip(cid) { return polyEl('noema-lang-polystrip', { concept: cid }); }   // src/ui/screens/languages/lang-poly.ts
/** Under a function page: its typological values in every course language (the comparison strip), folded. */
function polyFnStrip(fid) {
  const cf = N.compareFn(UI.C, fid, UI.C.languages); if (cf.langs.length < 2) return null;
  return h('details', { class: 'lx-sec lx-fnstrip' }, h('summary', {}, '⇄ ' + LT('lang.poly.sideBySide') + ' ', h('span', { class: 'tiny' }, LT('lang.poly.features', { n: cf.features.length }))),
    cf.features.length ? stripTable(cf) : null,
    h('div', { class: 'row' }, h('button', { class: 'btn ghost small', onclick: () => go('#/cmp/fn/' + encodeURIComponent(fid)) }, '⇄ ' + LT('lang.poly.inLane')),
      h('button', { class: 'btn ghost small', onclick: () => go('#/poly/compare_rule/' + encodeURIComponent(fid)) }, '⚖️ ' + LT('lang.poly.drill.compare_rule'))));
}
function stripTable(cf) {
  return h('div', { class: 'lx-compare lx-strip' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, ''), ...cf.langs.map(c => h('th', { 'data-lang': c }, ...flagName(c))))),
    h('tbody', {}, h('tr', {}, h('th', {}, LT('lang.poly.status')), ...cf.rows.map(r => h('td', {}, r.status === 'realized' ? '✓ ' + LT('lang.poly.ownForm') : STATUS_LABEL[r.status] || r.status))),
      ...cf.features.map(f => {
        const vals = cf.langs.map(c => f.values[c]?.value || null), differ = new Set(vals.filter(Boolean)).size > 1;
        return h('tr', { class: differ ? 'lx-differs' : null }, h('th', {}, f.title), ...cf.langs.map(c => h('td', { title: f.values[c]?.from === 'profile' ? LT('lang.poly.fromProfile') : '' }, f.values[c] ? f.values[c].title : h('i', { class: 'tiny' }, LT('lang.poly.unknown')))));
      }))));
}

/* ---------- the ⇄ compare lane and the 🏋️ polyglot drills: Lit screens (src/ui/screens/languages/lang-poly.ts, their models in
   src/adapters/lang-legacy/polyprod.ts). What stays here is for the older views of other files: the home's polyglot part, the
   word card's bridges, the function page's strip and the polyglot widgets (exItem), until their ports. ---------- */
/** The languages compared (the tests read them; the lane keeps them in UI.prefs.cmpLangs). */
const cmpLangs = () => { const act = activeLangs(), p = (UI.prefs.cmpLangs || []).filter(c => act.includes(c)); return p.length >= 2 ? p : act; };
/** The ports of this group's screens (the legacy adapter, src/adapters/lang-legacy/polyprod.ts). */
const polyPort = () => window.NoemaShell?.area5?.now()?.langPorts().polyprod || null;
/** A screen element of this group made by an older view: this group's port and the course's (the words). */
function polyEl(tag, props = {}) {
  const e = document.createElement(tag);
  Object.assign(e, { port: polyPort(), course: coursePort(), ...props });
  return e;
}

window.NoemaLangUI.poly = { runSession, todayLangs, polyWordExtras, cmpLangs };
