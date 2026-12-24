/* ---------- the words (P2 of the redesign, docs/TECH_DEBT.md TD-12): a node, a concept, a word's card, the field map, name them
   all, settings, peculiarities, the comparison notes and the vocabulary depth are Lit screens (src/ui/screens/languages/lang-words.ts,
   lang-card.ts, lang-notes.ts, lang-vocab.ts, lang-deep.ts, lang-peculiar.ts; their models in src/adapters/lang-legacy/words*.ts).
   What the other files of engine/lang still call of them, until their own port, makes those elements or asks the words' port: ---------- */
/** The ports of the open course (src/adapters/lang-legacy/index.ts). */
const wordsPorts = () => window.NoemaShell.area5.now().langPorts();
/** An element of the words with the ports of the open course (the words' and the course's). */
function wordsEl(tag, props = {}) {
  const P = wordsPorts(), e = document.createElement(tag);
  Object.assign(e, { words: P.words, port: P.course, ...props });
  return e;
}
/** A concept or a word as a tile (rt: lessons.ts). */
const conceptTile = (c, { cid = null, lex = null } = {}) => wordsEl('noema-lang-tile', { code: c, cid: cid || '', lex: lex || '' });
/** The parameters of a word (rt: exercises.ts, the first meeting with a word, compact). */
const paramsBlock = (c, params, { compact = false, max = 6 } = {}) => wordsEl('noema-lang-params', { code: c, params: params || [], compact, max });
/** One line of a word's first parameters (00_base.js newWordsList). */
const paramsLine = (c, lid) => wordsEl('noema-lang-paramline', { code: c, lex: lid });
/** Everything about one word, over the page (00_base.js wordPopup). */
const wordCardView = (c, lid, concept = null) => wordsEl('noema-lang-wordcard', { code: c, lex: lid, concept: concept || '' });

const CONNOTATION = { positive: '🙂', negative: '🙁', neutral: '😐', mixed: '🤔' };   // + lang.card.conn.<connotation> (13_aspects.js)
/** A code of a word profile in words of the explanation language (a value the catalog does not know stays as the course wrote it):
    registers lc.expl.reg.*, phrase kinds lc.expl.phraseKind.* (langcore's words), status lang.expl.status.*, domains lang.expl.domain.* (13_aspects.js). */
const codeWord = (prefix, v) => v != null && v !== '' && window.NoemaI18n && NoemaI18n.has(prefix + v) ? LE(prefix + v) : v;
const regWord = r => codeWord('lc.expl.reg.', r), regWords = rs => [].concat(rs || []).map(regWord).join(', ');

/* ---------- R1 / R2: the comparison notes of a place, a text in the Markdown subset, a mixed text's foreign runs (lang-card.ts
   noema-lang-notes, -md, -runs; their models in words-notes.ts), for 13_aspects.js and the grammar's adapter (rt), until their
   ports. ---------- */
/** The notes of a place for the learner on screen (page: the language shown, null for a shared page such as the typology card),
 *  as contrastView draws them. Until the native language is known no comparison at all (§2.2). */
const contrastL = (notes, page = null, seeAlso = []) => ({ place: { notes: notes || [], page, seeAlso } });
/** The sections of a place's notes (contrastL), or of notes langcore's contrastFor already sorted → [element] (none when empty).
 *  opts: {fid (seeAlso links), compact (inside a block, a phenomenon), cls (an extra class), tail (an element at the end of
 *  “yours”: the ✨ button)}. */
function contrastView(r, { fid = null, compact = false, cls = '', tail = null } = {}) {
  const W = wordsPorts().words, m = r?.place ? W.notes(r.place.notes, r.place.page, r.place.seeAlso, fid) : W.contrast(r || {}, fid);
  return m.yours.length || m.learning.length || m.others.length || tail ? [wordsEl('noema-lang-notes', { model: m, compact, cls, tail })] : [];
}
/** The notes of one place (a block, a phenomenon: notes; c: the language on screen) as the sections. */
const notesSections = (notes, c, opts = {}) => contrastView(contrastL(notes, c, opts.seeAlso || []), opts);
/** A text in the Markdown subset (R2). inline: one plain paragraph comes back as a span. */
const mdView = (text, { forLang = null, inline = false, cls = '' } = {}) => wordsEl('noema-lang-md', { text: String(text ?? ''), forLang: forLang || '', inline, cls });
/** A mixed text: every run of another script in its language. */
const scriptRuns = (s, forLang = null) => [wordsEl('noema-lang-runs', { text: String(s ?? ''), forLang: forLang || '' })];

/* ---------- the course's home and the frame (10_shell.js, 99z_frame.js), until their port: the two questions on the home and the
   chooser of languages in a sheet (lang-vocab.ts noema-lang-native-ask; words.ts studyAll). ---------- */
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
