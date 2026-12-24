/* The core of the language runtime (the port of engine/langcore.js, lines 1–1420) on the mini course of the tests
   (tests/fixtures/lang-mini): reading and indexing, the learner and its stored records, reading text, the word card, exercises,
   the session, the words through the catalogs. tools/lang_golden.mjs compares every function with the golden fixtures of the old file. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import * as N from './lang-api.ts';
import { registerGenerators } from './lang-exercises.ts';
import { setProgressHook } from './lang-learner.ts';
import { registerSessionStep } from './lang-session.ts';
import { lcU, lcUP, lcX, setLangTexts } from './lang-text.ts';
import type { Course } from './lang-types.ts';

const MINI = path.join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'fixtures', 'lang-mini');
const read = (rel: string): unknown => {
  const p = path.join(MINI, rel);
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as unknown) : null;
};
const list = (rel: string): string[] => {
  const p = path.join(MINI, rel);
  return existsSync(p)
    ? readdirSync(p)
        .filter(f => f.endsWith('.json'))
        .sort()
    : [];
};
const mini = (): Course => N.course(N.readCourse(read, list));
const lexOf = (C: Course, code: string): Record<string, NonNullable<Course['lang'][string]>['lex'][string]> => C.lang[code]?.lex ?? {};

describe('reading and indexing a course', () => {
  test('the words per language, the nodes in topological order, the absent concepts', () => {
    const C = mini();
    assert.deepEqual(
      ['de', 'ar', 'he', 'zh'].map(c => Object.keys(lexOf(C, c)).length),
      [12, 10, 11, 12],
    );
    assert.deepEqual(C.order, ['fd.00', 'fd.01', 'fd.01x', 'core.1', 'veg.1', 'veg.2']);
    assert.ok(C.lang.ar?.absent['det.def'] && C.lang.zh?.absent['det.indef']);
    assert.equal(C.lang.de?.byConcept['det.def']?.[0], 'de:der');
    assert.deepEqual(N.pathGroups(C), [
      { path: 'fusional', langs: ['ar', 'he', 'de'] },
      { path: 'isolating', langs: ['zh'] },
    ]);
  });
  test('only the languages a learner studies are built (D21)', () => {
    const C = N.course(N.readCourse(read, list), { languages: ['zh', 'de'] });
    assert.deepEqual(
      C.languages,
      C.allLanguages.filter(c => c === 'zh' || c === 'de'),
    );
    assert.equal(C.allLanguages.length, 4);
    assert.deepEqual(Object.keys(C.lang).sort(), ['de', 'zh']);
    assert.deepEqual(N.studyLangs(['de', 'zh'], ['fr'], null), { langs: ['de', 'zh'], chosen: false, none: true });
  });
});

describe('the learner', () => {
  test('SM-2: a lapse resets, the ease never falls below 1.3', () => {
    let t = N.sm2(null, 'good', 1);
    assert.deepEqual([t.reps, t.ivl, t.due], [1, 1, 2]);
    t = N.sm2(t, 'good', 2);
    assert.deepEqual([t.reps, t.ivl, t.due], [2, 3, 5]);
    t = N.sm2(t, false, 5);
    assert.deepEqual([t.reps, t.ivl, t.lapses, t.streak], [0, 1, 1, 0]);
    for (let d = 6; d < 20; d++) t = N.sm2(t, 'again', d);
    assert.equal(t.ease, 1.3);
    assert.throws(() => N.sm2(null, 'meh', 1), /unknown grade/);
  });
  test('states come from the tracks; the stored records give the same learner back', () => {
    const C = mini(),
      L = N.newLearner(C);
    const id = Object.keys(lexOf(C, 'de'))[0] ?? '';
    assert.equal(N.itemState(C, L, 'de', id, { [String(lexOf(C, 'de')[id]?.node)]: 'open' }), 'ready');
    for (let d = 1; d <= 30; d++) {
      N.review(C, L, 'de', id, 'r', 'good', d);
      N.review(C, L, 'de', id, 'p', 'good', d);
    }
    assert.equal(N.itemState(C, L, 'de', id), 'mastered');
    N.practiceFunction(C, L, 'de', 'fn.x', 8, 10, 3);
    const lesson = C.order.find(n => C.nodes[n]?.kind === 'lesson') ?? '';
    N.recordCheck(C, L, 'de', lesson, 0.9, 4);
    N.recordStep(C, L, 'de', lesson, 'tr', 4);
    const back = N.fromKV(C, JSON.parse(JSON.stringify(N.toKV(C, L))) as Record<string, unknown>);
    assert.deepEqual(back.langs.de, L.langs.de);
    assert.throws(() => N.recordCheck(C, L, 'de', 'core.1', 1, 1), /not a lesson/);
  });
});

describe('reading text', () => {
  test('words, punctuation, unknown words; Chinese segmented over the course words', () => {
    const C = mini();
    const de = N.tokenize(C, 'de', 'Der Apfel?');
    assert.deepEqual(
      de.map(t => [t.t, !!t.p, !!t.unknown]),
      [
        ['Der', false, false],
        ['Apfel', false, true],
        ['?', true, false],
      ],
    );
    const zh = N.analyze(C, 'zh', '我吃小明', new Set());
    assert.ok(zh.unknown.includes('小明'));
  });
});

describe('the words a learner reads', () => {
  test('without catalogs a key reads as its last segment; with them the UI and the explanation locale', () => {
    setLangTexts(null);
    assert.equal(lcU('lc.ui.ask.meaning'), 'meaning');
    setLangTexts({
      t: (key, params, locale) => `${locale ?? 'ui'}:${key}:${JSON.stringify(params)}`,
      locale: () => 'de',
      match: l => (l === 'el' ? 'el' : null),
      en: key => key,
    });
    N.setExplainLocale('el');
    assert.equal(lcX('lc.expl.yes'), 'el:lc.expl.yes:{}');
    N.setExplainLocale('xx');
    assert.equal(lcX('lc.expl.yes'), 'ui:lc.expl.yes:{}');
    N.setExplainLocale(null);
    const w = { w: 'Haus', lang: 'de' };
    assert.deepEqual(lcUP('k', { word: w, n: 2 }), ['ui:k:{"word":"\uE0000\uE001","n":2}'.split('\uE0000\uE001')[0], w, '","n":2}']);
    setLangTexts(null);
  });
});

describe('extension points', () => {
  test('a generator registered by a section is used by exercises(); a session step by planSession()', () => {
    const C = mini(),
      L = N.newLearner(C);
    const fid = Object.keys(C.functions)[0] ?? '';
    const g = C.lang.de?.grammar[fid];
    if (g) g.generators = [{ type: 'p.test' }];
    registerGenerators({ 'p.test': ctx => [{ type: 'choose', kind: 'test', fn: ctx.fid }] });
    assert.deepEqual(
      N.exercises(C, L, 'de', fid, { rng: N.seeded(1) }).map(x => x.kind),
      g ? ['test'] : [],
    );
    registerSessionStep((_C, _L, steps) => {
      steps.push({ kind: 'test' });
      return 60;
    });
    const plan = N.planSession(C, L, { day: 1, minutes: 30 });
    assert.equal(plan.steps.at(-1)?.kind, 'test');
  });
});

describe('the progress hook (ADR 053)', () => {
  test('each change of the learner is handed on once, an answer scheduled by the hook (null: SM-2 here)', () => {
    const C = mini(),
      L = N.newLearner(C),
      calls: string[] = [];
    const de = Object.keys(lexOf(C, 'de')),
      nid = Object.keys(C.nodes).find(n => C.nodes[n]?.kind === 'lesson') ?? '';
    const glyph = Object.keys(N.scriptState(C, L, 'ar')?.items ?? {})[0] ?? '';
    let own: { reps: number; ivl: number; ease: number; lapses: number; streak: number; due: number } | null = null;
    setProgressHook({
      introduce: (_L, r) => calls.push(`introduce ${r.kind} ${r.key} ${r.node ?? '-'} ${r.day}`),
      review: (_L, r, t, g) => (calls.push(`review ${r.kind} ${r.key} ${t} ${String(g)} ${r.day}`), own),
      check: (_L, c, n, s, d) => calls.push(`check ${c} ${n} ${s} ${d}`),
      step: (_L, c, n, s, d) => calls.push(`step ${c} ${n} ${s} ${d}`),
      practise: (_L, c, f, k, n, d) => calls.push(`practise ${c} ${f} ${k}/${n} ${d}`),
    });
    try {
      const a = de[0] ?? '',
        b = de[1] ?? '',
        node = lexOf(C, 'de')[a]?.node;
      N.introduce(C, L, 'de', a, 3);
      N.introduce(C, L, 'de', a, 4);
      N.review(C, L, 'de', b, 'r', 'good', 5);
      assert.equal(L.langs['de']?.items[b]?.r?.ivl, 1, 'null from the hook: SM-2');
      own = { reps: 9, ivl: 40, ease: 2.5, lapses: 0, streak: 9, due: 45 };
      N.review(C, L, 'de', b, 'p', 4, 5);
      assert.equal(L.langs['de'].items[b].p?.ivl, 40, "the hook's track is kept");
      assert.throws(() => N.review(C, L, 'de', b, 'p', 'maybe', 5), /unknown grade/);
      N.introduceGlyph(C, L, 'ar', glyph, 6);
      N.reviewGlyph(C, L, 'ar', glyph, 'r', true, 6);
      N.recordCheck(C, L, 'de', nid, 0.5, 7);
      N.recordStep(C, L, 'de', nid, 'tr', 7);
      N.recordStep(C, L, 'de', nid, 'tr', 8);
      N.practiceFunction(C, L, 'de', 'fn.case', 1, 2, 7);
      assert.deepEqual(calls, [
        `introduce word ${a} ${node ?? '-'} 3`,
        `review word ${b} r good 5`,
        `review word ${b} p 4 5`,
        `introduce glyph ${glyph} - 6`,
        `review glyph ${glyph} r true 6`,
        `check de ${nid} 0.5 7`,
        `step de ${nid} tr 7`,
        `practise de fn.case 1/2 7`,
      ]);
    } finally {
      setProgressHook(null);
    }
  });
});
