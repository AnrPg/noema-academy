#!/usr/bin/env node
// Gate of plan LX-PED (docs/adr/064, docs/adr/027): pedagogy at run time with the teacher, over the operation bus, in
// memory. A school runs on the defaults of «noema self-study» bound to terms of the imported catalogue; its owner binds
// terms of its own (a myth, an unknown term or a rule of the law is refused with a reason code, and audited), sees the
// coverage per term (executable, constraint, rationale, counterexample, pending, design label, myth) and publishes a
// policy that says whether its coverage is complete. The automatic selector previews a plan's pedagogy over seven
// priority levels (law › accommodation › locked › assessment › restricted › policy › learner preference): it never
// changes a teacher's choice silently, and every rejection carries a reason code that the explanation shows.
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
  const { REASON_CODES, PRIORITY_LEVELS } = await src('contracts/pedagogy-runtime.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleAuditOperations } = await src('features/compliance/application/audit.ts');
  const { handlePedagogyOperations } = await src('features/pedagogy/application/catalog.ts');
  const { handlePolicyOperations } = await src('features/planning/application/policy/policy.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryPedagogyCatalog, memoryPedagogyTx } = await src('adapters/memory/pedagogy.ts');

  let now = Date.UTC(2027, 1, 1, 9);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const catalog = memoryPedagogyCatalog();
  const deps = { transact: store.transact, now: clock, newId };
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleAuditOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handlePedagogyOperations(bus, { transact: memoryPedagogyTx(catalog, outbox), now: clock, newId });
  // S1-01: the catalogue is never read inside a tenancy unit of work (each would hold a connection of the pool while
  // waiting for another, and a few calls at a time would starve it)
  let inside = 0;
  let nested = 0;
  const tracked = (person, work) => {
    inside++;
    return store.transact(person, work).finally(() => inside--);
  };
  const cat = memoryPedagogyTx(catalog, outbox);
  handlePolicyOperations(bus, {
    ...deps,
    transact: tracked,
    catalog: work => {
      if (inside > 0) nested++;
      return cat(work);
    },
  });
  const SC = [
    'org:read',
    'org:write',
    'iam:read',
    'iam:write',
    'audit:read',
    'audit:write',
    'pedagogy:read',
    'pedagogy:write',
    'plan:read',
    'plan:write',
  ];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const rule = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const events = async type => (await outbox.pending(5000)).map(r => r.event).filter(e => e.type === type);

  // a school: owner o, teacher t, learner a; nothing imported yet
  const made = await call('org.create_tenant', { kind: 'tutor', name: 'Lyceum', country: 'GR' }, 'o');
  if (!made.ok) throw new Error(JSON.stringify(made.error));
  const tenantId = made.value.data.id;
  for (const [p, role] of [
    ['t', 'teacher'],
    ['a', 'learner'],
  ])
    await store.transact('o', tx =>
      tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }),
    );
  ok(code(await call('pedagogy.list_bindings', { tenantId }, 't')) === 'state.not_found', 'no catalogue imported yet: not found');
  const release = JSON.parse(fs.readFileSync(path.join(ROOT, 'library/pedagogy/1.0.0.json'), 'utf8'));
  const operator = { principal: { id: 'svc-ops', kind: 'service', scopes: ['*'] }, correlationId: 'c-svc' };
  ok(code(await bus.call('pedagogy.import_release', { release }, operator)) === 'ok', 'the operator imports the catalogue 1.0.0');

  // 1. the draft: the defaults of «noema self-study» on the catalogue's terms
  const draft = (await call('pedagogy.list_bindings', { tenantId }, 't')).value?.data;
  ok(
    draft?.policy === 'draft' && draft.base === 'noema-self-study@1.0.0' && draft.release === '1.0.0',
    'the draft is over noema self-study',
  );
  ok(draft?.bindings.length === 9 && draft.bindings.every(b => b.origin === 'default'), 'nine default bindings, from the catalogue');
  const retrieval = draft?.bindings.find(b => b.term === 'retrieval-based-learning');
  ok(
    retrieval?.priority === 10 && retrieval.rules.includes('question_before_reveal'),
    'retrieval keeps the priority of the self-study rules (10)',
  );
  ok(code(await call('pedagogy.list_bindings', { tenantId }, 'x')) === 'state.not_found', 'an outsider: not found');
  const learnerSees = await call('pedagogy.get_coverage', { tenantId }, 'a');
  ok(code(learnerSees) === 'ok', 'a learner may read what the terms do (transparency)');
  const cov0 = learnerSees.value?.data;
  ok(
    cov0?.counts.executable === 9 && cov0.counts.pending === 0 && cov0.counts.myth === 2 && cov0.complete === true,
    'coverage: 9 executable, 2 myths, complete',
  );
  ok(
    cov0?.counts.label > 0 && cov0.terms.every(t => t.standing !== 'label'),
    'unbound terms count as design labels; the list shows the bound ones',
  );
  const techniques = (await call('pedagogy.get_coverage', { tenantId, axis: 'technique' }, 't')).value?.data;
  ok(techniques?.terms.length > 1 && techniques.terms.every(t => t.axis === 'technique'), 'one axis: every term, with its standing');
  ok(
    techniques?.terms.find(t => t.term === 'socratic-questioning')?.standing === 'executable',
    'socratic questioning changes what the app does',
  );
  ok(techniques?.terms.find(t => t.term === 'elicitation')?.standing === 'label', 'elicitation is only a design label');
  const myths = (await call('pedagogy.get_coverage', { tenantId, axis: 'myth' }, 't')).value?.data;
  ok(myths?.terms.find(t => t.term === 'learning-styles')?.standing === 'myth', 'learning styles: a myth');

  // 2. binding terms: by the owner (or an admin) only; refusals carry a reason code and are audited
  const save = (asker, b) =>
    call('pedagogy.save_binding', { tenantId, priority: 30, coverage: 'executable', expectedRevision: 0, ...b }, asker);
  ok(
    code(await save('t', { term: 'elicitation', rules: ['elicit_before_telling'] })) === 'auth.forbidden',
    'a teacher does not change the school’s policy',
  );
  ok(rule(await save('o', { term: 'learning-styles', rules: ['match_style'] })) === 'myth', 'a myth is never bound (myth)');
  ok(rule(await save('o', { term: 'brain-gym', rules: ['cross_crawl'] })) === 'unknown_term', 'an unknown term is refused (unknown_term)');
  ok(rule(await save('o', { term: 'metacognition', rules: ['infer_emotion'] })) === 'law', 'a rule of the law never runs (law)');
  ok(
    rule(await save('o', { term: 'elicitation', rules: [], coverage: 'executable' })) === 'rules_required',
    'an executable binding needs rules',
  );
  ok(rule(await save('o', { term: 'elicitation', rules: ['x'], coverage: 'pending' })) === 'pending_reason', 'a pending binding says why');
  const audit = (await call('audit.search', { tenantId, outcome: 'denied' }, 'o')).value?.data.entries ?? [];
  const refusedSaves = audit.filter(e => e.action === 'pedagogy.save_binding');
  ok(refusedSaves.length >= 6 && refusedSaves.some(e => e.reasons.includes('myth')), 'every refusal is audited with its reason');
  const savedEv0 = (await events('noema.pedagogy.PedagogyBindingSaved.v1')).length;
  const s1 = await save('o', { term: 'socratic-questioning', rules: ['questions_before_explanations', 'wait_time'], priority: 21 });
  ok(code(s1) === 'ok' && s1.value.data.revision === 1 && s1.value.data.origin === 'tenant', 'the owner binds socratic questioning');
  ok(
    code(await save('o', { term: 'socratic-questioning', rules: ['questions_before_explanations'], priority: 21 })) ===
      'state.stale_revision',
    'a stale revision is refused',
  );
  const s2 = await save('o', {
    term: 'elicitation',
    rules: ['elicit_before_telling'],
    coverage: 'pending',
    pendingReason: 'the move is not built yet',
  });
  ok(code(s2) === 'ok', 'a pending binding with its reason');
  const savedEv = await events('noema.pedagogy.PedagogyBindingSaved.v1');
  ok(
    savedEv.length === savedEv0 + 2 && savedEv.every(e => Object.keys(e.data).sort().join() === 'revision,tenantId,term'),
    'each save emits PedagogyBindingSaved (ids only)',
  );
  const cov1 = (await call('pedagogy.get_coverage', { tenantId }, 't')).value?.data;
  ok(cov1?.counts.pending === 1 && cov1.complete === false, 'a pending binding: coverage is not complete');
  ok(cov1?.terms.find(t => t.term === 'elicitation')?.pendingReason === 'the move is not built yet', 'the teacher sees why it is pending');

  // 3. publishing: name@version, never the platform's name, newer versions only; complete only without pendings
  const pub = (b, asker = 'o') => call('pedagogy.publish_policy', { tenantId, ...b }, asker);
  ok(code(await pub({ name: 'school', version: '1.0.0' }, 't')) === 'auth.forbidden', 'a teacher does not publish');
  ok(rule(await pub({ name: 'noema-self-study', version: '2.0.0' })) === 'reserved_name', 'the platform’s name is reserved');
  const p1 = await pub({ name: 'school', version: '1.0.0' });
  ok(
    code(p1) === 'ok' && p1.value.data.id === 'school@1.0.0' && p1.value.data.complete === false,
    'school@1.0.0 published, not complete (one pending)',
  );
  const repub = await pub({ name: 'school', version: '1.0.0' });
  ok(
    code(repub) === 'ok' &&
      repub.value.data.already === true &&
      p1.value.data.already === false &&
      repub.value.receipt.events[0] === p1.value.receipt.events[0] &&
      repub.value.data.publishedAt === p1.value.data.publishedAt,
    'S1-18: published again with the same draft, it answers the first publish (already, the same event)',
  );
  const pubEv = await events('noema.pedagogy.PedagogyPolicyPublished.v1');
  ok(
    pubEv.length === 1 && pubEv[0].data.policy === 'school@1.0.0' && pubEv[0].data.complete === false,
    'PedagogyPolicyPublished is emitted, once',
  );
  const s3 = await save('o', {
    term: 'elicitation',
    rules: ['elicit_before_telling'],
    coverage: 'executable',
    priority: 25,
    expectedRevision: 1,
  });
  ok(code(s3) === 'ok', 'the move is built: elicitation is executable');
  ok(
    rule(await pub({ name: 'school', version: '1.0.0' })) === 'version_not_newer',
    'a version is never published twice (with another draft)',
  );
  const p2 = await pub({ name: 'school', version: '1.1.0' });
  ok(p2.value?.data.complete === true, 'school@1.1.0: coverage complete');
  // S1R2-11: a retry that names no release, after a newer release was imported, is compared with the first publish's
  const newer = JSON.parse(fs.readFileSync(path.join(ROOT, 'library/pedagogy/1.1.0.json'), 'utf8'));
  ok(code(await bus.call('pedagogy.import_release', { release: newer }, operator)) === 'ok', 'the operator imports 1.1.0 meanwhile');
  const retry = await pub({ name: 'school', version: '1.1.0' });
  ok(retry.value?.data.already === true && retry.value.data.release === '1.0.0', 'S1R2-11: a retry without a release still answers the first publish: ' + why(retry));
  // the last policy published is the tenant's in force (pedagogy.policy_version at its level, S1-07, S1R2-04): publishing
  // says so (SettingChanged), the lists name it, and the preview runs on it unless a call names another or the draft
  // round 3 S2-3-10: the policy in force is derived from the published policies; no setting is written, so no
  // SettingChanged is announced, and the settings hold no tenant level of pedagogy.policy_version
  const setting = (await events('noema.platform.SettingChanged.v1')).filter(e => e.data.key === 'pedagogy.policy_version');
  ok(setting.length === 0 && (await events('noema.pedagogy.PedagogyPolicyPublished.v1')).length >= 2, 'publishing announces PedagogyPolicyPublished, never a SettingChanged no store holds');
  ok((await call('pedagogy.list_bindings', { tenantId }, 't')).value?.data.inForce === 'school@1.1.0', 'the tenant’s policy in force is its last published');
  const byDefault = (await call('pedagogy.preview_plan', { tenantId, choices: [] }, 't')).value?.data;
  const byDraft = (await call('pedagogy.preview_plan', { tenantId, policy: 'draft', choices: [] }, 't')).value?.data;
  ok(byDefault?.policy === 'school@1.1.0' && byDraft?.policy === 'draft', 'the preview runs on the policy in force by default, on the draft when asked');
  const whyDefault = (await call('pedagogy.explain_decision', { tenantId, choices: [], term: 'elicitation' }, 't')).value?.data;
  ok(whyDefault?.policy === 'school@1.1.0', 'and so does the explanation');
  const frozen = (await call('pedagogy.list_bindings', { tenantId, policy: 'school@1.0.0' }, 't')).value?.data;
  ok(frozen?.bindings.find(b => b.term === 'elicitation')?.coverage === 'pending', 'a published policy never changes');
  ok(frozen?.published.map(p => p.id).join() === 'school@1.0.0,school@1.1.0', 'both policies are listed');
  ok(
    code(await call('pedagogy.list_bindings', { tenantId, policy: 'school@9.0.0' }, 't')) === 'state.not_found',
    'an unknown policy: not found',
  );

  // 4. the automatic selector: seven levels, the teacher's choices kept, every rejection with a reason code
  const plan = {
    tenantId,
    policy: 'school@1.1.0',
    plan: 'lp_week1',
    choices: [
      { axis: 'technique', mode: 'locked', terms: ['socratic-questioning', 'learning-styles'] },
      { axis: 'principle', mode: 'locked', terms: ['metacognition'] },
      { axis: 'instructional-strategy', mode: 'restricted', terms: ['retrieval-based-learning', 'spaced-repetition'] },
    ],
    constraints: [
      { level: 'accommodation', forbid: ['wait_time'] },
      { level: 'assessment', forbid: ['confidence_buttons', 'fsrs_schedule'] },
    ],
    suggestions: [{ term: 'elicitation', source: 'class_insight' }],
    preferences: [{ term: 'learning-styles' }, { term: 'cognitive-conflict' }],
  };
  ok(code(await call('pedagogy.preview_plan', plan, 'x')) === 'state.not_found', 'an outsider previews nothing');
  ok(code(await call('pedagogy.preview_plan', plan, 'a')) === 'auth.forbidden', 'a learner does not preview a plan');
  const pv = await call('pedagogy.preview_plan', plan, 't');
  ok(code(pv) === 'ok', 'the teacher previews the plan: ' + code(pv));
  const d = pv.value?.data ?? { terms: [], moves: [], rejected: [] };
  const term = (axis, t) => d.terms.find(x => x.axis === axis && x.term === t);
  const moveOf = r => d.moves.find(m => m.rule === r);
  const rej = pred => d.rejected.filter(pred);
  ok(
    d.policy === 'school@1.1.0' && d.plan === 'lp_week1' && d.teacherChoicesKept === true,
    'the selector kept every choice of the teacher',
  );
  ok(
    term('technique', 'socratic-questioning')?.by === 'teacher' && term('technique', 'socratic-questioning')?.level === 'locked',
    'the locked technique stays, as the teacher’s',
  );
  ok(term('principle', 'metacognition')?.by === 'teacher', 'the locked principle stays');
  ok(
    rej(r => r.term === 'learning-styles' && r.teacher && r.code === 'myth').length === 1,
    'the teacher’s myth is refused with the code myth (never silently)',
  );
  ok(
    rej(r => r.term === 'learning-styles' && !r.teacher && r.code === 'myth' && r.from === 'learner_preference').length === 1,
    'the learner’s preference for a myth: myth',
  );
  ok(
    term('instructional-strategy', 'retrieval-based-learning')?.by === 'selector' &&
      term('instructional-strategy', 'spaced-repetition')?.source === 'policy',
    'the policy fills the restricted axis among the allowed terms',
  );
  ok(
    rej(r => r.term === 'cognitive-conflict' && r.code === 'outside_restricted' && r.by === 'restricted').length === 1,
    'a preference outside the teacher’s range: outside_restricted',
  );
  ok(
    rej(r => r.term === 'elicitation' && r.code === 'teacher_locked' && r.from === 'policy').length === 1,
    'a suggestion where the teacher locked: teacher_locked',
  );
  ok(
    !moveOf('wait_time') && rej(r => r.what === 'move' && r.rule === 'wait_time' && r.code === 'accommodation' && r.teacher).length === 1,
    'the learner’s accommodation outranks the lock, and says so (accommodation)',
  );
  ok(
    moveOf('confidence_buttons')?.term === 'metacognition' &&
      rej(r => r.what === 'constraint' && r.rule === 'confidence_buttons' && r.code === 'teacher_locked').length === 1,
    'the assessment yields to the teacher’s lock (teacher_locked)',
  );
  ok(
    !moveOf('fsrs_schedule') && rej(r => r.rule === 'fsrs_schedule' && r.code === 'assessment' && !r.teacher).length === 1,
    'the assessment outranks the selector’s fill (assessment)',
  );
  ok(
    moveOf('questions_before_explanations')?.level === 'locked' && moveOf('question_before_reveal')?.level === 'policy',
    'every move names its level and term',
  );
  ok(
    d.rejected.length > 0 && d.rejected.every(r => REASON_CODES.includes(r.code) && PRIORITY_LEVELS.includes(r.from)),
    'every rejection has a reason code',
  );
  const again = await call('pedagogy.preview_plan', plan, 't');
  ok(JSON.stringify(again.value?.data) === JSON.stringify(d), 'the same plan, the same decision (deterministic, nothing stored)');

  // an open axis with the teacher's pick, and a learner's preference: the pick stays; moves that exclude each other
  const open = {
    tenantId,
    policy: 'draft',
    choices: [{ axis: 'technique', mode: 'open', terms: [], chosen: ['socratic-questioning'] }],
    preferences: [{ term: 'demonstration' }],
  };
  const o = (await call('pedagogy.preview_plan', open, 't')).value?.data;
  ok(o?.policy === 'draft' && o.terms.length === 1 && o.terms[0].by === 'teacher', 'the open axis keeps the teacher’s pick');
  ok(
    o?.rejected.some(r => r.term === 'demonstration' && r.code === 'teacher_choice'),
    'the learner’s preference yields to the teacher’s choice (teacher_choice)',
  );
  const self = (await call('pedagogy.preview_plan', { ...open, policy: 'catalogue-defaults' }, 't')).value?.data;
  ok(self?.policy === 'catalogue-defaults' && self.teacherChoicesKept, 'the catalogue’s defaults by name');
  ok(
    rule(await call('pedagogy.preview_plan', { ...open, policy: 'noema-self-study@1.0.0' }, 't')) === 'use_catalogue_defaults',
    'noema-self-study@1.0.0 names the self-study session’s whole policy, not the catalogue’s defaults: one id, one meaning (S2-15)',
  );

  // 5. explanations: the term or the rule asked about, applied or rejected, with the codes
  const ex = (about, asker = 't') => call('pedagogy.explain_decision', { ...plan, ...about }, asker);
  const whyWait = (await ex({ rule: 'wait_time' })).value?.data;
  ok(
    whyWait?.decision === 'rejected' && whyWait.rejected[0]?.code === 'accommodation' && whyWait.about.rule === 'wait_time',
    'why no wait time: the accommodation',
  );
  const whySoc = (await ex({ term: 'socratic-questioning' })).value?.data;
  ok(
    whySoc?.decision === 'partly' &&
      whySoc.moves.some(m => m.rule === 'questions_before_explanations') &&
      whySoc.rejected.some(r => r.rule === 'wait_time' && r.code === 'accommodation'),
    'why socratic questioning: partly — its move kept, wait time removed by the accommodation',
  );
  const whyMyth = (await ex({ term: 'learning-styles' }, 'a')).value?.data;
  ok(
    whyMyth?.decision === 'rejected' && whyMyth.rejected.every(r => r.code === 'myth'),
    'a learner reads why their preference was refused',
  );
  ok(
    code(await ex({})) === 'input.constraint' && code(await ex({ term: 'scaffolding', rule: 'graded_hints' })) === 'input.constraint',
    'exactly one of term or rule',
  );

  // 6. the tenant switched off: its policy is read-only; switched on again, the data is still there
  const ten = (await call('org.get_tenant', { id: tenantId }, 'o')).value.data;
  ok(
    code(await call('org.update_tenant', { id: tenantId, revision: ten.revision, enabled: false }, 'o')) === 'ok',
    'the owner switches the institution features off',
  );
  ok(code(await save('o', { term: 'scaffolding', rules: ['graded_hints'] })) === 'auth.forbidden', 'switched off: no binding is saved');
  const ten2 = (await call('org.get_tenant', { id: tenantId }, 'o')).value.data;
  await call('org.update_tenant', { id: tenantId, revision: ten2.revision, enabled: true }, 'o');
  const back = (await call('pedagogy.list_bindings', { tenantId }, 't')).value?.data;
  ok(
    back?.bindings.filter(b => b.origin === 'tenant').length === 2 && back.published.length === 2,
    'switched on: the bindings and policies are kept',
  );

  // 6b. the policy's own switch (pedagogy.enabled, review S2-10): off, it is hidden from everyone — the owner too — and
  //     nothing is saved or published; on again, every binding and policy is there
  ok(code(await call('org.set_feature', { tenantId, feature: 'pedagogy', enabled: false }, 'o')) === 'ok', 'the owner switches the pedagogy policy off');
  ok(why(await save('o', { term: 'scaffolding', rules: ['graded_hints'] })) === 'switched_off', 'off: no binding is saved (switched_off)');
  ok(why(await call('pedagogy.list_bindings', { tenantId }, 'o')) === 'switched_off', 'off: the owner does not read the bindings either');
  ok(why(await call('pedagogy.preview_plan', { tenantId, choices: [] }, 't')) === 'switched_off', 'off: no preview');
  ok(code(await call('pedagogy.list_bindings', { tenantId }, 'zz')) === 'state.not_found', 'off: an outsider still finds no tenant');
  ok(code(await call('org.set_feature', { tenantId, feature: 'pedagogy', enabled: true }, 'o')) === 'ok', 'on again');
  const back2 = (await call('pedagogy.list_bindings', { tenantId }, 't')).value?.data;
  ok(back2?.bindings.filter(b => b.origin === 'tenant').length === 2 && back2.published.length === 2, 'on again: the bindings and policies are kept');

  // 7. a teacher's pick on an open axis against a suggestion whose move excludes its move (review S2-01): the
  //    teacher's move stays whatever the binding priorities, the suggestion's move is rejected with teacher_choice, and
  //    teacherChoicesKept and explain_decision say the truth
  const sw = await save('o', { term: 'worked-example', rules: ['explanation_first'], priority: 60 });
  ok(code(sw) === 'ok', 'the owner binds worked example to explanation_first (priority 60)');
  const clash = {
    tenantId,
    policy: 'draft',
    choices: [{ axis: 'technique', mode: 'open', terms: [], chosen: ['worked-example'] }],
    suggestions: [{ term: 'retrieval-based-learning', source: 'class_insight' }],
  };
  const cd = (await call('pedagogy.preview_plan', clash, 't')).value?.data;
  ok(
    cd?.moves.some(m => m.rule === 'explanation_first' && m.term === 'worked-example'),
    'the teacher’s open-axis pick keeps its move against a suggestion of a higher binding priority',
  );
  ok(
    cd?.terms.find(t => t.term === 'worked-example')?.level === 'restricted',
    'a teacher’s open-axis pick stands on the teacher’s level (restricted), above the policy',
  );
  ok(
    cd?.rejected.some(r => r.rule === 'question_before_reveal' && r.code === 'teacher_choice' && !r.teacher && r.from === 'policy'),
    'the suggestion’s excluding move is rejected with teacher_choice',
  );
  ok(cd?.teacherChoicesKept === true && !cd.rejected.some(r => r.teacher && r.what === 'move'), 'teacherChoicesKept, truthfully');
  const whyWe = (await call('pedagogy.explain_decision', { ...clash, term: 'worked-example' }, 't')).value?.data;
  ok(whyWe?.decision === 'applied' && whyWe.moves.some(m => m.rule === 'explanation_first'), 'explained: the teacher’s term applied');
  const whyRt = (await call('pedagogy.explain_decision', { ...clash, term: 'retrieval-based-learning' }, 't')).value?.data;
  ok(whyRt?.decision === 'partly', 'explained: the suggestion is in the plan only partly (one move rejected)');
  // an accommodation removes the teacher's move: shown to the teacher, and explained as rejected
  const acc = { ...clash, suggestions: [], constraints: [{ level: 'accommodation', forbid: ['explanation_first'] }] };
  const ad = (await call('pedagogy.preview_plan', acc, 't')).value?.data;
  ok(
    ad?.rejected.some(r => r.rule === 'explanation_first' && r.teacher && r.code === 'accommodation') && ad.teacherChoicesKept === true,
    'a higher level may remove the teacher’s move, and the teacher is shown it',
  );
  const whyAcc = (await call('pedagogy.explain_decision', { ...acc, term: 'worked-example' }, 't')).value?.data;
  ok(whyAcc?.decision === 'kept_without_moves', 'a chosen term whose every move was rejected is explained as kept_without_moves (in the plan, no move), not applied');


  ok(nested === 0, `no catalogue unit of work opens inside a tenancy one (S1-01): ${nested}`);
  console.log(fails ? `❌ pedagogy_policy: ${fails} failed, ${passes} passed` : `✅ pedagogy_policy: all ${passes} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
