#!/usr/bin/env node
// Gate of plan LX-QUAL (feature Ξ27, docs/adr/048): content quality from mistakes, over the operation bus, in memory.
// Twenty learners of a class share their answers (share contracts, learn.share_events); the worker works out each
// exercise's statistics. A wrong option the strongest learners choose is flagged (chosen_by_best), told once as
// DistractorFlagged (ids only), and its exercise's answers stop counting: every other exercise is analysed again as if it
// had never been answered (the evidence worked out again). Unused options, negative discrimination, a fast leak and
// help-first are flagged too. A class's teachers read their class, the managers the whole tenant; a learner or another
// class's teacher reads nothing; no learner is named and fewer than five learners are never shown. An erasure has the
// statistics worked out again without the person. (The same refusals by the database: tests/rls_isolation.py.)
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
  const { handleQualityOperations, refreshItemStats } = await src('features/content/application/quality.ts');
  const { analyse } = await src('features/content/domain/distractor_stats.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryItemStatsWork, memoryTenancy } = await src('adapters/memory/tenancy.ts');

  const D = (d, h = 9) => Date.UTC(2026, 11, d, h);
  let now = D(23);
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
  handleQualityOperations(bus, deps);
  const work = memoryItemStatsWork(store);
  const refresh = () => refreshItemStats({ work, now: clock, newId });
  const SC = [
    'org:read',
    'org:write',
    'audit:read',
    'audit:write',
    'iam:read',
    'iam:write',
    'enrol:read',
    'enrol:write',
    'class:read',
    'class:write',
    'learn:*',
    'library:read',
  ];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const flagged = async () => (await outbox.pending(5000)).map(r => r.event).filter(e => e.type === 'noema.library.DistractorFlagged.v1');

  // a school: owner o, teachers t (the class's) and u; learners p00 (weakest) … p19 (strongest) in t's class
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'School', country: 'GR' }, 'o')).value.data.id;
  for (const [p, role] of [
    ['t', 'teacher'],
    ['u', 'teacher'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const classId = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data.id;
  const other = (await call('class.create_space', { tenantId, title: 'Physics B' }, 'u')).value.data.id;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId, maxUses: 50 }, 't')).value.data;
  const L = i => `p${String(i).padStart(2, '0')}`;
  const terms = { subjects: ['phys'], types: ['answer.given'], detail: 'raw', from: '2026-12-23T00:00:00Z', days: 30 };
  const contracts = {};
  for (let i = 0; i < 20; i++) {
    const p = L(i);
    const en = (await call('enrol.accept_invitation', { code: inv.code }, p)).value.data.enrolmentId;
    const sc = (await call('learn.set_share_contract', { tenantId, action: 'propose', enrolmentId: en, terms }, 't')).value.data;
    await call('iam.record_consent', { tenantId, learnerId: p, purpose: 'learning_data', textVersion: 'learning_data@2026-12-23' }, p);
    await call('learn.set_share_contract', { tenantId, action: 'accept', contractId: sc.id }, p);
    contracts[p] = sc.id;
  }
  ok(Object.keys(contracts).length === 20, '20 learners join the class and share their answers in phys');

  // the learners' answers: q1…q8 tell the stronger from the weaker; in qbad the strongest choose option 2, keyed wrong;
  // qeasy everyone gets right in 2 s; qhelp most answer after a hint; qfew only 4 learners answered
  const hlc = (t, k) => `${String(t).padStart(15, '0')}-${String(k).padStart(5, '0')}-dev1`;
  let k = 0;
  const sent = [];
  const answer = (p, item, ok, choice, extra = {}) => {
    const t = D(23, 10) + ++k * 1000;
    return {
      eventId: `ev_${p}_${item}_${k}`,
      type: 'answer.given',
      subject: 'phys',
      item,
      day: '2026-12-23',
      hlc: hlc(t, k),
      data: { ok, ...(choice !== null ? { choice } : {}), ms: 9000, ...extra },
    };
  };
  for (let i = 0; i < 20; i++) {
    const p = L(i);
    const evs = [];
    for (let j = 1; j <= 8; j++) {
      const right = i >= j * 2;
      evs.push(answer(p, `q${j}`, right, right ? 0 : 1 + (i % 2)));
    }
    const strong = i >= 12;
    evs.push(answer(p, 'qbad', !strong, strong ? 2 : i % 3 ? 1 : 3));
    evs.push(answer(p, 'qeasy', true, 0, { ms: 2000 }));
    evs.push(answer(p, 'qhelp', i % 2 === 0, null, { hints: i < 15 ? 1 : 0 }));
    if (i < 4) evs.push(answer(p, 'qfew', true, 0));
    // a second try later never counts
    evs.push(answer(p, 'q1', true, 0));
    const r = await call('learn.share_events', { tenantId, contractId: contracts[p], events: evs }, p);
    if (code(r) !== 'ok') console.log(r);
    sent.push(...evs.map(e => ({ person: p, ...e })));
  }
  ok(sent.length > 0, `the learners share ${sent.length} answers`);

  // 1 · nothing before the worker; then it works out the class and the whole tenant
  const get = (asker, input) => call('library.get_distractor_stats', { tenantId, ...input }, asker);
  const empty = await get('t', { classId, subject: 'phys' });
  ok(code(empty) === 'ok' && empty.value.data.items.length === 0, 'before the worker: no statistics yet');
  now = D(23, 11);
  const pass = await refresh();
  ok(pass.scopes === 2, `the worker works out the class and the whole tenant (${pass.scopes})`);
  ok((await refresh()).scopes === 0, 'and nothing again until new answers come');

  // 2 · the teacher reads the class's statistics
  const r = await get('t', { classId, subject: 'phys' });
  ok(code(r) === 'ok', 'the class’s teacher reads them');
  const data = r.value.data;
  const items = Object.fromEntries(data.items.map(i => [i.item, i]));
  ok(
    data.learners === 20 && data.hidden === 1 && !items.qfew,
    `20 learners; qfew (4 learners) is not shown but counted as hidden (${data.hidden})`,
  );
  ok(JSON.stringify(data).match(/p\d\d/) === null, 'no learner is named anywhere in the answer');
  const bad = items.qbad;
  ok(bad && bad.flags.includes('chosen_by_best') && bad.voided, 'the option the strongest choose is flagged and its exercise voided');
  const two = bad.options.find(o => o.option === '2');
  ok(
    two && !two.key && two.flags.includes('chosen_by_best') && two.upper > two.lower,
    `option 2: not the key, chosen by the stronger group (${two && two.upper} vs ${two && two.lower})`,
  );
  ok(bad.flags.includes('negative_discrimination') && bad.d < 0, `and the weaker get it right more often (D ${bad.d})`);
  ok(data.rounds === 2, `the evidence is worked out again once it is voided (${data.rounds} rounds)`);
  // the evidence worked out again: every other exercise reads as if qbad had never been answered
  const without = analyse(
    sent
      .filter(e => e.item !== 'qbad')
      .map(e => ({
        person: e.person,
        item: e.item,
        hlc: e.hlc,
        ok: e.data.ok,
        choice: e.data.choice === undefined ? null : String(e.data.choice),
        ms: e.data.ms ?? null,
        hints: e.data.hints ?? 0,
      })),
  );
  const same = without.items.every(
    w => JSON.stringify({ ...items[w.item], medianMs: items[w.item].medianMs ?? null }) === JSON.stringify(w),
  );
  ok(same, 'every other exercise’s statistics equal those worked out without qbad at all');
  ok(
    ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8'].every(q => items[q].flags.length === 0 && items[q].d > 0 && !items[q].voided),
    'q1…q8: no flags, they tell the stronger from the weaker',
  );
  ok(items.q1.n === 20 && items.q1.p === 9000, `only the first answer counts (q1: ${items.q1.p / 100} % right, not 100 %)`);
  ok(items.qeasy.flags.join() === 'leak_suspect' && items.qeasy.medianMs === 2000, 'everyone right in 2 s: a leak to check');
  ok(items.qhelp.flags.join() === 'help_first' && items.qhelp.helped === 7500, 'most after a hint: taught too late (Q0)');
  const flaggedOnly = (await get('t', { classId, subject: 'phys', flaggedOnly: true })).value.data.items
    .map(i => i.item)
    .sort()
    .join();
  ok(flaggedOnly === 'qbad,qeasy,qhelp', `flaggedOnly lists the flagged ones (${flaggedOnly})`);
  ok((await get('t', { classId, subject: 'phys', item: 'q3' })).value.data.items.length === 1, 'one exercise by its id');

  // 3 · DistractorFlagged: once per flag and scope, ids only
  const told = await flagged();
  const classTold = told.filter(e => e.data.classId === classId);
  ok(
    classTold.some(e => e.data.item === 'qbad' && e.data.option === '2' && e.data.flag === 'chosen_by_best' && e.data.voided === true),
    'qbad option 2 is told as DistractorFlagged',
  );
  ok(
    told.every(e => Object.keys(e.data).every(x => ['tenantId', 'classId', 'subject', 'item', 'option', 'flag', 'voided'].includes(x))),
    'ids only',
  );
  ok(classTold.length > 0 && told.length === 2 * classTold.length, `the class and the whole tenant tell theirs (${classTold.length} each)`);
  // a new answer: worked out again, nothing told twice
  now = D(23, 12);
  await call('learn.share_events', { tenantId, contractId: contracts.p05, events: [answer('p05', 'q9', true, 0)] }, 'p05');
  ok((await refresh()).scopes === 2 && (await flagged()).length === told.length, 'a new answer: worked out again, no flag told twice');

  // 4 · who reads
  ok(why(await get('p19', { classId, subject: 'phys' })) === 'not_allowed', 'a learner reads nothing');
  ok(
    code(await get('u', { classId, subject: 'phys' })) === 'state.not_found',
    'nor another class’s teacher (the class is not theirs to see)',
  );
  ok(why(await get('t', { subject: 'phys' })) === 'not_allowed', 'a teacher does not read the whole tenant');
  ok(code(await get('x', { classId, subject: 'phys' })) === 'state.not_found', 'someone outside learns nothing');
  ok(code(await get('t', { classId: 'cl_nosuch01', subject: 'phys' })) === 'state.not_found', 'no such class');
  const all = await get('o', { subject: 'phys' });
  ok(
    code(all) === 'ok' && all.value.data.learners === 20 && all.value.data.items.some(i => i.item === 'qbad' && i.voided),
    'a manager reads the whole tenant',
  );
  ok(code(await get('o', { classId, subject: 'phys' })) === 'ok', 'and the class');
  const subjects = await get('t', { classId });
  ok(
    code(subjects) === 'ok' && subjects.value.data.subjects.map(s => s.subject).join() === 'phys',
    'without a subject: the subjects analysed',
  );
  ok((await get('u', { classId: other })).value.data.subjects.length === 0, 'another class has none');
  const denied = await store.transact('o', tx => tx.audit.search(tenantId, {}));
  ok(
    denied.some(e => e.action === 'library.get_distractor_stats' && e.outcome === 'denied'),
    'a refusal is audited',
  );

  // 5 · an erasure: the statistics are worked out again without the person's answers
  now = D(23, 13);
  await store.transact('o', tx =>
    tx.retention.requestErasure({
      id: 'er_p1900001',
      tenantId,
      subjectId: 'p19',
      requestedBy: 'o',
      status: 'requested',
      createdAt: now,
      finishedAt: null,
    }),
  );
  const step = await store.transact('o', tx => tx.retention.eraseStep('er_p1900001', 'enrolment', now));
  ok(
    step && step.anonymised.item_stats_recounted === 2,
    `the erasure marks the tenant’s statistics (${JSON.stringify(step && step.anonymised)})`,
  );
  ok((await refresh()).scopes === 2, 'the worker works them out again');
  ok((await get('t', { classId, subject: 'phys' })).value.data.learners === 19, 'without the person: 19 learners');

  // 6 · an exercise voided by an earlier pass stays voided: the worker hands the analysis what it voided (S2-27)
  {
    const ref = { tenantId, classId, subject: 'phys' };
    const plain = Array.from({ length: 6 }, (_, i) => ({ person: `v${i}`, item: 'qz', hlc: `00000000000000${i}-00000-d`, ok: i % 2 === 0, choice: String(i % 2), ms: 5000, hints: 0 }));
    let saved = null;
    await refreshItemStats({
      now: () => now,
      newId: () => 'ev_spy',
      work: {
        due: async () => [ref],
        answers: async () => ({ answers: plain, through: 1 }),
        current: async () => [{ item: 'qz', n: 6, p: 5000, d: 0, medianMs: null, helped: 0, options: [], flags: [], voided: true }],
        save: async (_s, items) => {
          saved = items;
        },
      },
    });
    ok(saved && saved.find(i => i.item === 'qz')?.voided === true, 'voided before, voided still, though its answers now raise no flag');
  }

  // 7 · the devices say how many options an exercise offered: an option nobody chose is told (S2-27)
  {
    const ref = { tenantId, classId, subject: 'phys' };
    const four = Array.from({ length: 25 }, (_, i) => ({ person: `w${i}`, item: 'q4', hlc: `0000000000000${String(i).padStart(2, '0')}-00000-d`, ok: i % 2 === 0, choice: i % 2 === 0 ? '0' : i === 1 ? '2' : '1', ms: 5000, hints: 0, options: 4 }));
    let saved = null;
    await refreshItemStats({
      now: () => now,
      newId: () => 'ev_spy',
      work: { due: async () => [ref], answers: async () => ({ answers: four, through: 1 }), current: async () => [], save: async (_s, items) => { saved = items; } },
    });
    const three = saved?.[0]?.options.find(o => o.option === '3');
    ok(three && three.n === 0 && three.flags.includes('unused'), 'option 3, offered but never chosen, is flagged unused');
  }

  // 8 · an erasure's recount judges a voided exercise afresh: the analysis kept hands back nothing voided (R2-S2-17)
  {
    const ref = { tenantId, classId, subject: 'phys' };
    ok((await work.current(ref)).some(i => i.voided), 'qbad is voided in the analysis kept');
    store.db.t.itemStatsScopes = store.db.t.itemStatsScopes.map(x => (x.classId === classId && x.subject === 'phys' ? { ...x, through: -1 } : x));
    ok((await work.current(ref)).every(i => !i.voided), 'marked to be worked out again: nothing is handed back voided');
    await refresh();
    ok((await work.current(ref)).find(i => i.item === 'qbad')?.voided === true, 'the evidence still there voids qbad again');
  }

  console.log(`distractor_stats: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
