#!/usr/bin/env node
// Gate of plan S1-CLS (docs/adr/081): a class at work over the operation bus, in memory. A live lesson with 30 devices
// keeps one shared state: every device reads the same question and the same version, its answers arrive on the
// teacher's board, a device that has the version hears "unchanged", the 31st device is refused; the counts reach the
// learners only once revealed. Groups by hand and proposed from the gradebook, each with its reason. A video link to an
// outside meeting app. Attendance: marks, a QR check-in whose code changes every 30 s, a guardian's excuse that turns an
// absence into excused, a summary per learner and class. A head of the department above the class reads it all and
// changes nothing; a class created in a unit is placed in the tree. The tenant's switch `lessons`. Every command emits
// its event and is audited; every rule has its words in five languages.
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
  const { handleDpaOperations } = await src('features/compliance/application/dpa.ts');
  const { handleInvitationOperations } = await src('features/enrolment/application/invitations.ts');
  const { handleClassroomOperations } = await src('features/classroom/application/spaces.ts');
  const { handleLessonOperations } = await src('features/classroom/application/lessons.ts');
  const { handleFeatureSwitchOperations } = await src('features/org/application/features.ts');
  const { handleUnitRoleOperations } = await src('features/identity/application/unit-roles.ts');
  const { handleSchoolOperations } = await src('features/org/application/school.ts');
  const { fixedDns } = await src('adapters/dns/fixed-dns.ts');
  const { memoryOutbox } = await src('adapters/memory/dispatch.ts');
  const { memoryTenancy } = await src('adapters/memory/tenancy.ts');
  const { PERSON_SCOPES } = await src('contracts/scopes.ts');
  const { LESSON_RULES, MAX_LIVE_DEVICES, GROUP_REASONS } = await src('contracts/lessons.ts');

  const D = (m, d, h = 10, min = 0) => Date.UTC(2027, m - 1, d, h, min);
  let now = D(1, 11, 7);
  let n = 0;
  const clock = () => now;
  const newId = () => `id${String(++n).padStart(6, '0')}`;
  const outbox = memoryOutbox(clock);
  const store = memoryTenancy(outbox);
  const deps = { transact: store.transact, now: clock, newId };
  const random = k => require('crypto').randomBytes(k);
  const hmac = async (key, msg) => require('crypto').createHmac('sha256', Buffer.from(key, 'hex')).update(msg).digest('hex');
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: clock }, newId: () => `op${++n}` });
  handleTenancyOperations(bus, deps);
  handleDpaOperations(bus, deps);
  handleInvitationOperations(bus, { ...deps, random });
  handleClassroomOperations(bus, deps);
  handleFeatureSwitchOperations(bus, deps);
  handleUnitRoleOperations(bus, deps);
  handleSchoolOperations(bus, { ...deps, random, dns: fixedDns() });
  handleLessonOperations(bus, { ...deps, random, hmac });

  const who = id => ({ principal: { id, kind: 'person', scopes: PERSON_SCOPES }, correlationId: `corr-${id}-${++n}` });
  const commands = new Set(defaultRegistry().list().filter(d => d.kind === 'command').map(d => d.name));
  const emitted = new Map();
  const run = async (op, input, asker) => {
    const r = await bus.call(op, input, who(asker));
    if (r.ok && commands.has(op) && r.value.receipt.events.length) emitted.set(op, (emitted.get(op) ?? 0) + r.value.receipt.events.length);
    return r;
  };
  const data = r => (r.ok ? r.value.data : null);
  const code = r => (r.ok ? 'ok' : r.error.code);
  const why = r => (r.ok ? 'ok' : (r.error.params?.rule ?? r.error.params?.reason ?? r.error.code));
  const all = async () => (await outbox.pending(100000)).map(r => r.event);

  /* a school: o owns it; t teaches 9A; h heads the maths department above it; u teaches elsewhere; g is a guardian of
     l01; l01…l31 learn in 9A */
  const tenantId = 'tn_lessons1';
  await store.transact('o', tx =>
    tx.tenancy.createTenant(
      { id: tenantId, kind: 'school', name: 'Lyceum', country: 'GR', status: 'active', enabled: true, maxMembers: 3000, structure: 'units', createdBy: 'o', createdAt: now, updatedAt: now, revision: 1 },
      { tenantId, personId: 'o', roles: ['owner', 'admin'], status: 'active', createdAt: now, updatedAt: now },
    ),
  );
  const LEARNERS = Array.from({ length: MAX_LIVE_DEVICES + 1 }, (_, i) => `l${String(i + 1).padStart(2, '0')}`);
  for (const [p, role] of [['t', 'teacher'], ['h', 'teacher'], ['u', 'teacher'], ['g', 'guardian'], ...LEARNERS.map(l => [l, 'learner'])])
    await store.transact('o', tx => tx.tenancy.addMembership({ tenantId, personId: p, roles: [role], status: 'active', createdAt: now, updatedAt: now }));
  await run('audit.sign_dpa', { tenantId, textVersion: 'dpa@2026-12-23', signerName: 'O', signerRole: 'Owner' }, 'o');
  const root = data(await run('org.create_unit', { tenantId, kind: 'school', name: 'Lyceum' }, 'o'));
  const maths = data(await run('org.create_unit', { tenantId, parentId: root.id, kind: 'department', name: 'Maths' }, 'o'));
  await run('iam.assign_role', { tenantId, unitId: maths.id, personId: 'h', role: 'admin' }, 'o');

  /* 0 · one place for a class's unit: a class made in a unit is placed in the tree */
  ok(code(await run('class.create_space', { tenantId, title: '9A maths', unitId: maths.id }, 't')) === 'auth.forbidden', 'a teacher with no role in the unit places no class there');
  const space = data(await run('class.create_space', { tenantId, title: '9A maths', unitId: maths.id }, 'o'));
  ok(space?.unitId, 'the owner makes 9A in maths: it has its own unit');
  const cls = space.id;
  const tree = data(await run('org.get_tree', { tenantId }, 'o'));
  ok(tree.units.some(u => u.kind === 'class' && u.classId === cls && u.id === space.unitId), 'the class’s unit is in the tree, under maths');
  ok((await all()).some(e => e.type === 'noema.org.OrgUnitCreated.v1' && e.data.classId === cls), 'its unit’s event is written with the class');
  // t teaches it (a co-teacher), the learners join
  await run('class.add_coteacher', { tenantId, classId: cls, personId: 't' }, 'o');
  const inv = data(await run('enrol.create_invitation', { tenantId, role: 'learner', classId: cls, maxUses: 40 }, 't'));
  for (const l of LEARNERS) await run('enrol.accept_invitation', { code: inv.code }, l);
  ok((data(await run('class.get_space', { tenantId, classId: cls }, 't'))?.members ?? []).filter(m => m.role === 'learner').length === LEARNERS.length, `${LEARNERS.length} learners in 9A`);
  await store.transact('o', tx => tx.access.addRelation({ tenantId, subjectId: 'g', relation: 'guardian_of', objectId: 'l01', createdBy: 'o', createdAt: now }));

  /* 1 · the live lesson: 30 devices, one shared state */
  const vlink = data(await run('class.attach_video_link', { tenantId, classId: cls, url: 'https://meet.google.com/abc-defg-hij' }, 't'));
  ok(vlink?.provider === 'meet' && vlink.standing, 'a standing link to an outside meeting app (Meet)');
  ok(why(await run('class.attach_video_link', { tenantId, classId: cls, url: 'http://zoom.us/j/1' }, 't')) === 'video_url', 'only an https address');
  ok(why(await run('class.attach_video_link', { tenantId, classId: cls, url: 'https://zoom.us/j/2' }, 't')) === 'video_standing', 'one standing link a class');
  const dated = data(await run('class.attach_video_link', { tenantId, classId: cls, url: 'https://zoom.us/j/3', from: new Date(D(1, 12, 9)).toISOString(), to: new Date(D(1, 12, 10)).toISOString() }, 't'));
  ok(dated?.provider === 'zoom' && !dated.standing, 'a lesson’s own Zoom link');
  ok(why(await run('class.attach_video_link', { tenantId, classId: cls, url: 'https://zoom.us/j/4', from: new Date(D(1, 12, 9)).toISOString(), to: new Date(D(1, 13, 9)).toISOString() }, 't')) === 'video_span', 'a meeting of 24 hours is refused');
  ok(data(await run('class.list_video_links', { tenantId, classId: cls }, 'l05'))?.links.length === 2, 'a learner sees the class’s links');
  ok(code(await run('class.attach_video_link', { tenantId, classId: cls, url: 'https://meet.google.com/x' }, 'l05')) === 'auth.forbidden', 'a learner attaches none');

  const live = data(await run('class.start_live', { tenantId, classId: cls, videoLinkId: vlink.id }, 't'));
  ok(/^\d{6}$/.test(live?.joinCode ?? '') && live.maxDevices === 30, 'a live lesson starts with a six-digit join code, for 30 devices');
  ok(why(await run('class.start_live', { tenantId, classId: cls }, 't')) === 'live_running', 'one live lesson a class at a time');
  const info = data(await run('class.get_join_info', { tenantId, code: live.joinCode }, 'l07'));
  ok(info?.live && info.sessionId === live.sessionId && info.video?.url === vlink.url, 'a learner finds it by its code, with the link for those at home');
  ok(data(await run('class.get_join_info', { tenantId, code: live.joinCode }, 'u'))?.live === false, 'another class’s teacher does not');
  const S = live.sessionId;
  const devices = LEARNERS.slice(0, MAX_LIVE_DEVICES);
  const joins = await Promise.all(devices.map(l => run('class.join_live', { tenantId, sessionId: S }, l)));
  ok(joins.every(r => r.ok), `${MAX_LIVE_DEVICES} devices join at once`);
  ok(why(await run('class.join_live', { tenantId, sessionId: S }, LEARNERS[MAX_LIVE_DEVICES])) === 'live_full', 'the 31st device is refused (live_full)');
  ok((await run('class.join_live', { tenantId, sessionId: S }, 'l01')).value?.reasons.some(x => x.code === 'noop') === true, 'joining again changes nothing');
  ok(why(await run('class.join_live', { tenantId, sessionId: S }, 't')) === 'not_learner', 'a teacher does not join as a device');

  ok(why(await run('class.push_question', { tenantId, sessionId: S, kind: 'choice', prompt: 'Which?', options: ['a'] }, 't')) === 'question_options', 'a choice needs two options at least');
  ok(why(await run('class.push_question', { tenantId, sessionId: S, kind: 'text', prompt: 'Why?', correct: 1 }, 't')) === 'question_correct', 'a text has no right answer');
  ok(code(await run('class.push_question', { tenantId, sessionId: S, kind: 'choice', prompt: 'Which?', options: ['a', 'b'] }, 'l03')) === 'auth.forbidden', 'a learner sends no question');
  const q1 = data(await run('class.push_question', { tenantId, sessionId: S, kind: 'choice', prompt: 'Which is a prime?', options: ['9', '11', '15'], correct: 1 }, 't'));
  const Q = q1.question.id;
  // every device reads the same state
  const boards = await Promise.all(devices.map(l => run('class.get_live_board', { tenantId, sessionId: S }, l)));
  const versions = new Set(boards.map(b => data(b)?.version));
  ok(boards.every(b => b.ok && data(b).question?.id === Q && data(b).question.state === 'open'), 'every one of the 30 devices shows the same open question');
  ok(versions.size === 1 && [...versions][0] === q1.version, 'and the same version as the teacher’s board');
  ok(boards.every(b => data(b).correct === undefined && data(b).question.correct === undefined && data(b).counts === undefined), 'no device sees the right answer or the counts while it is open');
  ok(data(boards[0]).pollMs === 1000, 'devices ask again every second while a question is open');
  ok(data(await run('class.get_live_board', { tenantId, sessionId: S, since: q1.version }, 'l09'))?.unchanged === true, 'a device that has the version hears “unchanged”');
  // the answers arrive, all at once
  const answers = await Promise.all(devices.map((l, i) => run('class.submit_live_answer', { tenantId, sessionId: S, questionId: Q, answer: i < 20 ? '1' : i < 25 ? '0' : '2' }, l)));
  ok(answers.every(r => r.ok), 'the 30 answers arrive');
  ok(why(await run('class.submit_live_answer', { tenantId, sessionId: S, questionId: Q, answer: '7' }, 'l02')) === 'answer_kind', 'an option that does not exist is refused');
  ok(why(await run('class.submit_live_answer', { tenantId, sessionId: S, questionId: Q, answer: '1' }, LEARNERS[MAX_LIVE_DEVICES])) === 'live_not_joined', 'a device that has not joined does not answer');
  await run('class.submit_live_answer', { tenantId, sessionId: S, questionId: Q, answer: '1' }, 'l30'); // changes its answer
  const tb = data(await run('class.get_live_board', { tenantId, sessionId: S }, 't'));
  ok(tb.answered === 30 && tb.answers.length === 30 && tb.waiting.length === 0, 'the teacher sees 30 answers arrive, nobody waiting');
  ok(JSON.stringify(tb.counts) === JSON.stringify([{ answer: '0', count: 5, right: false }, { answer: '1', count: 21, right: true }, { answer: '2', count: 4, right: false }]), 'the counts, the last answer of each device counting: ' + JSON.stringify(tb.counts));
  ok(tb.notJoined.length === 1 && tb.notJoined[0] === LEARNERS[MAX_LIVE_DEVICES], 'and who has not joined');
  const hb = data(await run('class.get_live_board', { tenantId, sessionId: S }, 'h'));
  ok(hb?.answered === 30, 'the head of department sees the board too');
  ok(code(await run('class.close_question', { tenantId, sessionId: S, questionId: Q, state: 'revealed' }, 'h')) === 'auth.forbidden', 'and runs nothing in it');
  const lb = data(await run('class.get_live_board', { tenantId, sessionId: S }, 'l02'));
  ok(lb.myAnswer?.answer === '1' && lb.answers === undefined && lb.counts === undefined, 'a learner sees their own answer, not the others’');
  const rv = data(await run('class.close_question', { tenantId, sessionId: S, questionId: Q, state: 'revealed' }, 't'));
  ok(rv.question.state === 'revealed', 'the teacher reveals the answers');
  const after = await Promise.all(devices.map(l => run('class.get_live_board', { tenantId, sessionId: S }, l)));
  ok(new Set(after.map(b => data(b).version)).size === 1 && data(after[0]).version === rv.version, 'every device moves to the same new version');
  ok(after.every(b => data(b).counts?.length === 3 && data(b).question.correct === '1'), 'and sees the counts and the right answer');
  ok(data(after[1]).myAnswer.right === true && data(after[24]).myAnswer.right === false, 'each learner learns whether they were right');
  ok(why(await run('class.close_question', { tenantId, sessionId: S, questionId: Q, state: 'closed' }, 't')) === 'ok', 'closing a revealed question changes nothing');
  ok(why(await run('class.submit_live_answer', { tenantId, sessionId: S, questionId: Q, answer: '0' }, 'l03')) === 'question_closed', 'no answer after it closed');
  const q2 = data(await run('class.push_question', { tenantId, sessionId: S, kind: 'number', prompt: 'How much is 7 × 8?', correct: 56 }, 't'));
  await run('class.submit_live_answer', { tenantId, sessionId: S, questionId: q2.question.id, answer: ' 56,0 ' }, 'l04');
  ok(data(await run('class.get_live_board', { tenantId, sessionId: S }, 't')).answers[0]?.answer === '56', 'a number is kept as a number (56,0 → 56)');
  const q3 = data(await run('class.push_question', { tenantId, sessionId: S, kind: 'text', prompt: 'One word for today' }, 't'));
  ok(q3.questions === 3 && (await store.transact('t', tx => tx.lessons.question(q2.question.id))).state === 'closed', 'the next question closes the open one');
  await run('class.submit_live_answer', { tenantId, sessionId: S, questionId: q3.question.id, answer: 'fractions' }, 'l05');
  await run('class.close_question', { tenantId, sessionId: S, questionId: q3.question.id, state: 'revealed' }, 't');
  const tl = data(await run('class.get_live_board', { tenantId, sessionId: S }, 'l06'));
  ok(tl.counts?.length === 1 && tl.counts[0].answer === undefined && tl.counts[0].count === 1, 'a text question shows learners how many answered, never the words');
  const end = data(await run('class.end_live', { tenantId, sessionId: S }, 't'));
  ok(end.status === 'ended' && end.pollMs === 0, 'the teacher ends it; devices stop asking');
  ok(why(await run('class.join_live', { tenantId, sessionId: S }, LEARNERS[MAX_LIVE_DEVICES])) === 'live_ended', 'nobody joins an ended lesson');
  ok((await run('class.end_live', { tenantId, sessionId: S }, 't')).value?.reasons.some(x => x.code === 'noop') === true, 'ending again changes nothing');
  ok(data(await run('class.start_live', { tenantId, classId: cls }, 't'))?.status === 'open', 'a new live lesson may start');

  /* 2 · groups */
  const g1 = data(await run('class.create_group', { tenantId, classId: cls, members: ['l01', 'l02', 'l03'], name: 'Table 1' }, 't'));
  ok(g1?.number === 1 && g1.origin === 'teacher', 'the teacher forms a group by hand');
  ok(why(await run('class.create_group', { tenantId, classId: cls, members: ['l03', 'l04'] }, 't')) === 'group_overlap', 'a learner is in one group of the class');
  ok(why(await run('class.create_group', { tenantId, classId: cls, members: ['u'] }, 't')) === 'not_learner', 'only the class’s learners');
  ok(data(await run('class.list_groups', { tenantId, classId: cls }, 'l02'))?.groups.length === 1 && data(await run('class.list_groups', { tenantId, classId: cls }, 'l09'))?.groups.length === 0, 'a learner sees the group they are in, no other');
  // grades: l01…l10 strong, l11…l20 middling, l21…l31 weak in fractions
  await store.transact('t', async tx => {
    for (const [i, l] of LEARNERS.entries())
      await tx.gradebook.record({ id: `ge_${l}xx`, tenantId, classId: cls, learnerId: l, category: 'tests', score: i < 10 ? 9500 : i < 20 ? 7000 : 4000, raw: '', outcomes: i < 20 ? ['algebra'] : ['fractions'], assignmentId: null, takenAt: now, replaces: null, reason: '', recordedBy: 't', recordedAt: now });
  });
  const pv = data(await run('class.auto_group', { tenantId, classId: cls, strategy: 'mixed', size: 4 }, 't'));
  ok(pv?.preview === true && pv.proposal.length === 8 && pv.proposal.every(p => p.members.length <= 4), 'a preview of mixed groups of four: 8 groups, nothing formed');
  ok(pv.proposal.every(p => p.reason.code === 'mixed' && p.reason.high - p.reason.low >= 2500), 'each spans the levels, with its reason');
  const pv2 = data(await run('class.auto_group', { tenantId, classId: cls, strategy: 'mixed', size: 4, seed: pv.seed }, 't'));
  ok(JSON.stringify(pv2.proposal) === JSON.stringify(pv.proposal), 'the same seed, the same proposal');
  const gap = data(await run('class.auto_group', { tenantId, classId: cls, strategy: 'same_gap', size: 5 }, 't'));
  ok(gap.proposal.some(p => p.reason.code === 'same_gap' && p.reason.outcome === 'fractions') && gap.proposal.some(p => p.reason.code === 'no_gap'), 'same_gap: those weak in fractions together, those with no gap apart');
  ok(gap.proposal.every(p => GROUP_REASONS.includes(p.reason.code)), 'every reason is one the screens can word');
  ok(why(await run('class.auto_group', { tenantId, classId: cls, strategy: 'mixed', size: 4, seed: pv.seed, preview: false }, 't')) === 'group_overlap', 'forming over an active group is refused');
  const formed = data(await run('class.auto_group', { tenantId, classId: cls, strategy: 'mixed', size: 4, seed: pv.seed, preview: false, replace: true }, 't'));
  ok(formed?.groups.length === 8 && formed.dissolved.length === 1 && formed.groups.every(g => g.origin === 'proposal' && g.reason), 'with replace: the old group dissolves, the 8 proposed form, each with its reason');
  const lg = data(await run('class.list_groups', { tenantId, classId: cls }, 't'));
  ok(lg.groups.length === 8 && lg.ungrouped.length === 0, 'every learner is in a group');
  const ug = data(await run('class.update_group', { tenantId, classId: cls, groupId: lg.groups[0].id, revision: 1, name: 'Red' }, 't'));
  ok(ug?.name === 'Red' && ug.revision === 2, 'a group renamed');
  ok(why(await run('class.update_group', { tenantId, classId: cls, groupId: lg.groups[0].id, revision: 1, name: 'Blue' }, 't')) === 'state.stale_revision', 'at its revision');
  ok(data(await run('class.update_group', { tenantId, classId: cls, groupId: lg.groups[0].id, revision: 2, status: 'dissolved' }, 't'))?.status === 'dissolved', 'and dissolved');
  ok(data(await run('class.list_groups', { tenantId, classId: cls }, 'h'))?.groups.length === 7, 'the head of department reads the groups');
  ok(code(await run('class.create_group', { tenantId, classId: cls, members: ['l01'] }, 'h')) === 'auth.forbidden', 'and forms none');

  /* 3 · attendance */
  const at = new Date(D(1, 11, 8)).toISOString();
  now = D(1, 11, 8, 1);
  const rec = data(await run('class.record_attendance', { tenantId, classId: cls, startsAt: at, title: 'Fractions', marks: [{ learnerId: 'l01', mark: 'absent' }, { learnerId: 'l02', mark: 'late', minutesLate: 7 }, { learnerId: 'l03', mark: 'present' }] }, 't'));
  ok(rec?.lesson.id && rec.marks.length === LEARNERS.length, 'the sheet lists every learner of the class');
  ok(rec.summary.present === 1 && rec.summary.late === 1 && rec.summary.absent === 1, 'present, late and absent counted');
  ok(why(await run('class.record_attendance', { tenantId, classId: cls, startsAt: at, marks: [{ learnerId: 'u', mark: 'present' }] }, 't')) === 'mark_learner', 'only the class’s learners are marked');
  const lessonId = rec.lesson.id;
  const opened = data(await run('class.open_check_in', { tenantId, classId: cls, lessonId, minutes: 15 }, 't'));
  ok(/^[0-9a-f]{8}$/.test(opened?.code ?? '') && opened.payload.includes(lessonId), 'the QR check-in opens with a code for the board');
  const code1 = opened.code;
  now += 31_000;
  const code2 = data(await run('class.get_check_in_code', { tenantId, classId: cls, lessonId }, 't')).code;
  ok(code2 !== code1, 'the code changes every 30 seconds');
  ok(why(await run('class.check_in_qr', { tenantId, classId: cls, lessonId, code: code1 }, 'l04')) === 'ok', 'the code just before still counts');
  now += 31_000;
  ok(why(await run('class.check_in_qr', { tenantId, classId: cls, lessonId, code: code1 }, 'l05')) === 'qr_code', 'an older photo of the code does not');
  const code3 = data(await run('class.get_check_in_code', { tenantId, classId: cls, lessonId }, 't')).code;
  ok(data(await run('class.check_in_qr', { tenantId, classId: cls, lessonId, code: code3 }, 'l05'))?.mark === 'present', 'a learner checks in: present');
  ok((await run('class.check_in_qr', { tenantId, classId: cls, lessonId, code: code3 }, 'l03')).value?.reasons.some(x => x.code === 'noop') === true, 'never over the teacher’s present');
  ok(code(await run('class.get_check_in_code', { tenantId, classId: cls, lessonId }, 'l05')) === 'auth.forbidden', 'a learner never reads the code itself');
  now = D(1, 11, 8, 12);
  const late = data(await run('class.check_in_qr', { tenantId, classId: cls, lessonId, code: data(await run('class.get_check_in_code', { tenantId, classId: cls, lessonId }, 't')).code }, 'l06'));
  ok(late?.mark === 'late' && late.minutesLate === 12, 'after ten minutes a check-in is late');
  now = D(1, 11, 8, 30);
  ok(why(await run('class.check_in_qr', { tenantId, classId: cls, lessonId, code: '00000000' }, 'l07')) === 'check_in_closed', 'the check-in closes after its minutes');
  // the guardian excuses l01's absence (after the mark: it counts the same)
  ok(code(await run('class.excuse_absence', { tenantId, classId: cls, learnerId: 'l02', from: new Date(D(1, 11, 0)).toISOString(), to: new Date(D(1, 12, 0)).toISOString(), kind: 'illness' }, 'g')) === 'state.not_found', 'a guardian excuses only their own child');
  const ex = data(await run('class.excuse_absence', { tenantId, classId: cls, learnerId: 'l01', from: new Date(D(1, 11, 0)).toISOString(), to: new Date(D(1, 12, 0)).toISOString(), kind: 'illness', note: 'Fever' }, 'g'));
  ok(ex?.excused === 1, 'the guardian excuses Monday: one absence is excused');
  ok(why(await run('class.excuse_absence', { tenantId, classId: cls, learnerId: 'l01', from: new Date(D(1, 11, 0)).toISOString(), to: new Date(D(3, 11, 0)).toISOString(), kind: 'other' }, 'g')) === 'excuse_span', 'an excuse spans a month at most');
  const sheet = data(await run('class.get_attendance', { tenantId, classId: cls, lessonId }, 't'));
  const byL = Object.fromEntries(sheet.marks.map(m => [m.learnerId, m.status]));
  ok(byL.l01 === 'excused' && byL.l02 === 'late' && byL.l05 === 'present' && byL.l06 === 'late' && byL.l07 === 'unmarked', 'the sheet: excused, late, present, unmarked');
  ok(sheet.marks.find(m => m.learnerId === 'l01').mark === 'absent', 'the mark itself stays absent');
  // a second lesson: l01 absent with no excuse
  const at2 = new Date(D(1, 13, 8)).toISOString();
  now = D(1, 13, 9);
  await run('class.record_attendance', { tenantId, classId: cls, startsAt: at2, marks: [{ learnerId: 'l01', mark: 'absent' }, { learnerId: 'l02', mark: 'present' }] }, 't');
  const month = data(await run('class.get_attendance', { tenantId, classId: cls }, 't'));
  const l01 = month.learners.find(x => x.learnerId === 'l01').summary;
  ok(month.lessons.length === 2 && l01.lessons === 2 && l01.excused === 1 && l01.absent === 1 && l01.rate === 0, 'a summary per learner: excused lessons are left out of the share');
  ok(month.learners.find(x => x.learnerId === 'l02').summary.rate === 10000, 'late counts as present');
  ok(month.summary.lessons === month.marks.length, 'and for the class');
  const gv = data(await run('class.get_attendance', { tenantId, classId: cls, learnerId: 'l01' }, 'g'));
  ok(gv?.marks.length === 2 && gv.marks.every(m => m.learnerId === 'l01') && gv.excuses.length === 1, 'the guardian reads their child’s attendance');
  ok(why(await run('class.get_attendance', { tenantId, classId: cls, learnerId: 'l02' }, 'g')) === 'state.not_found', 'and no other child’s');
  const own = data(await run('class.get_attendance', { tenantId, classId: cls }, 'l02'));
  ok(own.marks.every(m => m.learnerId === 'l02') && own.learners.length === 1, 'a learner reads their own');
  ok(data(await run('class.get_attendance', { tenantId, classId: cls }, 'h'))?.learners.length === LEARNERS.length, 'the head of department reads the class’s');
  ok(code(await run('class.record_attendance', { tenantId, classId: cls, startsAt: at2, marks: [] }, 'h')) === 'auth.forbidden', 'and marks nobody');
  ok(why(await run('class.get_attendance', { tenantId, classId: cls }, 'u')) === 'state.not_found', 'a teacher with no role above the class does not see it');

  /* 4 · the tenant's switch */
  await run('org.set_feature', { tenantId, feature: 'lessons', enabled: false }, 'o');
  ok(why(await run('class.list_groups', { tenantId, classId: cls }, 't')) === 'switched_off' && why(await run('class.start_live', { tenantId, classId: cls }, 't')) === 'switched_off', 'off: refused with switched_off');
  await run('org.set_feature', { tenantId, feature: 'lessons', enabled: true }, 'o');
  ok(data(await run('class.list_groups', { tenantId, classId: cls }, 't'))?.groups.length === 7, 'on again: the data is there');

  /* every command emits its event; every change is audited; every rule has its words */
  await run('class.remove_video_link', { tenantId, classId: cls, linkId: dated.id }, 't');
  const ops = [...commands].filter(op => fs.readFileSync(path.join(ROOT, 'src/contracts/operations/catalog/lessons.ts'), 'utf8').includes(`'${op}'`));
  ok(ops.length === 15, `15 commands of a class at work (${ops.length})`);
  ok(ops.every(op => emitted.get(op) > 0), 'every command emitted an event: ' + ops.filter(op => !emitted.get(op)).join(', '));
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/events/catalog.json'), 'utf8')).events;
  const types = new Set((await all()).map(e => e.type));
  const named = ops.flatMap(op => catalog.filter(e => e.from.includes(op)).map(e => e.type));
  ok(named.every(t => types.has(t)), 'each of their events in the catalogue was emitted: ' + named.filter(t => !types.has(t)).join(', '));
  ok(!(await all()).some(e => /class\./.test(e.type) && JSON.stringify(e.data).match(/Fever|Which is a prime|meet\.google|Table 1|fractions/)), 'the events carry ids, not words');
  const audit = await store.transact('o', tx => tx.audit.search(tenantId, { limit: 5000 }));
  ok(ops.filter(op => op !== 'class.submit_live_answer').every(op => audit.some(r => r.action === op && r.outcome === 'ok')), 'every change is audited (an answer is the learner’s own, counted on the board)');
  ok(audit.some(r => r.action === 'class.join_live' && r.outcome === 'denied' && r.reasons.join() === 'live_full'), 'a refusal is audited');
  for (const loc of ['en', 'el', 'ru', 'de', 'fr']) {
    const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/inst-class', loc === 'en' ? 'en.arb' : `drafts/${loc}.arb`), 'utf8'));
    const absent = LESSON_RULES.filter(r => typeof cat[`inst.class.problem.${r}`] !== 'string');
    ok(!absent.length, `${loc}: every rule of a class at work has its message (${absent.join(', ')})`);
  }

  console.log(`live_session: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
