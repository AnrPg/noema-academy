/* ---------- the words (P2 of the redesign, docs/TECH_DEBT.md TD-12): a node, a concept, a word's card, the field map, name them
   all, settings, peculiarities and the vocabulary depth are Lit screens (src/ui/screens/languages/lang-words.ts, lang-card.ts,
   lang-vocab.ts, lang-deep.ts, lang-peculiar.ts; their models in src/adapters/lang-legacy/words*.ts). What the other files of
   engine/lang still call of them, until their own port, makes those elements: ---------- */
/** An element of the words with the ports of the open course (the words' and the course's). */
function wordsEl(tag, props = {}) {
  const P = window.NoemaShell.area5.now().langPorts(), e = document.createElement(tag);
  Object.assign(e, { words: P.words, port: P.course, ...props });
  return e;
}
/** A node that is a lesson is drawn by its own page (55_lesson.js): the Lit view answers every other node. */
VIEWS.node = (v, r) => VIEWS.lesson(v, r);
/** A concept or a word as a tile (55_lesson.js). */
const conceptTile = (c, { cid = null, lex = null } = {}) => wordsEl('noema-lang-tile', { code: c, cid: cid || '', lex: lex || '' });
/** The table of a meaning in every language studied (80_poly.js): noema-lang-compare (src/ui/screens/languages/lang-others.ts). */
const compareTable = cid => wordsEl('noema-lang-compare', { concept: cid });
/** The parameters of a word (40_ex.js: the lesson's introduction of a word, compact). */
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
