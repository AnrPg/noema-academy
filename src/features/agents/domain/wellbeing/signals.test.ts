import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_WELLBEING, type WellbeingAlert, type WellbeingFacts } from '../../../../contracts/wellbeing.ts';
import { atNight, scanStep, signalsOf, thresholdsProblem, withDefaults } from './signals.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2027, 1, 28, 12);
const at = (daysAgo: number, hourUtc = 15): number => NOW - daysAgo * DAY - (12 - hourUtc) * 3_600_000;

test('night: a window that crosses midnight', () => {
  assert.equal(atNight(23 * 60 + 30, 1380, 300), true);
  assert.equal(atNight(2 * 60, 1380, 300), true);
  assert.equal(atNight(12 * 60, 1380, 300), false);
  assert.equal(atNight(60, 0, 120), true);
});

test('thresholds: the defaults pass; a value out of range does not', () => {
  assert.equal(thresholdsProblem(DEFAULT_WELLBEING), null);
  assert.equal(thresholdsProblem(withDefaults({ windowDays: 0 })), 'thresholds');
});

test('a sudden drop of hand-ins, explained by the numbers and the records it rests on', () => {
  const f: WellbeingFacts = {
    learnerId: 'l',
    handIns: [20, 19, 18, 17, 16].map((d, i) => ({ at: at(d), ref: `sb_${String(i)}` })),
    lessons: [],
  };
  const s = signalsOf(f, DEFAULT_WELLBEING, NOW, 'UTC');
  assert.deepEqual(
    s.map(x => x.kind),
    ['activity_drop'],
  );
  assert.equal(s[0]?.params['earlier'], 5);
  assert.equal(s[0].params['recent'], 0);
  assert.equal(s[0].refs.length, 5);
  assert.deepEqual(
    signalsOf({ ...f, handIns: [...f.handIns, ...[3, 2, 1].map(d => ({ at: at(d), ref: 'x' }))] }, DEFAULT_WELLBEING, NOW, 'UTC'),
    [],
    'an even pace is no signal',
  );
});

test('a drop of attendance (excused absences do not count); many late nights, in the school’s time zone', () => {
  const lessons: WellbeingFacts['lessons'] = [
    ...[25, 24, 23, 22].map(d => ({ at: at(d), status: 'present' as const, ref: `al_e${String(d)}` })),
    ...[6, 5, 4, 3].map(d => ({ at: at(d), status: 'absent' as const, ref: `al_r${String(d)}` })),
  ];
  const s = signalsOf({ learnerId: 'l', handIns: [], lessons }, DEFAULT_WELLBEING, NOW, 'UTC');
  assert.deepEqual(
    s.map(x => x.kind),
    ['attendance_drop'],
  );
  const excused = lessons.map(l => (l.status === 'absent' ? { ...l, status: 'excused' as const } : l));
  assert.deepEqual(signalsOf({ learnerId: 'l', handIns: [], lessons: excused }, DEFAULT_WELLBEING, NOW, 'UTC'), []);
  // 23:30 UTC is 01:30 in Athens (winter): late nights there; 4 of them
  const late = [10, 8, 6, 4].map(d => ({ at: at(d, 23.5), ref: `sb_n${String(d)}` }));
  const nights = signalsOf({ learnerId: 'l', handIns: late, lessons: [] }, withDefaults({ activityDrop: null }), NOW, 'Europe/Athens');
  assert.deepEqual(
    nights.map(x => x.kind),
    ['late_nights'],
  );
  const early = [10, 8, 6, 4].map(d => ({ at: at(d, 16), ref: `sb_d${String(d)}` }));
  assert.deepEqual(
    signalsOf({ learnerId: 'l', handIns: early, lessons: [] }, withDefaults({ activityDrop: null }), NOW, 'Europe/Athens'),
    [],
  );
});

test('a scan raises, updates the open alert, or leaves alone what a person dismissed', () => {
  const sig = signalsOf(
    { learnerId: 'l', handIns: [20, 19, 18, 17].map(d => ({ at: at(d), ref: 'r' })), lessons: [] },
    DEFAULT_WELLBEING,
    NOW,
    'UTC',
  );
  assert.equal(sig.length, 1);
  const alert = (status: WellbeingAlert['status'], updatedAt = NOW - DAY): WellbeingAlert => ({
    id: 'wa_x000001',
    tenantId: 't',
    learnerId: 'l',
    signals: sig,
    origin: 'scan',
    raisedBy: 'c',
    raisedAt: NOW - 2 * DAY,
    status,
    updatedBy: 'c',
    updatedAt,
    revision: 1,
  });
  assert.equal(scanStep(sig, [], DEFAULT_WELLBEING, NOW).step, 'raise');
  assert.equal(scanStep(sig, [alert('new')], DEFAULT_WELLBEING, NOW).step, 'none', 'the same signals: nothing');
  assert.equal(scanStep(sig, [{ ...alert('acknowledged'), signals: [] }], DEFAULT_WELLBEING, NOW).step, 'update');
  assert.equal(scanStep(sig, [alert('dismissed')], DEFAULT_WELLBEING, NOW).step, 'none', 'dismissed lately: no nagging');
  assert.equal(scanStep(sig, [alert('dismissed', NOW - 60 * DAY)], DEFAULT_WELLBEING, NOW).step, 'raise');
  assert.equal(scanStep([], [], DEFAULT_WELLBEING, NOW).step, 'none');
});
