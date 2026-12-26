#!/usr/bin/env node
// Gate of plan TD0-BASE (docs/adr/062): teacher training over the operation bus, in memory. A scenario replays exactly
// from its seed: the same seed and the same actions give the same views and the same result, run after run, and
// tdev.replay says so; another seed gives another run. The engines (src/engines/teaching, plugins of kind `simulation`)
// draw on no clock and no random source but the seed. The scenarios are sound in the five languages and name terms of
// the pedagogy release. The advanced simulations of docs/adr/092 too: a lesson with a virtual class (classroom@1) and 12
// virtual weeks with three learners (practicum@1) replay from their seed, show no hidden trait before the debrief, and
// end with criteria scored against the engine's reference plays. Training is the teacher's own: nobody else, a manager neither, reads a run; the tenant's switch
// off refuses it and keeps the data; events carry ids only. (The same refusals by the database: tests/rls_isolation.py.)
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
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { SCENARIO_FILE, scenarioProblems, SCENARIOS } = await src('features/teacher-dev/domain/scenarios.ts');
  const { teachingEngines, TEACHING_ENGINES } = await src('engines/teaching/index.ts');
  const { checkManifest } = await src('plugins/manifest.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');

  let now = Date.UTC(2027, 2, 1, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleTrainingOperations(bus, { ...deps, engines: teachingEngines() });
  handleFeatureSwitchOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'tdev:read', 'tdev:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));

  // 1 · the scenarios and the engines
  const release = JSON.parse(fs.readFileSync(path.join(ROOT, 'library/pedagogy/1.3.0.json'), 'utf8'));
  const problems = scenarioProblems(SCENARIO_FILE, new Set(release.terms.map(t => t.id)));
  ok(problems.length === 0, `the scenarios are sound in en, el, ru, de, fr, with terms of the release (${problems.join('; ')})`);
  ok(SCENARIOS.length >= 5, `a few short scenarios (${SCENARIOS.length})`);
  ok(
    TEACHING_ENGINES.every(
      e => e.manifest.kind === 'simulation' && e.manifest.id === e.engine.id && checkManifest(e.manifest).length === 0,
    ),
    'the engines are plugins of kind simulation, with valid manifests',
  );
  const dir = path.join(ROOT, 'src/engines/teaching');
  // the engines' sources, and the kernel's memory model the practicum's learners remember with (src/kernel/memory.ts)
  const sources = [
    ...fs.readdirSync(dir).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts')).map(f => path.join(dir, f)),
    path.join(ROOT, 'src/kernel/memory.ts'),
  ];
  ok(
    ['classroom.ts', 'practicum.ts', 'reference.ts'].every(f => sources.includes(path.join(dir, f))) &&
      sources.every(f => !/Math\.random|Date\.now|new Date\b|performance\.now|crypto\./.test(fs.readFileSync(f, 'utf8'))),
    `no clock and no random source but the seed in the engines (${sources.length} sources, classroom@1 and practicum@1 among them)`,
  );
  ok(
    ['dialogue@1', 'diagnosis@1', 'classroom@1', 'practicum@1'].every(e => teachingEngines().has(e)) &&
      SCENARIOS.filter(x => x.engine === 'classroom@1' && x.audience === 'class').length >= 3 &&
      SCENARIOS.filter(x => x.engine === 'practicum@1' && x.audience === 'tutor').length >= 2 &&
      ['upset-parent-grade', 'discouraged-learner', 'colleague-disagrees'].every(id => SCENARIOS.some(x => x.id === id && x.engine === 'dialogue@1')),
    'four engines; virtual classes for class teachers, practicums for tutors, difficult conversations',
  );

  // a school: owner o (a manager), teachers t and u, learner l
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, role] of [
    ['t', 'teacher'],
    ['u', 'teacher'],
    ['l', 'learner'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );

  // 2 · the same seed and the same actions: the same run
  const playDialogue = async (scenarioId, seed, pickOf, locale = 'en') => {
    const start = await call('tdev.start_simulation', { tenantId, scenarioId, seed, locale }, 't');
    if (!start.ok) return { start };
    let sim = start.value.data;
    const views = [sim.view];
    while (!sim.view.finished && sim.view.options.length) {
      const r = await call('tdev.act', { tenantId, simulationId: sim.id, choice: pickOf(sim.view), locale }, 't');
      if (!r.ok) return { start, failed: r };
      sim = r.value.data;
      views.push(sim.view);
    }
    const done = await call('tdev.complete_episode', { tenantId, simulationId: sim.id, locale }, 't');
    return { start, views, done, id: sim.id };
  };
  const first = o => o.options[0].id;
  const a = await playDialogue('wait-time', 7, first);
  const b = await playDialogue('wait-time', 7, first);
  ok(code(a.start) === 'ok' && code(a.done) === 'ok' && a.done.value.data.status === 'completed', 'a dialogue runs to its end');
  ok(a.views.length === 4, `three beats, four views (${a.views.length})`);
  ok(JSON.stringify(a.views) === JSON.stringify(b.views), 'seed 7, the same actions: the same views');
  ok(
    JSON.stringify(a.done.value.data.result) === JSON.stringify(b.done.value.data.result) &&
      JSON.stringify(a.done.value.data.debrief) === JSON.stringify(b.done.value.data.debrief),
    'and the same result and debrief',
  );
  const res = a.done.value.data.result;
  ok(
    Object.keys(res.criteria).join() === 'thinking,climate' && Object.values(res.criteria).every(v => v >= 0 && v <= 10_000),
    'the scenario’s criteria, each 0 … 10 000',
  );
  const best = await playDialogue(
    'wait-time',
    7,
    v => v.options.find(o => ['pairs', 'probe', 'count', 'model'].includes(o.id))?.id ?? v.options[0].id,
  );
  ok(code(best.done) === 'ok', 'another path through the same scenario');
  const orders = [];
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const r = await call('tdev.start_simulation', { tenantId, scenarioId: 'wait-time', seed }, 't');
    orders.push(JSON.stringify([r.value.data.view.situation, r.value.data.view.options.map(o => o.id)]));
  }
  ok(new Set(orders).size > 1, `another seed, another run (${new Set(orders).size} different openings of 6)`);

  // replay
  const rp = await call('tdev.replay', { tenantId, simulationId: a.id }, 't');
  ok(code(rp) === 'ok' && rp.value.data.same === true, 'tdev.replay: the same result again');
  ok(JSON.stringify(rp.value.data.steps) === JSON.stringify(a.views), 'and the same views, step by step');
  ok(JSON.stringify(rp.value.data.result) === JSON.stringify(res), 'with the stored result');
  ok(rp.value.receipt.events.length === 1, 'SimulationReplayed');
  const el = await call('tdev.replay', { tenantId, simulationId: a.id, locale: 'el' }, 't');
  ok(el.value.data.same && el.value.data.steps[0].title !== rp.value.data.steps[0].title, 'replayed in Greek, the same run');

  // 2b · a lesson with a virtual class and a practicum (docs/adr/092), over the same operations
  const playAll = async (scenarioId, seed, choose, locale = 'en') => {
    const start = await call('tdev.start_simulation', { tenantId, scenarioId, seed, locale }, 't');
    if (!start.ok) return { start, views: [] };
    let sim = start.value.data;
    const views = [sim.view];
    while (!sim.view.finished) {
      const r = await call('tdev.act', { tenantId, simulationId: sim.id, choice: choose(sim.view), locale }, 't');
      if (!r.ok) return { start, views, failed: r };
      sim = r.value.data;
      views.push(sim.view);
    }
    const done = await call('tdev.complete_episode', { tenantId, simulationId: sim.id, locale }, 't');
    return { start, views, done, id: sim.id };
  };
  // a teacher who checks, acts on what the boards show, and settles the room when it gets loud
  const teach = v => {
    const has = k => v.moves.find(m => m.kind === k)?.id;
    const off = v.room.seats.filter(x => !x.onTask);
    const wrong = v.room.seats.filter(x => x.answer?.kind === 'wrong').length;
    if (v.noise.band === 'loud' && has('reset')) return has('reset');
    if (off.length > 4 && has('nonverbal')) return `${has('nonverbal')}--${off[0].id}`;
    if (wrong > 1 && has('reteach')) return has('reteach');
    return v.step % 2 ? (has('whiteboards') ?? has('explain')) : (has('think-pair-share') ?? has('explain'));
  };
  for (const scenarioId of ['class-after-break', 'mixed-class-fractions', 'group-work-noise']) {
    const x = await playAll(scenarioId, 21, teach);
    const y = await playAll(scenarioId, 21, teach);
    const z = await playAll(scenarioId, 22, teach);
    ok(code(x.start) === 'ok' && !x.failed && code(x.done) === 'ok' && x.done.value.data.status === 'completed', `${scenarioId}: a lesson with a virtual class runs to its end (${x.views.length - 1} segments)`);
    ok(JSON.stringify(x.views) === JSON.stringify(y.views) && JSON.stringify(x.done.value.data.debrief) === JSON.stringify(y.done.value.data.debrief), `${scenarioId}: seed 21, the same moves: the same class, views and debrief`);
    ok(JSON.stringify(x.views[0].room) !== JSON.stringify(z.views[0].room), `${scenarioId}: another seed, another class`);
    const said = JSON.stringify(x.views);
    ok(!/"(prior|pace|attention|misconception|buddy|knowledge|need)"/.test(said), `${scenarioId}: the view shows no hidden trait`);
    const crit = x.done.value.data.result.criteria;
    ok(Object.keys(crit).sort().join() === 'climate,learning,participation,time_on_task' && Object.values(crit).every(v => v >= 0 && v <= 10_000), `${scenarioId}: learning, time on task, participation, climate, each 0 … 10 000 (${JSON.stringify(crit)})`);
    const db = x.done.value.data.debrief;
    ok(db.learners.length === x.views[0].room.seats.length && db.segments.every(g => g.move.terms.length > 0) && db.references.length === 3, `${scenarioId}: the debrief reveals every learner and explains each segment with catalogue terms`);
    const rpx = await call('tdev.replay', { tenantId, simulationId: x.id }, 't');
    ok(code(rpx) === 'ok' && rpx.value.data.same && JSON.stringify(rpx.value.data.steps) === JSON.stringify(x.views), `${scenarioId}: tdev.replay folds the same run`);
  }
  const lect = await playAll('class-after-break', 21, v => v.moves.find(m => m.kind === 'explain').id);
  const good = await playAll('class-after-break', 21, teach);
  ok(good.done.value.data.result.total > lect.done.value.data.result.total, `a lesson that checks and manages beats a lecture with the same class (${good.done.value.data.result.total} > ${lect.done.value.data.result.total})`);
  const vc = (await call('tdev.start_simulation', { tenantId, scenarioId: 'class-after-break', seed: 3 }, 't')).value.data;
  ok(why(await call('tdev.act', { tenantId, simulationId: vc.id, choice: 'cold' }, 't')) === 'target', 'a cold call names its learner');
  ok(why(await call('tdev.act', { tenantId, simulationId: vc.id, choice: 'cold--s99' }, 't')) === 'target', '… one who is in this class');
  ok(code(await call('tdev.act', { tenantId, simulationId: vc.id, choice: 'cold--s01' }, 't')) === 'ok', 'cold-call--s01 is taken');
  ok(why(await call('tdev.complete_episode', { tenantId, simulationId: vc.id }, 't')) === 'not_finished', 'a lesson with segments left does not end');

  const tutor = v => v.learners.map(() => `${['n', 'r', 'n', 's'][(v.week - 1) % 4]}e${v.week <= v.questions.length ? v.week : 0}`).join('-');
  for (const scenarioId of ['adult-learners-term', 'maths-tutoring-term']) {
    const x = await playAll(scenarioId, 8, tutor);
    const y = await playAll(scenarioId, 8, tutor);
    ok(code(x.start) === 'ok' && !x.failed && code(x.done) === 'ok' && x.views.length === 13, `${scenarioId}: 12 weeks, one plan a week (${x.views.length - 1} actions of 40)`);
    ok(JSON.stringify(x.views) === JSON.stringify(y.views) && JSON.stringify(x.done.value.data.result) === JSON.stringify(y.done.value.data.result), `${scenarioId}: the same seed and plans, the same term`);
    const crit = x.done.value.data.result.criteria;
    ok(['retention', 'progress', 'workload'].every(k => crit[k] >= 0 && crit[k] <= 10_000), `${scenarioId}: retention, progress, hidden information, workload (${JSON.stringify(crit)})`);
    ok(x.views[0].learners.every(l => l.found.length === 0) && !/shiftWeeks|difficulty|"pace"/.test(JSON.stringify(x.views)), `${scenarioId}: nothing hidden is shown before it is asked`);
    const db = x.done.value.data.debrief;
    ok(db.learners.length === 3 && db.learners.every(l => l.weeks.length === 12 && Array.isArray(l.hidden)), `${scenarioId}: the debrief: each learner's model, hidden information and weeks`);
    ok(x.views[3].learners.every(l => l.log[2].check !== null || l.log[0].plan.content !== 'new'), `${scenarioId}: the retention check of week 3 asks about week 1`);
  }
  const pr = (await call('tdev.start_simulation', { tenantId, scenarioId: 'adult-learners-term', seed: 1 }, 't')).value.data;
  ok(why(await call('tdev.act', { tenantId, simulationId: pr.id, choice: 'ne1-ne1' }, 't')) === 'plan', 'a week plans for all three learners');
  ok(why(await call('tdev.act', { tenantId, simulationId: pr.id, choice: 'xe0-ne1-ne1' }, 't')) === 'plan', 'a week of rest has no feedback');

  // refusals of a run
  const r1 = (await call('tdev.start_simulation', { tenantId, scenarioId: 'retrieval-warm-up', seed: 3 }, 't')).value.data;
  ok(
    why(await call('tdev.act', { tenantId, simulationId: r1.id, choice: 'no-such-move' }, 't')) === 'unknown_option',
    'a move the beat lacks',
  );
  ok(
    why(await call('tdev.complete_episode', { tenantId, simulationId: r1.id }, 't')) === 'not_finished',
    'a run with beats left does not end',
  );
  ok(
    code(await call('tdev.act', { tenantId, simulationId: r1.id, choice: r1.view.options[0].id, expectedRevision: 9 }, 't')) ===
      'state.stale_revision',
    'a stale revision',
  );
  ok(why(await call('tdev.act', { tenantId, simulationId: a.id, choice: 'wait' }, 't')) === 'finished', 'a run over takes no action');
  const again = await call('tdev.complete_episode', { tenantId, simulationId: a.id }, 't');
  ok(
    code(again) === 'ok' && again.value.reasons.some(x => x.code === 'noop') && again.value.receipt.events.length === 0,
    'ending a run twice is the first ending again',
  );
  ok(
    code(await call('tdev.start_simulation', { tenantId, scenarioId: 'no-such-scenario' }, 't')) === 'state.not_found',
    'no such scenario',
  );

  // 3 · rehearsals
  const rh = await call(
    'tdev.start_rehearsal',
    { tenantId, title: 'Falling bodies', terms: ['predict-observe-explain', 'cognitive-conflict', 'wait-time'], seed: 11 },
    't',
  );
  ok(code(rh) === 'ok' && rh.value.data.scenarios[0].scenarioId === 'heavy-falls-faster', 'a rehearsal picks the scenarios of its terms');
  const rid = rh.value.data.id;
  const sA = await call('tdev.start_simulation', { tenantId, scenarioId: 'heavy-falls-faster', rehearsalId: rid }, 't');
  const sB = await call('tdev.start_simulation', { tenantId, scenarioId: 'heavy-falls-faster', rehearsalId: rid }, 't');
  ok(sA.value.data.seed === sB.value.data.seed, 'in a rehearsal, a scenario’s seed is the rehearsal’s');
  ok(
    why(await call('tdev.start_simulation', { tenantId, scenarioId: 'decimals-larger', rehearsalId: rid }, 't')) === 'rehearsal_scenario',
    'only the rehearsal’s scenarios',
  );
  let completedEvents = 0;
  for (const sc of rh.value.data.scenarios.filter(x => x.engine === 'dialogue@1')) {
    const st = await call('tdev.start_simulation', { tenantId, scenarioId: sc.scenarioId, rehearsalId: rid }, 't');
    let sim = st.value.data;
    while (!sim.view.finished)
      sim = (await call('tdev.act', { tenantId, simulationId: sim.id, choice: sim.view.options[1].id }, 't')).value.data;
    const d = await call('tdev.complete_episode', { tenantId, simulationId: sim.id }, 't');
    completedEvents += d.value.receipt.events.length;
  }
  const got = (await call('tdev.get_rehearsal', { tenantId, rehearsalId: rid }, 't')).value.data;
  ok(
    got.rehearsal.scenarios.length === 2 && got.rehearsal.completed && completedEvents === got.rehearsal.scenarios.length + 1,
    'the rehearsal completes with its last scenario (RehearsalCompleted, once)',
  );
  ok(
    got.progress.completed >= 3 && got.progress.terms.includes('wait-time'),
    `progress: runs and terms practised (${got.progress.completed})`,
  );
  const wt = got.progress.scenarios.find(x => x.scenarioId === 'wait-time');
  // wait-time completed three times with seed 7 (a, b, another path) and once in the rehearsal with its own seed
  ok(
    wt?.completed === 2 && wt.runs >= 10,
    `seed 7 played three times counts once in progress: a replay is practice (review S2-08) ${JSON.stringify(wt)}`,
  );

  // a diagnosis started again in a rehearsal draws a fresh seed: the first one's debrief showed its hidden model
  const rd = (await call('tdev.start_rehearsal', { tenantId, title: 'Decimals', terms: ['error-analysis'], seed: 5 }, 't')).value?.data;
  const diagId = rd?.scenarios.find(x => x.engine === 'diagnosis@1')?.scenarioId;
  const d1 = (await call('tdev.start_simulation', { tenantId, scenarioId: diagId, rehearsalId: rd?.id }, 't')).value?.data;
  const d2 = (await call('tdev.start_simulation', { tenantId, scenarioId: diagId, rehearsalId: rd?.id }, 't')).value?.data;
  ok(diagId && d1 && d2 && d1.seed !== d2.seed, `a second diagnosis of ${diagId} in the rehearsal: another seed (${d1?.seed}, ${d2?.seed})`);
  ok(got.scenarios.length === SCENARIOS.length && got.scenarios.every(x => ['class', 'tutor', 'any'].includes(x.audience)), 'with the scenarios there are, each saying whom it fits');
  ok(got.progress.rehearsals === 1 && Array.isArray(got.unfinished), 'progress counts the rehearsals; the runs not yet over are listed');
  ok(
    got.unfinished.some(x => x.simulationId === sA.value.data.id && x.step === 0) &&
      got.unfinished.every(x => x.engine && x.title && x.updatedAt),
    'a run not yet over can be continued',
  );

  // 3b · rehearsing a lesson plan (docs/adr/062 §The screens): its title and its pedagogy's terms come from the plan
  const plan = {
    id: 'lp_rehearse01',
    tenantId,
    classId: null,
    reteachId: null,
    title: 'Falling bodies, Thursday',
    subject: null,
    release: '1.0.0',
    minutes: 45,
    outcomes: [],
    phases: [{ title: 'Engage', minutes: 5, text: 'A ball and a sheet', outcomes: [], items: [] }],
    pedagogy: { terms: { technique: ['predict-observe-explain', 'wait-time'] }, template: null, variants: [] },
    status: 'draft',
    aiRef: null,
    madeBy: 't',
    madeAt: now,
    updatedAt: now,
    revision: 1,
    publishedBy: null,
    publishedAt: null,
  };
  await store.transact('t', tx => tx.plans.createPlan(plan));
  const fromPlan = await call('tdev.start_rehearsal', { tenantId, planId: plan.id }, 't');
  ok(
    code(fromPlan) === 'ok' &&
      fromPlan.value.data.planId === plan.id &&
      fromPlan.value.data.title === plan.title &&
      fromPlan.value.data.terms.join() === 'predict-observe-explain,wait-time',
    'a rehearsal of a lesson plan takes its title and terms',
  );
  ok(
    fromPlan.value.data.scenarios.some(x => x.scenarioId === 'heavy-falls-faster'),
    'and the scenarios that practise them',
  );
  ok(
    code(await call('tdev.start_rehearsal', { tenantId, planId: plan.id }, 'u')) === 'state.not_found',
    'a plan another teacher may not read is not rehearsed',
  );
  ok(why(await call('tdev.start_rehearsal', { tenantId }, 't')) === 'title', 'a rehearsal names a plan or a title');
  { // a discarded plan is not rehearsed (round 2 S2-R2-16)
    const gone = { ...plan, id: 'lp_rehearse_gone' };
    await store.transact('t', async tx => { await tx.plans.createPlan(gone); await tx.plans.discardPlan(gone.id, now, gone.revision); });
    const r = await call('tdev.start_rehearsal', { tenantId, planId: gone.id }, 't');
    ok(why(r) === 'discarded', 'a discarded plan is not rehearsed');
  }
  const named = await call('tdev.start_rehearsal', { tenantId, planId: plan.id, title: 'My own words', terms: ['wait-time'] }, 't');
  ok(named.value.data.title === 'My own words' && named.value.data.terms.join() === 'wait-time', 'a title and terms given replace the plan’s');

  // 4 · the teacher's own
  for (const [p, what] of [
    ['u', 'another teacher'],
    ['o', 'the owner (a manager)'],
  ]) {
    ok(
      code(await call('tdev.get_simulation_view', { tenantId, simulationId: a.id }, p)) === 'state.not_found',
      `${what} reads no run of t’s`,
    );
    ok(code(await call('tdev.replay', { tenantId, simulationId: a.id }, p)) === 'state.not_found', `${what} replays none`);
    ok(
      code(await call('tdev.act', { tenantId, simulationId: r1.id, choice: r1.view.options[0].id }, p)) === 'state.not_found',
      `${what} acts in none`,
    );
    ok(
      code(await call('tdev.get_rehearsal', { tenantId, rehearsalId: rid }, p)) === 'state.not_found',
      `${what} reads no rehearsal of t’s`,
    );
    const mine = (await call('tdev.get_rehearsal', { tenantId }, p)).value.data;
    ok(mine.progress.completed === 0 && mine.rehearsals.length === 0, `${what}: only their own progress (none)`);
  }
  ok(why(await call('tdev.get_rehearsal', { tenantId }, 'l')) === 'not_allowed', 'a learner trains not');
  ok(code(await call('tdev.get_rehearsal', { tenantId }, 'zz')) === 'state.not_found', 'nor someone outside the tenant');
  ok(code(await call('tdev.get_rehearsal', { tenantId, personId: 't' }, 'o')) === 'input.invalid', 'no operation takes another person');

  // 5 · the switch: the tenant's feature switch tdev (org.set_feature, docs/adr/016, review S2-10)
  const sw = (enabled, who) => call('org.set_feature', { tenantId, feature: 'tdev', enabled }, who);
  ok(why(await sw(false, 't')) === 'auth.forbidden', 'a teacher does not switch training');
  const off = await sw(false, 'o');
  ok(code(off) === 'ok' && off.value.receipt.events.length === 1, 'the owner switches it off (SettingChanged)');
  const feats = (await call('org.get_features', { tenantId }, 't')).value?.data.features ?? [];
  ok(
    feats.some(f => f.feature === 'tdev' && f.enabled === false && f.level === 'tenant') &&
      feats.some(f => f.feature === 'plan' && f.enabled === true && f.level === 'platform'),
    'any member reads the switches: tdev off by the tenant, plan on by the platform’s default',
  );
  ok(why(await call('tdev.get_simulation_view', { tenantId, simulationId: a.id }, 't')) === 'switched_off', 'off: refused');
  ok(why(await call('tdev.start_simulation', { tenantId, scenarioId: 'wait-time' }, 't')) === 'switched_off', 'off: no new run');
  await sw(true, 'o');
  const back = await call('tdev.replay', { tenantId, simulationId: a.id }, 't');
  ok(code(back) === 'ok' && back.value.data.same, 'on again: the data was kept');
  // the same value again changes nothing: no audit entry, no event (phase-3 review S1R2-13)
  const swAgain = await sw(true, 'o');
  ok(code(swAgain) === 'ok' && swAgain.value.receipt.events.length === 0 && swAgain.value.reasons.some(r => r.code === 'noop'), 'on when it is on: noop, no event');
  // the platform's operator switches training off for every tenant (inst.platform_settings): it wins over the tenant's on
  // (phase-3 review S1R2-05), and nothing of it is lost
  store.db.t.platformSettings.set('tdev.enabled', false);
  ok(why(await call('tdev.replay', { tenantId, simulationId: a.id }, 't')) === 'switched_off', 'the platform’s off: refused, though the tenant has it on');
  const pf = ((await call('org.get_features', { tenantId }, 't')).value?.data.features ?? []).find(f => f.feature === 'tdev');
  ok(pf?.enabled === false && pf.level === 'platform' && pf.tenantSwitch === true && pf.operations.includes('tdev.replay'), 'org.get_features says the platform decides, and which operations: ' + JSON.stringify(pf));
  store.db.t.platformSettings.delete('tdev.enabled');
  ok(code(await call('tdev.replay', { tenantId, simulationId: a.id }, 't')) === 'ok', 'the platform’s assignment lifted: the tenant’s on again');

  // 6 · events and the audit carry ids only
  const events = outbox.rows().map(r => r.event);
  const tdevEvents = events.filter(e => /^noema\.tdev\./.test(e.type));
  ok(tdevEvents.length > 0, `tdev events in the outbox (${tdevEvents.length})`);
  const KEYS = new Set(['tenantId', 'simulationId', 'scenarioId', 'scenarioVersion', 'rehearsalId', 'planId', 'scenarios', 'step', 'same']);
  ok(!/cold--s|ne1-|"learning"|"retention"/.test(JSON.stringify(tdevEvents)), 'no move of a virtual class, no week’s plan and no criterion of the new engines in the events');
  ok(
    tdevEvents.every(e => Object.keys(e.data).every(k => KEYS.has(k))),
    'events carry ids (and a step number) only: no moves, no scores, no texts',
  );
  const said = JSON.stringify(tdevEvents);
  ok(!said.includes('"pairs"') && !said.includes('"wait"') && !said.includes('thinking'), 'no move and no criterion in the events');
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 500 }));
  ok(!audit.some(r => r.action.startsWith('tdev.') && r.outcome === 'ok'), 'practice is not audited');
  ok(audit.some(r => r.action === 'org.set_feature' && r.outcome === 'ok' && r.reasons.join() === 'tdev,off'), 'the switch is');
  ok(
    audit.some(r => r.action === 'tdev.get_simulation_view' && r.outcome === 'denied'),
    'a refusal is',
  );

  // 7 · nothing is written while the person's data in the tenant is being erased (phase-3 review S1-05)
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_t', tenantId, subjectId: 't', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  ok(why(await call('tdev.start_simulation', { tenantId, scenarioId: 'wait-time' }, 't')) === 'erasing', 't, being erased, starts no run');
  ok(why(await call('tdev.act', { tenantId, simulationId: r1.id, choice: r1.view.options[0].id }, 't')) === 'erasing', '… nor acts');
  ok(code(await call('tdev.replay', { tenantId, simulationId: a.id }, 't')) === 'ok', '… and still reads');
  // (an owner is never erased: a second manager, a)
  await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: 'a', roles: ['admin'], status: 'active', createdAt: now, updatedAt: now }));
  ok(code(await sw(true, 'a')) === 'ok', 'a manager, a, sets the switch');
  ok(await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_a', tenantId, subjectId: 'a', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null })), 'a’s erasure is open');
  ok(why(await sw(false, 'a')) === 'erasing', 'a, being erased, sets no switch');
  ok((await store.transact('o', tx => tx.audit.search(tenantId, { limit: 500 }))).some(r => r.outcome === 'denied' && r.reasons.includes('erasing')), 'the refusal is audited');

  console.log(`simulation_seed: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
