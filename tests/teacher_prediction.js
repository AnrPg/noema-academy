#!/usr/bin/env node
// Gate of plan LX-PED, teacher predictions (docs/adr/064, learning experience §7.5): before a lesson a teacher of the
// class predicts how many of the class will get an exercise or a subject; afterwards the prediction is compared with the
// class's shared answers (waiting while fewer than 5 learners answered, as the class picture). It stays private to that
// teacher: another teacher, the tenant's owner and the learners never read it; it is never a grade. The event names ids
// only. (The same refusals by the database: tests/rls_isolation.py.)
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
  const { handlePredictionOperations } = await src('features/planning/application/policy/predictions.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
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
  handlePredictionOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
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
    'plan:read',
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
  // before the lesson (1 February): t predicts; nobody else may predict for t's class
  // one question (or a set of up to five) at a time; `one` is the answer's first prediction
  const predictSet = (asker, qs, more = {}, cls = classId) =>
    // the lesson begins on 2 February, or now if that has passed (a prediction is made before its lesson: S1-17)
    call('plan.record_class_prediction', { tenantId, classId: cls, from: new Date(Math.max(now, Date.parse('2027-02-02T00:00:00Z'))).toISOString(), predictions: qs, ...more }, asker);
  const predict = (asker, { lessonRef, ...q }) =>
    predictSet(asker, [{ subject: 'phys-s01', ...q }], lessonRef ? { lessonRef } : {});
  const one = r => (r.ok ? { ...r, value: { ...r.value, data: r.value.data.predictions[0] } } : r);
  const p1 = one(await predict('t', { item: 'q1', predictedBp: 9000, lessonRef: 'lp_week1' }));
  ok(code(p1) === 'ok' && /^pr_/.test(p1.value.data.id) && p1.value.data.lessonRef === 'lp_week1', 't predicts nine in ten get q1');
  // a set of the lesson's questions at once: q2, q3 and the whole subject
  const set = await predictSet(
    't',
    [
      { subject: 'phys-s01', item: 'q2', predictedBp: 7000 },
      { subject: 'phys-s01', item: 'q3', predictedBp: 5000 },
      { subject: 'phys-s01', predictedBp: 6000 },
    ],
    { lessonRef: 'lp_week1' },
  );
  ok(code(set) === 'ok' && set.value.data.predictions.length === 3, 't predicts q2, q3 and the whole subject in one set');
  const [p2, p3, p4] = (set.value?.data.predictions ?? []).map(data => ({ ok: true, value: { data } }));
  ok(
    why(await predictSet('t', [{ subject: 'phys-s01', item: 'q2', predictedBp: 1000 }], { lessonRef: 'lp_week1' })) === 'predicted',
    'a question of the lesson is predicted once (never changed)',
  );
  ok(
    why(await predictSet('t', [{ subject: 'phys-s01', item: 'q9', predictedBp: 1000 }, { subject: 'phys-s01', item: 'q9', predictedBp: 2000 }])) ===
      'predicted',
    'a question twice in one set is refused',
  );
  ok(
    code(await predictSet('t', Array.from({ length: 6 }, (_, i) => ({ subject: 'phys-s01', item: 'x' + i, predictedBp: 1000 })))) !== 'ok',
    'at most five questions in a set',
  );
  const byU = await predict('u', { item: 'q1', predictedBp: 1000 });
  ok(
    ['auth.forbidden', 'state.not_found'].includes(code(byU)),
    'another teacher does not predict for t’s class (they do not even see it): ' + why(byU),
  );
  ok(
    code(await predict('o', { item: 'q1', predictedBp: 1000 })) === 'auth.forbidden',
    'the owner does not predict for a class they do not teach',
  );
  ok(code(await predict('a', { item: 'q1', predictedBp: 1000 })) === 'auth.forbidden', 'a learner does not predict');
  ok(code(await predict('z', { item: 'q1', predictedBp: 1000 })) === 'state.not_found', 'an outsider: not found');
  ok(
    code(await predictSet('t', [{ subject: 'phys-s01', predictedBp: 1 }], {}, 'cl_nosuchclass')) ===
      'state.not_found',
    'an unknown class: not found',
  );
  ok(code(await predict('t', { item: 'q1', predictedBp: 10001 })) !== 'ok', 'basis points from 0 to 10000');
  const ev = (await outbox.pending(5000)).map(r => r.event).filter(e => e.type === 'noema.plan.ClassPredictionRecorded.v1');
  ok(
    ev.length === 4 && ev.every(e => Object.keys(e.data).sort().join() === 'classId,predictionId,tenantId'),
    'ClassPredictionRecorded names ids only, never the prediction',
  );

  const list = (asker, b = {}) => call('plan.list_class_predictions', { tenantId, ...b }, asker);
  const before = (await list('t', { classId })).value?.data;
  ok(
    before?.items.length === 4 && before.items.every(x => x.outcome.status === 'waiting') && !before.calibration,
    'before the lesson: every prediction waits',
  );

  // the lesson: the learners answer and share
  now = D(3, 18);
  const T = D(2);
  // q1: a–f right at last (b wrong first); q2: a–e wrong, f right; q3: only a–c answer (fewer than 5)
  for (const [i, p] of ['a', 'b', 'c', 'd', 'e', 'f'].entries()) {
    const ev = [];
    if (p === 'b') ev.push(answer('phys-s01', 'q1', false, 2, T + 1));
    ev.push(answer('phys-s01', 'q1', true, 0, T + 100 + i));
    ev.push(answer('phys-s01', 'q2', p === 'f', p === 'f' ? 0 : 1, T + 200 + i));
    if (['a', 'b', 'c'].includes(p)) ev.push(answer('phys-s01', 'q3', false, 3, T + 300 + i));
    await send(p, ev);
  }

  // afterwards: compared, privately
  const after = (await list('t', { classId })).value?.data;
  const of = id => after?.items.find(x => x.prediction.id === id)?.outcome;
  const o1 = of(p1.value.data.id);
  ok(
    o1?.status === 'compared' && o1.learners === 6 && o1.actualBp === 10000 && o1.gapBp === -1000 && o1.close === true,
    'q1: all six got it; nine in ten was close (−10 points)',
  );
  ok(o1?.range?.length === 2 && o1.range[0] < o1.range[1], 'with its range (Wilson)');
  const o2 = of(p2.value.data.id);
  ok(
    o2?.status === 'compared' && o2.actualBp === 1667 && o2.gapBp === 7000 - 1667 && o2.close === false,
    'q2: one in six; seven in ten was far off',
  );
  ok(of(p3.value.data.id)?.status === 'waiting', 'q3: fewer than 5 learners answered, so it still waits');
  ok(of(p4.value.data.id)?.status === 'compared', 'the subject as a whole is compared too');
  ok(
    after?.calibration?.compared === 3 && after.calibration.close >= 1 && after.calibration.meanGapBp > 0,
    'calibration over the compared predictions',
  );
  ok(
    after?.items.every(x => x.prediction.tenantId === tenantId && x.prediction.classId === classId),
    'one class',
  );

  // private: nobody but t reads them
  for (const p of ['u', 'o', 'a', 'p']) {
    const r = await list(p, { classId });
    ok(code(r) !== 'ok' || r.value.data.items.length === 0, `${p} reads none of t’s predictions`);
  }
  ok(code(await list('z')) === 'state.not_found', 'an outsider: not found');
  const raw = await store.transact('o', tx => tx.predictions.mine(tenantId, null, 100));
  ok(raw.length === 0, 'the store itself shows the owner none (row-level security)');
  const up = await predict('u', { item: 'q1', predictedBp: 5000 });
  const uOther = await predictSet('u', [{ subject: 'phys-s01', predictedBp: 5000 }], { from: new Date(now).toISOString() }, other);
  ok(code(uOther) === 'ok' && code(up) !== 'ok', 'u predicts for their own class');
  const uList = (await list('u')).value?.data;
  ok(uList?.items.length === 1 && uList.items[0].prediction.classId === other, 'u reads only their own');
  ok((await list('t')).value?.data.items.length === 4, 't still reads their four');
  ok((await list('t', { lessonRef: 'lp_week1' })).value?.data.items.length === 4, 'one lesson’s predictions');
  ok((await list('t', { lessonRef: 'lp_other' })).value?.data.items.length === 0, 'another lesson has none');

  // phase-3 review S1-04, S1-17: a prediction made is not in the audit log (the managers' reading), only a refusal is;
  // a prediction is made before the lesson, never after it dated back to its start
  const log = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 500 }));
  ok(!log.some(e => e.action === 'plan.record_class_prediction' && e.outcome !== 'denied'), 'no prediction made is in the audit log');
  ok(log.some(e => e.action === 'plan.record_class_prediction' && e.outcome === 'denied'), 'a refused one is');
  const late = await call('plan.record_class_prediction', { tenantId, classId, lessonRef: 'lp_late', from: new Date(now - 3_600_000).toISOString(), predictions: [{ subject: 'phys-s01', item: 'q7', predictedBp: 5000 }] }, 't');
  ok(why(late) === 'from_past', 'a prediction dated an hour back is refused (from_past)');
  const race = await Promise.all([0, 1].map(() => predict('t', { item: 'q8', predictedBp: 4000, lessonRef: 'lp_race' })));
  ok(race.filter(r => code(r) === 'ok').length === 1, 'two submits of one question of a lesson at once: one is kept');

  // a prediction is made before its lesson: a start in the past is refused (review S2-14)
  ok(
    why(await predictSet('t', [{ subject: 'phys-s01', item: 'q7', predictedBp: 5000 }], { from: new Date(now - 6 * 60_000).toISOString() })) === 'from_past',
    'a lesson that began more than 5 minutes ago is not predicted any more (from_past)',
  );
  ok(
    code(await predictSet('t', [{ subject: 'phys-s01', item: 'q7', predictedBp: 5000 }], { from: new Date(now - 4 * 60_000).toISOString(), lessonRef: 'lp_now' })) === 'ok',
    'recorded as the lesson starts (4 minutes in): accepted',
  );

  // a subject prediction counts learners, not answers, and a subject named by its prefix is compared (review S2-04, S2-05)
  now = D(4, 9);
  const week2 = await predictSet(
    't',
    [
      { subject: 'phys', predictedBp: 2000 },
      { subject: 'phys-s02', predictedBp: 2000 },
    ],
    { lessonRef: 'lp_week2', from: new Date(D(5)).toISOString() },
  );
  ok(code(week2) === 'ok', 't predicts two in ten will get physics, by the prefix and by the exact subject');
  now = D(6, 9);
  // a answers twenty exercises right; b–f each answer two wrong: 20 of 30 answers right, but 1 learner of 6 gets it
  await send('a', Array.from({ length: 20 }, (_, i) => answer('phys-s02', 'w' + i, true, 0, D(5) + 10 + i)));
  for (const [i, p] of ['b', 'c', 'd', 'e', 'f'].entries())
    await send(p, [answer('phys-s02', 'w0', false, 1, D(5) + 100 + i), answer('phys-s02', 'w1', false, 1, D(5) + 200 + i)]);
  const w2 = (await list('t', { lessonRef: 'lp_week2' })).value?.data.items ?? [];
  const bySubject = sub => w2.find(x => x.prediction.subject === sub)?.outcome;
  const exact = bySubject('phys-s02');
  ok(
    exact?.status === 'compared' && exact.learners === 6 && exact.actualBp === 1667 && exact.close === true,
    'one learner of six gets it (1667), not 80 % of the answers: ' + JSON.stringify(exact),
  );
  ok(exact?.range && exact.range[1] - exact.range[0] > 4000, 'its range is over six learners, so it is wide: ' + JSON.stringify(exact?.range));
  const prefix = bySubject('phys');
  ok(prefix?.status === 'compared' && prefix.learners === 6 && prefix.actualBp === 1667, 'the prefix phys covers phys-s02 and is compared, not left waiting');

  // phase-3 review S2-R2-01: a prediction's window ends (a week after its lesson unless named); answers after it change
  // nothing, and once it has ended the comparison is final
  const o2Before = of(p2.value.data.id);
  ok(after?.items.every(x => x.prediction.to === new Date(D(9, 0)).toISOString()), 'a window is a week unless named: ' + after?.items[0]?.prediction.to);
  now = D(12, 9);
  for (const [i, p] of ['a', 'b', 'c', 'd', 'e'].entries()) await send(p, [answer('phys-s01', 'q2', true, 0, D(10) + i)]);
  const late2 = (await list('t', { lessonRef: 'lp_week1' })).value?.data.items.find(x => x.prediction.id === p2.value.data.id)?.outcome;
  ok(late2?.status === 'compared' && late2.actualBp === o2Before?.actualBp && late2.final === true, 'q2 a week later: the later practice does not move it, and it is final: ' + JSON.stringify(late2));
  ok(why(await predictSet('t', [{ subject: 'phys-s01', item: 'q1', predictedBp: 5000 }], { from: new Date(now + 400 * 86_400_000).toISOString() })) === 'from_far', 'S2-R2-16: a lesson more than a year ahead is refused (from_far)');
  ok(why(await predictSet('t', [{ subject: 'phys-s01', item: 'q1', predictedBp: 5000 }], { from: new Date(now).toISOString(), to: new Date(now + 31 * 86_400_000).toISOString() })) === 'to', 'a window longer than 30 days is refused (to)');
  ok(why(await predictSet('t', [{ subject: 'phys-s01', item: 'q1', predictedBp: 5000 }], { from: new Date(now + 60_000).toISOString(), to: new Date(now).toISOString() })) === 'to', 'a window ending before it starts too');
  const named = one(await predictSet('t', [{ subject: 'phys-s01', item: 'q4', predictedBp: 5000 }], { from: new Date(now).toISOString(), to: new Date(now + 2 * 86_400_000).toISOString() }));
  ok(code(named) === 'ok' && Date.parse(named.value.data.to) === now + 2 * 86_400_000, 'a window may be named (two days)');
  // phase-3 review S2-R2-02: the same lesson taught to t's evening group is predicted for that class too (once per class)
  const evening = (await call('class.create_space', { tenantId, title: 'Physics A evening' }, 't')).value.data.id;
  const ev1 = await predictSet('t', [{ subject: 'phys-s01', item: 'q1', predictedBp: 7000 }], { lessonRef: 'lp_week1', from: new Date(now).toISOString() }, evening);
  ok(code(ev1) === 'ok', 'the same lessonRef for a second class: recorded, not an internal error: ' + why(ev1));
  ok(why(await predictSet('t', [{ subject: 'phys-s01', item: 'q1', predictedBp: 7000 }], { lessonRef: 'lp_week1', from: new Date(now).toISOString() }, evening)) === 'predicted', 'and once for that class');
  // phase-3 review S2-R2-12: a read that reaches the cap leaves the prediction waiting, cut, never compared on part of it
  {
    const { MAX_INSIGHT_EVENTS } = await src('contracts/insight.ts');
    const full = Array.from({ length: MAX_INSIGHT_EVENTS }, (_, i) => ({ ...answer('phys-s01', 'q1', true, 0, D(2) + i), tenantId, classId, personId: 'a', enrolmentId: enrol.a, detail: 'raw', receivedAt: D(2) }));
    const bus2 = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
    const capped = (person, f) => store.transact(person, tx => f(Object.assign(Object.create(Object.getPrototypeOf(tx)), tx, { insight: { ...tx.insight, answers: async () => full } })));
    handlePredictionOperations(bus2, { ...deps, transact: capped });
    const cut = (await bus2.call('plan.list_class_predictions', { tenantId, classId, lessonRef: 'lp_week1' }, who('t'))).value?.data.items ?? [];
    ok(cut.length === 4 && cut.every(x => x.outcome.status === 'waiting' && x.outcome.cut === true), 'S2-R2-12: a window over the cap waits, cut: ' + JSON.stringify(cut[0]?.outcome));
  }

  // the pedagogy policy's switch (pedagogy.enabled, review S2-10): off, predictions are hidden and none is made; on again,
  // every one is there
  const kept2 = (await list('t', { lessonRef: 'lp_week2' })).value?.data.items.length;
  ok(code(await call('org.set_feature', { tenantId, feature: 'pedagogy', enabled: false }, 'o')) === 'ok', 'the owner switches the pedagogy policy off');
  ok(why(await predictSet('t', [{ subject: 'phys-s01', item: 'q9', predictedBp: 5000 }], { lessonRef: 'lp_off' })) === 'switched_off', 'off: no prediction is made (switched_off)');
  ok(why(await list('t', { lessonRef: 'lp_week2' })) === 'switched_off', 'off: nor listed');
  ok(code(await call('org.set_feature', { tenantId, feature: 'pedagogy', enabled: true }, 'o')) === 'ok', 'on again');
  ok((await list('t', { lessonRef: 'lp_week2' })).value?.data.items.length === kept2 && kept2 === 2, 'on again: the predictions are kept');

  console.log(fails ? `❌ teacher_prediction: ${fails} failed, ${passes} passed` : `✅ teacher_prediction: all ${passes} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
