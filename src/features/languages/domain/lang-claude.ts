/**
 * P8 — Through Claude (engine/langcore.js §P8, lines ~3813–4731; docs/LANGUAGES.md §7.4, §10): account courses made through
 * Claude, their task queue, the check of every answer and of a language package, the additive merges, and the tasks as text.
 * The same code runs in the app and in the connector: a task, the check of its answer and the way the answer changes the
 * course are identical everywhere. Pure: no DOM, no storage; the clock and the random source come from setLangClock (the
 * composition roots give the device's).
 *
 * Built on the validator of a course folder (validate*.ts, package-plan.ts — tools/validate_lang.py and lang_course.py run
 * them): the tables of the rules (validate-rules.ts), the checks of a word's forms, contrasts, gender and Chinese fields
 * (validate-lexeme.ts), the parallel order (validate-order.ts) and the playbook's batches (package-plan.ts) are the
 * validator's own; this module keeps what only answers and packages need (ownership of a node's concepts, the facade, the
 * tokens of new sentences against the lexicon, the core of a new course, the package's world).
 *
 * P8 speaks to Claude and to course authors (tasks, checks, the guide): English. The learner-facing words of this part (a
 * new course's errors, the log lines) use lcU and the catalog.
 */
import { textOf } from '../../../kernel/text.ts';
import { canon, capFirst, cellParts, joinTokens } from './lang-basics.ts';
import { applies, course, lessonFunctions, trimPhenomenon, TYPES } from './lang-course.ts';
import { known } from './lang-learner.ts';
import { selectSentences } from './lang-sentences.ts';
import { lcU } from './lang-text.ts';
import type { Course, CourseData, Learner } from './lang-types.ts';
import { UD_POS } from './langlib.ts';
import { planOf, type PlanBatch } from './package-plan.ts';
import { Issues } from './py.ts';
import { checkForms, checkWordShape } from './validate-lexeme.ts';
import { lessonFunctions as lessonFns, orderConflicts, pathsOf, type Path, topoOrder, TYPOLOGIES } from './validate-order.ts';
import { CONTENT_POS } from './validate-profile.ts';
import { D19_GROUPS, D19_NATIVES, EXERCISE_TYPES, FUNCTION_CATEGORIES, PHEN_AREAS, REALIZATION_STATUS } from './validate-rules.ts';

/* ---------- the shapes (JSON written by Claude and stored by the app: every field may be missing or wrong) ---------- */
type Rec = Record<string, unknown>;
const isObj = (x: unknown): x is Rec => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const T = textOf;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
const recs = (v: unknown): Rec[] => list(v).filter(isObj);
/** A value the types call present that the JSON may still lack (the checks keep the old runtime's guards). */
const opt = <X>(x: X): X | undefined => x;
const clone = <X>(o: X): X => JSON.parse(JSON.stringify(o)) as X;

/** A node of the course's DAG as the texts show it. */
export interface PNode extends Rec {
  id: string;
  kind: string;
  title: string;
  stage?: string;
  field?: string;
  tier?: number;
  path?: string;
  langs?: string[];
  prereqs?: string[];
  concepts?: string[];
  functions?: string[] | Record<string, string[]>;
}
export interface PFunction extends Rec {
  id: string;
  title?: string;
  category?: string;
}
export interface PLang extends Rec {
  language?: Rec | null;
  lexicon: Record<string, { lexemes: Rec[]; absent?: Rec[] } & Rec>;
  grammar: Record<string, Rec>;
  bank: Rec[];
}
export interface PCourse extends Rec {
  id: string;
  title: string;
  explainLang: string;
  languages: string[];
  knownLanguages?: string[];
  draft?: string[];
  defaults?: { depth?: Record<string, number> } & Rec;
  added?: Rec;
  flags?: Rec;
  profiles?: string;
}
/** A course's content (noema.langdata/v1 of an account course, or the data of a built library course). */
export interface LangCourseData extends Rec {
  rev?: number;
  course: PCourse;
  typology?: unknown;
  fields?: Rec[];
  nodes?: PNode[];
  functions?: PFunction[];
  frames?: Rec[];
  compare?: Record<string, unknown>;
  langs: Record<string, PLang>;
  world?: (Rec & { features?: Rec[]; languages?: Rec[]; phenomena?: Rec }) | null;
}
export interface LangTask extends Rec {
  id: string;
  kind: string;
  status: string;
  queuedAt?: string;
  lang?: string;
  node?: string;
  fn?: string;
  n?: number;
  R?: string[];
  P?: string[];
  have?: number;
  claimedAt?: string;
  doneAt?: string;
  night?: boolean;
  seq?: number;
}
export interface LangLogLine extends Rec {
  t: number;
  m: string;
  k?: string;
  p?: Rec;
}
/** The record of a course written through Claude (synced key a:langcourse:<id>): its queue and its log. */
export interface LangRecord extends Rec {
  id: string;
  title: string;
  languages: string[];
  rev: number;
  updated: string;
  tasks?: LangTask[];
  log?: LangLogLine[];
}
export interface LangPatch extends Rec {
  format: string;
  course: string;
  rev: number;
  langs: Record<string, { bank: Rec[] }>;
}

/* ---------- the clock and the random source (a port: the composition roots give the device's) ---------- */
export interface LangClock {
  now(): number;
  random(): number;
}
let clock: LangClock = {
  now: () => {
    throw new Error('lang-claude: no clock (setLangClock)');
  },
  random: () => {
    throw new Error('lang-claude: no random source (setLangClock)');
  },
};
export function setLangClock(c: LangClock): void {
  clock = c;
}

const FORMAT = 'noema.langjobs/v1',
  DATA = 'noema.langdata/v1',
  PATCH = 'noema.langpatch/v1';
const IN = 'a:langin:',
  CLAIM = 'a:langclaim:',
  LEASE = 4 * 3600e3,
  KEEP = 400;
const KIND = { core: 'lang.core', node: 'lang.node', function: 'lang.function', compare: 'lang.compare', refill: 'lang.refill' };
// D19 (docs/language-packs.md): every grammar page has a contrast note for each supported native (the UI locales'
// languages) but its own language + the five type notes. strict: true since 2026-10-11 (the library course passes the
// D19 rules; tools/validate_lang.py makes them errors too); strict = false (lenient) asks for at least D19.minNatives.
// The lists are the validator's (validate-rules.ts); the object is the app's switch (LANGJOBS.D19.strict).
const D19 = { natives: D19_NATIVES.slice(), groups: D19_GROUPS.slice(), minNatives: 5, strict: true };
const d19Required = (code: string): string[] => [...D19.natives.filter(c => c !== code), ...D19.groups];
// D18: the reference set (library/languages/_typology/reference.json) with the type of each language — source material since D19
const REF = {
  ...{ el: 'fusional', ru: 'fusional', es: 'fusional', en: 'fusional', fr: 'fusional', de: 'fusional', hi: 'fusional' },
  ...{ fa: 'fusional', mr: 'fusional', ar: 'fusional', he: 'fusional' },
  ...{ tr: 'agglutinating', ja: 'agglutinating', ko: 'agglutinating', fi: 'agglutinating', hu: 'agglutinating', sw: 'agglutinating' },
  ...{ lg: 'agglutinating', zh: 'isolating', vi: 'isolating', iu: 'polysynthetic' },
};
const iso = (now?: number | null): string => new Date(now ?? clock.now()).toISOString();
const NAMES: Readonly<Record<string, string>> = {
  ...{ ar: 'Arabic', he: 'Hebrew', zh: 'Chinese', de: 'German', en: 'English', el: 'Greek', ru: 'Russian', tr: 'Turkish' },
  ...{ es: 'Spanish', fr: 'French', it: 'Italian', pt: 'Portuguese', ja: 'Japanese', ko: 'Korean', hi: 'Hindi', fa: 'Persian' },
  ...{ fi: 'Finnish', hu: 'Hungarian', sw: 'Swahili', vi: 'Vietnamese', nl: 'Dutch', pl: 'Polish' },
};
const nameOf = (c: unknown): string => NAMES[T(c)] || T(c);

/* ---------- the account course: its record (synced key a:langcourse:<id>) and its content (device + cloud storage) ---------- */
const slug = (s: unknown): string =>
  T(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
export function newCourseId(title: unknown, rnd: () => number = () => clock.random()): string {
  let r = '';
  for (let i = 0; i < 4; i++) r += 'abcdefghijkmnpqrstuvwxyz'[Math.floor(rnd() * 24)] ?? '';
  return `u-${slug(title) || 'course'}-${r}`;
}
export interface NewCourseOptions {
  title?: unknown;
  languages?: unknown[];
  explainLang?: string;
  depth?: Record<string, unknown>;
  knownLanguages?: unknown[];
  provider?: string;
  id?: string | null;
  now?: number;
  library?: (Rec | null | undefined)[];
}
/** A new course made through Claude → {record, data}. library: built library courses (their language.json and typology are reused). */
export function newCourse({
  title,
  languages,
  explainLang = 'en',
  depth = {},
  knownLanguages = [],
  provider = 'claudeapp',
  id = null,
  now = clock.now(),
  library = [],
}: NewCourseOptions = {}): { record: LangRecord; data: LangCourseData } {
  const langs = [...new Set((languages || []).map(x => T(x).trim().toLowerCase()).filter(x => /^[a-z]{2,3}$/.test(x)))];
  if (!str(title)) throw new Error(lcU('lc.ui.course.needsTitle')); // shown to the learner (engine/lang/95_claude.js)
  if (!langs.length) throw new Error(lcU('lc.ui.course.needsLanguage'));
  const cid = id || newCourseId(title);
  const dep = Object.fromEntries(langs.map(c => [c, [1, 2, 3].includes(Number(depth[c])) ? Number(depth[c]) : 3]));
  const knownL = [...new Set((opt(knownLanguages) || []).map(x => T(x).trim().toLowerCase()).filter(Boolean))];
  const libLang = (c: string): Rec | null => {
    for (const d of opt(library) || []) {
      const lj = (d?.langs as Record<string, Rec | undefined> | undefined)?.[c]?.language;
      if (lj) return clone(lj as Rec);
    }
    return null;
  };
  const data: LangCourseData = {
    format: DATA,
    rev: 1,
    course: {
      format: 'noema.langcourse/v1',
      id: cid,
      title: title.trim(),
      explainLang,
      languages: langs,
      defaults: { depth: dep, batch: 12, dailyMinutes: 30 },
      knownLanguages: knownL,
      account: true,
      draft: [],
    },
    typology: clone((opt(library) || []).find(d => d?.typology)?.typology || null),
    fields: [],
    nodes: [],
    functions: [],
    frames: [],
    compare: {},
    langs: Object.fromEntries(langs.map(c => [c, { language: libLang(c), lexicon: {}, grammar: {}, bank: [] }])),
  };
  const record: LangRecord = {
    format: FORMAT,
    id: cid,
    origin: 'account',
    title: data.course.title,
    languages: langs,
    explainLang,
    depth: dep,
    knownLanguages: knownL,
    provider,
    created: iso(now),
    updated: iso(now),
    rev: 1,
    tasks: [],
    log: [],
  };
  queueTask(record, KIND.core, {}, { now });
  return { record, data };
}
/** The record of a library course: only its refill queue lives in the account (the learner's private patch). */
export const libraryRecord = (C: Course, now: number = clock.now()): LangRecord => ({
  format: FORMAT,
  id: C.id,
  origin: 'library',
  title: T(C.data.course.title),
  languages: C.languages.slice(),
  explainLang: C.masterLang || C.explainLang,
  depth: {},
  knownLanguages: C.data.course.knownLanguages || [],
  provider: 'claudeapp',
  created: iso(now),
  updated: iso(now),
  rev: 0,
  tasks: [],
  log: [],
});
export const emptyPatch = (cid: string): LangPatch => ({ format: PATCH, course: cid, rev: 0, langs: {} });
/** A library course with the learner's patch laid over it (refill sentences, §7.4). Mutates and returns data. */
export function applyPatch(data: LangCourseData, patch: LangPatch | null | undefined): LangCourseData {
  for (const [code, P] of Object.entries(patch?.langs || {})) {
    const L = (data.langs as Record<string, PLang | undefined> | undefined)?.[code];
    if (!L) continue;
    const have = new Set((opt(L.bank) || []).map(s => s.id));
    for (const s of opt(P.bank) || [])
      if (!have.has(s.id)) {
        L.bank.push(s);
        have.add(s.id);
      }
  }
  return data;
}

/* ---------- §10.2 — a language package (noema.langpack/v1): ONE language for ONE course, made by lang_course.py package ---------- */
const PACK = 'noema.langpack/v1';
export const packKey = (cid: string, code: string): string => `a:langpack:${cid}:${code}`;
export const packPath = (cid: string, code: string): string => `langs/${cid}.lang-${code}.json`;
/** Add the language of a package to a loaded course (built course.pack.js data or an account course's content). The object
    given is not changed: a new top-level object comes back (the library pack stays as the website sent it). */
export function applyPackage(data: LangCourseData, pkg: Rec | null | undefined): LangCourseData {
  const code = pkg?.code;
  if (!(data as Partial<LangCourseData> | null | undefined)?.course || !code || !isObj(pkg.language)) return data;
  const cd = T(code);
  const c = data.course;
  if ((opt(c.languages) || []).includes(cd) && !(c.added || {})[cd]) return data; // a language of the course itself: never replaced
  const out: LangCourseData = { ...data };
  const defaults = c.defaults || {},
    depth = defaults.depth || {};
  out.course = {
    ...c,
    languages: [...(opt(c.languages) || []).filter(x => x !== cd), cd],
    defaults: { ...defaults, depth: { ...depth, [cd]: depth[cd] || 3 } },
    added: { ...(c.added || {}), [cd]: { name: pkg.name || nameOf(cd), built: pkg.built || null } },
    ...(pkg.flag ? { flags: { ...(c.flags || {}), [cd]: pkg.flag } } : {}),
  };
  out.langs = {
    ...(opt(data.langs) || {}),
    [cd]: {
      language: clone(pkg.language),
      lexicon: clone((pkg.lexicon || {}) as PLang['lexicon']),
      grammar: clone((pkg.grammar || {}) as PLang['grammar']),
      bank: clone((pkg.bank || []) as Rec[]),
      script: pkg.script ? clone(pkg.script) : null,
      chars: pkg.chars ? clone(pkg.chars) : null,
    },
  };
  if (data.world) {
    const phen = (pkg.phenomena || {}) as { phenomena?: Parameters<typeof trimPhenomenon>[0][] };
    out.world = { ...data.world, phenomena: { ...(data.world.phenomena || {}), [cd]: (phen.phenomena || []).map(trimPhenomenon) } };
    if (isObj(pkg.typology) && !(data.world.languages || []).some(l => l.code === cd))
      out.world.languages = [...(data.world.languages || []), clone(pkg.typology)];
  }
  for (const [L, fns] of Object.entries((pkg.seeAlso || {}) as Rec)) {
    // the other languages' pages point to the new one
    const src = opt(out.langs[L]);
    if (!src || L === cd || !isObj(fns)) continue;
    const G = { ...(opt(src.grammar) || {}) };
    let changed = false;
    for (const [fid, adds] of Object.entries(fns)) {
      const g = G[fid];
      if (!g || !Array.isArray(adds)) continue;
      const have = new Set(recs(g.seeAlso).map(x => T(x.lang) + '|' + T(x.fn))),
        more = (adds as unknown[]).filter(x => isObj(x) && !have.has(T(x.lang) + '|' + T(x.fn)));
      if (more.length) {
        G[fid] = { ...g, seeAlso: [...list(g.seeAlso), ...clone(more)] };
        changed = true;
      }
    }
    if (changed) out.langs[L] = { ...src, grammar: G };
  }
  return out;
}

/** The course id of a loaded course, or undefined. */
const courseIdOf = (d: unknown): unknown => (isObj(d) && isObj(d.course) ? d.course.id : undefined);
/** The grammar page of function fid in language L, or undefined. */
const pageOf = (data: LangCourseData, L: string, fid: string): Rec | undefined =>
  ((data.langs as Record<string, Partial<PLang> | undefined> | undefined)?.[L]?.grammar as Record<string, Rec | undefined> | undefined)?.[
    fid
  ];
const nodeApplies = (n: unknown, code: string, typ: unknown): boolean =>
  applies(n as Parameters<typeof applies>[0], code, typeof typ === 'string' ? typ : (typ as null | undefined));
const lessonFnsOf = (n: unknown, L: string | null, typ: unknown): string[] => lessonFns(isObj(n) ? n : {}, L, typ).map(T);

/** Is this package good for this course? The rules the app enforces for answers (checkLangAnswer), over the whole language.
    data: the course WITHOUT the learner's packages; peers: the library courses (D13). → [problems] (empty: accepted) */
export function checkPackage(
  data: LangCourseData,
  pkg: unknown,
  { peers = [], max = 400 }: { peers?: (LangCourseData | null | undefined)[]; max?: number } = {},
): string[] {
  const E: string[] = [];
  if (!isObj(pkg)) return ['the package must be ONE JSON object (noema.langpack/v1, made by lang_course.py package)'];
  if (pkg.format !== PACK) E.push(`format must be "${PACK}"`);
  const code = T(pkg.code || ''),
    cid = (data as Partial<LangCourseData> | null | undefined)?.course?.id;
  if (!/^[a-z]{2,3}$/.test(code)) return [...E, 'code: the ISO 639 code of the language (2–3 small letters)'];
  if (pkg.course !== cid) E.push(`course: the package was made for “${T(pkg.course)}”, not for this course “${T(cid)}”`);
  if ((opt(data.course.languages) || []).includes(code))
    E.push(`${code} is already a language of “${data.course.title}”: a package adds a NEW language`);
  if (!str(pkg.name)) E.push("name: the language's name (e.g. Persian)");
  const lj = pkg.language,
    w0 = `lang/${code}/language.json`;
  if (!isObj(lj)) return [...E, `${w0}: missing (language)`];
  if (lj.code !== code) E.push(`${w0}: code must be “${code}”`);
  if (!['ltr', 'rtl'].includes(T(lj.dir)) || typeof lj.dir !== 'string') E.push(`${w0}: dir must be "ltr" or "rtl"`);
  if (!['space', 'none'].includes(T(lj.tokenJoin)) || typeof lj.tokenJoin !== 'string')
    E.push(`${w0}: tokenJoin must be "space" or "none"`);
  if (typeof lj.typology !== 'string' || !TYPES.includes(lj.typology)) E.push(`${w0}: typology must be one of ${TYPES.join(', ')} (D10)`);
  if (!isObj(lj.paradigmCells)) E.push(`${w0}: paradigmCells is required (the cells every word of a part of speech fills)`);
  if (!isObj(lj.wordFeatures)) E.push(`${w0}: wordFeatures is required (D14, §4.5.1)`);
  if (!isObj(pkg.lexicon) || !Object.keys(pkg.lexicon).length)
    E.push("lexicon: the words of the course's nodes ({node id: {lexemes, absent}})");
  if (pkg.grammar != null && !isObj(pkg.grammar)) E.push('grammar: {function id: realization}');
  if (!Array.isArray(pkg.bank)) E.push('bank: the sentences (a list)');
  const checks = pkg.checks;
  if (!isObj(checks) || !isObj(checks.validator) || checks.validator.errors !== 0)
    E.push(
      'checks.validator: the package must come from “lang_course.py package”, which runs validate_lang.py --strict and refuses while it has errors',
    );
  if (pkg.facades != null) {
    // D19 (optional): locale facades of the language's texts — {locale: {address: {t, src}}}
    if (!isObj(pkg.facades)) E.push('facades: {locale: {address: {t, src}}} (D19, docs/language-packs.md §3)');
    else
      for (const [loc, es] of Object.entries(pkg.facades)) {
        if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(loc) || !isObj(es)) {
          E.push(`facades.${loc}: a locale → {address: {t, src}}`);
          continue;
        }
        const bad = Object.entries(es).find(
          ([a, e]) => !/^[a-z]{1,4}:[^/]+\/.+$/.test(a) || !isObj(e) || !str(e.t) || !/^[0-9a-f]{12}$/.test(T(e.src || '')),
        );
        if (bad)
          E.push(
            `facades.${loc}: “${bad[0]}” — every entry is {t, src} at an address of src/contracts/schemas/noema.langfacade.fields.json`,
          );
      }
  }
  if (E.length || !isObj(pkg.lexicon)) return E;
  const lexicon = pkg.lexicon;
  const grams = (pkg.grammar || {}) as Rec,
    draft = new Set(data.course.draft || []),
    typ = lj.typology;
  // the course as it would be with the language (its own lexicon; no sentences yet: the package's are checked as new)
  const d: LangCourseData = {
    ...data,
    course: { ...data.course, languages: [...data.course.languages, code] },
    langs: {
      ...(opt(data.langs) || {}),
      [code]: { language: lj, lexicon: lexicon as PLang['lexicon'], grammar: grams as PLang['grammar'], bank: [] },
    },
  };
  const nodes = new Map((data.nodes || []).map(n => [n.id, n])),
    fns = new Map((data.functions || []).map(f => [f.id, f]));
  for (const nid of Object.keys(lexicon)) {
    const node = nodes.get(nid);
    if (!node) {
      E.push(`lexicon/${nid}: the course has no node “${nid}” — a package fills the course's nodes, it never adds one (D13)`);
      continue;
    }
    if (!nodeApplies(node, code, typ)) {
      E.push(
        `lexicon/${nid}: node ${nid} does not apply to ${code} (path ${node.path || '—'}, langs ${(node.langs || []).join('/') || '—'})`,
      );
      continue;
    }
    const lx = lexicon[nid];
    if (!isObj(lx)) {
      E.push(`lexicon/${nid}: {lexemes, absent} expected`);
      continue;
    }
    checkLexemes(E, d, code, nid, lx, lj);
  }
  for (const n of data.nodes || []) {
    if (!nodeApplies(n, code, typ) || draft.has(n.id)) continue;
    if ((n.concepts || []).length && !lexicon[n.id])
      E.push(
        `lexicon: node ${n.id} (${n.title}) has no words in ${code} — every node of the course that applies to the language is written (only nodes in course.draft may wait)`,
      );
    if (n.kind === 'lesson' && (lexicon[n.id] || !(n.concepts || []).length))
      for (const f of lessonFnsOf(n, code, typ))
        if (fns.has(f) && !grams[f]) E.push(`grammar/${f}: lesson ${n.id} needs its realization in ${code}`);
  }
  for (const [fid, g] of Object.entries(grams)) {
    if (!fns.has(fid)) {
      E.push(`grammar/${fid}: the course has no function “${fid}” — a package never adds one`);
      continue;
    }
    checkRealization(E, d, code, fid, g, lj);
  }
  checkBank(E, d, code, pkg.bank, lj, { lex: lexIndex(d, code), grams, label: 'bank' });
  // D14: the catalogue of phenomena; D16: the profile in the shared typology
  const ph = pkg.phenomena,
    wp = `_phenomena/${code}.json`,
    W = data.world || null;
  const feats = W ? new Map((W.features || []).map(f => [T(f.id), new Set(recs(f.values).map(v => v.id))])) : null;
  if (!isObj(ph)) E.push(`${wp}: the catalogue of phenomena is required (a language starts with it, D14)`);
  else {
    if (ph.format !== 'noema.langphenomena/v1') E.push(`${wp}: format must be "noema.langphenomena/v1"`);
    if (ph.lang !== code) E.push(`${wp}: lang must be “${code}”`);
    const items = list(ph.phenomena),
      ids = new Set<unknown>();
    if (items.length < 20) E.push(`${wp}: at least 20 phenomena (every area of the language, what it has and what it lacks)`);
    for (const p0 of items) {
      const p = isObj(p0) ? p0 : null,
        pw = `${wp} · ${T(p?.id)}`;
      if (!p || !str(p.id) || ids.has(p.id)) {
        E.push(`${wp}: a phenomenon id is missing or repeated`);
        continue;
      }
      ids.add(p.id);
      if (!str(p.title) || !str(p.what)) E.push(`${pw}: title and what are required`);
      if (typeof p.area !== 'string' || !PHEN_AREAS.has(p.area)) E.push(`${pw}: area must be one of ${[...PHEN_AREAS].join(', ')}`);
      if (!Array.isArray(p.typology) || !p.typology.length) E.push(`${pw}: tag it with the typological feature values it is about (D16)`);
      else if (feats)
        for (const t0 of p.typology as unknown[]) {
          const t = isObj(t0) ? t0 : null;
          const vals = feats.get(T(t?.feature));
          if (!vals) E.push(`${pw}: unknown feature “${T(t?.feature)}”`);
          else if (!vals.has(t?.value)) E.push(`${pw}: “${T(t?.value)}” is not a value of ${T(t?.feature)}`);
        }
    }
  }
  if (W && !(W.languages || []).some(l => l.code === code)) {
    const tp = pkg.typology;
    if (!isObj(tp))
      E.push(`typology: the library has no profile for ${code} — the package brings its entry of _typology/languages.json (D16)`);
    else {
      if (tp.code !== code) E.push(`typology.code must be “${code}”`);
      if (tp.typology !== typ) E.push(`typology.typology “${T(tp.typology)}” ≠ the type in language.json “${T(typ)}”`);
      const vals = isObj(tp.values) ? tp.values : {};
      const miss = [...(feats || new Map<string, Set<unknown>>()).keys()].filter(f => vals[f] == null);
      if (miss.length)
        E.push(
          `typology.values: no value for ${miss.length} feature(s) (“unknown” when the sources disagree): ${miss.slice(0, 10).join(', ')}${miss.length > 10 ? ' …' : ''}`,
        );
      for (const [f, v] of Object.entries(vals)) {
        const fv = feats?.get(f);
        if (fv && v !== 'unknown' && !fv.has(v)) E.push(`typology.values.${f}: “${T(v)}” is not a value of the feature`);
      }
    }
  }
  // the other languages' pages that now point to the new language
  for (const [L, fs] of Object.entries((pkg.seeAlso || {}) as Rec)) {
    if (L === code || !(opt(data.course.languages) || []).includes(L)) {
      E.push(`seeAlso.${L}: not another language of the course`);
      continue;
    }
    for (const [fid, adds] of Object.entries(isObj(fs) ? fs : {})) {
      if (!pageOf(data, L, fid)) {
        E.push(`seeAlso.${L}.${fid}: ${L} has no page for ${fid}`);
        continue;
      }
      for (const x of Array.isArray(adds) ? (adds as unknown[]) : [null])
        if (!isObj(x) || x.lang !== code || !(grams[T(x.fn)] || fns.has(T(x.fn))) || !str(x.note))
          E.push(`seeAlso.${L}.${fid}: each entry is {lang: "${code}", fn: a function, note: one line}`);
    }
  }
  // D13: one common order — the course with the new language against the library courses
  if (!E.length) {
    const paths = coursePaths(d, cid ?? null);
    for (const p of opt(peers) || []) {
      if (courseIdOf(p) === cid) continue;
      paths.push(...peerPaths(p));
    }
    for (const m of orderConflicts(paths, `${T(cid)}/${code}`)) E.push(`parallel order (D13): ${m}`);
  }
  return E.length > max ? E.slice(0, max).concat([`… and ${E.length - max} more`]) : E;
}
/** The paths of a peer course (a library course that cannot be read walks no path). */
function peerPaths(p: LangCourseData | null | undefined): Path[] {
  try {
    return coursePaths(p as LangCourseData);
  } catch {
    return []; // a peer that is not a course (no course head, no nodes) is left out, as the old runtime did
  }
}

/* ---------- the playbook's batches (package-plan.ts, the validator's) ---------- */
export interface LangPackagePlan {
  batches: PlanBatch[];
  draft: string[];
  /** nodes of one language type's path only (listed when the language's type is not known) */
  typeOnly: string[];
  titles: Record<string, string>;
}
/** The playbook's batches for one course and one language (docs/NEW_LANGUAGE_PLAYBOOK.md): foundations F1…, fields V1…, core K1…
    with the node ids of THIS course. typ: the language's type when known (nodes of another type's path are left out). */
export function packagePlan(data: LangCourseData, code: string, typ: string | null = null): LangPackagePlan {
  const nodes = data.nodes || [];
  const { batches, draft } = planOf(nodes, new Set(data.course.draft || []), code, typ);
  const typed = nodes.filter(n => n.path && !n.langs && !typ).map(n => `${n.id} (path ${n.path ?? ''})`);
  return { batches, draft, typeOnly: typed, titles: Object.fromEntries(nodes.map(n => [n.id, n.title])) };
}
export interface PackageGuideOptions {
  name?: string;
  toolkitUrl?: string;
  files?: { url: string; name: string }[];
  typ?: string | null;
  nativeName?: string;
  connector?: boolean;
}
/** The complete instructions of the skill noema-language-builder for one course and one language (the connector's
    noema_language_package_guide). o: {name, toolkitUrl, files: [{url, name}], typ, nativeName} */
export function packageGuide(data: LangCourseData, code: string, o: PackageGuideOptions = {}): string {
  const c = data.course,
    name = o.name || nameOf(code),
    plan = packagePlan(data, code, o.typ || null),
    dir = `work/lang/${c.id}`;
  const main = (o.files || [])[0]?.name || 'course.pack.js',
    T = '$T';
  const steps: { id: string; batch?: PlanBatch; title: string; how: string }[] = [
    {
      id: '1',
      title: "Typology, phenomena and the map of the word's parameters",
      how: `the profile of ${code} in work/lang/_typology/languages.json (only if it is missing: a value for EVERY feature of _typology/features.json, WALS-based, its family and type) and the complete catalogue work/lang/_phenomena/${code}.json — every feature ${name} has AND lacks, tagged {feature, value}, kind has|lacks, neutral texts (D19: no language outside the course; comparisons as notes for the supported natives and the types), status "missing" (nothing is taught yet), distinctions and polysemy for the words the course needs (read core/fields/*.json). Model: the other catalogues in work/lang/_phenomena (and ${T}/library/languages/_phenomena). Then (R3, before ANY word) ${dir}/lang/${code}/WORD_PARAMETERS.md — the exhaustive map of the word's distinctive parameters, one "## <POS>" section per part of speech, every parameter with its values, why it is learned with the word, its phenomenon and its prominence on the word card. Check: python3 ${T}/scripts/lang_phenomena.py --root work/lang --lang ${code}`,
    },
    {
      id: '2',
      title: 'The facade',
      how: `${dir}/lang/${code}/language.json (name "${name}", nativeName, script, dir, tokenJoin, vowelMarks / romanization, typology, citationCells and paradigmCells per POS and class in UniMorph tags as the other languages use, extraTags, wordFeatures — EVERY parameter of WORD_PARAMETERS.md, per POS, each tied to its phenomenon, with "prominent" and "order" (D14, R3; "wordFeaturesChecklist" for a checklist item that is not a word parameter)); add "${code}" to ${dir}/course.json languages (and defaults.depth). The reference checker reads the Wiktionary language name from language.json "name" (or "wiktionaryName"): test it on 20 common words (python3 -c "import sys; sys.path.insert(0,'${T}/scripts'); import lang_refcheck as R; print(R.fetch('${code}','<word>'))"). The app's engine (LANG_INFO, tokenizer clitics, script modules, keyboards, speech tag) is NOT in the sandbox: write down what ${name} would need there for the final report. Checks: python3 ${T}/scripts/validate_lang.py ${dir} --lang ${code} --alone (0 errors; missing words are warnings now) and lang_phenomena.py as above. No words, pages or sentences yet.`,
    },
    ...plan.batches.map(b => ({
      id: b.id,
      batch: b,
      title: `${b.kind === 'foundations' ? 'Foundations' : b.kind === 'field' ? `Field ${textOf(b.field)}` : 'Core'} ${b.id}: ${b.nodes.join(', ')}`,
      how: `python3 ${T}/scripts/mkbrief.py ${b.kind === 'foundations' ? 'foundations' : b.kind === 'field' ? 'field' : 'core'} --course-dir ${dir} --lang ${code} --batch ${b.id} --nodes ${b.nodes.join(',')} --sandbox > work/brief-${b.id}.txt — the sub-agent reads the brief completely and follows it: ${b.kind === 'field' ? 'the field in the other course languages as models; a rare item without a real word is an "absent" entry with what people say instead — never an invented word' : "lesson by lesson: (A) the words with their full facade and profile, grounded in Wiktionary; (B) the grammar page of each function (status, blocks, ask yourself, traps, evidence, generators, seeAlso, typology tags — neutral texts, and a contrast note for every supported native but ${code} and the five type notes, D19); (C) the sentences (≥ 15 per lesson); (D) the catalogue's status for what the lesson teaches"}${b.kind === 'core' ? '; before adding a word, search the lexicon for the concept id (D15)' : ''}; checks after EACH lesson.`,
    })),
    {
      id: 'links',
      title: 'Links across the course',
      how: `seeAlso both ways: every grammar page of ${code} points to the same point in the other course languages, and every other language's page of a function ${code} also has gets a seeAlso entry {lang: "${code}", fn, note} (one line: what is parallel or different) — in ${dir}/lang/<other>/grammar/*.json, nothing else of those languages; ${D19.natives.includes(code) ? `${name} is a supported native: a contrast note for ${code} on EVERY grammar page of the other course languages (D19)` : `${name} is not a supported native: no notes for ${code} are needed on the other pages (D19)`}; report cognates, loans and false friends with the other course languages. Checks: validate_lang.py ${dir} --strict --lang ${code} --alone, lang_refcheck.py, lang_facade.py lint ${dir}.`,
    },
    {
      id: 'audit',
      title: 'Audit',
      how: `as a demanding reviewer: draw 40 random words and 40 random sentences of ${code}; check each against Wiktionary (lang_refcheck.fetch) and the grammar pages (forms, gender, plural, vowel marks / tones, the meaning of the sentence vs its gloss, the token annotation); run every check; write work/${code}-native-check.md — what a native speaker should still check (idioms, register, regional words); fix in place (smallest change) and run the checks again.`,
    },
  ];
  const checks = (nodes: string[] | null = null): string[] => [
    `python3 ${T}/scripts/validate_lang.py ${dir} --lang ${code} --alone${nodes ? ' --batch ' + nodes.join(',') : ''}`,
    `python3 ${T}/scripts/lang_refcheck.py ${dir} --lang ${code}`,
    `python3 ${T}/scripts/lang_phenomena.py --root work/lang --lang ${code}`,
    `python3 ${T}/scripts/lang_facade.py lint ${dir}   (D19: nothing for ${code})`,
    `node ${T}/scripts/lang_readback.js ${dir} --lang ${code}   (if node is available)`,
  ];
  const get = (o.files || []).map(f => `curl -sSL -o work/${f.name} "${f.url}"`).join('\n');

  return `# Add ${name} (${code}) to “${c.title}” — one prompt, the whole language (noema-lite, docs/LANGUAGES.md §10.2)

You build a complete **language package** for ONE language of ONE course and upload it into the learner's noema-lite account;
the app then adds ${name} to the course by itself on every device. This is the skill **noema-language-builder** specialised for
this course and language: follow it step by step, in order.

## First rule — D19: ${name} is taught through each learner's native language
Supported natives = the app's UI locales: ${D19.natives.join(' ')}. A learner with a supported native reads the explanations in
it; any other learner reads the UI language and gets the note for the type / branch / family of their language
(${T}/references/language-packs.md). So everything you and every sub-agent write is **neutral**: a general text (summary,
blocks, procedure, traps, quiz, seeAlso, facts, word profiles, features.*.none, phenomena) names NO language outside the
course and never explains through English grammar ("no ‘do’", "-ing", "is not ‘the’"). Every comparison is a **contrast
note** {for, rel, text}: on EVERY grammar page of ${code} one for each of ${D19.natives.filter(x => x !== code).join(' ')} and one each for
${D19.groups.join(', ')} (a type note names no language: "If your language …"); profile.notes on a word that invites a
comparison; notes on phenomena. Notes are written in English with examples in the note's own language. The translations
into the learners' languages (locale facades) are not part of the package.

## R1–R3 (2026-10-11, with D19 — ${T}/references/language-packs.md §2.2–§2.4)
* **R1 — three sections.** A learner sees the comparisons as “From your languages” (their native's note FIRST, then one per
  language they speak at C1 / C2), “Among the languages you are learning” (the other course languages), “From other
  languages” (folded: every other note). So every supported native and every type needs its note on every grammar page.
* **R2 — structured notes.** Every note, pitfall, subtlety, fun fact and feeling is written in this Markdown subset only:
  paragraphs separated by a blank line; "- " / "1. " lists for two or more points; **bold** for the one key sentence or word;
  *italic* for a cited word; an example on its own line starting with "→ " (→ ich habe gegessen — έχω φάει); no headings,
  links, HTML, tables or code. One short sentence stays one sentence.
* **R3 — the word's parameters first.** Step 1 ends with ${dir}/lang/${code}/WORD_PARAMETERS.md: the exhaustive map, per part
  of speech, of the parameters distinctive for words of ${name} (a "## <POS>" section each, every parameter with its values,
  why it is learned with the word, its phenomenon) — written before ANY word. Step 2 turns it into wordFeatures with
  "prominent" (shown right under the word on the card) and "order" (the most important first). Every word then states
  every parameter of its part of speech (a value or {"none": "<why>"}); validate_lang.py checks the map, every word and
  the checklist of the language's type ("wordFeaturesChecklist" says why an item is not a word parameter).

## Be honest about what this is
* It is the work of ≈ ${steps.length} batches (docs/NEW_LANGUAGE_PLAYBOOK.md), each a careful session with an audit turn — **hours**
  of work, hundreds of words with full paradigms and profiles, ~15 sentences per lesson. It needs an environment with a
  **sandbox that runs long tasks** (python3, curl, network to kaikki.org and to this website) and preferably **sub-agents**
  (an Agent / Task tool). In a plain chat without code execution it CANNOT be done: say so and stop, do not fake it.
* **Correctness over speed.** Never invent a form, gender, plural, tone or example; ground everything (Wiktionary via
  lang_refcheck, WALS, reference grammars); leave out what you cannot ground; never skip the audit turn.
* If the run is interrupted, it resumes from the progress file (below). Tell the learner how far you got.

## Binding rules
Read ${T}/references/LANGUAGE_RULES.md (D1–D29) and ${T}/references/language-packs.md (D19) first, then ${T}/references/LANGUAGES.md §4 and §10.2. D13–D20 apply to the
package: the language fills the course's existing nodes and functions in the course's order — it never adds a node, concept,
function or frame (report what you would add instead); every word states its whole facade (D14); every meaning is a concept
(D15); no built-in point of view (D16); taught through the native language — neutral texts, contrast notes for every supported
native and the five type notes on every grammar page (D19); every word used is in the lexicon (D20).

## Setup (once)
\`\`\`
${o.toolkitUrl ? `curl -sSL -o /tmp/nlb.zip "${o.toolkitUrl}" && (cd /tmp && unzip -oq nlb.zip) && T=/tmp/noema-language-builder` : 'T=<the folder of the skill noema-language-builder>'}
mkdir -p work
${get || '(the learner attaches the course file — save it as work/course.json)'}
python3 ${T}/scripts/lang_course.py unpack work/${main} work/lang --world     # → ${dir}/ + work/lang/_typology + work/lang/_phenomena
python3 ${T}/scripts/lang_course.py plan ${dir} ${code}                       # the batches below, from the course itself
\`\`\`
Path mapping for the playbook and the briefs (written for the repository): library/languages/${c.id} → ${dir};
library/languages/_phenomena, _typology → work/lang/_phenomena, work/lang/_typology; tools/<x>.py → ${T}/scripts/<x>.py;
docs/<x>.md → ${T}/references/<x>.md; node tests/lang_courses.js → node ${T}/scripts/lang_readback.js ${dir} --lang ${code};
the mini course models → the other languages of ${dir}. mkbrief.py --sandbox writes the briefs with these paths already.

## Progress file — work/${code}-progress.json
\`{"course": "${c.id}", "code": "${code}", "steps": {"<step id>": {"status": "written" | "audited" | "done", "at": "<ISO time>", "report": "<the sub-agent's short report>"}}}\`
Read it first: skip every step whose status is "done"; redo a step that is only "written" from its audit. Update it after
every step (a step is "done" only when its checks pass).

## The steps, in this order (one fresh sub-agent each, then a second one for its audit)
For every step: start a **fresh sub-agent** (Agent / Task tool; without sub-agents: a separate, focused pass) whose prompt
is the step's text below + "Read the brief / files named, work only in ${dir} and work/lang/_phenomena, _typology; report
files written, counts, doubtful cases." When it finishes, start a **second sub-agent for the audit turn**:
> Audit what was just written for step <id>: (1) go through ${T}/references/LANGUAGE_RULES.md §C point by point for each
> file; (2) pick 10 words and 10 sentences at random and check them again against Wiktionary and the grammar pages;
> (3) look for words used in sentences that have no lexeme, paradigm cells left empty, glosses that do not match the
> sentence, notes that compare with a language you are not sure about, general texts that name a language outside the course
> or explain through English, grammar pages without a note for every supported native and type (D19); (4) fix, re-run the
> checks, and report what changed.
Then run the checks yourself; only when they pass mark the step "done".

${steps.map((s, i) => `### ${i + 1}. ${s.id === '1' || s.id === '2' ? 'Prompt ' + s.id + ' — ' : ''}${s.title}\n${s.how}\nChecks: ${s.batch ? checks(s.batch.nodes).join(' · ') : s.id === '1' ? 'lang_phenomena.py (no ❌)' : checks().slice(0, 1).join(' · ')}`).join('\n\n')}
${plan.draft.length ? `\nNodes still being written in the course (course.draft — left out now, written when the other languages have them): ${plan.draft.join(', ')}.` : ''}${plan.typeOnly.length ? `\nNodes of one language type's path only (write them only if ${name} is of that type): ${plan.typeOnly.join(', ')}.` : ''}

## Final checks, the package, the upload
\`\`\`
python3 ${T}/scripts/validate_lang.py ${dir} --strict --lang ${code} --alone   # 0 errors (D19 included: errors by default)
python3 ${T}/scripts/lang_facade.py lint ${dir}                                     # D19: nothing for ${code}
python3 ${T}/scripts/lang_refcheck.py ${dir} --lang ${code}                     # no disagreement (ref.override only with a reason)
python3 ${T}/scripts/lang_phenomena.py --root work/lang --lang ${code}         # no ❌
node ${T}/scripts/lang_readback.js ${dir} --lang ${code}                        # the app's runtime reads it back
python3 ${T}/scripts/lang_course.py package ${dir} ${code} -o work/${code}.langpack.json
\`\`\`
${
  o.connector === false
    ? 'Give the learner work/' + code + '.langpack.json.'
    : `Then call **noema_lang_package_start** with course_id "${c.id}" and language "${code}", run the curl command it returns
(it PUTs work/${code}.langpack.json into the learner's private storage), and call **noema_lang_package_finish** with the same
course_id and language: it checks the package exactly as noema-lite does and lists every problem — fix them in ${dir},
package again, upload again. When it is accepted, the app adds ${name} to the course on every device.`
}

## Report to the learner (short)
What was written (words, absent entries, grammar pages, sentences per batch), what is absent and why, the words and
facts you were unsure of or left out, every ref.override with its reason, the D19 notes written (per supported native and type), what the app's engine would still need for
${name} (tokenizer, script, keyboard, voice), and the list of work/${code}-native-check.md — what a native speaker should check.`;
}

/* ---------- the queue ---------- */
interface TaskArgs {
  node?: string;
  lang?: string;
  fn?: string;
  n?: number;
  [k: string]: unknown;
}
const taskIdOf = (kind: string, a: TaskArgs): string =>
  kind === KIND.core
    ? 'core'
    : kind === KIND.node
      ? `node:${T(a.node)}:${T(a.lang)}`
      : kind === KIND.function
        ? `function:${T(a.fn)}:${T(a.lang)}`
        : kind === KIND.compare
          ? `compare:${T(a.fn)}`
          : `refill:${T(a.fn)}:${T(a.lang)}:${T(a.n)}`;
const isOpen = (t: LangTask | null | undefined): boolean => !!t && t.status === 'queued';
/** Queue a task (the open one when it is queued already) → the task. */
export function queueTask(
  rec: LangRecord,
  kind: string,
  args: TaskArgs = {},
  { now = clock.now(), night = false }: { now?: number; night?: boolean } = {},
): LangTask {
  if (!Object.values(KIND).includes(kind)) throw new Error('unknown task kind ' + kind);
  rec.tasks = rec.tasks || [];
  const tasks = rec.tasks;
  if (kind === KIND.refill && args.n == null)
    args = { ...args, n: 1 + tasks.filter(t => t.kind === KIND.refill && t.fn === args.fn && t.lang === args.lang).length };
  const id = taskIdOf(kind, args);
  const open = tasks.find(t => t.id === id && isOpen(t));
  if (open) return open;
  const t: LangTask = { id, kind, ...args, status: 'queued', queuedAt: iso(now), ...(night ? { night: true } : {}) };
  tasks.push(t);
  rec.updated = iso(now);
  const done = tasks.filter(x => !isOpen(x));
  if (done.length > KEEP) rec.tasks = tasks.filter(x => isOpen(x) || done.indexOf(x) >= done.length - KEEP);
  return t;
}
export const openTasks = (rec: LangRecord): LangTask[] =>
  (rec.tasks || [])
    .filter(isOpen)
    .sort(
      (a, b) =>
        (a.kind === KIND.core ? -1 : 0) - (b.kind === KIND.core ? -1 : 0) ||
        T(a.queuedAt).localeCompare(T(b.queuedAt)) ||
        (a.seq || 0) - (b.seq || 0),
    );
/** The queue as it really is: a task with a live claim (KV a:langclaim:<course>:<task>) is being written by another run. */
export function settle(
  rec: LangRecord,
  { claims = [], now = clock.now(), lease = LEASE }: { claims?: { key: string; updated_at?: string }[]; now?: number; lease?: number } = {},
): LangRecord {
  const r = clone(rec),
    pre = CLAIM + rec.id + ':';
  const live: Record<string, string> = {};
  for (const c of claims) {
    if (!T(c.key).startsWith(pre)) continue;
    const t = Date.parse(c.updated_at || '') || 0;
    if (now - t < lease) live[c.key.slice(pre.length)] = iso(t);
  }
  for (const t of r.tasks || []) {
    const at = live[t.id];
    if (isOpen(t) && at) t.claimedAt = at;
  }
  return r;
}
export interface LangWork {
  queued: LangTask[];
  claimed: LangTask[];
  done: number;
  refused: number;
}
/** {queued: [free tasks in order], claimed: [taken by a run], done, refused} */
export function work(rec: LangRecord): LangWork {
  const o = openTasks(rec);
  return {
    queued: o.filter(t => !t.claimedAt),
    claimed: o.filter(t => t.claimedAt),
    done: (rec.tasks || []).filter(t => t.status === 'done').length,
    refused: (rec.tasks || []).filter(t => t.status === 'refused').length,
  };
}
export const byId = (rec: LangRecord, id: unknown): LangTask | null => (rec.tasks || []).find(t => t.id === id && isOpen(t)) || null;
/** The next task: want 'any' or a kind (lang.node …); task: one task id (even when another run took it, with force). */
export function next(
  rec: LangRecord,
  { want = 'any', task = '', force = false }: { want?: string; task?: string; force?: boolean } = {},
): LangTask | { error: string } | null {
  if (task) {
    const t = byId(rec, task);
    if (!t) return { error: `No open task “${task}” in “${rec.title}”.` };
    if (t.claimedAt && !force)
      return {
        error: `“${task}” is being written by another run since ${t.claimedAt} — do not write it twice (force = true takes it over when that run stopped).`,
      };
    return t;
  }
  if (rec.tasks?.some(t => isOpen(t) && t.kind === KIND.core) && want !== 'any' && want !== KIND.core) return null; // nothing can be written before the core
  const w = work(rec);
  return w.queued.find(t => want === 'any' || t.kind === want || t.kind === 'lang.' + want) || null;
}
export interface LangNeeds {
  core: boolean;
  nodes: { node: string; lang: string }[];
  functions: { fn: string; lang: string }[];
  compare: string[];
}
/** What the course still needs, in course order: {core, nodes: [{node, lang}], functions: [{fn, lang}], compare: [fn]} */
export function needs(rec: LangRecord, data: LangCourseData): LangNeeds {
  const out: LangNeeds = { core: !(data.nodes || []).length, nodes: [], functions: [], compare: [] };
  if (out.core) return out;
  let C: Course;
  try {
    C = course(data as unknown as CourseData);
  } catch {
    return out; // a course that cannot be read yet needs its core first
  }
  const langs = (rec.languages as string[] | undefined) || C.languages;
  for (const nid of C.order)
    for (const code of langs) {
      const X = C.lang[code];
      if (!X || !X.applies[nid]) continue;
      const node = C.nodes[nid];
      if (node?.concepts.length && !data.langs[code]?.lexicon[nid]) out.nodes.push({ node: nid, lang: code });
      if (node?.kind === 'lesson')
        for (const fid of lessonFunctions(C, code, nid))
          if (C.functions[fid] && !X.grammar[fid] && !out.functions.some(x => x.fn === fid && x.lang === code))
            out.functions.push({ fn: fid, lang: code });
    }
  for (const fid of Object.keys(C.functions))
    if (C.functions[fid]?.category !== 'overview' && langs.filter(c => C.lang[c]?.grammar[fid]).length >= 2 && !(data.compare || {})[fid])
      out.compare.push(fid);
  return out;
}
/** 🌙 Queue every unwritten node (and the realizations its lessons need) — for a night of scheduled runs → how many were queued. */
export function queueNight(
  rec: LangRecord,
  data: LangCourseData,
  { now = clock.now(), langs = null, functions = true }: { now?: number; langs?: string[] | null; functions?: boolean } = {},
): number {
  const nd = needs(rec, data);
  let n = 0,
    i = 0;
  const want = (c: string): boolean => !langs || langs.includes(c);
  const before = new Set(openTasks(rec).map(t => t.id));
  const add = (kind: string, a: TaskArgs): void => {
    const t = queueTask(rec, kind, a, { now, night: true });
    t.seq = t.seq || ++i;
    if (!before.has(t.id)) {
      before.add(t.id);
      n++;
    }
  };
  for (const x of nd.nodes) if (want(x.lang)) add(KIND.node, x);
  if (functions) for (const x of nd.functions) if (want(x.lang)) add(KIND.function, x);
  return n;
}
/** The refill request of §7.4: the function, the language and the learner's known lexemes (R and P) right now. */
export function refillRequest(
  C: Course,
  L: Learner,
  code: string,
  fid: string,
): { fn: string; lang: string; R: string[]; P: string[]; have: number } {
  const k = known(C, L, code);
  return {
    fn: fid,
    lang: code,
    R: [...k.R].sort(),
    P: [...k.P].sort(),
    have: selectSentences(C, code, { known: k.R, functions: [fid] }).length,
  };
}

/* ---------- the parallel order (D13, §4.4.3) — the validator's (validate-order.ts) over a loaded course ---------- */
function topo(nodes: readonly PNode[]): { by: Map<string, PNode>; out: string[] } {
  const by = new Map<string, PNode>();
  for (const n of nodes) if (n.id) by.set(n.id, n);
  return { by, out: topoOrder(by) };
}
/** The path of every language of the course and of every language type: [[name, [[node id, Set(subjects)]]]] */
export function coursePaths(data: Pick<LangCourseData, 'course' | 'nodes' | 'langs'>, label: string | null = null): Path[] {
  const name0 = label || (data.course as PCourse | undefined)?.id || 'course';
  const holders: [string, string | null, unknown][] = [];
  for (const L of (data.course as PCourse | undefined)?.languages || []) {
    const typ = (data.langs as Record<string, PLang | undefined> | undefined)?.[L]?.language?.typology;
    if (typ) holders.push([`${name0}/${L}`, L, typ]);
  }
  for (const t of [...TYPOLOGIES].sort()) holders.push([`${name0}/${t} type`, null, t]);
  return pathsOf(topo(data.nodes || []).by, holders);
}

/* ---------- the answer schemas (the tool input of the in-app runner; the connector checks the same) ---------- */
const S_SENT = {
  type: 'object',
  required: ['id', 'frame', 'text', 'tokens', 'gloss'],
  properties: {
    id: { type: 'string' },
    frame: { type: 'string' },
    text: { type: 'string' },
    gloss: { type: 'string' },
    tokens: { type: 'array', minItems: 1, items: { type: 'object' } },
    functions: { type: 'array', items: { type: 'string' } },
    level: { type: 'string' },
    variantOf: { type: 'string' },
    variant: { type: 'object' },
  },
};
const SCHEMA: Record<string, unknown> = {
  [KIND.core]: {
    type: 'object',
    required: ['fields', 'nodes', 'functions', 'frames'],
    properties: {
      fields: { type: 'array', items: { type: 'object' } },
      nodes: { type: 'array', minItems: 1, items: { type: 'object' } },
      functions: { type: 'array', items: { type: 'object' } },
      frames: { type: 'array', items: { type: 'object' } },
      typology: { type: 'object' },
      languages: { type: 'object', description: 'language.json of each course language that has none yet' },
    },
  },
  [KIND.node]: {
    type: 'object',
    required: ['lexicon'],
    properties: {
      lexicon: {
        type: 'object',
        required: ['lexemes'],
        properties: { lexemes: { type: 'array', items: { type: 'object' } }, absent: { type: 'array', items: { type: 'object' } } },
      },
      bank: { type: 'array', items: S_SENT },
      grammar: { type: 'object', description: "function id → realization (lang/<code>/grammar/<fn>.json), for the lesson's functions" },
    },
  },
  [KIND.function]: {
    type: 'object',
    required: ['grammar'],
    properties: { grammar: { type: 'object' }, bank: { type: 'array', items: S_SENT } },
  },
  [KIND.compare]: {
    type: 'object',
    required: ['compare'],
    properties: {
      compare: {
        type: 'object',
        required: ['function', 'rows'],
        properties: {
          function: { type: 'string' },
          rows: {
            type: 'array',
            minItems: 1,
            items: { type: 'object', required: ['aspect', 'cells'], properties: { aspect: { type: 'string' }, cells: { type: 'object' } } },
          },
          notes: { type: 'array', items: { type: 'object' } },
        },
      },
    },
  },
  [KIND.refill]: { type: 'object', required: ['bank'], properties: { bank: { type: 'array', minItems: 1, items: S_SENT } } },
};
/** The JSON-Schema subset of the answer schemas → problems */

/** The JSON-Schema subset of the answer schemas → problems */
function shape(schema: unknown, v: unknown, at = '$', out: string[] = []): string[] {
  if (!isObj(schema) || out.length > 40) return out;
  const t = schema.type;
  const ok = !t || (t === 'array' ? Array.isArray(v) : t === 'object' ? isObj(v) : t === 'integer' ? Number.isInteger(v) : typeof v === t);
  if (!ok) {
    out.push(`${at}: expected ${T(t)}`);
    return out;
  }
  if (t === 'array' && Array.isArray(v)) {
    const min = Number(schema.minItems || 0);
    if (min && v.length < min) out.push(`${at}: needs ≥ ${min} items`);
    if (schema.items) (v as unknown[]).forEach((x, i) => shape(schema.items, x, `${at}[${i}]`, out));
  }
  if (t === 'object' && isObj(v)) {
    for (const r of list(schema.required)) if (v[T(r)] === undefined) out.push(`${at}.${T(r)}: missing`);
    const props = isObj(schema.properties) ? schema.properties : {};
    for (const [k, x] of Object.entries(v)) if (props[k]) shape(props[k], x, `${at}.${k}`, out);
  }
  return out;
}

/* ---------- checks: the validator's rules the app and the connector need (tools/validate_lang.py is the full check) ---------- */
interface LexEntry {
  x: Rec;
  node: string;
}
/** Every lexeme of a language in the course (+ extra ones) → Map id → {x, node} */
function lexIndex(data: LangCourseData, code: string, extra: [Rec, string][] = [], skipNode: string | null = null): Map<unknown, LexEntry> {
  const m = new Map<unknown, LexEntry>();
  const L = (data.langs as Record<string, Partial<PLang> | undefined> | undefined)?.[code];
  for (const [nid, f] of Object.entries((L?.lexicon || {}) as Rec)) {
    if (nid === skipNode) continue;
    for (const x of list(isObj(f) ? f.lexemes : undefined)) m.set((x as Rec).id, { x: x as Rec, node: nid });
  }
  for (const [x, nid] of extra) m.set(x.id, { x, node: nid });
  return m;
}
/** Which node teaches each concept in a language (ownership, §4.4). */
function owners(data: LangCourseData, code: string): Record<string, string> {
  const typ = (data.langs as Record<string, Partial<PLang> | undefined> | undefined)?.[code]?.language?.typology,
    own: Record<string, string> = {};
  for (const n of data.nodes || []) if (nodeApplies(n, code, typ)) for (const c of n.concepts || []) if (!own[c]) own[c] = n.id;
  return own;
}
const conceptsOf = (data: Pick<LangCourseData, 'fields'>): Record<string, Rec> => {
  const m: Record<string, Rec> = {};
  for (const f of data.fields || []) for (const c of recs(f.concepts)) m[T(c.id)] = { ...c, field: f.field };
  return m;
};
/** The words of a node (lang/<code>/lexicon/<nid>.json) — the forms, contrasts, gender and Chinese fields by the validator's
    own checks (validate-lexeme.ts); the ownership of the node's concepts, the profile and the facade (D14) here. */
function checkLexemes(E: string[], data: LangCourseData, code: string, nid: string, lexicon: Rec, lj: Rec): void {
  const where = `lang/${code}/lexicon/${nid}.json`,
    concepts = conceptsOf(data),
    own = owners(data, code),
    node = (data.nodes || []).find(n => n.id === nid);
  const others = lexIndex(data, code, [], nid),
    ids = new Set<unknown>(),
    covered = new Set<unknown>();
  const pcells = isObj(lj.paradigmCells) ? lj.paradigmCells : {},
    cite = isObj(lj.citationCells) ? lj.citationCells : {},
    marks = !!lj.vowelMarks,
    extra = new Set(list(lj.extraTags).map(T));
  const wf = isObj(lj.wordFeatures) ? lj.wordFeatures : null;
  const profiles = (data.course.profiles || 'required') === 'required';
  const lexemes = list(lexicon.lexemes);
  for (const x0 of lexemes) {
    const w = `${where} · ${T(isObj(x0) ? x0.id : undefined)}`;
    if (!isObj(x0)) {
      E.push(`${where}: a lexeme must be an object`);
      continue;
    }
    const x = x0;
    if (!(str(x.id) && x.id.startsWith(code + ':'))) {
      E.push(`${w}: lexeme id must start with “${code}:”`);
      continue;
    }
    if (ids.has(x.id) || others.has(x.id)) E.push(`${w}: lexeme id used twice`);
    ids.add(x.id);
    if (!str(x.lemma)) E.push(`${w}: “lemma” is required (text)`);
    if (typeof x.pos !== 'string' || !UD_POS.has(x.pos)) E.push(`${w}: unknown part of speech “${T(x.pos)}”`);
    if (!Array.isArray(x.senses)) {
      E.push(`${w}: “senses” must be a list (empty for a word with no shared concept)`);
      continue;
    }
    const senses = x.senses as unknown[];
    senses.forEach((s, i) => {
      const c = concepts[T(s)];
      if (!c) {
        E.push(`${w}: unknown concept “${T(s)}”`);
        return;
      }
      if (i === 0 && own[T(s)] !== nid && !(x.role && (c.pending || own[T(s)])))
        E.push(`${w}: concept “${T(s)}” belongs to node ${own[T(s)] || '(none)'} in ${code}, not ${nid}`);
      covered.add(s);
    });
    if (!senses.length && !str(x.role)) E.push(`${w}: a word without a concept needs its “role”`);
    if (!isObj(x.ref))
      E.push(`${w}: “ref” is required (how the word was checked: {"src": "kaikki", "checked": "<date>"}, tools/lang_refcheck.py)`);
    // the validator's checks of the forms (cells, vowel marks, the citation cell)
    const v = new Issues();
    checkForms(v, w, code, x, pcells, cite, marks, extra);
    const key = x.class ? `${T(x.pos)}.${T(x.class)}` : T(x.pos);
    if (profiles && CONTENT_POS.has(T(x.pos)) && senses.length && !isObj(x.profile))
      v.errors.push(`${w}: a content word needs its profile (§4.6: senses, examples, collocations … — the validator checks it in full)`);
    // D14: the facade — every parameter its language declares for the part of speech
    if (wf) {
      if (!Array.isArray(wf[T(x.pos)])) v.errors.push(`${w}: no wordFeatures for ${T(x.pos)} in ${code} (language.json)`);
      const feats = isObj(x.features) ? x.features : {};
      const mine = recs(wf[T(x.pos)]).filter(d => !d.classes || list(d.classes).includes(key)),
        knownIds = new Set(mine.map(d => d.id));
      for (const k of Object.keys(feats))
        if (!knownIds.has(k)) v.errors.push(`${w}: features.${k}: not a parameter of ${key} in ${code} (wordFeatures)`);
      for (const d of mine) {
        const val = d.at === 'top' ? x[T(d.id)] : feats[T(d.id)];
        if (val == null) {
          v.errors.push(
            `${w}: the word does not state its ${T(d.title || d.id)} (${T(d.id)}${d.at === 'top' ? ' at the top level' : ''}): give a value${d.none ? ' or {"none": "<why>"}' : ''} (D14)`,
          );
          continue;
        }
        if (isObj(val) && Object.keys(val).length === 1 && 'none' in val) {
          if (!d.none) v.errors.push(`${w} · ${T(d.id)}: this parameter cannot be “none”`);
          else if (!str(val.none)) v.errors.push(`${w} · ${T(d.id)}: say why it is none`);
          continue;
        }
        if (d.type === 'enum' && !list(d.values).includes(val))
          v.errors.push(`${w} · ${T(d.id)}: “${T(val)}” is not one of ${list(d.values).map(T).join(', ')}`);
      }
    }
    // the validator's checks of the contrasts, the gender of a noun and the Chinese fields
    checkWordShape(v, w, code, x);
    E.push(...v.errors);
  }
  for (const a0 of list(lexicon.absent)) {
    const a = isObj(a0) ? a0 : null,
      w = `${where} · absent ${T(a?.concept)}`;
    if (!node || !(node.concepts || []).includes(T(a?.concept)) || typeof a?.concept !== 'string')
      E.push(`${w}: concept “${T(a?.concept)}” is not in node ${nid}`);
    if (covered.has(a?.concept)) E.push(`${w}: the concept has a word and is also marked absent`);
    if (!str(a?.reason)) E.push(`${w}: “reason” is required (and what is said instead: use)`);
    covered.add(a?.concept);
  }
  // every concept of the node has a word or an absent entry (a word written elsewhere with this meaning counts too)
  const elsewhere = new Set([...others.values()].flatMap(({ x }) => list(x.senses)));
  for (const cid of node?.concepts || [])
    if (!covered.has(cid) && !elsewhere.has(cid)) E.push(`${where}: concept “${cid}” has no word and is not marked absent`);
  // D14: one concept, several words → each says what separates it, on one axis
  const all = lexIndex(
      data,
      code,
      lexemes.filter(isObj).map((x): [Rec, string] => [x, nid]),
      nid,
    ),
    by = new Map<string, Rec[]>();
  for (const { x } of all.values()) for (const c of list(x.senses)) by.set(T(c), [...(by.get(T(c)) || []), x]);
  for (const [cid, xs] of by) {
    if (xs.length < 2 || !xs.some(x => lexemes.includes(x))) continue;
    const got = xs.map(x => recs(x.contrasts).find(ct => ct.concept === cid));
    if (got.some(g => !g)) {
      E.push(
        `lang/${code} · concept ${cid}: ${xs.length} words (${xs.map(x => T(x.id)).join(', ')}): each says what separates it (contrasts, D14) — missing in ${xs
          .filter((_x, i) => !got[i])
          .map(x => T(x.id))
          .join(', ')}`,
      );
      continue;
    }
    if (new Set(got.map(g => g?.axis)).size > 1)
      E.push(`lang/${code} · concept ${cid}: the words of one concept are contrasted on ONE axis`);
    if (new Set(got.map(g => g?.value)).size < got.length) E.push(`lang/${code} · concept ${cid}: two words have the same contrast value`);
  }
}
/** A realization (lang/<code>/grammar/<fn>.json). */
function checkRealization(E: string[], data: LangCourseData, code: string, fid: string, g: unknown, lj: Rec | null | undefined): void {
  const where = `lang/${code}/grammar/${fid}.json`,
    fn = (data.functions || []).find(f => f.id === fid);
  if (!isObj(g)) {
    E.push(`${where}: the realization must be an object`);
    return;
  }
  if (!fn) {
    E.push(`${where}: unknown function “${fid}”`);
    return;
  }
  if (g.function !== fid) E.push(`${where}: function must be “${fid}”`);
  if (typeof g.status !== 'string' || !REALIZATION_STATUS.has(g.status))
    E.push(`${where}: status must be one of realized, periphrastic, absent`);
  if (!str(g.summary)) E.push(`${where}: “summary” is required (text)`);
  for (const n of [...list(g.notes), ...list(g.blocks).flatMap(b => (isObj(b) ? list(b.notes) : []))])
    if (!str(isObj(n) ? n.for : undefined) || !str(isObj(n) ? n.text : undefined))
      E.push(`${where}: a contrast note needs “for” and “text”`);
  // D19: the top-level notes — one for every supported native but the page's language, and the five type notes
  const fors = new Set(
    recs(g.notes)
      .filter(n => str(n.text))
      .map(n => n.for)
      .filter(Boolean),
  );
  const missing = d19Required(code).filter(f => !fors.has(f)),
    natives = D19.natives.filter(c => c !== code && fors.has(c)).length;
  if (missing.length && (D19.strict || natives < D19.minNatives))
    E.push(
      `${where}: contrast notes (D19) missing: ${missing.join(', ')} — every grammar page has a note {for, rel, text} for each supported native but ${code} (${D19.natives.filter(c => c !== code).join(' ')}) and for ${D19.groups.join(', ')}${D19.strict ? '' : ` (now at least ${D19.minNatives} supported natives: ${natives})`}`,
    );
  for (const gen0 of list(g.generators)) {
    const gen = isObj(gen0) ? gen0 : null;
    if (typeof gen?.type !== 'string' || !EXERCISE_TYPES.has(gen.type)) E.push(`${where}: unknown exercise type “${T(gen?.type)}”`);
    if (gen?.type === 'inflect' && !gen.pos) E.push(`${where}: inflect needs pos`);
    for (const fr of list(isObj(gen?.bank) ? gen.bank.frames : undefined))
      if (!(data.frames || []).some(f => f.id === fr)) E.push(`${where}: generator bank: unknown frame “${T(fr)}”`);
    if (gen?.type === 'quiz' && !list(g.quiz).length) E.push(`${where}: quiz: the questions (quiz) are missing`);
  }
  list(g.quiz).forEach((q0, i) => {
    const q = isObj(q0) ? q0 : null,
      qw = `${where} · quiz ${i + 1}`;
    if (!str(q?.q) || !str(q.why)) E.push(`${qw}: q and why are required`);
    const opts = q?.options;
    if (!Array.isArray(opts) || opts.length < 2 || !opts.every(str)) E.push(`${qw}: options: at least 2 non-empty strings`);
    else if (new Set(opts).size !== opts.length) E.push(`${qw}: two options are the same`);
    else if (!(opts as unknown[]).includes(q?.answer)) E.push(`${qw}: answer must be one of the options (the text)`);
  });
  if (fn.category === 'overview') {
    if ((isObj(g.typology) ? g.typology.type : undefined) !== lj?.typology)
      E.push(`${where}: typology.type must be the language's type “${T(lj?.typology)}”`);
    if (list(g.facts).length < 3) E.push(`${where}: facts: at least 3`);
    if (list(g.peculiarities).length < 3) E.push(`${where}: peculiarities: at least 3 (D11)`);
    if (list(g.quiz).length < 3) E.push(`${where}: quiz: at least 3 questions`);
  } else if (g.status !== 'absent' && !list(isObj(g.procedure) ? g.procedure.askYourself : undefined).length)
    E.push(`${where}: procedure.askYourself (the “ask yourself” checklist) is required`);
}
interface BankOptions {
  lex: Map<unknown, LexEntry>;
  grams?: Rec;
  fn?: string | null;
  only?: Set<unknown> | null;
  label?: string;
}
/** Sentences for the bank. opts: {lex (Map), grams {fid: realization}, fn (must list it), only (Set of lexeme ids the words must come from)} */
function checkBank(
  E: string[],
  data: LangCourseData,
  code: string,
  sents: unknown,
  lj: Rec,
  { lex, grams = {}, fn = null, only = null, label = 'bank' }: BankOptions,
): void {
  const L = (data.langs as Record<string, Partial<PLang> | undefined> | undefined)?.[code];
  const old = new Set((L?.bank || []).map(s => s.id)),
    mine = new Map<unknown, Rec>();
  for (const s of list(sents)) if (isObj(s) && str(s.id)) mine.set(s.id, s);
  const frames = new Set((data.frames || []).map(f => f.id)),
    fns = new Set((data.functions || []).map(f => f.id));
  const seen = new Set<unknown>();
  for (const s0 of list(sents)) {
    const w = `lang/${code}/${label} · ${T(isObj(s0) ? s0.id : undefined)}`;
    if (!isObj(s0)) {
      E.push(`lang/${code}/${label}: a sentence must be an object`);
      continue;
    }
    const s = s0;
    if (!(str(s.id) && s.id.startsWith(code + '.'))) E.push(`${w}: sentence id must start with “${code}.”`);
    if (old.has(s.id) || seen.has(s.id)) E.push(`${w}: sentence id used twice (choose new ids)`);
    seen.add(s.id);
    if (!frames.has(s.frame)) E.push(`${w}: unknown frame “${T(s.frame)}”`);
    if (!str(s.gloss)) E.push(`${w}: “gloss” is required (the meaning, in the explanation language)`);
    const toks = Array.isArray(s.tokens) ? (s.tokens as unknown[]) : [];
    if (!toks.length) {
      E.push(`${w}: tokens are required`);
      continue;
    }
    const used: [unknown, unknown][] = [];
    let first = true;
    const one = (k: Rec, tw: string, isFirst: boolean): void => {
      const e = lex.get(k.l);
      if (!e) {
        E.push(`${tw}: unknown lexeme “${T(k.l)}”`);
        return;
      }
      const x = e.x,
        forms = (x.forms || {}) as Rec;
      let want: unknown;
      if (k.f) {
        const cm: Record<string, string> = {};
        for (const c of Object.keys(forms)) cm[canon(c)] = c;
        const cell = cm[canon(k.f)];
        if (!cell) {
          E.push(`${tw}: “${T(k.l)}” has no cell ${T(k.f)}`);
          used.push([k.l, k.f]);
          return;
        }
        want = forms[cell];
      } else {
        if (Object.keys(forms).length) {
          E.push(`${tw}: “${T(k.l)}” is inflected: the cell (f) is required`);
          used.push([k.l, null]);
          return;
        }
        want = x.lemma;
      }
      used.push([k.l, k.f || null]);
      if (!k.f && list(x.alts).includes(k.t)) return;
      const ws = T(want),
        kt = T(k.t);
      if (
        code === 'ar' &&
        !isFirst &&
        k.t !== want &&
        ws.length > 2 &&
        ws[0] === 'ا' &&
        'َُِ'.includes(ws[1] ?? '\u0000') &&
        (kt === 'ٱ' + ws.slice(2) || kt === 'ا' + ws.slice(2))
      )
        return; // hamzat al-waṣl inside a sentence
      if (k.t !== want && !(isFirst && lj.capitalizeFirst && k.t === capFirst(ws)))
        E.push(`${tw}: “${kt}” is not the ${T(k.f || 'lemma')} form of ${T(k.l)} (“${ws}”)`);
    };
    toks.forEach((k0, i) => {
      const tw = `${w} · token ${i + 1} “${T(isObj(k0) ? k0.t : undefined)}”`;
      if (!isObj(k0)) {
        E.push(`${tw}: a token must be an object`);
        return;
      }
      const k = k0;
      if (k.p) {
        if (k.t && '.?!。？！؟'.includes(T(k.t).slice(-1))) first = true;
        return;
      }
      if (k.name) {
        if (k.l || k.f) E.push(`${tw}: a name has no lexeme (l) and no cell (f)`);
        first = false;
        return;
      }
      if (k.parts) {
        const parts = recs(k.parts);
        if (parts.map(p => T(p.t || '')).join('') !== k.t) E.push(`${tw}: the parts do not spell the token`);
        parts.forEach((p, j) => {
          if (!p.name) one(p, `${tw} · part ${j + 1}`, first && j === 0);
        });
      } else one(k, tw, first);
      first = false;
    });
    const joined = joinTokens(toks as { t: string }[], lj.tokenJoin as string | undefined);
    if (joined !== s.text) E.push(`${w}: text “${T(s.text)}” ≠ the tokens joined “${joined}”`);
    if (only) {
      const out = used.map(u => u[0]).filter(l => !only.has(l));
      if (out.length)
        E.push(
          `${w}: uses words the learner does not know yet: ${[...new Set(out)].map(T).join(', ')} (a refill uses only the known words listed in the task)`,
        );
    }
    if (fn && !list(s.functions).includes(fn)) E.push(`${w}: must list ${fn} in functions (this task writes sentences for it)`);
    for (const fid0 of list(s.functions)) {
      const fid = T(fid0);
      if (!fns.has(fid0 as string)) {
        E.push(`${w}: unknown function “${fid}”`);
        continue;
      }
      const g = (grams[fid] || (L?.grammar as Rec | undefined)?.[fid] || {}) as Rec;
      if (g.status === 'absent') {
        E.push(`${w}: ${fid} is absent in ${code}; a sentence cannot show it`);
        continue;
      }
      const ev = (g.evidence || {}) as Rec;
      if (!(ev.tags || ev.lemmas || ev.punct)) {
        E.push(`${w}: ${fid} has no evidence in its realization (tags, lemmas or punct) yet: a sentence cannot show it`);
        continue;
      }
      let tagsets = list(ev.tags);
      tagsets = tagsets.length && Array.isArray(tagsets[0]) ? tagsets : tagsets.length ? [tagsets] : [];
      let ok =
        used.some(([l]) => list(ev.lemmas).includes(l)) ||
        used.some(([, f]) => f && tagsets.some(ts => list(ts).length && list(ts).every(t => cellParts(f).includes(t as string)))) ||
        toks.some(k => isObj(k) && k.p && list(ev.punct).includes(k.t));
      if (ok && used.some(([l]) => list(ev.exclude).includes(l))) ok = false;
      if (!ok) E.push(`${w}: listed as ${fid}, but no word shows it (evidence ${JSON.stringify(ev)})`);
    }
    if (s.variantOf) {
      const o = mine.get(s.variantOf) || (L?.bank || []).find(x => x.id === s.variantOf);
      if (!o) E.push(`${w}: variantOf “${T(s.variantOf)}” does not exist`);
      else if (o.frame !== s.frame) E.push(`${w}: a variant must have the frame of its original`);
      if (!s.variant) E.push(`${w}: a variant must say what changed (variant)`);
    }
  }
}
/** The core of a course (concepts, nodes, functions, frames, the languages' declarations) as Claude answers it. */
function checkCore(
  E: string[],
  rec: LangRecord,
  data: LangCourseData,
  ans: Rec,
  peers: readonly (LangCourseData | null | undefined)[],
): void {
  const langs = data.course.languages,
    concepts = new Map<string, Rec>(),
    fns = new Map<string, Rec>(),
    frames = new Map<string, Rec>(),
    nodes = new Map<string, Rec>();
  for (const f0 of list(ans.fields)) {
    const f = isObj(f0) ? f0 : null,
      where = `core/fields/${T(f?.field)}.json`;
    if (!str(f?.field) || !str(f.title)) E.push(`${where}: field and title are required`);
    if (!Array.isArray(f?.sources) || !f.sources.length) E.push(`${where}: “sources” is required: how the list was made complete`);
    const subs = new Set(recs(f?.subgroups).map(s => s.id)),
      ranks = new Map<unknown, Set<unknown>>();
    for (const c0 of list(f?.concepts)) {
      const c = isObj(c0) ? c0 : null,
        w = `${where} · ${T(c?.id)}`;
      if (!c || !str(c.id)) {
        E.push(`${where}: a concept without id`);
        continue;
      }
      if (concepts.has(c.id)) E.push(`${w}: concept id used twice`);
      concepts.set(c.id, { ...c, field: f?.field });
      if (!str(c.gloss)) E.push(`${w}: “gloss” is required (in the explanation language)`);
      if (subs.size && !subs.has(c.subgroup)) E.push(`${w}: unknown subgroup “${T(c.subgroup)}”`);
      if (!([1, 2, 3] as unknown[]).includes(c.tier)) E.push(`${w}: tier must be 1, 2 or 3`);
      if (!(Number.isInteger(c.rank) && Number(c.rank) > 0)) E.push(`${w}: rank must be a positive integer`);
      else {
        const r = ranks.get(c.tier) || new Set<unknown>();
        ranks.set(c.tier, r);
        if (r.has(c.rank)) E.push(`${w}: rank ${T(c.rank)} used twice in tier ${T(c.tier)}`);
        else r.add(c.rank);
      }
    }
  }
  for (const f0 of list(ans.functions)) {
    const f = isObj(f0) ? f0 : null;
    if (!f || !str(f.id) || fns.has(f.id)) {
      E.push(`core/functions: function id missing or used twice (${T(f?.id)})`);
      continue;
    }
    fns.set(f.id, f);
    if (!str(f.title)) E.push(`core/functions/${f.id}.json: “title” is required`);
    if (typeof f.category !== 'string' || !FUNCTION_CATEGORIES.has(f.category))
      E.push(`core/functions/${f.id}.json: category must be one of ${[...FUNCTION_CATEGORIES].join(', ')} (D20)`);
  }
  for (const f of fns.values())
    for (const a of list(f.after)) if (!fns.has(T(a))) E.push(`core/functions/${T(f.id)}.json: unknown function “${T(a)}” in after`);
  for (const f0 of list(ans.frames)) {
    const f = isObj(f0) ? f0 : null;
    if (!f || !str(f.id) || frames.has(f.id)) E.push(`core/frames.json: frame id missing or used twice (${T(f?.id)})`);
    else frames.set(f.id, f);
    if (!str(f?.meaning)) E.push(`core/frames.json · ${T(f?.id)}: “meaning” is required`);
  }
  const own = new Map<string, string[]>();
  for (const n0 of list(ans.nodes)) {
    const n = isObj(n0) ? n0 : null,
      w = `core/nodes.json · ${T(n?.id)}`;
    if (!n || !str(n.id)) {
      E.push('core/nodes.json: a node without id');
      continue;
    }
    const nid = n.id;
    if (nodes.has(nid)) E.push(`${w}: node id used twice`);
    nodes.set(nid, n);
    if (!str(n.title)) E.push(`${w}: “title” is required`);
    if (!['core', 'field', 'lesson'].includes(T(n.kind)) || typeof n.kind !== 'string')
      E.push(`${w}: kind must be "core", "field" or "lesson"`);
    if (!list(n.concepts).length && n.kind !== 'lesson') E.push(`${w}: a node needs concepts`);
    if (n.path != null && (typeof n.path !== 'string' || !TYPES.includes(n.path))) E.push(`${w}: path must be one of ${TYPES.join(', ')}`);
    if (n.kind === 'lesson') {
      const fl = n.functions,
        allf = Array.isArray(fl) ? (fl as unknown[]) : isObj(fl) ? Object.values(fl).flat() : [];
      if (isObj(fl))
        for (const k of Object.keys(fl))
          if (k !== '*' && !TYPES.includes(k) && !langs.includes(k))
            E.push(`${w}: functions: “${k}” is not "*", a language type or a course language`);
      if (!allf.length) E.push(`${w}: a lesson needs its grammar (functions)`);
      for (const f of allf) if (!fns.has(T(f))) E.push(`${w}: unknown function “${T(f)}”`);
      if (n.step != null && !(Number.isInteger(n.step) && Number(n.step) >= 0)) E.push(`${w}: step must be a whole number ≥ 0`);
    } else if (n.functions) E.push(`${w}: only lessons have functions`);
    if (n.stage != null && !['foundations', 'core', 'advanced'].includes(T(n.stage)))
      E.push(`${w}: stage must be foundations, core or advanced (D17)`);
    if (n.stage === 'advanced' && !['field', 'grammar', 'lexicon', 'variety', 'text', 'culture'].includes(T(n.family)))
      E.push(`${w}: an advanced module names its family (D17)`);
    for (const x of list(n.langs)) if (!langs.includes(T(x))) E.push(`${w}: “${T(x)}” in langs is not a course language`);
    const ncs = list(n.concepts);
    ncs.forEach((cid0, i) => {
      const cid = T(cid0),
        c = concepts.get(cid);
      if (!c) {
        E.push(`${w}: unknown concept “${cid}”`);
        return;
      }
      if (ncs.indexOf(cid0) !== i) E.push(`${w}: concept “${cid}” listed twice`);
      own.set(cid, [...(own.get(cid) || []), nid]);
      if (n.kind === 'field' && (c.field !== n.field || c.tier !== n.tier))
        E.push(`${w}: concept “${cid}” is ${T(c.field)} tier ${T(c.tier)}, the node is ${T(n.field)} tier ${T(n.tier)}`);
    });
  }
  for (const n of nodes.values())
    for (const p of list(n.prereqs)) if (!nodes.has(T(p))) E.push(`core/nodes.json · ${T(n.id)}: unknown prerequisite “${T(p)}”`);
  for (const [cid, c] of concepts) {
    const o = own.get(cid);
    if (c.pending && o) E.push(`concept ${cid}: is pending but node ${o[0] ?? ''} teaches it: remove "pending"`);
    else if (!c.pending && !o) E.push(`concept ${cid}: is in no node (a meaning not taught yet is "pending": true)`);
  }
  const state = new Map<string, number>();
  const visit = (x: string, path: string[]): void => {
    if (state.get(x) === 1) {
      E.push('core/nodes.json: cycle: ' + [...path, x].join(' → '));
      return;
    }
    if (state.get(x) === 2 || !nodes.has(x)) return;
    state.set(x, 1);
    for (const p of list(nodes.get(x)?.prereqs)) visit(T(p), [...path, x]);
    state.set(x, 2);
  };
  for (const x of nodes.keys()) visit(x, []);
  // additive: a course that has content keeps every node and concept it had
  for (const n of data.nodes || [])
    if (!nodes.has(n.id))
      E.push(`core/nodes.json: node “${n.id}” is missing — the core of a course that has content only grows (progress is kept by its ids)`);
  for (const c of Object.keys(conceptsOf(data))) if (!concepts.has(c)) E.push(`concept ${c}: is missing — concepts are never removed`);
  // the declarations of every language (language.json): from the course, the library, or this answer
  const decl = new Map<string, Rec>();
  const given = isObj(ans.languages) ? ans.languages : {};
  for (const L of langs) {
    const lj = given[L] || (data.langs as Record<string, Partial<PLang> | undefined> | undefined)?.[L]?.language;
    if (!isObj(lj)) {
      E.push(
        `lang/${L}/language.json: missing — give it in "languages" (code, typology, script, dir, tokenJoin, paradigmCells, citationCells, wordFeatures; its catalogue of phenomena comes first, D14)`,
      );
      continue;
    }
    decl.set(L, lj);
    if (given[L]) {
      if (lj.code !== L) E.push(`lang/${L}/language.json: code must be “${L}”`);
      if (!(['ltr', 'rtl'] as unknown[]).includes(lj.dir)) E.push(`lang/${L}/language.json: dir must be "ltr" or "rtl"`);
      if (!(['space', 'none'] as unknown[]).includes(lj.tokenJoin)) E.push(`lang/${L}/language.json: tokenJoin must be "space" or "none"`);
      if (!(TYPES as unknown[]).includes(lj.typology)) E.push(`lang/${L}/language.json: typology must be one of ${TYPES.join(', ')} (D10)`);
      if (!isObj(lj.paradigmCells))
        E.push(`lang/${L}/language.json: paradigmCells is required (the cells every word of a part of speech fills)`);
      if (!isObj(lj.wordFeatures)) E.push(`lang/${L}/language.json: wordFeatures is required (D14, §4.5.1)`);
    }
  }
  for (const L of Object.keys(given)) if (!langs.includes(L)) E.push(`languages.${L}: not a course language`);
  // per language: lessons form one chain, a concept is taught at most once
  for (const [L, lj] of decl) {
    const app = new Set([...nodes.values()].filter(n => nodeApplies(n, L, lj.typology)).map(n => n.id));
    for (const [cid, ns] of own) {
      const m = ns.filter(x => app.has(x));
      if (m.length > 1) E.push(`core/nodes.json · ${L}: concept “${cid}” is taught twice in ${L}: ${m.join(', ')}`);
    }
  }
  const lessons = [...nodes.values()].filter(n => n.kind === 'lesson');
  const ty = ans.typology || data.typology;
  if (lessons.length && !(isObj(ty) && Array.isArray(ty.types) && TYPES.every(t => recs(ty.types).some(x => x.id === t))))
    E.push(
      'core/typology.json: the four language types (isolating, agglutinating, fusional, polysynthetic) are required when the course has lessons',
    );
  // D13: one common order of the subjects — within the course and against the library courses
  if (!E.length) {
    const mineData = {
      course: data.course,
      nodes: ans.nodes as PNode[],
      langs: Object.fromEntries([...decl].map(([L, lj]) => [L, { language: lj, lexicon: {}, grammar: {}, bank: [] }])),
    };
    const paths = coursePaths(mineData, rec.id);
    for (const p of peers) paths.push(...peerPaths(p));
    for (const m of orderConflicts(paths, rec.id + '/'))
      E.push(
        `parallel order (D13): ${m} — a subject common to several paths keeps the same place in all of them (docs/LANGUAGES.md §4.4.3)`,
      );
  }
}

/** Is this answer good for this task? → [problems] (empty: accepted). peers: the library courses (D13). */
export function checkAnswer(
  rec: LangRecord,
  data: LangCourseData,
  task: LangTask,
  ans: unknown,
  { peers = [] }: { peers?: (LangCourseData | null | undefined)[] } = {},
): string[] {
  if (!isObj(ans)) return ['the answer must be ONE JSON object (not a list, not text)'];
  const E = shape(SCHEMA[task.kind], ans);
  if (E.length) return E;
  if (task.kind === KIND.core) {
    checkCore(E, rec, data, ans, peers);
    return E.slice(0, 80);
  }
  if (!(data.nodes || []).length) return ['the course has no core yet: its core task comes first'];
  const code = T(task.lang),
    L = (data.langs as Record<string, Partial<PLang> | undefined> | undefined)?.[code],
    lj = L?.language;
  if (task.kind !== KIND.compare) {
    if (!L) return [`“${code}” is not a language of this course`];
    if (!isObj(lj)) return [`lang/${code}/language.json is missing — the course's core task gives it first`];
  }
  const ljr: Rec = lj || {};
  if (task.kind === KIND.node) {
    const node = (data.nodes || []).find(n => n.id === task.node);
    if (!node) return [`node “${T(task.node)}” is not in the course`];
    if (!nodeApplies(node, code, ljr.typology)) return [`node ${T(task.node)} does not apply to ${code} (path / langs)`];
    const lexicon = ans.lexicon as Rec;
    checkLexemes(E, data, code, T(task.node), lexicon, ljr);
    const lex = lexIndex(
      data,
      code,
      list(lexicon.lexemes)
        .filter(isObj)
        .map((x): [Rec, string] => [x, T(task.node)]),
      T(task.node),
    );
    const grams = isObj(ans.grammar) ? ans.grammar : {};
    for (const [fid, g] of Object.entries(grams)) checkRealization(E, data, code, fid, g, ljr);
    checkBank(E, data, code, ans.bank || [], ljr, { lex, grams, label: `bank/${T(task.node)}.json` });
  } else if (task.kind === KIND.function) {
    checkRealization(E, data, code, T(task.fn), ans.grammar, ljr);
    checkBank(E, data, code, ans.bank || [], ljr, {
      lex: lexIndex(data, code),
      grams: { [T(task.fn)]: ans.grammar },
      fn: T(task.fn),
      label: `bank/${T(task.fn)}.json`,
    });
  } else if (task.kind === KIND.compare) {
    const c = ans.compare as Rec,
      fn = T(task.fn);
    if (c.function !== task.fn) E.push(`compare/${fn}.json: function must be “${fn}”`);
    if (!(data.functions || []).some(f => f.id === task.fn)) E.push(`compare: unknown function “${fn}”`);
    recs(c.rows).forEach((r, i) => {
      const cells = isObj(r.cells) ? r.cells : {},
        ks = Object.keys(cells);
      if (!str(r.aspect)) E.push(`compare/${fn}.json · row ${i + 1}: aspect is required`);
      for (const k of ks) {
        if (!data.course.languages.includes(k)) E.push(`compare/${fn}.json · row ${i + 1}: “${k}” is not a course language`);
        else if (!str(cells[k])) E.push(`compare/${fn}.json · row ${i + 1}: empty cell for ${k}`);
      }
      if (ks.length < 2) E.push(`compare/${fn}.json · row ${i + 1}: at least two languages side by side`);
    });
  } else if (task.kind === KIND.refill) {
    const only = new Set<unknown>([...(task.R || []), ...(task.P || [])]);
    checkBank(E, data, code, ans.bank, ljr, { lex: lexIndex(data, code), fn: T(task.fn), only, label: `bank/refill.json` });
  }
  return E.slice(0, 80);
}

/* ---------- merges: additive, by id ---------- */
const upsert = <X extends Rec>(arr: X[], items: unknown, key = 'id'): X[] => {
  for (const it of list(items) as X[]) {
    const i = arr.findIndex(x => (x as Rec | null | undefined)?.[key] === (it as Rec | null | undefined)?.[key]);
    if (i >= 0) arr[i] = it;
    else arr.push(it);
  }
  return arr;
};
/** Apply a checked answer (mutates data — or, for a library course's refill, the patch — and the record) → a log line. */
export function applyAnswer(
  rec: LangRecord,
  data: LangCourseData,
  task: LangTask,
  ans: Rec,
  { now = clock.now(), patch = null }: { now?: number; patch?: LangPatch | null } = {},
): string | undefined {
  let line: string | undefined,
    log: [string, Rec] | null = null;
  const lang = T(task.lang),
    fn = T(task.fn);
  if (task.kind === KIND.core) {
    upsert(data.fields || [], clone(ans.fields), 'field');
    upsert(data.nodes || [], clone(ans.nodes));
    upsert(data.functions || [], clone(ans.functions));
    upsert(data.frames || [], clone(ans.frames));
    if (ans.typology) data.typology = clone(ans.typology);
    for (const [L, lj] of Object.entries((ans.languages || {}) as Rec)) {
      const X = opt(data.langs[L]);
      if (X) X.language = clone(lj as Rec);
    }
    const p = {
      nodes: list(ans.nodes).length,
      concepts: recs(ans.fields).reduce((a, f) => a + list(f.concepts).length, 0),
      functions: list(ans.functions).length,
      frames: list(ans.frames).length,
    };
    log = ['lc.ui.claudeLog.core', p];
    line = `the core: ${p.nodes} nodes, ${p.concepts} concepts, ${p.functions} grammar points, ${p.frames} frames`;
  } else if (task.kind === KIND.node) {
    const L = data.langs[lang] as PLang,
      node = T(task.node),
      lexicon = ans.lexicon as Rec;
    const f = (L.lexicon[node] = L.lexicon[node] || { lexemes: [], absent: [] });
    f.absent = f.absent || [];
    upsert(f.lexemes, clone(lexicon.lexemes));
    upsert(f.absent, clone(lexicon.absent || []), 'concept');
    for (const [fid, g] of Object.entries((ans.grammar || {}) as Rec)) L.grammar[fid] = clone(g as Rec);
    upsert(L.bank, clone(ans.bank || []));
    const p = {
      node,
      lang: nameOf(lang),
      words: list(lexicon.lexemes).length,
      absent: list(lexicon.absent).length,
      sentences: list(ans.bank).length,
    };
    log = ['lc.ui.claudeLog.node', p];
    line = `${node} in ${nameOf(lang)}: ${p.words} words, ${p.absent} absent, ${p.sentences} sentences`;
  } else if (task.kind === KIND.function) {
    const L = data.langs[lang] as PLang;
    L.grammar[fn] = clone(ans.grammar as Rec);
    upsert(L.bank, clone(ans.bank || []));
    const p = { fn, lang: nameOf(lang), sentences: list(ans.bank).length };
    log = ['lc.ui.claudeLog.function', p];
    line = `${fn} in ${nameOf(lang)}: the realization + ${p.sentences} sentences`;
  } else if (task.kind === KIND.compare) {
    (data.compare = data.compare || {})[fn] = clone(ans.compare);
    const p = { fn, n: data.course.languages.length };
    log = ['lc.ui.claudeLog.compare', p];
    line = `${fn} compared across ${p.n} languages`;
  } else if (task.kind === KIND.refill) {
    if (patch) {
      const P = (patch.langs[lang] = patch.langs[lang] || { bank: [] });
      upsert(P.bank, clone(ans.bank));
      patch.rev = (patch.rev || 0) + 1;
    }
    upsert((data.langs[lang] as PLang).bank, clone(ans.bank));
    const p = { n: list(ans.bank).length, fn, lang: nameOf(lang) };
    log = ['lc.ui.claudeLog.refill', p];
    line = `${p.n} new sentences for ${fn} in ${nameOf(lang)} with the words you know`;
  }
  if (!patch) {
    data.rev = (data.rev || 0) + 1;
    rec.rev = data.rev;
  }
  const t = (rec.tasks || []).find(x => x.id === task.id && isOpen(x));
  if (t) {
    t.status = 'done';
    t.doneAt = iso(now);
    delete t.claimedAt;
  }
  rec.updated = iso(now);
  (rec.log = rec.log || []).push({ t: now, m: '✓ ' + T(line), ...(log ? { k: log[0], p: log[1] } : {}) }); // m: English (the connector, older apps); k, p: the words in the learner's language (NoemaI18n.t(k, p))
  return line;
}
/** The course as it will be once the app has merged the answers waiting in the inbox (the connector works on this). */
export function merged(
  rec: LangRecord,
  data: LangCourseData,
  rows: readonly { key: string; value: unknown }[],
  { peers = [] }: { peers?: (LangCourseData | null | undefined)[] } = {},
): { rec: LangRecord; data: LangCourseData } {
  const r = clone(rec),
    d = clone(data);
  for (const row of [...rows].sort((a, b) => T(a.key).localeCompare(T(b.key)))) {
    let e: unknown;
    try {
      e = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
    } catch {
      continue; // an inbox row that is not JSON is never merged
    }
    const t = byId(r, isObj(e) ? e.task : undefined);
    if (t && isObj(e) && !checkAnswer(r, d, t, e.data, { peers }).length) applyAnswer(r, d, t, e.data as Rec);
  }
  return { rec: r, data: d };
}
export const inboxKey = (cid: string, seq?: string | null): string =>
  `${IN}${cid}:${seq || clock.now().toString(36).padStart(9, '0') + '-' + clock.random().toString(36).slice(2, 6)}`;
export const claimKey = (cid: string, tid: string): string => `${CLAIM}${cid}:${tid}`;

/* ---------- the task as text (the connector, a copied task, the in-app runner) ---------- */
const RULES = `The binding rules (docs/LANGUAGE_RULES.md, D1–D29 — read the whole file: noema_authoring_guide part "languages", or references/LANGUAGE_RULES.md of the skill):
- D19 FIRST — the language is taught through each learner's NATIVE language (docs/language-packs.md): supported natives = ${D19.natives.join(' ')} (the app's UI locales). Every general text you write (summary, blocks, procedure, traps, quiz, seeAlso, facts, word profiles, features.*.none, phenomena) names NO language outside the course and never explains through English grammar ("no ‘do’", "-ing", "is not ‘the’"): it says what the language does (the course languages may be compared; an etymology may name a source language). Every comparison is a contrast note {for, rel: same|similar|different|new|trap, text}: on EVERY grammar page one for each supported native except the page's language and one each for ${D19.groups.join(', ')} (a type note names no language: "If your language …"); a word that invites a comparison gets profile.notes. A note names only its own language (examples in it), the course languages and the point. Translations into the learners' languages (locale facades) are separate tasks.
- R1–R3 (with D19, docs/language-packs.md §2.2–§2.4): R1 the learner sees the comparisons in three sections — "From your languages" (the native's note first, then one per C1/C2 language), "Among the languages you are learning", "From other languages" (folded, every other note) — so every supported native and type gets its note; R2 every note, pitfall, subtlety, fun fact and feeling is STRUCTURED in a Markdown subset: paragraphs separated by a blank line, "- " / "1. " lists for two or more points, **bold** for the one key sentence or word, *italic* for a cited word, an example on its own line starting with "→ "; no headings, links, HTML, tables or code; R3 every word states EVERY parameter of its part of speech declared in wordFeatures (lang/<code>/WORD_PARAMETERS.md is the map, made before any word), the most distinctive first on the word card.
- D1 every gloss, rule text, trap and feedback is written once in the master facade: English (the course's explainLang), neutral (D19); learners read it in their own language through locale facades.
- D3/D5 correctness over speed: every form, gender, plural, vowel mark, tone and fact is grounded (Wiktionary via kaikki.org — tools/lang_refcheck.py —, CC-CEDICT, reference grammars); leave out what you are not sure of; ref.override only with a reason. You never invent an answer key: exercises are made by the app from the paradigms and sentences you store.
- D6 UniMorph cells (N;NOM;SG, V;PRS;3;SG) and Universal Dependencies parts of speech.
- D9 complete thematic word groups that combine with the words already taught (verbs take the nouns taught, adjectives fit them).
- D10/D13 ONE common order of subjects across every language of every course and every language type: a node, grammar function or concept common to several paths keeps the same place in all of them; type- or language-specific grammar goes inside the common step (functions by "*" / type / code) or into an extra node (path, langs) between the common ones — never a different order for one language.
- D14 every word states its language's whole facade: features for every parameter of wordFeatures (a value, or {"none": "<why>"}); several words for one concept each give contrasts (one axis per concept).
- D15 every distinct meaning of a word is its own concept (pending until a node teaches it); a nuance says "of" the sense it belongs to.
- D16 no built-in point of view: texts describe the language itself, never "unlike English / as in Greek"; comparisons go into notes.
- D18 the learner's languages decide what is familiar; the notes they see first are those for their native language and their C1/C2 languages (D19, R1) — notes for other languages of the reference set (fa mr ko fi hu sw lg vi iu …) appear only in the folded "From other languages" section.
- D20 every word used anywhere is in the lexicon with its full facade; sentences for the other aspects may hold up to ⌈30 %⌉ unknown words; every field brings ≥ 2 sentences for every non-vocabulary node before it.
- ar and he forms are stored fully vocalized; zh words give pinyin (syllables separated by spaces), trad, and measure words for nouns.`;

/** A word as the text shows it (any field may be missing: it prints as the old runtime printed it). */
interface WordView {
  id: string;
  lemma: string;
  pos: string;
  gender?: string;
  senses?: string[];
  role?: string;
  forms?: Record<string, string>;
}
const fmtForms = (x: WordView): string => {
  const f = x.forms || {};
  const ks = Object.keys(f);
  return ks.length ? ' {' + ks.map(k => `${k}=${T(f[k])}`).join(', ') + '}' : '';
};
/** The words of a language written so far (before a node in course order when `before` is given): one line each, with all forms. */
export function wordLines(
  data: LangCourseData,
  code: string,
  { before = null, only = null, max = 1500 }: { before?: string | null; only?: ReadonlySet<unknown> | null; max?: number } = {},
): string[] {
  const { out } = topo(data.nodes || []),
    stop = before ? out.indexOf(before) : out.length,
    lines: string[] = [];
  const lexicon = ((data.langs as Record<string, Partial<PLang> | undefined> | undefined)?.[code]?.lexicon || {}) as unknown as Record<
    string,
    { lexemes?: WordView[] } | undefined
  >;
  for (const nid of out.slice(0, stop < 0 ? out.length : stop))
    for (const x of lexicon[nid]?.lexemes || []) {
      if (only && !only.has(x.id)) continue;
      lines.push(
        `${T(x.id)} · ${T(x.lemma)} · ${T(x.pos)}${x.gender ? ' ' + x.gender : ''} · ${(x.senses || []).join(', ') || x.role || ''}${fmtForms(x)}`,
      );
    }
  return lines.length > max ? lines.slice(0, max).concat([`… and ${lines.length - max} more (in the course file)`]) : lines;
}
const nodeLine = (n: PNode, code?: string, typ?: unknown): string =>
  `${T(n.id)} (${T(n.kind)}${n.stage ? ', ' + n.stage : ''}${n.field ? `, ${n.field} tier ${T(n.tier)}` : ''}${n.path ? ', path ' + n.path : ''}${n.langs ? ', only ' + n.langs.join('/') : ''}) — ${T(n.title)}${n.prereqs?.length ? ' · after ' + n.prereqs.join(', ') : ''}${n.kind === 'lesson' ? ' · grammar: ' + (code ? lessonFnsOf(n, code, typ).join(', ') : T(JSON.stringify(n.functions))) : ''} · ${(n.concepts || []).length} concepts`;
export interface LangTaskSpec {
  id: string;
  kind: string;
  title: string;
  system: string;
  prompt: string;
  schema: unknown;
}
/** A task as the text shows it: its fields print as the old runtime printed them (missing → "undefined"). */
type TaskView = LangTask & { lang: string; fn: string; node: string };
/** A grammar page as the texts show it. */
interface PageView extends Rec {
  status?: string;
  summary?: string;
  traps?: unknown;
  evidence?: unknown;
}
/** {id, kind, title, system, prompt, schema} — the prompt says everything but how to deliver the answer. */
export function taskSpec(
  _rec: LangRecord,
  data: LangCourseData,
  task0: LangTask,
  { peers = [], courseUrl = '' }: { peers?: (LangCourseData | null | undefined)[]; courseUrl?: string } = {},
): LangTaskSpec {
  const task = task0 as TaskView;
  const langs = data.langs as Record<string, (Partial<PLang> & { grammar: Record<string, PageView> }) | undefined>;
  const c = data.course,
    code = task.lang,
    lj = code ? langs[code]?.language : null,
    typ = lj?.typology;
  const concepts = conceptsOf(data),
    head = `Course “${c.title}” (${c.id}) · languages: ${c.languages.map(x => `${nameOf(x)} (${x})`).join(', ')} · explanations in ${nameOf(c.explainLang)} (${c.explainLang})${(c.knownLanguages || []).length ? ' · the learner already speaks: ' + (c.knownLanguages || []).join(', ') + ' (familiarity only — texts stay neutral, D19)' : ''}`;
  const system = `You write content for a noema-lite language course (docs/LANGUAGES.md). Correctness first: every form, gender, plural, vowel mark, tone and fact is grounded in reference data. Answer only through the requested JSON structure.`;
  const frames = (data.frames || []).map(f => `${T(f.id)}: ${T(f.meaning)}`).join('\n') || '(none yet)';
  const fnsList = (data.functions || []).map(f => `${f.id} (${f.category}) — ${f.title}`).join('\n') || '(none yet)';
  let title: string,
    what: string,
    ctx = '';
  if (task.kind === KIND.core) {
    title = 'The core of the course: concepts (fields), the node DAG, grammar functions, frames';
    what = `Write the language-neutral core of this course (docs/LANGUAGES.md §4.1–§4.4, §4.7, §4.8): \`fields\` (core/fields/<field>.json each: field, title, subgroups, sources — how the list was made complete —, concepts {id, gloss, subgroup, tier 1–3, rank, wikidata?, pending?}), \`nodes\` (core/nodes.json: the foundations S00–S18 as lessons fd.00–fd.18 with step, stage and functions by "*" / type / language code, then the core lessons and the field branches with tiers; prerequisites; every non-pending concept in exactly one node), \`functions\` (core/functions/<id>.json: id, title, category, level, after), \`frames\` (core/frames.json: id, meaning), \`typology\` (core/typology.json: the four types, when the course has lessons) and \`languages\` (language.json for every course language that has none below).
Depth per language: ${Object.entries(c.defaults?.depth || {})
      .map(([k, v]) => `${k} ${v}`)
      .join(
        ', ',
      )}. Build on the library course: the same node ids, function ids and concept ids for the same subjects, in the same order (D13) — then the check of the parallel order passes. The library course file (with every concept) is ${courseUrl || 'library/languages/<id>/course.pack.js on the noema-lite website'}.`;
    ctx = (opt(peers) || [])
      .map(p => {
        const tp = topo(p?.nodes || []);
        return (
          `### The common order of the library course “${T(p?.course.title)}” (${T(p?.course.id)}) — keep it\n` +
          tp.out.map(id => nodeLine(tp.by.get(id) as PNode)).join('\n') +
          `\nFunctions: ${(p?.functions || []).map(f => f.id).join(', ')}`
        );
      })
      .join('\n\n');
    ctx +=
      `\n\n### The languages\n` +
      c.languages
        .map(
          L =>
            `${L}: ${langs[L]?.language ? `language.json exists (typology ${T(langs[L].language.typology)}) — do not repeat it` : 'NO language.json yet — give it in "languages" (its catalogue of phenomena must exist: library/languages/_phenomena/' + L + '.json, D14)'}`,
        )
        .join('\n');
  } else if (task.kind === KIND.node) {
    const n = (data.nodes || []).find(x => x.id === task.node) || ({ concepts: [] } as unknown as PNode);
    title = `${n.title} (${task.node}) in ${nameOf(code)}`;
    what =
      `Write node ${task.node} in ${nameOf(code)} (${code}): \`lexicon\` = lang/${code}/lexicon/${task.node}.json — a lexeme for every concept of the node (or an "absent" entry with reason and what is said instead), each with id "${code}:<lemma>", lemma, pos, senses (concept ids; every meaning a concept, D15), forms (every cell of paradigmCells for its part of speech; fully vocalized for ar/he), gender, features (the whole facade: every parameter of wordFeatures for its part of speech, a value or {"none": "<why>"} — D14, R3), contrasts when a concept has several words, ref, and its profile (§4.6) — and \`bank\`: sentences (lang/${code}/bank) that combine the new words with the earlier ones (at least 3 per new content word over the course's frames, variants for negation / questions / plural where the functions allow), every token {t, l, f} equal to its paradigm cell, ids "${code}.${task.node}.001"…, gloss in ${nameOf(c.explainLang)}; list in "functions" only grammar a word of the sentence shows (by the realization's evidence). D19: the profiles name no language outside the course (cognates, false friends, "like X" → profile.notes for the supported natives).` +
      (n.kind === 'lesson'
        ? ` This is a lesson: give in \`grammar\` the realization of every function of the lesson in ${code} that is not written yet (${
            lessonFnsOf(n, code, typ)
              .filter(f => !langs[code]?.grammar[f])
              .join(', ') || 'none'
          }) — with its D19 contrast notes.`
        : '');
    ctx = `### The node\n${nodeLine(n, code, typ)}\nConcepts:\n${(n.concepts || []).map(cid => `- ${cid}: ${T(concepts[cid]?.gloss || '')}${concepts[cid]?.subgroup ? ` [${T(concepts[cid].subgroup)}]` : ''}${concepts[cid]?.note ? ` — ${T(concepts[cid].note)}` : ''}`).join('\n')}\n\n### language.json of ${code}\n${JSON.stringify({ typology: lj?.typology, dir: lj?.dir, tokenJoin: lj?.tokenJoin, capitalizeFirst: lj?.capitalizeFirst, vowelMarks: lj?.vowelMarks, paradigmCells: lj?.paradigmCells, citationCells: lj?.citationCells, extraTags: lj?.extraTags, wordFeatures: lj?.wordFeatures })}\n\n### The words of ${code} written before this node (id · lemma · pos · concepts {cell=form})\n${wordLines(data, code, { before: task.node }).join('\n') || '(none yet)'}\n\n### Grammar realized in ${code} (a sentence may list these when a word shows them)\n${
      Object.entries(langs[code]?.grammar || {})
        .map(([fid, g]) => `${fid}: ${g.status}; evidence ${JSON.stringify(g.evidence || {})}`)
        .join('\n') || '(none yet)'
    }`;
  } else if (task.kind === KIND.function) {
    const f: Partial<PFunction> = (data.functions || []).find(x => x.id === task.fn) || {};
    title = `${f.title || task.fn} (${task.fn}) in ${nameOf(code)}`;
    what = `Write the realization of ${task.fn} in ${nameOf(code)}: \`grammar\` = lang/${code}/grammar/${task.fn}.json (function, status realized | periphrastic | absent, summary, blocks, procedure.askYourself, traps, evidence {tags | lemmas | punct, exclude?}, paradigmCells, needs, generators — exercise ids of §6 —, contrast notes for every supported native but ${code} (${D19.natives.filter(x => x !== code).join(' ')}) and ${D19.groups.join(', ')}, D19, each structured (R2: paragraphs, "- " lists, **bold** for the key point, "→ " example lines) — neutral general texts; an absent point says how the language expresses the meaning instead) — and \`bank\`: at least 12 sentences that show it (each lists ${task.fn} in functions and a word of it shows the evidence), made only of words of the lexicon below.`;
    ctx = `### The function\n${JSON.stringify(f)}\n\n### language.json of ${code}\n${JSON.stringify({ typology: lj?.typology, tokenJoin: lj?.tokenJoin, paradigmCells: lj?.paradigmCells, extraTags: lj?.extraTags })}\n\n### The words of ${code} (id · lemma · pos · concepts {cell=form})\n${wordLines(data, code).join('\n') || '(none yet)'}${opt(langs[code]?.grammar)?.[task.fn] ? `\n\n### The realization written so far (improve it, keep what is right)\n${JSON.stringify(langs[code]?.grammar[task.fn])}` : ''}`;
  } else if (task.kind === KIND.compare) {
    const f: Partial<PFunction> = (data.functions || []).find(x => x.id === task.fn) || {};
    title = `${f.title || task.fn} (${task.fn}) across the course languages`;
    what = `Write \`compare\` = compare/${task.fn}.json: {function: "${task.fn}", rows: [{aspect, cells: {<language code>: text}}], notes?} — one row per aspect of the point (form, position, agreement, what it marks, what is absent …), every course language side by side, neutral (D16, D19: no language outside the course), examples in the languages themselves.`;
    ctx = c.languages
      .map(L => {
        const pg = opt(langs[L]?.grammar)?.[task.fn];
        return `### ${nameOf(L)} (${L})\n${pg ? JSON.stringify({ status: pg.status, summary: pg.summary, traps: pg.traps }) : '(not written yet)'}`;
      })
      .join('\n\n');
  } else {
    const f: Partial<PFunction> = (data.functions || []).find(x => x.id === task.fn) || {},
      g: PageView = opt(langs[code]?.grammar)?.[task.fn] || {};
    const only = new Set<unknown>([...(task.R || []), ...(task.P || [])]);
    title = `More sentences for ${f.title || task.fn} in ${nameOf(code)} with the words the learner knows`;
    what = `Write \`bank\`: new sentences (at least 12, more is better, all different) for ${task.fn} in ${nameOf(code)} that use ONLY the learner's known words below (§7.4: requirements ⊆ known) — every sentence lists ${task.fn} in functions and a word of it shows the evidence; tokens {t, l, f} equal to the paradigm cells; new ids "${code}.refill.${task.fn.replace(/^fn\./, '')}.${task.n}.001"…; gloss in ${nameOf(c.explainLang)}; frames from the list (the meaning of a frame may be stretched: the frame groups sentences of one pattern).`;
    ctx = `### The point\n${task.fn}: ${f.title || ''} — ${g.summary || ''}\nevidence: ${JSON.stringify(g.evidence || {})}\nThe learner has ${task.have ?? '?'} usable sentences for it now.\n\n### The learner's known words in ${code} (R: recognized; the ones marked P are also produced)\n${wordLines(
      data,
      code,
      { only },
    )
      .map(l => ((task.P || []).includes(l.split(' · ')[0] ?? '') ? l + ' · P' : l))
      .join('\n')}\n\n### language.json\n${JSON.stringify({ tokenJoin: lj?.tokenJoin, capitalizeFirst: lj?.capitalizeFirst })}`;
  }
  const prompt = `${head}\nTask ${task.id} (${task.kind})\n\n${RULES}\n\n## What to write\n${what}\n\n## The course\nFrames:\n${frames}\n\nGrammar functions:\n${fnsList}\n\n${ctx}`;
  return { id: task.id, kind: task.kind, title, system, prompt, schema: SCHEMA[task.kind] };
}
/** The whole task as text. mode 'connector' (answer with noema_lang_submit) or 'paste' (answer with the JSON only). */
/** files: how Claude gets the course file(s) into its sandbox: [{url, name}] (the first one is unpacked; a library course
    comes as course.pack.js + course.profiles.js; a library course's private patch as patch.json). */

export function taskText(
  rec: LangRecord,
  data: LangCourseData,
  task0: LangTask,
  {
    mode = 'connector',
    files = [],
    peers = [],
    libraryUrl = '',
  }: { mode?: string; files?: { url: string; name: string }[]; peers?: (LangCourseData | null | undefined)[]; libraryUrl?: string } = {},
): string {
  const task = task0 as TaskView;
  const t = taskSpec(rec, data, task, { peers, courseUrl: libraryUrl });
  const folder = `work/lang/${data.course.id}`,
    L = task.lang ? ` --lang ${task.lang}` : '';
  const main = files[0]?.name || 'course.json',
    patch = files.find(f => f.name === 'patch.json');
  const get = files.length
    ? files.map(f => `curl -sSL -o ${f.name} "${f.url}"`).join('\n   ')
    : `(the learner attaches the course file course-${data.course.id}.json to this chat — save it as course.json)`;
  const check = `## Check it before you answer (the noema-pack-builder toolkit: the skill, or noema_get_toolkit)
1. ${get}
2. python3 scripts/lang_course.py unpack ${main} work/lang${patch ? ' --patch patch.json' : ''}        → the course as a folder: ${folder}
3. Write your answer as ONE JSON object to answer.json (the structure below), then
   python3 scripts/lang_course.py apply ${folder} answer.json ${task.id}   (writes it into the folder)
4. python3 scripts/validate_lang.py ${folder}${L} --alone               → fix every ❌ (warnings about nodes not written yet are fine)
${task.kind === KIND.compare || task.kind === KIND.core ? '' : `5. python3 scripts/lang_refcheck.py ${folder}${L}                       → every form against Wiktionary (kaikki.org); explain a deliberate difference in ref.override\n`}6. python3 scripts/lang_course.py answer ${folder} ${task.id} > answer.json   → the answer, read back from the folder`;
  const how =
    mode === 'connector'
      ? `## How to answer\nCall **noema_lang_submit** with course_id "${data.course.id}", task_id "${task.id}" and result_json = the answer (ONE JSON object, no prose, no code fence). It is checked exactly as noema-lite checks it: if it lists problems, fix ALL of them and submit the corrected object again. When it is accepted, call noema_lang_task for the next task.`
      : `## How to answer\nAnswer with exactly ONE JSON object that matches the JSON Schema below — only the JSON, nothing before or after it. The learner pastes it into noema-lite, which checks it; if it lists problems, fix all of them and send the whole corrected object again.`;
  return `# noema-lite language task — ${t.title}\n\n## Your role\n${t.system}\n\n${t.prompt}\n\n${check}\n\n${how}\n\n## JSON Schema of the answer\n${JSON.stringify(t.schema)}\nThe full schema of every file: schemas/noema.lang.v1.schema.json in the toolkit; the contract: references/LANGUAGES.md (§4) and the skill's LANGUAGES.md.`;
}
/** The message the learner pastes into a Claude chat with the connector. */
export function message(rec: LangRecord, { count = 1 }: { count?: number } = {}): string {
  const w = work(rec),
    n = w.queued.length;
  return `Use the noema-lite connector to write my noema-lite language course “${rec.title}” (course_id ${rec.id}): ${n ? `do the next ${count > 1 ? `${Math.min(count, n)} queued tasks` : 'queued task'} (${n} waiting)` : 'see what is left to do'}.\nCall noema_lang_task with course_id "${rec.id}" and follow what it returns — check every answer with the toolkit (validate_lang.py, lang_refcheck.py) before noema_lang_submit; after each accepted answer call noema_lang_task again. Stop after ${count > 1 ? `${count} tasks` : 'one task'} or when it says there is nothing left. Do not ask me questions — choose sensible defaults.`;
}

/** The constants of the queue and the checks (NoemaLang.LANGJOBS). */
export const LANGJOBS = { FORMAT, DATA, PATCH, PACK, IN, CLAIM, LEASE, KIND, SCHEMA, REF, D19 };
