/**
 * The word profile of a lexeme (docs/LANGUAGES.md §4.6, D15): register, senses (every meaning a concept, or a nuance of
 * one), examples that contain the word, collocations, phrases, synonyms, etymology, pitfalls and subtleties. Formerly
 * tools/validate_lang.py check_profile, with the same words.
 */
import { hasMarks, nfc } from './langlib.ts';
import { arr, casefold, dicts, get, hasKey, isObj, iter, type Issues, plen, pyIn, pyStr, sorted, truthy, type Obj } from './py.ts';
import { checkNotes, needStr, type World } from './validate-world.ts';

/** words that get a full profile (§4.6) */
export const CONTENT_POS: ReadonlySet<string> = new Set(['NOUN', 'VERB', 'ADJ', 'ADV']);
const REGISTERS = new Set([
  ...['neutral', 'formal', 'informal', 'colloquial', 'slang', 'vulgar', 'literary', 'poetic', 'technical', 'scientific', 'children'],
  ...['regional', 'dialectal', 'archaic', 'obsolete', 'dated', 'euphemistic', 'humorous', 'pejorative', 'honorific', 'religious'],
]);
const WORD_STATUS = new Set(['current', 'dated', 'archaic', 'obsolete', 'rare', 'neologism']);
const CONNOTATION = new Set(['neutral', 'positive', 'negative', 'mixed']);
const PHRASE_KINDS = new Set(['idiom', 'proverb', 'saying', 'quote', 'slang', 'colloquial', 'fixed expression']);
const CEFR = new Set(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
const sIn = (s: ReadonlySet<string>, v: unknown): boolean => typeof v === 'string' && s.has(v);

/** Does the text use the word (any of its forms, its lemma, or a full spelling)? Vowel marks must match too. */
export function containsWord(lj: Obj, x: Obj, text: string): boolean {
  let t = nfc(text);
  let cands: unknown[] = [
    hasKey(x, 'lemma') ? get(x, 'lemma') : '',
    ...Object.values(isObj(get(x, 'forms')) ? (get(x, 'forms') as Obj) : {}),
  ];
  cands.push(...Object.values(isObj(get(x, 'plene')) ? (get(x, 'plene') as Obj) : {}));
  if (truthy(get(lj, 'capitalizeFirst'))) {
    t = casefold(t);
    cands = cands.map(c => casefold(pyStr(c)));
  }
  return cands.some(c => truthy(c) && t.includes(nfc(pyStr(c))));
}

export function checkProfile(
  v: Issues,
  w: string,
  L: string,
  lj: Obj,
  x: Obj,
  required: boolean,
  pending: ReadonlySet<unknown>,
  world: World,
): void {
  const pr = get(x, 'profile');
  const content = typeof get(x, 'pos') === 'string' && CONTENT_POS.has(get(x, 'pos') as string);
  if (pr === undefined || pr === null) {
    if (required && content) v.E(w, 'a word profile is required for content words (docs/LANGUAGES.md §4.6)');
    return;
  }
  if (!isObj(pr)) {
    v.E(w, 'profile must be an object');
    return;
  }
  const pw = w + ' · profile';
  if (hasKey(pr, 'notes')) checkNotes(v, pw, get(pr, 'notes'), world.profiles, world.families, world.branches); // D19: comparisons of the word with a learner's language
  const regs = (r: unknown): unknown[] => (typeof r === 'string' ? [r] : truthy(r) ? iter(r) : []);
  const regOk = (where: string, r: unknown): void => {
    for (const g of regs(r)) if (!sIn(REGISTERS, g)) v.E(where, `unknown register “${pyStr(g)}” (one of ${sorted(REGISTERS).join(', ')})`);
  };
  if (!sIn(CEFR, get(pr, 'frequency'))) v.E(pw, 'frequency must be a CEFR level (A1 … C2)');
  if (!sIn(WORD_STATUS, get(pr, 'status'))) v.E(pw, `status must be one of ${sorted(WORD_STATUS).join(', ')}`);
  if (!sIn(CONNOTATION, get(pr, 'connotation'))) v.E(pw, `connotation must be one of ${sorted(CONNOTATION).join(', ')}`);
  if (!regs(get(pr, 'register')).length) v.E(pw, 'register is required');
  regOk(pw, get(pr, 'register'));
  needStr(v, pw, pr, 'feeling');
  const intensity = get(pr, 'intensity');
  if (intensity !== undefined && intensity !== null && !pyIn(intensity, [1, 2, 3, 4, 5])) v.E(pw, 'intensity must be 1–5 (or absent)');
  const senses = dicts(get(pr, 'senses'));
  if (!senses.length) v.E(pw, 'at least one sense is required');
  const sids = new Set<unknown>();
  const xsenses = arr(get(x, 'senses'));
  for (const s of senses) {
    const sw = `${pw} · sense ${pyStr(get(s, 'id'))}`;
    if (!truthy(get(s, 'id')) || sids.has(get(s, 'id'))) v.E(sw, 'sense id missing or repeated');
    sids.add(get(s, 'id'));
    needStr(v, sw, s, 'def');
    if (!regs(get(s, 'register')).length) v.E(sw, 'register is required');
    regOk(sw, get(s, 'register'));
    if (truthy(get(s, 'concept')) && !xsenses.includes(get(s, 'concept')))
      v.E(sw, `concept “${pyStr(get(s, 'concept'))}” is not one of the word's senses`);
  }
  for (const c of xsenses) if (!senses.some(s => get(s, 'concept') === c)) v.E(pw, `no sense explains the concept “${pyStr(c)}”`);
  // D15: every distinct meaning is a concept; a nuance hangs under the sense it belongs to
  const byid = new Map<unknown, Obj>();
  for (const s of senses) byid.set(get(s, 'id'), s);
  for (const s of senses) {
    const sw = `${pw} · sense ${pyStr(get(s, 'id'))}`;
    if (truthy(get(s, 'concept')) && truthy(get(s, 'of')))
      v.E(sw, 'a sense is either its own meaning (concept) or a nuance of another (of), not both');
    else if (!truthy(get(s, 'concept')) && !truthy(get(s, 'of')))
      v.E(
        sw,
        'every meaning is a concept (D15): give its concept (pending if the course does not teach it yet), or “of”: the sense it is a nuance of',
      );
    else if (truthy(get(s, 'of')) && !truthy(get(byid.get(get(s, 'of')), 'concept')))
      v.E(sw, `of: “${pyStr(get(s, 'of'))}” is not a sense of this word with a concept`);
  }
  const exs = dicts(get(pr, 'examples'));
  const per = new Map<unknown, number>();
  exs.forEach((e, i) => {
    const ew = `${pw} · example ${i + 1}`;
    for (const k of ['text', 'tr', 'context']) needStr(v, ew, e, k);
    if (!truthy(get(e, 'register'))) v.E(ew, 'register is required');
    regOk(ew, get(e, 'register'));
    if (!sids.has(get(e, 'sense'))) v.E(ew, `unknown sense “${pyStr(get(e, 'sense'))}”`);
    per.set(get(e, 'sense'), (per.get(get(e, 'sense')) ?? 0) + 1);
    const text = get(e, 'text');
    if (truthy(text) && !containsWord(lj, x, pyStr(text)))
      v.E(ew, `“${pyStr(text)}” does not contain the word (none of its forms, with the same vowel marks)`);
    if (truthy(get(lj, 'vowelMarks')) && truthy(text) && !hasMarks(L, pyStr(text))) v.E(ew, 'examples are written fully vocalized');
    const cell = get(e, 'cell');
    if (truthy(cell)) {
      const f = get(get(x, 'forms'), pyStr(cell));
      if (!truthy(f) || !nfc(hasKey(e, 'text') ? pyStr(text) : '').includes(nfc(pyStr(f))))
        v.E(ew, `the cell ${pyStr(cell)} form is not in the text`);
    }
  });
  if (content) {
    if (exs.length < 3) v.E(pw, `at least 3 examples are required (${exs.length})`);
    if (new Set(exs.map(e => JSON.stringify(get(e, 'context') ?? null))).size < 2)
      v.E(pw, 'examples must cover at least 2 different contexts');
    for (const s of senses)
      if (truthy(get(s, 'concept')) && (per.get(get(s, 'id')) ?? 0) < (pending.has(get(s, 'concept')) ? 1 : 2))
        v.E(
          `${pw} · sense ${pyStr(get(s, 'id'))}`,
          !pending.has(get(s, 'concept'))
            ? 'the main sense of a concept needs at least 2 examples'
            : 'a meaning needs at least one example',
        );
  }
  for (const k of ['collocations', 'particleVerbs'])
    dicts(get(pr, k)).forEach((c, i) => {
      for (const f of ['text', 'tr']) needStr(v, `${pw} · ${k} ${i + 1}`, c, f);
    });
  if (content && ['NOUN', 'VERB', 'ADJ'].includes(pyStr(get(x, 'pos'))) && arr(get(pr, 'collocations')).length < 2)
    v.E(pw, 'at least 2 collocations are required');
  dicts(get(pr, 'phrases')).forEach((ph, i) => {
    const phw = `${pw} · phrase ${i + 1}`;
    for (const f of ['text', 'tr', 'meaning']) needStr(v, phw, ph, f);
    if (!sIn(PHRASE_KINDS, get(ph, 'kind'))) v.E(phw, `kind must be one of ${sorted(PHRASE_KINDS).join(', ')}`);
    regOk(phw, get(ph, 'register'));
    if (get(ph, 'kind') === 'quote') {
      needStr(v, phw, ph, 'source');
      const tx = get(ph, 'text');
      if (plen(typeof tx === 'string' ? tx : '') > 160)
        v.E(phw, 'a quote must be short (≤ 160 characters) and from a public-domain or properly attributed source');
    }
  });
  if (!hasKey(pr, 'synonyms')) v.E(pw, 'synonyms is required (an empty list with synonymsNone when there is none)');
  const syns = dicts(get(pr, 'synonyms'));
  const sn = get(pr, 'synonymsNone');
  if (!syns.length && content && !(typeof sn === 'string' && sn.trim())) v.E(pw, 'no synonyms: say why in synonymsNone');
  syns.forEach((sy, i) => {
    const sw = `${pw} · synonym ${i + 1}`;
    for (const f of ['word', 'nuance']) needStr(v, sw, sy, f);
    if (!truthy(get(sy, 'register'))) v.E(sw, 'register is required (synonyms are compared by register)');
    regOk(sw, get(sy, 'register'));
  });
  const ety = truthy(get(pr, 'etymology')) ? get(pr, 'etymology') : {};
  if (content) {
    if (!(isObj(ety) && truthy(get(ety, 'text')) && truthy(get(ety, 'src')))) v.E(pw, 'etymology {text, src} is required');
    if (!truthy(get(pr, 'pitfalls'))) v.E(pw, 'at least one pitfall is required');
    if (!truthy(get(pr, 'subtleties'))) v.E(pw, 'at least one subtlety is required');
    if (!truthy(get(pr, 'funFacts'))) v.W(pw, 'no fun fact');
  }
}
