/// <reference types="node" />
/**
 * The LessonStore contract (plan S1-CLS, docs/adr/081): every adapter passes it, with the same answers as
 * cloud/sql/institutions/047_lessons.sql and the generated policies. A class's groups (one active group a learner), its
 * video links (one standing link), a live session's shared state (a version every change moves on, at most 30 devices,
 * one open question, answers from joined devices while it is open, counts for the teachers and for everyone once
 * revealed), attendance (marks of the class's learners, a learner's own QR check-in only over an absence while it is
 * open, a guardian's excuse) and who reads it — a head of a department above the class reads it all, changes nothing.
 * `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Invitation } from '../../contracts/enrolment.ts';
import type { Role } from '../../contracts/tenancy.ts';
import type { OrgUnit, UnitKind } from '../../contracts/school.ts';
import {
  MAX_LIVE_DEVICES,
  type AttendanceLesson,
  type ClassGroup,
  type LiveQuestion,
  type LiveSession,
  type VideoLink,
} from '../../contracts/lessons.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';

const T0 = Date.UTC(2027, 0, 11, 8);
const TN = 'tn_lesson1';
const CL = 'cl_lesson01';

const space = (id: string, by: string): ClassSpace => ({
  id,
  tenantId: TN,
  title: `Class ${id}`,
  unitId: null,
  createdBy: by,
  createdAt: T0,
});
const invite = (id: string, code: string, classId: string, by: string): Invitation => ({
  id,
  tenantId: TN,
  code,
  role: 'learner',
  classId,
  maxUses: 40,
  uses: 0,
  expiresAt: T0 + 86_400_000,
  status: 'active',
  createdBy: by,
  createdAt: T0,
  revokedBy: null,
  revokedAt: null,
});
const unit = (id: string, parentId: string | null, kind: UnitKind, classId: string | null = null): OrgUnit => ({
  id,
  tenantId: TN,
  parentId,
  kind,
  name: `Unit ${id}`,
  code: null,
  classId,
  status: 'active',
  createdBy: 'o',
  createdAt: T0,
  archivedAt: null,
  updatedAt: T0,
  revision: 1,
});
const group = (id: string, members: string[], number: number, by = 't'): ClassGroup => ({
  id,
  tenantId: TN,
  classId: CL,
  number,
  name: null,
  members,
  origin: 'teacher',
  reason: null,
  status: 'active',
  formedBy: by,
  formedAt: T0,
  updatedBy: by,
  updatedAt: T0,
  dissolvedAt: null,
  revision: 1,
});
const link = (id: string, startsAt: number | null, by = 't'): VideoLink => ({
  id,
  tenantId: TN,
  classId: CL,
  url: 'https://meet.google.com/abc-defg-hij',
  provider: 'meet',
  title: null,
  startsAt,
  endsAt: startsAt === null ? null : startsAt + 3_600_000,
  status: 'active',
  addedBy: by,
  addedAt: T0,
  removedAt: null,
});
const session = (id: string, code: string, by = 't'): LiveSession => ({
  id,
  tenantId: TN,
  classId: CL,
  joinCode: code,
  status: 'open',
  videoLinkId: null,
  startedBy: by,
  startedAt: T0,
  endedAt: null,
  version: 1,
});
const question = (id: string, sessionId: string, number: number): LiveQuestion => ({
  id,
  tenantId: TN,
  classId: CL,
  sessionId,
  number,
  kind: 'choice',
  prompt: 'Which is a prime?',
  options: ['9', '11', '15'],
  correct: '1',
  tolerance: null,
  state: 'open',
  askedBy: 't',
  askedAt: T0,
  closedAt: null,
});
const lesson = (id: string, startsAt: number, checkInUntil: number | null = null): AttendanceLesson => ({
  id,
  tenantId: TN,
  classId: CL,
  startsAt,
  title: null,
  lateAfterMinutes: 10,
  checkInUntil,
  qrSecret: 'ab'.repeat(32),
  openedBy: 't',
  openedAt: T0,
  revision: 1,
});
const LEARNERS = Array.from({ length: MAX_LIVE_DEVICES + 1 }, (_, i) => `l${String(i + 1).padStart(2, '0')}`);

export function lessonsContract(name: string, make: TenancyFactory): void {
  describe(`LessonStore contract: ${name}`, () => {
    // o owns a school; t teaches the class (root → maths department → the class's unit); h heads maths (a unit admin
    // there); u teaches no class; g is l01's guardian; l01…l31 learn in it; x is outside
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school', structure: 'units', maxMembers: 3000 });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['t', 'teacher'],
        ['h', 'teacher'],
        ['u', 'teacher'],
        ['g', 'guardian'],
        ...LEARNERS.map(l => [l, 'learner'] as [string, Role]),
      ];
      for (const [personId, role] of members)
        await run('o', tx =>
          tx.tenancy.addMembership({ tenantId: TN, personId, roles: [role], status: 'active', createdAt: T0, updatedAt: T0 }),
        );
      await run('o', tx =>
        tx.consent.signDpa({
          tenantId: TN,
          textVersion: 'dpa@2026-12-23',
          signedBy: 'o',
          signerName: 'O',
          signerRole: 'Owner',
          signedAt: T0,
        }),
      );
      await run('t', tx => tx.classroom.createSpace(space(CL, 't')));
      await run('t', tx => tx.enrolment.createInvitation(invite('iv_lesson1', 'BCDEFGHJ', CL, 't')));
      for (const [i, l] of LEARNERS.entries()) await run(l, tx => tx.enrolment.accept('BCDEFGHJ', `en_${l}`, T0 + 1 + i));
      await run('o', async tx => {
        await tx.school.createUnit(unit('ou_lroot01', null, 'school'));
        await tx.school.createUnit(unit('ou_lmath01', 'ou_lroot01', 'department'));
        await tx.school.createUnit(unit('ou_lcls001', 'ou_lmath01', 'class', CL));
        await tx.school.assignRole({
          id: 'ur_head0001',
          tenantId: TN,
          unitId: 'ou_lmath01',
          personId: 'h',
          role: 'admin',
          grantedBy: 'o',
          grantedAt: T0,
          revokedBy: null,
          revokedAt: null,
        });
        await tx.access.addRelation({
          tenantId: TN,
          subjectId: 'g',
          relation: 'guardian_of',
          objectId: 'l01',
          createdBy: 'o',
          createdAt: T0,
        });
      });
      return run;
    }

    test('a class is read through its unit: a head of the department above sees it, its groups and marks, and runs nothing', async () => {
      const run = await school();
      assert.equal((await run('h', tx => tx.classroom.space(CL)))?.unitId, 'ou_lcls001', 'the class’s unit is the tree’s');
      assert.equal((await run('h', tx => tx.classroom.spaces(TN))).length, 1);
      assert.equal(await run('u', tx => tx.classroom.space(CL)), null, 'a teacher with no role above it does not');
      await run('t', tx => tx.lessons.addGroups([group('cg_one00001', ['l01', 'l02'], 1)]));
      assert.equal((await run('h', tx => tx.lessons.groups(CL, false))).length, 1);
      await assert.rejects(
        run('h', tx => tx.lessons.addGroups([group('cg_head0001', ['l03'], 2, 'h')])),
        'an overseer forms no group',
      );
      await assert.rejects(
        run('t', tx => tx.classroom.createSpace({ ...space('cl_placed01', 't'), unitId: 'ou_lmath01' })),
        'a class is placed in the tree, not by a column',
      );
    });

    test('groups: one active group a learner; a learner reads only their own', async () => {
      const run = await school();
      await run('t', tx => tx.lessons.addGroups([group('cg_one00001', ['l01', 'l02'], 1), group('cg_two00001', ['l03'], 2)]));
      await assert.rejects(
        run('t', tx => tx.lessons.addGroups([group('cg_dup00001', ['l02', 'l04'], 3)])),
        'l02 is in a group',
      );
      await assert.rejects(
        run('l01', tx => tx.lessons.addGroups([group('cg_mine0001', ['l05'], 3, 'l01')])),
        'a learner forms none',
      );
      assert.deepEqual(
        (await run('l01', tx => tx.lessons.groups(CL, false))).map(g => g.id),
        ['cg_one00001'],
      );
      assert.deepEqual(await run('x', tx => tx.lessons.groups(CL, false)), []);
      const g = await run('t', tx => tx.lessons.group('cg_two00001'));
      assert.ok(g);
      assert.equal(await run('t', tx => tx.lessons.saveGroup({ ...g, members: ['l03', 'l04'], revision: 2 }, 1)), true);
      assert.equal(await run('t', tx => tx.lessons.saveGroup({ ...g, name: 'stale', revision: 2 }, 1)), false, 'a stale revision');
      const two = await run('t', tx => tx.lessons.group('cg_two00001'));
      assert.ok(two);
      assert.equal(await run('t', tx => tx.lessons.saveGroup({ ...two, status: 'dissolved', dissolvedAt: T0 + 5, revision: 3 }, 2)), true);
      await run('t', tx => tx.lessons.addGroups([group('cg_new00001', ['l04'], 3)]));
      assert.equal((await run('t', tx => tx.lessons.groups(CL, true))).length, 3);
    });

    test('video links: its members see them; one standing link; removed only', async () => {
      const run = await school();
      await run('t', tx => tx.lessons.addVideoLink(link('vl_stand001', null)));
      await assert.rejects(
        run('t', tx => tx.lessons.addVideoLink(link('vl_stand002', null))),
        'one standing link',
      );
      await run('t', tx => tx.lessons.addVideoLink(link('vl_dated001', T0 + 3_600_000)));
      await assert.rejects(run('l01', tx => tx.lessons.addVideoLink(link('vl_bylearn1', null, 'l01'))));
      assert.deepEqual(
        (await run('l01', tx => tx.lessons.videoLinks(CL, false))).map(v => v.id),
        ['vl_stand001', 'vl_dated001'],
      );
      assert.equal(await run('l01', tx => tx.lessons.removeVideoLink('vl_stand001', T0 + 9)), false, 'a learner removes nothing');
      assert.equal(await run('t', tx => tx.lessons.removeVideoLink('vl_stand001', T0 + 9)), true);
      assert.equal(await run('t', tx => tx.lessons.removeVideoLink('vl_stand001', T0 + 10)), false, 'removed once');
      assert.equal((await run('t', tx => tx.lessons.videoLinks(CL, true))).length, 2);
      // one link by its id, which names no tenant (phase-4 review S1-15): the class's members read it; an outsider and the
      // owner of another tenant find nothing (row-level security is the fence)
      assert.equal((await run('l01', tx => tx.lessons.videoLink('vl_dated001')))?.startsAt, T0 + 3_600_000);
      assert.equal(await run('x', tx => tx.lessons.videoLink('vl_dated001')), null, 'an outsider');
      const other = sampleTenant('tn_other01', 'q');
      await run('q', tx => tx.tenancy.createTenant(other.tenant, other.owner));
      assert.equal(await run('q', tx => tx.lessons.videoLink('vl_dated001')), null, 'another tenant');
      assert.equal(await run('t', tx => tx.lessons.videoLink('vl_nothere1')), null);
    });

    test('a live session: 30 devices share one state whose version every change moves on', async () => {
      const run = await school();
      await run('t', tx => tx.lessons.startLive(session('lv_live0001', '482913')));
      await assert.rejects(
        run('t', tx => tx.lessons.startLive(session('lv_live0002', '111111'))),
        'one open session a class',
      );
      assert.equal((await run('l01', tx => tx.lessons.liveByCode(TN, '482913')))?.id, 'lv_live0001');
      assert.equal(await run('x', tx => tx.lessons.liveByCode(TN, '482913')), null);
      const v = async () => (await run('t', tx => tx.lessons.live('lv_live0001')))?.version ?? 0;
      for (const [i, l] of LEARNERS.slice(0, MAX_LIVE_DEVICES).entries())
        assert.equal(
          await run(l, tx => tx.lessons.join({ sessionId: 'lv_live0001', tenantId: TN, classId: CL, learnerId: l, joinedAt: T0 + i })),
          true,
        );
      assert.equal(await v(), 1 + MAX_LIVE_DEVICES);
      assert.equal(
        await run('l01', tx => tx.lessons.join({ sessionId: 'lv_live0001', tenantId: TN, classId: CL, learnerId: 'l01', joinedAt: T0 })),
        false,
        'joined once',
      );
      // who joined (S1-15): the class reads it, oldest first; an outsider and another tenant's owner read nothing
      assert.deepEqual(
        (await run('t', tx => tx.lessons.participants('lv_live0001'))).map(p => p.learnerId),
        LEARNERS.slice(0, MAX_LIVE_DEVICES),
      );
      assert.deepEqual(await run('x', tx => tx.lessons.participants('lv_live0001')), [], 'an outsider');
      const other = sampleTenant('tn_other01', 'q');
      await run('q', tx => tx.tenancy.createTenant(other.tenant, other.owner));
      assert.deepEqual(await run('q', tx => tx.lessons.participants('lv_live0001')), [], 'another tenant');
      const last = LEARNERS[MAX_LIVE_DEVICES] ?? '';
      await assert.rejects(
        run(last, tx => tx.lessons.join({ sessionId: 'lv_live0001', tenantId: TN, classId: CL, learnerId: last, joinedAt: T0 })),
        'the 31st is refused',
      );
      await assert.rejects(run('l01', tx => tx.lessons.addQuestion({ ...question('lq_learn001', 'lv_live0001', 1), askedBy: 'l01' })));
      await run('t', tx => tx.lessons.addQuestion(question('lq_first001', 'lv_live0001', 1)));
      await assert.rejects(
        run('t', tx => tx.lessons.addQuestion(question('lq_second01', 'lv_live0001', 2))),
        'one open question',
      );
      const before = await v();
      for (const l of LEARNERS.slice(0, MAX_LIVE_DEVICES))
        await run(l, tx =>
          tx.lessons.answer({
            questionId: 'lq_first001',
            sessionId: 'lv_live0001',
            tenantId: TN,
            classId: CL,
            learnerId: l,
            answer: l < 'l11' ? '1' : '0',
            answeredAt: T0 + 50,
          }),
        );
      assert.equal(await v(), before + MAX_LIVE_DEVICES);
      await assert.rejects(
        run(last, tx =>
          tx.lessons.answer({
            questionId: 'lq_first001',
            sessionId: 'lv_live0001',
            tenantId: TN,
            classId: CL,
            learnerId: last,
            answer: '1',
            answeredAt: T0,
          }),
        ),
        'not joined',
      );
      // the same state for everyone: the teacher's counts, a learner's own answer, and no counts for learners until revealed
      assert.deepEqual(await run('t', tx => tx.lessons.tally('lq_first001')), [
        { answer: '0', count: 20 },
        { answer: '1', count: 10 },
      ]);
      assert.deepEqual(await run('h', tx => tx.lessons.tally('lq_first001')), [
        { answer: '0', count: 20 },
        { answer: '1', count: 10 },
      ]);
      assert.deepEqual(await run('l02', tx => tx.lessons.tally('lq_first001')), []);
      assert.deepEqual(
        (await run('l02', tx => tx.lessons.answers('lv_live0001'))).map(a => a.learnerId),
        ['l02'],
      );
      assert.equal((await run('t', tx => tx.lessons.answers('lv_live0001'))).length, MAX_LIVE_DEVICES);
      assert.equal(
        await run('l02', tx => tx.lessons.setQuestionState('lq_first001', 'revealed', T0 + 60)),
        false,
        'a learner moves nothing',
      );
      assert.equal(await run('t', tx => tx.lessons.setQuestionState('lq_first001', 'revealed', T0 + 60)), true);
      assert.equal(await run('t', tx => tx.lessons.setQuestionState('lq_first001', 'closed', T0 + 61)), false, 'never back');
      assert.equal((await run('l02', tx => tx.lessons.tally('lq_first001'))).length, 2, 'revealed: every device sees the counts');
      await assert.rejects(
        run('l01', tx =>
          tx.lessons.answer({
            questionId: 'lq_first001',
            sessionId: 'lv_live0001',
            tenantId: TN,
            classId: CL,
            learnerId: 'l01',
            answer: '2',
            answeredAt: T0 + 70,
          }),
        ),
        'closed',
      );
      await run('t', tx => tx.lessons.addQuestion(question('lq_second01', 'lv_live0001', 2)));
      assert.equal(await run('t', tx => tx.lessons.endLive('lv_live0001', T0 + 99)), true);
      assert.equal((await run('l05', tx => tx.lessons.question('lq_second01')))?.state, 'closed', 'ending closes the open question');
      assert.equal(await run('t', tx => tx.lessons.endLive('lv_live0001', T0 + 100)), false);
      await assert.rejects(
        run('t', tx => tx.lessons.addQuestion(question('lq_third001', 'lv_live0001', 3))),
        'ended',
      );
      assert.equal(await run('t', tx => tx.lessons.openLive(CL)), null);
    });

    test('attendance: the teacher marks; a learner checks in over an absence while it is open; a guardian reads and excuses', async () => {
      const run = await school();
      const L1 = T0 + 3_600_000;
      // the check-in stays open far ahead: the database also holds a check-in to its own clock (S1-R2-05)
      const OPEN_UNTIL = Date.UTC(2100, 0, 1);
      await run('t', tx => tx.lessons.openLesson(lesson('al_first001', L1, OPEN_UNTIL)));
      await assert.rejects(
        run('t', tx => tx.lessons.openLesson(lesson('al_again001', L1))),
        'one lesson a class and start',
      );
      const mark = (
        learnerId: string,
        m: 'present' | 'late' | 'absent',
        by = 't',
        source: 'teacher' | 'qr' = 'teacher',
        at = L1 + 60_000,
      ) => ({
        lessonId: 'al_first001',
        tenantId: TN,
        classId: CL,
        learnerId,
        mark: m,
        minutesLate: null,
        note: null,
        source,
        markedBy: by,
        markedAt: at,
      });
      await run('t', tx => tx.lessons.mark(mark('l01', 'absent')));
      await run('t', tx => tx.lessons.mark(mark('l02', 'present')));
      await assert.rejects(
        run('t', tx => tx.lessons.mark(mark('u', 'present'))),
        'not a learner of the class',
      );
      await assert.rejects(
        run('l03', tx => tx.lessons.mark(mark('l03', 'present', 'l03'))),
        'a learner marks only by check-in',
      );
      await assert.rejects(
        run('l02', tx => tx.lessons.mark(mark('l02', 'present', 'l02', 'qr'))),
        'never over a teacher’s present',
      );
      await assert.rejects(
        run('l03', tx => tx.lessons.mark(mark('l04', 'present', 'l03', 'qr'))),
        'nobody checks in another',
      );
      await run('l01', tx => tx.lessons.mark(mark('l01', 'present', 'l01', 'qr')));
      await assert.rejects(
        run('l05', tx => tx.lessons.mark(mark('l05', 'present', 'l05', 'qr', OPEN_UNTIL + 1))),
        'the check-in has closed',
      );
      const rs = await run('t', tx => tx.lessons.records(CL, L1, L1 + 1, null));
      assert.deepEqual(
        rs.map(r => `${r.learnerId}:${r.mark}:${r.source}`),
        ['l01:present:qr', 'l02:present:teacher'],
      );
      assert.equal(rs[0]?.lessonAt, L1, 'the lesson’s start is copied');
      assert.deepEqual(
        (await run('g', tx => tx.lessons.records(CL, 0, L1 + 1, null))).map(r => r.learnerId),
        ['l01'],
        'a guardian reads their child’s',
      );
      assert.deepEqual(
        (await run('l02', tx => tx.lessons.records(CL, 0, L1 + 1, null))).map(r => r.learnerId),
        ['l02'],
      );
      assert.equal((await run('h', tx => tx.lessons.records(CL, 0, L1 + 1, null))).length, 2, 'the head of department reads all');
      assert.equal(await run('g', tx => tx.lessons.lesson('al_first001')), null, 'not the class’s lessons');
      const x = (id: string, learnerId: string, by: string) => ({
        id,
        tenantId: TN,
        classId: CL,
        learnerId,
        from: L1 - 3_600_000,
        to: L1 + 3_600_000,
        kind: 'illness' as const,
        note: null,
        givenBy: by,
        givenAt: T0,
      });
      await run('g', tx => tx.lessons.addExcuses([x('ax_guard001', 'l01', 'g')]));
      await assert.rejects(
        run('g', tx => tx.lessons.addExcuses([x('ax_guard002', 'l02', 'g')])),
        'not their child',
      );
      await assert.rejects(
        run('t', tx => tx.lessons.addExcuses([x('ax_teach001', 'u', 't')])),
        'not a learner of the class',
      );
      assert.deepEqual(
        (await run('g', tx => tx.lessons.excuses(CL, L1, L1 + 1, null))).map(e => e.id),
        ['ax_guard001'],
      );
      assert.deepEqual(
        (await run('t', tx => tx.lessons.excuses(CL, L1, L1 + 1, 'l01'))).map(e => e.id),
        ['ax_guard001'],
      );
      assert.deepEqual(await run('l02', tx => tx.lessons.excuses(CL, L1, L1 + 1, null)), []);
      const l = await run('t', tx => tx.lessons.lesson('al_first001'));
      assert.ok(l);
      assert.equal(await run('t', tx => tx.lessons.saveLesson({ ...l, checkInUntil: null, revision: 2 }, 1)), true);
      assert.equal(
        await run('l01', tx => tx.lessons.saveLesson({ ...l, checkInUntil: L1 + 9e6, revision: 3 }, 2)),
        false,
        'a learner opens no check-in',
      );
      assert.deepEqual(
        (await run('l01', tx => tx.lessons.lessons(CL, 0, L1 + 1))).map(x => x.id),
        ['al_first001'],
      );
      if (name === 'postgres') {
        // the database's floor (S1-R2-05): a learner who writes the row themselves with a time inside a check-in that closed
        // by the server's clock is refused (the memory adapter keeps the API's clock, which the API never back-dates)
        const PAST = Date.UTC(2020, 0, 6, 8);
        await run('t', tx => tx.lessons.openLesson(lesson('al_past0001', PAST, PAST + 600_000)));
        await run('t', tx => tx.lessons.mark({ ...mark('l06', 'absent'), lessonId: 'al_past0001' }));
        await assert.rejects(
          run('l06', tx => tx.lessons.mark({ ...mark('l06', 'present', 'l06', 'qr', PAST + 60_000), lessonId: 'al_past0001' })),
          'a back-dated check-in after the window closed',
        );
      }
    });
  });
}
