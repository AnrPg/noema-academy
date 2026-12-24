#!/usr/bin/env node
// Gate of plan LX-TDX (docs/adr/063): diagnostic competence over the operation bus, in memory. A virtual learner holds a
// misconception, hidden, taken from the scenario's misconception library (docs/adr/026); the teacher asks probes,
// diagnoses and is graded by the four criteria — accuracy, probing, reconstruction of the error and assessment of
// assessment — by a rubric of what the probes discriminate, never by matching one expected probe: two different good
// probes both earn full credit. The profile is the teacher's own.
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
  const { handleTrainingOperations } = await src('features/teacher-dev/application/training.ts');
  const { libraryOf, scenarioOf } = await src('features/teacher-dev/domain/scenarios.ts');
  const { answerOf } = await src('engines/teaching/diagnosis.ts');
  const { teachingEngines } = await src('engines/teaching/index.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');

  const now = Date.UTC(2027, 2, 1, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleTrainingOperations(bus, { ...deps, engines: teachingEngines() });
  const SC = ['org:read', 'org:write', 'tdev:read', 'tdev:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));

  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const p of ['t', 'u'])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: ['teacher'], status: 'active', createdAt: now, updatedAt: now }),
    );

  // what the teacher knows: the library (each hypothesis's answers); what they do not: which one the learner holds
  const modelsOf = scenarioId => {
    const s = scenarioOf(scenarioId);
    const lib = libraryOf(s);
    const items = new Map(s.library.exercises.map(i => [i.id, i]));
    const models = [...lib.misconceptions.map(m => ({ id: m.id, m })), { id: 'none', m: null }];
    const ans = (h, itemId) => answerOf(models.find(x => x.id === h).m, items.get(itemId));
    const failures = h => models.find(x => x.id === h).m?.failures ?? [];
    return { models, ans, failures };
  };
  const start = async (scenarioId, seed, asker = 't') =>
    (await call('tdev.start_simulation', { tenantId, scenarioId, seed }, asker)).value.data;
  const probe = async (sim, item) => call('tdev.act', { tenantId, simulationId: sim.id, choice: item }, 't');
  /** a diagnosis that follows from the hypothesis h: its predictions, its failure and the judgements by the library */
  const answerFor = (K, view, h) => ({
    hypothesis: h,
    predictions: view.reconstruction.map(i => K.ans(h, i.id)),
    ...(K.failures(h).length ? { failure: K.failures(h)[0] } : {}),
    judgements: view.judgements.map(j => K.ans(j.a, j.id) !== K.ans(j.b, j.id)),
  });
  // each (scenario, seed) t completes: the profile counts each once (review S2-08)
  const counted = new Set();
  let submitted = 0;
  const submit = async (sim, a, asker = 't') => {
    const r = await call('tdev.submit_diagnosis', { tenantId, simulationId: sim.id, ...a }, asker);
    if (r.ok && asker === 't') {
      submitted++;
      counted.add(`${sim.scenarioId}:${sim.seed}`);
    }
    return r;
  };

  /** a careful teacher: asks the probe that splits the hypotheses left most, until one is left, then diagnoses */
  const careful = async (scenarioId, seed) => {
    const K = modelsOf(scenarioId);
    let sim = await start(scenarioId, seed);
    let left = K.models.map(x => x.id);
    while (left.length > 1) {
      const split = i => new Set(left.map(h => K.ans(h, i.id))).size;
      const next = [...sim.view.bank].sort((a, b) => split(b) - split(a))[0];
      if (!next || split(next) < 2 || sim.view.probesLeft === 0) break;
      sim = (await probe(sim, next.id)).value.data;
      const seen = sim.view.asked[sim.view.asked.length - 1];
      left = left.filter(h => K.ans(h, seen.id) === seen.answer);
    }
    return { K, sim, h: left[0], r: await submit(sim, answerFor(K, sim.view, left[0])) };
  };

  // 1 · a careful teacher earns every criterion, over seeds and both scenarios
  const hiddenSeen = new Set();
  let all = true;
  for (const scenarioId of ['decimals-larger', 'fractions-compare-add'])
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { r } = await careful(scenarioId, seed);
      const c = r.ok ? r.value.data.result.criteria : {};
      if (!(r.ok && c.accuracy === 10000 && c.probing === 10000 && c.reconstruction === 10000 && c.assessment === 10000)) {
        all = false;
        console.log('   ', scenarioId, seed, JSON.stringify(r.ok ? r.value.data.result : r.error));
      }
      if (r.ok) hiddenSeen.add(`${scenarioId}:${r.value.data.debrief.hidden.id}`);
    }
  ok(all, 'a careful diagnosis earns 10 000 on all four criteria, for 16 runs');
  ok(hiddenSeen.size === 6, `the seed hides each misconception of the libraries, and sometimes none (${[...hiddenSeen].join(', ')})`);
  ok(
    ['decimals-larger', 'fractions-compare-add'].every(x => hiddenSeen.has(`${x}:none`)),
    'a virtual learner may have the right idea: "no misconception" is sometimes the right diagnosis (review S2-07)',
  );

  // 2 · two different good probes both earn full credit
  const scenarioId = 'decimals-larger';
  const K = modelsOf(scenarioId);
  const seed = 2;
  const known = await careful(scenarioId, seed);
  const h = known.r.value.data.debrief.hidden.id;
  const rivals = K.models.map(x => x.id).filter(x => x !== h);
  const fresh = await start(scenarioId, seed);
  const good = fresh.view.bank.filter(i => rivals.every(r => K.ans(r, i.id) !== K.ans(h, i.id))).map(i => i.id);
  ok(good.length >= 2, `the bank has two different probes that tell ${h} from every rival (${good.join(', ')})`);
  const results = [];
  for (const p of good.slice(0, 2)) {
    const sim = (await probe(await start(scenarioId, seed), p)).value.data;
    const r = await submit(sim, answerFor(K, sim.view, h));
    results.push(r.ok ? r.value.data.result.criteria : null);
  }
  ok(
    results.every(c => c && c.probing === 10000 && c.accuracy === 10000),
    `probe ${good[0]} alone and probe ${good[1]} alone: both full probing credit`,
  );
  // a probe that tells the hidden one from some rivals only: that share
  const partial = fresh.view.bank.find(i => {
    const told = rivals.filter(r => K.ans(r, i.id) !== K.ans(h, i.id)).length;
    return told > 0 && told < rivals.length;
  });
  if (partial) {
    const sim = (await probe(await start(scenarioId, seed), partial.id)).value.data;
    const r = await submit(sim, answerFor(K, sim.view, h));
    ok(r.ok && r.value.data.result.criteria.probing === 5000, `a probe that tells one rival of two apart: half (${partial.id})`);
  }
  // a blind probe (no two hypotheses differ) costs a quarter
  const blind = fresh.view.bank.find(i => new Set(K.models.map(x => K.ans(x.id, i.id))).size === 1);
  ok(blind !== undefined, 'the bank holds a probe that tells nothing apart');
  {
    let sim = (await probe(await start(scenarioId, seed), good[0])).value.data;
    sim = (await probe(sim, blind.id)).value.data;
    const r = await submit(sim, answerFor(K, sim.view, h));
    ok(r.ok && r.value.data.result.criteria.probing === 7500, 'a good probe and a blind one: 7 500');
  }

  // 3 · each criterion on its own
  const one = async () => (await probe(await start(scenarioId, seed), good[0])).value.data;
  {
    const sim = await one();
    const wrong = rivals.find(r => r !== 'none');
    const r = await submit(sim, { ...answerFor(K, sim.view, h), hypothesis: wrong });
    ok(
      r.ok && r.value.data.result.criteria.accuracy === 0 && r.value.data.result.criteria.reconstruction === 10000,
      'a wrong hypothesis: no accuracy',
    );
  }
  {
    const sim = await one();
    const a = answerFor(K, sim.view, h);
    const flip = (p, i) => (p + 1) % sim.view.reconstruction[i].options.length;
    const r = await submit(sim, { ...a, predictions: a.predictions.map((p, i) => (i === 0 ? flip(p, i) : p)) });
    ok(
      r.ok && r.value.data.result.criteria.reconstruction === 6250,
      `one of two kept-back answers wrong: 3/8 + 1/4 (${r.ok && r.value.data.result.criteria.reconstruction})`,
    );
  }
  {
    const sim = await one();
    const { failure, ...a } = answerFor(K, sim.view, h);
    ok(failure !== undefined, 'the misconception’s options are tagged with a failure subtype');
    const r = await submit(sim, a);
    ok(r.ok && r.value.data.result.criteria.reconstruction === 7500, 'without the failure subtype: three quarters');
    const sim2 = await one();
    const r2 = await submit(sim2, { ...a, failure: 'near_neighbor_swap' });
    ok(r2.ok && r2.value.data.result.criteria.reconstruction === 7500, 'another failure subtype: three quarters');
    ok(
      why(await submit(await one(), { ...a, failure: 'no_such_failure' })) === 'failure',
      'a failure outside the error ontology is refused',
    );
  }
  {
    const sim = await one();
    const a = answerFor(K, sim.view, h);
    const r = await submit(sim, { ...a, judgements: a.judgements.map(j => !j) });
    ok(r.ok && r.value.data.result.criteria.assessment === 0, 'every judgement wrong: no assessment');
    ok(
      sim.view.judgements.some(j => K.ans(j.a, j.id) !== K.ans(j.b, j.id)) &&
        sim.view.judgements.some(j => K.ans(j.a, j.id) === K.ans(j.b, j.id)),
      'the judgements hold pairs that are told apart and pairs that are not',
    );
  }

  // 4 · refusals
  {
    const sim = await start(scenarioId, seed);
    ok(why(await submit(sim, answerFor(K, sim.view, h))) === 'no_probe', 'no diagnosis before a probe');
    ok(why(await probe(sim, sim.view.reconstruction[0].id)) === 'held_back', 'a kept-back exercise is never a probe');
    ok(why(await probe(sim, 'zz')) === 'unknown_item', 'an exercise of the bank');
    const s1 = (await probe(sim, sim.view.bank[0].id)).value.data;
    ok(why(await probe(s1, s1.view.asked[0].id)) === 'asked', 'a probe once');
    ok(
      why(await call('tdev.complete_episode', { tenantId, simulationId: sim.id }, 't')) === 'use_submit_diagnosis',
      'a diagnosis ends by submitting it',
    );
    ok(
      why(await submit(s1, { ...answerFor(K, s1.view, h), hypothesis: 'not-in-library' })) === 'hypothesis',
      'a hypothesis of the library',
    );
    ok(why(await submit(s1, { ...answerFor(K, s1.view, h), predictions: [0] })) === 'predictions', 'a prediction per kept-back exercise');
    ok(why(await submit(s1, { ...answerFor(K, s1.view, h), judgements: [] })) === 'judgements', 'a judgement for each asked');
    let s = s1;
    for (const i of s1.view.bank.slice(0, 3)) s = (await probe(s, i.id)).value.data;
    ok(s.view.probesLeft === 0 && why(await probe(s, s.view.bank[0].id)) === 'max_probes', 'at most four probes');
    const done = await submit(s, answerFor(K, s.view, h));
    ok(code(done) === 'ok' && done.value.receipt.events.length === 1, 'DiagnosisSubmitted');
    ok(why(await submit(s, answerFor(K, s.view, h))) === 'finished', 'a diagnosis is submitted once');
    const d = done.value.data.debrief;
    ok(
      d.hidden.id === h && d.hidden.remediation.length > 0 && d.probes.length === 4,
      'the debrief: the hidden misconception, its remediation, each probe',
    );
    ok(
      d.probes.every(p => Array.isArray(p.tellsApart)),
      'and what each probe told apart',
    );
    const rp = await call('tdev.replay', { tenantId, simulationId: s.id }, 't');
    ok(rp.ok && rp.value.data.same, 'a diagnosis replays to the same grades');
    ok(
      code(await call('tdev.get_simulation_view', { tenantId, simulationId: s.id }, 'u')) === 'state.not_found',
      'another teacher sees none of it',
    );
  }

  // 5 · the profile
  const prof = await call('tdev.get_diagnostic_profile', { tenantId }, 't');
  ok(code(prof) === 'ok', 'the diagnostic profile');
  const p = prof.ok ? prof.value.data : {};
  ok(
    p.diagnoses === counted.size && counted.size >= 16 && submitted > counted.size,
    `counted over the diagnoses, each scenario and seed once — replayed seeds are practice (${p.diagnoses} counted, ${submitted} submitted)`,
  );
  ok(
    p.criteria?.map(c => c.criterion).join() === 'accuracy,probing,reconstruction,assessment' &&
      p.criteria.every(c => c.mean >= 0 && c.mean <= 10000 && c.recent >= 0 && c.latest >= 0),
    'the four criteria: mean, recent and latest',
  );
  ok(typeof p.weakest === 'string', `and the weakest (${p.weakest})`);
  const theirs = (await call('tdev.get_diagnostic_profile', { tenantId }, 'u')).value.data;
  ok(theirs.diagnoses === 0 && theirs.weakest === undefined, 'another teacher’s profile is their own: empty');
  ok(
    code(await call('tdev.get_diagnostic_profile', { tenantId, personId: 't' }, 'o')) === 'input.invalid',
    'no one reads another’s profile',
  );
  const said = JSON.stringify(
    outbox
      .rows()
      .map(r => r.event)
      .filter(e => e.type === 'noema.tdev.DiagnosisSubmitted.v1'),
  );
  ok(!said.includes(h) && !said.includes('"accuracy"') && !said.includes('hypothesis'), 'the events say nothing of the diagnosis');

  console.log(`diagnostic_competence: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
