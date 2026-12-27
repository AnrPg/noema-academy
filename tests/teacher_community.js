#!/usr/bin/env node
// Gate of plan TD1-SIM, code Τ5 (docs/adr/100): the teacher's progress and community over the operation bus, in memory.
// Progress is derived records: each says the engine version that computed it, when, and the runs, plans and study
// entries it came from; a new engine version recomputes them and keeps the older ones as history; a scenario and a seed
// count once; the spaced review falls 1, 3, 7, 16 and 35 days after learning. A badge (an unsigned Open Badges 3.0
// credential) is issued once its criteria are met. A peer observation is read only by the teacher observed and the
// observer; a manager reads no progress, no badge and no observation. Practice groups show who is in them and nothing of
// anyone's training. Events carry ids only. (The same refusals by the database: tests/rls_isolation.py.)
'use strict';
const fs = require('fs');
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
  const { handleTrainingOperations } = await src('features/teacher-dev/application/training.ts');
  const { handleProgressOperations } = await src('features/teacher-dev/application/progress.ts');
  const { handleObservationOperations } = await src('features/teacher-dev/application/observation.ts');
  const { handlePracticeGroupOperations } = await src('features/teacher-dev/application/groups.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handlePedagogyOperations, catalogReader } = await src('features/pedagogy/application/catalog.ts');
  const { teachingEngines } = await src('engines/teaching/index.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryPedagogyCatalog, memoryPedagogyTx } = await src('adapters/memory/pedagogy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { RUBRIC } = await src('features/teacher-dev/domain/observation.ts');

  const DAY = 86_400_000;
  const T0 = Date.UTC(2027, 2, 1, 15);
  let now = T0;
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const pedagogy = memoryPedagogyTx(memoryPedagogyCatalog(), outbox);
  const reader = catalogReader();
  const busOf = engine => {
    const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
    handleTenancyOperations(bus, deps);
    handleFeatureSwitchOperations(bus, deps);
    handleClassroomOperations(bus, deps);
    handlePedagogyOperations(bus, { transact: pedagogy, now: clock, newId }, reader);
    const more = { catalog: pedagogy, reader, ...(engine ? { progressEngine: engine } : {}) };
    handleTrainingOperations(bus, { ...deps, engines: teachingEngines(), ...more });
    handleProgressOperations(bus, { ...deps, ...more });
    handleObservationOperations(bus, deps);
    handlePracticeGroupOperations(bus, deps);
    return bus;
  };
  let bus = busOf();
  const who = id => ({ principal: { id, kind: 'learner', scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));

  // the catalogue, as the platform operator imports it
  const dir = path.join(ROOT, 'library/pedagogy');
  const latest = fs
    .readdirSync(dir)
    .filter(f => /^\d+\.\d+\.\d+\.json$/.test(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .pop();
  const release = JSON.parse(fs.readFileSync(path.join(dir, latest), 'utf8'));
  ok(
    code(await bus.call('pedagogy.import_release', { release }, { principal: { id: 'svc', kind: 'service', scopes: ['*'] } })) === 'ok',
    'the catalogue is imported',
  );

  // a school: owner o (a manager), admin a (a manager), teachers t, u, v; learner l
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, role] of [
    ['a', 'admin'],
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['v', 'teacher'],
    ['l', 'learner'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  await store.transact('u', tx => tx.tenancy.setDisplayName(tenantId, 'Ursula', now));

  // 1 · progress: learned, practised (one count per scenario and seed), reviewed on schedule
  const learned = await call('tdev.record_study', { tenantId, unit: 'wait-time', kind: 'learned' }, 't');
  ok(code(learned) === 'ok' && learned.value.data.unit.learnedAt === new Date(T0).toISOString(), 'a unit of the catalogue is learned');
  ok(
    why(await call('tdev.record_study', { tenantId, unit: 'no-such-term', kind: 'learned' }, 't')) === 'state.not_found',
    'only a unit of the catalogue',
  );
  ok(
    why(await call('tdev.record_study', { tenantId, unit: 'pair-work', kind: 'reviewed' }, 't')) === 'not_learned',
    'a unit is reviewed once learned',
  );
  const steps = learned.value.data.unit.steps;
  ok(steps.length === 5 && steps.map(s => s.day).join() === '1,3,7,16,35', 'five review steps: 1, 3, 7, 16, 35 days');
  ok(
    steps[0].dueAt === new Date(Date.UTC(2027, 2, 2)).toISOString() && steps.slice(1).every(s => s.dueAt === undefined),
    'the first due the next day',
  );

  const play = async (seed, asker = 't') => {
    const start = await call('tdev.start_simulation', { tenantId, scenarioId: 'wait-time', seed }, asker);
    let sim = start.value.data;
    while (!sim.view.finished && sim.view.options.length)
      sim = (await call('tdev.act', { tenantId, simulationId: sim.id, choice: sim.view.options[0].id }, asker)).value.data;
    return call('tdev.complete_episode', { tenantId, simulationId: sim.id }, asker);
  };
  await play(7);
  await play(7);
  const third = await play(8);
  ok(code(third) === 'ok', 'three runs of wait-time, two with seed 7');
  let p = (await call('tdev.get_progress', { tenantId }, 't')).value.data;
  let unit = p.units.find(x => x.unit === 'wait-time');
  ok(unit.practised === 2 && unit.sources.runs.length === 2, `one count per scenario and seed (${unit.practised})`);
  ok(p.overall.completed === 2 && p.overall.scenarios[0].runs === 3, 'the overall record: two counted, three runs');
  ok(
    unit.engine === 'tdev-progress@1' && unit.recordId.startsWith('tpr_') && unit.sources.studies.length === 1,
    'a record names its engine and sources',
  );
  ok(p.badges.length === 0 && !unit.badgeId, 'no badge before a review');
  ok(
    p.units.some(x => x.unit === 'open-questions' && x.practised === 2 && !x.learnedAt),
    'every term of the scenario is practised',
  );
  const reh = (await call('tdev.get_rehearsal', { tenantId }, 't')).value.data.progress;
  ok(reh.completed === 2 && reh.scenarios[0].runs === 3 && reh.rehearsals === 0, 'tdev.get_rehearsal reads the same progress');

  // the review schedule, deterministic from the dates
  now = T0 + 3 * 3_600_000; // the same day: not due yet
  const early = await call('tdev.record_study', { tenantId, unit: 'wait-time', kind: 'reviewed' }, 't');
  ok(early.value.data.unit.reviewed === 0 && !early.value.data.badge, 'a review before its day does no step');
  now = Date.UTC(2027, 2, 2, 8);
  p = (await call('tdev.get_progress', { tenantId }, 't')).value.data;
  ok(p.due.some(x => x.unit === 'wait-time') && p.units.find(x => x.unit === 'wait-time').due === true, 'due on day 1');
  const review = await call('tdev.record_study', { tenantId, unit: 'wait-time', kind: 'reviewed' }, 't');
  ok(review.value.data.unit.reviewed === 1, 'the day-1 review is done');
  ok(review.value.data.unit.nextReviewAt === new Date(Date.UTC(2027, 2, 4)).toISOString(), 'the next on day 3');
  const badge = review.value.data.badge;
  ok(
    badge && badge.unit === 'wait-time' && badge.credential.type.includes('OpenBadgeCredential'),
    'its badge: an Open Badges 3.0 credential',
  );
  ok(!('proof' in badge.credential) && badge.credential.issuer.id === `urn:noema:tenant:${tenantId}`, 'unsigned, issued by the tenant');
  ok(badge.credential.credentialSubject.id === 'urn:noema:person:t', 'to the person');
  const names = badge.credential.credentialSubject.achievement['noema:texts'].name;
  ok(
    ['en', 'el', 'ru', 'de', 'fr'].every(l => typeof names[l] === 'string' && names[l]),
    'its name in five languages',
  );
  const again = await call('tdev.record_study', { tenantId, unit: 'wait-time', kind: 'reviewed' }, 't');
  ok(!again.value.data.badge && (await call('tdev.get_progress', { tenantId }, 't')).value.data.badges.length === 1, 'a badge once');
  for (const [d, at] of [
    [4, Date.UTC(2027, 2, 4, 9)],
    [8, Date.UTC(2027, 2, 8, 9)],
    [17, Date.UTC(2027, 2, 17, 9)],
    [36, Date.UTC(2027, 3, 5, 9)],
  ]) {
    now = at;
    const r = await call('tdev.record_study', { tenantId, unit: 'wait-time', kind: 'reviewed' }, 't');
    ok(r.ok, `review on day ${d}`);
  }
  unit = (await call('tdev.get_progress', { tenantId, unit: 'wait-time' }, 't')).value.data;
  const u5 = unit.units[0];
  ok(u5.reviewed === 5 && !u5.nextReviewAt, 'all five steps done, on 1, 3, 7, 16, 35');
  ok(
    u5.steps.map(s => s.dueAt.slice(0, 10)).join() === '2027-03-02,2027-03-04,2027-03-08,2027-03-17,2027-04-05',
    `the due days ${u5.steps.map(s => s.dueAt.slice(0, 10)).join()}`,
  );
  const history = unit.history;
  ok(
    history.length >= 5 && history.every(h => h.engine === 'tdev-progress@1'),
    `the unit’s records keep their history (${history.length})`,
  );

  // 2 · a new engine version recomputes every record, and keeps the older ones
  bus = busOf('tdev-progress@2');
  now += 1000;
  const v2 = (await call('tdev.get_progress', { tenantId, unit: 'wait-time' }, 't')).value.data;
  ok(
    v2.engine === 'tdev-progress@2' && v2.units[0].engine === 'tdev-progress@2' && v2.overall.engine === 'tdev-progress@2',
    'recomputed by the new engine',
  );
  ok(v2.history.length === history.length + 1 && v2.history[1].engine === 'tdev-progress@1', 'the older record stays as history');
  ok(v2.units[0].reviewed === 5 && v2.units[0].practised === 2, 'the same sources, the same state');
  const v2b = (await call('tdev.get_progress', { tenantId, unit: 'wait-time' }, 't')).value.data;
  ok(v2b.history.length === v2.history.length && v2b.refreshedAt === v2.refreshedAt, 'nothing new: nothing recomputed');
  bus = busOf();

  // 3 · nobody else reads a teacher's progress, badges or observations — a manager neither, not even counts
  for (const [p2, what] of [
    ['u', 'another teacher'],
    ['o', 'the owner'],
    ['a', 'an admin'],
  ]) {
    const r = (await call('tdev.get_progress', { tenantId }, p2)).value.data;
    ok(r.units.length === 0 && r.badges.length === 0 && r.overall.completed === 0, `${what} reads only their own (empty) progress`);
  }
  ok(why(await call('tdev.get_progress', { tenantId }, 'l')) === 'not_allowed', 'a learner does not train');

  // 4 · peer observation: only the pair reads it
  ok(why(await call('tdev.request_observation', { tenantId, observerId: 't', kind: 'peer' }, 't')) === 'self', 'never of oneself');
  ok(
    why(await call('tdev.request_observation', { tenantId, observerId: 'l', kind: 'peer' }, 't')) === 'state.not_found',
    'a colleague of the teaching staff observes',
  );
  ok(
    why(await call('tdev.request_observation', { tenantId, observerId: 'u', kind: 'peer', focus: ['nope'] }, 't')) === 'focus',
    'the focus names the rubric’s criteria',
  );
  const req = await call('tdev.request_observation', { tenantId, observerId: 'u', kind: 'mentor', focus: ['feedback', 'climate'] }, 't');
  ok(code(req) === 'ok' && req.value.data.status === 'requested' && req.value.data.observerName === 'Ursula', 'a mentor is asked');
  const obsId = req.value.data.id;
  const told = await store.transact('u', tx => tx.notify.mine(null, 10, true));
  ok(
    told.some(x => x.kind === 'tdev.observation' && x.params.observationId === obsId),
    'the observer is told',
  );
  const { notificationLink } = await src('features/communication/domain/links.ts');
  ok(
    notificationLink('tdev.observation', { observationId: obsId }) === `#/inst/teaching/training/observe/${obsId}`,
    'the notice opens the observation itself',
  );
  const listU = (await call('tdev.list_observations', { tenantId }, 'u')).value.data;
  ok(
    listU.askedOfMe.length === 1 && listU.askedOfMe[0].role === 'observer' && listU.asked.length === 0,
    'the observer finds it asked of them',
  );
  ok(listU.rubric.criteria.length === RUBRIC.criteria.length && listU.rubric.levels.length === 4, 'with the common rubric: four levels');
  ok(
    why(await call('tdev.submit_observation', { tenantId, observationId: obsId, decline: true }, 't')) === 'not_observer',
    'the observed does not answer',
  );
  ok(
    why(await call('tdev.submit_observation', { tenantId, observationId: obsId, decline: true }, 'v')) === 'state.not_found',
    'nobody else sees it',
  );
  ok(
    why(
      await call(
        'tdev.submit_observation',
        { tenantId, observationId: obsId, notes: [{ criterion: 'feedback', level: 3, evidence: 'Clear next steps.' }] },
        'u',
      ),
    ) === 'notes',
    'one note per criterion of the focus',
  );
  const sub = await call(
    'tdev.submit_observation',
    {
      tenantId,
      observationId: obsId,
      notes: [
        { criterion: 'climate', level: 4, evidence: 'Learners shared their errors.' },
        { criterion: 'feedback', level: 3, evidence: 'Each pair heard what to fix next.' },
      ],
      comment: 'Thank you.',
      locale: 'el',
    },
    'u',
  );
  ok(code(sub) === 'ok' && sub.value.data.status === 'submitted', 'the observer answers');
  ok(
    sub.value.data.notes[0].criterion === 'feedback' && sub.value.data.notes[0].descriptor && sub.value.data.notes[0].levelName,
    'per criterion a level with its descriptor',
  );
  ok(!('score' in sub.value.data) && !('total' in sub.value.data), 'no overall score');
  ok(why(await call('tdev.submit_observation', { tenantId, observationId: obsId, decline: true }, 'u')) === 'answered', 'once');
  const listT = (await call('tdev.list_observations', { tenantId }, 't')).value.data;
  ok(listT.asked.length === 1 && listT.asked[0].notes.length === 2 && listT.asked[0].comment === 'Thank you.', 'the observed reads it');
  for (const p2 of ['v', 'o', 'a']) {
    const r = (await call('tdev.list_observations', { tenantId }, p2)).value.data;
    ok(r.asked.length === 0 && r.askedOfMe.length === 0, `${p2} reads no observation of theirs`);
  }
  ok((await store.transact('o', tx => tx.tdevCommunity.observation(obsId))) === null, 'not even the owner, in the store');
  const declined = await call('tdev.request_observation', { tenantId, observerId: 'v', kind: 'peer' }, 't');
  ok(
    code(await call('tdev.submit_observation', { tenantId, observationId: declined.value.data.id, decline: true }, 'v')) === 'ok',
    'an observer may decline',
  );
  // a lesson is named by its class (one the teacher teaches) and when it starts; the class's title is copied for the observer
  const cls = (await call('class.create_space', { tenantId, title: 'Physics 2B' }, 't')).value?.data.id;
  const otherCls = (await call('class.create_space', { tenantId, title: 'Chemistry' }, 'v')).value?.data.id;
  const lessonAt = new Date(T0 + 2 * DAY).toISOString();
  ok(
    why(await call('tdev.request_observation', { tenantId, observerId: 'v', kind: 'peer', classId: cls }, 't')) === 'lesson',
    'a lesson names its class and its start',
  );
  const notMine = await call('tdev.request_observation', { tenantId, observerId: 'v', kind: 'peer', classId: otherCls, lessonAt }, 't');
  ok(why(notMine) === 'not_your_lesson', `a lesson of a class one teaches (${why(notMine)}, ${otherCls})`);
  ok(
    why(
      await call(
        'tdev.request_observation',
        { tenantId, observerId: 'v', kind: 'peer', classId: cls, lessonAt: new Date(T0 + 500 * DAY).toISOString() },
        't',
      ),
    ) === 'lesson_time',
    'a lesson within 400 days',
  );
  const inLesson = await call(
    'tdev.request_observation',
    { tenantId, observerId: 'v', kind: 'peer', classId: cls, lessonAt, focus: ['climate'] },
    't',
  );
  ok(
    code(inLesson) === 'ok' && inLesson.value.data.lessonAt === lessonAt && inLesson.value.data.classTitle === 'Physics 2B',
    'a lesson of the class, its title copied',
  );
  const seenByU = (await call('tdev.list_observations', { tenantId }, 'v')).value.data.askedOfMe.find(o => o.id === inLesson.value.data.id);
  ok(seenByU?.classTitle === 'Physics 2B' && seenByU.lessonAt === lessonAt, 'the observer reads which lesson and when');
  ok(
    code(await call('tdev.submit_observation', { tenantId, observationId: inLesson.value.data.id, decline: true }, 'v')) === 'ok',
    'declined, out of the way',
  );

  // 5 · practice groups: who is in them, nothing of anyone's training
  const j1 = await call('tdev.join_practice_group', { tenantId, subject: 'Physics' }, 't');
  const j2 = await call('tdev.join_practice_group', { tenantId, subject: '  physics ' }, 'u');
  ok(code(j1) === 'ok' && j2.value.data.group.id === j1.value.data.group.id, 'one group per subject, however written');
  ok(j2.value.data.group.members.map(m => m.personId).join() === 't,u', 'members see who is in it');
  ok((await call('tdev.join_practice_group', { tenantId, subject: 'Physics' }, 'u')).value.data.joined === false, 'joined once');
  const groups = (await call('tdev.list_practice_groups', { tenantId }, 'v')).value.data;
  ok(groups.groups.length === 1 && groups.groups[0].mine === false, 'a colleague sees the groups');
  ok(
    Object.keys(groups.groups[0].members[0]).every(k => ['personId', 'displayName', 'joinedAt'].includes(k)),
    'nothing of a member’s training is shown',
  );
  ok(
    (await call('tdev.list_observations', { tenantId }, 't')).value.data.suggested.map(s => s.personId).join() === 'u',
    'the group suggests observers',
  );
  // someone outside one's groups: a search of the teaching staff by name (never a learner, never oneself)
  await store.transact('v', tx => tx.tenancy.setDisplayName(tenantId, 'Vera Ursin', now));
  await store.transact('l', tx => tx.tenancy.setDisplayName(tenantId, 'Ursus Learner', now));
  const found = (await call('tdev.find_colleagues', { tenantId, q: 'urs' }, 't')).value?.data.colleagues ?? [];
  ok(
    found.map(c => c.personId).join() === 'u,v' && found.every(c => Object.keys(c).every(k => ['personId', 'displayName'].includes(k))),
    `colleagues found by name, names only (${found.map(c => c.personId).join()})`,
  );
  ok(
    ((await call('tdev.find_colleagues', { tenantId, q: 'urs' }, 'u')).value?.data.colleagues ?? []).every(c => c.personId !== 'u'),
    'never oneself',
  );
  ok(why(await call('tdev.find_colleagues', { tenantId, q: 'urs' }, 'l')) === 'not_allowed', 'a learner finds nobody');
  // two people starting the same subject's group at once (review R1-11): the second's read misses the first's group, its
  // insert is told the subject has one, and it joins that group: no internal error, still one group
  const stale = tx => {
    let missed = false;
    const c = tx.tdevCommunity;
    const community = new Proxy(c, {
      get: (o, k) =>
        k === 'groups' && !missed ? () => ((missed = true), Promise.resolve([])) : typeof o[k] === 'function' ? o[k].bind(o) : o[k],
    });
    return new Proxy(tx, { get: (o, k) => (k === 'tdevCommunity' ? community : o[k]) });
  };
  const racing = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handlePracticeGroupOperations(racing, { ...deps, transact: (p, f) => store.transact(p, tx => f(stale(tx))) });
  const raced = await racing.call('tdev.join_practice_group', { tenantId, subject: 'PHYSICS' }, who('v'));
  ok(
    code(raced) === 'ok' && raced.value.data.group.id === j1.value.data.group.id && raced.value.data.joined === true,
    `a start at the same moment joins the group just made (${why(raced)})`,
  );
  ok((await call('tdev.list_practice_groups', { tenantId }, 'v')).value.data.groups.length === 1, 'still one group for the subject');
  ok(
    (await call('tdev.leave_practice_group', { tenantId, groupId: j1.value.data.group.id }, 'v')).value.data.left === true,
    'v leaves it again',
  );
  ok(
    (await call('tdev.leave_practice_group', { tenantId, groupId: j1.value.data.group.id }, 'u')).value.data.left === true,
    'a member leaves',
  );

  // 6 · events carry ids only; practice is not audited
  const evs = (await outbox.pending(5000)).map(r => r.event);
  const mine = evs.filter(e =>
    /ObservationRequested|ObservationSubmitted|ObservationDeclined|PracticeGroup|TrainingUnitStudied|CredentialIssued/.test(e.type),
  );
  ok(mine.length >= 8, `events in the outbox (${mine.length})`);
  const KEYS = new Set(['tenantId', 'observationId', 'kind', 'classId', 'planId', 'groupId', 'created', 'studyId', 'unit', 'credentialId']);
  ok(
    mine.every(e => Object.keys(e.data).every(k => KEYS.has(k))),
    'events carry ids only',
  );
  const said = JSON.stringify(mine);
  ok(!said.includes('Thank you') && !said.includes('Clear next') && !said.includes('"level"'), 'no note, level or comment in the events');
  ok(
    evs.some(e => e.type === 'noema.cred.CredentialIssued.v1'),
    'CredentialIssued, of context C10',
  );
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 500 }));
  ok(!audit.some(r => r.action.startsWith('tdev.') && r.outcome === 'ok'), 'practice is not audited');

  // 7 · the switch off refuses and keeps the data; erasure and the export
  ok(code(await call('org.set_feature', { tenantId, feature: 'tdev', enabled: false }, 'o')) === 'ok', 'the switch off');
  ok(why(await call('tdev.get_progress', { tenantId }, 't')) === 'switched_off', 'refused while off');
  await call('org.set_feature', { tenantId, feature: 'tdev', enabled: true }, 'o');
  ok((await call('tdev.get_progress', { tenantId }, 't')).value.data.badges.length === 1, 'on again, it is all there');
  const parts = await store.transact('t', tx => tx.retention.exportParts(tenantId, 't'));
  ok(
    parts.tdev_studies.length >= 7 &&
      parts.tdev_badges.length === 1 &&
      parts.tdev_observations.length === 3 &&
      parts.tdev_progress.length > 5,
    'the person’s export holds their entries, records, badges and observations',
  );
  await store.transact('o', tx =>
    tx.retention.requestErasure({
      id: 'er_u',
      tenantId,
      subjectId: 'u',
      requestedBy: 'o',
      status: 'requested',
      createdAt: now,
      finishedAt: null,
    }),
  );
  ok(
    why(await call('tdev.join_practice_group', { tenantId, subject: 'Maths' }, 'u')) === 'erasing',
    'nothing is written while the person is being erased',
  );
  const step = await store.transact('o', tx => tx.retention.eraseStep('er_u', 'enrolment', now));
  ok(
    step && step.erased.tdev_observations === 0 && step.anonymised.tdev_observations_observer_id === 1,
    'an observation u answered stays, anonymised',
  );
  const kept = (await call('tdev.list_observations', { tenantId }, 't')).value.data.asked.find(o => o.id === obsId);
  ok(kept && kept.observerId.startsWith('erased:') && kept.notes.length === 2, 'for the teacher observed');

  console.log(`teacher_community: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
