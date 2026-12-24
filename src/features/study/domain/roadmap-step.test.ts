/* The open subject on its Roadmap (from engine/app/study.js, TD-13 A/B): locked until the steps before are mastered (never a
   subject of the learner's own), the next step, the ladder of levels in the interface language. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levelLadder, nextStep, stepLock, type StepRoadmap, type StepRoadmaps, type StepStatus } from './roadmap-step.ts';

const c: StepRoadmap = {
  id: 'road 1',
  nodes: { a: { title: 'Atoms' }, b: { title: 'Bonds' }, mine: { title: 'Mine', pack: { assigned: true } }, z: {} },
};
const R = (st: Record<string, StepStatus>, on: string[] = ['b'], next: string[] = ['z']): StepRoadmaps => ({
  stepsOf: () => on.map(nid => ({ c, nid })),
  statuses: () => st,
  order: () => ['a', 'b', 'mine', 'z', 'gone'],
  nextUp: () => next,
  titleOf: (_c, id) => c.nodes[id]?.title ?? id,
});

test('stepLock: every step it teaches locked → the titles to master first', () => {
  assert.deepEqual(stepLock(R({ a: {}, b: { parents: ['a', 'z'] }, z: { mastered: true } }), 's'), { missing: ['Atoms'] });
  assert.equal(stepLock(R({ b: { open: true } }), 's'), null);
  assert.equal(stepLock(R({ b: { mastered: true } }), 's'), null);
  assert.equal(stepLock(R({ mine: { parents: ['a'] } }, ['mine']), 's'), null, 'a subject of the learner’s own is never locked');
  assert.equal(stepLock(R({}, []), 's'), null);
});

test('nextStep: the step that needs this one, else the next one up; its address on the map', () => {
  assert.deepEqual(nextStep(R({ z: { parents: ['b'] } }), { c, nid: 'b' }), { title: 'z', href: '#/map/road%201/z' });
  assert.deepEqual(nextStep(R({}, ['b'], ['b', 'a']), { c, nid: 'b' }), { title: 'Atoms', href: '#/map/road%201/a' });
  assert.equal(nextStep(R({}, ['b'], ['b']), { c, nid: 'b' }), null);
  assert.equal(nextStep(R({}), null), null);
});

test('levelLadder: names in the interface language, its language, English, any; bad levels left out', () => {
  const levels = [
    { id: 'l1', names: { 'pt-PT': 'Um', en: 'One' } },
    { id: 'l2', order: 7, names: { de: 'Zwei' } },
    { id: 'l3', name: 'Three' },
    null,
    { id: '' },
  ];
  assert.deepEqual(levelLadder(levels, 'pt-PT'), [
    { id: 'l1', order: 0, name: 'Um' },
    { id: 'l2', order: 7, name: 'Zwei' },
    { id: 'l3', order: 2, name: 'Three' },
  ]);
  assert.equal(levelLadder(levels, 'el')[0]?.name, 'One');
  assert.deepEqual(levelLadder(undefined, 'en'), []);
});
