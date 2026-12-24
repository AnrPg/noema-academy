/* noema-academy — Q5d, pictures that constrain the answer (visual.ts; tools/CONTENT_SPEC.md Q5d, user rule 2026-12-20). The real
   case: "Τα 20 αμινοξέα κατά χημικό χαρακτήρα", six category boxes in a grid placed to fit, every box covered whole (its name,
   its members, its property) and the learner asked to drag the category names onto them: nothing visible decides which name
   goes where. The good versions keep the categories visible and ask for the members, or draw a structure that means something. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPictures, checkVisual, hiddenBy, picturesOf } from './visual.ts';

const box = (id: string, x: number, y: number, label: string) => ({ id, shape: 'rect', x, y, w: 380, h: 150, label });
const CATS = [
  box('small', 40, 80, 'Μικρά / μη πολικά'),
  box('arom', 440, 80, 'Αρωματικά'),
  box('sulf', 40, 250, 'Θειούχα'),
  box('polar', 440, 250, 'Πολικά αφόρτιστα'),
  box('acid', 40, 420, 'Όξινα'),
  box('basic', 440, 420, 'Βασικά'),
];
const GRID = {
  w: 860,
  h: 760,
  sha: 'aaaa',
  credit: 'Drawn by noema-academy',
  license: 'own',
  origin: 'drawn',
  layout: 'arbitrary',
  regions: CATS,
};
/** the exercise of the screenshot: drag the category names onto the covered boxes */
const BAD = {
  id: 'ch01-e040',
  type: 'img_drag',
  section: 'ch01-s01',
  media: 'aa-grid',
  q: 'Σύρε κάθε κατηγορία στη θέση της.',
  targets: ['arom', 'sulf', 'acid', 'basic'],
  distractors: ['Νουκλεοτίδια'],
};
const chapter = (
  exercises: unknown[],
  review: unknown = { visual: exercises.map(e => ({ id: (e as { id: string }).id, decided: true, unique: true, matches: true })) },
) => ({
  id: 'ch01',
  exercises,
  review,
});
const rules = (issues: { rule: string }[]) => [...new Set(issues.map(i => i.rule))].sort();

test('the amino-acid grid: no cue decides where a category name goes', () => {
  const r = checkVisual(chapter([BAD]), { 'aa-grid': GRID }, 5);
  assert.ok(r.every(i => i.level === 'error'));
  assert.deepEqual(rules(r), ['visual.cue']);
  assert.equal(r.length, 4, 'each of the four covered boxes');
});

test('cues that only name the place: the layout is arbitrary, so the place tells nothing', () => {
  const cues = {
    arom: 'the box at the top right of the grid',
    sulf: 'the box in the middle on the left side',
    acid: 'the box at the bottom on the left side',
    basic: 'the box at the bottom on the right side',
  };
  const r = checkVisual(chapter([{ ...BAD, cues }]), { 'aa-grid': GRID }, 5);
  assert.deepEqual(rules(r), ['visual.layout']);
});

test('a cue that points at what the mask hides is no cue', () => {
  const cues = Object.fromEntries(BAD.targets.map(t => [t, { see: 'the members listed inside the box tell its category', at: [t] }]));
  const r = checkVisual(chapter([{ ...BAD, cues }]), { 'aa-grid': GRID }, 5);
  assert.deepEqual(rules(r), ['visual.masked-cue']);
});

test('the good version: the categories stay visible, the members are asked', () => {
  // each box keeps its title (a region of its own, never covered) and has a slot for one member
  const slot = (id: string, x: number, y: number, label: string) => ({ id, shape: 'rect', x, y, w: 160, h: 44, label });
  const regions = [
    ...CATS.map(c => ({ ...c, id: c.id + '-t', h: 50 })),
    slot('m-asp', 150, 520, 'Asp'),
    slot('m-lys', 550, 520, 'Lys'),
    slot('m-cys', 150, 350, 'Cys'),
    slot('m-trp', 550, 180, 'Trp'),
  ];
  const media = {
    'aa-members': {
      ...GRID,
      sha: 'bbbb',
      derivedFrom: 'aa-grid',
      derivedWhy: 'the titles stay, the members are taken out to be placed',
      regions,
    },
    'aa-grid': GRID,
  };
  const GOOD = {
    ...BAD,
    id: 'ch01-e041',
    media: 'aa-members',
    q: 'Σύρε κάθε αμινοξύ στην κατηγορία του.',
    targets: ['m-asp', 'm-lys', 'm-cys', 'm-trp'],
    distractors: ['Gly'],
    cues: {
      'm-asp': { see: 'the box titled acidic: a carboxyl side chain is negative at pH 7', at: ['acid-t'] },
      'm-lys': { see: 'the box titled basic: an amino side chain is positive at pH 7', at: ['basic-t'] },
      'm-cys': { see: 'the box titled sulfur-containing: its side chain carries –SH', at: ['sulf-t'] },
      'm-trp': { see: 'the box titled aromatic: an indole ring in its side chain', at: ['arom-t'] },
    },
  };
  assert.deepEqual(checkVisual(chapter([GOOD]), media, 5), []);
  assert.deepEqual(checkPictures(media, new Set(['aa-members']), 5), []);
});

test('the swap test: two answers with the same cue can be swapped', () => {
  const cues = Object.fromEntries(BAD.targets.map(t => [t, { see: 'a category of amino acids by their side chain', at: ['small'] }]));
  const r = checkVisual(chapter([{ ...BAD, cues }]), { 'aa-grid': GRID }, 5);
  assert.ok(r.some(i => i.rule === 'visual.swap'));
});

test('a picture with placement exercises says whether its layout means something', () => {
  const noLayout = Object.fromEntries(Object.entries(GRID).filter(([k]) => k !== 'layout'));
  const r = checkVisual(chapter([BAD]), { 'aa-grid': noLayout }, 5);
  assert.ok(r.some(i => i.rule === 'visual.layout' && i.msg.includes("layout 'meaningful'")));
  const r2 = checkVisual(chapter([BAD]), { 'aa-grid': { ...GRID, layout: 'meaningful' } }, 5);
  assert.ok(r2.some(i => i.rule === 'visual.layout' && i.msg.includes('layoutWhy')));
});

test('variants: a changed copy with its own file, the original credit and licence, and why', () => {
  const ok = { ...GRID, sha: 'cccc', derivedFrom: 'aa-grid', derivedWhy: 'boxes placed on a charge axis at pH 7' };
  assert.deepEqual(checkPictures({ 'aa-grid': GRID, v: ok }, new Set(), 5), []);
  const same = checkPictures({ 'aa-grid': GRID, v: { ...ok, sha: 'aaaa' } }, new Set(), 5);
  assert.ok(same.some(i => i.msg.includes('changed copy')));
  const cred = checkPictures({ 'aa-grid': GRID, v: { ...ok, license: 'CC BY 4.0' } }, new Set(), 5);
  assert.ok(cred.some(i => i.msg.includes('license')));
  const why = checkPictures({ 'aa-grid': GRID, v: { ...ok, derivedWhy: 'new' } }, new Set(), 5);
  assert.ok(why.some(i => i.msg.includes('derivedWhy')));
  const nowhere = checkPictures({ v: ok }, new Set(), 5);
  assert.ok(nowhere.some(i => i.msg.includes('not another picture')));
});

test('a graph states the title and unit of both axes', () => {
  const plot = { w: 800, h: 500, origin: 'plot', credit: 'x', license: 'own', axes: { x: { title: 't', unit: 's' }, y: { title: 'v' } } };
  const r = checkPictures({ g: plot }, new Set(['g']), 5);
  assert.deepEqual(
    r.map(i => i.rule),
    ['plot.axes'],
  );
  assert.ok(r[0]?.msg.includes('axes.y'));
  assert.deepEqual(
    checkPictures({ g: { ...plot, axes: { x: { title: 't', unit: 's' }, y: { title: 'pH', unit: '' } } } }, new Set(['g']), 5),
    [],
  );
});

test('the answers of a tap can be tapped on a phone (a warning)', () => {
  const pic = {
    ...GRID,
    layout: 'meaningful',
    layoutWhy: 'a map: every part is where it really is',
    regions: [{ id: 'dot', shape: 'circle', cx: 100, cy: 100, r: 10, label: 'Dot' }],
  };
  const e = {
    id: 'ch01-e050',
    type: 'img_hotspot',
    media: 'p',
    q: 'Tap the node that fails first.',
    answer: ['dot'],
    cues: { dot: 'the only node with two incoming arrows and no outgoing one' },
  };
  const r = checkVisual(chapter([e]), { p: pic }, 5);
  assert.deepEqual(
    r.map(i => [i.rule, i.level]),
    [['visual.tap-size', 'warn']],
  );
});

test('the visual blind solve: every picture exercise solved from its rendered picture', () => {
  const cues = Object.fromEntries(
    BAD.targets.map((t, i) => [t, { see: `the property line left visible in box ${String(i)}`, at: ['small'] }]),
  );
  const e = { ...BAD, cues, mask: true };
  const pic = { 'aa-grid': { ...GRID, layout: 'meaningful', layoutWhy: 'rows ordered by the charge of the side chain' } };
  assert.deepEqual(rules(checkVisual(chapter([e], {}), pic, 5)), ['visual.blind']);
  const open = chapter([e], { visual: [{ id: e.id, decided: false, unique: true, matches: true }] });
  assert.ok(checkVisual(open, pic, 5).some(i => i.msg.includes('not fixed')));
  const fixed = chapter([e], { visual: [{ id: e.id, decided: false, unique: true, matches: true, fixed: true }] });
  assert.deepEqual(checkVisual(fixed, pic, 5), []);
});

test('older packs (rules < 5) get every Q5d issue as a warning', () => {
  const r = checkVisual(chapter([BAD]), { 'aa-grid': GRID }, 4);
  assert.ok(r.length && r.every(i => i.level === 'warn'));
});

test('a cue part lying under a mask is hidden, whatever its id', () => {
  const inner = { id: 'acid-members', shape: 'rect', x: 60, y: 440, w: 200, h: 40 };
  assert.equal(hiddenBy(inner, [CATS[4] as never])?.id, 'acid', 'inside the covered acid box');
  assert.equal(hiddenBy({ ...inner, y: 300 }, [CATS[4] as never]), undefined, 'outside it');
  assert.equal(
    hiddenBy({ id: 'c', shape: 'circle', cx: 100, cy: 100, r: 5 }, [
      {
        id: 'p',
        shape: 'poly',
        points: [
          [80, 80],
          [130, 80],
          [130, 130],
          [80, 130],
        ],
      },
    ])?.id,
    'p',
  );
  const cues = Object.fromEntries(
    BAD.targets.map((t, i) => [t, { see: `the members written inside the box, line ${String(i)}`, at: ['acid-members'] }]),
  );
  const pic = { 'aa-grid': { ...GRID, regions: [...CATS, inner] } };
  const r = checkVisual(chapter([{ ...BAD, cues }]), pic, 5);
  assert.ok(r.some(i => i.rule === 'visual.masked-cue' && i.msg.includes('under the mask of "acid"')));
});

test('the pictures of a chapter: its exercises and its figures, so a graph shown only in the theory states its axes', () => {
  const ch = {
    id: 'ch01',
    exercises: [{ id: 'e', type: 'img_drag', media: 'a' }],
    sections: [{ id: 's', blocks: [{ t: 'figure', media: 'g' }] }],
  };
  assert.deepEqual([...picturesOf(ch)].sort(), ['a', 'g']);
  const plot = { origin: 'plot', credit: 'x', license: 'own' };
  assert.deepEqual(
    checkPictures({ g: plot, other: plot }, picturesOf(ch), 5, picturesOf(ch)).map(i => i.msg.slice(0, 26)),
    ['[plot.axes] media "g": axe', '[plot.axes] media "g": axe'],
  );
});
