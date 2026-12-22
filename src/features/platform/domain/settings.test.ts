import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SettingDescriptor } from '../../../contracts/settings/descriptor.ts';
import { SETTINGS, SETTING_KEY_RE, SETTING_LEVELS } from '../../../contracts/settings/index.ts';
import { checkValue } from '../../../contracts/operations/schema-check.ts';
import { refusal, resolveSetting, type SettingAssignment, type SettingScope } from './settings.ts';

const D = (key: string): SettingDescriptor => {
  const d = SETTINGS.find(s => s.key === key);
  assert.ok(d, key);
  return d;
};
const scope: SettingScope = { tenant: 't1', unit: ['u-root', 'u-maths'], programme: 'p1', section: 's1', group: 'g1', person: 'me' };
const A = (level: SettingAssignment['level'], value: unknown, extra: Partial<SettingAssignment> = {}): SettingAssignment => ({
  key: extra.key ?? 'learning.mastery.autonomous_threshold',
  level,
  value,
  ...(level === 'platform'
    ? {}
    : {
        target:
          level === 'unit'
            ? 'u-maths'
            : level === 'person'
              ? 'me'
              : ({ tenant: 't1', programme: 'p1', section: 's1', group: 'g1' } as Record<string, string>)[level],
      }),
  setBy: level,
  setAt: '2026-12-22',
  ...extra,
});

test('the registry: unique valid keys, defaults match their schemas, levels known', () => {
  const keys = new Set<string>();
  for (const d of SETTINGS) {
    assert.match(d.key, SETTING_KEY_RE);
    assert.ok(!keys.has(d.key), d.key);
    keys.add(d.key);
    assert.deepEqual(checkValue(d.schema, d.default), [], d.key + ' default');
    assert.ok(d.levels.length && d.levels.every(l => SETTING_LEVELS.includes(l)), d.key);
    assert.equal(d.labelKey, 'setting.' + d.key);
    if (d.range && typeof d.default === 'number') assert.ok(d.default >= d.range.min && d.default <= d.range.max, d.key);
  }
  // the learning experience §13.4 list is all there
  for (const k of [
    'learning.mastery.autonomous_threshold',
    'learning.mastery.min_families',
    'learning.mastery.min_days',
    'learning.zone.target_success',
    'learning.session.default_minutes',
    'learning.diagnosis.max_probes_daily',
    'learning.diagnosis.budget_dedicated_minutes',
    'learning.recheck.days',
    'learning.feedback.hyper_correction',
    'learning.hints.min_think_seconds',
    'metacog.min_stage',
    'metacog.confidence_sampling',
    'wellbeing.intervention_budget',
    'wellbeing.quiet_hours',
    'motivation.leaderboards',
    'motivation.streak_freeze',
    'pedagogy.policy_version',
    'outcomes.experiments_enabled',
    'class.min_group_size',
  ])
    assert.ok(keys.has(k), k);
  assert.equal(D('learning.mastery.autonomous_threshold').default, 0.85);
});

// [what, setting key, assignments, scope, expected value, expected level, expected ignored reasons]
type Case = readonly [string, string, readonly SettingAssignment[], SettingScope, unknown, string, readonly string[]];
const T = 'learning.mastery.autonomous_threshold';
const M = 'learning.session.default_minutes';
const B = 'wellbeing.intervention_budget';
const L = 'motivation.leaderboards';
const G = 'class.min_group_size';
const F = 'agents.wellbeing.rollout';
const W = 'agents.planner.max_power';
const V = 'share.wellbeing_visible_to_teacher';
const CASES: readonly Case[] = [
  ['default only', T, [], scope, 0.85, 'platform', []],
  ['tenant sets', T, [A('tenant', 0.9)], scope, 0.9, 'tenant', []],
  ['section beats tenant', T, [A('tenant', 0.9), A('section', 0.8)], scope, 0.8, 'section', []],
  ['tenant lock beats section', T, [A('tenant', 0.9, { lock: true }), A('section', 0.8)], scope, 0.9, 'tenant', ['locked']],
  ['person not allowed for threshold', T, [A('person', 0.8)], scope, 0.85, 'platform', ['level']],
  ['unit not allowed for threshold', T, [A('unit', 0.8)], scope, 0.85, 'platform', ['level']],
  ['out of the descriptor range', T, [A('tenant', 0.99)], scope, 0.85, 'platform', ['out_of_range']],
  ['below the range', T, [A('section', 0.5)], scope, 0.85, 'platform', ['out_of_range']],
  [
    'tenant narrows the range',
    T,
    [A('tenant', 0.85, { range: { min: 0.8, max: 0.9 } }), A('section', 0.92)],
    scope,
    0.85,
    'tenant',
    ['out_of_range'],
  ],
  ['inside the narrowed range', T, [A('tenant', 0.85, { range: { min: 0.8, max: 0.9 } }), A('section', 0.88)], scope, 0.88, 'section', []],
  ['invalid type', T, [A('tenant', 'high')], scope, 0.85, 'platform', ['invalid']],
  ['other tenant does not apply', T, [A('tenant', 0.9, { target: 't2' })], scope, 0.85, 'platform', []],
  ['other section does not apply', T, [A('section', 0.9, { target: 's9' })], scope, 0.85, 'platform', []],
  ['platform assignment', T, [A('platform', 0.8)], scope, 0.8, 'platform', []],
  ['platform then tenant', T, [A('platform', 0.8), A('tenant', 0.9)], scope, 0.9, 'tenant', []],
  ['platform lock', T, [A('platform', 0.8, { lock: true }), A('tenant', 0.9)], scope, 0.8, 'platform', ['locked']],
  ['minutes: person picks 25', M, [A('person', 25, { key: M })], scope, 25, 'person', []],
  ['minutes: tenant then person', M, [A('tenant', 10, { key: M }), A('person', 25, { key: M })], scope, 25, 'person', []],
  [
    'minutes: tenant allows list',
    M,
    [A('tenant', 10, { key: M, allowed: [5, 10] }), A('person', 25, { key: M })],
    scope,
    10,
    'tenant',
    ['not_allowed'],
  ],
  ['minutes: allowed value kept', M, [A('tenant', 10, { key: M, allowed: [5, 10] }), A('person', 5, { key: M })], scope, 5, 'person', []],
  ['minutes: not in schema enum', M, [A('person', 20, { key: M })], scope, 15, 'platform', ['invalid']],
  ['minutes: section level not allowed', M, [A('section', 25, { key: M })], scope, 15, 'platform', ['level']],
  ['minutes: tenant lock', M, [A('tenant', 10, { key: M, lock: true }), A('person', 25, { key: M })], scope, 10, 'tenant', ['locked']],
  ['minutes: person of someone else', M, [A('person', 25, { key: M, target: 'other' })], scope, 15, 'platform', []],
  ['budget: person may lower', B, [A('person', 2, { key: B })], scope, 2, 'person', []],
  ['budget: person may not raise', B, [A('person', 5, { key: B })], scope, 3, 'platform', ['direction']],
  ['budget: tenant raises, person lowers', B, [A('tenant', 5, { key: B }), A('person', 4, { key: B })], scope, 4, 'person', []],
  [
    'budget: tenant lowers, person may not raise back',
    B,
    [A('tenant', 2, { key: B }), A('person', 3, { key: B })],
    scope,
    2,
    'tenant',
    ['direction'],
  ],
  ['leaderboards: learner may switch off', L, [A('tenant', true, { key: L }), A('person', false, { key: L })], scope, false, 'person', []],
  ['leaderboards: learner may not switch on', L, [A('person', true, { key: L })], scope, false, 'platform', ['direction']],
  ['leaderboards: section switches on', L, [A('tenant', true, { key: L }), A('section', true, { key: L })], scope, true, 'section', []],
  ['group size: only higher', G, [A('tenant', 10, { key: G })], scope, 10, 'tenant', []],
  ['group size: lower refused', G, [A('platform', 8, { key: G }), A('tenant', 6, { key: G })], scope, 8, 'platform', ['direction']],
  ['group size: below schema minimum', G, [A('tenant', 3, { key: G })], scope, 5, 'platform', ['invalid']],
  ['flag: tenant shadows an agent', F, [A('tenant', 'observe_only', { key: F })], scope, 'observe_only', 'tenant', []],
  [
    'flag: person disables',
    F,
    [A('tenant', 'observe_only', { key: F }), A('person', 'disabled', { key: F })],
    scope,
    'disabled',
    'person',
    [],
  ],
  ['flag: invalid mode', F, [A('tenant', 'loud', { key: F })], scope, 'observe_only', 'platform', ['invalid']],
  ['power: tenant lowers', W, [A('tenant', 'inform', { key: W })], scope, 'inform', 'tenant', []],
  ['power: tenant may not raise', W, [A('tenant', 'enforce', { key: W })], scope, 'suggest', 'platform', ['direction']],
  [
    'power: a person may not raise a tenant limit',
    W,
    [A('tenant', 'inform', { key: W }), A('person', 'suggest', { key: W })],
    scope,
    'inform',
    'tenant',
    ['direction'],
  ],
  ['person-only setting: platform refused', V, [A('platform', true, { key: V })], scope, false, 'platform', ['level']],
  [
    'flag: tenant locks the mode',
    F,
    [A('tenant', 'hard_block', { key: F, lock: true }), A('person', 'disabled', { key: F })],
    scope,
    'hard_block',
    'tenant',
    ['locked'],
  ],
  [
    'units in path order',
    'learning.hints.min_think_seconds',
    [
      { key: 'learning.hints.min_think_seconds', level: 'section', target: 's1', value: 12 },
      { key: 'learning.hints.min_think_seconds', level: 'tenant', target: 't1', value: 4 },
    ],
    scope,
    12,
    'section',
    [],
  ],
  ['no scope: only platform applies', T, [A('tenant', 0.9)], {}, 0.85, 'platform', []],
];

test(`the resolver: ${String(CASES.length)} cases of levels, locks, ranges, lists and directions`, () => {
  assert.ok(CASES.length >= 40);
  for (const [what, key, as, sc, value, level, reasons] of CASES) {
    const r = resolveSetting(D(key), as, sc);
    assert.deepEqual(r.value, value, what);
    assert.equal(r.level, level, what);
    assert.deepEqual(
      r.ignored.map(i => i.reason),
      reasons,
      what,
    );
    assert.deepEqual(resolveSetting(D(key), [...as].reverse(), sc), r, what + ' (order of input)');
  }
});

test('provenance and refusal', () => {
  const r = resolveSetting(D(T), [A('section', 0.8, { setBy: 'teacher-7', setAt: '2026-12-01' })], scope);
  assert.equal(r.setBy, 'teacher-7');
  assert.equal(r.target, 's1');
  assert.equal(refusal(D(B), A('person', 5, { key: B }), [], scope), 'direction');
  assert.equal(refusal(D(B), A('person', 1, { key: B }), [], scope), null);
  assert.equal(refusal(D(M), A('person', 25, { key: M }), [A('tenant', 10, { key: M, lock: true })], scope), 'locked');
});
