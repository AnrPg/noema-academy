/* noema-lite — exercise.restates and the honest labels (restates.ts, quality.ts difficulty.steps / tag.exam / mix.difficulty;
   tools/CONTENT_SPEC.md Q4–Q4c, user rule 2026-12-18). The DNA lesson below states, word for word, both facts its two exercises
   asked; they were tagged exam trap and one rated difficulty 3. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restatement, sameStem, words } from './restates.ts';
import { checkQuality } from './quality.ts';
import { QUALITY } from './rules.ts';

const CHK = QUALITY.checks.find(c => c.id === 'exercise.restates');
const CFG = {
  minStems: CHK?.minStems ?? 3,
  share: CHK?.share ?? 0.6,
  answerStems: CHK?.answerStems ?? 3,
  answerShare: CHK?.answerShare ?? 0.75,
  stop: CHK?.stop ?? [],
};
const LESSON = [
  {
    id: 'ch01-s01',
    blocks: [
      { t: 'p', text: 'Κάθε νουκλεοτίδιο έχει τρία μέρη: ένα σάκχαρο, ένα φωσφορικό και μια **αζωτούχα βάση**.' },
      {
        t: 'callout',
        kind: 'exam',
        title: 'Πού είναι η πληροφορία;',
        text: 'Ο σκελετός σάκχαρο–φωσφορικό είναι ίδιος σε κάθε θέση· μόνο η σειρά των βάσεων διαφέρει, άρα εκεί βρίσκεται η πληροφορία της αλληλουχίας.',
      },
    ],
  },
];
const opts = (o: string[]) => o;
const PREDICT = {
  id: 'ch01-e001',
  type: 'predict',
  section: 'ch01-s01',
  difficulty: 3,
  tags: ['exam'],
  q: 'Παίρνεις ένα κομμάτι DNA με αλληλουχία βάσεων A, G, C, T και φτιάχνεις ένα δεύτερο με τις ίδιες βάσεις σε σειρά T, C, G, A. Πρόβλεψε: τι από τα δύο μόρια είναι διαφορετικό;',
  options: opts([
    'Ο σκελετός σάκχαρο–φωσφορικό',
    'Μόνο η σειρά των βάσεων, δηλαδή η πληροφορία',
    'Το είδος του σακχάρου',
    'Ο αριθμός των φωσφορικών',
  ]),
  answer: 1,
};
const CHOOSE = {
  id: 'ch01-e002',
  type: 'mcq',
  section: 'ch01-s01',
  difficulty: 1,
  tags: ['exam'],
  q: 'Ποιο μέρος φέρει κυρίως την πληροφορία αλληλουχίας;',
  options: opts(['Σάκχαρο', 'Αζωτούχα βάση', 'Mg²⁺', 'Φωσφορικό']),
  answer: 1,
};

test('stems match across inflection and accents', () => {
  assert.ok(sameStem('βαση', 'βασεων') && sameStem('σειρα', 'σειρες') && sameStem('sugar', 'sugars'));
  assert.ok(!sameStem('βαση', 'σειρα') && !sameStem('sugar', 'phosphate'));
  assert.deepEqual(words('Ποιο μέρος φέρει την Πληροφορία;', new Set(CFG.stop)), ['φερει', 'πληροφορια']);
});

test('both DNA exercises restate the lesson, whatever their format', () => {
  assert.ok(restatement(PREDICT, LESSON, CFG), 'the predict exercise is the lesson sentence in a scenario');
  assert.ok(restatement(CHOOSE, LESSON, CFG), 'the mcq asks the lesson sentence');
});

test('an exercise that needs a step beyond the text is not a restatement', () => {
  const beyond = {
    ...PREDICT,
    q: 'Μια μετάλλαξη αλλάζει το σάκχαρο ενός νουκλεοτιδίου σε ριβόζη αλλά κρατά τη βάση. Θα αλλάξει η πρωτεΐνη που κωδικοποιείται;',
    options: opts(['Όχι: το κωδικόνιο μένει ίδιο', 'Ναι: κάθε αλλαγή αλλάζει την πρωτεΐνη', 'Μόνο αν αλλάξει και το φωσφορικό']),
    answer: 0,
  };
  assert.equal(restatement(beyond, LESSON, CFG), null);
  const later = { ...CHOOSE, section: 'ch01-s00' }; // a section the chapter does not have: nothing before it
  assert.equal(restatement(later, LESSON, CFG), null);
  assert.equal(restatement({ ...CHOOSE, type: 'order', items: ['a', 'b'] }, LESSON, CFG), null, 'types without one answer in words');
});

const chapter = (exercises: object[]) => ({ id: 'ch01', sections: LESSON, exercises });
const rulesOf = (exercises: object[], rules: number) =>
  checkQuality(chapter(exercises), { authoring: { rules } })
    .filter(i => ['exercise.restates', 'difficulty.steps', 'tag.exam', 'mix.difficulty'].includes(i.rule))
    .map(i => `${i.level}:${i.rule}:${i.msg}`);

test('the checker: a restatement is difficulty 1 and never an exam trap; errors from rules 4, warnings before', () => {
  const got = rulesOf([PREDICT, CHOOSE], 4);
  assert.ok(got.some(x => x.startsWith('error:exercise.restates:') && x.includes('ch01-e001')));
  assert.ok(got.some(x => x.startsWith('error:exercise.restates:') && x.includes('ch01-e002')));
  const msg = checkQuality(chapter([PREDICT]), { authoring: { rules: 4 } }).find(i => i.rule === 'exercise.restates')?.msg ?? '';
  assert.match(msg, /difficulty 3 → 1, no exam tag/);
  assert.ok(
    got.some(x => x.startsWith('error:difficulty.steps:')),
    'difficulty 3 without its steps',
  );
  assert.ok(
    got.some(x => x.startsWith('error:tag.exam:')),
    'exam without its trap',
  );
  assert.ok(
    got.some(x => x.startsWith('error:mix.difficulty:')),
    'fewer than 2 real difficulty-3 exercises',
  );
  const old = rulesOf([PREDICT, CHOOSE], 3);
  assert.ok(old.length > 0 && old.filter(x => !x.includes('mix.difficulty')).every(x => x.startsWith('warn:')), 'older packs: warnings');
});

test('the checker: honest labels pass', () => {
  const trap = {
    option: 0,
    misconception: 'Learners think the sugar–phosphate backbone carries information because it is the larger, visible part of the strand.',
    evidence: 'Common errors list of the course textbook, chapter 1',
  };
  const hard = (id: string) => ({
    id,
    type: 'mcq',
    section: 'ch01-s01',
    difficulty: 3,
    tags: ['exam'],
    q: 'Μια μετάλλαξη αλλάζει το σάκχαρο ενός νουκλεοτιδίου σε ριβόζη αλλά κρατά τη βάση. Θα αλλάξει η πρωτεΐνη που κωδικοποιείται;',
    options: ['Ναι: ο σκελετός άλλαξε', 'Όχι: το κωδικόνιο μένει ίδιο', 'Μόνο αν αλλάξει και το φωσφορικό'],
    answer: 1,
    beyond: [
      'Connect the unchanged base to an unchanged codon on the template strand',
      'Conclude that the amino acid, read from the codon, stays the same',
    ],
    trap,
  });
  const honest = [{ ...CHOOSE, tags: ['pitfall'] }, { ...PREDICT, difficulty: 1, tags: ['concept'] }, hard('ch01-e003'), hard('ch01-e004')];
  assert.deepEqual(rulesOf(honest, 4), []);
  assert.ok(
    rulesOf([...honest.slice(0, 3), { ...hard('ch01-e004'), trap: { ...trap, option: 1 } }], 4).some(x => x.includes('trap.option')),
    'the trap option is a wrong option',
  );
});

test('numbers are compared exactly: a new calculation is not the lesson’s worked example', () => {
  const lesson = [
    {
      id: 's1',
      blocks: [{ t: 'p', text: 'A rectangle of 4 cm by 5 cm has a perimeter of 18 centimeters: twice the sum of its sides.' }],
    },
  ];
  const ex = (q: string, right: string) => ({
    id: 'e1',
    type: 'mcq',
    section: 's1',
    difficulty: 2,
    tags: ['calc'],
    q,
    options: [right, 'something else entirely'],
    answer: 0,
  });
  assert.equal(restatement(ex('What is the perimeter of a rectangle of 7 cm by 8 cm?', '30 centimeters perimeter'), lesson, CFG), null);
  assert.ok(restatement(ex('What is the perimeter of a rectangle of 4 cm by 5 cm?', '18 centimeters perimeter'), lesson, CFG));
});

test('only the answer in the text: a new case that names its step beyond the text passes', () => {
  const lesson = [
    {
      id: 'ch01-s01',
      blocks: [
        {
          t: 'p',
          text: 'Autosomal recessive inheritance: a trait that skips generations, appears in both sexes, and needs two copies of the allele.',
        },
      ],
    },
  ];
  const pedigree = {
    id: 'ch01-e001',
    type: 'mcq',
    section: 'ch01-s01',
    difficulty: 2,
    tags: ['concept'],
    q: 'Two unaffected cousins marry; two of their five children, a son and a daughter, are affected. Which mode fits?',
    options: ['Autosomal recessive inheritance', 'X-linked dominant', 'Mitochondrial'],
    answer: 0,
  };
  assert.equal(restatement(pedigree, lesson, CFG)?.kind, 'answer');
  const issues = (e: object) =>
    checkQuality({ id: 'ch01', sections: lesson, exercises: [e] }, { authoring: { rules: 4 } }).filter(i => i.rule === 'exercise.restates');
  assert.equal(issues(pedigree).length, 1, 'without its step, flagged');
  assert.match(issues(pedigree)[0]?.msg ?? '', /name the step beyond the text in beyond/);
  assert.equal(
    issues({ ...pedigree, beyond: ['Unaffected parents with affected children of both sexes: both parents carry it'] }).length,
    0,
  );
});
