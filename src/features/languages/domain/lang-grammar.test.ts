/* The grammar lane (P5) and vocabulary depth (P5v) of the language runtime on the mini course of the tests
   (tests/fixtures/lang-mini). tools/lang_golden.mjs compares every function with the golden fixtures of engine/langcore.js. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import * as N from './lang-api.ts';
import type { Course, Learner, Rng } from './lang-types.ts';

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
const rngOf = (seed: number): Rng => {
  let a = seed;
  return () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
};
/** The mini course and a learner who has reviewed every word five times. */
function knowingAll(): { C: Course; L: Learner } {
  const C = N.course(N.readCourse(read, list)),
    L = N.newLearner(C, {});
  for (const code of C.languages)
    for (const id of Object.keys(C.lang[code]?.lex ?? {}))
      for (let d = 1; d < 6; d++) for (const tr of ['r', 'p']) N.review(C, L, code, id, tr, 'good', d);
  return { C, L };
}
type Item = Record<string, unknown>;
const kinds = (items: readonly Item[]): string[] => [...new Set(items.map(i => String(i.kind)))].sort();

describe('the grammar lane (P5)', () => {
  test('a sentence word by word: lexeme, cell, part of speech; punctuation kept', () => {
    const { C } = knowingAll();
    const s = C.lang.de?.sentenceById['de.s.001'];
    assert.ok(s);
    const us = N.sentenceUnits(C, 'de', s);
    assert.deepEqual(
      us.map(u => [u.t, u.pos ?? null]),
      [
        ['Sie', 'PRON'],
        ['isst', 'VERB'],
        ['die', 'DET'],
        ['Karotte', 'NOUN'],
        ['.', null],
      ],
    );
    assert.equal(us[4]?.p, true);
  });
  test('a function gets the P5 types its data allows, and the items check their own answers', () => {
    const { C, L } = knowingAll();
    const k = N.known(C, L, 'de'),
      items = N.exercises(C, L, 'de', 'fn.definite', { k, auto: true, max: 50, rng: rngOf(3) }) as Item[];
    for (const t of ['paradigm', 'analyze', 'contrast', 'parse', 'gloss', 'proofread']) assert.ok(kinds(items).includes(t), t);
    for (const it of items) {
      if (it.type === 'table') {
        const rows = (it as { rows: { hidden?: boolean; accept?: string[] }[] }).rows.filter(r => r.hidden);
        assert.equal(
          N.checkTable(
            it as never,
            rows.map(r => r.accept?.[0]),
          ).ok,
          true,
        );
        assert.equal(
          N.checkTable(
            it as never,
            rows.map(() => 'zzz'),
          ).ok,
          false,
        );
      } else if (it.type === 'slots') {
        const units = (it.units as { slot?: { answer: string[] } }[]).filter(u => u.slot);
        const right = (it.combos as string[][] | undefined)?.[0] ?? units.map(u => u.slot?.answer[0]);
        assert.deepEqual(N.checkSlots(it as never, right), { ok: true, wrong: [] });
      } else if (it.type === 'proofread') {
        const p = it as { wrongAt: number; fix: { accept: string[] } };
        assert.deepEqual(N.checkProofread(p, p.wrongAt, p.fix.accept[0]), { found: true, fixed: true, ok: true });
        assert.equal(N.checkProofread(p, p.wrongAt + 1, p.fix.accept[0]).found, false);
      }
    }
  });
  test('the lane lists the functions of open lessons; a practice block mixes them round robin', () => {
    const { C, L } = knowingAll();
    const lane = N.grammarLane(C, L, 'de');
    assert.ok(lane.every(r => r.fn !== 'fn.overview'));
    const block = N.practiceBlock(C, L, 'de', ['fn.definite', 'fn.plural.noun'], { rng: rngOf(5), max: 6 });
    assert.equal(block.length, 6);
    assert.deepEqual(
      block.slice(0, 2).map(i => i.fn),
      ['fn.definite', 'fn.plural.noun'],
    );
  });
});

describe('vocabulary depth (P5v)', () => {
  test('a compound splits from the end of its lemma; words are masked with or without case', () => {
    const lx = { id: 'x', lemma: 'Krankenpfleger', node: 'n', features: { compound: [{ part: 'kranken' }, { part: 'pfleger' }] } };
    assert.deepEqual(N.compoundSplit(lx), { cuts: [7], pieces: ['Kranken', 'pfleger'], head: 'pfleger' });
    assert.equal(N.compoundSplit({ ...lx, features: { compound: [{ part: 'x' }, { part: 'y' }] } }), null);
    assert.equal(N.maskWords('Das Haus ist alt; HAUS.', ['Haus']), 'Das … ist alt; ….');
  });
  test('depth items come from the stored profiles and review the word on their track', () => {
    const { C, L } = knowingAll();
    const ids = Object.keys(C.lang.de?.lex ?? {}),
      items = N.deepItems(C, L, 'de', ids, { rng: rngOf(7), max: 99 }) as Item[];
    assert.ok(items.length > 0);
    for (const it of items) {
      assert.equal(it.deep, true);
      assert.ok(N.DEEP_TYPES.includes(String(it.kind)));
      assert.equal(it.track, N.deepTrack(String(it.kind)));
    }
    const it = items[0] as Item,
      lex = String(it.lex);
    const before = L.langs.de?.items[lex]?.[String(it.track)] as { reps: number } | undefined;
    N.deepRecord(C, L, 'de', it, false, 10);
    const after = L.langs.de?.items[lex]?.[String(it.track)] as { reps: number; lapses: number } | undefined;
    assert.ok(before && after && after.reps === 0 && after.lapses >= 1);
  });
  test('the daily deepening picks known words not due today, languages in turn', () => {
    const { C, L } = knowingAll();
    const plan = N.deepenPlan(C, L, { day: 6, n: 4, rng: rngOf(9) });
    assert.equal(plan.length, 4);
    assert.ok(plan.every(p => p.item.lex === p.lex && C.lang[p.lang]?.lex[p.lex]));
    assert.ok(new Set(plan.map(p => p.lang)).size > 1);
  });
});
