/* Peer observation and practice groups in the training screens (docs/adr/100, UI-6) in a DOM (happy-dom), over the fake
   server and the demo school: the hub, asking someone found by name with the focus, the observer's whole form and its
   notes-first view sharing one draft kept on the device, reading the answer (levels in words, no score) with Make it a
   goal, the practice groups joined and left, the notice's link, the draft's model and the words in five languages. The
   layout at 320 px, axe and the labels in a real browser: tests/inst_training6_peers.js. */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, before, describe, test } from 'node:test';
import { TRAINING_SCREENS } from '../features/teacher-dev/ui/inst.ts';
import { TEACH_SCREENS } from '../features/planning/ui/inst.ts';
import { answerOf, notesEvidence, readDraft, keepDraft, forgetDraft, EMPTY_DRAFT } from '../features/teacher-dev/ui/inst-peers-kit.ts';
import { notificationLink } from '../features/communication/domain/links.ts';
import { trainingErrorText } from '../features/teacher-dev/ui/inst-base.ts';
import { notificationMail, type Catalogs } from '../features/communication/application/deliver.ts';
import { OBSERVATION_EVENTS } from '../contracts/notify.ts';
import { DEMO, fakeInstitutions, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';
import { instCatalogs, instServices, mountInstScreen, until, INST_LOCALES } from './inst-test-kit.ts';

let fake: FakeInstitutions, demo: DemoSchool;
before(async () => {
  fake = fakeInstitutions();
  demo = await seedDemoSchool(fake);
  const release = JSON.parse(readFileSync(new URL('../../library/pedagogy/1.3.0.json', import.meta.url), 'utf8')) as never;
  await fake.client(DEMO.owner, true).pedagogyImportRelease({ release });
});
afterEach(() => {
  document.body.replaceChildren();
  globalThis.localStorage.clear();
});
const text = (el: Element): string => el.textContent.replace(/\s+/g, ' ').trim();
const click = (el: Element | null | undefined): void => {
  assert.ok(el, 'the control is there');
  (el as HTMLElement).click();
};
const input = (el: Element | null | undefined, value: string, kind: 'input' | 'change' = 'input'): void => {
  assert.ok(el);
  (el as HTMLInputElement).value = value;
  el.dispatchEvent(new Event(kind, { bubbles: true }));
};
const settle = () => new Promise(r => setTimeout(r, 30));

describe('the draft on the device', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return {
      m,
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
  };
  test('kept per person, tenant and observation; broken reads as none; forgotten', () => {
    const s = mem();
    const d = { levels: { feedback: 3 }, evidence: { feedback: 'x' }, comment: 'c', notes: [{ at: 1, text: 'n', criterion: 'feedback' }] };
    assert.ok(keepDraft(s, 'p', 't', 'o1', d));
    assert.deepEqual(readDraft(s, 'p', 't', 'o1'), d);
    assert.deepEqual(readDraft(s, 'q', 't', 'o1'), EMPTY_DRAFT, 'not another person’s');
    s.m.set('noema-inst:tdev-obs:p:t:o2', '{"levels":{"a":9},"notes":[{"at":"x"}]');
    assert.deepEqual(readDraft(s, 'p', 't', 'o2'), EMPTY_DRAFT);
    s.m.set('noema-inst:tdev-obs:p:t:o3', '{"levels":{"a":9,"b":2},"notes":[{"at":"x"}]}');
    assert.deepEqual(readDraft(s, 'p', 't', 'o3').levels, { b: 2 }, 'a level is 1 … 4');
    forgetDraft(s, 'p', 't', 'o1');
    assert.deepEqual(readDraft(s, 'p', 't', 'o1'), EMPTY_DRAFT);
  });
  test('an answer needs a level and evidence per criterion of the focus; the notes make the evidence', () => {
    const d = { levels: { a: 2, b: 4 }, evidence: { a: ' saw it ', b: '' }, comment: ' ', notes: [] };
    assert.equal(answerOf(d, ['a', 'b']), null);
    assert.deepEqual(answerOf(d, ['a']), { notes: [{ criterion: 'a', level: 2, evidence: 'saw it' }] });
    const notes = [
      { at: 1, text: 'one', criterion: 'a' },
      { at: 2, text: 'two', criterion: 'b' },
      { at: 3, text: 'three', criterion: 'a' },
    ];
    assert.equal(
      notesEvidence(notes, 'a', at => `t${String(at)}`),
      't1 one\nt3 three',
    );
  });
});

describe('the screens', () => {
  test('four entries under teaching/training, the asking screen before the one observation', () => {
    const ids = TRAINING_SCREENS.map(s => s.id);
    for (const id of ['training.observe', 'training.observe-ask', 'training.observation', 'training.groups'])
      assert.ok(ids.includes(id), id);
    assert.equal(TRAINING_SCREENS.find(s => s.id === 'training.observe')?.path, 'teaching/training/observe');
    assert.equal(TRAINING_SCREENS.find(s => s.id === 'training.groups')?.path, 'teaching/training/groups');
    assert.ok(ids.indexOf('training.observe-ask') < ids.indexOf('training.observation'), 'observe/ask is matched before observe/:id');
    assert.equal(notificationLink('tdev.observation', { observationId: 'tob_abc12345' }), '#/inst/teaching/training/observe/tob_abc12345');
  });

  test('asked, answered on the whole form, read with its levels in words; the groups', async () => {
    const school = demo.school.id;
    // the teacher asks the owner, found by name ("Someone else": they share no group)
    const ask = await mountInstScreen('training.observe-ask', await fake.context(DEMO.teacher, school), instServices('en'));
    await until(() => ask.querySelector('.it-views'));
    assert.match(text(ask), /Only you and the observer/);
    assert.equal(ask.querySelector('[data-view="form"]')?.getAttribute('aria-pressed'), 'true', 'One form is the default');
    assert.ok((ask.querySelector('.pr-send') as HTMLButtonElement).disabled, 'nobody chosen: nothing to send');
    click([...ask.querySelectorAll('button')].find(b => /Someone else/.test(b.textContent)));
    await settle();
    input(ask.querySelector('input[type="search"]'), 'Eleni');
    ask.querySelector('form.pr-find')?.dispatchEvent(new Event('submit', { cancelable: true }));
    const owner = await until(() => ask.querySelector<HTMLInputElement>(`input[name="pr-observer"][value="${DEMO.owner}"]`));
    assert.ok(owner.checked, 'the one found is chosen');
    const boxes = [...ask.querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]')].filter(
      b => !b.closest('.it-check')?.textContent.includes('mentor'),
    );
    for (const b of boxes.slice(0, 3)) click(b);
    await settle();
    assert.ok(boxes[3]?.disabled, 'up to three criteria');
    click(ask.querySelector('.pr-send'));
    await settle();
    await until(async () => (await fake.client(DEMO.owner).tdevListObservations({ tenantId: school })).askedOfMe.length === 1);
    const asked = (await fake.client(DEMO.owner).tdevListObservations({ tenantId: school })).askedOfMe[0];
    assert.ok(asked && asked.focus.length === 3 && asked.kind === 'peer');
    ask.remove();

    // the hub, as the owner: one to observe
    const hub = await mountInstScreen('training.observe', await fake.context(DEMO.owner, school), instServices('en'));
    await until(() => hub.querySelector('.pr-obs'));
    assert.match(text(hub), /To observe · 1/);
    assert.match(hub.querySelector('.pr-obs')?.getAttribute('href') ?? '', new RegExp(`observe/${asked.id}$`));
    hub.remove();

    // the owner observes: the whole form, then the notes view shares the draft
    const obs = await mountInstScreen(
      'training.observation',
      await fake.context(DEMO.owner, school, { params: { observationId: asked.id } }),
      instServices('en'),
    );
    await until(() => obs.querySelector('.pr-crit'));
    assert.match(text(obs), /Observe Nikos Georgiou/);
    assert.equal(obs.querySelectorAll('.pr-crit').length, 3);
    assert.ok((obs.querySelector('.pr-submit') as HTMLButtonElement).disabled);
    for (const set of obs.querySelectorAll('.pr-crit')) {
      click(set.querySelectorAll('input[type="radio"]')[2]);
      input(set.querySelector('textarea'), 'Called on six learners by name.');
    }
    click(obs.querySelector('[data-view="notes"]'));
    await settle();
    assert.match(text(obs), /Lesson over: sort notes/);
    click([...obs.querySelectorAll('button')].find(b => /Lesson over/.test(b.textContent)));
    await settle();
    assert.equal(
      (obs.querySelector('.pr-crit textarea') as HTMLTextAreaElement).value,
      'Called on six learners by name.',
      'one draft for both views',
    );
    assert.ok(!/out of|\/ ?10|%/.test(text(obs)), 'no score in numbers');
    click(obs.querySelector('.pr-submit'));
    await until(async () => (await fake.client(DEMO.teacher).tdevListObservations({ tenantId: school })).asked[0]?.status === 'submitted');
    obs.remove();

    // the teacher reads it: levels in words, the evidence, Make it a goal
    const got = await mountInstScreen(
      'training.observation',
      await fake.context(DEMO.teacher, school, { params: { observationId: asked.id } }),
      instServices('en'),
    );
    await until(() => got.querySelector('.pr-note-card'));
    assert.equal(got.querySelectorAll('.pr-note-card').length, 3);
    assert.match(got.querySelector('.pr-bar')?.getAttribute('aria-label') ?? '', /^Level 3 of 4: /);
    assert.match(text(got), /Called on six learners by name/);
    assert.match(text(got), /Your observation/);
    assert.ok(got.querySelector('.pr-thank') && got.querySelector('.pr-reply') && !got.querySelector('.pr-goal-go'));
    click(got.querySelector('.pr-goal'));
    await until(() => got.querySelector('.pr-goal-go'));
    assert.equal(got.querySelector<HTMLSelectElement>('#pr-goal select')?.options.length, 3, 'a goal from a criterion of the focus');
    got.remove();

    // a link to an observation that is not theirs says so
    const gone = await mountInstScreen(
      'training.observation',
      await fake.context(DEMO.teacher, school, { params: { observationId: 'tob_nothere1' } }),
      instServices('en'),
    );
    await until(() => gone.querySelector('.ia-error'));
    assert.match(text(gone), /not there/);
    gone.remove();

    // practice groups: start one, then leave it
    const groups = await mountInstScreen('training.groups', await fake.context(DEMO.teacher, school), instServices('en'));
    await until(() => groups.querySelector('.pr-start'));
    assert.match(text(groups), /Your groups · 0/);
    click(groups.querySelector('.pr-start'));
    await settle();
    input(groups.querySelector('input[list="pr-subjects"]'), 'Physics');
    groups.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    await until(() => groups.querySelector('.pr-leave'));
    assert.match(text(groups), /Your groups · 1/);
    click(groups.querySelector('.pr-leave'));
    await until(() => /Your groups · 0/.test(text(groups)));
    assert.ok(groups.querySelector('.pr-join'), 'the group stays, to join again');
  });

  test('the words in five languages', () => {
    const cats = instCatalogs();
    const keys = Object.keys(cats['en'] ?? {}).filter(k => k.startsWith('inst.tdev.t6peer.'));
    assert.ok(keys.length > 80);
    for (const l of INST_LOCALES) for (const k of keys) assert.ok(cats[l]?.[k], `${l}: ${k}`);
  });
});

describe('progress records (docs/adr/100)', () => {
  test('a second read with no new source adds no record, though the stored values come back in jsonb’s key order', async () => {
    // the memory adapter gives stored jsonb values back in PostgreSQL's key order, as the database does (review R1-02)
    const ops = fake.client(DEMO.teacher);
    const tenantId = demo.school.id;
    await ops.tdevRecordStudy({ tenantId, unit: 'wait-time', kind: 'learned' });
    const first = await ops.tdevGetProgress({ tenantId });
    const again = await ops.tdevGetProgress({ tenantId });
    await ops.tdevGetProgress({ tenantId });
    assert.equal(again.refreshedAt, first.refreshedAt, 'the head’s stamp compares equal: nothing folded again');
    assert.equal(again.overall.recordId, first.overall.recordId);
    const history = (await ops.tdevGetProgress({ tenantId, unit: 'wait-time' })).history ?? [];
    assert.equal(history.length, 1, 'one record for the unit, not one per read');
    // a review is new data: one more record, the earlier one kept as history
    await ops.tdevRecordStudy({ tenantId, unit: 'wait-time', kind: 'reviewed' });
    assert.equal(((await ops.tdevGetProgress({ tenantId, unit: 'wait-time' })).history ?? []).length, 2);
  });
});

describe('asking for an observation with a lesson plan (docs/adr/100)', () => {
  const refusedFor = (rule: string) => (e: unknown) => (e as { params?: { rule?: string } }).params?.rule === rule;
  test('one’s own plan or one of a class one teaches, never a discarded one, of the lesson’s class', async () => {
    const tenantId = demo.school.id;
    const t = fake.client(DEMO.teacher);
    const ask = { tenantId, observerId: DEMO.owner, kind: 'peer' as const };
    // a manager reads every plan of the tenant, but is observed only with their own or one of a class they teach
    const theirs = await t.planCreateLessonPlan({ tenantId, title: 'The teacher’s plan', minutes: 30 });
    await assert.rejects(
      fake.client(DEMO.owner).tdevRequestObservation({ ...ask, observerId: DEMO.teacher, planId: theirs.id }),
      refusedFor('not_your_plan'),
    );
    const discarded = await t.planCreateLessonPlan({ tenantId, title: 'Discarded', minutes: 30 });
    await t.planDiscardDraft({ tenantId, planId: discarded.id, revision: discarded.revision });
    await assert.rejects(t.tdevRequestObservation({ ...ask, planId: discarded.id }), refusedFor('discarded'));
    const other = await t.classCreateSpace({ tenantId, title: 'Physics C' });
    const elsewhere = await t.planCreateLessonPlan({ tenantId, classId: other.id, title: 'Other class', minutes: 30 });
    const lessonAt = new Date(Date.UTC(2027, 0, 11, 9)).toISOString();
    await assert.rejects(
      t.tdevRequestObservation({ ...ask, classId: demo.classId, lessonAt, planId: elsewhere.id }),
      refusedFor('plan_class'),
    );
    const mine = await t.planCreateLessonPlan({ tenantId, classId: demo.classId, title: 'Mine', minutes: 30 });
    const o = await t.tdevRequestObservation({ ...ask, classId: demo.classId, lessonAt, planId: mine.id });
    assert.equal(o.planTitle, 'Mine');
  });
});

describe('the words of a refused request (review R1-03)', () => {
  test('a rule of training in training’s words, in five languages; any other error in the app’s', async () => {
    const refusal = { code: 'input.constraint', params: { rule: 'rubric_changed' } };
    for (const l of INST_LOCALES) {
      const i18n = instServices(l).i18n;
      assert.equal(trainingErrorText(i18n, refusal), i18n.t('inst.tdev.problem.rubric_changed'), l);
      assert.notEqual(trainingErrorText(i18n, refusal), i18n.t('inst.err.input.constraint'), l);
    }
    const en = instServices('en').i18n;
    assert.match(trainingErrorText(en, { code: 'input.constraint', params: { rule: 'plan_class' } }), /another class/);
    assert.equal(trainingErrorText(en, { code: 'input.constraint', params: { rule: 'nope' } }), en.t('inst.err.input.constraint'));
    // the refusal as the server sends it, through the screen
    const tenantId = demo.school.id;
    const t = fake.client(DEMO.teacher);
    const err = await t.tdevRequestObservation({ tenantId, observerId: DEMO.teacher, kind: 'peer' }).catch((e: unknown) => e);
    assert.equal(trainingErrorText(en, err), en.t('inst.tdev.problem.self'));
  });
});

describe('the notification of an observation says what happened (review R1-13)', () => {
  const email = (): Catalogs => {
    const read = (f: string): Record<string, string> =>
      Object.fromEntries(
        Object.entries(
          JSON.parse(readFileSync(new URL(`../../i18n/email/${f}`, import.meta.url), 'utf8')) as Record<string, string>,
        ).filter(([k]) => !k.startsWith('@')),
      );
    return Object.fromEntries(
      ['en', 'el', 'ru', 'de', 'fr', 'zh-Hans', 'zh-Hant'].map(l => [l, read(l === 'en' ? 'en.arb' : `drafts/${l}.arb`)]),
    );
  };
  test('asked, answered or declined: its own words in the list and the e-mail, in every language; ids only', async () => {
    const tenantId = demo.school.id;
    const o = await fake.client(DEMO.teacher).tdevRequestObservation({ tenantId, observerId: DEMO.owner, kind: 'peer' });
    const told = (await fake.client(DEMO.owner).commGetNotifications({})).notifications.find(
      n => n.kind === 'tdev.observation' && n.params['observationId'] === o.id,
    );
    assert.deepEqual(told?.params, { observationId: o.id, event: 'requested' }, 'the event and the id, nothing else');
    await fake.client(DEMO.owner).tdevSubmitObservation({ tenantId, observationId: o.id, decline: true, expectedRevision: o.revision });
    const back = (await fake.client(DEMO.teacher).commGetNotifications({})).notifications.find(
      n => n.kind === 'tdev.observation' && n.params['observationId'] === o.id,
    );
    assert.equal(back?.params['event'], 'declined');
    const cats = email();
    for (const l of ['en', 'el', 'ru', 'de', 'fr', 'zh-Hans', 'zh-Hant']) {
      const mails = OBSERVATION_EVENTS.map(event =>
        notificationMail(
          cats,
          {
            notificationId: 'nt_abcdef1',
            channel: 'email',
            personId: 'p',
            tenantId,
            kind: 'tdev.observation',
            params: { observationId: o.id, event },
            attempts: 0,
            locale: l,
            email: 'p@example.org',
          } as never,
          'https://app.example.org',
        ),
      );
      assert.equal(new Set(mails.map(m => m.subject)).size, 3, `${l}: three subjects`);
      assert.equal(new Set(mails.map(m => m.text)).size, 3, `${l}: three bodies`);
      for (const m of mails) assert.doesNotMatch(m.subject + m.text, /[{}]/, `${l}: no placeholder left`);
    }
    for (const l of INST_LOCALES) {
      const i18n = instServices(l).i18n;
      const titles = OBSERVATION_EVENTS.map(event => i18n.t('inst.notify.kind.tdev.observation.title', { event }));
      assert.equal(new Set(titles).size, 3, `${l}: three titles`);
      for (const x of titles) assert.doesNotMatch(x, /[{}]/);
    }
  });
});

describe('the plan’s “Ask for an observation” (review R1-14)', () => {
  test('whoever opens a plan may open the training screen that asks for an observation', () => {
    const plan = TEACH_SCREENS.find(s => s.id === 'teach.plan');
    const ask = TRAINING_SCREENS.find(s => s.id === 'training.observe-ask');
    assert.ok(plan && ask);
    for (const r of plan.roles) assert.ok(ask.roles.includes(r), r);
    assert.equal(ask.kinds, undefined, 'for every kind of tenant');
  });

  test('offered where training is on; hidden once the tenant switches it off', async () => {
    const tenantId = demo.school.id;
    const plan = await fake.client(DEMO.teacher).planCreateLessonPlan({ tenantId, classId: demo.classId, title: 'Observed', minutes: 30 });
    const open = async (who: string = DEMO.teacher) => {
      const el = await mountInstScreen(
        'teach.plan',
        await fake.context(who, tenantId, { params: { planId: plan.id } }),
        instServices('en'),
      );
      await until(() => el.querySelector('.ia-menu-w'));
      await settle();
      return el;
    };
    const on = await open();
    assert.ok(on.querySelector('.lp-mobserve'), 'training on: the entry is there');
    on.remove();
    // the owner reads the teacher's plan but neither made it nor teaches its class: the server would refuse (review R2-02)
    const other = await open(DEMO.owner);
    assert.equal(other.querySelector('.lp-mobserve'), null, 'another person’s plan: no entry that leads to a refusal');
    other.remove();
    await fake.client(DEMO.owner).orgSetFeature({ tenantId, feature: 'tdev', enabled: false });
    try {
      const off = await open();
      assert.equal(off.querySelector('.lp-mobserve'), null, 'training off: no entry that leads to a refusal');
      off.remove();
    } finally {
      await fake.client(DEMO.owner).orgSetFeature({ tenantId, feature: 'tdev', enabled: true });
    }
  });
});
