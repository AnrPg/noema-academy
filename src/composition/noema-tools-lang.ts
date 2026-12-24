/**
 * The language courses' operations of the Node tools bridge (build/noema-tools.cjs, src/composition/noema-tools.ts): the
 * validator of a course folder, the catalogue of phenomena, the parallel order, the script modules, the playbook's plan,
 * adding a package, and the shared helpers of tools/langlib.py — one TypeScript source (src/features/languages/domain)
 * for tools/validate_lang.py, langlib.py, lang_script.py and lang_course.py, which hand their arguments over through
 * tools/noema_core.py. The course folder is read from the disk here (the CourseTree of the domain).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { CourseTree } from '../features/languages/domain/course-tree.ts';
import * as lib from '../features/languages/domain/langlib.ts';
import { addPackage, packagePlan } from '../features/languages/domain/package-plan.ts';
import { Issues, isObj, type Obj } from '../features/languages/domain/py.ts';
import { scriptCheck } from '../features/languages/domain/script-check.ts';
import { coursePaths, orderConflicts, type Path } from '../features/languages/domain/validate-order.ts';
import { checkPhenomena, phenomenaPath, world } from '../features/languages/domain/validate-world.ts';
import { EXERCISE_TYPES, IMPLEMENTED_TYPES } from '../features/languages/domain/validate-rules.ts';
import { validateCourse } from '../features/languages/domain/validate.ts';

const slash = (p: string): string => p.split(path.sep).join('/');
/** the course folders on this disk */
export const diskTree: CourseTree = {
  read: p => {
    try {
      return fs.readFileSync(p, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  },
  isFile: p => fs.existsSync(p) && fs.statSync(p).isFile(),
  isDir: p => fs.existsSync(p) && fs.statSync(p).isDirectory(),
  list: p => (fs.existsSync(p) && fs.statSync(p).isDirectory() ? fs.readdirSync(p) : []),
  abs: p => slash(path.resolve(p)),
};

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const strs = (v: unknown): string[] | null => (Array.isArray(v) ? v.map(String) : null);
const o = (v: unknown): Obj => (isObj(v) ? v : {});

/** the helpers of tools/langlib.py, by its Python names */
const LIB: Readonly<Record<string, (...a: unknown[]) => unknown>> = {
  cell_parts: c => lib.cellParts(c),
  canon: c => lib.canon(c),
  cell_errors: (c, extra) => lib.cellErrors(c, new Set(strs(extra) ?? [])),
  cell_has: (c, tags) => lib.cellHas(c, strs(tags) ?? []),
  strip_marks: (L, s) => lib.stripMarks(str(L), str(s)),
  has_marks: (L, s) => lib.hasMarks(str(L), str(s)),
  letters: s => lib.letters(str(s)),
  is_han: ch => lib.isHan(str(ch)),
  pinyin_split: s => lib.pinyinSplit(str(s)),
  pinyin_tone: s => lib.pinyinTone(str(s)),
  mark_position: s => lib.markPosition(str(s)),
  pinyin_syllable_errors: s => lib.pinyinSyllableErrors(str(s)),
  pinyin_numbers_to_marks: s => lib.pinyinNumbersToMarks(str(s)),
  pinyin_marks_to_numbers: s => lib.pinyinMarksToNumbers(str(s)),
  join_tokens: (tokens, how) => lib.joinTokens(Array.isArray(tokens) ? tokens : [], how),
  cap_first: s => lib.capFirst(str(s)),
};
/** the constants of tools/langlib.py (sets as sorted lists, mark sets as code points) */
const CONSTANTS = {
  CELL_POS: [...lib.CELL_POS].sort(),
  TAGS: [...lib.TAGS].sort(),
  UD_POS: [...lib.UD_POS].sort(),
  AR_MARKS: [...lib.AR_MARKS],
  HE_MARKS: [...lib.HE_MARKS],
  TONE_MARKS: lib.TONE_MARKS,
  FINALS: lib.FINALS,
};

/** paths from Python: [[name, [[node id, [subjects]]]]] */
const pathsOf = (v: unknown): Path[] =>
  (Array.isArray(v) ? v : []).map((p: unknown): Path => {
    const [name, steps] = Array.isArray(p) ? (p as unknown[]) : [];
    return [
      str(name),
      (Array.isArray(steps) ? steps : []).map((s: unknown) => {
        const [nid, g] = Array.isArray(s) ? (s as unknown[]) : [];
        return [str(nid), new Set(strs(g) ?? [])] as const;
      }),
    ];
  });

export const LANG_OPS: Readonly<Record<string, (...args: unknown[]) => unknown>> = {
  /** validate_lang.validate(root, only, strict, batch, peers, d19_strict, d19_lenient) → {errors, warnings, lenient} */
  'lang.validate': (root, opts) => {
    const x = o(opts);
    return validateCourse(diskTree, str(root), {
      only: strOrNull(x.only),
      strict: x.strict !== false,
      batch: strs(x.batch),
      peers: strs(x.peers),
      d19Strict: x.d19Strict === true,
      d19Lenient: x.d19Lenient === true,
      shared: strOrNull(x.shared),
    });
  },
  /** validate_lang.check_phenomena(v, L, path) → {errors, warnings, ids} (the world of `root` for the notes' branches) */
  'lang.phenomena': (L, file, root, shared) => {
    const v = new Issues();
    const ids = checkPhenomena(diskTree, v, str(L), str(file), world(diskTree, str(root) || '.', strOrNull(shared)));
    return { errors: v.errors, warnings: v.warns, ids: [...ids] };
  },
  'lang.phenomenaPath': (root, L, shared) => phenomenaPath(diskTree, str(root), str(L), strOrNull(shared)),
  /** validate_lang.world(root) → {features: {id: [values]}, profiles: {code: entry}, families, ref} */
  'lang.world': (root, shared) => {
    const w = world(diskTree, str(root), strOrNull(shared));
    return {
      features: w.feats ? Object.fromEntries([...w.feats].map(([k, s]) => [k, [...s]])) : null,
      profiles: Object.fromEntries(w.profiles),
      families: [...w.families],
      ref: w.ref,
    };
  },
  'lang.coursePaths': (root, label) =>
    coursePaths(diskTree, str(root), strOrNull(label)).map(([n, steps]) => [n, steps.map(([id, g]) => [id, [...g]])]),
  'lang.orderConflicts': (paths, mine, limit) => orderConflicts(pathsOf(paths), strOrNull(mine), typeof limit === 'number' ? limit : 12),
  /** the exercise types: {allowed: every type a grammar page may ask for, implemented: the types the runtime makes}
      (tools/lang_phenomena.py checks the catalogues of phenomena against them) */
  'lang.exerciseTypes': () => ({ allowed: [...EXERCISE_TYPES].sort(), implemented: [...IMPLEMENTED_TYPES].sort() }),
  /** lang_script.check(root, code, strict) → [errors, warnings] */
  'lang.script': (root, code, strict) => scriptCheck(diskTree, str(root), str(code), strict !== false),
  /** lang_course.plan(root, code) → {course, typ, batches, draft, titles} */
  'lang.plan': (root, code, shared) => packagePlan(diskTree, str(root), str(code), strOrNull(shared)),
  /** lang_course.add_package(data, pkg) → {data} | {error} */
  'lang.addPackage': (data, pkg) => addPackage(o(data), o(pkg)),
  /** a helper of tools/langlib.py by name: ['lang.lib', 'canon', 'V;PRS;3'] */
  'lang.lib': (name, ...args) => {
    const f = LIB[str(name)];
    if (!f) throw new Error(`langlib: no function ${JSON.stringify(name)} (one of ${Object.keys(LIB).sort().join(', ')})`);
    return f(...args);
  },
  'lang.constants': () => CONSTANTS,
};
