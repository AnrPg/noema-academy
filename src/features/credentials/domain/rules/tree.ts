/**
 * A graduation rule's tree (plan U1-GRAD, docs/adr/101): read from what a caller sent, checked, given its missing node
 * keys, written canonically (the same tree always gives the same text and digest), and the references it makes (courses,
 * programmes, scales) listed for the caller to check. Pure.
 */
import { sha256Hex } from '../../../../kernel/bytes.ts';
import {
  CODE_PREFIX_PATTERN,
  GRAD_LIMITS as GL,
  NODE_ID_PATTERN,
  NODE_KINDS,
  isGroup,
  type CourseSet,
  type NodeKind,
  type RuleNode,
} from '../../../../contracts/graduation.ts';
import { PROGRAMME_ID } from '../../../../contracts/programmes.ts';
import { UNIT_ID_PATTERN } from '../../../../contracts/school.ts';
import { SCALE_ID_PATTERN } from '../../../../contracts/gradebook.ts';

export type TreeResult =
  { readonly ok: true; readonly tree: RuleNode } | { readonly ok: false; readonly path: string; readonly problem: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const re = (p: string) => new RegExp(p);
const NODE_ID = re(NODE_ID_PATTERN);
const COURSE = re(PROGRAMME_ID.course);
const PROGRAMME = re(PROGRAMME_ID.programme);
const UNIT = re(UNIT_ID_PATTERN);
const SCALE = re(SCALE_ID_PATTERN);
const PREFIX = re(CODE_PREFIX_PATTERN);
const isEcts = (n: unknown, min: number): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= GL.maxEcts && Number.isInteger(n * 2);

class Bad extends Error {
  readonly path: string;
  readonly problem: string;
  constructor(path: string, problem: string) {
    super(`${path}: ${problem}`);
    this.path = path;
    this.problem = problem;
  }
}

const KEYS: Readonly<Record<NodeKind, readonly string[]>> = {
  all_of: ['children'],
  any_of: ['children'],
  at_least: ['n', 'children'],
  course_passed: ['courseId'],
  course_grade: ['courseId', 'min', 'scale'],
  all_passed: ['from'],
  min_ects: ['min', 'from', 'caps'],
  max_ects: ['max', 'from'],
  min_average: ['min', 'scale', 'from', 'weighting'],
  in_programme: ['programmeId'],
};

function readSet(v: unknown, path: string, required: boolean): CourseSet | undefined {
  if (v === undefined && !required) return undefined;
  if (!isObj(v)) throw new Bad(path, 'set');
  for (const k of Object.keys(v))
    if (!['courses', 'programmeId', 'kind', 'unitId', 'codePrefixes', 'level'].includes(k)) throw new Bad(path, `unknown ${k}`);
  const out: { -readonly [K in keyof CourseSet]: CourseSet[K] } = {};
  if (v['courses'] !== undefined) {
    const cs = v['courses'];
    if (!Array.isArray(cs) || cs.length > GL.maxSetCourses || !cs.every(c => typeof c === 'string' && COURSE.test(c)))
      throw new Bad(path, 'courses');
    out.courses = [...new Set(cs as string[])].sort();
  }
  if (v['programmeId'] !== undefined) {
    if (typeof v['programmeId'] !== 'string' || !PROGRAMME.test(v['programmeId'])) throw new Bad(path, 'programmeId');
    out.programmeId = v['programmeId'];
  }
  if (v['kind'] !== undefined) {
    if (v['kind'] !== 'compulsory' && v['kind'] !== 'elective') throw new Bad(path, 'kind');
    if (out.programmeId === undefined) throw new Bad(path, 'kind needs programmeId');
    out.kind = v['kind'];
  }
  if (v['unitId'] !== undefined) {
    if (typeof v['unitId'] !== 'string' || !UNIT.test(v['unitId'])) throw new Bad(path, 'unitId');
    out.unitId = v['unitId'];
  }
  if (v['codePrefixes'] !== undefined) {
    const ps = v['codePrefixes'];
    if (!Array.isArray(ps) || !ps.length || ps.length > GL.maxPrefixes || !ps.every(p => typeof p === 'string' && PREFIX.test(p)))
      throw new Bad(path, 'codePrefixes');
    out.codePrefixes = [...new Set(ps as string[])].sort();
  }
  if (v['level'] !== undefined) {
    if (typeof v['level'] !== 'number' || !Number.isInteger(v['level']) || v['level'] < 0 || v['level'] > 9) throw new Bad(path, 'level');
    out.level = v['level'];
  }
  return out;
}

const text = (v: unknown, path: string, max: number): string => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Bad(path, 'text');
  return v.trim();
};

/**
 * Read a tree: every node of a known kind with its own fields, at most GL.maxNodes nodes and GL.maxDepth levels; node
 * keys unique (a node without one gets `n1`, `n2` … the first not taken, in the order of the tree).
 */
export function readTree(raw: unknown): TreeResult {
  try {
    const ids = new Set<string>();
    let count = 0;
    const read = (v: unknown, path: string, depth: number): RuleNode => {
      if (!isObj(v)) throw new Bad(path, 'node');
      if (++count > GL.maxNodes) throw new Bad(path, 'too_many_nodes');
      if (depth > GL.maxDepth) throw new Bad(path, 'too_deep');
      const kind = v['kind'];
      if (typeof kind !== 'string' || !(NODE_KINDS as readonly string[]).includes(kind)) throw new Bad(path, 'kind');
      const k = kind as NodeKind;
      for (const key of Object.keys(v)) if (!['kind', 'id', 'label', ...KEYS[k]].includes(key)) throw new Bad(path, `unknown ${key}`);
      let id = '';
      if (v['id'] !== undefined) {
        if (typeof v['id'] !== 'string' || !NODE_ID.test(v['id'])) throw new Bad(path, 'id');
        if (ids.has(v['id'])) throw new Bad(path, 'id_twice');
        ids.add(v['id']);
        id = v['id'];
      }
      const base = { id, ...(v['label'] !== undefined ? { label: text(v['label'], `${path}.label`, GL.maxLabel) } : {}) };
      let node: RuleNode;
      switch (k) {
        case 'all_of':
        case 'any_of':
        case 'at_least': {
          const cs = v['children'];
          if (!Array.isArray(cs) || !cs.length || cs.length > GL.maxChildren) throw new Bad(path, 'children');
          const children = cs.map((c, i) => read(c, `${path}.children[${String(i)}]`, depth + 1));
          if (k === 'at_least') {
            const n = v['n'];
            if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > children.length) throw new Bad(path, 'n');
            node = { ...base, kind: k, n, children };
          } else node = { ...base, kind: k, children };
          break;
        }
        case 'course_passed':
          if (typeof v['courseId'] !== 'string' || !COURSE.test(v['courseId'])) throw new Bad(path, 'courseId');
          node = { ...base, kind: k, courseId: v['courseId'] };
          break;
        case 'course_grade':
          if (typeof v['courseId'] !== 'string' || !COURSE.test(v['courseId'])) throw new Bad(path, 'courseId');
          if (typeof v['scale'] !== 'string' || !SCALE.test(v['scale'])) throw new Bad(path, 'scale');
          node = { ...base, kind: k, courseId: v['courseId'], min: text(v['min'], `${path}.min`, GL.maxGrade), scale: v['scale'] };
          break;
        case 'all_passed':
          node = { ...base, kind: k, from: readSet(v['from'], `${path}.from`, true) ?? {} };
          break;
        case 'min_ects': {
          if (!isEcts(v['min'], 0.5)) throw new Bad(path, 'min');
          const from = readSet(v['from'], `${path}.from`, false);
          let caps: { from: CourseSet; max: number }[] | undefined;
          if (v['caps'] !== undefined) {
            const cs = v['caps'];
            if (!Array.isArray(cs) || !cs.length || cs.length > GL.maxCaps) throw new Bad(path, 'caps');
            caps = cs.map((c, i) => {
              const p = `${path}.caps[${String(i)}]`;
              if (!isObj(c) || !isEcts(c['max'], 0) || Object.keys(c).some(x => x !== 'from' && x !== 'max')) throw new Bad(p, 'cap');
              return { from: readSet(c['from'], `${p}.from`, true) ?? {}, max: c['max'] };
            });
          }
          node = { ...base, kind: k, min: v['min'], ...(from ? { from } : {}), ...(caps ? { caps } : {}) };
          break;
        }
        case 'max_ects':
          if (!isEcts(v['max'], 0)) throw new Bad(path, 'max');
          node = { ...base, kind: k, max: v['max'], from: readSet(v['from'], `${path}.from`, true) ?? {} };
          break;
        case 'min_average': {
          if (typeof v['scale'] !== 'string' || !SCALE.test(v['scale'])) throw new Bad(path, 'scale');
          const w = v['weighting'] ?? 'ects';
          if (w !== 'ects' && w !== 'plain') throw new Bad(path, 'weighting');
          const from = readSet(v['from'], `${path}.from`, false);
          node = {
            ...base,
            kind: k,
            min: text(v['min'], `${path}.min`, GL.maxGrade),
            scale: v['scale'],
            weighting: w,
            ...(from ? { from } : {}),
          };
          break;
        }
        case 'in_programme':
          if (typeof v['programmeId'] !== 'string' || !PROGRAMME.test(v['programmeId'])) throw new Bad(path, 'programmeId');
          node = { ...base, kind: k, programmeId: v['programmeId'] };
          break;
      }
      return node;
    };
    const tree = read(raw, 'tree', 1);
    // keys for the nodes that had none, in the tree's order (depth first)
    let next = 1;
    const fill = (n: RuleNode): RuleNode => {
      let id = n.id;
      if (!id) {
        while (ids.has(`n${String(next)}`)) next++;
        id = `n${String(next)}`;
        ids.add(id);
      }
      return isGroup(n) ? { ...n, id, children: n.children.map(fill) } : { ...n, id };
    };
    return { ok: true, tree: fill(tree) };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, path: e.path, problem: e.problem };
    throw e;
  }
}

/** Every node of the tree, depth first. */
export function nodes(t: RuleNode): RuleNode[] {
  return isGroup(t) ? [t, ...t.children.flatMap(nodes)] : [t];
}

/** The courses, programmes, units and scales the tree names (for the caller to check they exist). */
export function references(t: RuleNode): {
  courses: string[];
  programmes: string[];
  scales: string[];
  grades: { scale: string; min: string }[];
} {
  const courses = new Set<string>();
  const programmes = new Set<string>();
  const scales = new Set<string>();
  const grades: { scale: string; min: string }[] = [];
  const set = (s: CourseSet | undefined) => {
    for (const c of s?.courses ?? []) courses.add(c);
    if (s?.programmeId) programmes.add(s.programmeId);
  };
  for (const n of nodes(t))
    switch (n.kind) {
      case 'course_passed':
        courses.add(n.courseId);
        break;
      case 'course_grade':
        courses.add(n.courseId);
        scales.add(n.scale);
        grades.push({ scale: n.scale, min: n.min });
        break;
      case 'all_passed':
      case 'max_ects':
        set(n.from);
        break;
      case 'min_ects':
        set(n.from);
        for (const c of n.caps ?? []) set(c.from);
        break;
      case 'min_average':
        set(n.from);
        scales.add(n.scale);
        grades.push({ scale: n.scale, min: n.min });
        break;
      case 'in_programme':
        programmes.add(n.programmeId);
        break;
      default:
        break;
    }
  return { courses: [...courses].sort(), programmes: [...programmes].sort(), scales: [...scales].sort(), grades };
}

/** JSON with the keys of every object sorted: the same value always gives the same text. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (isObj(v))
    return `{${Object.keys(v)
      .filter(k => v[k] !== undefined)
      .sort()
      .map(k => `${JSON.stringify(k)}:${canonical(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v);
}

/** sha-256 (hex) of the canonical text */
export const digestOf = (v: unknown): string => sha256Hex(canonical(v));
