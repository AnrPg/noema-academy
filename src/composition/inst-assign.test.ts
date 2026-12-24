/* The area "assign" of the institutions (docs/adr/035–041, docs/handoff/ui2-screens.md) in a DOM (happy-dom), over the fake
   server and the demo school: the nav per role, the teacher's list, a new draft, the rubric, publishing, the hand-ins,
   grading with the rubric and an inline comment, asking again, peer review, and the learner's hand-in — text and a part
   sent to the file store, and the device's outbox when there is no connection (sent with its key when back online,
   counted once). The layout at 320 px, axe and the five languages are checked in a real browser (tests/inst_assign.js). */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import { ASSIGN_DEVICE, HandInOutbox } from '../features/assignments/ui/inst-device.ts';
import { localIn } from '../features/assignments/ui/inst-kit.ts';
import { consentVersion } from '../features/org/ui/inst-consent.ts';
import { DEMO, fakeInstitutions, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';
import { instScreens } from './inst-screens.ts';
import { instServices, mountInstScreen, until } from './inst-test-kit.ts';

describe('the area assign', { concurrency: 1 }, () => {
  let fake: FakeInstitutions, demo: DemoSchool;
  before(async () => {
    fake = fakeInstitutions();
    demo = await seedDemoSchool(fake);
  });
  afterEach(() => {
    document.body.replaceChildren();
    localStorage.clear();
  });

  /** a due time in three days of the server's clock, as a datetime-local value */
  const soon = (): string => localIn(fake.now() + 3 * 86_400_000);
  type El = HTMLElement & { updateComplete?: Promise<unknown> };
  const settle = (ms = 30): Promise<void> => new Promise(r => setTimeout(r, ms));
  const text = (el: Element): string => el.textContent.replace(/\s+/g, ' ');
  const type = (el: El, sel: string, value: string, ev = 'input'): void => {
    const x = el.querySelector<HTMLInputElement>(sel);
    assert.ok(x, `no ${sel}`);
    x.value = value;
    x.dispatchEvent(new Event(ev));
  };
  const press = async (el: El, label: string | RegExp): Promise<void> => {
    const b = await until(() =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find(
        x => (typeof label === 'string' ? x.textContent.trim() === label : label.test(x.textContent)) && !x.disabled,
      ),
    );
    b.click();
  };
  const ctx = (person: string, params: Record<string, string> = {}, query: Record<string, string> = {}) =>
    fake.context(person, demo.school.id, { params, query });

  function memStore(): Storage {
    const m = new Map<string, string>();
    return {
      getItem: k => m.get(k) ?? null,
      setItem: (k, v) => {
        m.set(k, v);
      },
      removeItem: k => {
        m.delete(k);
      },
      clear: () => {
        m.clear();
      },
      key: i => [...m.keys()][i] ?? null,
      get length() {
        return m.size;
      },
    };
  }

  test('a teacher sees Assignments, a learner My assignments, a guardian neither', () => {
    const r = instScreens();
    const ids = (roles: Parameters<typeof r.nav>[0]) => r.nav(roles).map(s => s.id);
    assert.ok(ids(['teacher']).includes('assign.classes'));
    assert.ok(!ids(['teacher']).includes('assign.mine'));
    assert.ok(ids(['learner']).includes('assign.mine'));
    assert.ok(!ids(['guardian']).some(id => id.startsWith('assign.')));
    assert.equal(r.match('#/inst/assign/c/cl1/as1/work/p_ana')?.screen.id, 'assign.grade');
    assert.equal(r.match('#/inst/assign/mine/as1/review/rv1')?.screen.id, 'assign.review');
  });

  test('the class list shows the demo assignment; a new draft is saved, given a rubric and published', async () => {
    const list = await mountInstScreen('assign.classes', await ctx(DEMO.teacher), instServices('en'));
    await until(() => list.querySelector('table.asg-t a'));
    assert.match(text(list), /Fractions/);
    assert.match(text(list), /Open/);
    assert.match(text(list), /All classes/);
    assert.match(text(list), /2 \/ 6/); // the hand-in progress of the published assignment
    document.body.replaceChildren();

    const went: string[] = [];
    const c = { ...(await ctx(DEMO.teacher, { classId: demo.classId })), go: (h: string) => void went.push(h) };
    const form = await mountInstScreen('assign.new', c);
    await until(() => form.querySelector('#asg-new-title'));
    await press(form, 'Save draft');
    await until(() => form.querySelector('.ia-err'));
    assert.match(text(form), /title and a due time/);
    type(form, '#asg-new-title', 'Decimals');
    type(form, '#asg-new-items', 'q3, q4');
    type(form, '#asg-new-due', soon());
    await press(form, 'Save draft');
    await until(() => went.length);
    const id = /\/assign\/c\/[^/]+\/([^/?]+)/.exec(went[0] ?? '')?.[1] ?? '';
    assert.ok(id.startsWith('as_'), went[0]);
    document.body.replaceChildren();

    const item = await mountInstScreen('assign.item', await ctx(DEMO.teacher, { classId: demo.classId, assignmentId: id }));
    await until(() => /Decimals/.test(text(item)) && item.querySelector('button'));
    assert.match(text(item), /Draft/);
    await press(item, 'Add a rubric');
    await item.updateComplete;
    type(item, '#asg-cr-0', 'Accuracy');
    type(item, '#asg-lv-0-0', 'Some');
    type(item, '#asg-lv-0-1', 'All');
    type(item, '#asg-pt-0-1', '4');
    await press(item, 'Save rubric');
    await until(() => /Up to 4 points/.test(text(item)));
    await press(item, 'Publish');
    await until(() => /Open the hand-ins/.test(text(item)) && !/Draft/.test(text(item)));
    const r = await fake.client(DEMO.teacher).assignGetRubric({ tenantId: demo.school.id, assignmentId: id });
    assert.equal(r.maxPoints, 4);
  });

  test('the hand-ins, grading with a rubric, an inline comment, asking again', async () => {
    const t = fake.client(DEMO.teacher);
    const q = { tenantId: demo.school.id, assignmentId: demo.assignmentId };
    await t.assignSetRubric({
      ...q,
      criteria: [
        {
          id: 'c1',
          title: 'Method',
          levels: [
            { id: 'l1', label: 'Weak', points: 0 },
            { id: 'l2', label: 'Strong', points: 10 },
          ],
        },
      ],
    });
    const p = { classId: demo.classId, assignmentId: demo.assignmentId };
    const work = await mountInstScreen('assign.work', await ctx(DEMO.teacher, p));
    await until(() => work.querySelectorAll('a.ia-item').length === 6);
    assert.equal(work.querySelectorAll('.asg-submitted').length, 2);
    document.body.replaceChildren();

    const ana = DEMO.learners[0] ?? '';
    const g = await mountInstScreen('assign.grade', await ctx(DEMO.teacher, { ...p, learnerId: ana }), instServices('el'));
    await until(() => g.querySelector('.asg-work'));
    assert.match(text(g), /My answers/);
    const strong = await until(() => [...g.querySelectorAll<HTMLInputElement>('input[type=radio]')][1]);
    strong.checked = true;
    strong.dispatchEvent(new Event('change'));
    type(g, '#asg-gc', 'Well done');
    await press(g, 'Αποθήκευση βαθμού');
    await until(() => /10 από 10 μονάδες/.test(text(g)));
    type(g, '#asg-note', 'Show the steps');
    await press(g, 'Πρόσθεσε σχόλιο');
    await until(() => /Show the steps/.test(text(g)));
    type(g, '#asg-reason', 'Please add the steps');
    type(g, '#asg-again', soon());
    await press(g, 'Ζήτα ξανά');
    await until(() => /Ξεκίνησε/.test(text(g)) && /Προηγούμενες εκδόσεις/.test(text(g)));
    const s = await t.assignGetSubmission({ ...q, learnerId: ana });
    assert.equal(s.version, 2);
    assert.equal(s.versions[0]?.reason, 'Please add the steps');
  });

  test('my assignments, a hand-in with a file, peer review', async () => {
    const chloe = DEMO.learners[2] ?? '';
    const mine = await mountInstScreen('assign.mine', await ctx(chloe));
    await until(() => mine.querySelector('a.ia-item'));
    assert.match(text(mine), /Fractions/);
    document.body.replaceChildren();

    const was = ASSIGN_DEVICE.upload;
    let sent = 0;
    ASSIGN_DEVICE.upload = (file, u, _id, progress) => {
      progress(file.size);
      sent++;
      assert.ok(fake.files.put(u.token, file.size, file.type, fake.now()));
      return Promise.resolve();
    };
    try {
      const page = await mountInstScreen('assign.do', await ctx(chloe, { assignmentId: demo.assignmentId }));
      await until(() => page.querySelector('#asg-text'));
      type(page, '#asg-text', 'Half of a half is a quarter');
      const input = page.querySelector<HTMLInputElement>('#asg-file');
      assert.ok(input);
      Object.defineProperty(input, 'files', { value: [new File(['hello'], 'sheet.png', { type: 'image/png' })], configurable: true });
      input.dispatchEvent(new Event('change'));
      await until(() => sent === 1);
      await settle();
      await press(page, 'Hand in');
      await until(() => /Handed in/.test(text(page)) && page.querySelector('.asg-submitted'));
      assert.match(text(page), /quarter/);
      assert.match(text(page), /sheet\.png/);
    } finally {
      ASSIGN_DEVICE.upload = was;
    }

    // peer review: one review of each of the three works; Chloe reviews a classmate's, never her own
    await fake.client(DEMO.teacher).assignAssignPeerReviews({ tenantId: demo.school.id, assignmentId: demo.assignmentId, perWork: 1 });
    const peer = await fake.client(chloe).assignGetPeerFeedback({ tenantId: demo.school.id, assignmentId: demo.assignmentId });
    const review = peer.toReview[0];
    assert.ok(review);
    document.body.replaceChildren();
    const rv = await mountInstScreen('assign.review', await ctx(chloe, { assignmentId: demo.assignmentId, reviewId: review.id }));
    await until(() => rv.querySelector('#asg-pc'));
    const radios = [...rv.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    for (const r of radios.filter((_, i) => i % 2 === 1)) {
      r.checked = true;
      r.dispatchEvent(new Event('change'));
    }
    type(rv, '#asg-pc', 'Clear and neat');
    await press(rv, 'Send review');
    await until(() => /Sent/.test(text(rv)));
  });

  test('a grade reaches the learner’s own log once their share contract allows it (ADR 041)', async () => {
    const f = fakeInstitutions(),
      d = await seedDemoSchool(f);
    const iso = (x: number): string => new Date(x).toISOString();
    const teacher = f.client(DEMO.teacher),
      me = DEMO.outsider,
      mine = f.client(me);
    const tenantId = d.school.id;
    const inv = await teacher.enrolCreateInvitation({ tenantId, role: 'learner', classId: d.classId });
    const { enrolmentId } = await mine.enrolAcceptInvitation({ code: inv.code });
    const a = await teacher.assignCreateFromPack({
      tenantId,
      classId: d.classId,
      title: 'Second law',
      packId: 'phys-mechanics',
      chapter: 3,
      dueAt: iso(f.now() + 86_400_000),
      points: 10,
    });
    const ref = { tenantId, assignmentId: a.id };
    await teacher.assignSetRubric({
      ...ref,
      criteria: [
        {
          id: 'w',
          title: 'Work',
          levels: [
            { id: 'n', label: 'None', points: 0 },
            { id: 'a', label: 'All', points: 10 },
          ],
        },
      ],
    });
    await teacher.assignPublish(ref);
    await mine.assignSubmit({ ...ref, clientKey: 'key-outsider-1', text: 'F = ma' });
    await teacher.assignGradeWithRubric({ ...ref, learnerId: me, choices: [{ criterion: 'w', level: 'a' }] });
    await mine.iamRecordConsent({ tenantId, learnerId: me, purpose: 'learning_data', textVersion: consentVersion('learning_data') });
    const c = await teacher.learnSetShareContract({
      tenantId,
      action: 'propose',
      enrolmentId,
      terms: { subjects: ['phys'], types: ['tutor.exercise_graded'], detail: 'raw', from: iso(f.now() - 86_400_000), days: 30 },
    });
    await mine.learnSetShareContract({ tenantId, action: 'accept', contractId: c.id });
    const was = ASSIGN_DEVICE.log;
    const logged: Parameters<typeof ASSIGN_DEVICE.log>[0][] = [];
    ASSIGN_DEVICE.log = e => {
      logged.push(e);
      return Promise.resolve(true);
    };
    try {
      const page = await mountInstScreen('assign.do', await f.context(me, tenantId, { params: { assignmentId: a.id } }));
      await until(() => logged.length);
      const e = logged[0];
      assert.ok(e);
      assert.equal(e.type, 'tutor.exercise_graded');
      assert.equal(e.item, 'assign:' + a.id);
      assert.deepEqual(e.data, { ok: true, score: 1 });
      assert.match(e.day ?? '', /^\d{4}-\d{2}-\d{2}$/);
      await until(() => page.querySelector('.asg-graded'));
    } finally {
      ASSIGN_DEVICE.log = was;
    }
  });

  test('a learner excused from the work shows “Excused” and is not counted as missing (ADR 045/046)', async () => {
    const f = fakeInstitutions(),
      d = await seedDemoSchool(f);
    const eve = DEMO.learners[4] ?? '';
    await f
      .client(DEMO.teacher)
      .assignSetVariantFor({ tenantId: d.school.id, assignmentId: d.assignmentId, learnerId: eve, excused: true });
    const work = await mountInstScreen(
      'assign.work',
      await f.context(DEMO.teacher, d.school.id, { params: { classId: d.classId, assignmentId: d.assignmentId } }),
    );
    await until(() => work.querySelectorAll('a.ia-item').length === 6);
    await until(() => work.querySelector('.asg-excused'));
    assert.equal(work.querySelectorAll('.asg-excused').length, 1);
    assert.match(text(work), /of 5 handed in/);
  });

  test('the media consent shows its text, records the version the screens share, and sends again only what waited for it (R2-S3-11)', async () => {
    const f = fakeInstitutions(),
      d = await seedDemoSchool(f);
    const dan = DEMO.learners[3] ?? '';
    const was = ASSIGN_DEVICE.upload;
    const tries = new Map<string, number>();
    ASSIGN_DEVICE.upload = (file, u, _id, progress) => {
      const name = (file as File).name;
      tries.set(name, (tries.get(name) ?? 0) + 1);
      if (name === 'big.pdf') return Promise.reject(new Error('too large'));
      progress(file.size);
      assert.ok(f.files.put(u.token, file.size, file.type, f.now()));
      return Promise.resolve();
    };
    try {
      const page = await mountInstScreen('assign.do', await f.context(dan, d.school.id, { params: { assignmentId: d.assignmentId } }));
      await until(() => page.querySelector('#asg-file'));
      const input = page.querySelector<HTMLInputElement>('#asg-file');
      assert.ok(input);
      const files = [new File(['x'], 'big.pdf', { type: 'application/pdf' }), new File(['y'], 'face.png', { type: 'image/png' })];
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      input.dispatchEvent(new Event('change'));
      const card = await until(() => page.querySelector('.asg-media'));
      // the consent text itself is on the card, not only behind the ⓘ
      assert.match(text(card), /kept and shown to your teachers/);
      await until(() => tries.get('big.pdf') === 1);
      await settle();
      assert.equal(tries.get('face.png'), undefined, 'a photo waits for the consent');
      await press(page, 'I agree, send them');
      await until(() => tries.get('face.png') === 1);
      await settle(60);
      assert.equal(tries.get('big.pdf'), 1, 'a file that failed for another reason is not sent again');
      const mine = await f.client(dan).iamGetConsents({ tenantId: d.school.id, learnerId: dan });
      const media = mine.inForce.find(x => x.purpose === 'media');
      assert.equal(media?.textVersion, consentVersion('media'));
    } finally {
      ASSIGN_DEVICE.upload = was;
    }
  });

  test('offline: the hand-in waits on the device and is sent once, with its key, when back online', async () => {
    const dan = DEMO.learners[3] ?? '';
    const online = ASSIGN_DEVICE.online;
    ASSIGN_DEVICE.online = () => false;
    try {
      const page = await mountInstScreen('assign.do', await ctx(dan, { assignmentId: demo.assignmentId }));
      await until(() => page.querySelector('#asg-text'));
      type(page, '#asg-text', 'Done on the train');
      await press(page, 'Hand in');
      await until(() => /waiting for a connection/.test(text(page)));
      const box = new HandInOutbox(localStorage, dan);
      assert.equal(box.list().length, 1);
      ASSIGN_DEVICE.online = () => true;
      window.dispatchEvent(new Event('online'));
      await until(() => box.list().length === 0);
      await until(() => /Handed in/.test(text(page)) && page.querySelector('.asg-submitted'));
      const s = await fake.client(dan).assignGetSubmission({ tenantId: demo.school.id, assignmentId: demo.assignmentId });
      assert.equal(s.status, 'submitted');
      assert.equal(s.text, 'Done on the train');
    } finally {
      ASSIGN_DEVICE.online = online;
    }
  });

  test('kept per account; sent with the same key answers once; a refusal is kept with its code', async () => {
    const eva = DEMO.learners[4] ?? '';
    const store = memStore();
    const box = new HandInOutbox(store, eva);
    const h = {
      tenantId: demo.school.id,
      assignmentId: demo.assignmentId,
      title: 'Fractions',
      clientKey: 'hk_eva_000001',
      deviceAt: new Date(fake.now()).toISOString(),
      text: 'x',
      partIds: [],
    };
    box.put(h);
    box.put(h);
    assert.equal(box.list().length, 1);
    assert.equal(new HandInOutbox(store, DEMO.learners[5] ?? '').list().length, 0);
    const ops = fake.client(eva);
    assert.equal(await box.flush(ops, demo.school.id), 1);
    assert.equal(await box.send(ops, h), 'sent'); // the same key again: answered as the first time
    const bad = { ...h, clientKey: 'hk_eva_000002' };
    box.put(bad);
    assert.equal(await box.send(ops, bad), 'refused'); // another key for work already handed in
    assert.ok(box.list()[0]?.refused);
    assert.equal(await box.flush(ops, demo.school.id), 0);
  });
});
