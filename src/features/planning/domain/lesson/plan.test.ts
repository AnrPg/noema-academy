/// <reference types="node" />
/* The lesson plan's domain (plan PD2-PLAN, docs/adr/060): the dimension check over the committed catalogue release, the
   templates («Αυτομελέτη noema» built from the run-time policy), the pedagogy rules and the lesson plan check, the
   objective taxonomies' levels, a framework's hash and the outcomes' coverage, and suggestions from a class picture. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AXIS_IDS, type AxisId, type PedagogyRelease } from '../../../../contracts/pedagogy.ts';
import { CHECK_CODES, SELF_STUDY_TEMPLATE, draftRefOf, type LessonPlan, type PlanItem } from '../../../../contracts/planning.ts';
import type { Membership, Role } from '../../../../contracts/tenancy.ts';
import { levelProblems, objectiveTaxonomies } from '../../../pedagogy/domain/taxonomy.ts';
import { checkDimensions } from './dimensions.ts';
import { frameworkHash, outcomeCoverage } from './outcomes.ts';
import { archiveRefusal, checkLessonPlan, copyRefusal, hasErrors, mayEditPlan, mayPublishPlan, pedagogyProblems } from './plan.ts';
import { suggestFromInsight } from './suggest.ts';
import { applyTemplate, selfStudyTemplate, templateOf, templatesOf } from './templates.ts';

const release = JSON.parse(readFileSync(new URL('../../../../../library/pedagogy/1.0.0.json', import.meta.url), 'utf8')) as PedagogyRelease;
const item = (id: string, dims: Record<string, string[]> = {}): PlanItem => ({
  subject: 'phys',
  item: id,
  dims: Object.entries(dims).map(([dimension, values]) => ({ dimension, values })),
});
const at = (items: PlanItem[]) => items.map((it, j) => ({ item: it, path: `/items/${j}` }));
const plan = (over: Partial<LessonPlan> = {}): LessonPlan => ({
  id: 'lp_test0001',
  tenantId: 'tn_test0001',
  classId: null,
  reteachId: null,
  title: 'Falling bodies',
  subject: 'phys',
  release: '1.0.0',
  minutes: 40,
  outcomes: [],
  phases: [
    { title: 'Predict', minutes: 40, text: null, outcomes: [], items: [item('q1', { 'poe-phase': ['predict', 'observe', 'explain'] })] },
  ],
  pedagogy: { terms: { technique: ['predict-observe-explain'] }, template: null, variants: [] },
  status: 'draft',
  aiRef: null,
  aiRejected: false,
  madeBy: 't',
  madeAt: 0,
  updatedAt: 0,
  revision: 1,
  publishedBy: null,
  publishedAt: null,
  ...over,
});

test('the dimension check: a term that requires a dimension without coverage gives a clear, coded finding', () => {
  const bloom = ['revised-bloom-taxonomy'];
  const covered = checkDimensions(release, bloom, at([item('q1', { 'cognitive-process': ['apply'], 'knowledge-type': ['procedural'] })]));
  assert.deepEqual(covered, []);
  const gaps = checkDimensions(release, bloom, at([item('q1', { 'cognitive-process': ['apply'] }), item('q2')]));
  const missing = gaps.filter(f => f.code === 'dimension_missing');
  assert.equal(missing.length, 1, 'the cognitive process, on every item');
  assert.deepEqual(
    gaps.filter(f => f.code === 'dimension_too_few').map(f => [f.params['dimension'], f.severity]),
    [['knowledge-type', 'warning']],
    'the kind of knowledge, on some item: asked for, not required',
  );
  const cp = missing.find(f => f.params['dimension'] === 'cognitive-process');
  assert.equal(cp?.severity, 'error');
  assert.equal(cp.key, 'inst.plan.check.dimension_missing');
  assert.equal(cp.params['count'], 1);
  assert.equal(cp.params['items'], 'q2');
  assert.equal(cp.params['termName'], release.terms.find(t => t.id === 'revised-bloom-taxonomy')?.name.en);
  assert.equal(cp.path, '/items/1');
  // no items at all
  assert.deepEqual(
    checkDimensions(release, bloom, []).map(f => f.code),
    ['dimension_no_items', 'dimension_no_items'],
  );
  // each_value: predict–observe–explain needs each of its phases
  const poe = checkDimensions(release, ['predict-observe-explain'], at([item('q1', { 'poe-phase': ['predict'] })]));
  assert.deepEqual(
    poe.filter(f => f.code === 'dimension_value_uncovered').map(f => f.params['value']),
    ['observe', 'explain'],
  );
  // a value not allowed, a dimension the catalogue lacks, a term it lacks
  const bad = checkDimensions(
    release,
    [...bloom, 'no-such-term'],
    at([item('q1', { 'cognitive-process': ['fly'], 'knowledge-type': ['factual'], colour: ['red'] })]),
  );
  assert.deepEqual([...new Set(bad.map(f => f.code))].sort(), [
    'dimension_missing',
    'dimension_unknown',
    'dimension_value_not_allowed',
    'unknown_term',
  ]);
  for (const f of [...gaps, ...poe, ...bad]) assert.ok((CHECK_CODES as readonly string[]).includes(f.code));
});

test('the dimension check: severity per term’s rule; a known dimension no chosen term asks for is named (S2-11, S2-12)', () => {
  // two terms share a dimension: one requires it on every item, the other only asks for it on some
  const shared: PedagogyRelease = {
    ...release,
    terms: [
      ...release.terms,
      {
        id: 'x-requires',
        axis: 'technique',
        name: { en: 'Requires' },
        aliases: [],
        field: 'general',
        itemDimensions: [{ dimension: 'conflict-step', required: true, coverage: { rule: 'any_item', min: 1 } }],
      },
      {
        id: 'x-asks',
        axis: 'technique',
        name: { en: 'Asks' },
        aliases: [],
        field: 'general',
        itemDimensions: [{ dimension: 'conflict-step', required: false, coverage: { rule: 'any_item', min: 3 } }],
      },
    ],
  };
  const f = checkDimensions(shared, ['x-requires', 'x-asks'], at([item('q1', { 'conflict-step': ['elicit'] })]));
  assert.deepEqual(
    f.map(x => [x.code, x.params['term'], x.severity]),
    [['dimension_too_few', 'x-asks', 'warning']],
    'the term that only asks gives a warning, never an error, though the dimension is required by the other',
  );
  // an item tagged with a dimension the release knows but no chosen term asks for: its tag means nothing here
  const solo = checkDimensions(
    release,
    ['revised-bloom-taxonomy'],
    at([item('q1', { 'cognitive-process': ['apply'], 'knowledge-type': ['factual'], 'solo-level': ['relational'] })]),
  );
  assert.deepEqual(
    solo.map(x => [x.code, x.params['dimension'], x.severity]),
    [['dimension_unknown', 'solo-level', 'warning']],
  );
});

test('«Αυτομελέτη noema»: locked only where every rule holds on every lesson; conditional strategies allowed, never imposed', () => {
  const t = selfStudyTemplate(release);
  assert.equal(t.id, SELF_STUDY_TEMPLATE);
  assert.equal(t.name.el, 'Αυτομελέτη noema');
  assert.deepEqual(
    t.rules.map(r => [r.axis, r.mode, r.terms]),
    [
      ['principle', 'locked', ['metacognition']],
      [
        'instructional-strategy',
        'restricted',
        ['cognitive-conflict', 'interleaved-practice', 'retrieval-based-learning', 'spaced-repetition'],
      ],
      ['assessment-type', 'locked', ['assessment-for-learning']],
      ['learner-strategy', 'locked', ['self-explanation']],
    ].sort((a, b) => AXIS_IDS.indexOf(a[0] as AxisId) - AXIS_IDS.indexOf(b[0] as AxisId)),
  );
  const locked = t.rules.filter(r => r.mode === 'locked').flatMap(r => r.terms);
  for (const id of ['cognitive-conflict', 'interleaved-practice', 'scaffolding', 'socratic-questioning'])
    assert.ok(!locked.includes(id), `${id} is not imposed on every lesson`);
  assert.ok(!t.rules.some(r => r.axis === 'technique' || r.axis === 'learning-theory'), 'technique and learning theory stay open');
  // a plan on the template with one untagged item: no conflict step is asked for
  const applied = applyTemplate({ terms: {}, template: null, variants: [] }, t).pedagogy;
  assert.ok(!Object.values(applied.terms).flat().includes('cognitive-conflict'));
  assert.equal(templatesOf(release)[0]?.id, SELF_STUDY_TEMPLATE);
  assert.equal(templatesOf(release).length, release.templates.length + 1);
  assert.equal(templateOf(release, '5e-model-bscs')?.origin, 'catalogue');
});

test('a template applied: locked axes set, restricted ones keep what they allow (the rest named), open ones untouched', () => {
  const t = templateOf(release, '5e-model-bscs');
  assert.ok(t);
  const before = {
    terms: { 'activity-type': ['experiment', 'debate'], technique: ['predict-observe-explain'] },
    template: null,
    variants: [],
  };
  const a = applyTemplate(before, t);
  assert.deepEqual(a.pedagogy.terms['teacher-role'], ['facilitator']);
  assert.deepEqual(a.pedagogy.terms['activity-type'], ['experiment']);
  assert.deepEqual(a.dropped, [{ axis: 'activity-type', term: 'debate' }]);
  assert.deepEqual(a.pedagogy.terms.technique, ['predict-observe-explain']);
  assert.equal(a.pedagogy.template, '5e-model-bscs');
  // choosing on a locked or restricted axis is refused; a variant is the way out
  assert.deepEqual(
    pedagogyProblems(release, t, a.pedagogy, 'teacher-role', ['coach']).map(p => p.rule),
    ['unknown_term'],
  );
  assert.deepEqual(
    pedagogyProblems(release, t, a.pedagogy, 'teacher-role', ['facilitator']).map(p => p.rule),
    ['template_locked'],
  );
  assert.deepEqual(
    pedagogyProblems(release, t, a.pedagogy, 'activity-type', ['debate']).map(p => p.rule),
    ['template_restricted'],
  );
  assert.deepEqual(pedagogyProblems(release, t, a.pedagogy, 'activity-type', ['debate'], true), []);
  assert.deepEqual(
    pedagogyProblems(release, t, a.pedagogy, 'technique', ['experiment']).map(p => p.rule),
    ['term_wrong_axis'],
  );
  const myth = release.terms.find(x => x.axis === 'myth');
  assert.ok(myth);
  assert.deepEqual(
    pedagogyProblems(release, undefined, a.pedagogy, 'myth', [myth.id]).map(p => p.rule),
    ['term_myth'],
  );
});

test('the lesson plan check: errors first, a variant instead of a fault, time and outcomes', () => {
  const ctx = { release, newest: '1.0.0', template: undefined, outcomes: [] };
  const fine = checkLessonPlan(plan(), ctx);
  assert.equal(hasErrors(fine), false, JSON.stringify(fine.filter(f => f.severity === 'error')));
  assert.deepEqual(
    fine.map(f => f.code),
    ['axis_open'],
  );
  const t = templateOf(release, '5e-model-bscs');
  const off = plan({ pedagogy: { terms: { 'teacher-role': ['controller'] }, template: '5e-model-bscs', variants: [] } });
  const codes = checkLessonPlan(off, { ...ctx, template: t }).map(f => f.code);
  assert.ok(codes.includes('template_locked'));
  const declared = plan({
    pedagogy: {
      terms: { 'teacher-role': ['controller'] },
      template: '5e-model-bscs',
      variants: [{ axis: 'teacher-role', terms: ['controller'], reason: 'A lecture hall', declaredAt: 1 }],
    },
  });
  const after = checkLessonPlan(declared, { ...ctx, template: t })
    .filter(f => f.params['axis'] === 'teacher-role')
    .map(f => f.code);
  assert.deepEqual(after, ['template_variant']);
  const late = checkLessonPlan(plan({ minutes: 30, outcomes: ['lo_x0000001'] }), { ...ctx, newest: '1.1.0' });
  assert.deepEqual(
    late
      .slice(0, 2)
      .map(f => f.code)
      .sort(),
    ['outcome_unknown', 'time_over'],
  );
  assert.ok(late.some(f => f.code === 'release_old'));
  const empty = checkLessonPlan(plan({ phases: [] }), ctx);
  assert.ok(empty.some(f => f.code === 'no_phases' && f.severity === 'error'));
  assert.ok(empty.some(f => f.code === 'dimension_no_items'));
});

test('objective taxonomies: a sub-axis of the planning model; an outcome’s levels along its dimensions', () => {
  assert.deepEqual(
    objectiveTaxonomies(release)
      .map(t => t.id)
      .sort(),
    ['fink-significant-learning', 'marzano-new-taxonomy', 'revised-bloom-taxonomy', 'solo-taxonomy', 'webb-depth-of-knowledge'],
  );
  const ok = [
    { dimension: 'cognitive-process', value: 'apply' },
    { dimension: 'knowledge-type', value: 'procedural' },
  ];
  assert.deepEqual(levelProblems(release, 'revised-bloom-taxonomy', ok), []);
  assert.deepEqual(levelProblems(release, 'revised-bloom-taxonomy', ok.slice(0, 1)), [], 'the kind of knowledge is optional');
  assert.deepEqual(
    levelProblems(release, 'revised-bloom-taxonomy', ok.slice(1)).map(p => p.rule),
    ['level_missing'],
  );
  assert.deepEqual(
    levelProblems(release, 'revised-bloom-taxonomy', [...ok, { dimension: 'solo-level', value: 'relational' }]).map(p => p.rule),
    ['level_dimension'],
  );
  assert.deepEqual(
    levelProblems(release, 'solo-taxonomy', [{ dimension: 'solo-level', value: 'nope' }]).map(p => p.rule),
    ['level_value'],
  );
  assert.deepEqual(
    levelProblems(release, 'scaffolding', []).map(p => p.rule),
    ['taxonomy_unknown'],
  );
  assert.deepEqual(
    levelProblems(release, null, ok).map(p => p.rule),
    ['levels_without_taxonomy'],
  );
});

test('a framework’s hash does not depend on the outcomes’ order; coverage counts published plans and mapped items', () => {
  const a = {
    name: 'F',
    version: '1',
    outcomes: [
      { code: 'B', text: 'b' },
      { code: 'A', text: 'a' },
    ],
  };
  const b = { ...a, outcomes: [...a.outcomes].reverse() };
  assert.equal(frameworkHash(a), frameworkHash(b));
  assert.notEqual(frameworkHash(a), frameworkHash({ ...a, version: '2' }));
  const o = (id: string) => ({
    id,
    tenantId: 't',
    frameworkId: null,
    code: null,
    text: id,
    lang: null,
    subject: null,
    taxonomy: null,
    levels: [],
    release: null,
    madeBy: 'x',
    madeAt: 0,
  });
  const phase = (items: [string, string][]) => [
    { title: 'P', minutes: 5, text: '', outcomes: [], items: items.map(([subject, item]) => ({ subject, item, dims: [] })) },
  ];
  const m = (id: string, outcomeId: string, item: string) =>
    ({ id, tenantId: 't', outcomeId, kind: 'item', subject: 'phys', item, target: null, madeBy: 'x', madeAt: 0 }) as const;
  const rows = outcomeCoverage(
    [o('lo_1'), o('lo_2'), o('lo_3'), o('lo_4'), o('lo_5')],
    [
      { outcomes: ['lo_1'], status: 'published', phases: phase([['phys', 'q1']]) },
      { outcomes: ['lo_2'], status: 'draft', phases: phase([['phys', 'q9']]) },
    ],
    [
      { id: 'om_1', tenantId: 't', outcomeId: 'lo_3', kind: 'outcome', subject: null, item: null, target: 'lo_2', madeBy: 'x', madeAt: 0 },
      // mapped and placed in a published plan: taught
      m('om_2', 'lo_4', 'q1'),
      // mapped, but placed only in a draft: mapped, not yet taught (review S2-13)
      m('om_3', 'lo_5', 'q9'),
    ],
  );
  assert.deepEqual(
    rows.map(r => [r.outcome, r.covered, r.published, r.drafts, r.items, r.placed, r.aligned.join()]),
    [
      ['lo_1', true, 1, 0, 0, 0, ''],
      ['lo_2', false, 0, 1, 0, 0, 'lo_3'],
      ['lo_3', false, 0, 0, 0, 0, 'lo_2'],
      ['lo_4', true, 0, 0, 1, 1, ''],
      ['lo_5', false, 0, 0, 1, 0, ''],
    ],
  );
});

test('suggestions from the class picture: fixed rules over what it shows, never applied', () => {
  const picture = {
    learners: 7,
    sharing: 6,
    knows: { items: [], subjects: [] },
    stuck: [
      { subject: 'phys', item: 'q2', learners: 6, right: 1667, range: [300, 5600] as const, commonWrong: { choice: '1', learners: 5 } },
    ],
    needHelp: [],
    reteach: [{ subject: 'phys', item: 'q2', choice: '1', learners: ['a', 'b', 'c', 'd', 'e'] }],
    hidden: 2,
  };
  const s = suggestFromInsight(release, picture, new Set(['cognitive-conflict']));
  assert.deepEqual(
    s.map(x => [x.reason, x.term, x.chosen]),
    [
      ['common_wrong_answer', 'cognitive-conflict', true],
      ['common_wrong_answer', 'predict-observe-explain', false],
      ['teach_again', 'worked-example', false],
      ['teach_again', 'retrieval-based-learning', false],
    ],
  );
  assert.equal(s[0]?.key, 'inst.plan.suggest.common_wrong_answer');
  assert.deepEqual(suggestFromInsight(release, { ...picture, stuck: [], reteach: [] }), []);
});

test('Claude’s draft is published by its author or a teacher of its class, never by any manager (ADR 061, S3-08)', () => {
  const as = (personId: string, ...roles: Role[]): Membership => ({
    tenantId: 'tn_test0001',
    personId,
    roles,
    status: 'active',
    createdAt: 0,
    updatedAt: 0,
  });
  const owner = as('o', 'owner');
  const admin = as('d', 'admin');
  const teacher = as('t', 'teacher');
  const other = as('u', 'teacher');
  const ai = (over: Partial<LessonPlan> = {}) => plan({ aiRef: draftRefOf('lp_test0001'), madeBy: 't', ...over });
  // a person's own plan: whoever may change it publishes it, managers included
  assert.equal(mayPublishPlan('o', owner, plan(), false), true);
  assert.equal(mayPublishPlan('o', owner, plan({ classId: 'cl_1' }), false), true);
  // another teacher's AI draft: a manager reads and changes it, does not publish it
  assert.equal(mayEditPlan('o', owner, ai(), false), true);
  assert.equal(mayPublishPlan('o', owner, ai(), false), false);
  assert.equal(mayPublishPlan('d', admin, ai({ classId: 'cl_1' }), false), false);
  // its author publishes it; so does a teacher of its class now (a manager who teaches the class too)
  assert.equal(mayPublishPlan('t', teacher, ai(), false), true);
  assert.equal(mayPublishPlan('t', teacher, ai({ classId: 'cl_1' }), true), true);
  assert.equal(mayPublishPlan('u', other, ai({ classId: 'cl_1' }), true), true);
  assert.equal(mayPublishPlan('o', owner, ai({ classId: 'cl_1' }), true), true);
  // the author who no longer teaches the class, and a teacher of another class, do not (S1-10)
  assert.equal(mayPublishPlan('t', teacher, ai({ classId: 'cl_1' }), false), false);
  assert.equal(mayPublishPlan('u', other, ai(), false), false);
  // a manager's own AI draft is theirs to approve
  assert.equal(mayPublishPlan('o', owner, ai({ madeBy: 'o', classId: 'cl_1' }), false), true);
});

test('Claude’s draft is copied and archived only once a person published it (round 3 S2-3-01..03, S2-3-14)', () => {
  const p = (over: Partial<Pick<LessonPlan, 'aiRef' | 'aiRejected' | 'status' | 'archivedAt'>>) => ({
    aiRef: draftRefOf('lp_x'),
    aiRejected: false,
    status: 'draft' as LessonPlan['status'],
    archivedAt: null,
    ...over,
  });
  assert.equal(copyRefusal(p({})), 'ai_draft_unpublished', 'pending review: not copied, whoever asks');
  assert.equal(copyRefusal(p({ status: 'discarded' })), 'ai_draft_discarded', 'discarded: its texts never go into a plain plan (R4-07)');
  assert.equal(copyRefusal(p({ aiRejected: true })), 'ai_draft_rejected', 'rejected by a manager');
  assert.equal(copyRefusal(p({ status: 'published' })), null, 'published: approved, copied as a plain plan');
  assert.equal(copyRefusal(p({ aiRef: null })), null, 'a person’s own draft');
  assert.equal(copyRefusal(p({ aiRef: null, status: 'discarded' })), null, 'a person’s discarded draft');
  assert.equal(archiveRefusal(p({})), 'ai_draft_unpublished', 'Claude’s draft is not hidden while its review waits');
  assert.equal(archiveRefusal(p({ status: 'published' })), null, 'a published one is archived');
  assert.equal(archiveRefusal(p({ aiRef: null })), null, 'a person’s draft is archived');
  assert.equal(archiveRefusal(p({ status: 'discarded' })), 'discarded');
});
