/* The explanation facades (D19): the text rules, the JSON spans, the round trip of the mini course in memory, the lint.
   tests/lang_facade.py runs the same through tools/lang_facade.py (the shim over this code). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { CourseTree } from './course-tree.ts';
import { tier1Complete } from './facade-coverage.ts';
import { asciiStyle, collect, type FacadeEnv, loadRegistry, pyDumps, roundtrip, stringSpans } from './facade-course.ts';
import { lint, requiredNotes } from './facade-lint.ts';
import { csvDicts } from './facade-tasks.ts';
import { anchored, exempt, NameMatcher, provenanceOk, runKept, runs, starred, structure, textHash } from './facade-text.ts';
import { cpBefore, pyLower, pyRe } from './py.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const tree: CourseTree = {
  read: p => (fs.existsSync(p) && fs.statSync(p).isFile() ? fs.readFileSync(p, 'utf8') : null),
  isFile: p => fs.existsSync(p) && fs.statSync(p).isFile(),
  isDir: p => fs.existsSync(p) && fs.statSync(p).isDirectory(),
  list: p => (fs.existsSync(p) && fs.statSync(p).isDirectory() ? fs.readdirSync(p) : []),
  abs: p => path.resolve(p),
};
const env: FacadeEnv = {
  registry: path.join(ROOT, 'src/contracts/schemas/noema.langfacade.fields.json'),
  names: path.join(ROOT, 'tools/i18n/langnames'),
  glossary: path.join(ROOT, 'i18n/glossary'),
};
const MINI = path.join(ROOT, 'tests/fixtures/lang-mini');
const namesEn = new Map(Object.entries(JSON.parse(fs.readFileSync(path.join(env.names, 'en.json'), 'utf8')) as Record<string, string>));

describe('py: Python regular expressions', () => {
  test('\\b and \\w of any script, $ before a final newline, lower() without the final sigma', () => {
    assert.ok(pyRe(String.raw`\bfrom\b`).test('ἀπό from'));
    assert.ok(!pyRe(String.raw`\bfrom\b`).test('éfromé'));
    assert.ok(pyRe(String.raw`Proto-$`).test('Proto-\n'));
    assert.equal(pyLower('ΛΟΓΟΣ'), 'λογοσ');
    assert.equal(cpBefore('a𠀀bc', 5, 3), '𠀀bc');
  });
});

describe('facade text rules', () => {
  test('provenance against comparison', () => {
    const en = new NameMatcher('en', namesEn, ['de', 'ar', 'he', 'zh']);
    for (const [s, want] of [
      ['Borrowed from English tomato.', true],
      ['Cognate with English book.', false],
      ['From Old High German buoh. Compare Dutch boek.', false],
    ] as const) {
      const hits = en.find(s).filter(n => !provenanceOk(s, n[2], n[3]));
      assert.equal(hits.length === 0, want, s);
    }
    const flagged = (s: string): string[] =>
      en
        .find(s)
        .filter(n => !exempt(s, n[2], n[3], n[1], ['ar', 'he', 'zh', 'de']))
        .map(n => n[1]);
    assert.deepEqual(flagged('Welsh onion and Japanese restaurants.'), []);
    assert.deepEqual(flagged('Unlike English, the verb comes first.'), ['English']);
  });
  test('Greek names: whole words, adjectives with their endings', () => {
    const names = new Map(Object.entries(JSON.parse(fs.readFileSync(path.join(env.names, 'el.json'), 'utf8')) as Record<string, string>));
    const el = new NameMatcher('el', names, ['de', 'ar', 'he', 'zh'], ['el']);
    assert.ok(el.find('Όπως στα αγγλικά').length);
    assert.deepEqual(el.find('σαν πάλι λάμπα'), []);
  });
  test('R2 structure, anchored English, starred forms, runs', () => {
    assert.deepEqual(
      structure('## Title\n<b>x</b>').map(x => x[0]),
      ['markup', 'markup'],
    );
    assert.deepEqual(structure('The rule.\n\n- one\n- two'), []);
    assert.ok(anchored('Use the -ing form here.').length);
    assert.deepEqual(anchored('Dipl.-Ing. Müller'), []);
    assert.deepEqual(starred('**bold** and *italic* but *gegesst'), ['*gegesst']);
    assert.deepEqual(runs({ text: 'cognate with Hebrew קָרוֹב (karóv)', L: 'ar', kind: 'prose' }, null, new Set(['ar', 'he'])), [
      'קָרוֹב',
      'karóv',
    ]);
    assert.ok(runKept('3,500', 'περίπου 3.500 λέξεις') && !runKept('3,500', '13.500'));
    assert.equal(textHash('Ünïcode “text”').length, 12);
  });
});

describe('facade course files', () => {
  test('string spans: every string value with its path', () => {
    const raw = '{"a": "x\\"y", "b": ["p", {"c": "q"}, 3, "r"]}';
    assert.deepEqual(
      stringSpans(raw).map(([p, a, b]) => [p, JSON.parse(raw.slice(a, b)) as string]),
      [
        [['a'], 'x"y'],
        [['b', 0], 'p'],
        [['b', 1, 'c'], 'q'],
        [['b', 3], 'r'],
      ],
    );
  });
  test('Python json.dumps of a string', () => {
    assert.equal(pyDumps('é"\n', true), '"\\u00e9\\"\\n"');
    assert.ok(asciiStyle('{"a": "\\u00e9"}') && !asciiStyle('{"a": "é"}'));
  });
  test('the mini course: registered, unique, round trip in memory, required notes', () => {
    const reg = loadRegistry(tree, env);
    const c = collect(tree, MINI, reg);
    assert.deepEqual([c.unreg, c.dup], [[], []]);
    assert.ok(c.texts.some(t => t.addr === 'g:de:fn.definite/summary'));
    const [ok, rep] = roundtrip(tree, MINI, reg, new Date(0));
    assert.ok(ok, rep);
    const fs_ = lint(tree, env, MINI, reg);
    assert.ok(!fs_.some(f => f.sev === 'error'));
    assert.ok(fs_.some(f => f.cat === 'required' && f.msg.includes('branch:Semitic')));
    assert.ok(requiredNotes('de').includes('en') && !requiredNotes('de').includes('de'));
  });
  test('glossary CSV and coverage', () => {
    assert.deepEqual(csvDicts('source,target\n"a, b","c ""d"""\n'), [{ source: 'a, b', target: 'c "d"' }]);
    assert.ok(tier1Complete(null) && tier1Complete({ 1: { total: 2, done: 1, stale: 1, missing: 0 } }));
    assert.ok(!tier1Complete({ 1: { total: 2, done: 1, stale: 0, missing: 1 } }));
  });
});
