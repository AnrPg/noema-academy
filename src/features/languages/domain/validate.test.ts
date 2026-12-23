/* The course validator over the mini course (tests/fixtures/lang-mini), held in memory: valid as it is, and a few kinds of
   mistake with the words the Python validator used (tests/lang_validate.py checks every kind through tools/validate_lang.py). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import type { CourseTree } from './course-tree.ts';
import { orderConflicts, type Path } from './validate-order.ts';
import { validateCourse } from './validate.ts';

const REPO = path.resolve(new URL('../../../..', import.meta.url).pathname);
const MINI = path.join(REPO, 'tests', 'fixtures', 'lang-mini');

/** the files under the given folders, by path "/m/<rel>" (the course at /m/c, the shared typology at /m/lib) */
function memTree(files: Map<string, string>): CourseTree {
  const dirs = new Set<string>();
  for (const f of files.keys()) for (let d = path.posix.dirname(f); d !== '/'; d = path.posix.dirname(d)) dirs.add(d);
  return {
    read: p => files.get(path.posix.normalize(p)) ?? null,
    isFile: p => files.has(path.posix.normalize(p)),
    isDir: p => dirs.has(path.posix.normalize(p)),
    list: p => {
      const d = path.posix.normalize(p) + '/';
      return [...new Set([...files.keys(), ...dirs].filter(f => f.startsWith(d)).map(f => f.slice(d.length).split('/')[0] ?? ''))];
    },
    abs: p => path.posix.normalize(p),
  };
}
function load(dir: string, at: string, out: Map<string, string>): Map<string, string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) load(p, `${at}/${e.name}`, out);
    else out.set(`${at}/${e.name}`, fs.readFileSync(p, 'utf8'));
  }
  return out;
}
const mini = (): Map<string, string> => {
  const m = load(MINI, '/m/c', new Map());
  for (const d of ['_typology', '_phenomena']) load(path.join(REPO, 'library', 'languages', d), `/m/lib/${d}`, m);
  return m;
};
const edit = (m: Map<string, string>, rel: string, f: (o: Record<string, unknown>) => void): void => {
  const o = JSON.parse(m.get(rel) ?? '{}') as Record<string, unknown>;
  f(o);
  m.set(rel, JSON.stringify(o));
};
const run = (m: Map<string, string>): { errors: string[]; warnings: string[] } =>
  validateCourse(memTree(m), '/m/c', { strict: true, peers: [], shared: '/m/lib' });

describe('the language course validator', () => {
  test('the mini course is valid', () => {
    const r = run(mini());
    assert.deepEqual(r.errors, []);
    assert.ok(r.warnings.length > 0);
  });
  test('a wrong form in a sentence', () => {
    const m = mini();
    edit(m, '/m/c/lang/de/bank/basic.json', o => {
      const s = (o.sentences as { tokens: Record<string, unknown>[] }[])[0];
      if (s?.tokens[3]) s.tokens[3].t = 'Karotten';
    });
    assert.ok(run(m).errors.some(e => e.includes('is not the N;ACC;SG form of de:Karotte')));
  });
  test('a cycle in the DAG', () => {
    const m = mini();
    edit(m, '/m/c/core/nodes.json', o => {
      const n = (o.nodes as Record<string, unknown>[])[0];
      if (n) n.prereqs = ['veg.2'];
    });
    assert.ok(run(m).errors.some(e => e.startsWith('core/nodes.json: cycle:')));
  });
  test('text not in NFC', () => {
    const m = mini();
    m.set(
      '/m/c/lang/he/lexicon/veg.1.json',
      (m.get('/m/c/lang/he/lexicon/veg.1.json') ?? '').replaceAll('\u05d1\u05bc\u05b8'.normalize('NFC'), '\u05d1\u05bc\u05b8'),
    );
    assert.ok(run(m).errors.some(e => e.includes('not in Unicode NFC')));
  });
});

describe('the parallel order (D13)', () => {
  const P = (name: string, s: string): Path => [name, s.split(' ').map(x => [x, new Set([x])] as const)];
  const EX = [P('lang1', 'A B C D E'), P('lang2', 'A C D'), P('lang3', 'K L C M N O D E'), P('lang4', 'A L B N E')];
  test('paths with extra or missing steps agree', () => {
    assert.deepEqual(orderConflicts(EX), []);
  });
  test('two subjects in opposite orders', () => {
    const c = orderConflicts([...EX, P('lang5', 'A C B')]);
    assert.equal(c.length, 1);
    assert.ok(c[0]?.includes('“B” comes before “C” in lang1'));
  });
  test('a circle through three paths', () => {
    const c = orderConflicts([P('a', 'x y'), P('b', 'y z'), P('c', 'z x')]);
    assert.equal(c.length, 1);
    assert.ok(c[0]?.startsWith('no common order exists'));
  });
});
