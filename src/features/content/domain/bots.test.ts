/* noema-lite — the no-knowledge bots (bots.ts, docs/ANSWER_LEAKS.md §4): a bank whose keys are always the longest option is
   passed by the Longest Bot and the classifier, a fair bank by none; ties are split; the bands; the true/false bots. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandOf, botIssues, botReport, runBank, runBots, translationBotIssues, type BotResult, type LeakBank } from './bots.ts';
import { leakGate } from './leaks.ts';

// the gate as it works when it is on (LEAKS.enforced is off for now at the owner's request: leaks.test.ts tests the switch)
leakGate.enforced = true;

const bot = (b: LeakBank | undefined, id: string): BotResult => {
  const r = b?.bots.find(x => x.id === id);
  assert.ok(r, id);
  return r;
};

const WORDS = ['alpha', 'bravo', 'delta', 'gamma', 'hotel', 'india', 'kappa', 'sigma', 'omega', 'theta', 'zebra', 'lemon'];
const w = (k: number, n: number): string => Array.from({ length: n }, (_, i) => WORDS[(k + i) % WORDS.length]).join(' ');
/** n questions in each of 3 chapters; leaky: the key is the longest option, else every option has the same length */
function bank(leaky: boolean, n = 20): unknown[] {
  return ['ch01', 'ch02', 'ch03'].map((cid, c) => ({
    id: cid,
    sections: [],
    exercises: Array.from({ length: n }, (_, k) => {
      const key = (k * 7 + c) % 4;
      return {
        id: `${cid}-e${k}`,
        type: 'mcq',
        q: `Question ${k}?`,
        options: [0, 1, 2, 3].map(i => w(k + i * 3, leaky && i === key ? 7 : 3)),
        answer: key,
      };
    }),
  }));
}

test('bands', () => {
  assert.deepEqual([bandOf(2), bandOf(5), bandOf(10), bandOf(43)], ['low', 'watch', 'review', 'high']);
});

test('a leaky bank: the Longest Bot and the classifier win, flagged', () => {
  const b = runBank(bank(true), 'en');
  const longest = bot(b, 'longest');
  assert.equal(longest.score, 1);
  assert.equal(longest.chance, 0.25);
  assert.equal(longest.advantage, 75);
  assert.equal(longest.flagged, true);
  assert.equal(bot(b, 'random').advantage, 0);
  assert.ok((b.classifier?.advantage ?? 0) > 50, JSON.stringify(b.classifier));
  assert.match(botReport([b]), /⚠ Longest Bot: 100 % vs chance 25 %/);
});

test('a fair bank: ties are split, so a bot that sees no difference sits at chance and nothing is flagged', () => {
  const b = runBank(bank(false), 'en');
  const longest = bot(b, 'longest');
  assert.equal(longest.score, 0.25);
  assert.equal(longest.advantage, 0);
  assert.ok(!b.bots.some(r => r.flagged && !r.note), JSON.stringify(b.bots.filter(r => r.flagged)));
});

test('the order bots read the order as written and are never flagged (the app shuffles)', () => {
  const chapters = bank(false).map(c => ({
    ...(c as Record<string, unknown>),
    exercises: (c as { exercises: Record<string, unknown>[] }).exercises.map(e => ({ ...e, answer: 0 })),
  }));
  const first = bot(runBank(chapters, 'en'), 'first');
  assert.equal(first.score, 1);
  assert.equal(first.flagged, false);
});

test('true / false: a bank where nearly every statement is false is passed by the Always Error Bot', () => {
  const tf = (answer: boolean, k: number) => ({ id: `e${k}`, type: 'tf', q: `Statement ${k}.`, answer });
  const ch = { id: 'ch01', exercises: Array.from({ length: 40 }, (_, k) => tf(k % 10 === 0, k)) };
  const b = runBank([ch], 'en');
  const err = bot(b, 'error');
  assert.equal(err.score, 0.9);
  assert.equal(err.flagged, true);
  assert.equal(bot(b, 'noerror').flagged, false);
});

test('pictures: the Centre Bot on hotspots that are always in the middle', () => {
  const media = {
    m1: {
      w: 100,
      h: 100,
      regions: [
        { id: 'mid', shape: 'rect', x: 40, y: 40, w: 20, h: 20 },
        { id: 'tl', shape: 'rect', x: 0, y: 0, w: 10, h: 10 },
        { id: 'br', shape: 'circle', cx: 90, cy: 90, r: 5 },
      ],
    },
  };
  const ch = {
    id: 'ch01',
    exercises: Array.from({ length: 25 }, (_, k) => ({ id: `e${k}`, type: 'img_hotspot', media: 'm1', q: 'Where?', answer: ['mid'] })),
  };
  const b = runBots({ subject: { language: 'en' }, chapters: [ch], media });
  assert.equal(bot(b[0], 'centre').score, 1);
  assert.equal(bot(b[0], 'largest').score, 1);
});

test('runBots: one bank per language', () => {
  const chapters = bank(true, 5);
  const b = runBots({ subject: { language: 'en' }, chapters, translations: { el: { chapters }, 'pt-PT': { chapters } } });
  assert.deepEqual(
    b.map(x => x.lang),
    ['en', 'el', 'pt'],
  );
});

test('multiple response: chance is one set of the size the app announces', () => {
  const ch = {
    id: 'ch01',
    exercises: Array.from({ length: 25 }, (_, k) => ({
      id: `e${k}`,
      type: 'mcq',
      q: `Q${k}?`,
      options: ['alpha', 'bravo', 'delta', 'gamma'],
      answer: [0, 1],
      multi: true,
    })),
  };
  const b = runBank([ch], 'en');
  const half = bot(b, 'half');
  assert.equal(half.chance, 0.167);
  assert.equal(half.advantage, 0);
  assert.equal(bot(b, 'all').flagged, false);
});

test('choices shown as written: a key always in first place is flagged there', () => {
  const ch = {
    id: 'ch01',
    exercises: Array.from({ length: 25 }, (_, k) => ({
      id: `e${k}`,
      type: 'flaw',
      q: `F${k}`,
      lines: ['l1', 'l2', 'l3'],
      flaws: [0],
      reasons: ['alpha', 'bravo', 'delta'],
      reason: 0,
    })),
  };
  const b = runBank([ch], 'en');
  assert.equal(bot(b, 'first').flagged, false);
  assert.equal(bot(b, 'first.fixed').flagged, true);
});

test('runBots names translations stored as separate files', () => {
  const b = runBots({ subject: { language: 'en' }, chapters: bank(false, 2), translations: { el: { file: true, chapters: 3 } } });
  assert.deepEqual(b[0]?.notAudited, ['el']);
  assert.match(botReport(b), /Not run: the translations el are separate files/);
});

test('leak.bots: a flagged bot is an error for a new Claude-made pack, a warning for an older one, and names what to rewrite', () => {
  const chapters = bank(true);
  const fresh = { builtAt: '2027-01-01T00:00:00Z', subject: { language: 'en', authoring: { by: 'claude' } }, chapters };
  const r = botIssues(fresh);
  assert.ok(
    r.errors.some(m => m.startsWith('[leak.bots] en: Longest Bot') && /ch01-e0/.test(m)),
    r.errors.join('\n'),
  );
  const old = botIssues({ ...fresh, builtAt: '2026-01-01T00:00:00Z' });
  assert.deepEqual(old.errors, []);
  assert.ok(old.warnings.length > 0);
  assert.deepEqual(botIssues({ ...fresh, chapters: bank(false) }).errors, []);
});

test('the gate skips the classifier; translations and Gemini packs go through it too', () => {
  assert.equal(runBank(bank(true), 'en', {}, { classifier: false }).classifier, null);
  const pack = { subject: { id: 'x', language: 'en' }, chapters: bank(false), builtAt: '2027-01-01T00:00:00Z' };
  const tr = { format: 'noema-translation', v: 1, pack: 'x', locale: 'de', chapters: bank(true) };
  const hard = translationBotIssues(tr, pack, true);
  assert.ok(
    hard.errors.some(m => m.startsWith('[leak.bots] de: Longest Bot')),
    hard.errors.join('\n'),
  );
  assert.deepEqual(translationBotIssues(tr, pack).errors, []);
  assert.ok(translationBotIssues(tr, { ...pack, generatedBy: 'gemini' }).errors.length > 0);
  assert.deepEqual(translationBotIssues({ ...tr, chapters: bank(false) }, pack, true).errors, []);
});
