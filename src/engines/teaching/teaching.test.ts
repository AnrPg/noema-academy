import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkManifest } from '../../plugins/index.ts';
import type { CompiledLibrary, DiagnosisScenario, DialogueScenario, Text } from '../../contracts/tdev.ts';
import { TEACHING_ENGINES, teachingEngines } from './index.ts';
import { rng, shuffled } from './prng.ts';
import { dialogueEngine } from './dialogue.ts';
import { diagnosisEngine } from './diagnosis.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const t = (en: string): Text => ({ en, el: en, ru: en, de: en, fr: en });

test('the engines are plugins of kind simulation with sound manifests', () => {
  for (const e of TEACHING_ENGINES) {
    assert.deepEqual(checkManifest(e.manifest), [], e.manifest.id);
    assert.equal(e.manifest.kind, 'simulation');
    assert.equal(e.manifest.id, e.engine.id);
  }
  assert.deepEqual([...teachingEngines().keys()], ['dialogue@1', 'diagnosis@1', 'classroom@1', 'practicum@1']);
});

test('no clock and no Math.random in the engines', () => {
  for (const f of fs.readdirSync(HERE).filter(x => x.endsWith('.ts') && !x.endsWith('.test.ts'))) {
    const src = fs.readFileSync(path.join(HERE, f), 'utf8');
    assert.doesNotMatch(src, /Math\.random|Date\.now|new Date\(|performance\.now/, f);
  }
});

test('the seeded numbers: the same seed, the same stream; another seed, another', () => {
  const a = rng(7),
    b = rng(7),
    c = rng(8);
  const xs = Array.from({ length: 5 }, () => a());
  assert.deepEqual(
    xs,
    Array.from({ length: 5 }, () => b()),
  );
  assert.notDeepEqual(
    xs,
    Array.from({ length: 5 }, () => c()),
  );
  assert.ok(xs.every(x => x >= 0 && x < 1));
  assert.deepEqual(shuffled(rng(3), [1, 2, 3, 4, 5]), shuffled(rng(3), [1, 2, 3, 4, 5]));
});

const beat = (id: string, effects: Record<string, number>[]) => ({
  id,
  variants: [
    { id: 'a', text: t(`${id} a`) },
    { id: 'b', text: t(`${id} b`) },
  ],
  options: effects.map((e, i) => ({
    id: `o${String(i)}`,
    text: t(`move ${String(i)}`),
    terms: [],
    effects: e,
    feedback: t(`after ${String(i)}`),
  })),
});
const dialogue: DialogueScenario = {
  id: 'test-dialogue',
  version: '1.0.0',
  engine: 'dialogue@1',
  audience: 'any',
  title: t('Test'),
  summary: t('Test'),
  terms: ['wait-time'],
  minutes: 2,
  criteria: [{ id: 'c', label: t('C') }],
  beats: [beat('b1', [{ c: 2 }, { c: -2 }, { c: 0 }]), beat('b2', [{ c: 1 }, { c: -1 }])],
};

test('dialogue@1: a run folds from seed and actions; the best moves score 10 000, the worst 0', () => {
  const v0 = dialogueEngine.view(dialogue, null, 11, [], 'en');
  assert.equal(v0.finished, false);
  assert.equal(dialogueEngine.view(dialogue, null, 11, [], 'en').situation !== undefined, true);
  assert.deepEqual(dialogueEngine.view(dialogue, null, 11, ['o0'], 'fr'), dialogueEngine.view(dialogue, null, 11, ['o0'], 'fr'));
  assert.equal(dialogueEngine.result(dialogue, null, 11, ['o0'], null), null, 'not over yet');
  assert.deepEqual(dialogueEngine.result(dialogue, null, 11, ['o0', 'o0'], null), { criteria: { c: 10_000 }, total: 10_000 });
  assert.deepEqual(dialogueEngine.result(dialogue, null, 11, ['o1', 'o1'], null), { criteria: { c: 0 }, total: 0 });
  assert.deepEqual(dialogueEngine.check(dialogue, null, 11, ['nope']), { rule: 'unknown_option' });
  assert.deepEqual(dialogueEngine.check(dialogue, null, 11, ['o0', 'o0', 'o0']), { rule: 'finished' });
  // some seeds open with another variant or order the moves otherwise
  const opening = new Set(Array.from({ length: 20 }, (_, s) => JSON.stringify(dialogueEngine.view(dialogue, null, s, [], 'en'))));
  assert.ok(opening.size > 1, 'the seed decides the variant and the order');
});

test('dialogue@1: a criterion no beat met tells apart is not measured: it stays out of the total and of the criteria (review S2-16, round 2 S2-R2-10)', () => {
  const flat: DialogueScenario = {
    ...dialogue,
    criteria: [
      { id: 'c', label: t('C') },
      { id: 'flat', label: t('Flat') },
    ],
    beats: [
      beat('b1', [
        { c: 2, flat: 1 },
        { c: -2, flat: 1 },
      ]),
      beat('b2', [{ c: 1 }, { c: -1 }]),
    ],
  };
  assert.deepEqual(dialogueEngine.result(flat, null, 11, ['o1', 'o1'], null), { criteria: { c: 0 }, total: 0 });
});

test('dialogue@1: the debrief maps every branch of each beat met, in the order the run offered them, yours among them', () => {
  const view = dialogueEngine.view(dialogue, null, 11, [], 'en') as unknown as { options: { id: string }[] };
  const d = dialogueEngine.debrief(dialogue, null, 11, ['o2', 'o0'], null, 'en') as {
    steps: { chose: { id: string }; options: { id: string; feedback: string; tone: string }[] }[];
  };
  assert.equal(d.steps.length, 2);
  const first = d.steps[0];
  assert.ok(first, 'the run has a first step');
  assert.deepEqual(
    first.options.map(o => o.id),
    view.options.map(o => o.id),
  );
  const tones = Object.fromEntries(first.options.map(o => [o.id, o.tone]));
  assert.deepEqual(tones, { o0: 'best', o1: 'weak', o2: 'weak' }, 'the best move, and moves that do not help');
  assert.equal(first.chose.id, 'o2');
  assert.equal(first.options.find(o => o.id === 'o1')?.feedback, 'after 1', 'a branch not taken says what it leads to');
});

const item = (id: string, answer: number) => ({
  id,
  type: 'mcq' as const,
  q: t(id),
  options: [t('A'), t('B'), t('=')],
  answer,
  whyTags: [null, null, null],
});
const diag: DiagnosisScenario = {
  id: 'test-diagnosis',
  version: '1.0.0',
  engine: 'diagnosis@1',
  audience: 'any',
  title: t('D'),
  summary: t('D'),
  terms: ['diagnostic-test'],
  minutes: 3,
  concept: t('decimals'),
  held: 1,
  judge: 2,
  maxProbes: 3,
  library: {
    misconceptions: [
      { id: 'll', concept: 'x', wrong: t('ll'), right: t('r'), status: 'checked', rivals: ['sl'], remediation: [] },
      { id: 'sl', concept: 'x', wrong: t('sl'), right: t('r'), status: 'checked', rivals: ['ll'], remediation: [] },
    ],
    exercises: [item('p1', 1), item('p2', 1), item('p3', 2), item('p4', 0), item('blind', 1)],
  },
};
// p1, p3 tell ll from both rivals; p2 tells sl apart; blind tells nothing apart
const lib: CompiledLibrary = {
  misconceptions: [
    { id: 'll', predicts: { p1: 0, p3: 1, p4: 1 }, failures: ['proactive_interference'] },
    { id: 'sl', predicts: { p2: 0, p3: 0 }, failures: ['analogy_overreach'] },
  ],
};

test('diagnosis@1: two different good probes both earn full credit; a blind probe costs a quarter', () => {
  // find seeds where the hidden misconception is ll and p1, p3 and blind are all in the bank
  const seeds = Array.from({ length: 300 }, (_, s) => s).filter(s => {
    const v = diagnosisEngine.view(diag, lib, s, [], 'en') as unknown as { bank: { id: string }[]; reconstruction: { id: string }[] };
    const debrief = diagnosisEngine.debrief(diag, lib, s, [], null, 'en') as { hidden: { id: string } };
    const bank = new Set(v.bank.map(b => b.id));
    return debrief.hidden.id === 'll' && bank.has('p1') && bank.has('p3') && bank.has('blind');
  });
  assert.ok(seeds.length > 0);
  const seed = seeds[0] ?? 0;
  const v = diagnosisEngine.view(diag, lib, seed, [], 'en') as unknown as { reconstruction: { id: string }[]; judgements: unknown[] };
  const answer = { hypothesis: 'll', predictions: v.reconstruction.map(() => 0), judgements: v.judgements.map(() => true) };
  const probing = (actions: string[]) => {
    const r = diagnosisEngine.result(diag, lib, seed, actions, answer);
    assert.ok(r && !('rule' in r));
    return r.criteria['probing'];
  };
  assert.equal(probing(['p1']), 10_000, 'p1 alone tells ll from sl and from the right model');
  assert.equal(probing(['p3']), 10_000, 'p3, another good probe, earns the same');
  assert.equal(probing(['p1', 'blind']), 7500, 'a probe that tells nothing apart costs a quarter');
  const r = diagnosisEngine.result(diag, lib, seed, ['p1'], answer);
  assert.ok(r && !('rule' in r));
  assert.equal(r.criteria['accuracy'], 10_000);
  const wrong = diagnosisEngine.result(diag, lib, seed, ['p1'], { ...answer, hypothesis: 'none' });
  assert.ok(wrong && !('rule' in wrong));
  assert.equal(wrong.criteria['accuracy'], 0);
  assert.deepEqual(diagnosisEngine.check(diag, lib, seed, ['p1', 'p1']), { rule: 'asked' });
  assert.deepEqual(
    (diagnosisEngine.view(diag, lib, seed, [], 'en') as unknown as { failures: string[] }).failures,
    ['analogy_overreach', 'proactive_interference'],
    'the view offers the failure subtypes of the whole library, never only the hidden one’s',
  );
  assert.deepEqual(diagnosisEngine.result(diag, lib, seed, ['p1'], { ...answer, predictions: [] }), { rule: 'predictions' });
});

test('diagnosis@1: the learner sometimes has the right idea, and "no misconception" is then the right diagnosis', () => {
  const hiddenOf = (s: number) => (diagnosisEngine.debrief(diag, lib, s, [], null, 'en') as { hidden: { id: string } }).hidden.id;
  const seeds = Array.from({ length: 300 }, (_, s) => s);
  const counts = new Map<string, number>();
  for (const s of seeds) counts.set(hiddenOf(s), (counts.get(hiddenOf(s)) ?? 0) + 1);
  assert.deepEqual([...counts.keys()].sort(), ['ll', 'none', 'sl'], 'the right idea is drawn too');
  assert.ok((counts.get('none') ?? 0) > 60, 'about one in three (1 in n + 1): ' + String(counts.get('none')));
  const seed = seeds.find(s => hiddenOf(s) === 'none') ?? 0;
  const v = diagnosisEngine.view(diag, lib, seed, [], 'en') as unknown as {
    reconstruction: { id: string }[];
    judgements: unknown[];
  };
  const key: Record<string, number> = { p1: 1, p2: 1, p3: 2, p4: 0, blind: 1 };
  const answer = {
    hypothesis: 'none',
    predictions: v.reconstruction.map(i => key[i.id] ?? 0),
    judgements: v.judgements.map(() => true),
  };
  const r = diagnosisEngine.result(diag, lib, seed, [], answer);
  assert.ok(r && !('rule' in r));
  assert.equal(r.criteria['accuracy'], 10_000);
  assert.equal(r.criteria['reconstruction'], 10_000, 'the learner answers the key: predicting the key is right');
  const over = diagnosisEngine.result(diag, lib, seed, [], { ...answer, hypothesis: 'll' });
  assert.ok(over && !('rule' in over));
  assert.equal(over.criteria['accuracy'], 0, 'over-diagnosis is wrong');
  const d = diagnosisEngine.debrief(diag, lib, seed, [], answer, 'en') as {
    hidden: { id: string; wrong: string; remediation: unknown[] };
    failures: unknown[];
  };
  assert.deepEqual([d.hidden.id, d.hidden.wrong, d.hidden.remediation, d.failures], ['none', '', [], []]);
});
