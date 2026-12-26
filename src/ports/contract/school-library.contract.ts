/// <reference types="node" />
/**
 * The SchoolLibraryStore contract (plan S1-LIB, docs/adr/078): every adapter passes it, with the same answers as
 * cloud/sql/institutions/044_school_library.sql and the generated policies. The staff read items and published
 * versions, learners nothing; a draft is its maker's and the approvers'; the workflow's steps and four eyes; publishing
 * supersedes the former version and moves the item's; one open version per item; a course copy once per source, class
 * and term. `make()` gives a fresh, empty unit of work.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ClassSpace } from '../../contracts/classroom.ts';
import type { Role } from '../../contracts/tenancy.ts';
import type { OrgUnit, UnitKind } from '../../contracts/school.ts';
import type { CourseCopy, LibraryItem, LibraryVersion } from '../../contracts/school-library.ts';
import { sampleTenant, type TenancyFactory } from './tenancy.contract.ts';
import type { ItemQuery } from '../school-library.ts';

const T0 = Date.UTC(2026, 11, 25, 9);
const TN = 'tn_library1';

const unit = (id: string, parentId: string | null, kind: UnitKind): OrgUnit => ({
  id,
  tenantId: TN,
  parentId,
  kind,
  name: `Unit ${id}`,
  code: null,
  classId: null,
  status: 'active',
  createdBy: 'o',
  createdAt: T0,
  archivedAt: null,
  updatedAt: T0,
  revision: 1,
});
const space = (id: string, by: string): ClassSpace => ({
  id,
  tenantId: TN,
  title: `Class ${id}`,
  unitId: null,
  createdBy: by,
  createdAt: T0,
});
const item = (id: string, unitId: string | null, by: string, over: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  tenantId: TN,
  unitId,
  kind: 'roadmap',
  title: `Item ${id}`,
  summary: null,
  subject: null,
  status: 'active',
  publishedVersion: null,
  createdBy: by,
  createdAt: T0,
  updatedAt: T0,
  revision: 1,
  ...over,
});
const version = (itemId: string, n: number, by: string, unitId: string | null = 'ou_maths01'): LibraryVersion => ({
  tenantId: TN,
  itemId,
  unitId,
  version: n,
  content: { kind: 'roadmap', roadmap: { roadmapId: 'cphys01', title: `Physics ${String(n)}` } },
  note: null,
  status: 'draft',
  madeBy: by,
  madeAt: T0 + n,
  submittedAt: null,
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  publishedBy: null,
  publishedAt: null,
});
const copy = (id: string, by: string, toClassId = 'cl_new0001'): CourseCopy => ({
  id,
  tenantId: TN,
  source: { kind: 'class', classId: 'cl_old0001', termId: 'cp_spring1' },
  toClassId,
  toTermId: 'cp_autumn1',
  made: { plans: ['lp_abcdef1'], assignments: [], roadmaps: [], rubrics: 0 },
  copiedBy: by,
  copiedAt: T0,
});

export function schoolLibraryContract(name: string, make: TenancyFactory): void {
  describe(`SchoolLibraryStore contract: ${name}`, () => {
    // o owns a school; root → maths and lang (departments). h heads maths (unit role admin there), k heads lang; t and u
    // teach (t the classes cl_old0001 and cl_new0001); s is staff; l learns; x is outside.
    async function school() {
      const run = await make();
      const s = sampleTenant(TN, 'o', { kind: 'school', structure: 'units', maxMembers: 3000 });
      await run('o', tx => tx.tenancy.createTenant(s.tenant, s.owner));
      const members: [string, Role][] = [
        ['h', 'teacher'],
        ['k', 'teacher'],
        ['t', 'teacher'],
        ['u', 'teacher'],
        ['s', 'staff'],
        ['l', 'learner'],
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
      await run('t', async tx => {
        await tx.classroom.createSpace(space('cl_old0001', 't'));
        await tx.classroom.createSpace(space('cl_new0001', 't'));
      });
      await run('o', async tx => {
        await tx.school.createUnit(unit('ou_root001', null, 'school'));
        await tx.school.createUnit(unit('ou_maths01', 'ou_root001', 'department'));
        await tx.school.createUnit(unit('ou_lang001', 'ou_root001', 'department'));
        for (const [id, u, p] of [
          ['ur_head001', 'ou_maths01', 'h'],
          ['ur_head002', 'ou_lang001', 'k'],
        ] as const)
          await tx.school.assignRole({
            id,
            tenantId: TN,
            unitId: u,
            personId: p,
            role: 'admin',
            grantedBy: 'o',
            grantedAt: T0,
            revokedBy: null,
            revokedAt: null,
          });
      });
      return run;
    }

    test('the staff read items; a draft is its maker’s and the approvers’; a learner and an outsider see nothing', async () => {
      const run = await school();
      await run('t', tx => tx.library.createItem(item('li_item0001', 'ou_maths01', 't'), version('li_item0001', 1, 't')));
      assert.equal((await run('t', tx => tx.library.version(TN, 'li_item0001', 1)))?.status, 'draft');
      assert.equal((await run('t', tx => tx.library.version(TN, 'li_item0001', 1)))?.unitId, 'ou_maths01');
      assert.equal((await run('s', tx => tx.library.item(TN, 'li_item0001')))?.id, 'li_item0001', 'staff read the item');
      assert.equal(await run('l', tx => tx.library.item(TN, 'li_item0001')), null, 'a learner never sees the library');
      assert.equal(await run('x', tx => tx.library.item(TN, 'li_item0001')), null);
      assert.equal(await run('u', tx => tx.library.version(TN, 'li_item0001', 1)), null, 'another teacher does not read a draft');
      assert.equal((await run('h', tx => tx.library.version(TN, 'li_item0001', 1)))?.version, 1, 'the head of its unit does');
      assert.equal(await run('k', tx => tx.library.version(TN, 'li_item0001', 1)), null, 'a head beside it does not');
      assert.equal((await run('o', tx => tx.library.version(TN, 'li_item0001', 1)))?.version, 1, 'a manager does');
      assert.deepEqual(await run('u', tx => tx.library.versionState(TN, 'li_item0001')), { last: 1, open: 'draft' });
      await assert.rejects(
        run('l', tx => tx.library.createItem(item('li_item0002', null, 'l'), version('li_item0002', 1, 'l', null))),
        'a learner makes no item',
      );
      await assert.rejects(
        run('u', tx => tx.library.addVersion(version('li_item0001', 2, 'u'))),
        'one version on its way at a time',
      );
    });

    test('the workflow: the maker sends, someone else who may approve decides, publishing supersedes', async () => {
      const run = await school();
      await run('t', tx => tx.library.createItem(item('li_item0001', 'ou_maths01', 't'), version('li_item0001', 1, 't')));
      const v1 = (await run('t', tx => tx.library.version(TN, 'li_item0001', 1))) as LibraryVersion;
      // a draft changes in its maker's hands only
      const changed = { ...v1, note: 'warm-up shorter' };
      assert.equal(await run('u', tx => tx.library.saveVersion(changed, 'draft')), false);
      assert.equal(await run('t', tx => tx.library.saveVersion(changed, 'draft')), true);
      const sent = { ...changed, status: 'submitted' as const, submittedAt: T0 + 10 };
      assert.equal(await run('t', tx => tx.library.saveVersion(sent, 'draft')), true);
      await assert.rejects(
        run('t', tx => tx.library.saveVersion({ ...sent, note: 'again' }, 'submitted')),
        'a sent version never changes',
      );
      // four eyes: not the maker (even as a manager would be), not a head beside it
      await assert.rejects(
        run('t', tx => tx.library.saveVersion({ ...sent, status: 'approved', decidedBy: 't', decidedAt: T0 + 20 }, 'submitted')),
      );
      assert.equal(
        await run('k', tx => tx.library.saveVersion({ ...sent, status: 'approved', decidedBy: 'k', decidedAt: T0 + 20 }, 'submitted')),
        false,
      );
      await assert.rejects(
        run('h', tx => tx.library.saveVersion({ ...sent, status: 'returned', decidedBy: 'h', decidedAt: T0 + 20 }, 'submitted')),
        'a returned version says why',
      );
      const approved = { ...sent, status: 'approved' as const, decidedBy: 'h', decidedAt: T0 + 20 };
      assert.equal(await run('h', tx => tx.library.saveVersion(approved, 'submitted')), true);
      assert.equal(await run('h', tx => tx.library.saveVersion(approved, 'submitted')), false, 'it moved on');
      const published = { ...approved, status: 'published' as const, publishedBy: 't', publishedAt: T0 + 30 };
      assert.equal(await run('t', tx => tx.library.saveVersion(published, 'approved')), true, 'its maker publishes once approved');
      const i = await run('u', tx => tx.library.item(TN, 'li_item0001'));
      assert.equal(i?.publishedVersion, 1);
      assert.equal((await run('u', tx => tx.library.version(TN, 'li_item0001', 1)))?.status, 'published', 'every staff member reads it');
      assert.deepEqual(await run('u', tx => tx.library.versionState(TN, 'li_item0001')), { last: 1, open: null });
      // the second version: made by another teacher, returned, then a third published supersedes the first
      await run('u', tx => tx.library.addVersion(version('li_item0001', 2, 'u')));
      const v2 = (await run('u', tx => tx.library.version(TN, 'li_item0001', 2))) as LibraryVersion;
      await run('u', tx => tx.library.saveVersion({ ...v2, status: 'submitted', submittedAt: T0 + 40 }, 'draft'));
      assert.equal(
        await run('h', tx =>
          tx.library.saveVersion(
            { ...v2, status: 'returned', submittedAt: T0 + 40, decidedBy: 'h', decidedAt: T0 + 50, decisionNote: 'Add the outcomes' },
            'submitted',
          ),
        ),
        true,
      );
      assert.deepEqual(
        (await run('h', tx => tx.library.versionsWith(TN, ['submitted', 'approved', 'returned'], 10))).map(v => v.version),
        [2],
      );
      await run('u', tx => tx.library.addVersion(version('li_item0001', 3, 'u')));
      const v3 = (await run('u', tx => tx.library.version(TN, 'li_item0001', 3))) as LibraryVersion;
      await run('u', tx => tx.library.saveVersion({ ...v3, status: 'submitted', submittedAt: T0 + 60 }, 'draft'));
      const a3 = { ...v3, status: 'approved' as const, submittedAt: T0 + 60, decidedBy: 'o', decidedAt: T0 + 70 };
      assert.equal(await run('o', tx => tx.library.saveVersion(a3, 'submitted')), true, 'a manager approves anywhere');
      assert.equal(
        await run('h', tx => tx.library.saveVersion({ ...a3, status: 'published', publishedBy: 'h', publishedAt: T0 + 80 }, 'approved')),
        true,
        'a head of the unit publishes',
      );
      assert.equal((await run('s', tx => tx.library.item(TN, 'li_item0001')))?.publishedVersion, 3);
      assert.equal((await run('s', tx => tx.library.version(TN, 'li_item0001', 1)))?.status, 'superseded');
      assert.deepEqual(
        (await run('s', tx => tx.library.versions(TN, 'li_item0001'))).map(v => `${String(v.version)}:${v.status}`),
        ['3:published', '1:superseded'],
        'staff read the published and superseded ones, not the returned one',
      );
    });

    test('items: by unit, kind, words, published; archived ones leave; an item keeps its unit', async () => {
      const run = await school();
      await run('t', async tx => {
        await tx.library.createItem(item('li_item0001', 'ou_maths01', 't', { title: 'Falling bodies' }), version('li_item0001', 1, 't'));
        await tx.library.createItem(item('li_item0002', null, 't', { title: 'School-wide reading' }), version('li_item0002', 1, 't', null));
        await tx.library.createItem(
          item('li_item0003', 'ou_lang001', 't', { title: 'Greek verbs' }),
          version('li_item0003', 1, 't', 'ou_lang001'),
        );
      });
      const ids = (q: ItemQuery) => run('u', tx => tx.library.items(TN, q)).then(xs => xs.map(i => i.id).sort());
      assert.deepEqual(await ids({ unitIds: ['ou_maths01', 'ou_root001', null], published: false, archived: false, limit: 10 }), [
        'li_item0001',
        'li_item0002',
      ]);
      assert.deepEqual(await ids({ q: 'greek', published: false, archived: false, limit: 10 }), ['li_item0003']);
      assert.deepEqual(await ids({ published: true, archived: false, limit: 10 }), [], 'nothing published yet');
      const i3 = (await run('t', tx => tx.library.item(TN, 'li_item0003'))) as LibraryItem;
      assert.equal(await run('u', tx => tx.library.saveItem({ ...i3, status: 'archived', revision: 2 }, 1)), false, 'not their item');
      assert.equal(await run('t', tx => tx.library.saveItem({ ...i3, status: 'archived', revision: 2 }, 1)), true);
      assert.deepEqual(await ids({ published: false, archived: false, limit: 10 }), ['li_item0001', 'li_item0002']);
      await assert.rejects(
        run('t', tx => tx.library.addVersion(version('li_item0003', 2, 't', 'ou_lang001'))),
        'an archived item takes none',
      );
      const i1 = (await run('t', tx => tx.library.item(TN, 'li_item0001'))) as LibraryItem;
      await assert.rejects(
        run('t', tx => tx.library.saveItem({ ...i1, unitId: 'ou_lang001', revision: 2 }, 1)),
        'an item keeps its unit',
      );
    });

    test('course copies: once per source, class and term; read by who made them, the class’s teachers and managers', async () => {
      const run = await school();
      assert.equal(await run('t', tx => tx.library.addCopy(copy('cc_copy0001', 't'))), true);
      assert.equal(await run('t', tx => tx.library.addCopy(copy('cc_copy0002', 't'))), false, 'the same copy again');
      await assert.rejects(
        run('u', tx => tx.library.addCopy(copy('cc_copy0003', 'u'))),
        'not a teacher of the class',
      );
      assert.equal((await run('t', tx => tx.library.copies(TN, 'cl_new0001'))).length, 1);
      assert.equal((await run('o', tx => tx.library.copies(TN, 'cl_new0001'))).length, 1);
      assert.deepEqual(await run('u', tx => tx.library.copies(TN, 'cl_new0001')), []);
      assert.deepEqual(await run('l', tx => tx.library.copies(TN, 'cl_new0001')), []);
      assert.deepEqual((await run('t', tx => tx.library.copies(TN, 'cl_new0001')))[0]?.source, {
        kind: 'class',
        classId: 'cl_old0001',
        termId: 'cp_spring1',
      });
    });
  });
}
