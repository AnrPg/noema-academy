#!/usr/bin/env node
// Gate of plan PD2-PLAN (docs/adr/060): lesson plans with their pedagogy and the dimension check, over the operation bus,
// in memory, with the committed catalogue release (library/pedagogy/). A plan whose term requires an item dimension
// that its items do not cover shows a clear message: a stable code and its i18n key, worded in en, el, ru, de and fr
// (i18n/inst-plan). Publishing waits for a plan that passes its check and is a person's decision (an agent's call is
// refused); the class's learners read a plan only once it is published, and it never changes. Templates lock and
// restrict axes («Αυτομελέτη noema» among them) and a variant departs from them with its reason. Outcomes sit on an
// objective taxonomy with a level per dimension; a framework is imported once per name and version; maps and coverage.
// Pedagogy suggested from the class picture is a suggestion: nothing is applied. Every command emits its event.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));
const { IMF } = require(path.join(ROOT, 'tools/i18n/icu.js'));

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
  const { handlePedagogyOperations, catalogReader } = await src('features/pedagogy/application/catalog.ts');
  const { handleLessonPlanOperations } = await src('features/planning/application/lesson.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { memoryPedagogyCatalog, memoryPedagogyTx } = await src('adapters/memory/pedagogy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { CHECK_CODES } = await src('contracts/planning.ts');

  const D = (d, h = 10) => Date.UTC(2027, 2, d, h);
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
  const pedagogy = memoryPedagogyTx(memoryPedagogyCatalog(), outbox);
  const reader = catalogReader();
  handlePedagogyOperations(bus, { transact: pedagogy, now: clock, newId }, reader);
  // S1-01: the catalogue is never read inside a tenancy unit of work (each would hold a connection of the pool while
  // waiting for another, and a few calls at a time would starve it)
  let inside = 0;
  let nested = 0;
  const tracked = (person, work) => {
    inside++;
    return store.transact(person, work).finally(() => inside--);
  };
  const outside = uow => work => {
    if (inside > 0) nested++;
    return uow(work);
  };
  handleLessonPlanOperations(bus, { transact: tracked, catalog: outside(pedagogy), reader, now: clock, newId });
  handleFeatureSwitchOperations(bus, deps);

  const who = (id, kind = 'learner') => ({ principal: { id, kind, scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const call = (op, input, asker, kind) => bus.call(op, input, who(asker, kind));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const events = async type => (await outbox.pending(5000)).map(r => r.event).filter(e => e.type === `noema.plan.${type}.v1`);

  // the catalogue, as the platform operator imports it
  const dir = path.join(ROOT, 'library/pedagogy');
  const latest = fs.readdirSync(dir).filter(f => /^\d+\.\d+\.\d+\.json$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop();
  const release = JSON.parse(fs.readFileSync(path.join(dir, latest), 'utf8'));
  ok(code(await bus.call('pedagogy.import_release', { release }, { principal: { id: 'svc', kind: 'service', scopes: ['*'] } })) === 'ok', 'the catalogue is imported');
  const termName = id => release.terms.find(t => t.id === id).name.en;

  // a school: owner o, teacher t (Physics A), teacher u (Physics B); learners a–f in Physics A, x in Physics B
  const createdT = await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o');
  if (!createdT.ok) throw new Error(JSON.stringify(createdT.error));
  const tenantId = createdT.value.data.id;
  for (const p of ['t', 'u'])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: ['teacher'], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const classId = (await call('class.create_space', { tenantId, title: 'Physics A' }, 't')).value.data.id;
  const otherClass = (await call('class.create_space', { tenantId, title: 'Physics B' }, 'u')).value.data.id;
  const inv = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId }, 't')).value.data;
  const invB = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: otherClass }, 'u')).value.data;
  const L = ['a', 'b', 'c', 'd', 'e', 'f'];
  const enrol = {};
  for (const p of L) enrol[p] = (await call('enrol.accept_invitation', { code: inv.code }, p)).value.data.enrolmentId;
  ok(code(await call('enrol.accept_invitation', { code: invB.code }, 'x')) === 'ok', 'six learners join Physics A, x joins Physics B');

  /* 1 · the acceptance: a term that requires a dimension, items that do not cover it, a clear message */
  const phases = [
    {
      title: 'Warm up',
      minutes: 10,
      items: [
        { subject: 'phys', item: 'q1', dims: [{ dimension: 'cognitive-process', values: ['remember'] }] },
        { subject: 'phys', item: 'q2', dims: [] },
      ],
    },
    { title: 'Practise', minutes: 30, items: [{ subject: 'phys', item: 'q3', dims: [] }] },
  ];
  ok(why(await call('plan.create_lesson_plan', { tenantId, classId, title: 'Falling bodies', minutes: 45, phases }, 'a')) === 'not_allowed', 'a learner plans no lesson');
  ok(code(await call('plan.create_lesson_plan', { tenantId, classId, title: 'Falling bodies', minutes: 45, phases }, 'u')) === 'state.not_found', 'nor another class’s teacher (the class is not theirs to see)');
  const made = await call('plan.create_lesson_plan', { tenantId, classId, title: 'Falling bodies', subject: 'phys', minutes: 45, phases }, 't');
  ok(code(made) === 'ok' && made.value.data.status === 'draft' && made.value.data.release === release.version, 'the class’s teacher makes a draft, read in the newest release');
  const planId = made.value.data.id;
  let rev = made.value.data.revision;
  ok(made.value.receipt.events.length === 1 && (await events('LessonPlanCreated')).length === 1, 'LessonPlanCreated');
  const set = await call('plan.set_pedagogy', { tenantId, planId, revision: rev, axis: 'planning-model', terms: ['revised-bloom-taxonomy'] }, 't');
  ok(code(set) === 'ok' && (await events('PedagogySet')).length === 1, 'the plan names revised Bloom (PedagogySet)');
  rev = set.value.data.revision;

  const dims = await call('plan.check_dimensions', { tenantId, planId }, 't');
  ok(code(dims) === 'ok', 'the dimension check runs');
  const schema = dims.value.data.schema;
  ok(schema.some(s => s.dimension === 'cognitive-process' && s.required) && schema.some(s => s.dimension === 'knowledge-type' && !s.required), 'the term produces the item schema: a cognitive process required, a kind of knowledge asked for');
  const missing = dims.value.data.findings.find(f => f.code === 'dimension_missing' && f.params.dimension === 'cognitive-process');
  ok(!dims.value.data.covered && missing?.severity === 'error', 'a required dimension without coverage is an error');
  ok(missing?.key === 'inst.plan.check.dimension_missing' && CHECK_CODES.includes(missing.code), 'with a stable code and its i18n key');
  ok(missing?.params.count === 2 && missing.params.total === 3 && missing.params.items === 'q2, q3' && missing.path === '/phases/0/items/1', 'naming how many items lack it, which, and where');
  // the message, in every language of the plan
  const arb = loc => JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-plan', loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const cat = arb(loc);
    const msg = new IMF(cat[missing.key], loc).format(missing.params);
    ok(
      typeof cat[missing.key] === 'string' && msg.includes(termName('revised-bloom-taxonomy')) && msg.includes(missing.params.dimensionName) && msg.includes('q2, q3') && msg.includes('2'),
      `${loc}: “${msg}”`,
    );
    const absent = CHECK_CODES.filter(c => typeof cat[`inst.plan.check.${c}`] !== 'string');
    ok(absent.length === 0, `${loc}: every check code has its message (${absent.join(', ')})`);
  }
  if (process.env.VERBOSE) console.log('   en:', new IMF(arb('en')[missing.key], 'en').format(missing.params));
  const knowledge = dims.value.data.findings.find(f => f.code === 'dimension_too_few' && f.params.dimension === 'knowledge-type');
  ok(knowledge?.severity === 'warning', 'a dimension only asked for is a warning');
  // the same check for terms and items given (an assignment, a bank), without a plan
  const loose = await call('plan.check_dimensions', { terms: ['predict-observe-explain'], items: [{ subject: 'phys', item: 'q9', dims: [{ dimension: 'poe-phase', values: ['predict'] }] }] }, 't');
  ok(
    code(loose) === 'ok' && loose.value.data.findings.filter(f => f.code === 'dimension_value_uncovered').map(f => f.params.value).join() === 'observe,explain',
    'predict–observe–explain needs each of its phases: observe and explain are not covered',
  );
  ok(why(await call('plan.check_dimensions', { tenantId, planId, terms: [] }, 't')) === 'check_target', 'a plan, or terms and items: not both');

  // the lesson plan check and publishing wait for it
  const check = await call('plan.check_lesson_plan', { tenantId, planId }, 't');
  ok(code(check) === 'ok' && check.value.data.publishable === false && check.value.data.findings[0].severity === 'error', 'the plan check: errors first, not publishable');
  ok(check.value.data.findings.some(f => f.code === 'time_under') && check.value.data.findings.some(f => f.code === 'axis_open'), 'time and open axes are named too');
  const refused = await call('plan.publish_lesson_plan', { tenantId, planId, revision: rev }, 't');
  ok(why(refused) === 'check_failed' && refused.error.params.codes.includes('dimension_missing'), 'publishing waits until the check passes');
  ok(code(await call('plan.get_lesson_plan', { tenantId, planId }, 'a')) === 'state.not_found', 'its learners do not read a draft');

  // the items covered: the check passes
  const covered = phases.map(ph => ({
    ...ph,
    items: ph.items.map(i => ({ ...i, dims: [{ dimension: 'cognitive-process', values: [i.item === 'q1' ? 'remember' : 'apply'] }, { dimension: 'knowledge-type', values: ['conceptual'] }] })),
  }));
  ok(why(await call('plan.update_lesson_plan', { tenantId, planId, revision: rev + 1, phases: covered }, 't')) === 'state.stale_revision', 'a change from a stale revision is refused');
  const upd = await call('plan.update_lesson_plan', { tenantId, planId, revision: rev, phases: covered, minutes: 40 }, 't');
  ok(code(upd) === 'ok' && (await events('LessonPlanUpdated')).length === 1, 'the plan is updated (LessonPlanUpdated)');
  rev = upd.value.data.revision;
  const clean = (await call('plan.check_dimensions', { tenantId, planId }, 't')).value.data;
  ok(clean.covered && clean.findings.length === 0, 'every dimension covered: no finding');
  ok((await call('plan.check_lesson_plan', { tenantId, planId }, 't')).value.data.publishable, 'publishable');

  /* 2 · templates: locked and restricted axes, a variant with its reason */
  const tpl = await call('plan.list_templates', {}, 't');
  const self = tpl.value?.data.templates.find(t => t.id === 'noema-self-study');
  ok(self?.origin === 'noema' && self.name.el === 'Αυτομελέτη noema' && tpl.value.data.templates.length === release.templates.length + 1, 'the templates: «Αυτομελέτη noema» and the catalogue’s');
  // the template locks only what holds on every lesson; a conditional strategy (cognitive conflict needs a known
  // misconception) is allowed on its axis, never imposed (review S2-02, docs/adr/060)
  const ruleOf = axis => self.rules.find(r => r.axis === axis);
  ok(ruleOf('principle')?.mode === 'locked' && ruleOf('principle').terms.join() === 'metacognition', 'it locks metacognition, which holds on every lesson');
  const strat = ruleOf('instructional-strategy');
  ok(strat?.mode === 'restricted' && ['retrieval-based-learning', 'spaced-repetition', 'cognitive-conflict', 'interleaved-practice'].every(x => strat.terms.includes(x)), 'the self-study strategies are allowed, none imposed');
  ok(!self.rules.some(r => r.mode === 'locked' && r.terms.includes('cognitive-conflict')), 'cognitive conflict is never locked on every plan');
  ok(!ruleOf('technique') && !ruleOf('learning-theory'), 'technique and learning theory stay open (no one-term restriction)');
  const applied = await call('plan.apply_template', { tenantId, planId, revision: rev, templateId: 'noema-self-study' }, 't');
  ok(code(applied) === 'ok' && applied.value.data.set.includes('principle') && (await events('PedagogyTemplateApplied')).length === 1, 'the template is applied (PedagogyTemplateApplied)');
  rev = applied.value.data.plan.revision;
  ok(applied.value.data.plan.pedagogy.terms['planning-model']?.[0] === 'revised-bloom-taxonomy', 'an open axis keeps the teacher’s choice');
  const onTemplate = (await call('plan.check_lesson_plan', { tenantId, planId }, 't')).value.data;
  ok(onTemplate.publishable && !onTemplate.findings.some(f => f.params?.dimension === 'conflict-step'), 'on the default template, untagged items are publishable: no conflict step asked for ' + JSON.stringify(onTemplate.findings.filter(f => f.severity === 'error').map(f => f.code)));
  const lockedSet = await call('plan.set_pedagogy', { tenantId, planId, revision: rev, axis: 'principle', terms: ['chunking'] }, 't');
  ok(why(lockedSet) === 'template_locked', 'a locked axis is not chosen over the template');
  ok(why(await call('plan.set_pedagogy', { tenantId, planId, revision: rev, axis: 'instructional-strategy', terms: ['guided-discovery'] }, 't')) === 'template_restricted', 'on a restricted axis, only its terms');
  const myth = release.terms.find(t => t.axis === 'myth');
  ok(why(await call('plan.set_pedagogy', { tenantId, planId, revision: rev, axis: 'myth', terms: [myth.id] }, 't')) === 'term_myth', 'a myth is never chosen');
  ok(why(await call('plan.set_pedagogy', { tenantId, planId, revision: rev, axis: 'technique', terms: ['spaced-repetition'] }, 't')) === 'term_wrong_axis', 'a term on its own axis only');
  ok(why(await call('plan.declare_variant', { tenantId, planId, revision: rev, axis: 'delivery-mode', terms: [], reason: 'x' }, 't')) === 'axis_open', 'a variant departs from a rule the template has');
  // the teacher picks cognitive conflict for a lesson on a known misconception: now its three steps are asked for
  const conflict = await call('plan.set_pedagogy', { tenantId, planId, revision: rev, axis: 'instructional-strategy', terms: ['cognitive-conflict', 'retrieval-based-learning'] }, 't');
  ok(code(conflict) === 'ok', 'a conditional strategy is chosen on its axis, as the template allows');
  rev = conflict.value.data.revision;
  const conflictCheck = (await call('plan.check_lesson_plan', { tenantId, planId }, 't')).value.data;
  ok(conflictCheck.findings.filter(f => f.code === 'dimension_value_uncovered' && f.params.term === 'cognitive-conflict').length === 3 && !conflictCheck.publishable, 'chosen, cognitive conflict asks for its three steps from the items');
  const variant = await call(
    'plan.declare_variant',
    { tenantId, planId, revision: rev, axis: 'principle', terms: ['metacognition', 'desirable-difficulties'], reason: 'The class works through a planned desirable difficulty' },
    't',
  );
  ok(code(variant) === 'ok' && (await events('PedagogyVariantDeclared')).length === 1, 'a variant with its reason (PedagogyVariantDeclared)');
  rev = variant.value.data.revision;
  const poeSet = await call('plan.set_pedagogy', { tenantId, planId, revision: rev, axis: 'technique', terms: ['predict-observe-explain'] }, 't');
  ok(code(poeSet) === 'ok', 'an open axis: predict–observe–explain needs no variant');
  rev = poeSet.value.data.revision;
  const afterVariant = (await call('plan.check_lesson_plan', { tenantId, planId }, 't')).value.data;
  ok(afterVariant.findings.some(f => f.code === 'template_variant' && f.severity === 'info' && f.params.reason.startsWith('The class')), 'the check names the variant, not a fault');
  const poeGap = afterVariant.findings.find(f => f.code === 'dimension_value_uncovered' && f.params.term === 'predict-observe-explain');
  ok(poeGap?.severity === 'error' && !afterVariant.publishable, 'and the new term brings what it needs from the items (its phases)');
  // the items tagged with the three phases and the three conflict steps, one each
  let nth = 0;
  const poe = covered.map(ph => ({
    ...ph,
    items: ph.items.map(it => {
      const i = nth++;
      return {
        ...it,
        dims: [
          ...it.dims,
          { dimension: 'poe-phase', values: [['predict', 'observe', 'explain'][i]] },
          { dimension: 'conflict-step', values: [['elicit', 'discrepant-event', 'resolve'][i]] },
        ],
      };
    }),
  }));
  rev = (await call('plan.update_lesson_plan', { tenantId, planId, revision: rev, phases: poe }, 't')).value.data.revision;
  const ready = (await call('plan.check_lesson_plan', { tenantId, planId }, 't')).value.data;
  ok(ready.publishable, 'covered again: publishable ' + JSON.stringify(ready.findings.filter(f => f.severity === 'error').map(f => f.code)));

  /* 3 · publishing is a person's decision; learners read a published plan; it never changes */
  const byAgent = await call('plan.publish_lesson_plan', { tenantId, planId, revision: rev }, 't', 'agent');
  ok(why(byAgent) === 'person_publishes', 'an agent’s publish is refused');
  ok(why(await call('plan.publish_lesson_plan', { tenantId, planId, revision: rev }, 'u')) === 'state.not_found', 'another class’s teacher publishes nothing');
  const pub = await call('plan.publish_lesson_plan', { tenantId, planId, revision: rev }, 't');
  ok(code(pub) === 'ok' && pub.value.data.plan.status === 'published' && pub.value.data.plan.publishedBy === 't' && (await events('LessonPlanPublished')).length === 1, 'the teacher publishes it (LessonPlanPublished)');
  const again = await call('plan.publish_lesson_plan', { tenantId, planId, revision: rev }, 't');
  ok(code(again) === 'ok' && again.value.data.already && (await events('LessonPlanPublished')).length === 1, 'published again: the same answer, no second event');
  const readByLearner = await call('plan.get_lesson_plan', { tenantId, planId }, 'a');
  ok(code(readByLearner) === 'ok' && readByLearner.value.data.status === 'published', 'its learners read it now');
  ok(code(await call('plan.get_lesson_plan', { tenantId, planId }, 'x')) === 'state.not_found', 'not another class’s learner');
  ok(why(await call('plan.set_pedagogy', { tenantId, planId, revision: pub.value.data.plan.revision, axis: 'delivery-mode', terms: [] }, 't')) === 'published', 'a published plan never changes');

  /* 4 · outcomes on a taxonomy, a framework once, maps and coverage */
  const levels = [
    { dimension: 'cognitive-process', value: 'understand' },
    { dimension: 'knowledge-type', value: 'conceptual' },
  ];
  ok(why(await call('plan.define_outcome', { tenantId, text: 'X', taxonomy: 'revised-bloom-taxonomy', levels: [{ dimension: 'solo-level', value: 'relational' }] }, 't')) === 'level_dimension', 'a level along a dimension its taxonomy has');
  ok(why(await call('plan.define_outcome', { tenantId, text: 'X', taxonomy: 'revised-bloom-taxonomy', levels: [{ dimension: 'knowledge-type', value: 'conceptual' }] }, 't')) === 'level_missing', 'every level its taxonomy requires');
  ok(why(await call('plan.define_outcome', { tenantId, text: 'X', taxonomy: 'scaffolding' }, 't')) === 'taxonomy_unknown', 'a taxonomy of the sub-axis objective-taxonomy');
  ok(why(await call('plan.define_outcome', { tenantId, text: 'X' }, 'a')) === 'not_allowed', 'a learner defines none');
  const out = await call('plan.define_outcome', { tenantId, text: 'Explain why bodies fall together', subject: 'phys', taxonomy: 'revised-bloom-taxonomy', levels }, 't');
  ok(code(out) === 'ok' && out.value.data.release === release.version && (await events('OutcomeDefined')).length === 1, 'an outcome on revised Bloom (OutcomeDefined)');
  const outcomeId = out.value.data.id;
  const fw = {
    tenantId,
    name: 'Physics, lower secondary',
    version: '2024',
    outcomes: [
      { code: 'P.1', text: 'Describe motion with distance and time' },
      { code: 'P.2', text: 'Relate force and acceleration', taxonomy: 'solo-taxonomy', levels: [{ dimension: 'solo-level', value: 'relational' }] },
    ],
  };
  ok(why(await call('plan.import_framework', fw, 't')) === 'not_allowed', 'a teacher imports no framework');
  const imp = await call('plan.import_framework', fw, 'o');
  ok(code(imp) === 'ok' && imp.value.data.status === 'created' && imp.value.data.outcomes === 2, 'a manager imports a framework');
  const imp2 = await call('plan.import_framework', { ...fw, outcomes: [...fw.outcomes].reverse() }, 'o');
  ok(code(imp2) === 'ok' && imp2.value.data.status === 'unchanged' && (await events('FrameworkImported')).length === 1, 'the same framework again changes nothing and announces nothing');
  ok(why(await call('plan.import_framework', { ...fw, outcomes: fw.outcomes.slice(0, 1) }, 'o')) === 'version_taken', 'other content under a version kept is refused');
  ok(why(await call('plan.import_framework', { ...fw, version: '2025', outcomes: [fw.outcomes[0], fw.outcomes[0]] }, 'o')) === 'code_twice', 'a code once in a framework');
  const listed = (await call('plan.list_outcomes', { tenantId, frameworkId: imp.value.data.framework.id }, 'a')).value.data.outcomes;
  ok(listed.map(o => o.code).join() === 'P.1,P.2', 'any member reads the framework’s outcomes, by code');
  const fws = (await call('plan.list_frameworks', { tenantId }, 'a')).value?.data.frameworks ?? [];
  ok(fws.length === 1 && fws[0].id === imp.value.data.framework.id && fws[0].outcomes === 2, 'any member lists the frameworks (plan.list_frameworks)');
  const p2 = listed[1].id;
  const mapped = await call('plan.map_outcome', { tenantId, outcomeId: p2, subject: 'phys', item: 'q3' }, 't');
  ok(code(mapped) === 'ok' && (await events('OutcomeMapped')).length === 1, 'an outcome mapped to an item (OutcomeMapped)');
  ok(why(await call('plan.map_outcome', { tenantId, outcomeId: p2, subject: 'phys', item: 'q3' }, 't')) === 'map_twice', 'once');
  ok(code(await call('plan.map_outcome', { tenantId, outcomeId, target: p2 }, 't')) === 'ok', 'and aligned to an outcome of the framework');
  // a second plan serves the teacher's outcome
  const second = await call(
    'plan.create_lesson_plan',
    { tenantId, classId, title: 'Falling, again', minutes: 20, outcomes: [outcomeId], phases: [{ title: 'Drop two balls', minutes: 20, outcomes: [outcomeId] }] },
    't',
  );
  ok(code(second) === 'ok', 'a plan serves an outcome');
  ok(why(await call('plan.create_lesson_plan', { tenantId, title: 'X', minutes: 20, outcomes: ['lo_nothere01'] }, 't')) === 'outcome_unknown', 'only outcomes the tenant has');
  const cov = (await call('plan.get_outcome_coverage', { tenantId }, 't')).value.data;
  const row = id => cov.outcomes.find(r => r.outcome === id);
  ok(row(outcomeId).drafts === 1 && row(outcomeId).published === 0 && !row(outcomeId).covered && row(outcomeId).aligned.join() === p2, 'coverage: a draft does not cover an outcome yet');
  ok(row(p2).items === 1 && row(p2).covered && !row(listed[0].id).covered && cov.uncovered === 2, 'a mapped item covers one; the rest is uncovered');
  const secondRev = second.value.data.revision;
  ok(why(await call('plan.publish_lesson_plan', { tenantId, planId: second.value.data.id, revision: secondRev }, 't')) === 'ok', 'published (no items: no term needs any)');
  ok(row(outcomeId) && (await call('plan.get_outcome_coverage', { tenantId }, 't')).value.data.outcomes.find(r => r.outcome === outcomeId).covered, 'a published plan covers its outcome');

  /* 5 · suggestions from the class picture: never applied */
  now = D(3, 18);
  const terms = { subjects: ['phys'], types: ['answer.given'], detail: 'raw', from: '2027-03-01T00:00:00Z' };
  let k = 0;
  for (const p of L) {
    const sc = (await call('learn.set_share_contract', { tenantId, action: 'propose', enrolmentId: enrol[p], terms }, 't')).value.data;
    await call('iam.record_consent', { tenantId, learnerId: p, purpose: 'learning_data', textVersion: 'learning_data@2027-03-01' }, p);
    await call('learn.set_share_contract', { tenantId, action: 'accept', contractId: sc.id }, p);
    const t = D(2) + ++k;
    const ev = { eventId: `ev_${String(k).padStart(4, '0')}`, type: 'answer.given', subject: 'phys-s01', item: 'q2', day: '2027-03-02', hlc: `${String(t).padStart(15, '0')}-${String(k).padStart(5, '0')}-dev`, data: { ok: p === 'f', choice: p === 'f' ? 0 : 1 } };
    ok(code(await call('learn.share_events', { tenantId, contractId: sc.id, events: [ev] }, p)) === 'ok', `${p} shares an answer`);
  }
  const third = (await call('plan.create_lesson_plan', { tenantId, classId, title: 'Heat', minutes: 30 }, 't')).value.data;
  const sug = await call('pedagogy.suggest_from_class_data', { tenantId, classId, planId: third.id }, 't');
  ok(code(sug) === 'ok' && sug.value.data.applied === false && sug.value.receipt.events.length === 0, 'suggestions are read, nothing is applied, nothing announced');
  const named = sug.value.data.suggestions.map(s => `${s.reason}:${s.term}`);
  ok(named.includes('common_wrong_answer:cognitive-conflict') && named.includes('common_wrong_answer:predict-observe-explain'), 'five learners give the same wrong answer: cognitive conflict, predict–observe–explain ' + named.join(' '));
  ok(sug.value.data.suggestions.every(s => s.key.startsWith('inst.plan.suggest.') && typeof arb('el')[s.key] === 'string'), 'each with an i18n key, worded in every language');
  const untouched = (await call('plan.get_lesson_plan', { tenantId, planId: third.id }, 't')).value.data;
  ok(Object.keys(untouched.pedagogy.terms).length === 0 && untouched.revision === third.revision, 'the plan is as it was');
  ok(why(await call('pedagogy.suggest_from_class_data', { tenantId, classId }, 'a')) === 'not_allowed', 'a learner reads no suggestion from the class');
  const own = (await call('plan.create_lesson_plan', { tenantId, title: 'Mine', minutes: 30 }, 't')).value.data;
  ok(why(await call('pedagogy.suggest_from_class_data', { tenantId, classId, planId: own.id }, 't')) === 'other_class', 'S1-20: the class’s picture shapes a plan of that class only');
  ok(why(await call('pedagogy.suggest_from_class_data', { tenantId, classId }, 'u')) === 'state.not_found', 'nor another class’s teacher (the class is not theirs to see)');

  /* 6 · the switch per tenant: off, nothing is planned; its managers still read; the data stays */
  await store.transact('o', async tx => {
    const t = await tx.tenancy.getTenant(tenantId);
    await tx.tenancy.saveTenant({ ...t, enabled: false, updatedAt: now, revision: t.revision + 1 }, t.revision);
  });
  ok(why(await call('plan.create_lesson_plan', { tenantId, title: 'Off', minutes: 10 }, 't')) === 'tenant_suspended', 'switched off: no plan is made');
  ok(code(await call('plan.list_lesson_plans', { tenantId }, 'o')) === 'ok' && (await call('plan.list_lesson_plans', { tenantId }, 'o')).value.data.plans.length === 4, 'its managers still read the plans (with t’s own plan of no class)');
  // S1-06: a page at a time
  const pg1 = (await call('plan.list_lesson_plans', { tenantId, limit: 3 }, 'o')).value.data;
  const pg2 = (await call('plan.list_lesson_plans', { tenantId, limit: 3, cursor: pg1.next }, 'o')).value.data;
  ok(pg1.plans.length === 3 && typeof pg1.next === 'string' && pg2.plans.length === 1 && pg2.next === undefined, 'S1-06: the plans a page at a time (next: the cursor)');
  ok(new Set([...pg1.plans, ...pg2.plans].map(p => p.id)).size === 4, 'S1-06: each plan once over the pages');
  ok(code(await call('plan.list_lesson_plans', { tenantId, cursor: 'nonsense' }, 'o')) === 'input.invalid', 'S1-06: a cursor not of the list is refused');
  const o1 = (await call('plan.list_outcomes', { tenantId, limit: 1 }, 'o')).value.data;
  const o2 = (await call('plan.list_outcomes', { tenantId, limit: 200, cursor: o1.next }, 'o')).value.data;
  const oall = (await call('plan.list_outcomes', { tenantId, limit: 200 }, 'o')).value.data;
  ok(o1.outcomes.length === 1 && [...o1.outcomes, ...o2.outcomes].map(o => o.id).join() === oall.outcomes.map(o => o.id).join(), 'S1-06: the outcomes a page at a time');

  /* 7 · lesson planning's own switch (plan.enabled, review S2-10): off, it is hidden from everyone — managers too —
     and nothing is planned; the data stays and is all there when it is on again */
  await store.transact('o', async tx => {
    const t = await tx.tenancy.getTenant(tenantId);
    await tx.tenancy.saveTenant({ ...t, enabled: true, updatedAt: now, revision: t.revision + 1 }, t.revision);
  });
  ok(why(await call('org.set_feature', { tenantId, feature: 'plan', enabled: false }, 't')) === 'auth.forbidden', 'a teacher does not switch lesson planning');
  const planOff = await call('org.set_feature', { tenantId, feature: 'plan', enabled: false }, 'o');
  ok(code(planOff) === 'ok' && planOff.value.receipt.events.length === 1, 'the owner switches lesson planning off (SettingChanged)');
  const settingEv = (await outbox.pending(5000)).map(r => r.event).find(e => e.id === planOff.value.receipt.events[0]);
  ok(settingEv?.data.key === 'plan.enabled' && settingEv.data.value === false && settingEv.data.level === 'tenant', 'its event names the setting plan.enabled');
  ok(why(await call('plan.create_lesson_plan', { tenantId, title: 'Hidden', minutes: 10 }, 't')) === 'switched_off', 'off: no plan is made (switched_off)');
  ok(why(await call('plan.list_lesson_plans', { tenantId }, 'o')) === 'switched_off', 'off: a manager does not read the plans either');
  ok(why(await call('plan.get_outcome_coverage', { tenantId }, 't')) === 'switched_off', 'off: nor the coverage');
  ok(why(await call('plan.define_outcome', { tenantId, text: 'Hidden' }, 't')) === 'switched_off', 'off: no outcome is defined');
  ok(why(await call('pedagogy.suggest_from_class_data', { tenantId, classId }, 't')) === 'switched_off', 'off: no suggestion from class data');
  ok(code(await call('plan.list_lesson_plans', { tenantId }, 'zz')) === 'state.not_found', 'off: an outsider still finds no tenant');
  ok((await store.transact('o', tx => tx.audit.search(tenantId, { limit: 1000 }))).some(r => r.action === 'plan.create_lesson_plan' && r.outcome === 'denied' && r.reasons.join() === 'switched_off'), 'a refusal while off is audited');
  ok(code(await call('org.set_feature', { tenantId, feature: 'plan', enabled: true }, 'o')) === 'ok', 'on again');
  ok((await call('plan.list_lesson_plans', { tenantId }, 'o')).value?.data.plans.length === 4, 'on again: every plan is there');

  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 1000 }));
  ok(audit.some(r => r.action === 'plan.publish_lesson_plan' && r.outcome === 'denied' && r.reasons.join() === 'person_publishes'), 'the refused publish is audited');

  ok(nested === 0, `no catalogue unit of work opens inside a tenancy one (S1-01): ${nested}`);
  console.log(`dimension_check: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
