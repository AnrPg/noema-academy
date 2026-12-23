/**
 * The word card (engine/langcore.js; docs/LANGUAGES.md §4.6, R3, D14, D15, D26): everything about one word, in depth — its
 * principal parts, every meaning with its nuances, the parameters its language declares (the word's facade), shown right under
 * the word in display order, examples checked against what the learner knows, and the sections of its profile.
 */
import { textOf } from '../../../kernel/text.ts';
import { canon, codePoints, nfc, stripMarks } from './lang-basics.ts';
import { cellLabel, GENDER_WORD, TAG_LABEL } from './lang-labels.ts';
import { conceptState, fnTaught, known } from './lang-learner.ts';
import { scriptModule } from './lang-script.ts';
import { analyze } from './lang-sentences.ts';
import { lcU, lcX } from './lang-text.ts';
import type { Course, CourseLang, Known, Learner, Lex, Profile, Sense, WordFeatureDecl } from './lang-types.ts';

export const ARTICLE: Readonly<Record<string, string>> = { MASC: 'der', FEM: 'die', NEUT: 'das' };
/** The labels of the principal parts: id (English, stable — the UI may compare it) → key. German pronouns are the language's own words. */
/* i18n-ignore-start (ids) */
const PART_KEY: Readonly<Record<string, string>> = {
  'plural only': 'lc.expl.part.pluralOnly',
  article: 'lc.expl.part.article',
  genitive: 'lc.expl.part.genitive',
  plural: 'lc.expl.part.plural',
  'perfect with': 'lc.expl.part.perfectWith',
  collective: 'lc.expl.part.collective',
  'one (unit noun)': 'lc.expl.part.unitNoun',
  'counted plural': 'lc.expl.part.countedPlural',
  feminine: 'lc.expl.part.feminine',
  'with the article': 'lc.expl.part.withArticle',
  'feminine plural': 'lc.expl.part.femininePlural',
  root: 'lc.expl.part.root',
  binyan: 'lc.expl.part.binyan',
  'verb form': 'lc.expl.part.verbForm',
  gender: 'lc.expl.part.gender',
  pinyin: 'lc.expl.part.pinyin',
  traditional: 'lc.expl.part.traditional',
  'measure word': 'lc.expl.part.measureWord',
  transliteration: 'lc.expl.part.transliteration',
};
/* i18n-ignore-end */

/** A principal part: [label in the learner's language, value, stable English id]. */
export type PrincipalPart = [string, string, string];
/** The forms a learner memorizes with the word, per language: [[label, value, id], …] — label in the learner's language, id the
 *  stable English name of the part (article, plural, transliteration …; er/sie/es and du for German verbs). */
export function principalParts(C: Course, code: string, lx: Lex): PrincipalPart[] {
  const f = lx.forms || {},
    get = (c: string): string | null => {
      const k = Object.keys(f).find(x => canon(x) === canon(c));
      return k ? (f[k] ?? null) : null;
    },
    out: PrincipalPart[] = [];
  const push = (id: string, v: unknown): void => {
    const key = PART_KEY[id];
    out.push([key ? lcX(key) : id, v as string, id]);
  };
  /* i18n-ignore-start (the ids of the parts, German words and feature cells) */
  // German: the article with the form used after it (der Gute Heinrich); plural-only nouns (die Edamame)
  if (code === 'de' && lx.pos === 'NOUN' && lx.class === 'plt') {
    push('plural only', 'die ' + (get('N;NOM;PL') || lx.lemma));
  } else if (code === 'de' && lx.pos === 'NOUN') {
    push('article', String(ARTICLE[String(lx.gender)]) + ' ' + (get('N;NOM;SG;DEF') || lx.lemma));
    if (get('N;GEN;SG')) push('genitive', (lx.gender === 'FEM' ? 'der ' : 'des ') + String(get('N;GEN;SG')));
    if (get('N;NOM;PL')) push('plural', 'die ' + String(get('N;NOM;PL')));
  } else if (code === 'de' && lx.pos === 'VERB') {
    for (const [l, c] of [
      ['er/sie/es', 'V;PRS;3;SG'],
      ['du', 'V;PRS;2;SG'],
    ] as const)
      if (get(c)) push(l, get(c));
    if (lx.aux) push('perfect with', lx.aux);
  } else if (lx.pos === 'NOUN' && lx.class === 'collective') {
    push('collective', lx.lemma);
    if (lx.unit) push('one (unit noun)', lx.unit);
    if (get('N;NOM;PL;INDF')) push('counted plural', get('N;NOM;PL;INDF'));
  } else if (code === 'he' && lx.pos === 'NOUN') {
    if (get('N;SG;FEM;INDF')) push('feminine', get('N;SG;FEM;INDF'));
    if (get('N;PL;INDF')) push('plural', get('N;PL;INDF'));
    if (get('N;SG;DEF')) push('with the article', get('N;SG;DEF'));
  } else if (code === 'ar' && lx.pos === 'NOUN') {
    const pick = (...cs: string[]): string | null => {
      for (const c of cs) {
        const v = get(c);
        if (v) return v;
      }
      return null;
    };
    const fem = pick('N;NOM;SG;FEM;INDF'),
      pl = pick('N;NOM;PL;INDF', 'N;NOM;PL;MASC;INDF'),
      plf = pick('N;NOM;PL;FEM;INDF'),
      def = pick('N;NOM;SG;DEF', 'N;NOM;SG;MASC;DEF');
    if (fem) push('feminine', fem);
    if (pl) push('plural', pl);
    if (plf) push('feminine plural', plf);
    if (def) push('with the article', def);
  } else if (lx.pos === 'VERB' && lx.root) {
    push('root', lx.root);
    if (lx.binyan) push('binyan', lx.binyan);
    if (lx.verbForm) push('verb form', lx.verbForm);
  }
  if (lx.gender && !(code === 'de' && lx.pos === 'NOUN')) push('gender', GENDER_WORD[lx.gender]);
  if (lx.root && lx.pos !== 'VERB') push('root', lx.root);
  if (code === 'zh') {
    if (lx.pinyin) push('pinyin', lx.pinyin.replace(/\s+/g, ''));
    if (lx.trad && lx.trad !== lx.lemma) push('traditional', lx.trad);
    if (lx.measure) push('measure word', lx.measure.join(' · '));
  }
  if (lx.translit && code !== 'zh') push('transliteration', lx.translit);
  /* i18n-ignore-end */
  return out;
}

const countOf = (items: unknown): number => (!items ? 0 : Array.isArray(items) ? items.length : Object.keys(items).length);
const list = <T>(x: T | T[] | undefined): T[] => ([] as T[]).concat(x as T);

/** → {lex, lemma, pos, parts, flags (the concept in every course language), meaning, register, examples (with their words checked against what the learner knows), sections} */
export function wordCard(
  C: Course,
  L: Learner,
  code: string,
  lexId: string,
  opts: { k?: Known | null; concept?: string | null } = {},
): Record<string, unknown> {
  const X = C.lang[code],
    lx = X?.lex[lexId];
  if (!X || !lx) throw new Error(`unknown word ${lexId} in ${code}`);
  const p: Profile = lx.profile || {},
    k = opts.k || known(C, L, code);
  const concept = opts.concept && (lx.senses || []).includes(opts.concept) ? opts.concept : (lx.senses || [])[0] || null; // the meaning it is shown for (D15)
  const flags = concept
    ? C.languages.map(c => {
        const Y = C.lang[c] as CourseLang;
        return {
          lang: c,
          state: conceptState(C, L, c, concept),
          words: (Y.byConcept[concept] || []).map(id => ({ lex: id, lemma: Y.lex[id]?.lemma })),
          absent: Y.absent[concept] || null,
        };
      })
    : [{ lang: code, state: k.state[lexId], words: [{ lex: lexId, lemma: lx.lemma }], absent: null }];
  const examples = (p.examples || []).map(e => {
    const a = analyze(C, code, e.text, k.R);
    return {
      ...e,
      plain: X.language.vowelMarks ? stripMarks(code, e.text) : e.text,
      unknown: a.unknown,
      unlearned: a.unlearned,
      senseDef: (p.senses || []).find(s => s.id === e.sense)?.def || '',
    };
  });
  const byRegister: Record<string, unknown[]> = {};
  for (const s of p.synonyms || []) for (const r of list(s.register)) (byRegister[String(r)] = byRegister[String(r)] || []).push(s);
  const sec = (key: string, title: string, items: unknown): { key: string; title: string; items: unknown } | null =>
    countOf(items) ? { key, title, items } : null;
  const sections = [
    sec('senses', lcU('lc.ui.card.meanings'), meanings(C, code, lx, concept)),
    sec('facade', lcU('lc.ui.card.facade', { lang: X.language.name || code }), facadeOf(C, code, lx)),
    sec('examples', lcU('lc.ui.card.examples'), examples),
    sec('collocations', lcU('lc.ui.card.collocations'), p.collocations),
    sec('particleVerbs', lcU('lc.ui.card.particleVerbs'), p.particleVerbs),
    sec('phrases', lcU('lc.ui.card.phrases'), p.phrases),
    sec('synonyms', lcU('lc.ui.card.synonyms'), byRegister),
    sec('antonyms', lcU('lc.ui.card.antonyms'), p.antonyms),
    sec('pitfalls', '⚠️ ' + lcU('lc.ui.card.pitfalls'), p.pitfalls),
    sec('subtleties', lcU('lc.ui.card.subtleties'), p.subtleties),
    sec('etymology', lcU('lc.ui.card.etymology'), p.etymology ? [p.etymology] : []),
    sec('funFacts', lcU('lc.ui.card.funFacts'), p.funFacts),
  ].filter(Boolean);
  return {
    lex: lexId,
    lang: code,
    lemma: lx.lemma,
    pos: lx.pos,
    concept,
    gloss: concept ? C.concepts[concept]?.gloss : lx.role || '',
    parts: principalParts(C, code, lx),
    params: wordParams(C, lx, code, L),
    state: k.state[lexId],
    flags,
    frequency: p.frequency || null,
    status: p.status || null,
    register: list(p.register || []),
    connotation: p.connotation || null,
    intensity: p.intensity ?? null,
    feeling: p.feeling || '',
    synonymsNone: p.synonymsNone || '',
    examples,
    sections,
    hasProfile: !!lx.profile,
  };
}

const declsOf = (X: CourseLang, lx: Lex): WordFeatureDecl[] => (X.language.wordFeatures || {})[String(lx.pos)] || [];

/** Every meaning of a word (D15): its concept, whether it is the meaning shown, its nuances, its own forms. */
function meanings(C: Course, code: string, lx: Lex, concept: string | null): Record<string, unknown>[] {
  const ss = (lx.profile || {}).senses || [],
    X = C.lang[code] as CourseLang;
  const forms: Record<string, { label: string; text: string }[]> = {}; // sense id → [label: form] from the parameters whose items name senses (another plural, reading …)
  for (const d of declsOf(X, lx)) {
    const val = (lx.features || {})[d.id];
    if (!Array.isArray(val)) continue;
    for (const it of val as unknown[])
      if (it && typeof it === 'object' && Array.isArray((it as { senses?: unknown }).senses)) {
        const txt = Object.entries(it)
          .filter(([k2, v2]) => k2 !== 'senses' && typeof v2 === 'string')
          .map(([, v2]) => v2 as string)
          .join(' · ');
        for (const sid of (it as { senses: string[] }).senses) (forms[sid] = forms[sid] || []).push({ label: d.title || d.id, text: txt });
      }
  }
  const one = (s: Sense): Record<string, unknown> => {
    const c = s.concept || null,
      con = c ? C.concepts[c] : null;
    return {
      id: s.id,
      def: s.def,
      register: s.register,
      domains: s.domains,
      concept: c,
      gloss: con?.gloss || '',
      pending: !!con?.pending,
      current: !!c && c === concept,
      forms: forms[s.id] || [],
      contrast: c ? (lx.contrasts || []).find(t => t.concept === c) || null : null,
      words: c ? (X.byConcept[c] || []).filter(id => id !== lx.id).map(id => X.lex[id]?.lemma) : [],
      nuances: ss.filter(n => n.of === s.id).map(n => ({ id: n.id, def: n.def, register: n.register, forms: forms[n.id] || [] })),
    };
  };
  const main = ss.filter(s => !s.of).map(one);
  return main.sort((a, b) => (b.current ? 1 : 0) - (a.current ? 1 : 0));
}

/** The word's parameters as its language declares them (D14): [{title, text}] — what is stated, and what does not apply. */
function facadeOf(C: Course, code: string, lx: Lex): { id: string; title: string; text: string; none: boolean }[] {
  const X = C.lang[code] as CourseLang,
    key = lx.class ? String(lx.pos) + '.' + lx.class : lx.pos,
    out: { id: string; title: string; text: string; none: boolean }[] = [];
  for (const d of declsOf(X, lx)) {
    if (d.classes && !d.classes.includes(String(key))) continue;
    const val = d.at === 'top' ? lx[d.id] : (lx.features || {})[d.id];
    if (val == null) continue;
    const show = (v: unknown): string => {
      if (v == null) return '';
      if (typeof v === 'boolean') return lcX(v ? 'lc.expl.yes' : 'lc.expl.no');
      if (Array.isArray(v)) return v.map(show).filter(Boolean).join(' · ');
      if (typeof v === 'object') {
        const o = v as Record<string, unknown>;
        if ('none' in o) return '— ' + String(o.none);
        return (
          Object.entries(o)
            .filter(([k2]) => k2 !== 'senses')
            .map(([, v2]) => show(v2))
            .filter(Boolean)
            .join(' ') +
          (o.senses
            ? ' (' +
              (o.senses as string[])
                .map(
                  sid =>
                    ((lx.profile || {}).senses || [])
                      .find(x => x.id === sid)
                      ?.def?.split(/[;,(—]/)[0]
                      ?.trim() || sid,
                )
                .join(', ') +
              ')'
            : '')
        );
      }
      const sv = textOf(v);
      return /^[A-Z]{2,}$/.test(sv) && TAG_LABEL[sv] ? TAG_LABEL[sv] : sv; // MASC → masculine (QA)
    };
    const text = show(val);
    if (text) out.push({ id: d.id, title: d.title || d.id, text, none: typeof val === 'object' && 'none' in val });
  }
  return out;
}

/* ---------- the word's parameters, shown right under the word (R3, D14): structured, in display order ---------- */
/* i18n-ignore-start (ids of parameters, item keys, codes) */
/** Parameters already shown with the headword (transliteration, pinyin under the word): folded unless the language marks them prominent. */
const PARAM_IN_HEAD = new Set(['translit', 'pinyin']);
/** Parameters whose “none” says something worth seeing at once (“no plural”, “no measure word”). */
const PARAM_NONE_TELLS = new Set(['plurals', 'measure']);
/** Keys of a list item that hold a text in the explanation language (the rest of the string keys are forms of the language). */
const PARAM_TEXT_KEYS = new Set(['note', 'what', 'when', 'meaning', 'register', 'why', 'gloss']);
/** Keys of a list item that always hold a form of the language (pinyin and transliterations are written in Latin letters). */
const PARAM_FORM_KEYS = new Set(['form', 'pinyin', 'translit', 'trad', 'verb', 'object', 'example', 'part', 'linker', 'article']);
/** Enum codes of the declarations in words of the learner's language (a code not listed is shown as the course wrote it). */
const FV_KEY: Readonly<Record<string, string>> = {
  broken: 'lc.expl.fv.broken',
  soundMasc: 'lc.expl.fv.soundMasc',
  soundFem: 'lc.expl.fv.soundFem',
  triptote: 'lc.expl.fv.triptote',
  diptote: 'lc.expl.fv.diptote',
  defective: 'lc.expl.fv.defective',
  invariable: 'lc.expl.fv.invariable',
  sound: 'lc.expl.fv.sound',
  active: 'lc.expl.fv.active',
  passive: 'lc.expl.fv.passive',
  weak: 'lc.expl.fv.weak',
  strong: 'lc.expl.fv.strong',
  mixed: 'lc.expl.fv.mixed',
  modal: 'lc.expl.fv.modal',
  irregular: 'lc.expl.fv.irregular',
  none: 'lc.expl.fv.none',
  dual: 'lc.expl.fv.dual',
  hollow: 'lc.expl.fv.hollow',
  assimilated: 'lc.expl.fv.assimilated',
  doubled: 'lc.expl.fv.doubled',
  hamzated: 'lc.expl.fv.hamzated',
  regular: 'lc.expl.fv.regular',
  feminine: 'lc.expl.fv.feminine',
  adjectival: 'lc.expl.fv.adjectival',
  informal: 'lc.expl.fv.informal',
  formal: 'lc.expl.fv.formal',
  neutral: 'lc.expl.fv.neutral',
  'no change': 'lc.expl.fv.noChange',
  'not compared': 'lc.expl.fv.notCompared',
  umlaut: 'lc.expl.fv.umlaut',
  foreign: 'lc.expl.fv.foreign',
  general: 'lc.expl.fv.clfGeneral',
  sortal: 'lc.expl.fv.clfSortal',
  container: 'lc.expl.fv.clfContainer',
  partitive: 'lc.expl.fv.clfPartitive',
  unit: 'lc.expl.fv.clfUnit',
  collective: 'lc.expl.fv.clfCollective',
  verbal: 'lc.expl.fv.clfVerbal',
  before: 'lc.expl.fv.before',
  after: 'lc.expl.fv.after',
};
/** Enum codes that stand for a word of the language (zh negation: bu → 不): shown as forms. */
const FV_FORM: Readonly<Record<string, Readonly<Record<string, string>>>> = { zh: { bu: '不', mei: '没' } };
/** Which declared parameter already shows a principal part (the rest of the principal parts are added after the declared ones). */
const PART_COVER: Readonly<Record<string, readonly string[]>> = {
  gender: ['gender'],
  article: ['gender'],
  'plural only': ['gender', 'plurals'],
  plural: ['plurals'],
  'counted plural': ['plurals'],
  'feminine plural': ['plurals'],
  root: ['root'],
  transliteration: ['translit'],
  pinyin: ['pinyin'],
  traditional: ['trad'],
  'measure word': ['measure'],
  binyan: ['binyan'],
  'verb form': ['verbForm'],
  'perfect with': ['aux'],
  feminine: ['feminine'],
  'one (unit noun)': ['unit'],
};
const PART_SKIP = new Set(['collective', 'transliteration', 'genitive', 'er/sie/es', 'du']); // the word itself / shown with the word / German: made below
const AUX_3SG: Readonly<Record<string, string>> = { haben: 'hat', sein: 'ist' };
/* i18n-ignore-end */
const NON_LATIN = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
const fvWord = (v: unknown): string => {
  const sv = String(v),
    key = FV_KEY[sv];
  return key ? lcX(key) : /^[A-Z]{2,}$/.test(sv) && TAG_LABEL[sv] ? TAG_LABEL[sv] : sv.replace(/>/g, ' → ');
};
const shortDef = (d: string | null | undefined): string => (d || '').split(/[;,(—]/)[0]?.trim() ?? '';

/** A form of the language in a parameter: its text, the word it is (lex), its reading under it (sub), Latin letters, its role. */
export interface ParamForm {
  text: string;
  lex?: string;
  sub?: unknown;
  latin?: boolean;
  role?: string;
}
export interface ParamValue {
  forms: ParamForm[];
  text?: string;
  tags: string[];
  senses: { id: string; n: number; def: string }[];
  note?: string;
}
export interface ParamRow {
  id: string;
  title: string;
  type: string | undefined;
  short: boolean;
  order: number;
  prominent: boolean | undefined;
  none: string | null;
  values: ParamValue[];
  derived?: true;
}

/** The word's parameters (R3, D14) as the card shows them: [{id, title, type, short, prominent, order, none, values, derived?}], sorted for display.
 *  values: [{forms: [{text, lex?, sub?, latin?, role?}], text?, tags: [words], senses: [{id, n, def}], note?}] — forms are in the language (its script),
 *  text / tags / note / def in the explanation language. `prominent` / `order` come from the declaration (wordFeatures), else:
 *  declaration order; every stated parameter prominent, except those shown with the headword and the `none`s (folded) — but “no plural”.
 *  German adds the forms learned with the word: der/die/das + word, genitive; present (du / er, with the vowel change), simple past,
 *  past participle with hat / ist (per meaning when the auxiliary depends on it). Principal parts no parameter shows are added at the end. */
export function wordParams(C: Course, lexOrId: string | Lex, code: string, L?: Learner | null): ParamRow[] {
  const X0 = C.lang[code];
  if (!X0) return [];
  const X: CourseLang = X0;
  const lx = typeof lexOrId === 'string' ? X.lex[lexOrId] : lexOrId;
  if (!lx) return [];
  const decl = declsOf(X, lx),
    key = lx.class ? String(lx.pos) + '.' + lx.class : String(lx.pos),
    F = lx.features || {};
  const ss = (lx.profile || {}).senses || [],
    latinLang = !NON_LATIN.test(lx.lemma || '');
  const senseOf = (sid: string): { id: string; n: number; def: string } => {
    const i = ss.findIndex(s => s.id === sid);
    return { id: sid, n: i + 1, def: shortDef(ss[i]?.def) || sid };
  };
  if (!X._lemmaIdx) {
    const idx = new Map<string, string[]>();
    for (const [id, x] of Object.entries(X.lex)) {
      const k = nfc(x.lemma);
      idx.set(k, [...(idx.get(k) || []), id]);
    }
    X._lemmaIdx = idx;
  }
  const lemmaIdx = X._lemmaIdx;
  const form = (t: unknown): ParamForm => {
    const text = String(t),
      o: ParamForm = { text };
    if (!latinLang && !NON_LATIN.test(text)) {
      o.latin = true;
      return o;
    } // pinyin, a transliteration
    if (latinLang) return o; // German auf, mit …: the same letters may be another word — no link guessed
    const ids = lemmaIdx.get(nfc(text)) || [],
      id = ids.find(i => X.lex[i]?.pos === 'CLF') || ids[0]; // the word this form is (a measure word …)
    const w = id && id !== lx.id ? X.lex[id] : undefined;
    if (id && w) {
      o.lex = id;
      const sub = code === 'zh' ? (w.pinyin || '').replace(/\s+/g, '') : w.translit;
      if (sub) o.sub = sub;
    } else if (!(id && id !== lx.id) && code === 'zh' && codePoints(text).length === 1) {
      // a character the course has no word for: its reading
      const M = scriptModule(C, code),
        e = M?.items[text],
        r = e ? ((e.readings as unknown[] | undefined) || (e.wordReadings as unknown[] | undefined) || [])[0] : undefined;
      if (r) o.sub = r;
    }
    return o;
  };
  const isForm = (s: string): boolean => latinLang || (NON_LATIN.test(s) && !/\p{Script=Latin}{3,}\s.*\p{Script=Latin}{3,}/u.test(s)); // a sentence of the explanation language with a word inside is a text
  const val0 = (): ParamValue => ({ forms: [], tags: [], senses: [] });
  const strVal = (s: unknown): ParamValue => (isForm(String(s)) ? { ...val0(), forms: [form(s)] } : { ...val0(), text: String(s) });
  /** A declared value → [value]: lists item by item, the item's keys by the declaration of the item. */
  function values(d: WordFeatureDecl, v: unknown): ParamValue[] {
    if (typeof v === 'boolean') return [{ ...val0(), text: lcX(v ? 'lc.expl.yes' : 'lc.expl.no') }];
    const fvf = FV_FORM[code];
    if (d.type === 'enum' && typeof v === 'string' && fvf && v.split('+').every(x => fvf[x]))
      return [{ ...val0(), forms: v.split('+').map(x => form(fvf[x])) }];
    if (d.type === 'enum' || typeof v === 'number') return [{ ...val0(), text: fvWord(v) }];
    if (d.type === 'strings' || (Array.isArray(v) && d.type !== 'list'))
      return list(v).map(s => (d.values ? { ...val0(), text: fvWord(s) } : strVal(s)));
    if (d.type !== 'list') return [strVal(v)];
    const item = d.item || {};
    return list(v).map(it0 => {
      if (!it0 || typeof it0 !== 'object') return strVal(it0);
      const it = it0 as Record<string, unknown>;
      const o = val0(),
        notes: string[] = [];
      const keys = [...Object.keys(item), ...Object.keys(it).filter(k => !(k in item))];
      const splitVerb = typeof it.verb === 'string' && typeof it.object === 'string';
      if (splitVerb) o.forms.push(form(String(it.verb) + '…' + String(it.object))); // a splitting verb: 起…床
      for (const k of keys) {
        const t = (item[k] || '').replace(/\?$/, ''),
          x = it[k];
        if (x == null || x === '' || ((k === 'verb' || k === 'object') && o.forms.length && splitVerb)) continue;
        const lastForm = o.forms[o.forms.length - 1];
        if (t === 'senses' || k === 'senses') o.senses.push(...list(x).map(sid => senseOf(textOf(sid))));
        else if (t === 'lexeme') {
          const w = X.lex[textOf(x)];
          if (w) o.forms.push({ ...form(w.lemma), lex: textOf(x) });
        } else if (t === 'cell' || (t.startsWith('enum:') && /^[A-Z]+(;[A-Z0-9]+)+$/.test(textOf(x)))) o.tags.push(cellLabel(x));
        else if (t.startsWith('enum:')) {
          const w = X.lex[code + ':' + textOf(x)];
          if (k === 'prep' && w) o.forms.push({ ...form(w.lemma), lex: w.id });
          else o.tags.push(fvWord(x));
        } // he: et → אֶת
        else if (typeof x === 'boolean') o.tags.push(lcX(x ? 'lc.expl.yes' : 'lc.expl.no'));
        else if (PARAM_TEXT_KEYS.has(k)) notes.push(textOf(x));
        else if (k === 'translit' && typeof x === 'string' && lastForm && !lastForm.latin)
          lastForm.sub = x; // under the form it spells
        else if (k === 'pattern' && typeof x === 'string' && o.forms.length)
          o.forms.push({ ...form(x), role: 'pattern' }); // the plural's pattern (wazn): shown smaller, after the form
        else if (PARAM_FORM_KEYS.has(k) && typeof x === 'string') o.forms.push(k === 'example' ? { ...form(x), role: 'example' } : form(x));
        else if (typeof x === 'string' || typeof x === 'number') {
          if (isForm(String(x))) o.forms.push(form(x));
          else notes.push(String(x));
        } else if (Array.isArray(x))
          for (const y of x as unknown[])
            if (typeof y === 'string') {
              if (isForm(y)) o.forms.push(form(y));
              else notes.push(y);
            }
      }
      o.tags = o.tags.filter((t, i, a) => a.indexOf(t) === i && !a.some(u => u !== t && u.includes(t))); // “sound feminine” says “sound” already
      if (notes.length) o.note = notes.join(' · ');
      return o;
    });
  }
  const rows: ParamRow[] = [],
    pp: Record<string, { label: string; value: string }> = {};
  for (const [label, value, id] of principalParts(C, code, lx)) pp[id] = { label, value };
  const declared = new Set(decl.filter(d => !d.classes || d.classes.includes(key)).map(d => d.id));
  const row = (d: WordFeatureDecl, i: number, extra: Partial<ParamRow> = {}): ParamRow => ({
    id: d.id,
    title: d.title || d.id,
    type: d.type,
    short: ['enum', 'bool', 'int'].includes(String(d.type)) || (d.type === 'strings' && !!d.values),
    order: typeof d.order === 'number' ? d.order : 1000 + i * 10,
    prominent: d.prominent,
    none: null,
    values: [],
    ...extra,
  });
  const derive = (id: string, title: string, vals: ParamValue[], at: number, n: number, prominent = true): void => {
    if (vals.length)
      rows.push({ id, title, type: 'derived', short: false, order: at + 0.01 * n, prominent, none: null, values: vals, derived: true });
  };
  const merged = new Set<string>();
  // German verbs: present (du / er), simple past, past participle with hat / ist — where the principal parts are declared, else first
  const deVerb =
    code === 'de' && lx.pos === 'VERB' && !['praeteritum', 'preterite', 'pastParticiple', 'partizip2'].some(id => declared.has(id));
  if (deVerb) {
    const fm = lx.forms || {},
      get = (c: string): string | null => {
        const k = Object.keys(fm).find(x => canon(x) === canon(c));
        return k ? (fm[k] ?? null) : null;
      };
    const pps = Array.isArray(F.principalParts) && F.principalParts.length >= 4 ? (F.principalParts as string[]) : null;
    const sep = typeof F.separable === 'string' ? F.separable : get('V;SEP'),
      withSep = (w: string | null): string | null => (w ? (sep ? w + ' ' + sep : w) : null);
    const du = withSep(get('V;PRS;2;SG')),
      er = pps ? pps[1] : withSep(get('V;PRS;3;SG')),
      pst = pps ? pps[2] : withSep(get('V;PST;3;SG')),
      p2 = pps ? pps[3] : get('V;PTCP;PST');
    const di = decl.findIndex(d => d.id === 'principalParts'),
      dd = di >= 0 ? decl[di] : null,
      at = dd && typeof dd.order === 'number' ? dd.order : 1000 + Math.max(di, -0.5) * 10;
    const pc = F.presentChange,
      changes = typeof pc === 'string' ? pc !== 'no change' : true;
    if (du || er)
      derive(
        'present',
        lcX('lc.expl.param.present'),
        [
          {
            ...val0(),
            forms: [du && form('du ' + du), er && form('er ' + er)].filter((x): x is ParamForm => !!x),
            tags: changes && typeof pc === 'string' ? [fvWord(pc)] : [],
          },
        ],
        at,
        1,
        changes,
      );
    if (pst) derive('preterite', lcX('lc.expl.param.preterite'), [{ ...val0(), forms: [form(pst)] }], at, 2);
    if (p2) {
      const by =
          Array.isArray(F.auxBySense) && F.auxBySense.length ? (F.auxBySense as { aux: string; senses?: string[]; when?: string }[]) : null,
        aux = (F.aux as string | undefined) || lx.aux;
      const vals: ParamValue[] = by
        ? by.map(b => ({
            ...val0(),
            forms: [form((AUX_3SG[b.aux] || b.aux) + ' ' + p2)],
            senses: (b.senses || []).map(senseOf),
            ...(b.when ? { note: b.when } : {}),
          }))
        : (aux === 'both' ? ['haben', 'sein'] : aux ? [aux] : []).map(a => ({ ...val0(), forms: [form((AUX_3SG[a] || a) + ' ' + p2)] }));
      derive('participle', lcX('lc.expl.param.participle'), vals.length ? vals : [{ ...val0(), forms: [form(p2)] }], at, 3);
      if (vals.length) {
        merged.add('aux');
        merged.add('auxBySense');
      }
    }
    if (rows.length) {
      merged.add('principalParts');
      if (typeof pc === 'string') merged.add('presentChange');
    }
  }
  decl.forEach((d, i) => {
    if (d.classes && !d.classes.includes(key)) return;
    if (merged.has(d.id)) return;
    const v = d.at === 'top' ? lx[d.id] : F[d.id];
    if (v == null || (Array.isArray(v) && !v.length)) return;
    if (typeof v === 'object' && !Array.isArray(v) && 'none' in v) {
      rows.push(row(d, i, { none: textOf((v as { none?: unknown }).none || '') }));
      return;
    }
    const r = row(d, i);
    const art = pp.article || pp['plural only'];
    if (code === 'de' && lx.pos === 'NOUN' && d.id === 'gender' && art) {
      // der / die / das + the word
      r.short = false;
      r.values = [{ ...val0(), forms: [form(art.value)], tags: [GENDER_WORD[textOf(v)] || fvWord(v)] }];
      rows.push(r);
      if (pp.genitive && !declared.has('genitive'))
        derive('genitive', pp.genitive.label, [{ ...val0(), forms: [form(pp.genitive.value)] }], r.order, 1, d.prominent !== false);
      return;
    }
    r.values = values(d, v);
    if (code === 'de' && lx.pos === 'NOUN' && d.id === 'plurals')
      for (const x of r.values) x.forms = x.forms.map(f => (/^(der|die|das) /.test(f.text) ? f : { ...f, text: 'die ' + f.text }));
    if (d.id === 'trad' && nfc(v) === nfc(lx.lemma) && d.prominent == null) r.prominent = false; // written the same: nothing to see
    rows.push(r);
  });
  // principal parts that no declared parameter shows (Arabic, Hebrew: the form with the article …)
  let n = 0;
  for (const [id, p] of Object.entries(pp)) {
    if (PART_SKIP.has(id) || (code === 'de' && ['article', 'plural only', 'plural', 'perfect with'].includes(id))) continue;
    if ((PART_COVER[id] || []).some(f => declared.has(f))) continue;
    derive('part:' + id, p.label, [{ ...val0(), forms: [form(p.value)] }], 5000, ++n);
  }
  for (const r of rows)
    if (typeof r.prominent !== 'boolean') r.prominent = r.none != null ? PARAM_NONE_TELLS.has(r.id) : !PARAM_IN_HEAD.has(r.id);
  const shown = L
    ? rows.filter(r => {
        const d = decl.find(x => x.id === r.id);
        return !d || !d.from || list(d.from).every(fn => fnTaught(C, L, code, fn));
      })
    : rows; // D26: a parameter whose grammar is not taught yet stays out of the card
  return shown
    .map((r, i): [ParamRow, number] => [r, i])
    .sort((a, b) => a[0].order - b[0].order || a[1] - b[1])
    .map(([r]) => r);
}
