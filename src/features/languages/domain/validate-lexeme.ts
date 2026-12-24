/**
 * The checks of one word of a lexicon file (docs/LANGUAGES.md §4.5) that the validator of a course folder (validate.ts) and
 * the checks of Claude's answers and packages (lang-claude.ts checkLexemes) share: its forms (paradigm cells, vowel marks,
 * the citation cell), its contrasts, the gender of a noun and the Chinese fields. One source, the same words in both.
 */
import { canon, cellErrors, hasMarks, isHan, letters, pinyinSplit, pinyinSyllableErrors, pinyinTone } from './langlib.ts';
import { chars, dicts, get, hasKey, isObj, iter, type Issues, plen, pyIn, pyStr, truthy, type Obj } from './py.ts';
import { GENDERED_NOUNS } from './validate-rules.ts';
import { needStr } from './validate-world.ts';

const S = pyStr;

/** The forms of word x of language L: every cell valid (UniMorph tags + the language's extraTags) and filled, no cell twice,
    every cell its part of speech (and class) needs, vowel marks where the language stores them, the lemma = the citation cell. */
export function checkForms(
  v: Issues,
  w: string,
  L: string,
  x: Obj,
  pcells: Obj,
  citation: Obj,
  marks: boolean,
  extra: ReadonlySet<string>,
): void {
  let forms = get(x, 'forms');
  const pos = get(x, 'pos');
  const key = truthy(get(x, 'class')) ? `${S(pos)}.${S(get(x, 'class'))}` : S(pos);
  const req = hasKey(pcells, key) ? get(pcells, key) : hasKey(pcells, S(pos)) ? get(pcells, S(pos)) : [];
  if (forms !== undefined && forms !== null && !isObj(forms)) {
    v.E(w, '“forms” must be an object');
    forms = {};
  }
  const fobj = isObj(forms) ? forms : {};
  const seen = new Map<string, string>();
  for (const [c, f] of Object.entries(fobj)) {
    for (const e of cellErrors(c, extra)) v.E(w, `cell ${c}: ${e}`);
    const cc = canon(c);
    if (seen.has(cc)) v.E(w, `cells ${seen.get(cc) ?? ''} and ${c} are the same`);
    seen.set(cc, c);
    if (!(typeof f === 'string' && f.trim())) v.E(w, `cell ${c}: empty form`);
    else if (marks && letters(f).length > 1 && !hasMarks(L, f))
      v.E(w, `cell ${c}: “${f}” has no vowel marks (store ${L} forms fully vocalized)`);
  }
  for (const c of iter(req)) if (!seen.has(canon(S(c)))) v.E(w, `missing cell ${S(c)}`);
  let plene = truthy(get(x, 'plene')) ? get(x, 'plene') : {};
  if (!isObj(plene)) {
    v.E(w, '“plene” must map cells to the full unvocalized spelling');
    plene = {};
  }
  for (const [c, f] of Object.entries(plene as Obj)) {
    if (!seen.has(canon(c))) v.E(w, `plene: no cell ${c}`);
    else if (hasMarks(L, S(f))) v.E(w, `plene ${c}: “${S(f)}” must be written without vowel marks`);
  }
  const cc = hasKey(citation, key) ? get(citation, key) : get(citation, S(pos));
  if (truthy(cc) && truthy(fobj)) {
    const sc = seen.get(canon(S(cc)));
    if (sc === undefined) v.E(w, `missing citation cell ${S(cc)}`);
    else if (fobj[sc] !== get(x, 'lemma')) v.E(w, `the lemma “${S(get(x, 'lemma'))}” must be the ${S(cc)} form “${S(fobj[sc])}”`);
  }
  const lemma = hasKey(x, 'lemma') ? S(get(x, 'lemma')) : '';
  if (marks && letters(lemma).length > 1 && !hasMarks(L, lemma)) v.E(w, 'the lemma has no vowel marks');
}

/** The rest of word x of language L: its contrasts name its own concepts, a noun of a gendered language states its gender,
    a Chinese word is written in characters with its traditional form, its pinyin and (a noun) its measure words. */
export function checkWordShape(v: Issues, w: string, L: string, x: Obj): void {
  const pos = get(x, 'pos');
  const lemma = hasKey(x, 'lemma') ? S(get(x, 'lemma')) : '';
  for (const ct of dicts(get(x, 'contrasts'))) {
    if (!iter(get(x, 'senses')).includes(get(ct, 'concept')))
      v.E(w, `contrasts: “${S(get(ct, 'concept'))}” is not one of the word's concepts`);
    for (const k of ['axis', 'value']) needStr(v, w + ' · contrasts', ct, k);
  }
  if (pos === 'NOUN' && GENDERED_NOUNS.has(L) && get(x, 'class') !== 'plt' && !pyIn(get(x, 'gender'), ['MASC', 'FEM', 'NEUT']))
    v.E(w, 'gender is required (MASC, FEM or NEUT)');
  if (L === 'zh') {
    const lm = chars(lemma);
    const hans = lm.filter(isHan);
    if (hans.length !== lm.length) v.E(w, `“${lemma}” must be written in characters only`);
    const trad = get(x, 'trad');
    if (!truthy(trad) || plen(S(trad)) !== lm.length)
      v.E(w, 'the traditional form (trad) is required, with as many characters as the lemma');
    const syl = pinyinSplit(hasKey(x, 'pinyin') ? S(get(x, 'pinyin')) : '');
    const lastSyl = syl.at(-1) ?? '';
    const baseOf = (s: string): string => {
      const r = pinyinTone(s);
      return typeof r === 'string' ? (r[0] ?? '') : r[0];
    };
    const erhuaish = lemma.endsWith('儿') && syl.length > 0 && lastSyl.endsWith('r') && lm.length > 1 && baseOf(lastSyl) !== 'er';
    if (!syl.length) v.E(w, 'pinyin is required (syllables separated by spaces)');
    else if (syl.length !== lm.length - (erhuaish ? 1 : 0))
      // erhua: 哪儿 nǎr
      v.E(w, `${syl.length} pinyin syllables for ${lm.length} characters`);
    const erhua = erhuaish && syl.length === lm.length - 1;
    syl.forEach((s, i) => {
      for (const e of pinyinSyllableErrors(erhua && i === syl.length - 1 ? chars(s).slice(0, -1).join('') : s)) v.E(w, e); // huìr, nǎr: the syllable without its r
    });
    const ms = hasKey(get(x, 'features'), 'measure') ? get(get(x, 'features'), 'measure') : get(x, 'measure');
    if (pos === 'NOUN' && !truthy(ms) && !truthy(get(x, 'measureNone')))
      v.E(w, 'a noun needs its measure word(s) (features.measure), or {"none": "<why>"} (人们)');
  }
}
