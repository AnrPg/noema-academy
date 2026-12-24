#!/usr/bin/env node
// Gate of plan LX-CLASS part 1 (docs/adr/047): the class picture over the operation bus, in memory. Seven learners share
// their answers with the class (share contracts, docs/adr/018); the picture says what the class knows, where it gets
// stuck, who needs help and which wrong answer to teach again; the misconception map counts the wrong options per
// exercise and, with the pack's tags, per misconception and failure subtype. A cell counted over fewer than 5 learners
// is never shown. Only the class's teachers and the tenant's managers read it; they plan lessons again for the class's
// learners. (The same refusals by the database: tests/rls_isolation.py.)
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

let fails = 0,
  passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else {
    fails++;
    console.log('  ❌ ' + what);
  }
};

(async () => {
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleAuditOperations } = await src('features/compliance/application/audit.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleConsentOperations } = await src('features/identity/application/consent.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleShareOperations } = await src('features/enrolment/application/share.ts');
  const { handleInsightOperations } = await src('features/analytics/application/insight.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');

  const D = (d, h = 10) => Date.UTC(2027, 1, d, h);
  let now = D(1, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleAuditOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleConsentOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  handleClassroomOperations(bus, deps);
  handleShareOperations(bus, deps);
  handleInsightOperations(bus, deps);
  const SC = [
    'org:read',
    'org:write',
    'iam:read',
    'iam:write',
    'audit:read',
    'audit:write',
    'enrol:read',
    'enrol:write',
    'class:read',
    'class:write',
    'learn:read',
    'learn:write',
    'report:read',
    'plan:write',
  ];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));

  // a school: owner o, teachers t (the class's) and u; learners a–g in t's class, x in u's; p is a's guardian
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, role] of [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['p', 'guardian'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await store.transact('o', tx =>
    tx.access.addRelation({ tenantId, subjectId: 'p', relation: 'guardian_of', objectId: 'a', createdBy: 'o', createdAt: now }),
  );
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const classId = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data.id;
  const other = (await call('class.create_space', { tenantId, title: 'Physics B' }, 'u')).value.data.id;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId }, 't')).value.data;
  const invB = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: other }, 'u')).value.data;
  const L = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const enrol = {};
  for (const p of L) enrol[p] = (await call('enrol.accept_invitation', { code: inv.code }, p)).value.data.enrolmentId;
  enrol.x = (await call('enrol.accept_invitation', { code: invB.code }, 'x')).value.data.enrolmentId;
  ok(L.every(p => enrol[p]) && enrol.x, 'seven learners join Physics A, x joins Physics B');

  // every learner but g shares raw answers in physics; x shares with u's class
  const contracts = {};
  const terms = { subjects: ['phys'], types: ['answer.given'], detail: 'raw', from: '2027-02-01T00:00:00Z' };
  for (const p of [...L.slice(0, 6), 'x']) {
    const asker = p === 'x' ? 'u' : 't';
    const sc = (await call('learn.set_share_contract', { tenantId, action: 'propose', enrolmentId: enrol[p], terms }, asker)).value.data;
    await call('iam.record_consent', { tenantId, learnerId: p, purpose: 'learning_data', textVersion: 'learning_data@2027-02-01' }, p);
    ok(code(await call('learn.set_share_contract', { tenantId, action: 'accept', contractId: sc.id }, p)) === 'ok', `${p} accepts`);
    contracts[p] = sc.id;
  }
  let k = 0;
  const answer = (subject, item, ok_, choice, t) => {
    k++;
    return {
      eventId: `ev_${String(k).padStart(4, '0')}`,
      type: 'answer.given',
      subject,
      item,
      day: new Date(t).toISOString().slice(0, 10),
      hlc: `${String(t).padStart(15, '0')}-${String(k).padStart(5, '0')}-dev`,
      data: { ok: ok_, ...(choice !== null ? { choice } : {}) },
    };
  };
  const send = async (p, events) => {
    const r = await call('learn.share_events', { tenantId, contractId: contracts[p], events }, p);
    ok(code(r) === 'ok', `${p} shares ${events.length}`);
  };
  now = D(3, 18);
  const T = D(2);
  // q1: a–f right at last (b was wrong first, picking 2); q2: a–e give option 1, f is right; q3: only a–c answer (wrong, 3);
  // a also gets q4–q6 wrong (who needs help); x, in another class, gets q1 wrong
  for (const [i, p] of ['a', 'b', 'c', 'd', 'e', 'f'].entries()) {
    const ev = [];
    if (p === 'b') ev.push(answer('phys-s01', 'q1', false, 2, T + 1));
    ev.push(answer('phys-s01', 'q1', true, 0, T + 100 + i));
    ev.push(answer('phys-s01', 'q2', p === 'f', p === 'f' ? 0 : 1, T + 200 + i));
    if (['a', 'b', 'c'].includes(p)) ev.push(answer('phys-s01', 'q3', false, 3, T + 300 + i));
    if (p === 'a') for (const q of ['q4', 'q5', 'q6']) ev.push(answer('phys-s02', q, false, 1, T + 400));
    await send(p, ev);
  }
  await send('x', [answer('phys-s01', 'q1', false, 1, T + 500)]);

  // 1 · who reads the picture
  const cls = { tenantId, classId };
  for (const [p, expect, what] of [
    ['a', 'not_allowed', 'a learner of the class'],
    ['p', 'state.not_found', 'a guardian (the class is not theirs to see)'],
    ['u', 'state.not_found', 'another class’s teacher (nor theirs)'],
    ['zz', 'state.not_found', 'someone outside the tenant'],
  ])
    ok(why(await call('report.get_class_insight', cls, p)) === expect, `${what} reads no picture (${expect})`);
  ok(code(await call('report.get_class_insight', { tenantId, classId: 'cl_nothing1' }, 't')) === 'state.not_found', 'no such class');
  const owner = await call('report.get_class_insight', cls, 'o');
  ok(code(owner) === 'ok', 'a manager reads it');

  // 2 · the four questions
  const pic = (await call('report.get_class_insight', cls, 't')).value.data;
  ok(pic.learners === 7 && pic.sharing === 6, `7 learners, 6 share (${pic.learners}, ${pic.sharing})`);
  ok(
    pic.knows.items.length === 1 &&
      pic.knows.items[0].item === 'q1' &&
      pic.knows.items[0].learners === 6 &&
      pic.knows.items[0].right === 10000,
    'what the class knows: q1, all 6 right at last',
  );
  ok(
    pic.stuck.length === 1 &&
      pic.stuck[0].item === 'q2' &&
      pic.stuck[0].right === 1667 &&
      pic.stuck[0].commonWrong?.choice === '1' &&
      pic.stuck[0].commonWrong.learners === 5,
    'where it gets stuck: q2, 5 of 6 give option 1',
  );
  ok(pic.needHelp.length === 1 && pic.needHelp[0].learnerId === 'a' && pic.needHelp[0].n === 6, 'who needs help: a, wrong on 5 of 6 items');
  ok(
    pic.reteach.length === 1 &&
      pic.reteach[0].item === 'q2' &&
      pic.reteach[0].choice === '1' &&
      pic.reteach[0].learners.join() === 'a,b,c,d,e',
    'what to teach again: q2, option 1, for a–e',
  );
  // k-anonymity: q3 (3 learners), q4–q6 (1 learner) and phys-s02 are held back, never named
  const said = JSON.stringify(pic);
  ok(
    !said.includes('"q3"') && !said.includes('"q4"') && !said.includes('phys-s02') && pic.hidden === 5,
    `a cell under 5 learners is never shown (hidden ${pic.hidden})`,
  );
  ok(!said.includes('"x"'), 'nothing of another class’s learner');
  ok(
    pic.knows.subjects.length === 1 && pic.knows.subjects[0].subject === 'phys-s01' && pic.knows.subjects[0].learners === 6,
    'the subject the class works in',
  );
  const later = (await call('report.get_class_insight', { ...cls, from: new Date(T + 150).toISOString() }, 't')).value.data;
  ok(later.knows.items.length === 0 && later.stuck[0]?.item === 'q2', 'from a time on: q1’s answers were before it');
  ok((await call('report.get_class_insight', { ...cls, subject: 'chem' }, 't')).value.data.sharing === 0, 'another subject: nothing');

  // 3 · the misconception map
  const tags = [
    { item: 'q2', choice: '1', misconception: 'heat-is-a-substance', failure: 'near_neighbor_swap' },
    { item: 'q3', choice: '3', misconception: 'heat-is-a-substance' },
    { item: 'q1', choice: '2', misconception: 'temperature-is-heat' },
  ];
  ok(
    why(
      await call('report.get_class_misconception_map', { ...cls, tags: [{ item: 'q2', choice: '1', failure: 'no_such_failure' }] }, 't'),
    ) === 'failure',
    'a failure subtype of the error ontology',
  );
  ok(why(await call('report.get_class_misconception_map', { ...cls, tags }, 'a')) === 'not_allowed', 'a learner reads no map');
  const map = (await call('report.get_class_misconception_map', { ...cls, tags }, 't')).value.data;
  const q2 = map.items.find(i => i.item === 'q2');
  ok(
    q2 &&
      q2.wrong.length === 1 &&
      q2.wrong[0].choice === '1' &&
      q2.wrong[0].learners === 5 &&
      q2.wrong[0].answers === 5 &&
      q2.wrong[0].misconception === 'heat-is-a-substance',
    'q2: option 1, five learners, tagged',
  );
  ok(map.items.find(i => i.item === 'q1')?.wrong.length === 0, 'q1: one learner once picked 2: held back');
  ok(
    map.misconceptions.length === 1 &&
      map.misconceptions[0].misconception === 'heat-is-a-substance' &&
      map.misconceptions[0].learners === 5 &&
      map.misconceptions[0].answers === 8,
    'a misconception across exercises: 5 learners, 8 wrong answers',
  );
  ok(!JSON.stringify(map).includes('temperature-is-heat'), 'a misconception of one learner is never shown');
  ok(
    map.failures.length === 1 && map.failures[0].failure === 'near_neighbor_swap' && map.failures[0].learners === 5,
    'and per failure subtype',
  );
  ok(map.hidden >= 3, `cells held back (${map.hidden})`);
  // a voided exercise counts for nothing in the map either (R2-S2-08): q2 voided by the content-quality analysis
  store.db.t.itemStats.push({ tenantId, classId: cls.classId, subject: 'phys-s01', item: 'q2', n: 6, p: 0, d: 0, medianMs: null, helped: 0, options: [], flags: [], voided: true, computedAt: now });
  const mapV = (await call('report.get_class_misconception_map', { ...cls, tags }, 't')).value.data;
  ok(!mapV.items.some(i => i.item === 'q2') && mapV.misconceptions.every(m => m.answers < 8), 'q2 voided: left out of the map, and of the misconceptions it fed');
  store.db.t.itemStats.pop();

  // 4 · planning a lesson to teach again
  const plan = {
    ...cls,
    title: 'Heat is not a substance',
    subject: 'phys-s01',
    item: 'q2',
    choice: '1',
    learners: pic.reteach[0].learners,
    plannedFor: '2027-02-08T09:00:00Z',
  };
  ok(why(await call('plan.add_reteach', plan, 'a')) === 'not_allowed', 'a learner plans nothing');
  ok(code(await call('plan.add_reteach', plan, 'u')) === 'state.not_found', 'nor another class’s teacher');
  ok(why(await call('plan.add_reteach', { ...plan, learners: ['a', 'x'] }, 't')) === 'learners', 'only for the class’s learners');
  ok(why(await call('plan.add_reteach', { ...cls, title: 'Something' }, 't')) === 'target', 'a plan names what it teaches again');
  ok(why(await call('plan.add_reteach', { ...cls, title: 'X', choice: '1' }, 't')) === 'choice_item', 'a wrong answer is an exercise’s');
  ok(
    why(await call('plan.add_reteach', { ...cls, title: 'X', failure: 'no_such_failure' }, 't')) === 'failure',
    'a failure subtype of the ontology',
  );
  const made = await call('plan.add_reteach', plan, 't');
  ok(
    code(made) === 'ok' &&
      made.value.data.madeBy === 't' &&
      made.value.data.learners.length === 5 &&
      made.value.receipt.events.length === 1,
    'the class’s teacher plans it (ReteachAdded)',
  );
  ok(
    code(await call('plan.add_reteach', { ...cls, title: 'The whole class', misconception: 'heat-is-a-substance' }, 'o')) === 'ok',
    'a manager plans one for the whole class',
  );
  const after = (await call('report.get_class_insight', cls, 't')).value.data;
  ok(
    after.planned.length === 2 &&
      after.planned[0].title === 'The whole class' &&
      after.planned[1].plannedFor === '2027-02-08T09:00:00.000Z',
    'the picture lists the lessons planned, newest first',
  );
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 500 }));
  ok(
    audit.some(r => r.action === 'plan.add_reteach' && r.outcome === 'ok' && r.reasons.join() === '5'),
    'the plan is audited by how many it is for, without names',
  );
  ok(
    audit.some(r => r.action === 'report.get_class_insight' && r.outcome === 'denied'),
    'a refused reading is audited',
  );

  console.log(`class_insight: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
