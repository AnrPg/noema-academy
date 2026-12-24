/**
 * A language package (noema.langpack/v1, docs/LANGUAGES.md §10.2) for the course-folder tools: the playbook's batches of
 * one course and one language (docs/NEW_LANGUAGE_PLAYBOOK.md: foundations F1…, fields V1…, core K1…), and the language of
 * a package added to a loaded course. Formerly tools/lang_course.py plan / add_package (the twins of langcore's
 * packagePlan / applyPackage, which the app keeps for the course it has loaded).
 */
import { type CourseTree, dirname, join, readJson } from './course-tree.ts';
import { dicts, get, isObj, iter, pyStr, truthy, type Obj } from './py.ts';

export interface PlanBatch {
  readonly id: string;
  readonly kind: 'foundations' | 'field' | 'core';
  /** a field batch: its field */
  readonly field?: string;
  readonly nodes: string[];
}
export interface PackagePlan {
  readonly course: string;
  /** the language's type, null while it is not known (nodes of one type's path are listed) */
  readonly typ: string | null;
  readonly batches: PlanBatch[];
  /** draft nodes (written later, when the other languages have them), in teaching order */
  readonly draft: string[];
  readonly titles: Record<string, string>;
}

const PLAY_F: readonly (readonly [string, readonly string[]])[] = [
  ['F1', ['fd.00', 'fd.01', 'fd.02', 'fd.03', 'fd.04']],
  ['F2', ['fd.05', 'fd.06']],
  ['F3', ['fd.07', 'fd.08', 'fd.09']],
  ['F4', ['fd.10', 'fd.11', 'fd.12']],
  ['F5', ['fd.13', 'fd.14', 'fd.15']],
  ['F6', ['fd.16', 'fd.17', 'fd.18']],
];

/** The playbook's batches for the course folder at root and the language code (its type from its language.json, else from
    the shared typology next to the course or in `shared`, the repository's library/languages). */
export function packagePlan(t: CourseTree, root: string, code: string, shared: string | null): PackagePlan {
  const J = (rel: string): unknown => readJson(t, join(root, rel));
  const course = J('course.json');
  const nodes = dicts(get(J('core/nodes.json'), 'nodes'));
  const lj = J(`lang/${code}/language.json`);
  let typ: string | null = typeof get(lj, 'typology') === 'string' ? (get(lj, 'typology') as string) : null;
  if (!typ)
    for (const d of [join(dirname(t.abs(root)), '_typology'), ...(shared ? [join(shared, '_typology')] : [])]) {
      if (!t.isFile(join(d, 'languages.json'))) continue;
      const x = dicts(get(readJson(t, join(d, 'languages.json')), 'languages')).find(l => get(l, 'code') === code);
      const ty = get(x, 'typology');
      if (truthy(ty)) {
        typ = pyStr(ty);
        break;
      }
    }
  const { batches, draft, by } = planOf(nodes, new Set(iter(get(course, 'draft'))), code, typ);
  return {
    course: pyStr(get(course, 'id')),
    typ,
    batches,
    draft,
    titles: Object.fromEntries([...by].map(([id, n]) => [id, pyStr(get(n, 'title'))])),
  };
}

/** The playbook's batches over the nodes of a course (file order; prerequisites first) for language code of type typ (null:
    not known yet — nodes of one type's path are kept); draft: the ids of course.draft. Shared by the course-folder tools
    (packagePlan) and the app's and connector's lang-claude.ts (langPackagePlan). */
export function planOf(
  nodes: readonly Obj[],
  draft: ReadonlySet<unknown>,
  code: string,
  typ: string | null,
): { batches: PlanBatch[]; draft: string[]; order: string[]; by: Map<string, Obj> } {
  const by = new Map(nodes.map(n => [pyStr(get(n, 'id')), n]));
  const order: string[] = [],
    seen = new Set<string>();
  const visit = (x: string): void => {
    if (seen.has(x) || !by.has(x)) return;
    seen.add(x);
    for (const q of iter(get(by.get(x), 'prereqs'))) visit(pyStr(q));
    order.push(x);
  };
  for (const n of nodes) visit(pyStr(get(n, 'id')));
  const ok = (n: Obj): boolean =>
    (!truthy(get(n, 'langs')) || iter(get(n, 'langs')).includes(code)) && (!truthy(get(n, 'path')) || !typ || get(n, 'path') === typ);
  const live = order.map(i => by.get(i) ?? {}).filter(n => ok(n) && !draft.has(get(n, 'id')));
  const found = (n: Obj): boolean => get(n, 'kind') === 'lesson' && get(n, 'stage') !== 'core' && get(n, 'stage') !== 'advanced';
  const lessons = live.filter(found).map(n => pyStr(get(n, 'id')));
  const used = new Set<string>(),
    out: PlanBatch[] = [];
  for (const [b, ids] of PLAY_F) {
    const got = ids.filter(i => lessons.includes(i));
    if (got.length) {
      out.push({ id: b, kind: 'foundations', nodes: got });
      for (const g of got) used.add(g);
    }
  }
  const rest = lessons.filter(i => !used.has(i));
  for (const r of rest) used.add(r);
  for (let i = 0; i < rest.length; i += 3)
    out.push({ id: `F${out.filter(x => x.kind === 'foundations').length + 1}`, kind: 'foundations', nodes: rest.slice(i, i + 3) });
  const fields = new Map<string, Map<number, string[]>>(),
    names = new Map<string, string>();
  for (const n of live)
    if (get(n, 'kind') === 'field') {
      const f = JSON.stringify(get(n, 'field') ?? null),
        tier = truthy(get(n, 'tier')) ? Number(get(n, 'tier')) : 1;
      const tiers = fields.get(f) ?? new Map<number, string[]>();
      fields.set(f, tiers);
      names.set(f, String(get(n, 'field')));
      tiers.set(tier, [...(tiers.get(tier) ?? []), pyStr(get(n, 'id'))]);
    }
  let v = 0;
  for (const [f, tiers] of fields)
    for (const tr of [...tiers.keys()].sort((a, b) => a - b)) {
      v += 1;
      out.push({ id: `V${v}`, kind: 'field', field: names.get(f) ?? '', nodes: tiers.get(tr) ?? [] });
    }
  const core = live.filter(n => !used.has(pyStr(get(n, 'id'))) && get(n, 'kind') !== 'field' && !found(n)).map(n => pyStr(get(n, 'id')));
  for (let i = 0; i < core.length; i += 4) out.push({ id: `K${i / 4 + 1}`, kind: 'core', nodes: core.slice(i, i + 4) });
  return { batches: out, draft: order.filter(i => draft.has(i)), order, by };
}

/** The language of a package into a loaded course (noema.langdata/v1 or a built course.pack.js) → the new data, or the
    reason it cannot be added. The data given is not changed. */
export function addPackage(data: Obj, pkg: Obj): { data: Obj } | { error: string } {
  const code = pyStr(get(pkg, 'code'));
  const c = isObj(get(data, 'course')) ? (get(data, 'course') as Obj) : {};
  const langs = iter(get(c, 'languages'));
  if (langs.includes(code)) return { error: `${code} is already a language of the course` };
  const defaults = isObj(get(c, 'defaults')) ? (get(c, 'defaults') as Obj) : {};
  const depth = isObj(get(defaults, 'depth')) ? (get(defaults, 'depth') as Obj) : {};
  const course = { ...c, languages: [...langs, code], defaults: { ...defaults, depth: { ...depth, [code]: 3 } } };
  const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  const L0 = isObj(get(data, 'langs')) ? (get(data, 'langs') as Obj) : {};
  const langsOut: Record<string, unknown> = { ...L0 };
  langsOut[code] = {
    language: clone(get(pkg, 'language')),
    lexicon: truthy(get(pkg, 'lexicon')) ? clone(get(pkg, 'lexicon')) : {},
    grammar: truthy(get(pkg, 'grammar')) ? clone(get(pkg, 'grammar')) : {},
    bank: truthy(get(pkg, 'bank')) ? clone(get(pkg, 'bank')) : [],
    ...(truthy(get(pkg, 'script')) ? { script: clone(get(pkg, 'script')) } : {}),
    ...(truthy(get(pkg, 'chars')) ? { chars: clone(get(pkg, 'chars')) } : {}),
    ...(truthy(get(pkg, 'fieldExemptions')) ? { fieldExemptions: clone(get(pkg, 'fieldExemptions')) } : {}),
  };
  for (const [L, fns] of Object.entries(isObj(get(pkg, 'seeAlso')) ? (get(pkg, 'seeAlso') as Obj) : {})) {
    const src = get(langsOut, L);
    const G = isObj(get(src, 'grammar')) ? { ...(get(src, 'grammar') as Obj) } : null;
    if (!G || !isObj(fns)) continue;
    for (const [fid, adds] of Object.entries(fns)) {
      const g = get(G, fid);
      if (!truthy(g) || !isObj(g)) continue;
      const key = (x: unknown): string => JSON.stringify([get(x, 'lang') ?? null, get(x, 'fn') ?? null]);
      const have = new Set(dicts(get(g, 'seeAlso')).map(key));
      G[fid] = {
        ...g,
        seeAlso: [
          ...iter(get(g, 'seeAlso')),
          ...dicts(adds)
            .filter(x => !have.has(key(x)))
            .map(clone),
        ],
      };
    }
    langsOut[L] = { ...(src as Obj), grammar: G };
  }
  return { data: { ...data, course, langs: langsOut, _package: pkg } };
}
