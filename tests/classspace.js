#!/usr/bin/env node
// Gate of plan C4-SPACE (docs/adr/018): a class space over the operation bus, in memory. A learner sees only the classes
// they are enrolled in (through an invitation that names the class); a Roadmap attached to a class reaches its learners'
// library (class.get_space lists it for them); only its teachers and the tenant's managers post and attach; its stream
// is read newest first in pages, its pinned posts on top. Every change and refusal is in the audit log.
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = f => import(path.join(ROOT, 'src', f));

let fails = 0, passes = 0;
const ok = (cond, what) => {
  if (cond) passes++;
  else { fails++; console.log('  ❌ ' + what); }
};

(async () => {
  const { defaultRegistry } = await src('contracts/operations/index.ts');
  const { createOperationBus } = await src('features/platform/application/operation-bus.ts');
  const { handleTenancyOperations } = await src('features/org/application/tenancy.ts');
  const { handleAuditOperations } = await src('features/compliance/application/audit.ts');
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');

  let now = Date.UTC(2026, 11, 23, 10);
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
  handleInvitationOperations(bus, { ...deps, random: k => require('crypto').randomBytes(k) });
  handleClassroomOperations(bus, deps);
  const SC = ['org:read', 'org:write', 'audit:read', 'audit:write', 'enrol:read', 'enrol:write', 'class:read', 'class:write'];
  const who = id => ({ principal: { id, kind: 'learner', scopes: SC }, correlationId: 'corr-' + id });
  const call = (op, input, asker) => bus.call(op, input, who(asker));
  const code = r => (r.ok ? 'ok' : r.error.code);
  const reason = r => (r.ok ? '' : r.error.params?.reason ?? r.error.params?.rule ?? '');

  // a tutoring practice: owner o, teachers t and u; learners l (t's class) and m (u's class) join through invitations; x is outside
  const tenantId = (await call('org.create_tenant', { kind: 'tutor', name: 'Lessons', country: 'GR' }, 'o')).value.data.id;
  for (const [p, role] of [['t', 'teacher'], ['u', 'teacher'], ['s', 'staff']])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await call('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');

  // who makes a class
  ok(reason(await call('class.create_space', { tenantId, title: 'Mine' }, 's')) === 'not_allowed', 'staff make no class');
  ok(code(await call('class.create_space', { tenantId, title: 'Mine' }, 'x')) === 'state.not_found', 'someone outside learns nothing');
  ok(reason(await call('class.create_space', { tenantId, title: 'Mine', unitId: 'u1' }, 't')) === 'no_units', 'a one-level practice has no units');
  const made = await call('class.create_space', { tenantId, title: 'Physics A' }, 't');
  ok(code(made) === 'ok' && made.value.receipt.events.length === 1 && made.value.data.teacher, 't makes a class and teaches it (ClassSpaceCreated)');
  const physics = made.value.data;
  ok(physics.id.startsWith('cl_') && physics.vaultFolder === `classes/${tenantId}/${physics.id}`, 'with its vault folder');
  const chemistry = (await call('class.create_space', { tenantId, title: 'Chemistry B' }, 'u')).value.data;

  // joining a class: an invitation that names it, made by its teacher (or a manager)
  ok(code(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: chemistry.id }, 't')) === 'state.not_found', 't does not invite into u’s class (which t cannot see)');
  ok(code(await call('enrol.create_invitation', { tenantId, role: 'learner', classId: 'cl_nosuch1' }, 't')) === 'state.not_found', 'nor into a class that does not exist');
  const pi = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: physics.id }, 't')).value.data;
  const ci = (await call('enrol.create_invitation', { tenantId, role: 'learner', classId: chemistry.id }, 'o')).value.data;
  ok(pi.classId === physics.id && ci.classId === chemistry.id, 'the teacher and the owner invite into a class');
  ok(code(await call('enrol.accept_invitation', { code: pi.code }, 'l')) === 'ok' && code(await call('enrol.accept_invitation', { code: ci.code }, 'm')) === 'ok', 'l and m join');

  // a learner sees only their classes
  const ls = (await call('class.list_spaces', { tenantId }, 'l')).value.data.spaces;
  ok(ls.length === 1 && ls[0].id === physics.id && !ls[0].teacher, 'l sees Physics A only, as a learner');
  ok(code(await call('class.get_space', { tenantId, classId: chemistry.id }, 'l')) === 'state.not_found', 'Chemistry B does not exist for l');
  ok(code(await call('class.get_stream', { tenantId, classId: chemistry.id }, 'l')) === 'state.not_found', '… nor its stream');
  ok((await call('class.list_spaces', { tenantId }, 'o')).value.data.spaces.length === 2, 'the owner sees every class');
  ok(code(await call('class.list_spaces', { tenantId }, 'x')) === 'state.not_found', 'someone outside sees none');

  // the stream
  ok(reason(await call('class.post', { tenantId, classId: physics.id, body: 'Hi all' }, 'l')) === 'not_allowed', 'a learner does not post');
  ok(code(await call('class.post', { tenantId, classId: physics.id, body: 'Hi all' }, 'u')) === 'state.not_found', 'another class’s teacher does not see it to post');
  const pinned = await call('class.post', { tenantId, classId: physics.id, body: 'Rules of the lab', pinned: true, attachments: [{ kind: 'link', ref: 'https://example.org/lab', title: 'Lab rules' }] }, 't');
  ok(code(pinned) === 'ok' && pinned.value.receipt.events.length === 1, 't posts (ClassPostCreated)');
  for (let k = 1; k <= 25; k++) {
    now += 1000;
    await call('class.post', { tenantId, classId: physics.id, body: `Note ${k}` }, k % 5 ? 't' : 'o');
  }
  const page1 = (await call('class.get_stream', { tenantId, classId: physics.id, limit: 10 }, 'l')).value.data;
  ok(page1.posts.length === 10 && page1.posts[0].body === 'Note 25' && page1.pinned.length === 1 && page1.pinned[0].body === 'Rules of the lab' && page1.next, 'l reads the newest 10, the pinned post on top');
  const page2 = (await call('class.get_stream', { tenantId, classId: physics.id, limit: 10, cursor: page1.next }, 'l')).value.data;
  const page3 = (await call('class.get_stream', { tenantId, classId: physics.id, limit: 10, cursor: page2.next }, 'l')).value.data;
  ok(page2.posts[0].body === 'Note 15' && !('pinned' in page2) && page3.posts.length === 6 && !page3.next, 'and the rest in pages, 26 in all');

  // material: a Roadmap attached reaches the class's learners
  ok(reason(await call('class.attach_roadmap', { tenantId, classId: physics.id, roadmapId: 'cmech1', title: 'Mechanics' }, 'l')) === 'not_allowed', 'a learner attaches nothing');
  const att = await call('class.attach_roadmap', { tenantId, classId: physics.id, roadmapId: 'cmech1', title: 'Mechanics' }, 't');
  ok(code(att) === 'ok' && !att.value.data.already && att.value.receipt.events.length === 1, 't attaches a Roadmap (ClassRoadmapAttached)');
  const again = await call('class.attach_roadmap', { tenantId, classId: physics.id, roadmapId: 'cmech1', title: 'Mechanics' }, 'o');
  ok(code(again) === 'ok' && again.value.data.already && again.value.receipt.events[0] === att.value.receipt.events[0] && again.value.data.roadmap.attachedBy === 't', 'again: attached once, the same event');
  const lview = (await call('class.get_space', { tenantId, classId: physics.id }, 'l')).value.data;
  ok(lview.roadmaps.length === 1 && lview.roadmaps[0].roadmapId === 'cmech1', 'the Roadmap reaches l’s library (class.get_space)');
  ok(lview.members.length === 1 && lview.members[0].personId === 'l', 'l sees only themselves among the members');
  const tview = (await call('class.get_space', { tenantId, classId: physics.id }, 't')).value.data;
  ok(tview.members.map(x => x.personId).join() === 'l' && tview.space.teacher, 't sees the class’s learners');
  ok((await call('class.get_space', { tenantId, classId: chemistry.id }, 'm')).value.data.roadmaps.length === 0, 'm’s class has no Roadmap');

  // attached again: no second event is written
  const attachedEvents = (await outbox.pending(500)).filter(row => row.event.type === 'noema.class.ClassRoadmapAttached.v1');
  ok(attachedEvents.length === 1, 'one ClassRoadmapAttached in the outbox');

  // nobody writes in classes while their erasure is open
  await store.transact('o', tx => tx.retention.requestErasure({ id: 'er_t', tenantId, subjectId: 't', requestedBy: 'o', status: 'requested', createdAt: now, finishedAt: null }));
  ok(reason(await call('class.post', { tenantId, classId: physics.id, body: 'Late note' }, 't')) === 'erasing', 't, being erased, posts nothing');
  ok(reason(await call('class.create_space', { tenantId, title: 'Another' }, 't')) === 'erasing', '… nor makes a class');
  ok(reason(await call('class.attach_roadmap', { tenantId, classId: physics.id, roadmapId: 'cother1', title: 'Other' }, 't')) === 'erasing', '… nor attaches');
  ok(code(await call('class.post', { tenantId, classId: physics.id, body: 'Owner note' }, 'o')) === 'ok', 'the owner still posts');

  // a tenant switched off: its classes are read by its managers only
  await store.transact('o', async tx => {
    const t = await tx.tenancy.getTenant(tenantId);
    return tx.tenancy.saveTenant({ ...t, enabled: false, revision: t.revision + 1 }, t.revision);
  });
  ok(reason(await call('class.list_spaces', { tenantId }, 'l')) === 'tenant_suspended', 'l reads no class of a switched-off practice');
  ok(reason(await call('class.get_space', { tenantId, classId: physics.id }, 'l')) === 'tenant_suspended' && reason(await call('class.get_stream', { tenantId, classId: physics.id }, 'l')) === 'tenant_suspended', '… nor a class or its stream');
  ok(code(await call('class.get_stream', { tenantId, classId: physics.id }, 'o')) === 'ok', 'the owner still does');

  // events and the audit log
  const types = (await outbox.pending(500)).map(row => row.event.type);
  ok(types.filter(t => t === 'noema.class.ClassRoadmapAttached.v1').length === 1 && types.filter(t => t === 'noema.class.ClassPostCreated.v1').length === 27 && types.filter(t => t === 'noema.class.ClassSpaceCreated.v1').length === 2, 'one event per class, post and attachment');
  const log = (await call('audit.search', { tenantId, limit: 500 }, 'o')).value.data.entries.map(e => `${e.action}:${e.outcome}`);
  for (const want of ['class.create_space:ok', 'class.create_space:denied', 'class.post:ok', 'class.post:denied', 'class.attach_roadmap:ok', 'class.attach_roadmap:denied', 'enrol.create_invitation:denied'])
    ok(log.includes(want), `audited: ${want}`);
  ok((await call('audit.verify_chain', { tenantId }, 'o')).value.data.ok, 'the audit chain holds');

  console.log(fails ? `${fails} FAILED (${passes} passed)` : `ALL PASSED (${passes} checks)`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
