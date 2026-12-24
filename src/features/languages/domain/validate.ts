/**
 * Validate a language course (docs/LANGUAGES.md §4 and §11; the binding rules of docs/LANGUAGE_RULES.md D9–D29, R1–R3).
 * The one source of the check that tools/validate_lang.py (a shim over build/noema-tools.cjs), tools/build.py, the skill's
 * scripts and the tests run. Same verdicts and the same words as the Python validator it replaces; the lint of every
 * learner text (tools/lang_facade.py, D19) runs after it, in the shim.
 *
 * Without strict a course may be unfinished: a node without its lexicon file in a language is "not prepared yet" and a
 * frame without a sentence is a warning; strict (the tests, a finished course) makes both errors. `only` checks one
 * language (the language-neutral core is always checked). `batch`: while a content batch is written, only the listed nodes
 * must be complete. The parallel order (D13) is checked against every language of this course, every language type, and
 * every course next to it (`peers`; [] skips them).
 */
import { type CourseTree, exists, join } from './course-tree.ts';
import {
  canon,
  capFirst,
  cellErrors,
  cellParts,
  hasMarks,
  isHan,
  joinTokens,
  letters,
  nfc,
  pinyinSplit,
  pinyinSyllableErrors,
  pinyinTone,
  stripMarks,
  UD_POS,
} from './langlib.ts';
import {
  arr,
  chars,
  dicts,
  get,
  hasKey,
  isObj,
  isPyInt,
  iter,
  Issues,
  plen,
  pyIn,
  pyRepr,
  pyStr,
  sorted,
  truthy,
  wordRe,
  type Obj,
} from './py.ts';
import { scriptCheck } from './script-check.ts';
import { checkGenerators } from './validate-generators.ts';
import { applies, coursePaths, lessonFunctions, orderConflicts, peerCourses, type Path, topoOrder, TYPOLOGIES } from './validate-order.ts';
import { checkProfile } from './validate-profile.ts';
import {
  checkDecls,
  checkFeatures,
  checkNotes,
  checkPhenomena,
  checkWordMap,
  type Decls,
  needStr,
  phenomenaPath,
  world,
} from './validate-world.ts';

/** exercise types a function may ask for (docs/LANGUAGES.md §6), + P9 — listening and speaking (§6.8) */
const GENERATORS = new Set([
  ...['quiz', 'sentence_meaning'],
  ...['glyph_form', 'transliterate', 'vowelize', 'tone_mark', 'char_compose', 'trace', 'spell'],
  ...['learn_batch', 'recognize', 'picture_name', 'exhaustive_recall', 'field_map', 'gender_article', 'principal_parts', 'measure_word'],
  ...['root_family', 'compound_split', 'sense_split', 'collocation', 'confusables', 'intensity_scale'],
  ...['paradigm', 'inflect', 'analyze', 'morph_build', 'root_pattern', 'agree'],
  ...['build_sentence', 'word_order', 'transform', 'contrast', 'parse', 'gloss', 'proofread', 'combine'],
  ...['translate', 'rewrite', 'expand', 'guided_compose', 'graded_reader', 'number_words', 'clock', 'date', 'register', 'dialogue_turn'],
  ...['parallel_translate', 'parallel_align', 'which_language', 'cognate_bridge', 'compare_rule'],
  ...['register_pick', 'nuance_pick', 'connotation', 'idiom_meaning', 'example_cloze', 'sense_pick', 'etymology_link'],
  ...['listen_pick', 'listen_tone', 'dictation', 'listen_meaning', 'shadowing', 'speak'],
]);
const STATUS = new Set(['realized', 'periphrastic', 'absent']);
const NODE_KINDS = new Set(['core', 'field', 'lesson']);
const GENDERED_NOUNS = new Set(['de', 'ar', 'he', 'fr', 'es', 'it', 'pt', 'ru', 'el', 'hi']);
/** supported natives = the UI locales' languages (R1, 2026-10-11) */
export const D19_NATIVES = ['en', 'el', 'ru', 'fr', 'ar', 'de', 'hi', 'zh', 'ja', 'it', 'es', 'sq', 'pt', 'tr'];
const D19_GROUPS = ['type:fusional', 'type:agglutinating', 'type:isolating', 'type:polysynthetic', 'branch:Semitic'];
const D19_REQUIRED = (L: string): string[] => [...D19_NATIVES.filter(c => c !== L), ...D19_GROUPS];
/** D20: non-vocabulary aspects */
const CATEGORIES = new Set([
  ...['overview', 'script', 'phonology', 'morphology', 'morphosyntax', 'syntax', 'semantics', 'pragmatics', 'lexicon'],
  ...['reading', 'writing', 'speaking', 'listening', 'production', 'culture'],
]);
const sIn = (s: ReadonlySet<string>, v: unknown): boolean => typeof v === 'string' && s.has(v);
const sortedList = (s: ReadonlySet<string>): string => sorted(s).join(', ');

export interface ValidateOptions {
  /** one language only */
  readonly only?: string | null;
  readonly strict?: boolean;
  /** the nodes of a content batch in progress */
  readonly batch?: readonly string[] | null;
  /** the other courses (folders) whose paths this one must agree with; default: the course folders next to it; [] = alone */
  readonly peers?: readonly string[] | null;
  readonly d19Strict?: boolean;
  readonly d19Lenient?: boolean;
  /** the repository's library/languages (its _typology and _phenomena), read when the course has none next to it */
  readonly shared?: string | null;
}
export interface LangValidation {
  readonly errors: string[];
  readonly warnings: string[];
  /** the D19 rules are warnings in this run (the facade lint that follows reports at this level) */
  readonly lenient: boolean;
  /** course.json was read (the facade lint runs only then) */
  readonly loaded: boolean;
}

class V extends Issues {
  readonly t: CourseTree;
  readonly root: string;
  constructor(t: CourseTree, root: string) {
    super();
    this.t = t;
    this.root = root;
  }
  load(rel: string, required = true): unknown {
    const p = join(this.root, rel);
    if (!exists(this.t, p)) {
      if (required) this.E(rel, 'missing file');
      return null;
    }
    let raw: string;
    try {
      raw = this.t.read(p) ?? '';
    } catch (e) {
      this.E(rel, `cannot read (${e instanceof Error ? e.message : String(e)})`);
      return null;
    }
    if (raw !== nfc(raw))
      this.E(rel, 'text is not in Unicode NFC (normalize it: the same letters typed with marks in another order would not match)');
    try {
      return JSON.parse(raw) as unknown;
    } catch (e) {
      this.E(rel, `not valid JSON (${e instanceof Error ? e.message : String(e)})`);
      return null;
    }
  }
  files(rel: string): string[] {
    const p = join(this.root, rel);
    return this.t.isDir(p) ? sorted(this.t.list(p).filter(f => f.endsWith('.json'))) : [];
  }
  has(rel: string): boolean {
    return exists(this.t, join(this.root, rel));
  }
}

const S = pyStr;

export function validateCourse(t: CourseTree, root: string, o: ValidateOptions = {}): LangValidation {
  const only = o.only ?? null,
    strict = o.strict ?? true,
    batch = o.batch?.length ? new Set(o.batch) : null, // an empty batch is none (Python: an empty set is false)
    shared = o.shared ?? null;
  const v = new V(t, root);
  const course = v.load('course.json');
  if (!truthy(course)) return { errors: v.errors, warnings: v.warns, lenient: false, loaded: false };
  const W0 = world(t, root, shared);
  const lenient = !o.d19Strict && (!!o.d19Lenient || get(course, 'd19') === 'lenient');
  const D19 = (where: string, msg: string): void => {
    if (lenient) v.W(where, msg);
    else v.E(where, msg);
  };
  if (W0.profiles.size && W0.ref.length)
    for (const c of W0.ref) if (!W0.profiles.has(S(c))) v.E('_typology/reference.json', `reference language “${S(c)}” has no profile`);
  if (get(course, 'format') !== 'noema.langcourse/v1') v.E('course.json', 'format must be "noema.langcourse/v1"');
  for (const k of ['id', 'title', 'explainLang']) needStr(v, 'course.json', course, k);
  const langs0 = get(course, 'languages');
  const langs = truthy(langs0) ? iter(langs0) : [];
  // language names a general text must not compare with (D16): every profiled language outside the course ("Latin" is a script too)
  const W_NAMES = W0.profiles.size
    ? sorted(
        new Set(
          [...W0.profiles]
            .filter(([c]) => !langs.includes(c))
            .map(([, p]) =>
              S(get(p, 'name'))
                .replace(/\s*\(.*/u, '')
                .trim(),
            )
            .filter(n => n !== 'Latin'),
        ),
      )
    : [];
  const draft = new Set(iter(get(course, 'draft'))); // nodes whose words are being written: not offered to learners yet (§4.2)
  if (!langs.length || !langs.every(x => typeof x === 'string'))
    v.E('course.json', '“languages” must list the language codes of the course');
  for (const L of iter(get(hasKey(course, 'defaults') ? get(course, 'defaults') : {}, 'depth')))
    if (!langs.includes(L)) v.E('course.json', `depth given for “${S(L)}”, which is not a course language`);
  const inBatch = (x: unknown): boolean => !!batch && batch.has(S(x));

  // ---------- fields and concepts ----------
  const concepts = new Map<string, Obj & { _field?: unknown }>();
  for (const fn of v.files('core/fields')) {
    const where = `core/fields/${fn}`,
      d = v.load(where);
    if (!truthy(d)) continue;
    needStr(v, where, d, 'field');
    needStr(v, where, d, 'title');
    if (!(Array.isArray(get(d, 'sources')) && truthy(get(d, 'sources'))))
      v.E(where, '“sources” is required: how the list was made complete');
    const subs = new Set(dicts(get(d, 'subgroups')).map(s => get(s, 'id')));
    const ranks = new Map<string, Set<number>>();
    for (const c of dicts(get(d, 'concepts'))) {
      const cid = get(c, 'id'),
        w = `${where} · ${S(cid)}`;
      if (!truthy(cid)) {
        v.E(where, 'a concept without id');
        continue;
      }
      if (concepts.has(S(cid))) v.E(w, 'concept id used twice');
      concepts.set(S(cid), { ...c, _field: get(d, 'field') });
      needStr(v, w, c, 'gloss');
      if (subs.size && !subs.has(get(c, 'subgroup'))) v.E(w, `unknown subgroup “${S(get(c, 'subgroup'))}”`);
      if (!pyIn(get(c, 'tier'), [1, 2, 3])) v.E(w, 'tier must be 1, 2 or 3');
      const r = get(c, 'rank');
      const tierKey = JSON.stringify(get(c, 'tier') ?? null);
      const rs = ranks.get(tierKey) ?? new Set<number>();
      ranks.set(tierKey, rs);
      if (!(isPyInt(r) && Number(r) > 0)) v.E(w, 'rank must be a positive integer');
      else if (rs.has(Number(r))) v.E(w, `rank ${S(r)} used twice in tier ${S(get(c, 'tier'))}`);
      else rs.add(Number(r));
    }
  }
  const media = v.load('core/media/media.json', false);
  const mediaIds = new Set(dicts(get(truthy(media) ? media : {}, 'items')).map(m => get(m, 'id')));
  for (const [cid, c] of concepts)
    if (truthy(get(c, 'media')) && !mediaIds.has(get(c, 'media')))
      v.E(`concept ${cid}`, `image “${S(get(c, 'media'))}” is not in core/media/media.json`);

  // ---------- functions and frames ----------
  const functions = new Map<string, Obj>();
  for (const fn of v.files('core/functions')) {
    const where = `core/functions/${fn}`,
      d = v.load(where);
    if (!truthy(d) || !isObj(d)) continue;
    if (!truthy(get(d, 'id')) || S(get(d, 'id')) + '.json' !== fn) v.E(where, 'the id must match the file name');
    functions.set(S(get(d, 'id')), d);
    needStr(v, where, d, 'title');
    const title = truthy(get(d, 'title')) ? S(get(d, 'title')) : '';
    if (W_NAMES.length && W_NAMES.some(nm => wordRe(nm).test(title)))
      v.E(where, 'the title names a language outside the course (D16): describe the point itself');
    if (!sIn(CATEGORIES, get(d, 'category')))
      v.E(where, `category must be one of ${sortedList(CATEGORIES)} (the aspect of the language it teaches, D20)`);
  }
  for (const [fid, d] of functions)
    for (const a of iter(get(d, 'after')))
      if (!functions.has(S(a))) v.E(`core/functions/${fid}.json`, `unknown function “${S(a)}” in after`);
  const frames = new Map<string, Obj>();
  const fj = v.load('core/frames.json');
  for (const f of dicts(get(truthy(fj) ? fj : {}, 'frames'))) {
    if (frames.has(S(get(f, 'id')))) v.E('core/frames.json', `frame id “${S(get(f, 'id'))}” used twice`);
    frames.set(S(get(f, 'id')), f);
    needStr(v, `core/frames.json · ${S(get(f, 'id'))}`, f, 'meaning');
  }

  // ---------- the DAG ----------
  const nodes = new Map<string, Obj>();
  const nd = v.load('core/nodes.json');
  const owners = new Map<string, string[]>(); // concept → the nodes that teach it (per language at most one of them applies, §4.4)
  for (const n of dicts(get(truthy(nd) ? nd : {}, 'nodes'))) {
    const nid0 = get(n, 'id'),
      w = `core/nodes.json · ${S(nid0)}`;
    if (!truthy(nid0)) {
      v.E('core/nodes.json', 'a node without id');
      continue;
    }
    const nid = S(nid0);
    if (nodes.has(nid)) v.E(w, 'node id used twice');
    nodes.set(nid, n);
    needStr(v, w, n, 'title');
    if (!sIn(NODE_KINDS, get(n, 'kind'))) v.E(w, 'kind must be "core", "field" or "lesson"');
    if (!truthy(get(n, 'concepts')) && get(n, 'kind') !== 'lesson') v.E(w, 'a node needs concepts');
    if (get(n, 'path') !== undefined && get(n, 'path') !== null && !sIn(TYPOLOGIES, get(n, 'path')))
      v.E(w, `path must be one of ${sortedList(TYPOLOGIES)}`);
    if (get(n, 'kind') === 'lesson') {
      const fl = get(n, 'functions');
      let allf: unknown[];
      if (isObj(fl)) {
        for (const key of Object.keys(fl))
          if (key !== '*' && !TYPOLOGIES.has(key) && !langs.includes(key))
            v.E(w, `functions: “${key}” is not "*", a language type or a course language`);
        allf = Object.values(fl).flatMap(x => iter(x));
      } else allf = Array.isArray(fl) ? fl : [];
      if (!allf.length) v.E(w, 'a lesson needs its grammar (functions)');
      for (const f of allf) if (!functions.has(S(f))) v.E(w, `unknown function “${S(f)}”`);
      const step = get(n, 'step');
      if (step !== undefined && step !== null && !(isPyInt(step) && Number(step) >= 0)) v.E(w, 'step must be a whole number ≥ 0');
    } else if (truthy(get(n, 'functions'))) v.E(w, 'only lessons have functions');
    if (get(n, 'stage') !== undefined && get(n, 'stage') !== null && !pyIn(get(n, 'stage'), ['foundations', 'core', 'advanced']))
      v.E(w, 'stage must be foundations, core or advanced (D17)');
    if (get(n, 'stage') === 'advanced' && !pyIn(get(n, 'family'), ['field', 'grammar', 'lexicon', 'variety', 'text', 'culture']))
      v.E(w, 'an advanced module names its family: field, grammar, lexicon, variety, text or culture (D17, §4.4.4)');
    for (const x of iter(get(n, 'langs'))) if (!langs.includes(x)) v.E(w, `“${S(x)}” in langs is not a course language`);
    const ncs = iter(get(n, 'concepts'));
    ncs.forEach(cid0 => {
      const cid = S(cid0);
      const c = concepts.get(cid);
      if (!c) {
        v.E(w, `unknown concept “${cid}”`);
        return;
      }
      if (ncs.slice(0, ncs.indexOf(cid0)).includes(cid0)) v.E(w, `concept “${cid}” listed twice`);
      owners.set(cid, [...(owners.get(cid) ?? []), nid]);
      if (get(n, 'kind') === 'field') {
        if (c._field !== get(n, 'field')) v.E(w, `concept “${cid}” belongs to field ${S(c._field)}, not ${S(get(n, 'field'))}`);
        if (!pyIn(get(c, 'tier'), [get(n, 'tier')]))
          v.E(w, `concept “${cid}” is tier ${S(get(c, 'tier'))}, the node is tier ${S(get(n, 'tier'))}`);
      }
    });
  }
  for (const [nid, n] of nodes)
    for (const p of iter(get(n, 'prereqs'))) if (!nodes.has(S(p))) v.E(`core/nodes.json · ${nid}`, `unknown prerequisite “${S(p)}”`);
  const pending = new Set([...concepts].filter(([, c]) => truthy(get(c, 'pending'))).map(([cid]) => cid)); // meanings known from words, not taught yet (D15)
  // meanings of lessons still being written
  const inDraft = new Set([...owners].filter(([, ns]) => ns.length && ns.every(x => draft.has(x) && !inBatch(x))).map(([cid]) => cid));
  for (const cid of concepts.keys()) {
    if (pending.has(cid)) {
      const ow = owners.get(cid);
      if (ow) v.E(`concept ${cid}`, `is pending but node ${ow[0] ?? ''} teaches it: remove "pending"`);
    } else if (!owners.has(cid)) v.E(`concept ${cid}`, 'is in no node (a meaning not taught yet is "pending": true)');
  }
  const state = new Map<string, number>();
  const visit = (x: string, path: string[]): void => {
    if (state.get(x) === 1) {
      v.E('core/nodes.json', 'cycle: ' + [...path, x].join(' → '));
      return;
    }
    if (state.get(x) === 2 || !nodes.has(x)) return;
    state.set(x, 1);
    for (const p of iter(get(nodes.get(x), 'prereqs'))) visit(S(p), [...path, x]);
    state.set(x, 2);
  };
  for (const nid of nodes.keys()) visit(nid, []);

  const lessons = new Map([...nodes].filter(([, n]) => get(n, 'kind') === 'lesson'));
  if (lessons.size) {
    const ty = v.load('core/typology.json');
    if (truthy(ty)) {
      const got = new Set(dicts(get(ty, 'types')).map(x => get(x, 'id')));
      if (got.size !== TYPOLOGIES.size || ![...TYPOLOGIES].every(x => got.has(x)))
        v.E('core/typology.json', `types must be exactly ${sortedList(TYPOLOGIES)}`);
      needStr(v, 'core/typology.json', ty, 'intro');
      for (const tp of dicts(get(ty, 'types'))) {
        const tw = `core/typology.json · ${S(get(tp, 'id'))}`;
        for (const k of ['name', 'summary']) needStr(v, tw, tp, k);
        if (arr(get(tp, 'examples')).length < 2) v.E(tw, 'at least 2 examples');
        for (const e of dicts(get(tp, 'examples'))) for (const k of ['lang', 'text', 'analysis']) needStr(v, tw + ' · example', e, k);
      }
    }
  }

  // ---------- the parallel order (D13): one common order of the subjects for every language of every course ----------
  if (truthy(nd)) {
    try {
      const paths: Path[] = coursePaths(t, root, truthy(get(course, 'id')) ? S(get(course, 'id')) : null);
      for (const p of o.peers ?? peerCourses(t, root)) {
        try {
          paths.push(...coursePaths(t, p));
        } catch (e) {
          v.W(
            `course ${p.replace(/\/+$/, '').split('/').pop() ?? p}`,
            `not read for the parallel order: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
      for (const m of orderConflicts(paths, (truthy(get(course, 'id')) ? S(get(course, 'id')) : '') + '/'))
        v.E(
          'parallel order (D13)',
          m +
            ' — a subject common to several paths keeps the same place in all of them; move it in every language (docs/LANGUAGES.md §4.4.3)',
        );
    } catch (e) {
      v.E('parallel order (D13)', `cannot read the paths: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // ---------- every language ----------
  const meant = new Set<unknown>(); // every concept some word of some language has (D15: a pending concept exists because a word means it)
  const order = topoOrder(nodes);
  for (const L0 of langs) {
    const L = S(L0);
    if (only && L !== only) continue;
    const lw = `lang/${L}`;
    const lj0 = v.load(`${lw}/language.json`);
    if (!truthy(lj0) || !isObj(lj0)) continue;
    const lj = lj0;
    if (get(lj, 'code') !== L) v.E(`${lw}/language.json`, `code must be “${L}”`);
    if (!pyIn(get(lj, 'dir'), ['ltr', 'rtl'])) v.E(`${lw}/language.json`, 'dir must be "ltr" or "rtl"');
    if (!pyIn(get(lj, 'tokenJoin'), ['space', 'none'])) v.E(`${lw}/language.json`, 'tokenJoin must be "space" or "none"');
    const extra = new Set(iter(get(lj, 'extraTags')).map(S));
    const pcells = isObj(get(lj, 'paradigmCells')) ? (get(lj, 'paradigmCells') as Obj) : {};
    for (const [k, cells] of Object.entries(pcells))
      for (const c of iter(cells))
        for (const e of cellErrors(S(c), extra)) v.E(`${lw}/language.json · paradigmCells.${k}`, `${S(c)}: ${e}`);
    const typ = get(lj, 'typology');
    if (!sIn(TYPOLOGIES, typ)) v.E(`${lw}/language.json`, `typology must be one of ${sortedList(TYPOLOGIES)} (D10)`);
    // D14: the catalogue of phenomena comes first; the facade of every part of speech is declared from it
    const pp = phenomenaPath(t, root, L, shared);
    let phen: Set<string>;
    if (!pp) {
      v.E(`_phenomena/${L}.json`, 'missing: a language starts with its catalogue of phenomena (docs/LANGUAGES.md §4.11)');
      phen = new Set();
    } else phen = checkPhenomena(t, v, L, pp, W0);
    if (!hasKey(lj, 'wordFeatures'))
      v.E(`${lw}/language.json`, 'wordFeatures is required: the parameters every word of each part of speech states (D14, §4.5.1)');
    const decls: Decls = hasKey(lj, 'wordFeatures')
      ? checkDecls(v, `${lw}/language.json`, truthy(get(lj, 'wordFeatures')) ? get(lj, 'wordFeatures') : {}, phen)
      : new Map<string, Obj[]>();
    checkWordMap(t, v, lw, lj, decls, W0.profiles.get(L), root, D19); // R3: the map of the word's parameters comes first
    // §4.9 (P4): the script module — ar / he: the whole alphabet with its forms; zh: every character of the course's words
    if (L === 'ar' || L === 'he' || L === 'zh') {
      const [se, sw] = scriptCheck(t, root, L, strict);
      v.errors.push(...se);
      v.warns.push(...sw);
    }
    const app = new Set([...nodes].filter(([, n]) => applies(n, L, typ)).map(([nid]) => nid));
    const owner = new Map<string, string>();
    for (const [cid, ns] of owners) {
      const mine = ns.filter(x => app.has(x));
      if (mine.length > 1) v.E(`core/nodes.json · ${L}`, `concept “${cid}” is taught twice in ${L}: ${mine.join(', ')}`);
      if (mine[0] !== undefined) owner.set(cid, mine[0]);
    }
    // effective prerequisites: nodes that do not apply are passed through
    const eff = (nid: string, seen: Set<string> = new Set()): Set<string> => {
      const out = new Set<string>();
      for (const p0 of iter(get(nodes.get(nid), 'prereqs'))) {
        const p = S(p0);
        if (!nodes.has(p) || seen.has(p)) continue;
        seen.add(p);
        for (const q of app.has(p) ? [p] : eff(p, seen)) out.add(q);
      }
      return out;
    };
    const mylessons = [...lessons.keys()].filter(nid => app.has(nid));
    const nxt = new Map<string, string[]>();
    if (mylessons.length) {
      const prev = new Map(mylessons.map(nid => [nid, new Set([...eff(nid)].filter(p => lessons.has(p)))]));
      const firsts = mylessons.filter(nid => !prev.get(nid)?.size);
      if (firsts.length !== 1)
        v.E(`core/nodes.json · ${L}`, `the lessons of ${L} must form one chain; it starts at ${firsts.join(', ') || 'nothing'}`);
      for (const nid of mylessons) {
        const pv = prev.get(nid) ?? new Set<string>();
        if (pv.size > 1) v.E(`core/nodes.json · ${nid}`, `in ${L} it follows two lessons (${sorted(pv).join(', ')}); lessons form a chain`);
      }
      for (const nid of mylessons) for (const p of prev.get(nid) ?? []) nxt.set(p, [...(nxt.get(p) ?? []), nid]);
      for (const [p, ns] of nxt)
        if (ns.length > 1) v.E(`core/nodes.json · ${p}`, `in ${L} two lessons follow it (${sorted(ns).join(', ')}); lessons form a chain`);
      const f0 = firsts[0];
      if (
        firsts.length === 1 &&
        f0 !== undefined &&
        functions.has('fn.overview') &&
        !lessonFunctions(nodes.get(f0) ?? {}, L, typ).includes('fn.overview')
      )
        v.E(`core/nodes.json · ${f0}`, `the first lesson of ${L} is the overview (functions: fn.overview, D11)`);
      const found = mylessons.filter(
        nid => (hasKey(nodes.get(nid), 'stage') ? get(nodes.get(nid), 'stage') : 'foundations') === 'foundations',
      );
      const last = found.filter(nid => !(nxt.get(nid) ?? []).some(x => found.includes(x)));
      const reaches = (nid: string, target: string, seen: Set<string> = new Set()): boolean => {
        for (const p of eff(nid)) {
          if (p === target) return true;
          if (seen.has(p)) continue;
          seen.add(p);
          if (reaches(p, target, seen)) return true;
        }
        return false;
      };
      for (const nid of app) {
        const l0 = last[0];
        if (get(nodes.get(nid), 'kind') === 'field' && last.length === 1 && l0 !== undefined && !reaches(nid, l0))
          v.E(`core/nodes.json · ${nid}`, `in ${L} the field opens before the foundations are done: it must come after ${l0}`);
      }
    }
    const citation = isObj(get(lj, 'citationCells')) ? (get(lj, 'citationCells') as Obj) : {};
    const marks = truthy(get(lj, 'vowelMarks'));
    const lex = new Map<string, Obj & { _node: string }>();
    const laterCov = new Set<unknown>();
    const pendingCov: [string, string, Set<unknown>][] = [];
    for (const [nid, n] of nodes) {
      const where = `${lw}/lexicon/${nid}.json`;
      const has = v.has(where);
      if (!app.has(nid)) {
        if (has) v.E(where, `node ${nid} does not apply to ${L} (path / langs)`);
        continue;
      }
      if (!has && !truthy(get(n, 'concepts'))) continue; // a grammar-only lesson needs no word file
      if (!has && (!strict || (draft.has(nid) && !inBatch(nid)))) {
        // a draft node (§4.2) is being written
        v.W(where, 'not prepared yet');
        continue;
      }
      const d = v.load(where);
      if (d === null || d === undefined) continue;
      const covered = new Set<unknown>();
      for (const x of dicts(get(d, 'lexemes'))) {
        const lid0 = get(x, 'id'),
          w = `${where} · ${S(lid0)}`;
        if (!(typeof lid0 === 'string' && lid0.startsWith(L + ':'))) {
          v.E(w, `lexeme id must start with “${L}:”`);
          continue;
        }
        const lid = lid0;
        if (lex.has(lid)) v.E(w, 'lexeme id used twice');
        lex.set(lid, { ...x, _node: nid });
        for (const s of iter(get(x, 'senses'))) meant.add(s);
        needStr(v, w, x, 'lemma');
        if (!sIn(UD_POS, get(x, 'pos'))) v.E(w, `unknown part of speech “${S(get(x, 'pos'))}”`);
        let senses = get(x, 'senses');
        if (!Array.isArray(senses)) {
          v.E(w, '“senses” must be a list (empty for a word with no shared concept)');
          senses = [];
        }
        arr(senses).forEach((s, si) => {
          const sk = S(s);
          const ow = owner.get(sk);
          if (!concepts.has(sk) || typeof s !== 'string') v.E(w, `unknown concept “${sk}”`);
          else if (
            si === 0 &&
            ow !== nid &&
            truthy(get(x, 'role')) &&
            ow !== undefined &&
            order.includes(ow) &&
            order.indexOf(ow) > order.indexOf(nid)
          ) {
            laterCov.add(s); // a grammar word met early (לְ) whose concept is taught later
            return;
          } else if (si === 0 && pending.has(sk) && truthy(get(x, 'role'))) return;
          // a grammar word met here whose meaning is not taught as a concept yet (D15; its role says why it is here)
          else if (si === 0 && ow !== nid) v.E(w, `concept “${sk}” belongs to node ${ow ?? 'None'} in ${L}, not ${nid}`);
          if (si === 0) covered.add(s);
          else laterCov.add(s);
        });
        if (!arr(senses).length) needStr(v, w, x, 'role');
        if (!isObj(get(x, 'ref'))) v.E(w, '“ref” is required (how the word was checked)');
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
        checkProfile(
          v,
          w,
          L,
          lj,
          x,
          (hasKey(course, 'profiles') ? get(course, 'profiles') : 'required') === 'required',
          new Set([...pending, ...inDraft]),
          W0,
        );
        if (hasKey(lj, 'wordFeatures')) {
          if (!decls.has(S(pos)))
            v.E(w, `no wordFeatures for ${S(pos)} in ${L}: declare the parameters of this part of speech (an empty list if it has none)`);
          checkFeatures(v, w, x, decls);
        }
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
      for (const a of dicts(get(d, 'absent'))) {
        const cid = get(a, 'concept'),
          w = `${where} · absent ${S(cid)}`;
        if (owner.get(S(cid)) !== nid) v.E(w, `concept “${S(cid)}” is not in node ${nid}`);
        if (covered.has(cid)) v.E(w, 'the concept has a word and is also marked absent');
        needStr(v, w, a, 'reason');
        covered.add(cid);
      }
      pendingCov.push([where, nid, covered]);
    }
    for (const [where, nid, covered] of pendingCov)
      for (const cid of iter(get(nodes.get(nid), 'concepts')))
        if (!covered.has(cid) && !laterCov.has(cid))
          ((batch && batch.has(nid)) || (!batch && !draft.has(nid)) ? v.E.bind(v) : v.W.bind(v))(
            where,
            `concept “${S(cid)}” has no word and is not marked absent`,
          );
    // D14: one concept, several words → each says what separates it, on one axis
    const wordsOf = new Map<string, string[]>();
    for (const [lid, x] of lex) for (const c of iter(get(x, 'senses'))) wordsOf.set(S(c), [...(wordsOf.get(S(c)) ?? []), lid]);
    for (const [cid, ids] of wordsOf) {
      if (ids.length < 2) continue;
      const got = new Map(ids.map(lid => [lid, dicts(get(lex.get(lid), 'contrasts')).find(ct => get(ct, 'concept') === cid)]));
      const miss = ids.filter(lid => !truthy(got.get(lid)));
      if (miss.length) {
        v.E(
          `${lw} · concept ${cid}`,
          `${ids.length} words (${ids.join(', ')}): each says what separates it (contrasts) — missing in ${miss.join(', ')} (D14, §4.5.2)`,
        );
        continue;
      }
      const axes = new Set([...got.values()].map(ct => get(ct, 'axis')));
      if (axes.size > 1)
        v.E(`${lw} · concept ${cid}`, `the words of one concept are contrasted on ONE axis, not ${pyRepr(sorted([...axes].map(S)))}`);
      const vals = [...got.values()].map(ct => JSON.stringify(get(ct, 'value') ?? null));
      if (new Set(vals).size < vals.length) v.E(`${lw} · concept ${cid}`, 'two words have the same contrast value');
    }

    // grammar realizations
    for (const nid of mylessons)
      for (const fid0 of lessonFunctions(nodes.get(nid) ?? {}, L, typ)) {
        const fid = S(fid0);
        if (functions.has(fid) && !v.has(`${lw}/grammar/${fid}.json`))
          (strict && (!draft.has(nid) || inBatch(nid)) ? v.E.bind(v) : v.W.bind(v))(
            `${lw}/grammar/${fid}.json`,
            `lesson ${nid} needs this realization`,
          );
      }
    for (const fid of functions.keys()) {
      const where = `${lw}/grammar/${fid}.json`;
      if (!v.has(where)) continue;
      const g = v.load(where);
      if (!truthy(g)) continue;
      const overview = get(functions.get(fid), 'category') === 'overview';
      if (get(g, 'function') !== fid) v.E(where, `function must be “${fid}”`);
      // D16 / D18 / D19: comparisons with other languages live in notes — one for every supported native but the page's own
      // language, and one per type (+ branch:Semitic); the general text names no outside language
      checkNotes(v, where, get(g, 'notes'), W0.profiles, W0.families, W0.branches);
      arr(get(g, 'blocks')).forEach((b, bi) => {
        if (isObj(b)) checkNotes(v, `${where} · block ${bi + 1}`, get(b, 'notes'), W0.profiles, W0.families, W0.branches);
      });
      const have = new Set(
        dicts(get(g, 'notes'))
          .filter(n => typeof get(n, 'text') === 'string' && S(get(n, 'text')).trim())
          .map(n => get(n, 'for')),
      );
      const miss = D19_REQUIRED(L).filter(c => !have.has(c));
      if (miss.length)
        D19(where, `contrast notes missing (D19: every supported native but ${L}, every type and branch:Semitic): ${miss.join(', ')}`);
      if (W_NAMES.length) {
        const txt = textsOf(g).join(' ');
        const namedL = sorted(new Set(W_NAMES.filter(nm => wordRe(nm).test(txt))));
        if (namedL.length)
          v.E(where, `names other languages in its general text (${namedL.join(', ')}): comparisons go into notes (D16, D18)`);
      }
      const tagSets: [string, unknown][] = [[where, Array.isArray(get(g, 'typology')) ? get(g, 'typology') : null]];
      arr(get(g, 'blocks')).forEach((b, bi) => {
        if (isObj(b)) tagSets.push([`${where} · block ${bi + 1}`, get(b, 'typology')]);
      });
      for (const [tagWhere, tags] of tagSets)
        for (const tg of iter(tags)) {
          const fe = get(tg, 'feature'),
            va = get(tg, 'value');
          const fv = typeof fe === 'string' ? W0.feats?.get(fe) : undefined;
          const pv = get(get(W0.profiles.get(L), 'values'), S(fe));
          if (W0.feats?.size && !fv) v.E(tagWhere, `typology: unknown feature “${S(fe)}”`);
          else if (W0.feats?.size && fv && !fv.has(va)) v.E(tagWhere, `typology: “${S(va)}” is not a value of ${S(fe)}`);
          else if (W0.profiles.has(L) && pv !== va && pv !== 'unknown')
            v.E(tagWhere, `typology: ${S(fe)} = “${S(va)}”, but the profile of ${L} says “${S(pv)}”`);
        }
      if (!sIn(STATUS, get(g, 'status'))) v.E(where, `status must be one of ${sortedList(STATUS)}`);
      needStr(v, where, g, 'summary');
      for (const gen of dicts(get(g, 'generators'))) {
        if (!sIn(GENERATORS, get(gen, 'type'))) v.E(where, `unknown exercise type “${S(get(gen, 'type'))}”`);
        if (get(gen, 'type') === 'inflect' && !truthy(get(gen, 'pos'))) v.E(where, 'inflect needs pos');
        for (const fr of iter(get(get(gen, 'bank'), 'frames')))
          if (!frames.has(S(fr))) v.E(where, `generator bank: unknown frame “${S(fr)}”`);
        for (const f of iter(get(get(gen, 'bank'), 'functions')))
          if (!functions.has(S(f))) v.E(where, `generator bank: unknown function “${S(f)}”`);
        if (get(gen, 'type') === 'quiz' && !truthy(get(g, 'quiz'))) v.E(where, 'quiz: the questions (quiz) are missing');
      }
      dicts(get(g, 'quiz')).forEach((q, i) => {
        const qw = `${where} · quiz ${i + 1}`;
        needStr(v, qw, q, 'q');
        needStr(v, qw, q, 'why');
        const opts = get(q, 'options');
        if (!(Array.isArray(opts) && opts.length >= 2 && opts.every(x => typeof x === 'string' && x.trim())))
          v.E(qw, 'options: at least 2 non-empty strings');
        else if (new Set(opts).size !== opts.length) v.E(qw, 'two options are the same');
        else if (!opts.includes(get(q, 'answer'))) v.E(qw, 'answer must be one of the options (the text)');
      });
      if (overview) {
        const tp = truthy(get(g, 'typology')) ? get(g, 'typology') : {};
        if (get(tp, 'type') !== typ) v.E(where, `typology.type must be the language’s type “${S(typ)}”`);
        needStr(v, where + ' · typology', tp, 'why');
        if (arr(get(g, 'facts')).length < 3) v.E(where, 'facts: at least 3 (family, script and direction, speakers…)');
        for (const f of dicts(get(g, 'facts'))) for (const k of ['label', 'value']) needStr(v, where + ' · facts', f, k);
        if (arr(get(g, 'peculiarities')).length < 3) v.E(where, 'peculiarities: at least 3 that matter from the beginning (D11)');
        for (const f of dicts(get(g, 'peculiarities'))) for (const k of ['title', 'text']) needStr(v, where + ' · peculiarities', f, k);
        if (truthy(get(g, 'forYou'))) v.E(where, 'forYou is replaced by notes (D18): one note per language, {for, rel, text}');
        if (arr(get(g, 'quiz')).length < 3) v.E(where, 'quiz: at least 3 questions');
      }
      for (const c of iter(get(g, 'paradigmCells'))) for (const e of cellErrors(S(c), extra)) v.E(where, `${S(c)}: ${e}`);
      if (get(g, 'status') !== 'absent' && !overview) {
        const ev = truthy(get(g, 'evidence')) ? get(g, 'evidence') : {};
        for (const l of iter(get(ev, 'lemmas'))) if (!lex.has(S(l))) v.E(where, `evidence lemma “${S(l)}” is not in the lexicon`);
        if (!truthy(get(get(g, 'procedure'), 'askYourself')))
          v.E(where, 'procedure.askYourself (the “ask yourself” checklist) is required');
      }
    }

    // sentence bank
    const realized = new Set<unknown>(),
      sids = new Map<unknown, Obj>(),
      sentLex = new Map<unknown, Set<string>>(),
      exempt = new Set<string>();
    const grams = new Map<string, Obj>();
    for (const fid of functions.keys()) {
      const g = v.load(`${lw}/grammar/${fid}.json`, false);
      grams.set(fid, isObj(g) ? g : {});
    }
    type Used = [string, string | null];
    const checkToken = (k: Obj, w: string, first: boolean, after?: Obj): Used[] => {
      const l = S(get(k, 'l'));
      const x = lex.get(l);
      if (!x) {
        v.E(w, `unknown lexeme “${l}”`);
        return [];
      }
      const forms = isObj(get(x, 'forms')) ? (get(x, 'forms') as Obj) : {};
      const f = get(k, 'f');
      let want: string;
      if (truthy(f)) {
        const cm = new Map(Object.keys(forms).map(c => [canon(c), c]));
        const c = cm.get(canon(S(f)));
        if (c === undefined) {
          v.E(w, `“${l}” has no cell ${S(f)}`);
          return [[l, S(f)]];
        }
        want = S(forms[c]);
      } else {
        if (truthy(forms)) {
          v.E(w, `“${l}” is inflected: the cell (f) is required`);
          return [[l, null]];
        }
        want = S(get(x, 'lemma'));
      }
      const fu: string | null = truthy(f) ? S(f) : null;
      const got = get(k, 't');
      const gs = typeof got === 'string' ? got : null;
      if (!truthy(f) && iter(get(x, 'alts')).includes(got)) return [[l, fu]]; // another spelling of an invariant word (וּ for וְ)
      // an attached prefix takes the vowel the next word asks for (וָ before a number, P4)
      if (truthy(get(x, 'prefix')) && !truthy(f) && gs && stripMarks(L, gs) === stripMarks(L, want)) return [[l, fu]];
      // لِلْـ: after لِ the alif of the article is not written (لِلْبَيْتِ = لِ + الْبَيْتِ, P4)
      if (
        L === 'ar' &&
        after &&
        truthy(get(after, 'prefix')) &&
        stripMarks(L, S(get(after, 'lemma') ?? '')) === 'ل' &&
        want.startsWith('ال') &&
        gs === chars(want).slice(1).join('')
      )
        return [[l, fu]];
      // hamzat al-waṣl: inside a sentence the alif loses its vowel (ٱبْنُ / ابْنُ), at the start it is said with it (اِبْنُ)
      const wc = chars(want);
      if (
        L === 'ar' &&
        !first &&
        got !== want &&
        wc.length > 2 &&
        wc[0] === 'ا' &&
        ['\u0650', '\u064f', '\u064e'].includes(wc[1] ?? '') &&
        (gs === '\u0671' + wc.slice(2).join('') || gs === 'ا' + wc.slice(2).join(''))
      )
        return [[l, fu]];
      if (got !== want && !(first && truthy(get(lj, 'capitalizeFirst')) && got === capFirst(want)))
        v.E(w, `“${S(got)}” is not the ${truthy(f) ? S(f) : 'lemma'} form of ${l} (“${want}”)`);
      return [[l, fu]];
    };
    for (const fn of v.files(`${lw}/bank`)) {
      const where = `${lw}/bank/${fn}`,
        d = v.load(where);
      for (const x of dicts(get(truthy(d) ? d : {}, 'fieldExemptions'))) {
        // D20: a field that cannot show a node says why
        if (!(truthy(get(x, 'reason')) ? S(get(x, 'reason')) : '').trim())
          v.E(where, `fieldExemptions ${S(get(x, 'field'))} / ${S(get(x, 'function'))}: say why`);
        exempt.add(JSON.stringify([get(x, 'field') ?? null, get(x, 'function') ?? null]));
      }
      for (const s of dicts(get(truthy(d) ? d : {}, 'sentences'))) {
        const sid = get(s, 'id'),
          w = `${where} · ${S(sid)}`;
        if (!(typeof sid === 'string' && sid.startsWith(L + '.'))) v.E(w, `sentence id must start with “${L}.”`);
        if (sids.has(sid)) v.E(w, 'sentence id used twice');
        sids.set(sid, s);
        if (!frames.has(S(get(s, 'frame'))) || typeof get(s, 'frame') !== 'string') v.E(w, `unknown frame “${S(get(s, 'frame'))}”`);
        else if (!truthy(get(s, 'variantOf'))) realized.add(get(s, 'frame'));
        needStr(v, w, s, 'gloss');
        const toks = dicts(get(s, 'tokens'));
        if (!truthy(get(s, 'tokens'))) {
          v.E(w, 'tokens are required');
          continue;
        }
        const used: Used[] = [];
        let first = true;
        toks.forEach((k, i) => {
          const tw = `${w} · token ${i + 1} “${S(get(k, 't'))}”`;
          if (truthy(get(k, 'p'))) {
            const kt = get(k, 't');
            if (truthy(kt) && '.?!。？！؟'.includes(chars(S(kt)).at(-1) ?? 'x')) first = true; // a new sentence inside the text (an exchange): it may start with a capital
            return;
          }
          if (truthy(get(k, 'name'))) {
            // a proper name (Anna, דָּוִד): no lexeme, never taught, never required
            if (truthy(get(k, 'l')) || truthy(get(k, 'f'))) v.E(tw, 'a name has no lexeme (l) and no cell (f)');
            first = false;
            return;
          }
          if (truthy(get(k, 'parts'))) {
            const parts = dicts(get(k, 'parts'));
            if (parts.map(p => (hasKey(p, 't') ? S(get(p, 't')) : '')).join('') !== get(k, 't'))
              v.E(tw, 'the parts do not spell the token');
            parts.forEach((p, j) => {
              if (!truthy(get(p, 'name')))
                used.push(...checkToken(p, `${tw} · part ${j + 1}`, first && j === 0, j ? lex.get(S(get(parts[j - 1], 'l'))) : undefined));
            });
          } else used.push(...checkToken(k, tw, first));
          first = false;
        });
        sentLex.set(sid, new Set(used.map(([l]) => l)));
        const joined = joinTokens(toks, get(lj, 'tokenJoin'));
        if (joined !== get(s, 'text')) v.E(w, `text “${S(get(s, 'text'))}” ≠ the tokens joined “${joined}”`);
        for (const fid0 of iter(get(s, 'functions'))) {
          const fid = S(fid0);
          if (!functions.has(fid)) {
            v.E(w, `unknown function “${fid}”`);
            continue;
          }
          const g = grams.get(fid) ?? {};
          if (get(g, 'status') === 'absent') {
            v.E(w, `${fid} is absent in ${L}; a sentence cannot show it`);
            continue;
          }
          const ev = truthy(get(g, 'evidence')) ? get(g, 'evidence') : {};
          if (!(truthy(get(ev, 'tags')) || truthy(get(ev, 'lemmas')) || truthy(get(ev, 'punct')))) {
            v.E(w, `${fid} has no evidence in its realization (tags, lemmas or punct): a sentence cannot show it`);
            continue;
          }
          const tg = arr(get(ev, 'tags'));
          // [["CMPR"], ["SPRL"]] = either
          const tagsets: unknown[][] = tg.length && Array.isArray(tg[0]) ? tg.map(x => iter(x)) : tg.length ? [[...tg]] : [];
          let ok =
            used.some(([l]) => iter(get(ev, 'lemmas')).includes(l)) ||
            used.some(([, f]) => f !== null && tagsets.some(ts => ts.length > 0 && ts.every(tt => cellParts(S(f)).includes(S(tt))))) ||
            toks.some(k => truthy(get(k, 'p')) && iter(get(ev, 'punct')).includes(get(k, 't'))); // e.g. a question mark
          if (ok && used.some(([l]) => iter(get(ev, 'exclude')).includes(l))) ok = false; // e.g. a wh-word: not a yes/no question
          if (!ok) v.E(w, `listed as ${fid}, but no word shows it (evidence ${pyRepr(ev)})`);
        }
      }
    }
    for (const [sid, s] of sids) {
      const vo = get(s, 'variantOf');
      if (truthy(vo)) {
        const orig = sids.get(vo);
        if (!orig) v.E(`${lw}/bank · ${S(sid)}`, `variantOf “${S(vo)}” does not exist`);
        else if (get(orig, 'frame') !== get(s, 'frame')) v.E(`${lw}/bank · ${S(sid)}`, 'a variant must have the frame of its original');
        if (!truthy(get(s, 'variant'))) v.E(`${lw}/bank · ${S(sid)}`, 'a variant must say what changed (variant)');
      }
    }
    for (const [fid, f] of frames) {
      const fl = get(f, 'lessons');
      const frDraft = truthy(fl) && iter(fl).every(x => draft.has(x) && !inBatch(x)); // a frame of lessons still being written
      if (!realized.has(fid) && !iter(get(f, 'absent')).includes(L))
        (strict && !frDraft ? v.E.bind(v) : v.W.bind(v))(`${lw}/bank`, `frame “${fid}” has no sentence in ${L}`);
    }
    // D20: every field brings ≥ 2 sentences (with its own words) for every non-vocabulary node taught before it
    const order_ = order.filter(nid => app.has(nid));
    const fields_ = new Map<string, string[]>();
    for (const nid of order_)
      if (get(nodes.get(nid), 'kind') === 'field') {
        const fk = S(get(nodes.get(nid), 'field'));
        fields_.set(fk, [...(fields_.get(fk) ?? []), nid]);
      }
    for (const [fld, fnodes] of fields_) {
      if (!fnodes.every(x => v.has(`${lw}/lexicon/${x}.json`))) continue; // not written yet in L
      const firstIdx = order_.indexOf(fnodes[0] ?? '');
      const words = new Set([...lex].filter(([, x]) => fnodes.includes(x._node)).map(([lid]) => lid));
      const before: string[] = [];
      for (const nid of order_.slice(0, firstIdx))
        if (get(nodes.get(nid), 'kind') === 'lesson')
          for (const fid0 of lessonFunctions(nodes.get(nid) ?? {}, L, typ)) {
            const fid = S(fid0);
            const g = grams.get(fid) ?? {};
            if (
              functions.has(fid) &&
              get(functions.get(fid), 'category') !== 'overview' &&
              get(g, 'status') !== 'absent' &&
              !before.includes(fid)
            )
              before.push(fid);
          }
      for (const fid of before) {
        const n_ = [...sids].filter(
          ([sid, s]) => iter(get(s, 'functions')).includes(fid) && [...(sentLex.get(sid) ?? [])].some(l => words.has(l)),
        ).length;
        if (n_ < 2 && !exempt.has(JSON.stringify([fld, fid])))
          (strict ? v.E.bind(v) : v.W.bind(v))(
            `${lw}/bank`,
            `field ${fld}: ${n_} sentence(s) for ${fid} with the field’s words — every field brings ≥ 2 for every node before it, or says why in fieldExemptions (D20)`,
          );
      }
    }
    // P5: generators, their parameters and pools
    checkGenerators(v, lw, lex, sids, new Map([...grams].filter(([, g]) => truthy(g))), extra, strict);
  }
  if (!only && strict)
    for (const cid of sorted([...pending].filter(c => !meant.has(c))))
      v.E(`concept ${cid}`, 'is pending, but no word of the course has this meaning: remove it');
  const langDir = join(root, 'lang');
  for (const x of t.isDir(langDir) ? t.list(langDir) : []) if (!langs.includes(x)) v.W(`lang/${x}`, 'not a course language (ignored)');
  return { errors: v.errors, warnings: v.warns, lenient, loaded: true };
}

/** Every human-readable string of a grammar realization outside the comparison notes (and the overview's facts). */
export function textsOf(g: unknown): string[] {
  const skip = new Set(['facts', 'notes', 'seeAlso', 'quiz', 'evidence', 'generators', 'paradigmCells', 'typology', 'function', 'status']);
  const out: string[] = [];
  const walk = (x: unknown, k: string | null = null): void => {
    if (k !== null && skip.has(k)) return;
    if (typeof x === 'string') out.push(x);
    else if (Array.isArray(x)) for (const y of x) walk(y);
    else if (isObj(x)) for (const [kk, val] of Object.entries(x)) walk(val, kk);
  };
  walk(g);
  return out;
}
