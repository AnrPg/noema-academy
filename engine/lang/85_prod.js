/* ---------- P7 — production and reading (docs/LANGUAGES.md §6.5, §8 Tutor): the production widgets ----------
   ✍️ Writing lane: translate (tiles → typed; the stored sentence, its alts and every spelling the form index reads as the same
   words are accepted — anything else goes to the AI, labelled "AI-judged"), rewrite / expand, guided writing with a rubric,
   numbers / clock / date, register and dialogue turns. 📖 Reading lane: graded texts from the bank, tap-to-gloss, questions
   from the stored glosses; a new text by the AI only after the tokenizer accepted every sentence. 🎓 The tutor in a language.
   Every AI call uses the learner's own key on this device (NoemaLLM); its text is tokenized and checked against the form index. */

/* ---------- the AI: availability, the key, the label ---------- */
const aiVendor = () => { try { return window.NoemaLLM?.pick?.(UI.acc) || null; } catch (e) { return null; } };
const chatLangOf = () => UI.prefs.chatLang || UI.C.explainLang;
const aiBadge = (txt = '🤖 ' + LT('lang.prod.aiJudged')) => h('span', { class: 'lx-badge lx-ai', title: LT('lang.prod.aiJudgedTitle') }, txt);
/** How to add a key — shown wherever an AI button cannot work yet. The Gemini key is stored on this device only. */
function keyHelp(onSaved) {
  const inp = h('input', { class: 'noema-input lx-keyin', type: 'password', placeholder: LT('lang.prod.keyPlaceholder'), autocomplete: 'off', 'aria-label': LT('lang.prod.keyLabel') });
  const box = h('div', { class: 'lx-callout k-tip lx-keyhelp' },
    h('b', {}, '🔑 ' + LT('lang.prod.keyNeeded') + ' '),
    ...LTE('lang.prod.keyHow', { link: h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener' }, 'aistudio.google.com/apikey') }),   // i18n-ignore (a URL)
    h('div', { class: 'row' }, inp, h('button', { class: 'btn small primary', onclick: () => {
      const v = inp.value.trim(); if (!v) return inp.focus();
      try { window.Noema?.geminiKey ? Noema.geminiKey.set(UI.acc, v) : NoemaCore.storage.kv.set('noema-device:geminiKey:' + UI.acc, v); } catch (e) { }
      box.replaceWith(h('div', { class: 'tiny lx-keyok' }, '✅ ' + LT('lang.prod.keySaved'))); onSaved?.();
    } }, LT('lang.prod.keySave'))));
  return box;
}
async function aiJSON(t, extra = {}) {
  return NoemaLLM.json({ acc: UI.acc, system: t.system, prompt: t.prompt, schema: t.schema, name: t.name, validate: t.validate, repairs: extra.repairs ?? 1, maxTokens: 8000 });
}
/** Text checked against the form index (§7.2): course words open their card (🆕 when not learned yet); words not in the course are marked. */
function checkedText(c, text, r) {
  const X = LX(c); r = r || N.checkText(UI.C, c, text, N.known(UI.C, UI.L, c).R);
  const parts = [], sp = X.language.tokenJoin !== 'none'; let wi = 0;
  for (const k of r.tokens) {
    if (k.p) { parts.push({ t: k.t, el: document.createTextNode(k.t) }); continue; }
    const w = r.words[wi++];   // checkText lists the words in the order of the tokens
    if (!w || !w.inCourse) { parts.push({ t: k.t, el: h('span', { class: 'lx-w lx-notin', lang: c, title: LT('lang.prod.notInCourseTitle') }, k.t) }); continue; }
    parts.push({ t: k.t, el: h('span', { class: 'lx-w lx-tok' + (w.known ? '' : ' lx-new'), lang: c, tabindex: '0', title: (w.known ? '' : '🆕 ') + (w.l ? gloss(c, w.l) : ''), onclick: e => { e.stopPropagation(); if (w.l) wordPopup(c, w.l); } }, k.t) });
  }
  return h('span', { class: 'lx-sent', lang: c, dir: X.language.dir || 'ltr' }, ...parts.flatMap((p, i) => i && sp && !/^[.,!?;:،؟。，！？、)」]/.test(p.t) && !/^[(«„“]$/.test(parts[i - 1].t) ? [' ', p.el] : [p.el]));
}
/** Under an AI text: the course words it uses that are not learned yet (glossed) and the words that are not in the course. */
function wordsNote(c, r) {
  if (!r.unlearned.length && !r.unknown.length) return h('div', { class: 'tiny lx-wordsok' }, '✓ ' + LT('lang.prod.onlyKnown'));
  noteNew(c, r.unlearned);
  return h('div', { class: 'tiny lx-wordsnote' },
    r.unlearned.length ? h('div', {}, '🆕 ', ...r.unlearned.flatMap((l, i) => [i ? ' · ' : '', h('button', { class: 'btn ghost small', onclick: () => wordPopup(c, l) }, LX(c).lex[l].lemma), ' = ' + gloss(c, l)])) : null,
    r.unknown.length ? h('div', {}, '❓ ' + LT('lang.prod.notInCourse') + ' ', uniq(r.unknown).join(' · ')) : null);
}

/* ---------- widgets (WIDGETS[type], see 45_grammar.js) ---------- */
function textInput(c, { multiline = false, placeholder = '' } = {}) {
  const X = LX(c);
  return h(multiline ? 'textarea' : 'input', { class: 'noema-input lx-typed' + (multiline ? ' lx-compose' : ''), lang: c, dir: X.language.dir || 'ltr', rows: multiline ? 5 : null, placeholder,
    autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', 'aria-label': LT('lang.prod.answerIn', { lang: info(c).name }) });
}
/** The AI's verdict on an open answer, labelled; the course's own answer stays shown as the reference (never replaced). */
function verdictView(c, d) {
  const r = d.corrected ? N.checkText(UI.C, c, d.corrected, N.known(UI.C, UI.L, c).R) : null;
  return h('div', { class: 'lx-aiv v-' + d.verdict, 'data-verdict': d.verdict },
    h('div', { class: 'row' }, aiBadge(), h('b', {}, d.verdict === 'correct' ? '✅ ' + LT('lang.prod.correct') : d.verdict === 'acceptable' ? '🟡 ' + LT('lang.prod.acceptable') : '❌ ' + LT('lang.prod.notRight'))),
    d.feedback ? h('p', {}, wordsIn(c, d.feedback)) : null,
    (d.mistakes || []).length ? h('ul', { class: 'lx-list' }, ...d.mistakes.map(m => h('li', {}, h('del', {}, word(c, m.wrong, { sub: false })), ' → ', h('ins', {}, word(c, m.right, { sub: false })), m.why ? ' — ' + m.why : ''))) : null,
    r && d.corrected ? h('div', { class: 'lx-aicorr' }, h('span', { class: 'tiny' }, LT('lang.prod.aiCorrNotKey') + ' '), checkedText(c, d.corrected, r), wordsNote(c, r)) : null);
}
/** Judge an open answer: AI when the learner has a key, otherwise say how to get one. → Promise<bool> */
async function judgeOpen(box, c, task) {
  if (!aiVendor()) { box.append(h('div', { class: 'lx-fb bad' }, '🤷 ' + LT('lang.prod.notStored') + ' ', keyHelp())); return false; }
  const wait = h('div', { class: 'tiny lx-aiwait' }, '🤖 ' + LT('lang.prod.asking')); box.append(wait);
  try {
    const t = N.aiTask(UI.C, UI.L, c, task, { chatLang: chatLangOf(), native: nativeL() });
    const r = await aiJSON(t); wait.remove();
    box.append(verdictView(c, r.data));
    return r.data.verdict !== 'wrong';
  } catch (e) { wait.remove(); box.append(h('div', { class: 'lx-fb bad' }, '⚠️ ' + LT('lang.prod.couldNotJudge', { err: window.NoemaI18n ? NoemaI18n.err(e) : (e.message || e) }), /key/i.test(e.message || '') ? keyHelp() : null)); return false; }
}
const courseAnswer = (c, txt, label = LT('lang.prod.courseAnswer') + ' ') => h('div', { class: 'lx-ref' }, h('span', { class: 'tiny' }, label), word(c, txt, { sub: false }));
/** A typed answer checked against stored sentences first; the AI only for what they do not decide. */
function typedBox(c, { sentence, refs, onCheck, aiTask, multiline = false, placeholder = '' }, done) {
  const wrap = h('div', { class: 'lx-typebox' }), inp = textInput(c, { multiline, placeholder }); let over = false;
  const submit = async () => {
    const val = inp.value.trim(); if (over || !val) return; over = true; inp.disabled = true; btn.disabled = true; give.disabled = true;
    const r = sentence ? N.typedAnswer(UI.C, c, sentence, val, refs) : { ok: false, how: null };
    const extra = onCheck ? onCheck(val, wrap) : null;
    if (r.ok) { wrap.append(h('div', { class: 'lx-fb ok', 'data-how': r.how }, '✅ ', LT(r.how === 'variant' ? 'lang.prod.rightVariant' : 'lang.prod.right') + ' ', word(c, sentence.text === val ? val : (refs?.[0] || sentence.text), { sub: false }), extra)); return done(true, r.how); }
    if (extra) wrap.append(extra);
    if (sentence || refs?.length) wrap.append(courseAnswer(c, refs?.[0] || sentence.text));
    const ok = aiTask ? await judgeOpen(wrap, c, { ...aiTask, answer: val }) : false;
    done(ok, ok ? 'ai' : null);
  };
  const btn = h('button', { class: 'btn primary small', onclick: submit }, LT('lang.ex.check'));
  const give = h('button', { class: 'btn ghost small', onclick: () => { if (over) return; over = true; inp.disabled = true; btn.disabled = true; give.disabled = true; if (sentence || refs?.length) wrap.append(courseAnswer(c, refs?.[0] || sentence.text)); done(false, null); } }, LT('lang.ex.showMe'));
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } });
  wrap.append(inp, h('div', { class: 'row' }, btn, give, multiline ? h('span', { class: 'tiny' }, LT('lang.prod.ctrlEnter')) : null));
  setTimeout(() => inp.focus(), 40);
  return wrap;
}
WIDGETS.translate = (it, done) => {
  const c = it.lang, X = LX(c), s = X.sentenceById[it.sentence];
  if (it.mode === 'tiles') {
    const holder = h('div', { class: 'lx-ex lx-extrans', 'data-kind': 'translate', 'data-mode': 'tiles' });
    holder.append(exBuild({ ...it, type: 'build', kind: 'translate' }, ok => done(ok)),
      h('div', { class: 'row' }, h('button', { class: 'btn ghost small lx-totyped', onclick: () => holder.replaceWith(WIDGETS.translate({ ...it, mode: 'typed' }, done)) }, '⌨️ ' + LT('lang.prod.typeInstead'))));
    return holder;
  }
  const box = h('div', { class: 'lx-ex lx-extrans', 'data-kind': 'translate', 'data-mode': 'typed' },
    h('div', { class: 'lx-q' }, LT('lang.prod.sayIn', { lang: info(c).name })), h('div', { class: 'lx-prompt lx-meaning' }, it.gloss));
  noteNew(c, it.unknown);
  if ((it.unknown || []).length) box.append(h('div', { class: 'tiny lx-newwords' }, '🆕 ', ...it.unknown.flatMap((l, i) => [i ? ' · ' : '', h('button', { class: 'btn ghost small', onclick: () => wordPopup(c, l) }, X.lex[l].lemma), ' = ' + gloss(c, l)])));
  box.append(typedBox(c, { sentence: s, aiTask: { kind: 'translate', gloss: it.gloss, reference: it.answers } }, (ok, how) => { if (how && how !== 'ai') credit(c, s, ok); done(ok); }));
  return box;
};
/** A production answer decided by the stored data counts as a production review of the sentence's words (§5.1). */
function credit(c, s, ok) { if (!ok || !s) return; const k = N.known(UI.C, UI.L, c), day = today(); for (const l of s.req) if (k.R.has(l)) N.review(UI.C, UI.L, c, l, 'p', 'good', day); }
WIDGETS.rewrite = (it, done) => {
  const c = it.lang, X = LX(c), src = X.sentenceById[it.sentence], target = it.target ? X.sentenceById[it.target] : null;
  const box = h('div', { class: 'lx-ex lx-exrewrite', 'data-kind': it.kind },
    h('div', { class: 'lx-q' }, it.kind === 'expand' ? '➕ ' + LT('lang.prod.expand') : '🔁 ' + LT('lang.prod.rewrite')),
    h('div', { class: 'lx-prompt lx-src' }, sentenceView(c, src, it.unknown)), h('div', { class: 'lx-tr' }, it.sourceGloss),
    h('div', { class: 'lx-constraint' }, '👉 ', it.constraint), !target ? h('div', { class: 'tiny' }, aiBadge('🤖 ' + LT('lang.prod.openAnswer')), ' ' + LT('lang.prod.openAnswerNote')) : null);
  noteNew(c, it.unknown);
  const vocab = (val, wrap) => { const r = N.checkText(UI.C, c, val, N.known(UI.C, UI.L, c).R); return h('div', { class: 'lx-vocab' }, h('span', { class: 'tiny' }, LT('lang.prod.yourWords') + ' '), checkedText(c, val, r), wordsNote(c, r)); };
  box.append(typedBox(c, { sentence: target, onCheck: target ? null : vocab, aiTask: { kind: it.kind, source: it.source, sourceGloss: it.sourceGloss, constraint: it.constraint, reference: it.answers } },
    (ok, how) => { if (target && how && how !== 'ai') credit(c, target, ok); done(ok); }));
  return box;
};
WIDGETS.compose = (it, done) => {
  const c = it.lang, X = LX(c);
  const box = h('div', { class: 'lx-ex lx-excompose', 'data-kind': 'compose' }, h('div', { class: 'lx-q' }, '📝 ', it.prompt),
    it.picture ? h('div', { class: 'lx-prompt' }, conceptPic(it.picture, 'lx-bigemoji')) : null,
    h('div', { class: 'lx-required' }, h('span', { class: 'tiny' }, LT('lang.prod.useWords') + ' '), ...it.required.map(l => h('button', { class: 'chip lx-req', 'data-lex': l, onclick: () => wordPopup(c, l) }, word(c, X.lex[l].lemma, { sub: false }), ' ', h('span', { class: 'tiny' }, gloss(c, l))))));
  const inp = textInput(c, { multiline: true, placeholder: LT('lang.prod.writeIn', { lang: info(c).name }) }); let over = false;
  const out = h('div', { class: 'lx-composeout' });
  const submit = async () => {
    const val = inp.value.trim(); if (over || !val) return; over = true; inp.disabled = true; btn.disabled = true;
    const k = N.known(UI.C, UI.L, c), r = N.composeCheck(UI.C, c, val, it, k.R);
    out.append(h('div', { class: 'lx-check1' }, h('b', {}, '✔ ' + LT('lang.prod.checkedByCourse') + ' '),
      ...it.required.map(l => h('span', { class: 'lx-badge ' + (r.used.includes(l) ? 'lx-used' : 'lx-missing'), 'data-lex': l }, (r.used.includes(l) ? '✓ ' : '✗ ') + X.lex[l].lemma)),
      h('span', { class: 'tiny' }, ' · ' + LT('lang.prod.nSentences', { n: r.sentences }))), h('div', {}, checkedText(c, val, r)), wordsNote(c, r));
    let ok = !r.missing.length;
    if (!aiVendor()) { out.append(h('p', { class: 'tiny' }, LT('lang.prod.rubricNeedsAI') + ' '), keyHelp()); return done(ok); }
    const wait = h('div', { class: 'tiny' }, '🤖 ' + LT('lang.prod.aiReads')); out.append(wait);
    try {
      const res = await aiJSON(N.aiTask(UI.C, UI.L, c, { ...it, kind: 'compose', answer: val }, { chatLang: chatLangOf(), native: nativeL() })); wait.remove();
      out.append(rubricView(c, val, res.data));
      const avg = ['grammar', 'vocabulary', 'spelling', 'cohesion'].reduce((a, x) => a + (res.data.aspects[x]?.score || 0), 0) / 4;
      ok = ok && avg >= 3;
    } catch (e) { wait.remove(); out.append(h('div', { class: 'lx-fb bad' }, '⚠️ ' + LT('lang.prod.couldNotGrade', { err: window.NoemaI18n ? NoemaI18n.err(e) : (e.message || e) }))); }
    done(ok);
  };
  const btn = h('button', { class: 'btn primary small', onclick: submit }, LT('lang.prod.checkText'));
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } });
  box.append(inp, h('div', { class: 'row' }, btn, h('span', { class: 'tiny' }, LT('lang.prod.ctrlEnter'))), out);
  setTimeout(() => inp.focus(), 40);
  return box;
};
/** The AI rubric: a score per aspect, the text with the corrections inline, the AI's corrected text checked against the course. */
function rubricView(c, text, d) {
  const marked = []; let rest = text;
  for (const cor of (d.corrections || [])) {
    const i = cor.from ? rest.indexOf(cor.from) : -1; if (i < 0) continue;
    marked.push(rest.slice(0, i), h('span', { class: 'lx-cor', title: cor.why || '' }, h('del', { lang: c, dir: LX(c).language.dir || 'ltr' }, cor.from), h('ins', { lang: c, dir: LX(c).language.dir || 'ltr' }, cor.to)));
    rest = rest.slice(i + cor.from.length);
  }
  marked.push(rest);
  const r = d.corrected ? N.checkText(UI.C, c, d.corrected, N.known(UI.C, UI.L, c).R) : null;
  return h('div', { class: 'lx-rubric' }, h('div', { class: 'row' }, aiBadge(), h('b', {}, LT('lang.prod.rubric'))),
    h('div', { class: 'lx-aspects' }, ...['grammar', 'vocabulary', 'spelling', 'cohesion'].map(a => h('div', { class: 'lx-aspect', 'data-aspect': a },
      h('b', {}, LT('lang.prod.aspect.' + a)), h('span', { class: 'lx-score' }, '●'.repeat(d.aspects[a]?.score || 0) + '○'.repeat(5 - (d.aspects[a]?.score || 0)), ' ', (d.aspects[a]?.score ?? '–') + '/5'), h('div', { class: 'tiny' }, d.aspects[a]?.comment || '')))),
    (d.corrections || []).length ? h('div', { class: 'lx-marked', lang: c, dir: LX(c).language.dir || 'ltr' }, ...marked) : null,
    (d.corrections || []).length ? h('ul', { class: 'lx-list tiny' }, ...d.corrections.map(x => h('li', {}, h('del', {}, word(c, x.from, { sub: false })), ' → ', h('ins', {}, word(c, x.to, { sub: false })), x.why ? ' — ' + x.why : ''))) : null,
    r ? h('div', { class: 'lx-aicorr' }, h('span', { class: 'tiny' }, LT('lang.prod.aiCorr') + ' '), checkedText(c, d.corrected, r), wordsNote(c, r)) : null,
    d.feedback ? h('p', {}, wordsIn(c, d.feedback)) : null);
}
/** A choice whose prompt is not a plain word: numbers, clock, dates, register, dialogue turns. */
function choiceBox(it, done, promptEl, optLabel) {
  const box = h('div', { class: 'lx-ex lx-exchoose lx-ex-' + it.type, 'data-kind': it.kind });
  noteNew(it.lang, it.unknown);
  const opts = it.options.map(o => ({ label: optLabel ? optLabel(o) : word(it.lang, o, { sub: false }), ok: o === it.answer }));
  box.append(it.ask ? h('div', { class: 'lx-q' }, it.ask) : null, promptEl,
    options(opts, (o, b, wrap) => { b.classList.add(o.ok ? 'right' : 'wrong'); if (!o.ok) markOpts(wrap, i => opts[i].ok);
      box.append(h('div', { class: 'lx-fb ' + (o.ok ? 'ok' : 'bad') }, o.ok ? '✅ ' : '❌ ', wordsIn(it.lang, it.why || it.answer))); done(!!o.ok); }));
  return box;
}
const digitsLabel = o => /^\d+$/.test(o) ? h('span', { class: 'lx-digits' }, o) : o;
WIDGETS.number = (it, done) => choiceBox(it, done, h('div', { class: 'lx-prompt' + (it.kind === 'word2digits' ? '' : ' lx-digits') }, it.kind === 'word2digits' ? word(it.lang, it.prompt, { sub: false }) : it.kind === 'counting' ? wordsIn(it.lang, it.prompt) : it.prompt),
  it.kind === 'word2digits' ? digitsLabel : null);
WIDGETS.date = (it, done) => choiceBox(it, done, it.sentence ? h('div', { class: 'lx-prompt lx-src' }, sentenceView(it.lang, LX(it.lang).sentenceById[it.sentence], it.unknown))
  : h('div', { class: 'lx-prompt' + (/^\D/.test(it.prompt) ? '' : ' lx-digits') }, /^[\d٠-٩]/.test(it.prompt) ? it.prompt : word(it.lang, it.prompt, { sub: false })),
  it.kind === 'word2month' ? digitsLabel : it.kind === 'sentence2date' ? (o => o) : null);
/** A question on a graded text: the text stays readable above it (folded on a phone). */
WIDGETS.readq = (it, done) => {
  const X = LX(it.lang), k = N.known(UI.C, UI.L, it.lang);
  const text = (it.text || []).length ? h('details', { class: 'lx-sec lx-readtext', open: true }, h('summary', {}, '📖 ' + LT('lang.prod.theText')), textBody(it.lang, it.text.map(id => X.sentenceById[id]).map(s => ({ s, unknown: s.req.filter(l => !k.R.has(l)) })), { noEye: true })) : null;
  return choiceBox({ ...it, ask: it.prompt }, done, text, o => wordsIn(it.lang, o));
};
WIDGETS.register = (it, done) => choiceBox(it, done, h('div', { class: 'lx-meaning' }, it.gloss));
WIDGETS.dialogue = (it, done) => choiceBox(it, done, h('div', { class: 'lx-dialog' }, h('div', { class: 'lx-turn' }, '💬 ', word(it.lang, it.prompt, { sub: false }), it.promptGloss ? h('div', { class: 'tiny' }, it.promptGloss) : null), h('div', { class: 'lx-turn me' }, '💬 …')));
/** An analogue clock face (SVG, no text: works in any language). */
function clockFace(t) {
  const NS = 'http://www.w3.org/2000/svg', el = (n, a) => { const e = document.createElementNS(NS, n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
  const svg = el('svg', { viewBox: '-50 -50 100 100', class: 'lx-clockface', role: 'img', 'aria-label': `${t.h}:${String(t.m).padStart(2, '0')}` });   // i18n-ignore (a time)
  svg.append(el('circle', { r: 46, class: 'f' }));
  for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; svg.append(el('line', { x1: 38 * Math.sin(a), y1: -38 * Math.cos(a), x2: 43 * Math.sin(a), y2: -43 * Math.cos(a), class: 'tick' })); }
  const ha = ((t.h % 12) + t.m / 60) * Math.PI / 6, ma = t.m * Math.PI / 30;
  svg.append(el('line', { x1: 0, y1: 0, x2: 22 * Math.sin(ha), y2: -22 * Math.cos(ha), class: 'hh' }), el('line', { x1: 0, y1: 0, x2: 33 * Math.sin(ma), y2: -33 * Math.cos(ma), class: 'mh' }), el('circle', { r: 2.5, class: 'c' }));
  return svg;
}
WIDGETS.clock = (it, done) => {
  const X = LX(it.lang);
  if (it.kind === 'time2sentence') return choiceBox(it, done, h('div', { class: 'lx-prompt' }, clockFace(it.time)), id => sentenceView(it.lang, X.sentenceById[id]));
  return choiceBox(it, done, h('div', { class: 'lx-prompt lx-src' }, sentenceView(it.lang, X.sentenceById[it.sentence], it.unknown)), o => { const [hh, mm] = o.split(':').map(Number); return h('span', { class: 'lx-clockopt' }, clockFace({ h: hh, m: mm }), h('span', { class: 'lx-digits' }, o)); });
};

/* ---------- the writing and reading lanes, their runs and the tutor: Lit screens (src/ui/screens/languages/lang-prod.ts, their
   models in src/adapters/lang-legacy/polyprod.ts). What stays here: the production widgets (exItem) and these names, which other
   files still call (98_speech.js runProd, 99z_frame.js the tutor, engine/app/languages.js NoemaLangUI.prod), until their ports. ---------- */
/** A run of production items in place of the page (98_speech.js's listening sets; the tests). */
function runProd(items, { title, back = '#/', lang }) {
  const m = $('.lx-main'), v = m.querySelector(':scope > .lx-view') || m.appendChild(h('div', { class: 'view lx-view' }));
  const el = polyEl('noema-lang-prodrun', { model: { title, back, lang: lang || '', items } });
  v.className = 'view lx-view'; v.replaceChildren(el); el.drawNow?.();
}

/** The sentences of a text in one paragraph: each word opens its card, 👁 shows the meaning of a sentence. */
function textBody(c, rows, { aiGloss = false, noEye = false } = {}) {
  const X = LX(c), body = h('div', { class: 'lx-reader', lang: c, dir: X.language.dir || 'ltr' });
  for (const { s, unknown, r, gl } of rows) {
    if (s) noteNew(c, unknown);
    const tr = h('span', { class: 'lx-rtr', hidden: true, lang: UI.C.explainLang, dir: 'ltr' }, (gl ?? s.gloss) + (aiGloss ? ' (' + LT('lang.gram.aiBadge') + ')' : ''));
    body.append(h('span', { class: 'lx-rsent' }, s ? sentenceView(c, s, unknown) : checkedText(c, r.text, r.check), ' ',
      noEye ? null : h('button', { class: 'lx-eye', title: LT('lang.read.showMeaning'), 'aria-label': LT('lang.read.showMeaning'), onclick: () => { tr.hidden = !tr.hidden; } }, '👁'), noEye ? null : tr, ' '));
  }
  return body;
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
