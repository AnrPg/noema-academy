/**
 * The explanation facades' operations of the Node tools bridge (build/noema-tools.cjs): tools/lang_facade.py is a shim that
 * hands its arguments over through tools/noema_core.py ('lang.facade', <function>, env, …args). One TypeScript source
 * (src/features/languages/domain/facade-*.ts); the files are read and written here (the FacadeTree of the domain).
 *
 * Offsets cross the bridge as Python counts them (code points): a name found in a text, the span of a JSON string value.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  applyEntries,
  asciiStyle,
  collect,
  courseLangs,
  coverage,
  type Entry,
  extract,
  type FacadeEnv,
  type FacadeText,
  type FacadeTree,
  forLocale,
  loadFacade,
  loadRegistry,
  parity,
  parityMd,
  type ParityResult,
  relpath,
  rewrite,
  roundtrip,
  stringSpans,
  tierOf,
  totals,
  writeManifest,
} from '../features/languages/domain/facade-course.ts';
import {
  type Finding,
  findingJson,
  findingLine,
  lint,
  lintFacade,
  namesOf,
  requiredNotes,
  typologyWorld,
} from '../features/languages/domain/facade-lint.ts';
import { glossary, makeTasks, merge, taskInstructions } from '../features/languages/domain/facade-tasks.ts';
import {
  anchored,
  compared,
  exempt,
  GROUP_PREFIXES,
  historic,
  LOCALES,
  localeLang,
  MASTER,
  NameMatcher,
  provenanceOk,
  quoted,
  REQUIRED_GROUPS,
  runKept,
  runs,
  shows,
  starred,
  structure,
  SUPPORTED,
  TEXT_KINDS,
  textHash,
  TYPES,
} from '../features/languages/domain/facade-text.ts';
import { cmpCp, isObj, type Obj, plen, pyThousands } from '../features/languages/domain/py.ts';
import { diskTree } from './noema-tools-lang.ts';

/** the course folders on this disk, writable */
const disk: FacadeTree = {
  ...diskTree,
  write: (p, text) => {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text, 'utf8');
  },
  mkdir: p => void fs.mkdirSync(p, { recursive: true }),
};

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const envOf = (v: unknown): FacadeEnv => {
  const o = isObj(v) ? v : {};
  return { registry: str(o.registry), names: str(o.names), glossary: str(o.glossary) };
};
/** code points ↔ UTF-16 units */
const toCp = (s: string, i: number): number => plen(s.slice(0, i));
const toU16 = (s: string, i: number): number => Array.from(s).slice(0, i).join('').length;

/** a text as Python's Text object carries it (`for_` is `for`) */
const textOut = (t: FacadeText): Obj => ({ ...t });
const textIn = (v: unknown): FacadeText => {
  const o = isObj(v) ? v : {};
  const pair = (x: unknown): [string, string] => (Array.isArray(x) ? [String(x[0] ?? ''), String(x[1] ?? '')] : ['', '']);
  return {
    addr: str(o.addr),
    rec: str(o.rec),
    field: (isObj(o.field) ? o.field : { path: '', kind: '' }) as FacadeText['field'],
    pat: str(o.pat),
    tier: typeof o.tier === 'number' ? o.tier : 3,
    kind: str(o.kind),
    note: o.note === true,
    for: o.for ?? null,
    prov: o.prov === true,
    file: Array.isArray(o.file) ? (o.file as (string | number)[]) : [],
    rel: str(o.rel),
    span: Array.isArray(o.span) ? [Number(o.span[0]), Number(o.span[1])] : [0, 0],
    text: str(o.text),
    facade: pair(o.facade),
    L: strOrNull(o.L),
    ptr: Array.isArray(o.ptr) ? (o.ptr as (string | number)[]) : [],
  };
};
const textsIn = (v: unknown): FacadeText[] => (Array.isArray(v) ? v.map(textIn) : []);
const entriesIn = (v: unknown): Map<string, Entry> =>
  new Map(Object.entries(isObj(v) ? v : {}).map(([k, e]) => [k, (isObj(e) ? e : {}) as Entry]));
const entriesOut = (m: ReadonlyMap<string, Entry>): Obj => Object.fromEntries(m);
const setOrNull = (v: unknown): Set<string> | null => (Array.isArray(v) ? new Set(v.map(String)) : null);

const matchers = new Map<string, NameMatcher>();
function matcher(env: FacadeEnv, loc: string, codes: readonly string[], allow: readonly string[]): NameMatcher {
  const k = JSON.stringify([env.names, loc, codes, allow]);
  let m = matchers.get(k);
  if (!m) matchers.set(k, (m = new NameMatcher(loc, namesOf(disk, env, loc), codes, allow)));
  return m;
}
const parityOut = (r: ParityResult): Obj => ({ ...r });
const now = (): Date => new Date();

/** the functions of tools/lang_facade.py by their Python names: (env, ...args) */
const FACADE: Readonly<Record<string, (env: FacadeEnv, ...a: unknown[]) => unknown>> = {
  constants: () => ({ MASTER, SUPPORTED, LOCALES, TYPES, REQUIRED_GROUPS, GROUP_PREFIXES, TEXT_KINDS }),
  text_hash: (_e, t) => textHash(str(t)),
  locale_lang: (_e, l) => localeLang(strOrNull(l)),
  shows: (_e, l, f) => shows(str(l), f),
  tier_of: (_e, t, l) => tierOf(textIn(t), str(l)),
  /** → the indexes of the texts a locale facade carries */
  for_locale: (_e, ts, l, all) => {
    const xs = textsIn(ts).map((t, i) => ({ ...t, i }));
    return forLocale(xs, str(l), all !== false).map(t => t.i);
  },
  string_spans: (_e, raw) => {
    const r = str(raw);
    return stringSpans(r).map(([p, a, b]) => [p, toCp(r, a), toCp(r, b)]);
  },
  collect: (env, course, langs) => {
    const c = collect(disk, str(course), loadRegistry(disk, env), Array.isArray(langs) ? strs(langs) : null);
    return { texts: c.texts.map(textOut), unreg: c.unreg, dup: c.dup };
  },
  course_langs: (_e, course) => courseLangs(disk, str(course)),
  extract: (env, course, loc, all, out) => {
    const r = extract(disk, str(course), loadRegistry(disk, env), now(), str(loc) || MASTER, all !== false, strOrNull(out));
    return { texts: r.texts.map(textOut), files: [...r.files] };
  },
  load_facade: (_e, course, loc, ts, out) => {
    const r = loadFacade(disk, str(course), str(loc), textsIn(ts), strOrNull(out));
    return { entries: entriesOut(r.entries), man: r.man };
  },
  write_manifest: (_e, course, loc, ts, entries, status, notes, out) =>
    writeManifest(disk, str(course), str(loc), textsIn(ts), entriesIn(entries), status, strs(notes), now(), strOrNull(out)),
  coverage: (_e, ts, entries, loc) => coverage(textsIn(ts), entriesIn(entries), str(loc) || MASTER),
  runs: (_e, t, forms, course, all) => {
    const o = isObj(t) ? t : {};
    return runs(
      { text: str(o.text), L: strOrNull(o.L), kind: str(o.kind) },
      setOrNull(forms),
      setOrNull(course) ?? new Set(),
      setOrNull(all),
    );
  },
  run_kept: (_e, r, text) => runKept(str(r), str(text)),
  starred: (_e, s) => starred(str(s)),
  parity: (env, course, loc, out, write) =>
    parityOut(parity(disk, str(course), str(loc), loadRegistry(disk, env), now(), strOrNull(out), write !== false)),
  parity_md: (_e, res) => parityMd(res as ParityResult, now()),
  names_of: (env, loc) => Object.fromEntries(namesOf(disk, env, str(loc))),
  /** NameMatcher(loc, codes, allow).find(text) → [[code, name, start, end]] (code points) */
  names_find: (env, loc, codes, allow, text) => {
    const s = str(text);
    return matcher(env, str(loc), strs(codes), strs(allow))
      .find(s)
      .map(([c, n, a, b]) => [c, n, toCp(s, a), toCp(s, b)]);
  },
  provenance_ok: (_e, t, a, b) => provenanceOk(str(t), toU16(str(t), Number(a)), toU16(str(t), Number(b))),
  compared: (_e, t, a) => compared(str(t), toU16(str(t), Number(a))),
  quoted: (_e, t, a, b) => quoted(str(t), toU16(str(t), Number(a)), toU16(str(t), Number(b))),
  historic: (_e, t, a, name) => historic(str(t), toU16(str(t), Number(a)), str(name)),
  exempt: (_e, t, a, b, name, codes, prov, own) =>
    exempt(str(t), toU16(str(t), Number(a)), toU16(str(t), Number(b)), str(name), strs(codes), prov === true, strOrNull(own)),
  structure: (_e, s) => structure(strOrNull(s)),
  anchored: (_e, s) => anchored(str(s)),
  lint: (env, course, loc, ts, unreg, langs) =>
    lint(disk, env, str(course), loadRegistry(disk, env), strOrNull(loc), {
      texts: Array.isArray(ts) ? textsIn(ts) : undefined,
      unreg: Array.isArray(unreg) ? unreg.map(u => [String((u as unknown[])[0]), String((u as unknown[])[1])] as const) : undefined,
      langs: Array.isArray(langs) ? strs(langs) : null,
    }),
  lint_facade: (env, course, loc, ts) => lintFacade(disk, env, str(course), str(loc), textsIn(ts)),
  typology_world: (_e, course) => {
    const [p, f, b] = typologyWorld(disk, str(course));
    return [Object.fromEntries(p), [...f], [...b]];
  },
  required_notes: (_e, L) => requiredNotes(str(L)),
  glossary: (env, loc) => glossary(disk, env, str(loc)),
  task_instructions: (env, loc, names) => taskInstructions(disk, env, str(loc), str(names)),
  make_tasks: (env, course, loc, tiers, only, maxChars, out) =>
    makeTasks(
      disk,
      env,
      str(course),
      str(loc),
      loadRegistry(disk, env),
      new Set((Array.isArray(tiers) ? tiers : []).map(Number)),
      strOrNull(only),
      typeof maxChars === 'number' ? maxChars : 12000,
      strOrNull(out),
    ),
  merge: (env, course, loc, files, by) =>
    merge(disk, str(course), str(loc), strs(files), loadRegistry(disk, env), now(), str(by) || 'claude'),
  ascii_style: (_e, raw) => asciiStyle(str(raw)),
  rewrite: (env, course, entries, blank) => rewrite(disk, str(course), entriesIn(entries), loadRegistry(disk, env), blank === true),
  apply_entries: (env, course, entries) => applyEntries(disk, str(course), entriesIn(entries), loadRegistry(disk, env)),
  roundtrip: (env, course) => roundtrip(disk, str(course), loadRegistry(disk, env), now()),
  /** the command line after argparse: {cmd, course, answers, locale, out, …} → {out: printed text, code} */
  cli: (env, args, cwd) => cli(env, isObj(args) ? args : {}, str(cwd) || process.cwd()),
};

/* ---------------------------------------------------------------- the command line (what tools/lang_facade.py prints) */
const pad = (s: string, n: number): string => s + ' '.repeat(Math.max(0, n - plen(s)));
const lpad = (s: string, n: number): string => ' '.repeat(Math.max(0, n - plen(s))) + s;
const SEV_ORDER: Readonly<Record<string, number>> = { error: 0, warn: 1, info: 2 };
const SEV_ICON: Readonly<Record<string, string>> = { error: '❌', warn: '⚠️ ', info: 'ℹ️ ' };

function cli(env: FacadeEnv, a: Obj, cwd: string): { out: string; code: number } {
  const lines: string[] = [],
    P = (...xs: string[]): void => void lines.push(xs.join(' '));
  const rel = (p: string): string => relpath(path.resolve(cwd, p), cwd);
  const course = str(a.course),
    locale = strOrNull(a.locale),
    max = typeof a.max === 'number' ? a.max : 40;
  const reg = loadRegistry(disk, env);
  const done = (code: number): { out: string; code: number } => ({ out: lines.join('\n'), code });
  switch (str(a.cmd)) {
    case 'extract': {
      const { texts, files } = extract(disk, course, reg, now(), locale || MASTER, a.shown_only !== true, strOrNull(a.out));
      const tiers = new Map<number, [number, number]>();
      for (const t of texts) {
        const c = tiers.get(t.tier) ?? [0, 0];
        tiers.set(t.tier, [c[0] + 1, c[1] + plen(t.text)]);
      }
      const parts = [...tiers].sort((x, y) => x[0] - y[0]).map(([k, [n, ch]]) => `tier ${k}: ${n} texts, ${pyThousands(ch)} chars`);
      P(`✅ ${texts.length} texts → ${files.size} facade files (${parts.join(', ')})`);
      for (const p of files.keys()) P('  ', rel(p));
      return done(0);
    }
    case 'parity': {
      const r = parity(disk, course, locale ?? '', reg, now(), strOrNull(a.out), a.no_write !== true);
      const tot = totals(r.tiers),
        n = (k: string): number => tot[k] ?? 0;
      P(
        `${r.ok ? '✅' : '❌'} ${locale ?? ''}: ${n('total')} addresses · done ${n('done')} · stale ${n('stale')} · missing ${n('missing')} · ` +
          `runs broken ${n('broken')} · orphans ${r.orphans.length} · forbidden notes ${r.forbidden.length} · unregistered ${r.unregistered.length}` +
          (r.written ? ` → ${rel(r.written)}` : ''),
      );
      return done(r.ok || a.strict !== true ? 0 : 1);
    }
    case 'lint': {
      const fs_ = lint(disk, env, course, reg, locale);
      const count = (s: string): number => fs_.filter(f => f.sev === s).length;
      if (a.json === true) P(JSON.stringify(fs_.map(findingJson), null, 1));
      else {
        const by = new Map<string, Finding[]>();
        for (const f of fs_) {
          const k = JSON.stringify([f.sev, f.cat]);
          if (!by.has(k)) by.set(k, []);
          by.get(k)?.push(f);
        }
        const keys = [...by.keys()].map(k => JSON.parse(k) as [string, string]);
        keys.sort((x, y) => (SEV_ORDER[x[0]] ?? 0) - (SEV_ORDER[y[0]] ?? 0) || cmpCp(x[1], y[1]));
        for (const [sev, cat] of keys) {
          const xs = by.get(JSON.stringify([sev, cat])) ?? [];
          P(`${SEV_ICON[sev] ?? ''} ${cat}: ${xs.length}`);
          for (const f of xs.slice(0, max)) P('    ', findingLine(f));
          if (xs.length > max) P(`     … ${xs.length - max} more`);
        }
        const base = course.replace(/\/+$/, '').split('/').at(-1) ?? '';
        P(
          `${!count('error') ? '✅' : '❌'} lint ${base}${locale ? ' · ' + locale : ''}: ${count('error')} error(s), ${count('warn')} warning(s), ${count('info')} note(s)`,
        );
      }
      return done(count('error') || (a.strict === true && count('warn')) ? 1 : 0);
    }
    case 'task': {
      const tiers = new Set(
        str(a.tier)
          .split(',')
          .map(x => parseInt(x, 10)),
      );
      const [written, n] = makeTasks(
        disk,
        env,
        course,
        locale ?? '',
        reg,
        tiers,
        strOrNull(a.lang),
        typeof a.max_chars === 'number' ? a.max_chars : 12000,
        strOrNull(a.out),
      );
      P(`✅ ${n} texts to translate → ${written.length} task file(s)`);
      for (const [fn, k, size] of written.slice(0, max)) P(`   ${rel(fn)}  (${k} items, ${pyThousands(size)} chars)`);
      return done(0);
    }
    case 'merge': {
      const [n, bad] = merge(disk, course, locale ?? '', strs(a.answers), reg, now(), str(a.by) || 'claude');
      for (const b of bad.slice(0, max)) P('❌', b);
      P(`${!bad.length ? '✅' : '⚠️ '} merged ${n} text(s) into the ${locale ?? ''} facade; ${bad.length} refused`);
      return done(bad.length ? 1 : 0);
    }
    case 'roundtrip': {
      const [ok, rep] = roundtrip(disk, course, reg, now());
      P((ok ? '✅ ' : '❌ ') + rep);
      return done(ok ? 0 : 1);
    }
    case 'fields': {
      const { texts, unreg, dup } = collect(disk, course, reg);
      const agg = new Map<string, [string, string, number, string, number, number]>();
      for (const t of texts) {
        const kind = t.kind + (t.note ? ' note' : '');
        const k = JSON.stringify([t.rec, t.pat, t.tier, kind]);
        const c = agg.get(k) ?? [t.rec, t.pat, t.tier, kind, 0, 0];
        c[4] += 1;
        c[5] += plen(t.text);
        agg.set(k, c);
      }
      for (const [r, p, tier, kind, n, ch] of agg.values())
        P(`${pad(r, 10)} ${pad(p, 32)} tier ${tier}  ${pad(kind, 11)} ${lpad(String(n), 6)} ${lpad(pyThousands(ch), 9)}`);
      P(`unregistered: ${unreg.length} · duplicate addresses: ${dup.length}`);
      for (const u of unreg.slice(0, max)) P('  ', ...u);
      return done(0);
    }
    default:
      throw new Error(`lang_facade: no command ${JSON.stringify(a.cmd)}`);
  }
}

export const FACADE_OPS: Readonly<Record<string, (...args: unknown[]) => unknown>> = {
  /** a function of tools/lang_facade.py by name: ['lang.facade', 'lint', env, course, …] */
  'lang.facade': (name, env, ...args) => {
    const f = FACADE[str(name)];
    if (!f) throw new Error(`lang_facade: no function ${JSON.stringify(name)} (one of ${Object.keys(FACADE).sort().join(', ')})`);
    return f(envOf(env), ...args);
  },
};
