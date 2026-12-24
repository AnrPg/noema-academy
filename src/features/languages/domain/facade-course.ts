/**
 * The explanation facades of a language course (D19, docs/language-packs.md §3–§4): every learner text of the course files
 * at its address (the field registry src/contracts/schemas/noema.langfacade.fields.json), the master as a facade (extract),
 * a locale facade against the master (parity, PARITY.md), translation tasks and merging their answers, and the round trip
 * of the master (extract → strip → re-apply = byte-identical files). The one source of tools/lang_facade.py; the lint is
 * facade-lint.ts, the text rules facade-text.ts. Pure: the files are read and written through a FacadeTree.
 */
import { textOf } from '../../../kernel/text.ts';
import { basename, type CourseTree, dirname, join } from './course-tree.ts';
import type { Coverage, CoverageByTier } from './facade-coverage.ts';
import { runKept, runs, textHash, TEXT_KINDS, MASTER, shows, WORD } from './facade-text.ts';
import { cmpCp, findall, isObj, type Obj, plen, pyLower, pyRepr, pyStrip, pyThousands, sorted } from './py.ts';

/** A course folder that can also be written (the facade files, PARITY.md, tasks, a merged answer). */
export interface FacadeTree extends CourseTree {
  write(path: string, text: string): void;
  mkdir(path: string): void;
}
/** Where the tools' shared files are: the field registry, the CLDR language names, the translators' glossaries. */
export interface FacadeEnv {
  readonly registry: string;
  readonly names: string;
  readonly glossary: string;
}

/* ---------------------------------------------------------------- the registry */
export interface FieldSpec extends Obj {
  readonly path: string;
  readonly kind: string;
}
export interface RegRecord {
  readonly id: string;
  readonly scope: 'course' | 'phenomena' | 'typology';
  readonly files: string;
  readonly at: string;
  readonly key: string;
  readonly prefix: string;
  readonly facade: string;
  readonly fields: readonly FieldSpec[];
  readonly atT: readonly string[];
  readonly fieldsC: ReadonlyArray<readonly [readonly string[], FieldSpec]>;
}
export interface Registry {
  readonly structural: ReadonlySet<string>;
  readonly records: readonly RegRecord[];
}
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export function registryOf(raw: unknown): Registry {
  const r = isObj(raw) ? raw : {};
  const records = (Array.isArray(r.records) ? r.records : []).filter(isObj).map((x): RegRecord => {
    const fields = (Array.isArray(x.fields) ? x.fields : []).filter(isObj) as FieldSpec[];
    return {
      id: str(x.id),
      scope: str(x.scope) as RegRecord['scope'],
      files: str(x.files),
      at: str(x.at),
      key: str(x.key),
      prefix: str(x.prefix),
      facade: str(x.facade),
      fields,
      atT: str(x.at)
        .split('/')
        .filter(s => s),
      fieldsC: fields.map(f => [str(f.path).split('/'), f] as const),
    };
  });
  return { structural: new Set((Array.isArray(r.structuralKeys) ? r.structuralKeys : []).map(textOf)), records };
}
export function loadRegistry(tree: CourseTree, env: FacadeEnv): Registry {
  const raw = tree.read(env.registry);
  if (raw === null) throw new Error(`${env.registry}: the field registry is missing`);
  return registryOf(JSON.parse(raw));
}

const match = (pat: readonly string[], tail: readonly Seg[]): boolean =>
  pat.length === tail.length && pat.every((p, i) => p === '*' || p === String(tail[i]));

/* ---------------------------------------------------------------- JSON with the span of every string value */
export type Seg = string | number;
const TOK = /"(?:[^"\\]|\\.)*"|[{}[\]:,]|[^\s{}[\]:,"]+/g;
/** [[path, start, end]] of every string VALUE of a JSON text (object keys excluded); path = keys and indexes; UTF-16 indices. */
export function stringSpans(raw: string): [Seg[], number, number][] {
  const out: [Seg[], number, number][] = [];
  const stack: [boolean, Seg | null, boolean][] = []; // frames: [is_obj, key_or_index, want_key]
  TOK.lastIndex = 0;
  for (let m = TOK.exec(raw); m; m = TOK.exec(raw)) {
    const t = m[0],
      c = t.charAt(0),
      top = stack[stack.length - 1];
    if (c === '{') stack.push([true, null, true]);
    else if (c === '[') stack.push([false, 0, false]);
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ':') {
      if (top) top[2] = false;
    } else if (c === ',') {
      if (top) {
        if (top[0]) top[2] = true;
        else top[1] = Number(top[1]) + 1;
      }
    } else if (c === '"') {
      if (top && top[0] && top[2]) top[1] = JSON.parse(t) as string;
      else out.push([stack.map(f => f[1] as Seg), m.index, m.index + t.length]);
    }
  }
  return out;
}

function getAt(obj: unknown, path: readonly Seg[]): unknown {
  let o = obj;
  for (const p of path) {
    if (Array.isArray(o) && typeof p === 'number') o = o[p];
    else if (isObj(o) && typeof p === 'string' && Object.prototype.hasOwnProperty.call(o, p)) o = o[p];
    else return null;
  }
  return o;
}
/** Every [path, value] of obj matching a pattern of keys / '*'. */
function* expand(obj: unknown, pat: readonly string[], pre: Seg[] = []): Generator<[Seg[], unknown]> {
  if (!pat.length) {
    yield [pre, obj];
    return;
  }
  const head = pat[0] ?? '',
    rest = pat.slice(1);
  if (head === '*') {
    if (Array.isArray(obj)) for (let i = 0; i < obj.length; i++) yield* expand(obj[i], rest, [...pre, i]);
    else if (isObj(obj)) for (const [k, v] of Object.entries(obj)) yield* expand(v, rest, [...pre, k]);
  } else if (isObj(obj) && Object.prototype.hasOwnProperty.call(obj, head)) yield* expand(obj[head], rest, [...pre, head]);
}
export const esc = (seg: Seg): string => String(seg).replace(/~/g, '~0').replace(/\//g, '~1');
const pathKey = (p: readonly Seg[]): string => JSON.stringify(p);

/* ---------------------------------------------------------------- the course's texts */
export interface FacadeText {
  readonly addr: string;
  readonly rec: string;
  readonly field: FieldSpec;
  readonly pat: string;
  readonly tier: number;
  readonly kind: string;
  readonly note: boolean;
  readonly for: unknown;
  readonly prov: boolean;
  readonly file: readonly Seg[];
  readonly rel: string;
  /** the span of the JSON string in its file (UTF-16 indices) */
  readonly span: readonly [number, number];
  readonly text: string;
  readonly facade: readonly [string, string];
  readonly L: string | null;
  readonly ptr: readonly Seg[];
}
export const whereOf = (t: Pick<FacadeText, 'rel' | 'addr'>): string => `${t.rel} · ${t.addr}`;

export const libOf = (tree: CourseTree, course: string): string => dirname(tree.abs(course));

/** os.path.relpath(p, base) of two absolute paths */
export function relpath(p: string, base: string): string {
  const a = p.split('/').filter(Boolean),
    b = base.split('/').filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return [...b.slice(i).map(() => '..'), ...a.slice(i)].join('/') || '.';
}

function fnmatch(name: string, pat: string): boolean {
  if (name.startsWith('.') && !pat.startsWith('.')) return false;
  const rx = pat
    .replace(/[\\^$.+()[\]{}|/]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${rx}$`, 's').test(name);
}
/** glob.glob of a pattern with * and ? (sorted by the caller) */
export function glob(tree: CourseTree, pattern: string): string[] {
  const segs = pattern.split('/');
  let found = [segs[0] === '' ? '' : (segs[0] ?? '')];
  for (const seg of segs.slice(1)) {
    const next: string[] = [];
    for (const d of found) {
      if (!/[*?[]/.test(seg)) next.push(d + '/' + seg);
      else for (const n of tree.list(d || '/')) if (fnmatch(n, seg)) next.push(d + '/' + n);
    }
    found = next;
  }
  return found.filter(p => tree.isFile(p) || tree.isDir(p));
}

export function courseLangs(tree: CourseTree, course: string): string[] {
  let c: unknown;
  try {
    const raw = tree.read(join(course, 'course.json'));
    if (raw === null) return [];
    c = JSON.parse(raw);
  } catch {
    return [];
  }
  const ls = isObj(c) && Array.isArray(c.languages) ? c.languages.map(textOf) : [];
  for (const d of sorted(glob(tree, join(course, 'lang', '*')))) {
    const L = basename(d);
    if (tree.isDir(d) && !ls.includes(L)) ls.push(L);
  }
  return ls;
}

export type CourseFile = readonly [scope: string, path: string, rel: string, L: string | null, recs: RegRecord[]];
/** every file a record of the registry covers */
export function courseFiles(tree: CourseTree, course: string, reg: Registry, langs?: readonly string[] | null): CourseFile[] {
  const lib = libOf(tree, course),
    ls = langs && langs.length ? langs : courseLangs(tree, course);
  const found = new Map<string, [string, string, string, string | null, RegRecord[]]>();
  for (const r of reg.records) {
    const base = { course, phenomena: join(lib, '_phenomena'), typology: join(lib, '_typology') }[r.scope];
    const pats: [string, string | null][] = r.files.includes('{L}') ? ls.map(L => [r.files.replaceAll('{L}', L), L]) : [[r.files, null]];
    for (const [pat, L] of pats)
      for (const p of sorted(glob(tree, join(base, pat)))) {
        if (p.includes('/facades/')) continue;
        const key = tree.abs(p);
        if (!found.has(key)) found.set(key, [r.scope, key, relpath(key, lib), L, []]);
        found.get(key)?.[4].push(r);
      }
  }
  return [...found.values()];
}

const facadeName = (r: RegRecord, L: string | null): string => r.facade.replaceAll('{L}', L || '');
function fillKey(tpl: string, obj: unknown, L: string | null): string {
  return tpl.replace(/\{([\p{L}\p{N}_]+)\}/gu, (_m, k: string) => {
    if (k === 'L') return L || '';
    const v = isObj(obj) ? obj[k] : undefined;
    return typeof v === 'string' || (typeof v === 'number' && Number.isInteger(v))
      ? esc(v)
      : typeof v === 'boolean'
        ? v
          ? 'True'
          : 'False'
        : '?';
  });
}

interface Scan {
  readonly texts: FacadeText[];
  readonly unreg: [string, string][];
  readonly raw: string;
}
function instances(obj: unknown, recs: readonly RegRecord[], L: string | null): Map<string, [RegRecord, string][]> {
  const inst = new Map<string, [RegRecord, string][]>(); // prefix path → [(record, key)]
  for (const r of recs)
    for (const [pre, val] of expand(obj, r.atT))
      if (isObj(val)) {
        const k = pathKey(pre);
        if (!inst.has(k)) inst.set(k, []);
        inst.get(k)?.push([r, fillKey(r.key, val, L)]);
      }
  return inst;
}
type Hit = readonly [RegRecord, string, Seg[], FieldSpec, readonly string[]];
function hitOf(inst: Map<string, [RegRecord, string][]>, path: readonly Seg[]): Hit | null {
  for (let k = path.length; k >= 0; k--) {
    for (const [r, key] of inst.get(pathKey(path.slice(0, k))) ?? []) {
      const tail = path.slice(k);
      for (const [pat, f] of r.fieldsC) if (match(pat, tail)) return [r, key, tail, f, pat];
    }
  }
  return null;
}
const isTextKind = (k: string): boolean => (TEXT_KINDS as readonly string[]).includes(k);
const addrOf = (r: RegRecord, key: string, tail: readonly Seg[]): string => `${r.prefix}:${key}/` + tail.map(esc).join('/');

export function scanFile(
  tree: CourseTree,
  reg: Registry,
  scope: string,
  path: string,
  rel: string,
  L: string | null,
  recs: readonly RegRecord[],
  raw0: string | null = null,
  structuralOk = true,
): Scan {
  const raw = raw0 ?? tree.read(path) ?? '';
  const obj = JSON.parse(raw) as unknown;
  const inst = instances(obj, recs, L);
  const texts: FacadeText[] = [],
    unreg: [string, string][] = [];
  for (const [jp, a, b] of stringSpans(raw)) {
    const hit = hitOf(inst, jp);
    if (!hit) {
      const keys = jp.filter((p): p is string => typeof p === 'string');
      if (!(structuralOk && keys.some(p => reg.structural.has(p)))) unreg.push([rel, jp.map(esc).join('/')]);
      continue;
    }
    const [r, key, tail, f, pat] = hit;
    if (!isTextKind(f.kind)) continue;
    const text = JSON.parse(raw.slice(a, b)) as string;
    if (!pyStrip(text)) continue;
    let for_: unknown = null;
    if (f.note) {
      const n = getAt(obj, jp.slice(0, -1));
      for_ = isObj(n) ? (n.for ?? null) : null;
    }
    texts.push({
      addr: addrOf(r, key, tail),
      rec: r.id,
      field: f,
      pat: pat.join('/'),
      tier: typeof f.tier === 'number' ? f.tier : 3,
      kind: f.kind,
      note: !!f.note,
      for: for_,
      prov: !!f.provenance,
      file: jp,
      rel,
      span: [a, b],
      text,
      facade: [scope, facadeName(r, L)],
      L,
      ptr: jp,
    });
  }
  return { texts, unreg, raw };
}

export interface Collected {
  readonly texts: FacadeText[];
  readonly unreg: [string, string][];
  readonly dup: string[];
}
/** Every registered text of a course (with the shared phenomena / typology files) and every unregistered string. */
export function collect(tree: CourseTree, course: string, reg: Registry, langs?: readonly string[] | null): Collected {
  const texts: FacadeText[] = [],
    unreg: [string, string][] = [];
  for (const [scope, path, rel, L, recs] of courseFiles(tree, course, reg, langs)) {
    const s = scanFile(tree, reg, scope, path, rel, L, recs);
    texts.push(...s.texts);
    unreg.push(...s.unreg);
  }
  const seen = new Map<string, number>();
  for (const t of texts) seen.set(t.addr, (seen.get(t.addr) ?? 0) + 1);
  return { texts, unreg, dup: [...seen].filter(([, n]) => n > 1).map(([a]) => a) };
}

/* ---------------------------------------------------------------- facade files */
export function facadeFile(tree: CourseTree, course: string, loc: string, scope: string, name: string, out: string | null = null): string {
  const lib = out || libOf(tree, course),
    cid = basename(tree.abs(course));
  if (scope === 'course') return out ? join(lib, cid, 'facades', loc, name + '.json') : join(course, 'facades', loc, name + '.json');
  if (scope === 'phenomena') return join(lib, '_phenomena', 'facades', loc, name + '.json');
  return join(lib, '_typology', 'facades', loc + '.json');
}
export function manifestPath(tree: CourseTree, course: string, loc: string, out: string | null = null): string {
  const cid = basename(tree.abs(course));
  return out ? join(out, cid, 'facades', loc, 'facade.json') : join(course, 'facades', loc, 'facade.json');
}
export type Entry = Obj & { readonly t?: unknown; readonly src?: unknown };
/** JSON as Python's json.dumps(obj, ensure_ascii=False, indent=1) + a final newline */
export const wjsonText = (obj: unknown): string => JSON.stringify(obj, null, 1) + '\n';

/** address → entry, over every facade file the course's texts can live in (+ the manifest, or null). */
export function loadFacade(
  tree: CourseTree,
  course: string,
  loc: string,
  texts: readonly FacadeText[],
  out: string | null = null,
): { entries: Map<string, Entry>; man: Obj | null } {
  const entries = new Map<string, Entry>(),
    files = new Set<string>();
  for (const t of texts) files.add(facadeFile(tree, course, loc, t.facade[0], t.facade[1], out));
  for (const p of sorted(files)) {
    const raw = tree.read(p);
    if (raw === null) continue;
    let d: unknown;
    try {
      d = JSON.parse(raw);
    } catch (e) {
      throw new Error(`${p}: not valid JSON (${e instanceof Error ? e.message : textOf(e)})`);
    }
    for (const [a, e] of Object.entries(isObj(d) ? d : {})) entries.set(a, { ...(isObj(e) ? e : {}), _file: p });
  }
  const mraw = tree.read(manifestPath(tree, course, loc, out));
  const man = mraw === null ? null : (JSON.parse(mraw) as unknown);
  return { entries, man: isObj(man) ? man : null };
}

/** A note for another language (the folded “From other languages” section, R1) is Tier 3 in a locale facade. */
export const tierOf = (t: Pick<FacadeText, 'note' | 'for' | 'tier'>, loc: string): number =>
  t.note && loc !== MASTER && !shows(loc, t.for) ? 3 : t.tier;
/** The texts a locale facade carries: every text, every note (R1). allNotes=false: only the locale's own notes. */
export const forLocale = <T extends Pick<FacadeText, 'note' | 'for'>>(texts: readonly T[], loc: string, allNotes = true): T[] =>
  texts.filter(t => !t.note || allNotes || shows(loc, t.for));

type Cov = Coverage;
/** {tier: {total, done, stale, missing}} — the tiers of the locale (a note for another language is Tier 3 there, §3.1). The
 *  manifest's coverage, read by the runtime's facadeUsable (lang-native.ts: Tier 1 complete). */
export function coverage(texts: readonly FacadeText[], entries: ReadonlyMap<string, Entry>, loc: string = MASTER): CoverageByTier {
  const cov = new Map<string, Cov>();
  for (const t of texts) {
    const k = String(tierOf(t, loc));
    let c = cov.get(k);
    if (!c) cov.set(k, (c = { total: 0, done: 0, stale: 0, missing: 0 }));
    c.total += 1;
    const e = entries.get(t.addr);
    if (!e) c.missing += 1;
    else if (e.src !== textHash(t.text)) c.stale += 1;
    else c.done += 1;
  }
  return Object.fromEntries([...cov].sort((a, b) => cmpCp(a[0], b[0])));
}

const isoSeconds = (now: Date): string => now.toISOString().replace(/\.\d{3}Z$/, 'Z');
export function writeManifest(
  tree: FacadeTree,
  course: string,
  loc: string,
  texts: readonly FacadeText[],
  entries: ReadonlyMap<string, Entry>,
  status: unknown,
  notes: readonly string[],
  now: Date,
  out: string | null = null,
): Obj {
  const lib = out || libOf(tree, course);
  const files = sorted(new Set(texts.map(t => relpath(facadeFile(tree, course, loc, t.facade[0], t.facade[1], out), lib))));
  const man = {
    format: 'noema.langfacade/v1',
    course: basename(tree.abs(course)),
    locale: loc,
    master: MASTER,
    status,
    coverage: coverage(texts, entries, loc),
    built: isoSeconds(now),
    files,
    notes,
  };
  tree.write(manifestPath(tree, course, loc, out), wjsonText(man));
  return man;
}

/** The master as a facade (all notes unless allNotes=false). → the texts and {file: entries}. */
export function extract(
  tree: FacadeTree,
  course: string,
  reg: Registry,
  now: Date,
  loc: string = MASTER,
  allNotes = true,
  out: string | null = null,
): { texts: FacadeText[]; files: Map<string, Record<string, Entry>> } {
  if (loc !== MASTER) throw new Error(`extract writes the master (${MASTER}); a locale facade is made by translation tasks (task / merge)`);
  const c = collect(tree, course, reg);
  if (c.dup.length) throw new Error(`two texts with one address (the registry key is not unique): ${pyRepr(c.dup.slice(0, 5))}`);
  const texts = forLocale(c.texts, loc, allNotes);
  const files = new Map<string, Record<string, Entry>>();
  for (const t of texts) {
    const p = facadeFile(tree, course, loc, t.facade[0], t.facade[1], out);
    if (!files.has(p)) files.set(p, {});
    const d = files.get(p);
    if (d) d[t.addr] = { t: t.text, src: textHash(t.text), by: 'extract' };
  }
  for (const [p, d] of files) tree.write(p, wjsonText(d));
  const entries = new Map<string, Entry>();
  for (const d of files.values()) for (const [a, e] of Object.entries(d)) entries.set(a, e);
  writeManifest(tree, course, loc, texts, entries, 'on', allNotes ? ['*'] : sorted(['en', 'type:*', 'branch:*', 'family:*']), now, out);
  return { texts, files };
}

/** Every form and lemma of the lexicon of L, lowercased (to recognise a table cell written in L). */
export function langForms(tree: CourseTree, course: string, L: string): Set<string> {
  const out = new Set<string>();
  for (const p of glob(tree, join(course, 'lang', L, 'lexicon', '*.json'))) {
    let d: unknown;
    try {
      d = JSON.parse(tree.read(p) ?? '');
    } catch {
      continue;
    }
    const lx = isObj(d) && Array.isArray(d.lexemes) ? d.lexemes : [];
    for (const x of lx) {
      if (!isObj(x)) continue;
      const forms = isObj(x.forms) ? Object.values(x.forms) : [];
      for (const v of [x.lemma, ...forms]) if (typeof v === 'string') for (const w of findall(WORD, v)) out.add(pyLower(w));
    }
  }
  return out;
}

/* ---------------------------------------------------------------- parity */
type Counter = Record<string, number>;
export interface ParityResult {
  locale: string;
  course: string;
  addresses: number;
  tiers: Record<string, Counter>;
  files: Record<string, Counter>;
  fields: Record<string, Counter>;
  chars: Record<string, number>;
  orphans: string[];
  forbidden: string[];
  unregistered: [string, string][];
  duplicates: string[];
  problems: [string, string, string[] | null][];
  ok: boolean;
  written?: string;
}
const bump = (bucket: Record<string, Counter>, k: string, st: string): void => {
  const c = (bucket[k] ??= {});
  c[st] = (c[st] ?? 0) + 1;
  c.total = (c.total ?? 0) + 1;
};
export function parity(
  tree: FacadeTree,
  course: string,
  loc: string,
  reg: Registry,
  now: Date,
  out: string | null = null,
  write = true,
): ParityResult {
  const { texts, unreg, dup } = collect(tree, course, reg);
  const { entries, man } = loadFacade(tree, course, loc, texts, out);
  const notes = man ? man.notes : undefined;
  const allNotes = !man || notes == null || (Array.isArray(notes) && notes.length === 1 && notes[0] === '*'); // R1: every facade carries every note
  const want = forLocale(texts, loc, allNotes);
  const byAddr = new Map(texts.map(t => [t.addr, t]));
  const langs = courseLangs(tree, course);
  const forms = new Map(langs.map(L => [L, langForms(tree, course, L)]));
  const allForms = new Set<string>();
  for (const s of forms.values()) for (const w of s) allForms.add(w);
  const clangs = new Set(langs);
  const rows: [FacadeText, string, string[] | null][] = [];
  for (const t of want) {
    const e = entries.get(t.addr);
    if (!e) {
      rows.push([t, 'missing', null]);
      continue;
    }
    if (e.src !== textHash(t.text)) {
      rows.push([t, 'stale', null]);
      continue;
    }
    const tr = typeof e.t === 'string' ? e.t : '';
    const lost = runs(t, (t.L ? forms.get(t.L) : null) ?? null, clangs, forms.size ? allForms : new Set()).filter(r => !runKept(r, tr));
    rows.push([t, lost.length ? 'broken' : 'done', lost]);
  }
  const orphans = sorted([...entries.keys()].filter(a => !byAddr.has(a)));
  const forbidden = sorted(
    [...entries.keys()].filter(a => {
      const t = byAddr.get(a);
      return t && t.note && !allNotes && !shows(loc, t.for);
    }),
  );
  const res: ParityResult = {
    locale: loc,
    course: basename(tree.abs(course)),
    addresses: want.length,
    tiers: {},
    files: {},
    fields: {},
    chars: {},
    orphans,
    forbidden,
    unregistered: unreg,
    duplicates: dup,
    problems: rows.filter(([, st]) => st !== 'done').map(([t, st, lost]) => [t.addr, st, lost]),
    ok: false,
  };
  for (const [t, st] of rows) {
    const fl = relpath(facadeFile(tree, course, loc, t.facade[0], t.facade[1], out), out || libOf(tree, course));
    const tier = String(tierOf(t, loc));
    bump(res.tiers, tier, st);
    bump(res.files, fl, st);
    bump(res.fields, `${t.rec}:${t.pat}`, st);
    res.chars[tier] = (res.chars[tier] ?? 0) + plen(t.text);
  }
  res.ok = !res.problems.length && !orphans.length && !forbidden.length && !unreg.length && !dup.length;
  if (write) {
    const p = join(dirname(manifestPath(tree, course, loc, out)), 'PARITY.md');
    tree.write(p, parityMd(res, now));
    res.written = p;
  }
  return res;
}

export const totals = (tiers: Readonly<Record<string, Counter>>): Counter => {
  const tot: Counter = {};
  for (const c of Object.values(tiers)) for (const [k, v] of Object.entries(c)) tot[k] = (tot[k] ?? 0) + v;
  return tot;
};
const n0 = (c: Counter, k: string): number => c[k] ?? 0;
const sortedEntries = <T>(o: Readonly<Record<string, T>>): [string, T][] => Object.entries(o).sort((a, b) => cmpCp(a[0], b[0]));

export function parityMd(res: ParityResult, now: Date, limit = 60): string {
  const table = (title: string, bucket: Readonly<Record<string, Counter>>): string[] => [
    `### ${title}`,
    '',
    '| | total | done | stale | missing | runs broken |',
    '|---|---:|---:|---:|---:|---:|',
    ...sortedEntries(bucket).map(
      ([k, c]) => `| ${k} | ${n0(c, 'total')} | ${n0(c, 'done')} | ${n0(c, 'stale')} | ${n0(c, 'missing')} | ${n0(c, 'broken')} |`,
    ),
    '',
  ];
  const tot = totals(res.tiers);
  const L = [
    `# Facade parity — ${res.course} · ${res.locale}`,
    '',
    `Made by \`python3 tools/lang_facade.py parity ${res.course} --locale ${res.locale}\` ` +
      `(${now.toISOString().slice(0, 10)}). Contract: docs/language-packs.md §3.`,
    '',
    `**${n0(tot, 'total')} addresses** · done ${n0(tot, 'done')} · stale ${n0(tot, 'stale')} · missing ${n0(tot, 'missing')} · target-language runs broken ${n0(tot, 'broken')} · ` +
      `orphans ${res.orphans.length} · notes it cannot show ${res.forbidden.length} · unregistered text fields ${res.unregistered.length} · ` +
      `duplicate addresses ${res.duplicates.length} — **${res.ok ? 'OK' : 'NOT OK'}**`,
    '',
    'Characters of the master per tier: ' +
      sortedEntries(res.chars)
        .map(([k, v]) => `tier ${k}: ${pyThousands(v)}`)
        .join(' · '),
    '',
    ...table('Per tier', res.tiers),
    ...table('Per file (language)', res.files),
    ...table('Per field', res.fields),
  ];
  if (res.problems.length) {
    L.push(`### Problems (first ${limit})`, '');
    for (const [a, st, lost] of res.problems.slice(0, limit))
      L.push(
        `* \`${a}\` — ${st}` +
          (lost && lost.length
            ? `: lost ${lost
                .slice(0, 5)
                .map(x => pyRepr(x))
                .join(', ')}`
            : ''),
      );
    L.push('');
  }
  const lists: [string, string[]][] = [
    ['Orphans (address not in the master)', res.orphans],
    ['Notes this locale cannot show', res.forbidden],
    ['Unregistered text fields', res.unregistered.map(([a, b]) => `${a} ${b}`)],
    ['Duplicate addresses', res.duplicates],
  ];
  for (const [title, xs] of lists)
    if (xs.length) L.push(`### ${title} (${xs.length})`, '', ...xs.slice(0, limit).map(x => `* \`${x}\``), '');
  return L.join('\n');
}

/* ---------------------------------------------------------------- round trip (strip → apply) */
/** Was this JSON written with ensure_ascii (non-ASCII letters as \u escapes)? */
export const asciiStyle = (raw: string): boolean => !/[^\x00-\x7f]/.test(raw) && /\\u[0-9a-fA-F]{4}/.test(raw);
/** Python's json.dumps of a string (ensure_ascii: every non-ASCII UTF-16 unit as a \u escape) */
export function pyDumps(s: string, ascii: boolean): string {
  const j = JSON.stringify(s);
  return ascii ? j.replace(/[\u0080-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) : j;
}

/** Write the facade's texts (or empty strings) into the course files at their addresses, keeping every other byte.
 *  styles: filled with {path: ensure_ascii} of every file written (applyEntries uses it to restore the same escapes). */
export function rewrite(
  tree: FacadeTree,
  course: string,
  entries: ReadonlyMap<string, Entry>,
  reg: Registry,
  blank = false,
  styles: Map<string, boolean> | null = null,
): number {
  let changed = 0;
  for (const [scope, path, rel, L, recs] of courseFiles(tree, course, reg)) {
    const { texts, raw } = scanFile(tree, reg, scope, path, rel, L, recs);
    const asc = asciiStyle(raw);
    styles?.set(path, asc);
    const parts: string[] = [];
    let last = 0;
    for (const t of [...texts].sort((x, y) => x.span[0] - y.span[0])) {
      const e = entries.get(t.addr);
      if (!e) continue;
      const [a, b] = t.span;
      parts.push(raw.slice(last, a), blank ? '""' : pyDumps(str(e.t), asc));
      last = b;
    }
    if (!parts.length) continue;
    parts.push(raw.slice(last));
    const nw = parts.join('');
    if (nw !== raw) {
      tree.write(path, nw);
      changed += 1;
    }
  }
  return changed;
}

/** Put texts back at addresses whose value is now an empty string (after strip). */
export function applyEntries(
  tree: FacadeTree,
  course: string,
  entries: ReadonlyMap<string, Entry>,
  reg: Registry,
  styles: ReadonlyMap<string, boolean> | null = null,
): number {
  let changed = 0;
  for (const [, path, , L, recs] of courseFiles(tree, course, reg)) {
    const raw = tree.read(path) ?? '';
    const inst = instances(JSON.parse(raw), recs, L);
    const asc = styles?.get(path) ?? asciiStyle(raw);
    const parts: string[] = [];
    let last = 0;
    for (const [jp, a, b] of stringSpans(raw)) {
      if (raw.slice(a, b) !== '""') continue;
      const hit = hitOf(inst, jp);
      if (!hit) continue;
      const e = entries.get(addrOf(hit[0], hit[1], hit[2]));
      if (e) {
        parts.push(raw.slice(last, a), pyDumps(str(e.t), asc));
        last = b;
      }
    }
    if (!parts.length) continue;
    parts.push(raw.slice(last));
    tree.write(path, parts.join(''));
    changed += 1;
  }
  return changed;
}

/** A tree whose writes stay in memory (the round trip works on a copy of the course, as the Python tool did). */
export class MemoryOverlay implements FacadeTree {
  private readonly mem = new Map<string, string>();
  private readonly base: CourseTree;
  constructor(base: CourseTree) {
    this.base = base;
  }
  read(p: string): string | null {
    const k = this.base.abs(p);
    return this.mem.has(k) ? (this.mem.get(k) ?? null) : this.base.read(p);
  }
  isFile(p: string): boolean {
    return this.mem.has(this.base.abs(p)) || this.base.isFile(p);
  }
  isDir(p: string): boolean {
    const k = this.base.abs(p) + '/';
    return this.base.isDir(p) || [...this.mem.keys()].some(m => m.startsWith(k));
  }
  list(p: string): string[] {
    const k = this.base.abs(p) + '/',
      names = new Set(this.base.list(p));
    for (const m of this.mem.keys()) if (m.startsWith(k)) names.add(m.slice(k.length).split('/')[0] ?? '');
    return [...names];
  }
  abs(p: string): string {
    return this.base.abs(p);
  }
  write(p: string, text: string): void {
    this.mem.set(this.base.abs(p), text);
  }
  mkdir(): void {
    /* folders exist as soon as a file is written into them */
  }
}

/** Copy the course (+ _phenomena, _typology) → extract the master → strip → apply → compare bytes. → [ok, report]. */
export function roundtrip(base: CourseTree, course: string, reg: Registry, now: Date): [boolean, string] {
  const tree = new MemoryOverlay(base);
  const lib = libOf(tree, course);
  const filesBefore = new Map(courseFiles(tree, course, reg).map(([, p]) => [p, tree.read(p) ?? ''] as const));
  const out = join(lib, '.facade-roundtrip');
  const { texts, files } = extract(tree, course, reg, now, MASTER, true, out);
  const entries = new Map<string, Entry>();
  for (const d of files.values()) for (const [a, e] of Object.entries(d)) entries.set(a, e);
  const styles = new Map<string, boolean>();
  const nStrip = rewrite(tree, course, entries, reg, true, styles);
  const left = collect(tree, course, reg).texts;
  const nApply = applyEntries(tree, course, entries, reg, styles);
  const diff = [...filesBefore].filter(([p, raw]) => tree.read(p) !== raw).map(([p]) => relpath(p, lib));
  const ok = !diff.length && !left.length;
  const rep =
    `${texts.length} texts in ${filesBefore.size} files · stripped ${nStrip} files (left non-empty: ${left.length}) · ` +
    `re-applied ${nApply} files · byte-identical: ${!diff.length ? 'yes' : 'NO — ' + diff.slice(0, 5).join(', ')}`;
  return [ok, rep];
}
