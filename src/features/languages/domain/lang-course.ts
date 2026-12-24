/**
 * Reading a course folder and indexing it (engine/langcore.js: readCourse, course; docs/LANGUAGES.md §4.1, §5): the concepts,
 * the nodes in topological order, every language's words, its form index (every written form → the words it can be) and its
 * sentence bank; the paths by language type (D10) and the languages a learner studies (D21).
 */
import { codePoints, nfc, stripMarks } from './lang-basics.ts';
import type {
  BankSentence,
  Course,
  CourseData,
  CourseHead,
  CourseLang,
  CourseNode,
  FieldFile,
  FormMatch,
  Frame,
  GrammarFile,
  GrammarFunction,
  LangData,
  LanguageFile,
  Lex,
  Lexeme,
  LexiconFile,
  Loose,
  Phenomenon,
  Profile,
  Token,
} from './lang-types.ts';

/** D20: the share of a sentence's words that may be unknown to the learner. */
export const UNKNOWN_SHARE = 0.3;

/** read(rel) → parsed JSON or null; list(relDir) → file names. */
export type ReadJson = (rel: string) => unknown;
export type ListDir = (relDir: string) => string[];

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names the shape a course file has (checked by tools/validate_lang.py)
const obj = <T>(x: unknown): T | null => (x && typeof x === 'object' ? (x as T) : null);

/** What the app needs of a phenomenon (the catalogue keeps more: model, gaps …). */
export const trimPhenomenon = (p: Phenomenon): Phenomenon => ({
  id: p.id,
  title: p.title,
  area: p.area,
  kind: p.kind || 'has',
  typology: p.typology || [],
  what: p.what,
  examples: ((p.examples as unknown[] | undefined) || []).slice(0, 2),
  when: p.when || '',
  notes: p.notes || [],
  ...(p.specific ? { specific: true, alsoIn: p.alsoIn || [], alsoNote: p.alsoNote || '' } : {}),
});

/** Layout: docs/LANGUAGES.md §4.1. */
export function readCourse(read: ReadJson, list: ListDir): CourseData {
  const course = read('course.json') as CourseHead;
  const nodesFile = read('core/nodes.json') as { nodes: CourseNode[] };
  const data: CourseData = {
    course,
    typology: obj<CourseData['typology']>(read('core/typology.json')) || null,
    fields: list('core/fields').map(f => read('core/fields/' + f) as FieldFile),
    nodes: nodesFile.nodes,
    functions: list('core/functions').map(f => read('core/functions/' + f) as GrammarFunction),
    frames: (obj<{ frames?: Frame[] }>(read('core/frames.json')) || {}).frames || [],
    langs: {},
  };
  for (const code of course.languages) {
    const base = `lang/${code}/`,
      lexicon: Record<string, LexiconFile> = {},
      grammar: Record<string, GrammarFile> = {};
    for (const n of data.nodes) {
      const f = read(`${base}lexicon/${n.id}.json`);
      if (f) lexicon[n.id] = f as LexiconFile; // a node without its file is not prepared yet
    }
    for (const f of data.functions) {
      const g = read(`${base}grammar/${f.id}.json`);
      if (g) grammar[f.id] = g as GrammarFile;
    }
    const bank: BankSentence[] = [];
    for (const f of list(`${base}bank`))
      bank.push(...((obj<{ sentences?: BankSentence[] }>(read(`${base}bank/${f}`)) || {}).sentences || []));
    data.langs[code] = {
      language: obj<LanguageFile>(read(base + 'language.json')),
      lexicon,
      grammar,
      bank,
      script: obj<Loose>(read(base + 'script.json')),
      chars: obj<Loose>(read(base + 'chars.json')),
    }; // script modules (§4.9): ar/he letters, zh characters
  }
  const mj = obj<{ items?: Loose[] }>(read('core/media/media.json'));
  if (mj) {
    const media: Record<string, Loose> = {};
    for (const m of mj.items || []) media[String(m.id)] = { file: m.file, alt: m.alt, credit: m.credit, license: m.license, url: m.url };
    data.media = media;
    data.mediaBase = 'core/media/';
  }
  // D16: the shared typological vocabulary, the profiles of the world's languages, the catalogues of the course languages
  const tf = obj<{ features: never }>(read('../_typology/features.json')),
    tl = obj<{ languages: never }>(read('../_typology/languages.json'));
  if (tf && tl)
    data.world = {
      features: tf.features,
      languages: tl.languages,
      phenomena: Object.fromEntries(
        course.languages.map(c => [
          c,
          ((obj<{ phenomena?: Phenomenon[] }>(read(`../_phenomena/${c}.json`)) || {}).phenomena || []).map(trimPhenomenon),
        ]),
      ),
    };
  return data;
}

/* ---------- paths by language type (D10): which nodes apply to which language ---------- */
export const TYPES = ['isolating', 'agglutinating', 'fusional', 'polysynthetic'];
export const applies = (n: CourseNode, code: string, typ: string | null | undefined): boolean =>
  (!n.path || n.path === typ) && (!n.langs || n.langs.includes(code));
/** The grammar a lesson teaches in one language: its list, or "*" + the type's + the language's (§4.4.1). */
export function lessonFunctions(C: Course, code: string, nid: string): string[] {
  const f = C.nodes[nid]?.functions || [];
  if (Array.isArray(f)) return f.slice();
  const out: string[] = [];
  for (const k of ['*', C.lang[code]?.typology, code]) for (const x of f[String(k)] || []) if (!out.includes(x)) out.push(x);
  return out;
}
/** The languages grouped by the path of their type, in course order: [{path, langs}] (D10: a polyglot course moves group by group). */
export function pathGroups(C: Course, langs?: readonly string[] | null): { path: string | null; langs: string[] }[] {
  const out: { path: string | null; langs: string[] }[] = [];
  for (const c of langs || C.languages) {
    const t = C.lang[c]?.typology || null,
      g = out.find(x => x.path === t);
    if (g) g.langs.push(c);
    else out.push({ path: t, langs: [c] });
  }
  return out;
}

/** The stated parameters of a word (features, D14) as plain fields; a parameter stated as {none: why} is left out. */
function featureFields(x: Lexeme): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x.features || {})) if (!(v && typeof v === 'object' && !Array.isArray(v) && 'none' in v)) out[k] = v;
  return out;
}

/* ---------- the indexed course ---------- */
/** D21 — the languages the learner studies in a course: courseLangs ∩ study (a:settings.studyLangs, the learner's answer to
 *  “Which languages do you want to study?”, for every course of the app), else the course's own stored choice (settings.languages,
 *  before D21), else all. → {langs, chosen: the learner answered and this course has one of the answers, none: answered, but none
 *  of the answers is a language of this course (the course then asks)}. */
export function studyLangs(
  courseLangs: readonly string[] | null | undefined,
  study: unknown,
  stored: unknown,
): { langs: string[]; chosen: boolean; none: boolean } {
  const all = [...new Set(courseLangs || [])];
  const own = Array.isArray(stored) ? all.filter(c => (stored as unknown[]).includes(c)) : [];
  if (Array.isArray(study)) {
    const x = all.filter(c => (study as unknown[]).includes(c));
    if (x.length) return { langs: x, chosen: true, none: false };
    return { langs: own.length ? own : all, chosen: false, none: all.length > 0 };
  }
  return { langs: own.length ? own : all, chosen: false, none: false };
}

/** The indexed course. opts.languages (D21): only these course languages are built — the course as a learner who studies them
 *  sees it (every view, generator, session, comparison and bridge then knows only them); C.data stays the whole course and
 *  C.allLanguages lists every language of it. */
export function course(data: CourseData, opts: { languages?: unknown } = {}): Course {
  const want = opts.languages;
  const pick = Array.isArray(want) ? data.course.languages.filter(c => (want as unknown[]).includes(c)) : [];
  const C: Course = {
    data,
    id: data.course.id,
    explainLang: data.course.explainLang || 'en',
    masterLang: data.course.masterLang || data.course.explainLang || 'en',
    languages: (pick.length ? pick : data.course.languages).slice(),
    allLanguages: data.course.languages.slice(),
    concepts: {},
    nodes: {},
    order: [],
    owner: {},
    functions: {},
    frames: {},
    lang: {},
    typology: data.typology || null,
  };
  for (const f of data.fields) for (const c of f.concepts) C.concepts[c.id] = { ...c, field: f.field };
  for (const n of data.nodes) {
    C.nodes[n.id] = n;
    for (const c of n.concepts) C.owner[c] = n.id;
  }
  // topological order (prerequisites first, stable by file order)
  const seen: Record<string, 1> = {};
  const visit = (id: string): void => {
    if (seen[id]) return;
    seen[id] = 1;
    for (const p of C.nodes[id]?.prereqs || []) if (C.nodes[p]) visit(p);
    C.order.push(id);
  };
  data.nodes.forEach(n => {
    visit(n.id);
  });
  for (const f of data.functions) C.functions[f.id] = f;
  for (const f of data.frames) C.frames[f.id] = f;
  for (const code of C.languages) {
    const src = data.langs[code];
    if (!src) throw new TypeError(`no data for the language ${code}`);
    const X: CourseLang = {
      code,
      language: src.language || {},
      typology: (src.language || {}).typology || null,
      lex: {},
      byNode: {},
      byConcept: {},
      absent: {},
      grammar: (src as Partial<LangData>).grammar || {},
      prepared: {},
      applies: {},
      owner: {},
      sentences: [],
      sentenceById: {},
      forms: new Map(),
      prefixes: [],
      maxWord: 1,
      maxWords: 1,
    };
    for (const [nid, n] of Object.entries(C.nodes)) {
      const ap = applies(n, code, X.typology);
      X.applies[nid] = ap;
      if (ap) for (const c of n.concepts) if (!X.owner[c]) X.owner[c] = nid;
      X.prepared[nid] = ap && (!!src.lexicon[nid] || !n.concepts.length) && !(data.course.draft || []).includes(nid); // a node still being written is not offered yet
      const file: LexiconFile = src.lexicon[nid] || { lexemes: [], absent: [] };
      const ids: string[] = (X.byNode[nid] = []);
      for (const x of file.lexemes || []) {
        const lx = { ...featureFields(x), ...x, node: nid } as Lex;
        X.lex[x.id] = lx;
        ids.push(x.id); // the word's facade (features, D14) readable as fields: lx.root, lx.measure …
        for (const s of x.senses || []) (X.byConcept[s] = X.byConcept[s] || []).push(x.id);
      }
      for (const a of file.absent || []) X.absent[a.concept] = a;
    }
    // form index: every form (and the lemma of invariant words) → [{l, f}]; unvocalized spellings too (ar, he)
    const add = (form: unknown, l: string, f: string | null): void => {
      for (const k of new Set([nfc(form), stripMarks(code, form)])) {
        if (!k) continue;
        const arr: FormMatch[] = X.forms.get(k) || [];
        if (!arr.some(m => m.l === l && m.f === f)) arr.push({ l, f });
        X.forms.set(k, arr);
        X.maxWord = Math.max(X.maxWord, codePoints(k).length);
        X.maxWords = Math.max(X.maxWords, k.split(' ').length);
      }
    };
    for (const lx of Object.values(X.lex)) {
      const forms = lx.forms || {};
      if (Object.keys(forms).length) for (const [c, f] of Object.entries(forms)) add(f, lx.id, c);
      else {
        add(lx.lemma, lx.id, null);
        for (const a of lx.alts || []) add(a, lx.id, null);
      }
      for (const [c, f] of Object.entries(lx.plene || {})) add(f, lx.id, c); // he: the full unvocalized spelling (ktiv male)
      if (lx.prefix) for (const p of [lx.lemma, ...(lx.alts || [])]) X.prefixes.push({ t: nfc(p), plain: stripMarks(code, p), l: lx.id }); // וְ and its spellings וּ, וַ …
    }
    X.prefixes.sort((a, b) => b.t.length - a.t.length);
    for (const s of (src.bank as BankSentence[] | undefined) || []) {
      const req = new Set<string>();
      const walk = (ks: readonly Token[]): void => {
        ks.forEach(k => {
          if (k.parts) walk(k.parts);
          else if (!k.p && k.l) req.add(k.l);
        });
      };
      walk(s.tokens || []);
      if ([...req].some(l => !X.lex[l])) continue; // a sentence with a word that is not in the course (yet) is never offered
      const nwords = (s.tokens || []).filter(k => !k.p).length; // words of the sentence (a prefixed word is one word; names count)
      const S = { ...s, req: [...req], nwords, cap: Math.ceil(UNKNOWN_SHARE * nwords) };
      X.sentences.push(S);
      X.sentenceById[s.id] = S;
    }
    C.lang[code] = X;
  }
  return C;
}

/** The word profiles, loaded separately (course.profiles.js: {lexeme id: profile}). */
export function addProfiles(C: Course, map: Readonly<Record<string, Profile>> | null | undefined): number {
  let n = 0;
  for (const X of Object.values(C.lang))
    for (const [id, lx] of Object.entries(X.lex)) {
      const p = map ? map[id] : undefined;
      if (p && !lx.profile) {
        lx.profile = p;
        n++;
      }
    }
  return n;
}
