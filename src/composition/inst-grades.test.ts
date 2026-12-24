/* The grades area of the institutions area (docs/adr/045, 046, 048, 051, 054) in a DOM (happy-dom), over the fake server
   and the demo school: the view model (a tile's source → its screen, values, reasons, bands, keys, dates), the dashboard
   per role (teacher, learner, guardian, owner), the gradebook, recording and correcting a grade (a reason needed), the
   setup and a locked period, outcomes, the board and content quality, and the area's words in five languages.
   The layout at 320 px, axe and the labels in a real browser: tests/inst_grades.js. */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import { GRADES_SCREENS } from '../features/gradebook/ui/inst.ts';
import {
  categoryKey,
  dayStart,
  entriesView,
  parseBands,
  parseOutcomes,
  parseReason,
  reasonText,
  sourceScreen,
  tileLabel,
  tileShow,
  type BookEntry,
  type Tile,
} from '../features/gradebook/ui/inst-view.ts';
import { DEMO, fakeInstitutions, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';
import { instCatalogs, instServices, mountInstScreen, until, INST_LOCALES } from './inst-test-kit.ts';

let fake: FakeInstitutions, demo: DemoSchool;
before(async () => {
  fake = fakeInstitutions();
  demo = await seedDemoSchool(fake);
});
afterEach(() => {
  document.body.replaceChildren();
});

const src = (op: string, input: Tile['source']['input']): Tile['source'] => ({ op, input, formula: 'count', records: 1 });

describe('the view model', () => {
  test('a tile’s source opens the screen of that operation with that input', () => {
    assert.deepEqual(sourceScreen(src('grade.get_gradebook', { tenantId: 't', classId: 'c' })), {
      screen: 'grades.book',
      params: { classId: 'c' },
    });
    assert.deepEqual(sourceScreen(src('grade.get_gradebook', { tenantId: 't', classId: 'c', learnerId: 'l' })), {
      screen: 'grades.learner',
      params: { classId: 'c', learnerId: 'l' },
    });
    assert.deepEqual(sourceScreen(src('report.get_outcome_progress', { tenantId: 't', classId: 'c', learnerId: 'l' })), {
      screen: 'grades.outcomes',
      params: { classId: 'c' },
      query: { learnerId: 'l' },
    });
    assert.deepEqual(sourceScreen(src('report.get_pending_work', { tenantId: 't', classId: 'c' })), {
      screen: 'grades.board',
      params: {},
      query: { classId: 'c' },
    });
    assert.equal(sourceScreen(src('grade.get_gradebook', { tenantId: 't' })), null, 'a tenant-wide gradebook has no screen');
    assert.equal(sourceScreen(src('class.list_spaces', { tenantId: 't' })), null);
  });

  test('labels and values: an outcome by name, hidden and no data without a number, shares as ratios', () => {
    assert.deepEqual(tileLabel('outcome:alg.1'), { key: 'inst.grades.tile.outcome', params: { outcome: 'alg.1' } });
    assert.equal(tileLabel('mean_final').key, 'inst.grades.tile.mean_final');
    const base = { key: 'k', source: src('x', { tenantId: 't' }) };
    assert.deepEqual(tileShow({ ...base, unit: 'bp', missing: 'small_cell' }), { kind: 'small_cell' });
    assert.deepEqual(tileShow({ ...base, unit: 'bp', value: 6_500 }), { kind: 'ratio', ratio: 0.65 });
    assert.deepEqual(tileShow({ ...base, unit: 'count', value: 2, of: 3 }), { kind: 'count', n: 2, of: 3 });
    assert.deepEqual(tileShow({ ...base, unit: 'count' }), { kind: 'no_data' });
  });

  test('reasons, bands, keys, outcomes and dates', () => {
    assert.equal(reasonText('regrade', ' second look '), 'regrade: second look');
    assert.deepEqual(parseReason('regrade: second look'), { code: 'regrade', note: 'second look' });
    assert.deepEqual(parseReason('appeal'), { code: 'appeal', note: '' });
    assert.deepEqual(parseReason('my words'), { code: null, note: 'my words' });
    assert.deepEqual(parseBands('A 90\nB: 80; F = 0'), [
      { label: 'A', min: 9000 },
      { label: 'B', min: 8000 },
      { label: 'F', min: 0 },
    ]);
    assert.equal(parseBands('A ninety'), null);
    assert.equal(parseBands(''), null);
    assert.equal(categoryKey('Oral work', new Set()), 'oral_work');
    assert.equal(categoryKey('Tests', new Set(['tests'])), 'tests1');
    assert.equal(categoryKey('Εργασίες', new Set(['c1'])), 'c2');
    assert.deepEqual(parseOutcomes('alg.1, geo.2 alg.1'), ['alg.1', 'geo.2']);
    assert.equal(dayStart('2027-02-03'), new Date(2027, 1, 3).toISOString());
    assert.equal(dayStart('soon'), null);
    const e = (id: string, takenAt: string, replaces?: string): BookEntry => ({
      id,
      classId: 'c',
      learnerId: 'l',
      category: 'tests',
      score: 1,
      raw: '1',
      outcomes: [],
      takenAt,
      recordedBy: 'p',
      recordedAt: takenAt,
      ...(replaces ? { replaces } : {}),
    });
    const v = entriesView([e('a', '2027-01-01T00:00:00Z'), e('b', '2027-01-02T00:00:00Z', 'a')]);
    assert.deepEqual(
      v.map(x => [x.entry.id, x.standing]),
      [
        ['b', true],
        ['a', false],
      ],
    );
  });
});

describe('the screens', () => {
  test('the registry: ids, paths and nav order of the area', () => {
    for (const s of GRADES_SCREENS) {
      assert.ok(s.id.startsWith('grades.') && s.path.startsWith('grades'), s.id);
      if (s.nav) assert.ok(s.nav.order >= 40 && s.nav.order <= 49, s.id);
    }
  });

  test('a teacher’s dashboard: the class’s tiles, each number a link to its source', async () => {
    const el = await mountInstScreen('grades.dashboard', await fake.context(DEMO.teacher, demo.school.id));
    const card = await until(() => el.querySelector(`.gr-teaching [data-class="${demo.classId}"]`));
    assert.match(card.textContent, /Maths B/);
    const learners = card.querySelector('[data-key="learners"] a.gr-num');
    assert.equal(learners?.textContent, '6');
    assert.equal(learners.getAttribute('href'), `#/inst/grades/class/${demo.classId}`);
    assert.ok(card.querySelector('[data-key="passing"] .gr-bar'), 'a share has its pale bar');
    // S3-11: a grade is written in the class's scale (0–20 here), as the gradebook writes it, never as a percent
    const mean = card.querySelector('[data-key="mean_final"] .gr-num')?.textContent ?? '';
    assert.match(mean, /^\d+\.\d$/, mean);
    assert.equal(card.querySelector('[data-key="mean_final"] .gr-bar'), null);
    assert.ok(el.querySelector('a[href="#/inst/grades/quality"]'), 'a teacher reaches content quality');
  });

  test('a learner’s and a guardian’s dashboards: their own and their ward’s tiles only', async () => {
    const ana = DEMO.learners[0] ?? '';
    const el = await mountInstScreen('grades.dashboard', await fake.context(ana, demo.school.id));
    const own = await until(() => el.querySelector('.gr-own [data-key="final"] a.gr-num'));
    assert.equal(own.getAttribute('href'), `#/inst/grades/class/${demo.classId}/learner/${ana}`);
    assert.equal(own.textContent, '12.0', 'S3-11: the final grade in the class scale, as on the gradebook');
    assert.doesNotMatch(el.textContent, /To grade|%/, 'S3-12: a learner reads their own words');
    assert.equal(el.querySelector('.gr-own [data-key="outcomes_mastered"]'), null, 'S3-12: 0 of 0 says nothing: left out');
    assert.equal(el.querySelector('.gr-teaching'), null);
    assert.equal(el.querySelector('a[href="#/inst/grades/quality"]'), null);
    document.body.replaceChildren();
    const g = await mountInstScreen('grades.dashboard', await fake.context(DEMO.guardian, demo.school.id));
    const ward = await until(() => g.querySelector(`.gr-ward[data-learner="${ana}"]`));
    assert.ok(ward.querySelector('[data-key="final"]'));
    assert.equal(ward.querySelector('h2')?.textContent, 'Ana Pappa', 'S3-02: the ward by name');
    assert.equal(g.querySelector('.gr-own'), null);
  });

  test('the gradebook: a row per learner with the final grade in the class’s scale', async () => {
    const el = await mountInstScreen(
      'grades.book',
      await fake.context(DEMO.teacher, demo.school.id, { params: { classId: demo.classId } }),
      instServices('el'),
    );
    const rows = await until(() => {
      const r = el.querySelectorAll('tbody tr');
      return r.length ? r : null;
    });
    assert.equal(rows.length, 6);
    assert.match(el.querySelector(`tr[data-learner="${DEMO.learners[0] ?? ''}"]`)?.textContent ?? '', /12/);
    assert.match(el.querySelector(`tr[data-learner="${DEMO.learners[0] ?? ''}"] a`)?.textContent ?? '', /Ana Pappa/, 'S3-02: names');
    assert.doesNotMatch(el.textContent, /[0-9a-f]{8}-[0-9a-f]{4}-/, 'no raw id');
    assert.match(el.querySelector('h1')?.textContent ?? '', /Βαθμολόγιο/);
  });

  test('recording a grade, then a correction that needs a reason', async () => {
    const ben = DEMO.learners[1] ?? '';
    const ctx = await fake.context(DEMO.teacher, demo.school.id, { params: { classId: demo.classId }, query: { learnerId: ben } });
    const went: string[] = [];
    const el = await mountInstScreen('grades.record', { ...ctx, go: h => went.push(h) });
    const form = await until(() => el.querySelector('form'));
    (form.querySelector('[name="category"]') as HTMLSelectElement).value = 'homework';
    (form.querySelector('[name="value"]') as HTMLInputElement).value = '15';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await until(() => went.length);
    assert.equal(went[0], `#/inst/grades/class/${demo.classId}/learner/${ben}`);
    const book = await fake.client(DEMO.teacher).gradeGetGradebook({ tenantId: demo.school.id, classId: demo.classId, learnerId: ben });
    const hw = book.learners[0]?.entries.find(e => e.category === 'homework');
    assert.equal(hw?.raw, '15');
    document.body.replaceChildren();

    const fix = await mountInstScreen('grades.record', {
      ...(await fake.context(DEMO.teacher, demo.school.id, {
        params: { classId: demo.classId },
        query: { learnerId: ben, replaces: hw.id },
      })),
      go: h => went.push(h),
    });
    const f2 = await until(() => fix.querySelector('form'));
    assert.match(fix.textContent, /Replaces 15/);
    (f2.querySelector('[name="value"]') as HTMLInputElement).value = '16';
    (f2.querySelector('[name="reason"]') as HTMLSelectElement).value = 'mistake';
    (f2.querySelector('[name="note"]') as HTMLTextAreaElement).value = 'typo';
    f2.dispatchEvent(new Event('submit', { cancelable: true }));
    await until(() => went.length > 1);
    const after = await fake.client(DEMO.teacher).gradeGetGradebook({ tenantId: demo.school.id, classId: demo.classId, learnerId: ben });
    const now = after.learners[0]?.entries.filter(e => e.category === 'homework') ?? [];
    assert.deepEqual(
      now.map(e => [e.raw, e.replaces, e.reason]),
      [['16', hw.id, 'mistake: typo']],
    );
  });

  test('outcomes already used in the class are ticked, not typed again (S3-18)', async () => {
    const [ana, dan] = [DEMO.learners[0] ?? '', DEMO.learners[3] ?? ''];
    const went: string[] = [];
    const record = async (learnerId: string, fill: (f: HTMLFormElement) => void): Promise<void> => {
      document.body.replaceChildren();
      const ctx = await fake.context(DEMO.teacher, demo.school.id, { params: { classId: demo.classId }, query: { learnerId } });
      const el = await mountInstScreen('grades.record', { ...ctx, go: h => went.push(h) });
      const form = await until(() => el.querySelector('form'));
      (form.querySelector('[name="learner"]') as HTMLSelectElement).value = learnerId;
      (form.querySelector('[name="category"]') as HTMLSelectElement).value = 'homework';
      (form.querySelector('[name="value"]') as HTMLInputElement).value = '14';
      fill(form);
      const n = went.length;
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      await until(() => went.length > n);
    };
    await record(ana, f => {
      (f.querySelector('[name="outcomes"]') as HTMLInputElement).value = 'frac-halves';
    });
    await record(dan, f => {
      const box = f.querySelector<HTMLInputElement>('input[name=known][value="frac-halves"]');
      assert.ok(box, 'the outcome used before is offered as a checkbox');
      box.checked = true;
      (f.querySelector('[name="outcomes"]') as HTMLInputElement).value = 'geo-angles';
    });
    const all = await fake.client(DEMO.teacher).gradeGetGradebook({ tenantId: demo.school.id, classId: demo.classId });
    const e = all.learners.find(l => l.learnerId === dan)?.entries.find(x => x.raw === '14');
    assert.deepEqual([...(e?.outcomes ?? [])].sort(), ['frac-halves', 'geo-angles']);
  });

  test('a wrong value shows the gradebook’s own words', async () => {
    const el = await mountInstScreen(
      'grades.record',
      await fake.context(DEMO.teacher, demo.school.id, { params: { classId: demo.classId } }),
    );
    const form = await until(() => el.querySelector('form'));
    (form.querySelector('[name="value"]') as HTMLInputElement).value = '25';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    const err = await until(() => el.querySelector('.gr-err'));
    assert.equal(err.textContent, 'This is not a grade of the class’s scale.');
  });

  test('setup: a third category saved; a period locked, and never moved back', async () => {
    const ctx = await fake.context(DEMO.teacher, demo.school.id, { params: { classId: demo.classId } });
    const el = await mountInstScreen('grades.setup', ctx);
    const add = await until(() => el.querySelector<HTMLButtonElement>('.gr-add'));
    add.click();
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    assert.equal(el.querySelectorAll('.gr-cat').length, 3);
    el.querySelector<HTMLButtonElement>('.gr-save')?.click();
    let three = false;
    for (let i = 0; i < 100 && !three; i++) {
      await new Promise(r => setTimeout(r, 20));
      const x = await fake.client(DEMO.teacher).gradeGetGradebook({ tenantId: demo.school.id, classId: demo.classId });
      three = x.gradebook?.categories.length === 3;
    }
    assert.ok(three, 'the third category is saved');
    document.body.replaceChildren();

    const lock = await mountInstScreen('grades.lock', ctx);
    const form = await until(() => lock.querySelector('form'));
    (form.querySelector('input') as HTMLInputElement).value = '2027-01-20';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await until(() => /Locked before/.test(lock.querySelector('.gr-now')?.textContent ?? ''));
    const f2 = await until(() => lock.querySelector('form'));
    (f2.querySelector('input') as HTMLInputElement).value = '2027-01-10';
    f2.dispatchEvent(new Event('submit', { cancelable: true }));
    const err = await until(() => lock.querySelector('.gr-err'));
    assert.match(err.textContent, /never moves back/);
  });

  test('outcomes, a learner’s grades, the board and content quality draw for their roles', async () => {
    const ana = DEMO.learners[0] ?? '';
    const o = await mountInstScreen(
      'grades.outcomes',
      await fake.context(DEMO.teacher, demo.school.id, { params: { classId: demo.classId } }),
    );
    await until(() => o.querySelectorAll('[data-learner]').length === 6);
    document.body.replaceChildren();
    const l = await mountInstScreen(
      'grades.learner',
      await fake.context(DEMO.guardian, demo.school.id, { params: { classId: demo.classId, learnerId: ana } }),
    );
    await until(() => l.querySelector('.gr-final'));
    assert.equal(l.querySelector('a[href*="replaces"]'), null, 'a guardian corrects nothing');
    assert.match(l.querySelector('h1')?.textContent ?? '', /Maths B/, 'R2-S3-08: the ward’s class by its title, never "a class"');
    document.body.replaceChildren();
    const b = await mountInstScreen('grades.board', await fake.context(DEMO.teacher, demo.school.id));
    const cls = await until(() => b.querySelector(`.gr-teaching[data-class="${demo.classId}"]`));
    assert.ok(cls.querySelector('[data-kind="to_grade"]'));
    document.body.replaceChildren();
    const q = await mountInstScreen('grades.quality', await fake.context(DEMO.teacher, demo.school.id));
    await until(() => q.querySelector(`a[href="#/inst/grades/quality?classId=${demo.classId}"]`));
    document.body.replaceChildren();
    const q2 = await mountInstScreen('grades.quality', await fake.context(DEMO.owner, demo.school.id));
    await until(() => /Nothing analysed yet/.test(q2.textContent));
  });
});

test('every word of the area in en, el, ru, de, fr with the same keys', () => {
  const cats = instCatalogs();
  const en = Object.keys(cats['en'] ?? {}).filter(k => k.startsWith('inst.grades.'));
  assert.ok(en.length > 100);
  for (const loc of INST_LOCALES) {
    const m = cats[loc] ?? {};
    const keys = Object.keys(m).filter(k => k.startsWith('inst.grades.'));
    assert.deepEqual(keys.sort(), [...en].sort(), loc);
    if (loc !== 'en') assert.notEqual(m['inst.grades.nav'], cats['en']?.['inst.grades.nav'], loc);
  }
});
