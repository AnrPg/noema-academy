/**
 * The validator's checks of the shared world of the courses and of a language's facade (D14–D19, R3): the typological
 * vocabulary and the language profiles (_typology), the catalogue of phenomena of a language (_phenomena/<L>.json), contrast
 * notes, the wordFeatures declaration, the map of the word's parameters (WORD_PARAMETERS.md), and the parameters every word
 * states. Formerly the same functions of tools/validate_lang.py, with the same words.
 */
import { type CourseTree, dirname, exists, join, readJson } from './course-tree.ts';
import { UD_POS } from './langlib.ts';
import {
  arr,
  dicts,
  filled,
  get,
  hasKey,
  isObj,
  isPyNum,
  isStr,
  iter,
  type Issues,
  pyIn,
  pyStr,
  sorted,
  truthy,
  wordRe,
  type Obj,
} from './py.ts';
import { TYPOLOGIES } from './validate-order.ts';

export const needStr = (v: Issues, where: string, obj: unknown, key: string): void => {
  if (!filled(get(obj, key))) v.E(where, `“${key}” is required (text)`);
};

/** The shared typology of the courses: feature id → its values, language code → profile, families, reference codes, branches. */
export interface World {
  readonly feats: ReadonlyMap<string, ReadonlySet<unknown>> | null;
  readonly profiles: ReadonlyMap<string, Obj>;
  readonly families: ReadonlySet<unknown>;
  readonly ref: readonly unknown[];
  readonly branches: ReadonlySet<string>;
}
const featsOf = (fs: unknown): Map<string, Set<unknown>> => {
  const m = new Map<string, Set<unknown>>();
  for (const f of dicts(fs)) m.set(pyStr(get(f, 'id')), new Set(dicts(get(f, 'values')).map(x => get(x, 'id'))));
  return m;
};
export const branchOf = (p: Obj): string =>
  pyStr(get(p, 'branch'))
    .replace(/\s*\(.*/u, '')
    .trim();

/** The shared typology next to the course (or the repository's): features, profiles, families, reference codes. */
export function world(t: CourseTree, root: string, shared: string | null): World {
  const dirs = [join(dirname(t.abs(root)), '_typology'), ...(shared ? [join(shared, '_typology')] : [])];
  for (const d of dirs) {
    let fs: unknown, ls: unknown;
    try {
      const F = readJson(t, join(d, 'features.json')),
        L = readJson(t, join(d, 'languages.json'));
      if (!hasKey(F, 'features') || !hasKey(L, 'languages')) continue;
      fs = get(F, 'features');
      ls = get(L, 'languages');
    } catch {
      continue; // not readable: the next place
    }
    let ref: unknown[] = [];
    try {
      const rj = readJson(t, join(d, 'reference.json'));
      if (rj === null) throw new Error('missing');
      ref = [...new Set([...iter(get(rj, 'supported')), ...iter(get(rj, 'languages'))])];
    } catch {
      ref = [];
    }
    const profiles = new Map<string, Obj>();
    for (const x of dicts(ls)) profiles.set(pyStr(get(x, 'code')), x);
    return {
      feats: featsOf(fs),
      profiles,
      families: new Set(dicts(ls).map(x => get(x, 'family'))),
      ref,
      branches: new Set([...profiles.values()].filter(p => truthy(get(p, 'branch'))).map(branchOf)),
    };
  }
  return { feats: null, profiles: new Map(), families: new Set(), ref: [], branches: new Set() };
}

/* ---------- D14: the catalogue of phenomena and the facade of a word ---------- */
const FEATURE_TYPES = new Set(['enum', 'string', 'strings', 'bool', 'int', 'list']);
const ITEM_TYPES = new Set(['string', 'strings', 'bool', 'int', 'senses', 'lexeme', 'cell']);
const TOP_FIELDS = new Set([
  'gender',
  'class',
  'translit',
  'pinyin',
  'trad',
  'plene',
  'variants',
  'alts',
  'prefix',
  'role',
  'forms',
  'formsAlt',
]);
const PHEN_AREAS = new Set([
  'script',
  'orthography',
  'phonology',
  'morphology',
  'syntax',
  'lexicon',
  'semantics',
  'pragmatics',
  'culture',
  'numbers',
]);
const PHEN_STATUS = new Set(['covered', 'partial', 'missing']);
const NOTE_REL = new Set(['same', 'similar', 'different', 'new', 'trap']);
const sIn = (s: ReadonlySet<string>, v: unknown): boolean => typeof v === 'string' && s.has(v);

/** The catalogue of phenomena of language L (§4.11): next to the course (library/languages/_phenomena), else the repository's. */
export function phenomenaPath(t: CourseTree, root: string, L: string, shared: string | null): string | null {
  for (const d of [join(dirname(t.abs(root)), '_phenomena'), ...(shared ? [join(shared, '_phenomena')] : [])]) {
    const p = join(d, L + '.json');
    if (exists(t, p)) return p;
  }
  return null;
}

/** The shared typological vocabulary and the language profiles next to a catalogue (D16): [features, profiles] or [null, null]. */
function loadTypology(t: CourseTree, path: string): [Map<string, Set<unknown>>, Map<string, Obj>] | [null, null] {
  const d = join(dirname(dirname(t.abs(path))), '_typology');
  try {
    const F = readJson(t, join(d, 'features.json')),
      L = readJson(t, join(d, 'languages.json'));
    if (!hasKey(F, 'features') || !hasKey(L, 'languages')) return [null, null];
    const profiles = new Map<string, Obj>();
    for (const x of dicts(get(L, 'languages')))
      profiles.set(pyStr(get(x, 'code')), isObj(get(x, 'values')) ? (get(x, 'values') as Obj) : {});
    return [featsOf(get(F, 'features')), profiles];
  } catch {
    return [null, null];
  }
}

/** Contrast notes (D16, D18, D19): {for: code | type:… | branch:… | family:…, rel, text}. → the set of `for` values. */
export function checkNotes(
  v: Issues,
  w: string,
  notes: unknown,
  profiles: ReadonlyMap<string, unknown>,
  families: ReadonlySet<unknown>,
  branches: ReadonlySet<string>,
): Set<string> {
  const out = new Set<string>();
  if (notes === null || notes === undefined) return out;
  if (!Array.isArray(notes)) {
    v.E(w, 'notes must be a list');
    return out;
  }
  for (const n of notes) {
    const f = get(n, 'for'),
      nw = `${w} · note for ${pyStr(f)}`;
    if (typeof f !== 'string' || !f) {
      v.E(nw, '“for” is required (a language code, type:<type>, branch:<branch> or family:<family>)');
      continue;
    }
    if (f.startsWith('type:')) {
      if (!TYPOLOGIES.has(f.slice(5))) v.E(nw, `unknown type “${f.slice(5)}”`);
    } else if (f.startsWith('branch:')) {
      if (branches.size && !branches.has(f.slice(7)))
        v.E(nw, `unknown branch “${f.slice(7)}” (branches of _typology/languages.json, without the part in brackets)`);
    } else if (f.startsWith('family:')) {
      if (!families.has(f.slice(7))) v.E(nw, `unknown family “${f.slice(7)}” (families of _typology/languages.json)`);
    } else if (!profiles.has(f)) v.E(nw, `“${f}” has no profile in _typology/languages.json`);
    if (!sIn(NOTE_REL, get(n, 'rel'))) v.E(nw, `rel must be one of ${sorted(NOTE_REL).join(', ')}`);
    needStr(v, nw, n, 'text');
    out.add(f);
  }
  return out;
}

/** → the phenomenon ids of the catalogue (errors for a broken catalogue). w: the world of the course (the notes' branches). */
export function checkPhenomena(t: CourseTree, v: Issues, L: string, path: string, w0: World): Set<string> {
  const w = `_phenomena/${L}.json`;
  let d: unknown;
  try {
    d = readJson(t, path);
    if (d === null) throw new Error(`[Errno 2] No such file or directory: '${path}'`);
  } catch (e) {
    v.E(w, `cannot read (${e instanceof Error ? e.message : String(e)})`);
    return new Set();
  }
  const [feats, profiles] = loadTypology(t, path);
  if (feats === null)
    v.E('_typology', 'missing: the shared typological vocabulary and language profiles (features.json, languages.json; D16, §4.11)');
  else if (!profiles.has(L))
    v.E('_typology/languages.json', `no profile for “${L}”: every course language is described in the shared vocabulary (D16)`);
  const mine = profiles?.get(L) ?? {},
    covered = new Set<string>();
  if (get(d, 'format') !== 'noema.langphenomena/v1') v.E(w, 'format must be "noema.langphenomena/v1"');
  if (get(d, 'lang') !== L) v.E(w, `lang must be “${L}”`);
  const ids = new Set<string>();
  // profiles or W_PROF: the values of the catalogue's typology, else the world's profiles (whole entries)
  const notesProfiles: ReadonlyMap<string, unknown> = profiles && profiles.size ? profiles : w0.profiles;
  const notesFamilies =
    profiles && profiles.size
      ? new Set([...profiles.values()].map(p => get(p, 'family')))
      : new Set([...w0.profiles.values()].map(p => get(p, 'family')));
  for (const ph of dicts(get(d, 'phenomena'))) {
    const pid = get(ph, 'id'),
      pw = `${w} · ${pyStr(pid)}`;
    if (!truthy(pid) || ids.has(pyStr(pid))) {
      v.E(pw, 'phenomenon id missing or repeated');
      continue;
    }
    ids.add(pyStr(pid));
    for (const k of ['title', 'what']) needStr(v, pw, ph, k);
    if (!sIn(PHEN_AREAS, get(ph, 'area'))) v.E(pw, `area must be one of ${sorted(PHEN_AREAS).join(', ')}`);
    if (!sIn(PHEN_STATUS, get(ph, 'status'))) v.E(pw, 'status must be covered, partial or missing');
    if (get(ph, 'status') !== 'covered' && !filled(truthy(get(ph, 'gap')) ? get(ph, 'gap') : '')) v.E(pw, 'say what is missing (gap)');
    if (!truthy(get(ph, 'examples'))) v.E(pw, 'at least one example');
    const kind = hasKey(ph, 'kind') ? get(ph, 'kind') : 'has';
    if (kind !== 'has' && kind !== 'lacks') v.E(pw, 'kind must be "has" or "lacks"');
    if (hasKey(ph, 'specific') && typeof get(ph, 'specific') !== 'boolean') v.E(pw, 'specific must be true or false');
    if (hasKey(ph, 'notes')) checkNotes(v, pw, get(ph, 'notes'), notesProfiles, notesFamilies, w0.branches); // D19
    for (const a of iter(get(ph, 'alsoIn')))
      if (profiles !== null && !profiles.has(pyStr(a))) v.E(pw, `alsoIn: “${pyStr(a)}” has no profile`);
    if (truthy(get(ph, 'alsoIn')) && !truthy(get(ph, 'specific'))) v.E(pw, 'alsoIn is for a specific phenomenon (specific: true)');
    if (feats !== null) {
      let tags = get(ph, 'typology');
      if (!Array.isArray(tags) || !tags.length) {
        v.E(pw, 'tag it with the typological feature values it is about (typology: [{feature, value}], D16)');
        tags = [];
      }
      for (const tg of arr(tags)) {
        const fid = get(tg, 'feature'),
          val = get(tg, 'value');
        const fv = typeof fid === 'string' ? feats.get(fid) : undefined;
        if (!fv) {
          v.E(pw, `typology: unknown feature “${pyStr(fid)}”`);
          continue;
        }
        if (![...fv].some(x => x === val)) {
          v.E(pw, `typology: “${pyStr(val)}” is not a value of ${pyStr(fid)}`);
          continue;
        }
        const pv = get(mine, pyStr(fid));
        if (truthy(mine) && pv !== val && pv !== undefined && pv !== null && pv !== 'unknown')
          v.E(pw, `typology: ${pyStr(fid)} = “${pyStr(val)}”, but the profile of ${L} says “${pyStr(pv)}”`);
        covered.add(pyStr(fid));
      }
    }
  }
  if (ids.size < 20) v.E(w, 'a catalogue of phenomena covers every area of the language (at least 20 phenomena)');
  if (feats !== null && truthy(mine)) {
    const miss = sorted(
      [...feats.keys()].filter(f => !covered.has(f) && get(mine, f) !== undefined && get(mine, f) !== null && get(mine, f) !== 'unknown'),
    );
    if (miss.length)
      v.E(
        w,
        `${miss.length} typological feature(s) not covered by any phenomenon — what the language has or lacks matters to learners of other backgrounds (D16): ${miss.slice(0, 12).join(', ')}${miss.length > 12 ? ' …' : ''}`,
      );
  }
  return ids;
}

export type Decls = Map<string, Obj[]>;

/** The wordFeatures declaration of a language → {pos: [declaration]} (errors for broken declarations). */
export function checkDecls(v: Issues, where: string, wf: unknown, phen: ReadonlySet<string>): Decls {
  const out: Decls = new Map();
  if (!isObj(wf)) {
    v.E(where, 'wordFeatures must map parts of speech to their parameters (D14, §4.5.1)');
    return out;
  }
  for (const [pos, ds] of Object.entries(wf)) {
    if (!UD_POS.has(pos)) v.E(where, `wordFeatures: unknown part of speech “${pos}”`);
    const seen = new Set<string>(),
      mine: Obj[] = [];
    out.set(pos, mine);
    for (const d of dicts(ds)) {
      const id = get(d, 'id'),
        dw = `${where} · wordFeatures.${pos}.${pyStr(id)}`;
      if (!truthy(id) || seen.has(pyStr(id))) {
        v.E(dw, 'id missing or repeated');
        continue;
      }
      const sid = pyStr(id);
      seen.add(sid);
      mine.push(d);
      needStr(v, dw, d, 'title');
      if (get(d, 'at') === 'top') {
        if (!TOP_FIELDS.has(sid)) v.E(dw, `“at: top” only for the shared fields (${sorted(TOP_FIELDS).join(', ')})`);
      } else if (TOP_FIELDS.has(sid)) v.E(dw, `“${sid}” is a shared top-level field: declare it with "at": "top"`);
      const ty = get(d, 'type');
      if (!sIn(FEATURE_TYPES, ty)) v.E(dw, `type must be one of ${sorted(FEATURE_TYPES).join(', ')}`);
      if (ty === 'enum' && !truthy(get(d, 'values'))) v.E(dw, 'an enum needs its values');
      if (ty === 'list') {
        if (!isObj(get(d, 'item')) || !truthy(get(d, 'item'))) v.E(dw, 'a list needs its item (key → type)');
        for (const [k, it] of Object.entries(isObj(get(d, 'item')) ? (get(d, 'item') as Obj) : {})) {
          const t0 = pyStr(it).replace(/\?+$/, '');
          if (!(ITEM_TYPES.has(t0) || (t0.startsWith('enum:') && t0.length > 5))) v.E(dw, `item.${k}: unknown type “${pyStr(it)}”`);
        }
      }
      const p0 = get(d, 'phenomenon');
      const ps = Array.isArray(p0) ? p0 : truthy(p0) ? [p0] : [];
      if (!ps.length) v.E(dw, 'name the phenomenon (or phenomena) it records (§4.11)');
      for (const p of ps) if (!(typeof p === 'string' && phen.has(p))) v.E(dw, `phenomenon “${pyStr(p)}” is not in the catalogue`);
    }
  }
  return out;
}

/* R3: the checklist a language's word-parameter map must cover, from its typological profile (_typology/languages.json):
   (feature, values meaning "absent", part of speech ('*' = every content POS declared), parameter id regex, what to declare) */
const R3_CONTENT = ['NOUN', 'VERB', 'ADJ', 'ADV'];
const R3_CHECKLIST: readonly (readonly [string, readonly string[], string, string, string])[] = [
  ['nom.genderCount', ['none'], 'NOUN', '^gender$', 'the gender'],
  ['nom.plural', ['none', 'optional'], 'NOUN', 'plural', 'the plural(s), per meaning'],
  ['nom.dual', ['none', 'pronouns-or-verbs-only'], 'NOUN', 'dual', 'the dual'],
  ['nom.classifiers', ['none'], 'NOUN', 'measure|classifier|clf', 'the measure word(s)'],
  ['nom.cases', ['none'], 'NOUN', 'declension|case|genitive', 'the declension (class / genitive)'],
  ['nom.cases', ['none'], 'ADP', 'govern|case', 'the case it governs'],
  ['nom.constructState', ['none'], 'NOUN', 'construct|ezafe|linker|state', 'the construct / linked form'],
  ['morph.rootPattern', ['none'], 'NOUN', '^root$', 'the root'],
  ['morph.rootPattern', ['none'], 'NOUN', 'pattern|wazn|mishkal', 'the pattern'],
  ['morph.rootPattern', ['none'], 'VERB', '^root$', 'the root'],
  ['morph.rootPattern', ['none'], 'VERB', 'binyan|verbForm|form|pattern|measure', 'the verb pattern (binyan / form)'],
  ['morph.stemChange', ['none'], 'VERB', 'principal|present|past|future|stem|conjugation|binyan|verbForm', 'the principal parts / stems'],
  ['verb.particleVerbs', ['none'], 'VERB', 'separab|particle|prefix', 'the separable / particle part'],
  ['verb.perfect', ['none', 'finish-already', 'other'], 'VERB', 'aux|principal|participle', 'the perfect (auxiliary / participle)'],
  ['adj.comparativeForm', ['analytic'], 'ADJ', 'compar|elative|degree', 'the comparison forms'],
  ['phon.vowelHarmony', ['none', 'limited'], 'NOUN', 'harmony', 'the vowel-harmony class'],
  ['morph.incorporation', ['none', 'limited'], 'VERB', 'incorporat|template|slot', 'the incorporation template'],
  ['tone.lexical', ['none'], '*', 'pinyin|reading|tone|accent', 'the tones / reading'],
  ['script.multiple', ['single'], '*', 'trad|variant|script|spelling|kana|kanji', 'the other script forms'],
  ['script.vowels', ['full', 'inherent'], '*', 'translit|vocal|spelling|reading|romaniz', 'the transliteration / vocalization'],
];
/** the minimal map of a morphological type (always, whatever the profile) */
const R3_TYPE: Readonly<Record<string, readonly (readonly [string, string, string])[]>> = {
  fusional: [
    ['NOUN', 'declension|plural|pattern|class|gender', 'an inflection class (declension / plural / pattern)'],
    ['VERB', 'principal|conjugation|binyan|verbForm|present|class|stem', 'the conjugation class / principal parts'],
  ],
  agglutinating: [['VERB', 'harmony|stem|class|govern|valency|aspect', 'the stem class / harmony / government']],
  isolating: [['VERB', 'separab|neg|aspect|complement|position|govern', 'how it combines (separable, negation, aspect, position)']],
  polysynthetic: [['VERB', 'incorporat|template|slot|class', 'the verb template / incorporation']],
};

/** R3: the exhaustive per-POS parameter map — lang/<L>/WORD_PARAMETERS.md and wordFeatures (prominent / order) cover the
    checklist of the language's type and profile. R3 = v.E for the map file (v.W with --d19-lenient). */
export function checkWordMap(
  t: CourseTree,
  v: Issues,
  lw: string,
  lj: Obj,
  decls: Decls,
  profile: Obj | undefined,
  root: string,
  R3: (where: string, msg: string) => void,
): void {
  if (!decls.size) return;
  const mdPath = join(root, lw, 'WORD_PARAMETERS.md');
  if (!exists(t, mdPath)) {
    R3(
      `${lw}/WORD_PARAMETERS.md`,
      'missing: the FIRST step of a language package is the exhaustive map of the parameters of every part of speech (R3), written before any word',
    );
  } else {
    const md = t.read(mdPath) ?? '';
    for (const [pos, ds] of decls) {
      if (!new RegExp(String.raw`^#{1,4}\s.*` + wordRe(pos).source, 'mu').test(md))
        R3(`${lw}/WORD_PARAMETERS.md`, `no section for ${pos} (a heading naming it): map every part of speech of wordFeatures (R3)`);
      const miss = ds.map(d => pyStr(get(d, 'id'))).filter(id => !wordRe(id).test(md));
      if (miss.length) R3(`${lw}/WORD_PARAMETERS.md`, `${pos}: parameters of wordFeatures not in the map: ${miss.join(', ')} (R3)`);
    }
  }
  for (const [pos, ds] of decls)
    for (const d of ds) {
      const dw = `${lw}/language.json · wordFeatures.${pos}.${pyStr(get(d, 'id'))}`;
      if (hasKey(d, 'prominent') && typeof get(d, 'prominent') !== 'boolean') v.E(dw, 'prominent must be true or false (R3)');
      if (hasKey(d, 'order') && (typeof get(d, 'order') === 'boolean' || !isPyNum(get(d, 'order')))) v.E(dw, 'order must be a number (R3)');
      // D26: the grammar that has to be taught before the parameter appears on a word card
      const fr0 = get(d, 'from');
      for (const fr of typeof fr0 === 'string' ? [fr0] : iter(fr0))
        if (!exists(t, join(root, 'core', 'functions', `${pyStr(fr)}.json`)))
          v.E(dw, `from: “${pyStr(fr)}” is not a function of the course (core/functions)`);
    }
  const unordered = R3_CONTENT.filter(
    p => (decls.get(p) ?? []).length > 1 && !(decls.get(p) ?? []).some(d => hasKey(d, 'order') || hasKey(d, 'prominent')),
  );
  if (unordered.length)
    v.W(
      `${lw}/language.json · wordFeatures`,
      `${unordered.join(', ')}: declare how the word card shows the parameters (prominent, order — the most important first; default: declaration order, R3)`,
    );
  let ok: unknown = truthy(get(lj, 'wordFeaturesChecklist')) ? get(lj, 'wordFeaturesChecklist') : {};
  if (!isObj(ok)) {
    v.E(`${lw}/language.json`, 'wordFeaturesChecklist must map checklist items to the reason they are not word parameters (R3)');
    ok = {};
  }
  const okd = ok as Obj;
  for (const [k, why] of Object.entries(okd))
    if (!filled(why)) v.E(`${lw}/language.json · wordFeaturesChecklist.${k}`, 'say why it is not a parameter of a word (R3)');
  const content = R3_CONTENT.filter(p => decls.has(p));
  const vals = isObj(get(profile, 'values')) ? (get(profile, 'values') as Obj) : {};
  const has = (pos: string, rx: string): boolean => {
    const re = new RegExp(rx, 'iu');
    return (decls.get(pos) ?? []).some(d => {
      const ph = get(d, 'phenomenon');
      return re.test(pyStr(get(d, 'id'))) || re.test((Array.isArray(ph) ? ph.map(pyStr) : [truthy(ph) ? pyStr(ph) : '']).join(' '));
    });
  };
  for (const [feat, absent, pos, rx, what] of R3_CHECKLIST) {
    const val = get(vals, feat);
    if (val === undefined || val === null || pyIn(val, absent) || hasKey(okd, feat)) continue;
    for (const p of pos === '*' ? content : decls.has(pos) ? [pos] : [])
      if (!has(p, rx))
        v.W(
          `${lw}/language.json · wordFeatures.${p}`,
          `R3 checklist: ${feat} = ${pyStr(val)} — declare ${what} for ${p} (or say in wordFeaturesChecklist.${feat} why it is not a word parameter)`,
        );
  }
  const typ = get(lj, 'typology');
  for (const [pos, rx, what] of typeof typ === 'string' && Object.prototype.hasOwnProperty.call(R3_TYPE, typ) ? (R3_TYPE[typ] ?? []) : []) {
    if (hasKey(okd, `type:${pyStr(typ)}`)) break;
    if (decls.has(pos) && !has(pos, rx))
      v.W(`${lw}/language.json · wordFeatures.${pos}`, `R3 checklist of a ${pyStr(typ)} language: declare ${what} for ${pos}`);
  }
}

/** Every parameter of the word's part of speech stated, typed (D14). */
export function checkFeatures(v: Issues, w: string, x: Obj, decls: Decls): void {
  const pos = get(x, 'pos'),
    key = truthy(get(x, 'class')) ? `${pyStr(pos)}.${pyStr(get(x, 'class'))}` : pyStr(pos);
  let feats = get(x, 'features');
  if (feats !== undefined && feats !== null && !isObj(feats)) {
    v.E(w, '“features” must be an object');
    feats = {};
  }
  const fd = isObj(feats) ? feats : {};
  const sids = new Set(dicts(get(get(x, 'profile'), 'senses')).map(s => get(s, 'id')));
  const mine = (decls.get(pyStr(pos)) ?? []).filter(d => !truthy(get(d, 'classes')) || iter(get(d, 'classes')).includes(key));
  const known = new Set(mine.map(d => pyStr(get(d, 'id'))));
  for (const k of Object.keys(fd)) if (!known.has(k)) v.E(w, `features.${k}: not a parameter of ${key} in this language (wordFeatures)`);
  const typed = (dw: string, t: string, val: unknown, values?: unknown): boolean => {
    const t0 = t.replace(/\?+$/, '');
    if (t0 === 'string') return typeof val === 'string' && val.trim() !== '';
    if (t0 === 'strings') return Array.isArray(val) && val.every(a => filled(a) && (!truthy(values) || iter(values).includes(a)));
    if (t0 === 'bool') return typeof val === 'boolean';
    if (t0 === 'int') return typeof val === 'number' && Number.isInteger(val);
    if (t0 === 'lexeme') return typeof val === 'string' && val.includes(':');
    if (t0 === 'cell') return typeof val === 'string' && val.trim() !== '';
    if (t0 === 'senses') {
      if (!(Array.isArray(val) && val.length && val.every(isStr))) return false;
      const bad = val.filter(a => !sids.has(a));
      if (bad.length) v.E(dw, `unknown sense(s) ${bad.join(', ')} (the ids of the word's profile senses)`);
      return true;
    }
    if (t0.startsWith('enum:'))
      return t0
        .slice(5)
        .split('|')
        .some(o => o === val);
    return false;
  };
  for (const d of mine) {
    const fid = pyStr(get(d, 'id')),
      dw = `${w} · ${fid}`;
    const val = get(d, 'at') === 'top' ? get(x, fid) : get(fd, fid);
    if (val === undefined || val === null) {
      v.E(
        w,
        `the word does not state its ${hasKey(d, 'title') ? pyStr(get(d, 'title')) : fid} (${fid}${get(d, 'at') === 'top' ? ' at the top level' : ''}): give a value` +
          (truthy(get(d, 'none')) ? ' or {"none": "<why>"}' : '') +
          ' (D14)',
      );
      continue;
    }
    if (isObj(val) && Object.keys(val).length === 1 && hasKey(val, 'none')) {
      if (!truthy(get(d, 'none'))) v.E(dw, 'this parameter cannot be “none”: every such word has it');
      else if (!filled(get(val, 'none'))) v.E(dw, 'say why it is none');
      continue;
    }
    const t = get(d, 'type');
    if (t === 'enum') {
      const values = iter(get(d, 'values'));
      if (!pyIn(val, values)) v.E(dw, `“${pyStr(val)}” is not one of ${values.map(pyStr).join(', ')}`);
    } else if (t === 'list') {
      if (!Array.isArray(val)) {
        v.E(dw, 'must be a list');
        continue;
      }
      const item = isObj(get(d, 'item')) ? (get(d, 'item') as Obj) : {};
      val.forEach((it: unknown, i) => {
        const iw = `${dw}[${i}]`;
        if (!isObj(it)) {
          v.E(iw, 'must be an object');
          return;
        }
        for (const k of Object.keys(it)) if (!hasKey(item, k)) v.E(iw, `unknown key “${k}”`);
        for (const [k, kt] of Object.entries(item)) {
          const kts = pyStr(kt);
          if (!hasKey(it, k)) {
            if (!kts.endsWith('?')) v.E(iw, `“${k}” is required`);
          } else if (!typed(iw, kts, it[k])) v.E(iw, `${k}: not a valid ${kts.replace(/\?+$/, '')}`);
        }
      });
    } else if (!typed(dw, pyStr(t), val, get(d, 'values')))
      v.E(dw, `not a valid ${pyStr(t)}` + (truthy(get(d, 'values')) ? ` (one of ${iter(get(d, 'values')).map(pyStr).join(', ')})` : ''));
  }
}
