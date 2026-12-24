/**
 * The lint of the explanation facades (D19, docs/language-packs.md §2–§4): every text field registered; general texts name
 * no language outside the course (the exemptions of facade-text.ts); no English-anchored explanation; notes name only their
 * own language, a type note none; every grammar page has the required notes; R2: notes and comparison-like texts use the
 * structured Markdown subset (warnings). With a locale: the facade's texts too. The one source of `tools/lang_facade.py
 * lint`, run by tools/validate_lang.py and tools/lang_course.py.
 */
import { join } from './course-tree.ts';
import {
  collect,
  courseFiles,
  courseLangs,
  type FacadeEnv,
  type FacadeText,
  libOf,
  loadFacade,
  type Registry,
  whereOf,
} from './facade-course.ts';
import {
  anchored,
  compared,
  exempt,
  isGroup,
  isSupported,
  type LangNames,
  MASTER,
  NameMatcher,
  REQUIRED_GROUPS,
  structure,
  SUPPORTED,
  TYPES,
} from './facade-text.ts';
import type { CourseTree } from './course-tree.ts';
import { finditer, isObj, type Obj, pyStr, pyStrip, sorted } from './py.ts';

export interface Finding {
  readonly sev: 'error' | 'warn' | 'info';
  readonly cat: string;
  readonly where: string;
  readonly msg: string;
}
export const findingLine = (f: Finding): string => `${f.where}: ${f.msg}`;
export const findingJson = (f: Finding): Obj => ({ severity: f.sev, category: f.cat, where: f.where, message: f.msg });

/** code → name of the language in a locale: tools/i18n/langnames/<locale>.json (an empty map when there is none) */
export function namesOf(tree: CourseTree, env: FacadeEnv, loc: string): LangNames {
  const raw = tree.read(join(env.names, loc + '.json'));
  const d = raw === null ? {} : (JSON.parse(raw) as unknown);
  return new Map(Object.entries(isObj(d) ? d : {}).map(([k, v]) => [k, pyStr(v)]));
}

/** [profiles {code: entry}, families, branches] of _typology/languages.json */
export function typologyWorld(tree: CourseTree, course: string): [Map<string, Obj>, Set<string>, Set<string>] {
  let ls: Obj[];
  try {
    const d = JSON.parse(tree.read(join(libOf(tree, course), '_typology', 'languages.json')) ?? '') as unknown;
    if (!isObj(d) || !Array.isArray(d.languages)) return [new Map<string, Obj>(), new Set<string>(), new Set<string>()];
    ls = d.languages.filter(isObj);
  } catch {
    return [new Map<string, Obj>(), new Set<string>(), new Set<string>()];
  }
  const s = (v: unknown): string => (typeof v === 'string' ? v : '');
  return [
    new Map(ls.map(x => [s(x.code), x])),
    new Set(ls.map(x => s(x.family)).filter(Boolean)),
    new Set(ls.filter(x => s(x.branch)).map(x => pyStrip(s(x.branch).replace(/\s*\([^]*/u, '')))),
  ];
}

/** The `for` values every grammar page of language L must carry (top-level notes, §2.1). */
export const requiredNotes = (L: string): string[] => [...SUPPORTED.filter(c => c !== L), ...REQUIRED_GROUPS];

const STRUCTURED_LISTS = ['pitfalls', 'subtleties', 'funFacts'];

export interface LintInput {
  readonly texts?: readonly FacadeText[] | undefined;
  readonly unreg?: readonly (readonly [string, string])[] | undefined;
  readonly langs?: readonly string[] | null;
}
/** → [Finding]. sev: error (the registry) | warn (the D19 content rules) | info. */
export function lint(
  tree: CourseTree,
  env: FacadeEnv,
  course: string,
  reg: Registry,
  loc: string | null = null,
  given: LintInput = {},
): Finding[] {
  let texts: readonly FacadeText[], unreg: readonly (readonly [string, string])[], dup: readonly string[];
  if (given.texts === undefined) ({ texts, unreg, dup } = collect(tree, course, reg, given.langs));
  else [texts, unreg, dup] = [given.texts, given.unreg ?? [], []];
  const langs = given.langs && given.langs.length ? [...given.langs] : courseLangs(tree, course);
  const out: Finding[] = [];
  const F = (sev: Finding['sev'], cat: string, where: string, msg: string): void => void out.push({ sev, cat, where, msg });
  for (const [rel, ptr] of unreg)
    F(
      'error',
      'registry',
      rel,
      `${ptr}: a text field not in src/contracts/schemas/noema.langfacade.fields.json — register it with its kind`,
    );
  for (const a of dup) F('error', 'registry', a, 'two texts with one address');
  const [profiles, families, branches] = typologyWorld(tree, course);
  const en = new NameMatcher('en', namesOf(tree, env, 'en'), langs);
  for (const t of texts) {
    const segs = t.pat.split('/');
    if (
      t.note ||
      t.field.structured ||
      (segs.length >= 2 && STRUCTURED_LISTS.includes(segs[segs.length - 2] ?? '')) ||
      t.pat.endsWith('profile/feeling')
    )
      for (const [cat, msg] of structure(t.text)) F('warn', cat, whereOf(t), msg); // R2: a structured Markdown subset
    if (t.note) {
      const f = typeof t.for === 'string' ? t.for : '';
      if (f.startsWith('type:')) {
        if (!(TYPES as readonly string[]).includes(f.slice(5))) F('warn', 'note-for', whereOf(t), `unknown type “${f.slice(5)}”`);
      } else if (f.startsWith('branch:')) {
        if (branches.size && !branches.has(f.slice(7)))
          F('warn', 'note-for', whereOf(t), `unknown branch “${f.slice(7)}” (branches of _typology/languages.json)`);
      } else if (f.startsWith('family:')) {
        if (families.size && !families.has(f.slice(7))) F('warn', 'note-for', whereOf(t), `unknown family “${f.slice(7)}”`);
      } else if (!isSupported(f)) {
        F(
          'info',
          'note-source',
          whereOf(t),
          `a note for “${f}” (not a supported native): shown only in the folded “From other languages” section (R1)`,
        );
        continue; // not a learner's native: its names are not linted
      }
      const own = profiles.has(f) || isSupported(f) ? f : null;
      const names = en.find(t.text).filter(n => (own === null || n[0] !== own) && !exempt(t.text, n[2], n[3], n[1], langs, false, f));
      if (names.length) {
        const what = isGroup(f)
          ? 'a type / branch / family note names no language'
          : `a note for ${f} names only its own language and the course languages`;
        F('warn', 'note-names', whereOf(t), `${what}: ${sorted(new Set(names.map(n => n[1]))).join(', ')}`);
      }
      continue;
    }
    let names = en.find(t.text).filter(n => !exempt(t.text, n[2], n[3], n[1], langs, t.prov || segs[segs.length - 1] === 'use'));
    if (t.kind === 'gloss') names = names.filter(n => compared(t.text, n[2])); // a gloss may BE about a language: only a comparison counts
    if (names.length)
      F(
        'warn',
        'names',
        whereOf(t),
        `names a language outside the course (${sorted(new Set(names.map(n => n[1]))).join(', ')}): a comparison goes into a note for that language (profile.notes / notes), the general text says what the language does`,
      );
    if (t.kind !== 'gloss') for (const msg of anchored(t.text)) F('warn', 'anchored', whereOf(t), msg); // an explanation must not lean on English grammar
  }
  // required notes on every grammar page (top-level notes)
  for (const [, path, rel, L, recs] of courseFiles(tree, course, reg, langs)) {
    if (!recs.some(r => r.id === 'grammar')) continue;
    let g: unknown;
    try {
      g = JSON.parse(tree.read(path) ?? '');
    } catch {
      continue;
    }
    const gd = isObj(g) ? g : {};
    const key = `g:${L ?? ''}:${pyStr(gd.function ?? null)}`;
    const have = new Set(
      (Array.isArray(gd.notes) ? gd.notes : [])
        .filter(isObj)
        .filter(n => typeof n.text === 'string' && pyStrip(n.text) !== '')
        .map(n => n.for),
    );
    const miss = requiredNotes(L ?? '').filter(c => !have.has(c));
    if (miss.length) F('warn', 'required', `${rel} · ${key}`, `required notes missing (D19): ${miss.join(', ')}`);
  }
  if (loc && loc !== MASTER) out.push(...lintFacade(tree, env, course, loc, texts));
  return out;
}

export function lintFacade(tree: CourseTree, env: FacadeEnv, course: string, loc: string, texts: readonly FacadeText[]): Finding[] {
  const out: Finding[] = [];
  const { entries } = loadFacade(tree, course, loc, texts);
  if (!entries.size) return [{ sev: 'info', cat: 'facade', where: loc, msg: 'no facade for this locale yet' }];
  const byAddr = new Map(texts.map(t => [t.addr, t]));
  const langs = courseLangs(tree, course);
  const nmAll = new NameMatcher(loc, namesOf(tree, env, loc), langs);
  const en = new NameMatcher('en', namesOf(tree, env, 'en'), langs);
  for (const [a, e] of entries) {
    const t = byAddr.get(a);
    if (!t) continue;
    const named = new Set<string | undefined>();
    if (en.loose)
      for (const m of finditer(en.loose, t.text)) {
        // the languages the master text names (its own lint judges them): the translation names them too
        const n = m[1] ?? '';
        named.add(en.code.get(n));
        for (const w of n.split(/\s+/)) if (en.code.get(w)) named.add(en.code.get(w)); // Ancient Greek, Ottoman Turkish: also the language the stage is of
      }
    const tr = typeof e.t === 'string' ? e.t : '';
    if (t.note) {
      const th = typeof t.for === 'string' && isGroup(t.for) ? nmAll.find(tr).filter(n => !named.has(n[0] ?? undefined)) : [];
      if (th.length)
        out.push({
          sev: 'warn',
          cat: 'facade-names',
          where: a,
          msg: 'a type note names a language: ' + sorted(new Set(th.map(n => n[1]))).join(', '),
        });
      continue;
    }
    const hits = t.prov ? [] : nmAll.find(tr).filter(n => !named.has(n[0] ?? undefined)); // provenance in another language cannot be judged by cue words; the master's lint decides
    if (hits.length)
      out.push({
        sev: 'warn',
        cat: 'facade-names',
        where: a,
        msg: `names a language outside the course in a general text: ${sorted(new Set(hits.map(n => n[1]))).join(', ')}`,
      });
  }
  return out;
}
