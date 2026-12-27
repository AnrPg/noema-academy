/// <reference types="node" />
/**
 * The MessagingStore contract (plan TH1-COMM, docs/adr/082): every adapter passes it, with the same answers as
 * cloud/sql/institutions/048_messaging.sql and the generated policies. Who an announcement reaches, who reads it; one
 * conversation per pair, read by its two people and the guardians of its learner under 18 who did not opt out, written
 * only by its two; what the rules need to know about a pair; the school's rules and each guardian's; the worker's due
 * announcements. `make()` gives a fresh, empty unit of work and the worker's port over the same data.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Invitation } from '../../contracts/enrolment.ts';
import type { Role } from '../../contracts/tenancy.ts';
import type { Announcement, Conversation, Message } from '../../contracts/messaging.ts';
import type { DueAnnouncements } from '../messaging.ts';
import type { TenancyUnitOfWork } from '../tenancy.ts';
import { sampleTenant } from './tenancy.contract.ts';

const T0 = Date.UTC(2026, 11, 26, 9);
const TN = 'tn_comm001';
const TODAY = '2026-12-26';

export type MessagingFactory = () => Promise<{ readonly transact: TenancyUnitOfWork; readonly due: DueAnnouncements }>;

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
  maxUses: 10,
  uses: 0,
  expiresAt: T0 + 86_400_000,
  status: 'active',
  createdBy: by,
  createdAt: T0,
  revokedBy: null,
  revokedAt: null,
});
const ann = (id: string, by: string, over: Partial<Announcement> = {}): Announcement => ({
  id,
  tenantId: TN,
  scope: 'class',
  unitId: null,
  classId: 'cl_tclass1',
  audience: ['learners', 'guardians'],
  title: 'Trip',
  body: 'We go to the museum on Friday.',
  status: 'scheduled',
  sendAt: T0 + 3_600_000,
  publishedAt: null,
  recipients: 0,
  createdBy: by,
  createdAt: T0,
  updatedBy: by,
  updatedAt: T0,
  cancelledAt: null,
  revision: 1,
  ...over,
});
const conv = (id: string, a: string, b: string, by: string, minorId: string | null): Conversation => ({
  id,
  tenantId: TN,
  partyA: a < b ? a : b,
  partyB: a < b ? b : a,
  minorId,
  classId: null,
  createdBy: by,
  createdAt: T0,
  lastMessageAt: T0,
  revision: 1,
});
const msg = (id: string, conversationId: string, authorId: string, at: number): Message => ({
  id,
  tenantId: TN,
  conversationId,
  authorId,
  body: `hello from ${authorId}`,
  createdAt: at,
});

export function messagingContract(name: string, make: MessagingFactory): void {
  describe(`MessagingStore contract: ${name}`, () => {
    // o owns the school; t teaches class T (learners l, under 18 with guardian g, and a, an adult); u teaches class U
    // (learner m); s is office staff; x is outside
    async function school() {
      const { transact: run, due } = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school' });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['t', 'teacher'],
        ['u', 'teacher'],
        ['s', 'staff'],
        ['l', 'learner'],
        ['a', 'learner'],
        ['m', 'learner'],
        ['g', 'guardian'],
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
      await run('t', tx => tx.classroom.createSpace(space('cl_tclass1', 't')));
      await run('u', tx => tx.classroom.createSpace(space('cl_uclass1', 'u')));
      await run('t', tx => tx.enrolment.createInvitation(invite('iv_tclass1', 'ABCDEFGH', 'cl_tclass1', 't')));
      await run('u', tx => tx.enrolment.createInvitation(invite('iv_uclass1', 'BCDEFGHJ', 'cl_uclass1', 'u')));
      await run('l', tx => tx.enrolment.accept('ABCDEFGH', 'en_l1', T0 + 1));
      await run('a', tx => tx.enrolment.accept('ABCDEFGH', 'en_a1', T0 + 1));
      await run('m', tx => tx.enrolment.accept('BCDEFGHJ', 'en_m1', T0 + 1));
      await run('o', tx =>
        tx.access.addRelation({ tenantId: TN, subjectId: 'g', relation: 'guardian_of', objectId: 'l', createdBy: 'o', createdAt: T0 }),
      );
      return { run, due };
    }

    test('what the rules need to know about a pair: teaching, a minor and their guardians, a shared class', async () => {
      const { run } = await school();
      const tl = await run('t', tx => tx.messaging.pairFacts(TN, 'l', TODAY));
      assert.deepEqual(tl.myRoles, ['teacher']);
      assert.equal(tl.iTeachOther, true);
      assert.equal(tl.otherMinor, true, 'a learner with a guardian in the tenant is under 18');
      assert.deepEqual(tl.guardians, [{ guardianId: 'g', wardId: 'l', staffContact: 'school', peers: true, sees: true }]);
      const ul = await run('u', tx => tx.messaging.pairFacts(TN, 'l', TODAY));
      assert.equal(ul.iTeachOther, false);
      const ta = await run('t', tx => tx.messaging.pairFacts(TN, 'a', TODAY));
      assert.equal(ta.otherMinor, false);
      assert.deepEqual(ta.guardians, []);
      const la = await run('l', tx => tx.messaging.pairFacts(TN, 'a', TODAY));
      assert.equal(la.shareClass, true);
      assert.equal(la.meMinor, true);
      assert.equal((await run('l', tx => tx.messaging.pairFacts(TN, 'm', TODAY))).shareClass, false);
      const gt = await run('g', tx => tx.messaging.pairFacts(TN, 't', TODAY));
      assert.equal(gt.otherTeachesMyWard, true);
      assert.equal(gt.iGuardOther, false);
      assert.equal((await run('g', tx => tx.messaging.pairFacts(TN, 'l', TODAY))).iGuardOther, true);
      assert.deepEqual((await run('t', tx => tx.messaging.pairFacts(TN, 'x', TODAY))).otherRoles, [], 'no member: no roles');
      await assert.rejects(
        run('x', tx => tx.messaging.pairFacts(TN, 't', TODAY)),
        'someone outside learns nothing',
      );
    });

    test('who an announcement reaches: the scope and the audience asked for; only someone who may announce there asks', async () => {
      const { run } = await school();
      const cls = await run('t', tx =>
        tx.messaging.audience(
          { tenantId: TN, scope: 'class', unitId: null, classId: 'cl_tclass1', audience: ['staff', 'learners', 'guardians'] },
          100,
        ),
      );
      assert.deepEqual(cls, { staff: ['t'], learners: ['a', 'l'], guardians: ['g'] });
      const all = await run('o', tx =>
        tx.messaging.audience({ tenantId: TN, scope: 'school', unitId: null, classId: null, audience: ['staff', 'learners'] }, 100),
      );
      assert.deepEqual(all.staff, ['o', 's', 't', 'u']);
      assert.deepEqual(all.learners, ['a', 'l', 'm']);
      assert.deepEqual(all.guardians, []);
      const cut = await run('o', tx =>
        tx.messaging.audience({ tenantId: TN, scope: 'school', unitId: null, classId: null, audience: ['staff', 'learners'] }, 2),
      );
      assert.equal(cut.staff.length + cut.learners.length + cut.guardians.length, 3, 'at most max + 1, so the caller sees there are more');
      await assert.rejects(
        run('u', tx =>
          tx.messaging.audience({ tenantId: TN, scope: 'class', unitId: null, classId: 'cl_tclass1', audience: ['learners'] }, 100),
        ),
        'not a teacher of that class',
      );
      await assert.rejects(
        run('l', tx =>
          tx.messaging.audience({ tenantId: TN, scope: 'class', unitId: null, classId: 'cl_tclass1', audience: ['learners'] }, 100),
        ),
        'a learner announces nothing',
      );
    });

    test('an announcement: made in one’s own name, read by its people once it reached them, changed at its revision', async () => {
      const { run } = await school();
      await assert.rejects(
        run('u', tx => tx.messaging.addAnnouncement(ann('an_tclass01', 'u'))),
        'not their class',
      );
      await assert.rejects(
        run('t', tx => tx.messaging.addAnnouncement(ann('an_tclass01', 'u'))),
        'nobody writes in another’s name',
      );
      await run('t', tx => tx.messaging.addAnnouncement(ann('an_tclass01', 't')));
      assert.equal((await run('t', tx => tx.messaging.announcement(TN, 'an_tclass01')))?.title, 'Trip');
      assert.equal((await run('o', tx => tx.messaging.announcement(TN, 'an_tclass01')))?.title, 'Trip', 'a manager reads it');
      assert.equal(await run('l', tx => tx.messaging.announcement(TN, 'an_tclass01')), null, 'scheduled, it reached nobody yet');
      const a = await run('t', tx => tx.messaging.announcement(TN, 'an_tclass01'));
      assert.ok(a);
      assert.equal(await run('t', tx => tx.messaging.saveAnnouncement({ ...a, title: 'Museum trip', revision: 2 }, 1)), true);
      assert.equal(
        await run('t', tx => tx.messaging.saveAnnouncement({ ...a, title: 'stale', revision: 2 }, 1)),
        false,
        'a stale revision',
      );
      assert.equal(
        await run('u', tx => tx.messaging.saveAnnouncement({ ...a, title: 'not mine', revision: 3 }, 2)),
        false,
        'not theirs to change',
      );
      await run('t', tx => tx.messaging.addRecipients(TN, 'an_tclass01', ['l', 'a', 'g'], 't'));
      await run('t', tx =>
        tx.messaging.saveAnnouncement({ ...a, title: 'Museum trip', status: 'published', publishedAt: T0, recipients: 3, revision: 3 }, 2),
      );
      assert.equal((await run('l', tx => tx.messaging.announcement(TN, 'an_tclass01')))?.title, 'Museum trip');
      assert.equal((await run('g', tx => tx.messaging.announcement(TN, 'an_tclass01')))?.recipients, 3);
      assert.equal(await run('m', tx => tx.messaging.announcement(TN, 'an_tclass01')), null, 'not one of its people');
      assert.equal(await run('x', tx => tx.messaging.announcement(TN, 'an_tclass01')), null);
      assert.deepEqual(
        (await run('l', tx => tx.messaging.announcements(TN, { received: true, limit: 10 }))).map(x => x.id),
        ['an_tclass01'],
      );
      assert.deepEqual(await run('l', tx => tx.messaging.announcements(TN, { managed: true, limit: 10 })), []);
      assert.deepEqual(
        (await run('t', tx => tx.messaging.announcements(TN, { managed: true, limit: 10 }))).map(x => x.id),
        ['an_tclass01'],
      );
      await assert.rejects(
        run('l', tx => tx.messaging.addRecipients(TN, 'an_tclass01', ['m'], 'l')),
        'a learner sends nothing',
      );
    });

    test('the worker: the scheduled announcements that are due, across tenants; one it cannot send is marked failed', async () => {
      const { run, due } = await school();
      await run('t', tx => tx.messaging.addAnnouncement(ann('an_due00001', 't', { sendAt: T0 + 1000 })));
      await run('t', tx => tx.messaging.addAnnouncement(ann('an_later001', 't', { sendAt: T0 + 9_000_000 })));
      assert.deepEqual(await due.due(T0 + 5000, 10), [{ tenantId: TN, id: 'an_due00001', createdBy: 't', attempts: 0 }]);
      // a passing error: tried again from retryAt, one attempt more (phase-4 review S1-03)
      await due.retry(TN, 'an_due00001', T0 + 5000, T0 + 65_000);
      assert.deepEqual(await due.due(T0 + 6000, 10), [], 'not before its next try');
      assert.deepEqual(await due.due(T0 + 65_000, 10), [{ tenantId: TN, id: 'an_due00001', createdBy: 't', attempts: 1 }]);
      assert.equal((await run('t', tx => tx.messaging.announcement(TN, 'an_due00001')))?.status, 'scheduled');
      await due.failed(TN, 'an_due00001', T0 + 66_000);
      assert.equal((await run('t', tx => tx.messaging.announcement(TN, 'an_due00001')))?.status, 'failed');
      assert.deepEqual(await due.due(T0 + 5000, 10), []);
    });

    test('a conversation: its two write in it; the guardian of its minor reads it unless they opted out; nobody else', async () => {
      const { run } = await school();
      await assert.rejects(
        run('u', tx => tx.messaging.addConversation(conv('cn_tl000001', 't', 'l', 't', 'l'))),
        'not one of the two',
      );
      assert.equal(await run('t', tx => tx.messaging.addConversation(conv('cn_tl000001', 't', 'l', 't', 'l'))), true);
      assert.equal(await run('l', tx => tx.messaging.addConversation(conv('cn_tl000002', 't', 'l', 'l', 'l'))), false, 'one per pair');
      await run('t', tx => tx.messaging.addMessage(msg('ms_tl000001', 'cn_tl000001', 't', T0 + 10)));
      await run('l', tx => tx.messaging.addMessage(msg('ms_tl000002', 'cn_tl000001', 'l', T0 + 20)));
      await assert.rejects(
        run('l', tx => tx.messaging.addMessage(msg('ms_tl000003', 'cn_tl000001', 't', T0 + 30))),
        'in their own name only',
      );
      await assert.rejects(
        run('g', tx => tx.messaging.addMessage(msg('ms_tl000004', 'cn_tl000001', 'g', T0 + 30))),
        'a watching guardian writes nothing',
      );
      assert.equal((await run('l', tx => tx.messaging.conversationOf(TN, 'l', 't')))?.id, 'cn_tl000001');
      assert.deepEqual(
        (await run('g', tx => tx.messaging.messages(TN, 'cn_tl000001', { limit: 10 }))).map(m => m.id),
        ['ms_tl000002', 'ms_tl000001'],
      );
      assert.equal((await run('g', tx => tx.messaging.conversations(TN, { limit: 10 }))).length, 1, 'the guardian sees it by default');
      for (const who of ['u', 's', 'a', 'x'])
        assert.equal(await run(who, tx => tx.messaging.conversation(TN, 'cn_tl000001')), null, `${who} reads nothing of it`);
      assert.deepEqual(await run('u', tx => tx.messaging.messages(TN, 'cn_tl000001', { limit: 10 })), []);
      assert.deepEqual([...(await run('t', tx => tx.messaging.authors(TN, 'cn_tl000001')))].sort(), ['l', 't']);
      assert.equal(await run('t', tx => tx.messaging.sentSince(TN, T0)), 1);
      assert.equal((await run('t', tx => tx.messaging.unread(TN, ['cn_tl000001']))).get('cn_tl000001'), 1);
      await run('t', tx => tx.messaging.markRead(TN, 'cn_tl000001', T0 + 25));
      await run('t', tx => tx.messaging.markRead(TN, 'cn_tl000001', T0 + 5));
      assert.equal(
        (await run('t', tx => tx.messaging.readMarks(TN, ['cn_tl000001']))).get('cn_tl000001'),
        T0 + 25,
        'a mark only moves forward',
      );
      assert.equal((await run('t', tx => tx.messaging.unread(TN, ['cn_tl000001']))).get('cn_tl000001'), 0);
      const c = await run('t', tx => tx.messaging.conversation(TN, 'cn_tl000001'));
      assert.ok(c);
      assert.equal(await run('t', tx => tx.messaging.saveConversation({ ...c, lastMessageAt: T0 + 30, revision: 2 }, 1)), true);
      assert.equal(
        await run('g', tx => tx.messaging.saveConversation({ ...c, lastMessageAt: T0 + 40, revision: 3 }, 2)),
        false,
        'a watcher changes nothing',
      );
      // the guardian opts out: they read it no more
      await run('g', tx =>
        tx.messaging.setGuardianRules({
          tenantId: TN,
          guardianId: 'g',
          wardId: 'l',
          staffContact: 'school',
          peers: true,
          sees: false,
          updatedAt: T0,
        }),
      );
      assert.equal(await run('g', tx => tx.messaging.conversation(TN, 'cn_tl000001')), null);
      assert.deepEqual(await run('g', tx => tx.messaging.messages(TN, 'cn_tl000001', { limit: 10 })), []);
      assert.deepEqual((await run('t', tx => tx.messaging.pairFacts(TN, 'l', TODAY))).guardians[0]?.sees, false);
      if (name === 'memory') {
        // the sweep (S1-R2-08): past the period from its last message, the conversation goes with its messages and reads
        // (on PostgreSQL the sweep never runs ahead of the database's clock: tests/rls_isolation.py checks it there)
        const swept = await run('service:retention', tx => tx.retention.sweep(T0 + 30 + 731 * 86_400_000));
        assert.ok((swept['messages'] ?? 0) >= 3, JSON.stringify(swept));
        assert.equal(await run('t', tx => tx.messaging.conversation(TN, 'cn_tl000001')), null);
        assert.equal((await run('t', tx => tx.messaging.readMarks(TN, ['cn_tl000001']))).get('cn_tl000001'), undefined);
      }
    });

    test('the rules: a manager sets the school’s, every member reads them; a guardian sets theirs for their own ward only', async () => {
      const { run } = await school();
      assert.equal(await run('t', tx => tx.messaging.rules(TN)), null, 'none yet: the defaults apply');
      const rules = {
        tenantId: TN,
        learnersMayMessageLearners: true,
        learnersMayStart: false,
        minorContact: 'staff' as const,
        updatedBy: 'o',
        updatedAt: T0,
        revision: 1,
      };
      assert.equal(await run('t', tx => tx.messaging.saveRules({ ...rules, updatedBy: 't' }, 0)), false, 'a teacher sets none');
      assert.equal(await run('o', tx => tx.messaging.saveRules(rules, 0)), true);
      assert.equal(await run('o', tx => tx.messaging.saveRules({ ...rules, revision: 2 }, 0)), false, 'a stale revision');
      assert.equal((await run('l', tx => tx.messaging.rules(TN)))?.minorContact, 'staff');
      assert.equal(await run('x', tx => tx.messaging.rules(TN)), null);
      await assert.rejects(
        run('t', tx =>
          tx.messaging.setGuardianRules({
            tenantId: TN,
            guardianId: 't',
            wardId: 'l',
            staffContact: 'none',
            peers: false,
            sees: true,
            updatedAt: T0,
          }),
        ),
        'not their ward',
      );
      await assert.rejects(
        run('g', tx =>
          tx.messaging.setGuardianRules({
            tenantId: TN,
            guardianId: 'g',
            wardId: 'm',
            staffContact: 'none',
            peers: false,
            sees: true,
            updatedAt: T0,
          }),
        ),
        'not their ward either',
      );
      await run('g', tx =>
        tx.messaging.setGuardianRules({
          tenantId: TN,
          guardianId: 'g',
          wardId: 'l',
          staffContact: 'teachers',
          peers: false,
          sees: true,
          updatedAt: T0,
        }),
      );
      assert.deepEqual(
        (await run('g', tx => tx.messaging.guardianRules(TN))).map(r => `${r.wardId}:${r.staffContact}`),
        ['l:teachers'],
      );
      assert.deepEqual(await run('t', tx => tx.messaging.guardianRules(TN)), [], 'theirs only');
      assert.equal(
        (await run('t', tx => tx.messaging.pairFacts(TN, 'l', TODAY))).guardians[0]?.staffContact,
        'teachers',
        '… and the rules see it',
      );
    });
  });
}
