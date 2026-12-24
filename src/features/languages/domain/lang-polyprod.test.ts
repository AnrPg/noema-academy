/* P6 (the polyglot layer) and P7 (production and reading) of the language runtime on the mini course of the tests
   (tests/fixtures/lang-mini): parallel sentences, bridges, polyglot items and the session step; typed answers, numbers, the AI's
   tasks. tools/lang_golden.mjs compares every function with the golden fixtures of engine/langcore.js. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import * as N from './lang-api.ts';
import type { Course, Learner } from './lang-types.ts';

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
/** A learner who knows every word of every language (both tracks reviewed). */
function knowsAll(C: Course): Learner {
  const L = N.newLearner(C, {});
  for (const c of C.languages)
    for (const id of Object.keys(C.lang[c]?.lex ?? {})) {
      N.introduce(C, L, c, id, 1);
      for (let d = 1; d < 4; d++) {
        N.review(C, L, c, id, 'r', 'good', d);
        N.review(C, L, c, id, 'p', 'good', d);
      }
    }
  return L;
}

describe('P6 — the polyglot layer', () => {
  test('parallel sentences: groups across languages, the equivalents of a sentence', () => {
    const C = mini(),
      G = N.parallelGroups(C);
    assert.ok(G.length > 0);
    for (const g of G) assert.ok(Object.keys(g.by).length >= 2);
    const g = G[0] as (typeof G)[number],
      [a, b] = Object.keys(g.by) as [string, string],
      sid = (g.by[a] as { id: string }[])[0]?.id as string;
    assert.ok(N.equivalents(C, a, sid, b).length > 0);
    assert.deepEqual(N.equivalents(C, a, sid, a), []);
    assert.ok(b in N.parallelOf(C, a, sid));
  });
  test('bridges: Arabic and Hebrew roots that correspond, a word’s bridges', () => {
    const C = mini(),
      B = N.bridges(C);
    assert.deepEqual(
      B.list.map(b => `${b.kind} ${b.a.lex} ${b.b.lex} ${b.via.join()}`),
      ['cognate ar:akala he:akhal root,etymology', 'cognate ar:basal he:batsal root,etymology'],
    );
    assert.equal(N.bridgesOf(C, 'he', 'he:akhal')[0]?.other.lex, 'ar:akala');
    assert.equal(N.bridges(C), B, 'cached');
    assert.ok(N.rootsCorrespond('أكل', 'אכל'));
    assert.ok(!N.rootsCorrespond('كتب', 'שלם'));
  });
  test('words of other languages named in a text', () => {
    const C = mini(),
      m = N.mentionsIn(C, 'A false friend: German Gift (poison).', 'he');
    assert.deepEqual(
      m.map(x => [x.code, x.word, x.kind]),
      [['de', 'Gift', 'falseFriend']],
    );
  });
  test('polyglot items, and one of them in the daily session', () => {
    const C = mini(),
      L = knowsAll(C);
    for (const t of N.POLY_TYPES) assert.ok(N.polyItems(C, L, t, { max: 3, rng: N.seeded(1) }).length > 0, t);
    assert.deepEqual(N.polyItems(C, L, 'nope'), []);
    const kinds = N.planSession(C, L, { day: 3, minutes: 30 }).steps.map(s => `${s.kind}:${typeof s.type === 'string' ? s.type : ''}`);
    assert.ok(kinds.includes('poly:parallel_align'));
    assert.ok(!N.planSession(C, L, { day: 3, minutes: 4 }).steps.some(s => s.kind === 'poly'), 'not in a session under 5 minutes');
    for (const t of ['parallel_translate', 'parallel_align', 'which_language', 'cognate_bridge', 'compare_rule'])
      assert.equal(typeof N.GEN[t], 'function');
  });
});

describe('P7 — production and reading', () => {
  test('a typed answer: as stored, an orthographic variant, or not decided here', () => {
    const C = mini(),
      s = C.lang.de?.sentences[0] as NonNullable<Course['lang'][string]>['sentences'][number];
    assert.equal(s.text, 'Sie isst die Karotte.');
    assert.deepEqual(N.typedAnswer(C, 'de', s, 'sie isst die Karotte'), { ok: true, how: 'exact' });
    assert.deepEqual(N.typedAnswer(C, 'de', s, 'Sie isst die karotte'), { ok: false, how: null });
    assert.deepEqual(N.typedAnswer(C, 'de', s, '  '), { ok: false, how: null });
    const r = N.checkText(C, 'de', 'Sie isst die Banane.', new Set<string>());
    assert.ok(r.unknown.includes('Banane') || r.unlearned.length > 0);
  });
  test('items from the bank and the lexicon, and the generators registered', () => {
    const C = mini(),
      L = knowsAll(C);
    assert.ok(N.translateItems(C, L, 'de', { rng: N.seeded(2) }).length > 0);
    assert.ok(N.rewriteItems(C, L, 'de', { rng: N.seeded(2) }).length > 0);
    const T = N.readerTexts(C, L, 'de');
    assert.ok(T.length > 0);
    for (const t of ['translate', 'rewrite', 'expand', 'number_words', 'clock', 'date', 'register', 'dialogue_turn'])
      assert.equal(typeof N.GEN[t], 'function');
  });
  test('numbers, Hebrew “and”, frames, turns', () => {
    assert.equal(N.digitsIn('ar', 42), '٤٢');
    assert.equal(N.digitsIn('de', 42), '42');
    assert.equal(N.heAnd('בְּ'), null);
    assert.equal(N.heAnd('שָׁלוֹשׁ'), '\u05d5\u05b0שָׁלוֹשׁ'.normalize('NFC'));
    assert.equal(N.heAnd('אֲנִי'), '\u05d5\u05b7אֲנִי'.normalize('NFC'));
    assert.equal(N.frameFamily('fr.notlike'), 'like');
    assert.equal(N.frameFamily('x'), 'x');
    const t = (x: string, p?: boolean): { t: string; p?: boolean } => (p ? { t: x, p } : { t: x });
    assert.equal(N.turnsOf({ tokens: [t('Wie'), t('geht’s'), t('?', true), t('Gut'), t('.', true)] }).length, 2);
    assert.equal(N.numberWord(mini(), 'de', 21), null, 'the mini course has no number words');
  });
  test('the AI’s tasks are English prompts with the native rule and the known words', () => {
    const C = mini(),
      L = knowsAll(C);
    const j = N.aiTask(C, L, 'de', { kind: 'translate', gloss: 'She eats the carrot.', reference: ['Sie isst die Karotte.'], answer: 'x' });
    assert.equal(j.name, 'verdict');
    assert.match(j.system, /^\[noema:lang-judge\]/);
    assert.match(j.prompt, /"Sie isst die Karotte\."/);
    assert.equal(N.aiTask(C, L, 'de', { kind: 'compose', prompt: 'Write.', answer: 'y' }).name, 'rubric');
    const r = N.readerTask(C, L, 'de');
    assert.deepEqual(r.validate({ sentences: [{ text: 'Sie isst die Karotte.' }] }), []);
    const tt = N.tutorTask(C, L, 'de', { intent: 'chat' });
    assert.match(tt.system, /A conversation at my level/);
    assert.equal(tt.context.total, Object.keys(C.lang.de?.lex ?? {}).length);
  });
});
