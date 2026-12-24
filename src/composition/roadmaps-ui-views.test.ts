/* The Roadmap screens' views and back (roadmaps-ui-views.ts, review L2-4): what goes to the screens is mapped, what comes
   back is checked, and the import dialog's map comes back as the service's own. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoemaError } from '../kernel/errors.ts';
import type { ParsedMap } from '../features/roadmaps/domain/import.ts';
import { asBuilding } from '../features/roadmaps/domain/building.ts';
import type { Roadmap } from '../features/roadmaps/domain/model.ts';
import { roadmapBuilder, roadmapDialogs, roadmapsCore } from './roadmaps-logic.ts';
import { inviteView, itemBack, parsedBack, parsedView, publicView } from './roadmaps-ui-views.ts';

const refused = (e: unknown): boolean => e instanceof NoemaError && e.code === 'invariant.failed';

const parsed = (): ParsedMap => ({
  format: 'outline',
  ai: false,
  title: 'Maths',
  nodes: {
    a: {
      id: 'a',
      title: 'Sets',
      summary: '',
      role: 'core',
      part: undefined,
      chapters: [{ ref: 'a1', title: 'Members', goals: ['name them', 7], coverage: [] }],
      learningGoals: [],
      fileRefs: [],
      num: null,
      parent: null,
      key: 'sets',
      imported: true,
    },
  },
  edges: [],
  order: ['a'],
  warnings: [],
  stats: { steps: 1, links: 0, branches: 0, joins: 0, starts: 1, named: 0 },
  language: null,
  learner: null,
});

test('📥 a parsed map: the dialog reads a view, and the service gets its own map back', () => {
  const p = parsed();
  const v = parsedView(p);
  assert.equal(parsedBack(v), p, 'the same map, not a copy');
  assert.equal(v.language, undefined, 'a language that is not a text is left out');
  assert.equal('part' in (v.nodes['a'] ?? {}), false, 'an empty part is left out');
  assert.deepEqual(v.nodes['a']?.chapters?.[0]?.goals, ['name them'], 'goals that are not texts are not shown');
  assert.throws(() => parsedBack({ ...v }), refused, 'a map the dialog did not get from here is refused');
});

test('👥 an invitation: its step count from the shared map, the empty fields left out', () => {
  assert.deepEqual(inviteView({ curriculum: 'c1', title: 'T', owner_name: 'Ana', meta: { counts: { steps: 4 } }, language: 7 }), {
    curriculum: 'c1',
    title: 'T',
    owner_name: 'Ana',
    steps: 4,
  });
});

test('🌍 a public row without its id is not listed', () => {
  assert.equal(publicView({ title: 'x' }), null);
  assert.deepEqual(publicView({ id: 'c', title: 'x', meta: { counts: { steps: 3 } }, prepared: 2 }), {
    id: 'c',
    title: 'x',
    steps: 3,
    prepared: 2,
  });
});

test('📚 an item of the inventory that the screens did not get from here is refused', () => {
  assert.throws(() => itemBack({ name: 'a.pdf', path: 'a.pdf' }), refused);
});

test('asBuilding fills what a Roadmap being built needs, on the same record', () => {
  const c: Roadmap = { id: 'c1', title: 'Maths', nodes: {}, edges: [] };
  const b = asBuilding(c);
  assert.equal(b, c);
  assert.equal(b.goal, 'Maths');
  assert.equal(b.stage, 'dag');
  assert.equal(b.status, 'building');
  assert.equal(b.goalId, null);
});

test('the accessors read NoemaCore.roadmaps and NoemaShell.roadmaps of the page at the call, never the aliases', () => {
  const curriculum = { list: () => [] };
  const page: Record<string, unknown> = { NoemaCurriculum: { list: () => ['alias'] } };
  assert.equal(roadmapsCore(page), undefined);
  assert.equal(roadmapBuilder(page), undefined, 'the old name is not read');
  page['NoemaCore'] = { roadmaps: { curriculum } };
  page['NoemaShell'] = { roadmaps: 'dialogs' };
  assert.equal(roadmapBuilder(page), curriculum);
  assert.equal(roadmapDialogs(page), 'dialogs');
});
