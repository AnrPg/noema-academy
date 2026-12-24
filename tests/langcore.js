/* the language runtime (src/features/languages/domain, built as build/langcore-node.cjs; formerly engine/langcore.js) — unit tests over the mini course (docs/LANGUAGES.md §5, §7). Usage: node tests/langcore.js */
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
const N = require(path.join(ROOT, 'build', 'langcore-node.cjs'));
const MINI = path.join(__dirname, 'fixtures', 'lang-mini');
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const same = (a, b) => { try { assert.deepStrictEqual(a, b); return true; } catch (e) { return false; } };

// ---------- shared vectors (the Python twin is tools/langlib.py) ----------
const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'lang-vectors.json'), 'utf8'));
const vbad = (arr, f) => arr.filter(c => !f(c));
let b;
b = vbad(V.canon, c => N.canon(c[0]) === c[1]); ok(!b.length, `canon: ${V.canon.length} vectors ${b.length ? JSON.stringify(b) : ''}`);
b = vbad(V.strip, c => N.stripMarks(c[0], c[1]) === c[2].normalize('NFC')); ok(!b.length, `stripMarks: ${V.strip.length} vectors ${b.length ? JSON.stringify(b) : ''}`);
b = vbad(V.pinyinValid, c => (N.pinyinSyllableErrors(c[0]).length === 0) === c[1]); ok(!b.length, `pinyin syllables: ${V.pinyinValid.length} vectors ${b.length ? JSON.stringify(b.map(c => [c[0], N.pinyinSyllableErrors(c[0])])) : ''}`);
b = vbad(V.pinyinNumbers, c => N.pinyinNumbersToMarks(c[0]) === c[1] && N.pinyinMarksToNumbers(c[1]) === c[2]); ok(!b.length, `pinyin numbers ↔ marks: ${V.pinyinNumbers.length} vectors ${b.length ? JSON.stringify(b) : ''}`);
b = vbad(V.join, c => N.joinTokens(c[0], c[1]) === c[2]); ok(!b.length, `joinTokens: ${V.join.length} vectors ${b.length ? JSON.stringify(b) : ''}`);

// ---------- the course ----------
const read = rel => { const p = path.join(MINI, rel); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const list = rel => { const p = path.join(MINI, rel); return fs.existsSync(p) ? fs.readdirSync(p).filter(f => f.endsWith('.json')).sort() : []; };
const C = N.course(N.readCourse(read, list));
const nLex = c => Object.keys(C.lang[c].lex).length;
ok(same([nLex('de'), nLex('ar'), nLex('he'), nLex('zh')], [12, 10, 11, 12]) && same(C.order, ['fd.00', 'fd.01', 'fd.01x', 'core.1', 'veg.1', 'veg.2']), `course read: words de 12 · ar 10 · he 11 · zh 12, nodes in order ${C.order.join(' → ')}`);
ok(!!C.lang.ar.absent['det.def'] && !!C.lang.zh.absent['det.indef'] && C.lang.de.byConcept['det.def'][0] === 'de:der', 'absent concepts and words per concept are indexed');

// ---------- the foundations: parallel steps, grammar by language type (D9–D11) ----------
ok(same(C.order.slice(0, 3), ['fd.00', 'fd.01', 'fd.01x']), 'lessons first, in their order');
ok(same(N.pathGroups(C), [{ path: 'fusional', langs: ['ar', 'he', 'de'] }, { path: 'isolating', langs: ['zh'] }]), 'languages grouped by their type: ar he de · zh');
ok(C.lang.de.applies['fd.01x'] && !C.lang.ar.applies['fd.01x'] && C.languages.every(c => C.lang[c].applies['fd.01']), 'applicability: a lesson for every language, an extra one for German only');
ok(C.languages.every(c => C.lang[c].owner['greet.hello'] === 'fd.01'), 'the same words at the same step in every language');
ok(same(N.lessonFunctions(C, 'ar', 'fd.01'), ['fn.definite', 'fn.root.pattern']) && same(N.lessonFunctions(C, 'zh', 'fd.01'), ['fn.definite']) && same(N.lessonFunctions(C, 'de', 'fd.01x'), ['fn.plural.noun']), 'the grammar of a step: "*" + the type + the language');
/** pass every lesson in every language (word introduced + check 100 %) */
const passFoundations = (L, day = 0, langs = C.languages) => { for (const c of langs) for (const nid of C.order) if (C.nodes[nid].kind === 'lesson' && C.lang[c].applies[nid]) { for (const id of C.lang[c].byNode[nid]) N.introduce(C, L, c, id, day); N.recordCheck(C, L, c, nid, 1, day); } };
{ const T = N.newLearner(C), st = c => N.nodeStates(C, T, c);
  const rest = { 'core.1': 'locked', 'veg.1': 'locked', 'veg.2': 'locked' };
  ok(same(st('de'), { 'fd.00': 'open', 'fd.01': 'locked', 'fd.01x': 'locked', ...rest }) && same(st('zh'), { 'fd.00': 'open', 'fd.01': 'locked', 'fd.01x': 'na', ...rest }), 'a new learner: S00 open, everything after it locked; a lesson for other languages is na');
  const p0 = N.planSession(C, T, { day: 0, minutes: 30 });
  ok(same(p0.steps.map(x => [x.kind, x.node, x.langs.join()]), [['lesson', 'fd.00', 'ar,he,zh,de']]), 'the first session: S00 in all four languages together');
  N.recordCheck(C, T, 'de', 'fd.00', 0.7, 0);
  ok(st('de')['fd.00'] === 'learning' && st('de')['fd.01'] === 'locked', 'a check below 80 % does not pass the lesson');
  N.recordCheck(C, T, 'de', 'fd.00', 0.9, 1); N.recordCheck(C, T, 'de', 'fd.00', 0.5, 2);
  ok(st('de')['fd.00'] === 'passed' && st('de')['fd.01'] === 'open' && st('ar')['fd.01'] === 'locked', 'the best check counts: passed → German goes on, Arabic does not');
  N.recordCheck(C, T, 'ar', 'fd.00', 1, 0); N.recordCheck(C, T, 'ar', 'fd.01', 1, 0);
  ok(st('ar')['fd.01'] === 'learning', 'a lesson is passed only when its words have been introduced too');
  N.introduce(C, T, 'ar', 'ar:marhaban', 0);
  ok(st('ar')['fd.01'] === 'passed' && st('ar')['fd.01x'] === 'na' && st('ar')['core.1'] === 'open', 'Arabic: S01 passed → core.1 opens (the German-only lesson is passed through)');
  N.introduce(C, T, 'de', 'de:hallo', 0); N.recordCheck(C, T, 'de', 'fd.01', 1, 0);
  ok(st('de')['fd.01x'] === 'open' && st('de')['core.1'] === 'locked', 'German: core.1 waits for its extra lesson');
  N.recordCheck(C, T, 'de', 'fd.01x', 0.8, 1);
  ok(st('de')['fd.01x'] === 'passed' && st('de')['core.1'] === 'open', 'a grammar-only lesson passes on its check alone; then core.1 opens');
  let threw = false; try { N.recordCheck(C, T, 'de', 'core.1', 1, 0); } catch (e) { threw = true; }
  ok(threw, 'only lessons have checks');
  const kv0 = N.toKV(C, T), back0 = N.fromKV(C, JSON.parse(JSON.stringify(kv0)));
  ok(kv0['lang:de:node:fd.00'].check.best === 0.9 && same(N.nodeStates(C, back0, 'de'), st('de')), 'the check is stored in the key of its (language, node) and survives the round trip');
  N.recordCheck(C, T, 'he', 'fd.00', 1, 0);
  const p1 = N.planSession(C, T, { day: 2, minutes: 30 });
  ok(same(p1.steps.filter(x => x.kind === 'lesson').map(x => [x.node, x.langs.join()]), [['fd.00', 'zh'], ['fd.01', 'he']]), 'the next session: each language at its own lesson, languages at the same lesson together'); }
// overview and roots: quiz items from the realization
{ const T = N.newLearner(C), q = N.exercises(C, T, 'he', 'fn.overview', { rng: () => 0.3 });
  ok(q.length === 3 && q.every(x => x.type === 'choose' && x.kind === 'quiz' && x.options.includes(x.answer) && new Set(x.options).size === x.options.length), 'overview: 3 quiz items, each answer among its options');
  ok(N.exercises(C, T, 'ar', 'fn.root.pattern').length === 3 && N.exercises(C, T, 'zh', 'fn.definite').length === 0, 'roots quiz in Arabic; nothing to drill for a function absent in Chinese');
  N.introduce(C, T, 'he', 'he:shalom', 0); N.review(C, T, 'he', 'he:shalom', 'r', true, 0);
  const chk = N.lessonCheck(C, T, 'he', 'fd.01', { rng: () => 0.5 });
  ok(chk.length === 4 && chk.some(x => x.kind === 'word') && chk.filter(x => x.kind === 'quiz').length === 3, `the check of S01 in Hebrew mixes the word and the roots quiz (${chk.length} items)`); }

// ---------- states and gating ----------
let L = N.newLearner(C);
passFoundations(L);
const ns = c => N.nodeStates(C, L, c);
ok(same(ns('de'), { 'fd.00': 'passed', 'fd.01': 'passed', 'fd.01x': 'passed', 'core.1': 'open', 'veg.1': 'locked', 'veg.2': 'locked' })
  && same(ns('zh'), { 'fd.00': 'passed', 'fd.01': 'passed', 'fd.01x': 'na', 'core.1': 'open', 'veg.1': 'locked', 'veg.2': 'locked' }), 'after the foundations: core.1 open, the rest locked — in every language');
ok(N.itemState(C, L, 'de', 'de:essen', ns('de')) === 'ready' && N.itemState(C, L, 'de', 'de:Karotte', ns('de')) === 'locked', 'words of an open node are ready, of a locked node locked');
const learn = (c, id, track, days) => days.forEach(d => N.review(C, L, c, id, track, true, d));
const learnNode = (c, nid, upto = 'known_p') => { for (const id of C.lang[c].byNode[nid]) { learn(c, id, 'r', [0, 1]); if (upto !== 'known_r') learn(c, id, 'p', [0, 1]); } };
N.introduce(C, L, 'de', 'de:essen', 0);
ok(N.itemState(C, L, 'de', 'de:essen', ns('de')) === 'seen' && ns('de')['core.1'] === 'learning', 'introduced → seen; the node is now learning');
N.review(C, L, 'de', 'de:essen', 'r', true, 0);
ok(N.itemState(C, L, 'de', 'de:essen', ns('de')) === 'learning', 'one correct recognition → learning');
N.review(C, L, 'de', 'de:essen', 'r', true, 1);
ok(N.itemState(C, L, 'de', 'de:essen', ns('de')) === 'known_r', 'two correct, interval ≥ 3 days → known_r');
learn('de', 'de:essen', 'p', [1, 2]);
ok(N.itemState(C, L, 'de', 'de:essen', ns('de')) === 'known_p', '…and in production → known_p');
// 90 % known_r and 70 % known_p open the next node — in that language only
const core = C.lang.de.byNode['core.1'];
core.forEach(id => learn('de', id, 'r', [0, 1]));
core.slice(0, 4).forEach(id => learn('de', id, 'p', [0, 1]));
ok(ns('de')['core.1'] === 'learning' && ns('de')['veg.1'] === 'locked', `4/6 words known in production (67 %) → still learning (${ns('de')['core.1']})`);
learn('de', core[4], 'p', [0, 1]);
ok(ns('de')['core.1'] === 'known' && ns('de')['veg.1'] === 'open', '5/6 (83 %) → known, and Vegetables I opens in German');
ok(ns('he')['veg.1'] === 'locked' && ns('ar')['veg.1'] === 'locked', '…but stays locked in Hebrew and Arabic (gating per language)');
N.review(C, L, 'de', core[0], 'p', false, 5);
ok(N.itemState(C, L, 'de', core[0], ns('de')) === 'known_r', 'a wrong production answer → back to known_r');
N.review(C, L, 'de', core[1], 'r', false, 5);
ok(N.itemState(C, L, 'de', core[1], ns('de')) === 'learning', 'a wrong recognition answer → back to learning');
ok(ns('de')['core.1'] === 'learning' && ns('de')['veg.1'] === 'locked', 'the node falls back and its successor locks again (states are always derived)');
learn('de', core[0], 'p', [5, 6]); learn('de', core[1], 'r', [5, 6]);
ok(ns('de')['core.1'] === 'known', 'relearned → known again');
// mastered
const M = N.newLearner(C); passFoundations(M);
for (const id of C.lang.he.byNode['core.1']) { [0, 1, 4, 12, 32].forEach(d => N.review(C, M, 'he', id, 'r', true, d)); [0, 1, 4, 12, 32].forEach(d => N.review(C, M, 'he', id, 'p', true, d)); }
ok(N.nodeStates(C, M, 'he')['core.1'] === 'mastered' && N.itemState(C, M, 'he', 'he:et', N.nodeStates(C, M, 'he')) === 'mastered', 'five correct reviews on both tracks → mastered (interval ≥ 21 days)');
const D = N.newLearner(C, { depth: { de: 1 } }); passFoundations(D);
ok(N.nodeStates(C, D, 'de')['veg.2'] === 'skipped' && N.nodeStates(C, D, 'he')['veg.2'] === 'locked', 'depth 1 in German skips the tier-2 node there only');
ok(N.conceptState(C, L, 'ar', 'det.def') === 'absent' && N.conceptState(C, L, 'de', 'verb.eat') === 'known_p', 'concept state for the flag dot (absent / the best state of its words)');

// ---------- known sets, bank, feasibility ----------
let k = N.known(C, L, 'de');
ok(k.R.has('de:essen') && !k.R.has('de:Karotte') && k.P.has('de:essen'), 'known sets: R and P');
ok(N.selectSentences(C, 'de', { known: k.R }).length === 0, 'no sentence before a single vegetable is known');
learn('de', 'de:Karotte', 'r', [6]);
k = N.known(C, L, 'de');
const s1 = N.selectSentences(C, 'de', { known: k.R }).map(s => s.id);
ok(same(s1, ['de.s.001', 'de.s.007']), `one vegetable in learning → exactly its sentences: ${s1}`);
const s2 = N.selectSentences(C, 'de', { known: k.R, maxUnknown: 1 });
ok(s2.every(s => s.unknown.length <= 1) && s2.some(s => same(s.unknown, ['de:Zwiebel'])), 'maxUnknown 1 adds sentences with one new word, which is reported');
ok(N.selectSentences(C, 'de', { known: k.P }).length === 0, 'production uses the P set (the carrot is not known_r yet)');
let f = N.feasibility(C, L, 'de', 'fn.definite');
ok(f.state === 'locked' && f.needs.NOUN[0] === 1 && f.unlockBy[0] === 'veg.1', `fn.definite in German: locked (1/3 nouns), unlock by ${f.unlockBy.join(', ')}`);
learnNode('de', 'veg.1', 'known_r');
k = N.known(C, L, 'de');
f = N.feasibility(C, L, 'de', 'fn.definite', { k });
ok(f.state === 'thin' && f.sentences === 6, `after Vegetables I: thin (${f.sentences} sentences < 12, counted as D20 does: ≤ ⌈30 %⌉ unknown words)`);
ok(N.feasibility(C, L, 'de', 'fn.definite', { k, minSentences: 4 }).state === 'ready', '…ready when the threshold is met');
ok(N.feasibility(C, L, 'zh', 'fn.plural.noun').state === 'absent', 'a function absent in Chinese is reported as absent');
// property: whatever the learner knows, the selected sentences only use known words; open nodes have done prerequisites
let prop = true, gating = true;
for (let seed = 1; seed <= 200; seed++) {
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const T = N.newLearner(C);
  for (const c of C.languages) for (const nid of C.order) if (C.nodes[nid].kind === 'lesson' && C.lang[c].applies[nid] && rnd() < 0.7) N.recordCheck(C, T, c, nid, rnd(), 0);
  for (const c of C.languages) for (const id of Object.keys(C.lang[c].lex)) if (rnd() < 0.5) { const n = 1 + Math.floor(rnd() * 3); for (let d = 0; d < n; d++) N.review(C, T, c, id, rnd() < 0.5 ? 'r' : 'p', rnd() < 0.8, d * 3); }
  for (const c of C.languages) {
    const kk = N.known(C, T, c);
    for (const s of N.selectSentences(C, c, { known: kk.R })) if (!s.req.every(l => kk.R.has(l))) prop = false;
    const done = {}; for (const nid of C.order) done[nid] = kk.nodes[nid] === 'na' ? (C.nodes[nid].prereqs || []).every(p => done[p]) : ['known', 'mastered', 'skipped', 'passed'].includes(kk.nodes[nid]);
    for (const nid of C.order) if (!['locked', 'skipped', 'na', 'unprepared'].includes(kk.nodes[nid]) && (C.nodes[nid].prereqs || []).some(p => !done[p])) gating = false;
    for (const nid of C.order) if (kk.nodes[nid] === 'passed' && !((T.langs[c].checks[nid]?.best || 0) >= 0.8)) gating = false;
  }
}
ok(prop, '200 random learners × 4 languages: every selected sentence uses only known words');
ok(gating, '200 random learners × 4 languages: no node is open before its prerequisites are done (na passed through), no lesson passed without a check ≥ 80 %');

// ---------- function states ----------
const F = N.newLearner(C);
const fsx = () => N.functionState(C, F, 'de', 'fn.definite');
ok(fsx() === 'new', 'function: new');
N.practiceFunction(C, F, 'de', 'fn.definite', 4, 6, 10); ok(fsx() === 'practicing', 'after one block: practicing');
N.practiceFunction(C, F, 'de', 'fn.definite', 6, 6, 11); ok(fsx() === 'solid', 'two days, 10/12 = 83 % → solid');
N.practiceFunction(C, F, 'de', 'fn.definite', 6, 6, 14); ok(fsx() === 'solid', 'three days but only 4 days apart → still solid');
N.practiceFunction(C, F, 'de', 'fn.definite', 6, 6, 18); ok(fsx() === 'mastered', 'three good days spanning ≥ 7 days → mastered');
N.practiceFunction(C, F, 'de', 'fn.definite', 1, 6, 19); ok(fsx() === 'practicing', 'a bad day → practicing again');

// ---------- reading text ----------
const words = toks => toks.map(t => t.t);
let a = N.analyze(C, 'de', 'Sie isst die Tomate.', k.R);
ok(same(a.unknown, ['Tomate']) && same(words(a.tokens), ['Sie', 'isst', 'die', 'Tomate', '.']), 'German: tokens, capital at the start, unknown word reported');
a = N.analyze(C, 'de', 'Er isst die Gurke.', k.R);
ok(!a.unknown.length && !a.unlearned.length, 'German: a sentence of known words passes');
a = N.analyze(C, 'de', 'Er isst den Kürbis.', k.R);
ok(!a.unknown.length && same(a.unlearned, ['Kürbis']), 'German: a course word not learned yet is “unlearned”, not unknown');
const he = N.tokenize(C, 'he', 'הוא אוכל את הגזר ואת הבצל.');
ok(he.filter(t => !t.p).every(t => !t.unknown) && he[4].parts?.map(p => p.matches[0].l).join('+') === 'he:ve+he:et', 'Hebrew without vowel marks: every word found; ואת = וְ + אֶת');
const ar = N.tokenize(C, 'ar', 'هو يأكل الجزرة والبصلة.');
ok(ar.filter(t => !t.p).every(t => !t.unknown) && ar[3].parts?.map(p => p.matches[0].l).join('+') === 'ar:wa+ar:basal', 'Arabic without vowel marks: every word found; والبصلة = وَ + الْبَصَلَة');
ok(same(words(N.tokenize(C, 'zh', '他吃胡萝卜和洋葱。')), ['他', '吃', '胡萝卜', '和', '洋葱', '。']), 'Chinese is segmented by the course words (longest match)');
const zu = N.tokenize(C, 'zh', '他吃苹果。');
ok(same(zu.filter(t => t.unknown).map(t => t.t), ['苹果']), 'Chinese: a run of characters outside the course is reported as one unknown word (a name, a new word)');
{ const d = N.readCourse(read, list); d.langs.he.lexicon['veg.1'].lexemes[0].plene = { 'N;SG;INDF': 'גזר', 'N;SG;DEF': 'הגזר' };
  d.langs.he.lexicon['veg.1'].lexemes[1].plene = { 'N;SG;INDF': 'בצאל' };   // an invented full spelling, only to test the index
  const C2 = N.course(d); ok(N.lookup(C2, 'he', 'בצאל').matches[0]?.l === 'he:batsal', 'a full (plene) spelling given by the lexeme is found'); }
{ const d = N.readCourse(read, list); d.langs.de.lexicon['veg.1'].lexemes.push({ id: 'de:Rote_Bete', lemma: 'Rote Bete', pos: 'NOUN', senses: [], role: 'test', forms: { 'N;NOM;SG': 'Rote Bete', 'N;ACC;SG': 'Rote Bete' } });
  const C4 = N.course(d), t4 = N.tokenize(C4, 'de', 'Sie isst die Rote Bete.');
  ok(same(t4.map(t => t.t), ['Sie', 'isst', 'die', 'Rote Bete', '.']) && t4[3].matches[0].l === 'de:Rote_Bete', 'a two-word word is one token (Rote Bete)'); }
{ const d = N.readCourse(read, list); d.langs.he.lexicon['core.1'].lexemes.find(x => x.id === 'he:ve').alts = ['וּ'];
  const C5 = N.course(d), t5 = N.tokenize(C5, 'he', 'הִיא אוֹכֶלֶת גֶּזֶר וּמְלָפְפוֹנִים.'.normalize('NFC'));
  ok(t5[3].parts?.map(p => p.matches[0]?.l).join('+') === 'he:ve+he:melafefon', 'a prefix with another spelling (וּ) is split off correctly');
  const t6 = N.tokenize(N.course(N.readCourse(read, list)), 'he', 'הִיא אוֹכֶלֶת וּמְלָפְפוֹנִים.'.normalize('NFC'));
  ok(t6[2].parts?.map(p => p.matches[0]?.l).join('+') === 'he:ve+he:melafefon', '…and even without that spelling stored, the plain letter + its vowel mark is'); }
// every bank sentence reads back to the words it is annotated with
let rt = []; for (const c of C.languages) for (const s of C.lang[c].sentences) {
  const flat = []; const walk = ks => ks.forEach(t => t.parts ? walk(t.parts) : !t.p && flat.push(t.l)); walk(s.tokens);
  const got = []; for (const t of N.tokenize(C, c, s.text)) { if (t.p) continue; if (t.parts) t.parts.forEach(p => got.push(p.matches.map(m => m.l))); else got.push(t.matches.map(m => m.l)); }
  if (got.length !== flat.length || got.some((alts, i) => !alts.includes(flat[i]))) rt.push(s.id);
}
ok(!rt.length, `all ${C.languages.reduce((n, c) => n + C.lang[c].sentences.length, 0)} bank sentences tokenize back to their annotated words` + (rt.length ? ' — not: ' + rt : ''));

// ---------- the daily session ----------
const P0 = N.newLearner(C); passFoundations(P0);
let plan = N.planSession(C, P0, { day: 0, minutes: 30 });
const learnStep = plan.steps.find(s => s.kind === 'learn');
ok(plan.steps.length === 1 && learnStep && learnStep.node === 'core.1', 'a new learner: one step — learn core.1');
const he1 = learnStep.concepts.find(x => x.concept === 'verb.eat');
ok(same(he1.langs.map(x => x.lang), ['ar', 'he', 'zh', 'de']), 'the same concept is learned in every language one after the other');
ok(!learnStep.concepts.find(x => x.concept === 'det.def').langs.some(x => ['ar', 'he', 'zh'].includes(x.lang)), 'absent concepts are skipped in the languages without a word');
ok(learnStep.concepts.some(x => x.concept === 'he:et') && learnStep.concepts.some(x => x.concept === 'zh:ge'), 'words without a shared concept (אֶת, 个) are in the batch too');
for (const st of learnStep.concepts) for (const e of st.langs) { N.introduce(C, P0, e.lang, e.lex, 0); N.review(C, P0, e.lang, e.lex, 'r', true, 0); }
plan = N.planSession(C, P0, { day: 1, minutes: 30 });
const rv = plan.steps.find(s => s.kind === 'review');
ok(rv && rv.items.length === learnStep.concepts.reduce((n, c) => n + c.langs.length, 0), `next day: ${rv?.items.length} reviews due`);
const conceptOf = it => (C.lang[it.lang].lex[it.lex].senses || [])[0] || it.lex;
const runs = rv.items.map(conceptOf).filter((c, i, arr) => i === 0 || arr[i - 1] !== c);
ok(new Set(runs).size === runs.length, 'reviews are grouped by concept across the languages');
const short = N.planSession(C, P0, { day: 1, minutes: 1 });
ok(short.seconds <= 60 && short.steps.every(s => s.kind === 'review'), `a 1-minute session fits the budget (${short.seconds} s)`);
// with vegetables known in German, a grammar block is planned
plan = N.planSession(C, L, { day: 7, minutes: 30, languages: ['de'] });
ok(plan.steps.some(s => s.kind === 'grammar' && s.lang === 'de'), 'when a function is trainable, the session has a grammar block');

// ---------- an unfinished course ----------
{ const d = N.readCourse(rel => rel === 'lang/he/lexicon/veg.1.json' ? null : read(rel), list);
  const C3 = N.course(d), T = N.newLearner(C3);
  for (const c of C3.languages) for (const nid of C3.order) if (C3.nodes[nid].kind === 'lesson' && C3.lang[c].applies[nid]) { for (const id of C3.lang[c].byNode[nid]) N.introduce(C3, T, c, id, 0); N.recordCheck(C3, T, c, nid, 1, 0); }
  for (const id of C3.lang.he.byNode['core.1']) { N.review(C3, T, 'he', id, 'r', true, 0); N.review(C3, T, 'he', id, 'r', true, 1); N.review(C3, T, 'he', id, 'p', true, 0); N.review(C3, T, 'he', id, 'p', true, 1); }
  const s3 = N.nodeStates(C3, T, 'he');
  ok(s3['core.1'] === 'known' && s3['veg.1'] === 'unprepared' && s3['veg.2'] === 'locked' && N.nodeStates(C3, T, 'de')['veg.1'] === 'locked', 'a node whose words are not written yet is “unprepared” and blocks what follows, in that language only'); }

// ---------- D16: what is new for a learner is computed from the learner's languages, not written from one point of view ----------
{ const J = rel => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'library', 'languages', rel), 'utf8'));
  const d = N.readCourse(read, list); d.world = { features: J('_typology/features.json').features, languages: J('_typology/languages.json').languages, phenomena: { de: J('_phenomena/de.json').phenomena } };
  const CW = N.course(d), tr = N.forLearner(CW, 'de', ['tr']), el = N.forLearner(CW, 'de', ['el']), vi = N.forLearner(CW, 'de', ['vi']);
  const about = (r, f) => r.some(x => x.p.typology.some(t => t.feature === f));
  ok(tr.new.length > el.new.length, `German looks different from every background: ${tr.new.length} new things for a Turkish speaker, ${el.new.length} for a Greek one`);
  ok(about(tr.new, 'nom.genderCount') && about(el.familiar, 'nom.genderCount'), 'grammatical gender: new for a Turkish speaker, familiar to a Greek one');
  ok(vi.new.some(x => x.p.kind === 'lacks' && x.p.typology.some(t => t.feature === 'tone.lexical')), 'an absence counts too: “no lexical tone” is new for a Vietnamese speaker');
  { const spec = J('_phenomena/de.json').phenomena.find(p => p.specific && !(p.alsoIn || []).includes('el'));
    ok(spec && el.new.some(x => x.p.id === spec.id), `a specific phenomenon (${spec?.id}) stays new even when the tags match: only its alsoIn languages make it familiar`);
    const sv = J('_phenomena/de.json').phenomena.find(p => p.specific && (p.alsoIn || []).includes('nl'));
    ok(!sv || N.forLearner(CW, 'de', ['nl']).familiar.some(x => x.p.id === sv.id), `… and familiar to a speaker of one of them (${sv?.id}: Dutch)`); }
  ok(N.forLearner(CW, 'de', ['xx']).unknownLangs[0] === 'xx' && N.forLearner(N.course(N.readCourse(read, list)), 'de', ['el']) === null, 'a language without a profile is “unknown”; without the world data there is no guess'); }

// ---------- the word card (§4.6) ----------
const card = N.wordCard(C, L, 'de', 'de:Gurke');
ok(card.hasProfile && card.examples.length === 5 && new Set(card.examples.map(e => e.register)).size >= 2, `German Gurke: ${card.examples.length} examples in ${new Set(card.examples.map(e => e.register)).size} registers`);
ok(same(card.parts.map(p => p[1]), ['die Gurke', 'der Gurke', 'die Gurken']), 'principal parts: article, genitive, plural');
ok(same(card.flags.map(f => f.lang + ':' + f.words.map(w => w.lemma).join('/')), ['ar:خِيَار', 'he:מְלָפְפוֹן', 'zh:黄瓜', 'de:Gurke'].map(x => x.normalize('NFC'))), 'flags: the same concept in every course language');
ok(card.sections.map(s => s.key).join(',') === 'senses,facade,examples,collocations,phrases,synonyms,pitfalls,subtleties,etymology,funFacts', 'sections in order, empty ones left out');
{ // D15: every meaning a concept, shown with the others; D14: the facade as the language declares it
  const mean = card.sections.find(s => s.key === 'senses').items;
  ok(mean[0].current && mean[0].concept === 'veg.cucumber' && mean.some(m => m.concept === 'obj.junk' && m.pending && !m.current), 'meanings: the one shown first, the others with their (pending) concepts');
  const junk = N.wordCard(C, L, 'de', 'de:Gurke', { concept: 'obj.junk' }).sections.find(s => s.key === 'senses').items;
  ok(junk[0].concept === 'obj.junk' && junk[0].current && junk.some(m => m.concept === 'veg.cucumber'), 'the card for another meaning puts that meaning first');
  const fac = card.sections.find(s => s.key === 'facade').items;
  ok(fac.some(f => f.id === 'plurals' && /Gurken/.test(f.text)) && fac.every(f => f.title), 'the facade: the German parameters with their titles (plurals …)');
  ok(C.lang.de.lex['de:Gurke'].senses.includes('obj.junk') && (C.lang.de.byConcept['obj.junk'] || []).includes('de:Gurke'), 'the word belongs to every concept of its meanings');
  ok(same(C.lang.zh.lex['zh:huluobo'].measure, ['根']) || (C.lang.zh.lex['zh:huluobo'].measure || []).length > 0, 'features are readable as fields (zh measure words)');
}
ok(Object.keys(card.sections.find(s => s.key === 'synonyms').items).join(',') === 'neutral', 'synonyms are grouped by register');
ok(same(N.wordCard(C, L, 'de', 'de:Kürbis').parts.map(p => p[1]), ['der Kürbis', 'des Kürbisses', 'die Kürbisse']), 'masculine: des Kürbisses');
const slang = card.examples.find(e => e.register === 'colloquial');
ok(slang && /banger/.test(slang.tr) && slang.senseDef.includes('junk'), 'a colloquial example carries its sense: ' + slang.senseDef);
const arCard = N.wordCard(C, N.newLearner(C), 'ar', 'ar:jazar');
ok(arCard.examples.every(e => !/[ً-ْ]/.test(e.plain)) && arCard.parts.some(p => p[0] === 'one (unit noun)'), 'Arabic card: unvocalized copies of the examples; collective + unit noun in the principal parts');
ok(arCard.examples[0].unlearned.includes('الْجَزَرِ'.normalize('NFC')) || arCard.examples[0].unknown.length > 0, 'example words are checked against what the learner knows');
const fnCard = N.wordCard(C, L, 'he', 'he:et');
ok(!fnCard.hasProfile && fnCard.gloss.includes('definite direct object') && fnCard.flags.length === 1, 'a word without a concept: its role, one flag');

// ---------- the word's parameters under the word (R3, D14): wordParams ----------
{ const P = (c, id) => N.wordParams(C, id, c), row = (ps, id) => ps.find(r => r.id === id);
  const jz = P('ar', 'ar:jazar'), ids = jz.map(r => r.id);
  ok(ids.indexOf('gender') < ids.indexOf('plurals') && ids.indexOf('plurals') < ids.indexOf('dual') && ids.indexOf('dual') < ids.indexOf('unit'), 'wordParams: declaration order by default (gender → plurals → dual → unit noun)');
  const pl = row(jz, 'plurals');
  ok(pl.prominent && pl.values.length === 1 && /[\u0600-\u06ff]/.test(pl.values[0].forms[0].text) && pl.values[0].senses.length && pl.values[0].senses[0].n === 1 && pl.values[0].tags.length === 1,
    'Arabic plural: the form in Arabic letters, its kind (one tag: “sound feminine” covers “sound”), the meanings it belongs to');
  ok(row(jz, 'root').none && !row(jz, 'root').prominent && !row(jz, 'translit').prominent && row(jz, 'dual').prominent, 'a reasoned “none” and the transliteration (shown with the word) are folded; the dual is visible');
  const gu = P('de', 'de:Gurke');
  ok(row(gu, 'gender').values[0].forms[0].text === 'die Gurke' && row(gu, 'plurals').values[0].forms.some(f => f.text === 'die Gurken'), 'German noun: “die Gurke” (article + word), plural “die Gurken”');
  ok(row(gu, 'genitive')?.values[0].forms[0].text === 'der Gurke' && gu.indexOf(row(gu, 'genitive')) === gu.indexOf(row(gu, 'gender')) + 1, 'German noun: the genitive right after the article');
  const hl = P('zh', 'zh:huluobo');
  ok(row(hl, 'measure').prominent && row(hl, 'measure').values[0].forms[0].text === '根' && !row(hl, 'pinyin').prominent, 'Chinese: the measure word visible, the pinyin (under the characters already) folded');
  ok(row(P('zh', 'zh:chi'), 'neg').values[0].forms.map(f => f.text).join() === '不,没', 'Chinese: “bu+mei” shown as the words 不 · 没');
  const W = C.lang.de.language.wordFeatures.NOUN, keep = JSON.stringify(W);
  W.find(d => d.id === 'declension').order = 1; W.find(d => d.id === 'declension').prominent = false; W.find(d => d.id === 'plurals').order = 2;
  const o = P('de', 'de:Gurke');
  ok(o[0].id === 'declension' && !o[0].prominent && o[1].id === 'plurals' && o[2].id === 'gender', 'declared order / prominent win over the declaration order and the defaults');
  C.lang.de.language.wordFeatures.NOUN = JSON.parse(keep);
  ok(same(N.wordCard(C, L, 'de', 'de:Gurke').params.map(r => r.id), P('de', 'de:Gurke').map(r => r.id)), 'the word card carries the parameters (card.params)');
  ok(same(P('xx', 'de:Gurke'), []) && same(P('de', 'de:nothing'), []), 'an unknown language or word: no parameters');
}

// ---------- exercises from stored data (§6.7) ----------
{ let r = 7; const rng = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const kd = N.known(C, L, 'de'), ex = N.exercises(C, L, 'de', 'fn.definite', { k: kd, rng, max: 40 });
  const kinds = new Set(ex.map(x => x.kind));
  ok(['inflect', 'gender', 'build', 'meaning'].every(x => kinds.has(x)), `German fn.definite: ${ex.length} items of kinds ${[...kinds].join(', ')}`);
  ok(ex.filter(x => x.type === 'choose').every(x => x.options.includes(x.answer) && new Set(x.options).size === x.options.length), 'every choice has its answer among distinct options');
  const g = ex.find(x => x.kind === 'gender' && x.lex === 'de:Karotte'); ok(!g || g.answer === 'die', 'gender from the lexeme: die Karotte');
  const inf = ex.filter(x => x.kind === 'inflect');
  ok(inf.every(x => C.lang.de.lex[x.lex].forms[Object.keys(C.lang.de.lex[x.lex].forms).find(c => N.canon(c) === x.cell)] === x.answer), 'inflect: the answer is the stored form of the asked cell');
  const bs = ex.filter(x => x.kind === 'build');
  ok(bs.length && bs.every(x => { const s = C.lang.de.sentenceById[x.sentence]; return N.checkBuilt(C, 'de', x, s.tokens.filter(t => !t.p).map(t => t.t)) && !N.checkBuilt(C, 'de', x, s.tokens.filter(t => !t.p).map(t => t.t).reverse()); }), 'build: the sentence in order is right, reversed is wrong');
  ok(bs.every(x => x.tiles.length === x.size + 1), 'build: one wrong tile (another form of one of its words) among the tiles');
  // Hebrew: plural transform from the bank pair
  const kh = N.known(C, L, 'he');
  for (const id of Object.keys(C.lang.he.lex)) { N.review(C, L, 'he', id, 'r', true, 0); }
  const tr = N.exercises(C, L, 'he', 'fn.plural.noun', { rng, max: 40 }).filter(x => x.kind === 'transform');
  ok(tr.length === 1 && tr[0].change === 'Make it plural' && N.checkBuilt(C, 'he', tr[0], C.lang.he.sentenceById[tr[0].sentence].tokens.filter(t => !t.p).map(t => t.t)), 'Hebrew: “make it plural” from the variant pair, checked against the stored sentence');
  // property: every item uses only known words
  let only = true;
  for (let seed = 1; seed <= 60; seed++) {
    let q = seed; const rr = () => (q = (q * 48271) % 2147483647) / 2147483647;
    const T = N.newLearner(C); passFoundations(T);
    for (const c of C.languages) for (const id of Object.keys(C.lang[c].lex)) if (rr() < 0.5) N.review(C, T, c, id, 'r', true, 0);
    for (const c of C.languages) { const kk = N.known(C, T, c);
      for (const f of Object.keys(C.functions)) for (const x of N.exercises(C, T, c, f, { k: kk, rng: rr, max: 50 })) {
        if (x.lex && !kk.R.has(x.lex)) only = false;
        if (x.sentence) { const S = C.lang[c].sentenceById[x.sentence], un = S.req.filter(l => !kk.R.has(l)); if (un.length > S.cap || un.some(l => !(x.unknown || []).includes(l))) only = false; }
      } }
  }
  ok(only, '60 random learners: every item has at most ⌈30 %⌉ unknown words (D20), all listed as 🆕');
  // strictKnown: only known words
  let strict = true;
  { const T = N.newLearner(C); passFoundations(T); const kk = N.known(C, T, 'de');
    for (const f of Object.keys(C.functions)) for (const x of N.exercises(C, T, 'de', f, { k: kk, max: 50, strictKnown: true })) if (x.sentence && !C.lang.de.sentenceById[x.sentence].req.every(l => kk.R.has(l))) strict = false; }
  ok(strict, 'strictKnown: only sentences of known words'); }
{ // D18: the learner's languages — prototypes for a language without a profile, notes by language / type / family
  const J = rel => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'library', 'languages', rel), 'utf8'));
  const d = N.readCourse(read, list); d.world = { features: J('_typology/features.json').features, languages: J('_typology/languages.json').languages, phenomena: { de: J('_phenomena/de.json').phenomena } };
  const CW = N.course(d);
  const inf = N.learnerProfiles(CW, [{ name: 'Kirundi', type: 'agglutinating', family: 'Niger-Congo', level: 'native' }, { code: 'fr', level: 'B1' }]);
  ok(inf.length === 1 && inf[0].inferred === 'family' && inf[0].values['nom.genderCount'] === J('_typology/languages.json').languages.find(l => l.code === 'sw').values['nom.genderCount'], 'a language without a profile is inferred from its family (Kirundi → the Niger-Congo prototype); B1 languages do not fold anything');
  const byType = N.learnerProfiles(CW, [{ name: 'X', type: 'isolating' }]);
  ok(byType[0]?.inferred === 'type' && byType[0].values['tone.lexical'] !== 'none', 'without a known family, the prototype of the type (isolating → tones)');
  const notes = [{ for: 'tr', rel: 'same', text: 'a' }, { for: 'type:isolating', rel: 'new', text: 'b' }, { for: 'family:Uralic', rel: 'similar', text: 'c' }, { for: 'ja', rel: 'different', text: 'd' }];
  ok(N.notesFor(CW, notes, [{ code: 'tr' }, { code: 'fi' }]).map(n => n.text).join('') === 'ac' && N.notesFor(CW, notes, [{ name: 'X', type: 'isolating' }]).map(n => n.text).join('') === 'b', 'notes for the learner: by language, by family (fi → Uralic), by type');
  ok(N.familiarFrom(CW, [{ feature: 'nom.genderCount', value: 'three' }], [{ code: 'el' }]).join() === 'Greek (Modern)' && !N.familiarFrom(CW, [{ feature: 'nom.genderCount', value: 'three' }], [{ code: 'tr' }]).length, 'three genders: familiar from Greek, not from Turkish'); }

{ // ---------- D19: taught through the learner's native language (docs/language-packs.md §2.2, §3) ----------
  const J = rel => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'library', 'languages', rel), 'utf8'));
  const d = N.readCourse(read, list); d.world = { features: J('_typology/features.json').features, languages: J('_typology/languages.json').languages, phenomena: { de: J('_phenomena/de.json').phenomena } };
  const CW = N.course(d), nat = x => N.nativeOf(CW, x);
  const el = nat({ code: 'el' }), tr = nat({ code: 'tr' }), he = nat({ code: 'he' }), en = nat({ code: 'en' }), pt = nat({ code: 'pt' }), ko = nat({ code: 'ko' });
  ok(el.supported && el.type === 'fusional' && el.branch === 'Hellenic' && tr.supported && tr.type === 'agglutinating' && tr.family === 'Turkic' && /^Semitic/.test(he.branch) && !he.supported && !ko.supported,
    'nativeOf: a code is completed from its profile (type, family, branch); supported = a UI locale (el, tr yes; he, ko no)');
  { const I18N = fs.readFileSync(path.join(ROOT, 'src', 'features', 'i18n', 'domain', 'locales.ts'), 'utf8'), tags = [...I18N.matchAll(/\{ tag: '([a-z]{2,3}(?:-[A-Za-z]+)?)', name:(?![^}]*pseudo)/g)].map(m => m[1].split('-')[0]);
    ok(JSON.stringify(N.SUPPORTED_NATIVES) === JSON.stringify([...new Set(tags)]) && N.SUPPORTED_NATIVES.includes('tr'), 'SUPPORTED_NATIVES = the languages of the UI locales (one source of truth; tr included): ' + N.SUPPORTED_NATIVES.join(' ')); }
  ok(N.nativeOf(CW, null, [{ code: 'ru', level: 'C2' }, { code: 'tr', level: 'native' }]).code === 'tr' && N.nativeOf(CW, { code: 'el' }, [{ code: 'tr', level: 'native' }]).code === 'el' && N.nativeOf(CW, null, null) === null && N.nativeOf(CW, null, [{ code: 'fr', level: 'B1' }]) === null,
    'nativeOf: the account’s setting wins; else the course’s known language at level native; else unknown');
  const ki = N.nativeOf(CW, { name: 'Kirundi', type: 'agglutinating', family: 'Niger-Congo' });
  ok(!ki.code && ki.type === 'agglutinating' && !ki.supported && N.learnerProfiles(CW, N.nativeKnows(ki))[0]?.inferred === 'family', 'a native language without a profile: its type and family; the familiar parts inferred from its family');
  const notes = [{ for: 'el', rel: 'similar', text: 'EL' }, { for: 'en', rel: 'same', text: 'EN' }, { for: 'tr', rel: 'new', text: 'TR' }, { for: 'ja', rel: 'new', text: 'JA' }, { for: 'fa', rel: 'new', text: 'FA' },
    { for: 'type:agglutinating', rel: 'new', text: 'AGG' }, { for: 'type:fusional', rel: 'similar', text: 'FUS' }, { for: 'branch:Semitic', rel: 'different', text: 'SEM' }];
  const seen = (ns, n, o) => N.contrastFor(ns, n, o).yours.flatMap(g => g.notes).map(x => x.text).join();
  const secs = r => ['yours', 'learning', 'others'].map(k => r[k].map(g => g.for + ':' + g.notes.map(n => n.text).join('+') + (g.seeAlso ? '@' + g.seeAlso.map(x => x.fn).join('+') : '')).join(' ')).join(' | ');
  ok(seen(notes, el) === 'EL' && seen(notes, en) === 'EN' && seen(notes, nat({ code: 'ja' })) === 'JA' && seen(notes, tr) === 'TR', 'contrastFor: a native sees the notes for its own language first (el → el, en → en, tr → tr: no English for a Greek speaker)');
  ok(seen(notes, he) === 'SEM' && seen(notes, ko) === 'AGG' && seen(notes, nat({ code: 'fa' })) === 'FA', 'contrastFor: a native language without notes of its own: its branch (he → Semitic), else its type (ko → agglutinating); one with notes (fa) sees them');
  ok(seen([...notes, { for: 'family:Turkic', rel: 'same', text: 'TURKIC' }], nat({ name: 'Gagauz', type: 'agglutinating', family: 'Turkic' })) === 'TURKIC' && seen(notes, pt) === 'FUS' && seen(notes, ki) === 'AGG' && seen(notes, null) === '' && seen(null, el) === '',
    'contrastFor: branch ▸ family ▸ type; a supported native without a note of its own gets its type’s; no native: no “yours” section');
  ok(seen([...notes, { for: 'tr', rel: 'new', text: 'MINE', ai: true }], tr) === 'TR,MINE' && seen([...notes, { for: 'Kirundi', rel: 'new', text: 'KI', ai: true }], ki) === 'AGG,KI' && seen([...notes, { for: 'tr', text: 'X', ai: true }], el) === 'EL',
    'contrastFor: notes the learner asked Claude for (ai) join their own language; never those for another language');
  { const all = [...notes, { for: 'de', rel: 'different', text: 'DE' }, { for: 'ar', rel: 'new', text: 'AR' }, { for: 'zh', rel: 'new', text: 'ZH' }, { for: 'fi', rel: 'new', text: 'FI' }];
    const r = N.contrastFor(all, el, { speaks: N.speaksOf([{ code: 'el', level: 'native' }, { code: 'en', level: 'C1' }, { code: 'fr', level: 'B2' }], el), learning: ['ar', 'de', 'he'], page: 'ar', seeAlso: [{ lang: 'de', fn: 'fn.x' }, { lang: 'zh', fn: 'fn.y' }, { lang: 'ar', fn: 'fn.self' }] });
    ok(secs(r) === 'el:EL en:EN | de:DE@fn.x | zh:ZH@fn.y ja:JA tr:TR fa:FA fi:FI type:agglutinating:AGG type:fusional:FUS branch:Semitic:SEM',
      'contrastFor sections: yours = native first, then C1 / C2 (B2 not); learning = the other course languages studied, with their seeAlso links; others = every other language (supported natives first), then type / branch notes; never the page’s own language: ' + secs(r));
    ok(r.yours[1].level === 'C1' && r.yours[0].native && r.others.every(g => g.kind === (g.for.includes(':') ? g.for.split(':')[0] : 'lang')) && N.contrastNotes(r).length === 11 && N.contrastNotes(r, { folded: false }).length === 3,
      'contrastFor: group kind and level; contrastNotes (with or without the folded section)');
    const r2 = N.contrastFor(all, he, { learning: ['ar', 'de'], page: 'de' });
    ok(secs(r2) === 'he:SEM | ar:AR | en:EN el:EL zh:ZH ja:JA tr:TR fa:FA fi:FI type:agglutinating:AGG type:fusional:FUS' && r2.yours[0].via === 'branch:Semitic',
      'contrastFor: an unsupported native shown through its branch at its place (group.via); the branch note is not repeated in the others: ' + secs(r2)); }
  ok(JSON.stringify(N.speaksOf([{ code: 'el', level: 'native' }, { code: 'EN', level: 'c1' }, { code: 'de', level: 'B2' }, { name: 'Kirundi', level: 'C2' }, { code: 'en', level: 'C2' }], el)) === '[{"code":"en","level":"C1"},{"name":"Kirundi","level":"C2"}]',
    'speaksOf: the C1 / C2 languages in the learner’s order, once each, without the native one');
  { const md = N.noteMarkdown('Two points:\n- **one** is *eins*\n- two\n→ zwei — δύο\n\n1. a\n2. b\n\n→ ich habe gegessen — έχω φάει\nAnd 2 * 3 = 6, *x');
    ok(md.map(b => b.t).join() === 'p,ul,ol,ex,p' && md[1].items.length === 2 && md[1].items[0].lines[0][0].t === 'b' && md[1].items[0].lines[0][2].t === 'i' && md[1].items[1].ex[0][0].s === 'zwei — δύο' && md[2].start === 1 && md[3].inl[0].s === 'ich habe gegessen — έχω φάει' && md[4].lines[0].every(x => x.t === 'text') && md[4].lines[0].map(x => x.s).join('') === 'And 2 * 3 = 6, *x',
      'noteMarkdown: paragraphs, - and 1. lists, **bold**, *italic*, → examples (under an item or alone); stray stars stay text');
    ok(N.noteMarkdown('<b>x</b> [l](u) # h').length === 1 && N.noteMarkdown('<b>x</b> [l](u) # h')[0].lines[0][0].s === '<b>x</b> [l](u) # h' && !N.noteMarkdown('').length, 'noteMarkdown: no HTML, links or headings — they stay text'); }
  // the explanation locale
  const X = o => N.explanationLocale(o);
  ok(X({ native: el, uiLocale: 'el' }) === 'en' && X({ native: el, uiLocale: 'ru', facades: { el: 'on' } }) === 'el' && X({ native: tr, uiLocale: 'el', facades: { el: 'on' } }) === 'el' && X({ native: tr, uiLocale: 'fr', facades: { el: 'on' } }) === 'en',
    'explanationLocale: the native language’s facade, else the UI locale’s, else the master');
  ok(X({ native: el, facades: { el: 'preview' } }) === 'en' && X({ native: el, facades: { el: 'preview' }, preview: true }) === 'el' && X({ native: el, facades: { el: 'draft' }, preview: true }) === 'en' && X({ native: el, facades: { el: 'draft' }, drafts: true }) === 'el',
    'explanationLocale: preview facades only on preview hosts, drafts only with config.i18nDrafts');
  ok(X({ native: el, facades: { el: { status: 'on', coverage: { 1: { total: 10, done: 6, stale: 0, missing: 4 } } } } }) === 'en' && X({ native: el, facades: { el: { status: 'on', coverage: { 1: { total: 10, done: 8, stale: 2, missing: 0 }, 2: { total: 5, done: 0, stale: 0, missing: 5 } } } } }) === 'el',
    'explanationLocale: a facade is offered only with Tier 1 complete (lang_facade.py coverage; stale texts still count)');
  ok(X({ native: el, override: 'en', facades: { el: 'on' } }) === 'en' && X({ native: nat({ code: 'ru' }), override: 'el', facades: { el: 'on', ru: 'on' } }) === 'el' && X({ native: el, override: 'de', facades: { el: 'on' } }) === 'el',
    'explanationLocale: the learner’s choice (settings.speaker) first, when it can be shown');
  ok(X({ native: nat({ code: 'zh' }), uiLocale: 'zh-Hant', facades: { 'zh-Hans': 'on', 'zh-Hant': 'on' } }) === 'zh-Hant' && X({ native: nat({ code: 'es' }), facades: { 'es-ES': 'on' } }) === 'es-ES' && X({ native: nat({ code: 'ar' }), facades: ['ar-EG'] }) === 'ar-EG',
    'explanationLocale: a language matches its locales (zh → the UI’s script, es → es-ES, ar → ar-EG)');
  { const rl = N.nativeRule(el, { speaks: [{ code: 'en', name: 'English' }], learning: [{ code: 'de', name: 'German' }, { code: 'ar', name: 'Arabic' }] });
    ok(/native language: Greek \(Modern\) \(el\)\. When you compare, compare with it first/.test(rl) && /also speaks English \(en\) at level C1 \/ C2/.test(rl) && /learning in this course \(German \(de\), Arabic \(ar\)\)/.test(rl) && /Never refer to any other language/.test(rl)
      && /Kirundi, a language of the agglutinating type \(Niger-Congo family\)\. When you compare with it, compare only with that type/.test(N.nativeRule(ki)) && /native language is not known/.test(N.nativeRule(null)),
      'the rule for every AI prompt: the native language (or its type) first, the C1 / C2 languages, the course languages — never any other'); }
  { const L0 = N.newLearner(CW, { knows: [{ code: 'en', level: 'C1' }] }), sys = [N.aiTask(CW, L0, 'de', { kind: 'translate', gloss: 'x', reference: ['y'], answer: 'z' }, { native: ki }).system, N.readerTask(CW, L0, 'de', { native: ki }).system, N.tutorTask(CW, L0, 'de', {}, { native: ki }).system];
    ok(sys.every(s => s.includes('agglutinating type') && s.includes('Never refer to any other language') && /also speaks [^.]*\(en\)/.test(s)), 'aiTask, readerTask and tutorTask tell the AI the native language (its type), the C1 / C2 languages and the rule'); }
  ok(N.familiarFrom(CW, [{ feature: 'nom.genderCount', value: 'three' }], N.nativeKnows(el)).length === 1 && !N.familiarFrom(CW, [{ feature: 'nom.genderCount', value: 'three' }], N.nativeKnows(tr)).length && !N.nativeKnows(null).length
    && N.familiarFrom(CW, [{ feature: 'nom.genderCount', value: 'three' }], [...N.nativeKnows(tr), { code: 'el', level: 'C1' }]).length === 1 && !N.familiarFrom(CW, [{ feature: 'nom.genderCount', value: 'three' }], [...N.nativeKnows(tr), { code: 'el', level: 'B2' }]).length,
    'familiar (D18, R1) from the native language and the C1 / C2 ones (not B2)'); }
{ // ---------- D19 §3: a locale facade over the pilot course — the texts change, the exercises do not ----------
  const PD = path.join(__dirname, '..', 'library', 'languages', 'polyglot-semitic-zh-de'), FX = path.join(__dirname, 'fixtures', 'lang-facade', 'el');
  const rp = rel => { const p = path.join(PD, rel); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
  const lp = rel => { const p = path.join(PD, rel); return fs.existsSync(p) ? fs.readdirSync(p).filter(f => f.endsWith('.json')).sort() : []; };
  const d = N.readCourse(rp, lp), C0 = N.course(d), before = JSON.stringify(d.langs.de.grammar['fn.definite']);
  const texts = {}; for (const f of fs.readdirSync(FX).filter(f => f !== 'facade.json')) Object.assign(texts, JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8')));
  const head = JSON.parse(fs.readFileSync(path.join(FX, 'facade.json'), 'utf8')), fac = { locale: head.locale, status: head.status, texts };
  ok(N.facadeAddress('g:de:fn.definite/blocks/0/rows/0/0').join('|') === 'g|de:fn.definite|blocks,0,rows,0,0' && N.facadeAddress('x:ar:khala/profile/pitfalls/0')[1] === 'ar:khala' && !N.facadeAddress('zz:x/y') && N.facadeAddress('ty:core/intro')[0] === 'ty' && Object.keys(N.facadeTexts(fac)).length === Object.keys(texts).length,
    'facade addresses: a root + an id + a JSON pointer; unknown roots are ignored');
  const D = N.applyFacade(d, fac), CF = N.course(D), g = CF.lang.de.grammar['fn.definite'];
  ok(CF.explainLang === 'el' && CF.masterLang === 'en' && C0.explainLang === 'en' && C0.masterLang === 'en' && JSON.stringify(d.langs.de.grammar['fn.definite']) === before && N.applyFacade(d, { locale: 'en', texts }) === d,
    'applyFacade: a new course in the facade’s locale (explainLang el, masterLang en); the master is untouched; the master’s own locale is the master');
  ok(/^Τα γερμανικά/.test(g.summary) && /^Τα ο \/ η \/ το/.test(g.notes[0].text) && g.notes[3].text === C0.lang.de.grammar['fn.definite'].notes[3].text && g.blocks[0].rows[0][0] === 'ο/η/το (οριστικό)' && g.blocks[0].rows[0][1] === 'der Tisch'
    && CF.concepts['pron.i'].gloss === 'εγώ' && CF.functions['fn.definite'].title.startsWith('Το οριστικό') && CF.lang.de.sentenceById['de.c01_04.001'].gloss === 'Σήμερα ξύπνησα στις έξι.',
    'applyFacade: the translated texts at their addresses (summary, a note, a table label, a gloss, a title); everything else stays the master (target-language cells too)');
  const k = { R: new Set(Object.keys(CF.lang.de.lex)), P: new Set() }, ids = Object.keys(CF.lang.de.lex), L0 = N.newLearner(C0); for (const id of ids) N.review(C0, L0, 'de', id, 'r', 'good', 0);
  const L1 = N.fromKV(CF, N.toKV(C0, L0)), kk = c => N.known(c, c === C0 ? L0 : L1, 'de');
  const clocks = c => N.clockItems(c, c === C0 ? L0 : L1, 'de', { k: kk(c), rng: N.seeded(7), max: 50 }).map(it => it.sentence + '=' + JSON.stringify(it.time)).sort().join();
  const dates = c => N.dateItems(c, c === C0 ? L0 : L1, 'de', { k: kk(c), rng: N.seeded(7), max: 50 }).filter(it => it.kind === 'sentence2date').map(it => it.sentence).sort().join();
  ok(clocks(C0) && clocks(C0) === clocks(CF) && CF.lang.de.sentenceById['de.c01_04.001'].time.h === 6 && dates(C0) === dates(CF),
    'a translated gloss changes no exercise: the times and dates come from the master (s.time, s.date), the same clock and date items');
  ok(N.parallelGroups(CF).length === N.parallelGroups(C0).length && N.equivalents(CF, 'ar', 'ar.c01_04.013', 'de').join() === 'de.c01_04.022',
    'the parallel sentences are the same through the facade (s.mk from the master), though the two glosses now differ');
  { const D2 = JSON.parse(JSON.stringify(d)); D2.course.explainLang = 'el'; D2.course.masterLang = 'en'; for (const s of D2.langs.de.bank) if (s.id === 'de.c01_04.001') s.gloss = 'Woke up at six.';
    const C2 = N.course(D2); ok(N.clockOf(C2, 'de', C2.lang.de.sentenceById['de.c01_04.001']) === null, 'a gloss that is not the master’s is never read (no stamp, no time)'); }
  { const [code, fid] = (() => { for (const c of C0.languages) for (const [f, g] of Object.entries(C0.lang[c].grammar)) if ((g.quiz || []).length && g.quiz[0].options.includes(g.quiz[0].answer)) return [c, f]; return []; })();
    const q = C0.lang[code].grammar[fid].quiz[0], at = q.options.indexOf(q.answer), qf = { locale: 'el', texts: { [`g:${code}:${fid}/quiz/0/answer`]: 'μια μετάφραση που δεν είναι επιλογή', ...Object.fromEntries(q.options.map((o, i) => [`g:${code}:${fid}/quiz/0/options/${i}`, 'επιλογή ' + i])) } };
    const q2 = N.course(N.applyFacade(d, qf)).lang[code].grammar[fid].quiz[0];
    ok(q2.answer === 'επιλογή ' + at && q2.options.includes(q2.answer), `a quiz through a facade: its answer is the option it was in the master, whatever the translation says (${code} ${fid})`); }
  { const st = N.masterStamps(d); ok(Object.keys(st).length === C0.languages.reduce((n, c) => n + C0.lang[c].sentences.length, 0) && st['de.c01_04.118'].date.m === 5 && st['de.c01_04.001'].time.h === 6 && /^[0-9a-z]+$/.test(st['de.c01_04.001'].mk.k),
    'masterStamps: a meaning key for every sentence, the time and the date where one is named (what tools/build.py stores)'); }
  // word profiles: translated texts, the bridges still parse the master's
  const lx = Object.values(C0.lang.ar.lex).find(x => /Turkish/.test(x.profile?.etymology?.text || '') || (x.profile?.pitfalls || []).some(p => /false friend/i.test(p)));
  const map = Object.fromEntries(C0.languages.flatMap(c => Object.values(C0.lang[c].lex).filter(x => x.profile).map(x => [x.id, x.profile])));
  const pf = { locale: 'el', texts: { [`x:${lx.id}/profile/etymology/text`]: 'Ελληνική μετάφραση.', ...Object.fromEntries((lx.profile.pitfalls || []).map((p, i) => [`x:${lx.id}/profile/pitfalls/${i}`, 'Παγίδα ' + i])) } };
  const map2 = N.facadeProfiles(map, pf), dP = N.applyFacade(d, pf), CP = N.course(dP);
  ok(map2[lx.id].etymology.text === 'Ελληνική μετάφραση.' && map[lx.id].etymology.text !== map2[lx.id].etymology.text && map2[lx.id].$m.etymology === map[lx.id].etymology.text && CP.lang.ar.lex[lx.id].profile.etymology.text === 'Ελληνική μετάφραση.',
    'facadeProfiles / applyFacade: a word’s profile texts translated, the master’s kept for the bridges ($m)');
  const kinds = c => N.bridges(c).list.map(b => b.kind + b.a.lex + b.b.lex).sort().join() + '|' + N.knownLinks(c, 'ar', lx.id).map(x => x.code + x.word + x.kind).join();
  ok(kinds(C0) === kinds(CP), `the bridges and links (${N.bridges(C0).list.length}) are the same through a facade that translates etymologies and pitfalls (${lx.id})`);
}

// ---------- storage ----------
const kv = N.toKV(C, L);
ok(Object.keys(kv).every(k => k === 'settings' || /^lang:(de|ar|he|zh):(node|fn):/.test(k)) && !!kv['lang:de:node:core.1'], `stored per (language, node): ${Object.keys(kv).filter(k => k !== 'settings').join(', ')}`);
const back = N.fromKV(C, JSON.parse(JSON.stringify(kv)));
ok(same(back.langs.de, L.langs.de) && same(N.nodeStates(C, back, 'de'), N.nodeStates(C, L, 'de')), 'round trip through storage keeps every state');
ok(N.dayNumber(new Date(2026, 9, 7, 23, 59)) - N.dayNumber(new Date(2026, 9, 7, 0, 1)) === 0 && N.dayNumber(new Date(2026, 9, 8, 0, 1)) - N.dayNumber(new Date(2026, 9, 7, 23, 59)) === 1, 'days change at local midnight');
let threw = false; try { N.review(C, L, 'de', 'de:Tomate', 'r', true, 0); } catch (e) { threw = /unknown word/.test(e.message); }
ok(threw, 'a review of an unknown word is refused');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
