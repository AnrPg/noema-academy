/**
 * Class spaces on the operation bus (plan C4-SPACE, docs/adr/018): class.create_space, class.list_spaces,
 * class.get_space, class.post, class.get_stream and class.attach_roadmap, in the caller's unit of work.
 *
 *  · Who may do what is src/features/classroom/domain/space.ts; row-level security keeps the same rules, so a learner
 *    reads only the classes they are enrolled in, whatever the API is asked.
 *  · A class's members come from enrolments (an invitation that names the class); its teachers are its maker, those
 *    enrolled as teachers and its maker's co-teachers.
 *  · A Roadmap attached twice is attached once, with the same event (its id is the attachment's).
 * Every change and refusal is audited; events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  classVaultFolder,
  MAX_STREAM_PAGE,
  type ClassPost,
  type ClassRoadmap,
  type ClassSpace,
  type PostAttachment,
} from '../../../contracts/classroom.ts';
import type { ClassStanding } from '../../../ports/classroom.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check } from '../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../org/application/features.ts';
import { schoolRule } from '../../org/application/school.ts';
import { cleanName, placementProblem } from '../../org/domain/tree.ts';
import { SCHOOL_LIMITS, type OrgUnit } from '../../../contracts/school.ts';
import { tell } from '../../communication/application/notify.ts';
import { heldBackRoadmaps } from '../../planning/application/schedule.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { mayCreateSpace, mayReadClasses, mayRunClass, type ClassRefusal } from '../domain/space.ts';

export interface ClassroomDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

const spaceView = (s: ClassSpace, standing: ClassStanding): Record<string, unknown> => ({
  id: s.id,
  tenantId: s.tenantId,
  title: s.title,
  ...(s.unitId !== null ? { unitId: s.unitId } : {}),
  createdBy: s.createdBy,
  createdAt: iso(s.createdAt),
  vaultFolder: classVaultFolder(s),
  teacher: standing.teacher,
});
const postView = (p: ClassPost): Record<string, unknown> => ({
  id: p.id,
  classId: p.classId,
  authorId: p.authorId,
  body: p.body,
  attachments: p.attachments,
  pinned: p.pinned,
  createdAt: iso(p.createdAt),
});
const roadmapView = (r: ClassRoadmap): Record<string, unknown> => ({
  roadmapId: r.roadmapId,
  title: r.title,
  attachedBy: r.attachedBy,
  attachedAt: iso(r.attachedAt),
});

export function handleClassroomOperations(bus: OperationBus, d: ClassroomDeps): void {
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown, id = d.newId()): CloudEvent => ({
    specversion: '1.0',
    id,
    source: '/noema/class',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, action: string, target: string | null, reason: string) =>
    tx.audit.append({ tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null }, now);
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noClass = (id: string): NoemaError => new NoemaError('state.not_found', `no class ${id}`, { params: { entity: 'class' } });
  const refusal = (action: string, no: ClassRefusal): NoemaError =>
    no === 'not_member' ? noTenant() : new NoemaError('auth.forbidden', `${action} refused (${no})`, { params: { action, reason: no } });

  /** the class, when the person may see it in that tenant, with where they stand in it */
  const visible = async (tx: TenancyTx, tenantId: string, classId: string) => {
    const s = await tx.classroom.space(classId);
    if (!s || s.tenantId !== tenantId) return null;
    return { space: s, standing: await tx.classroom.standing(tenantId, classId) };
  };

  /** nobody writes in a tenant's classes while their erasure is open (checked first: it holds the erasure off) */
  const erasing = (): NoemaError =>
    new NoemaError('input.constraint', 'your data in this tenant is being erased', { params: { rule: 'erasing' } });

  /** a read of the tenant's classes: a member; once the tenant is switched off, only a manager */
  const reading = async (tx: TenancyTx, person: string, tenantId: string): Promise<NoemaError | null> => {
    const [tenant, m] = await Promise.all([tx.tenancy.getTenant(tenantId), tx.tenancy.myMembership(tenantId)]);
    const no = mayReadClasses(person, tenant, m);
    return no ? refusal('class.read', no) : null;
  };

  /** a change to a class: refused (and audited) unless the person teaches it or manages the tenant */
  const running = async (tx: TenancyTx, ctx: CallContext, now: number, action: string, tenantId: string, classId: string) => {
    const writable = await tx.classroom.writable(tenantId);
    const [tenant, m, seen] = await Promise.all([
      tx.tenancy.getTenant(tenantId),
      tx.tenancy.myMembership(tenantId),
      visible(tx, tenantId, classId),
    ]);
    if (!seen) {
      if (m) await denied(tx, ctx, now, tenantId, action, classId, 'not_found');
      return { error: m ? noClass(classId) : noTenant() } as const;
    }
    const no = mayRunClass(ctx.principal.id, tenant, m, seen.standing);
    if (no) {
      await denied(tx, ctx, now, tenantId, action, classId, no);
      return { error: refusal(action, no) } as const;
    }
    if (!writable) {
      await denied(tx, ctx, now, tenantId, action, classId, 'erasing');
      return { error: erasing() } as const;
    }
    return { space: seen.space } as const;
  };

  bus.handle('class.create_space', async (input: { tenantId: string; title: string; unitId?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const writable = await tx.classroom.writable(input.tenantId);
      const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
      const no = mayCreateSpace(person, tenant, m);
      if (no) {
        if (m) await denied(tx, ctx, now, input.tenantId, 'class.create_space', null, no);
        return err(refusal('class.create_space', no));
      }
      if (!writable) {
        await denied(tx, ctx, now, input.tenantId, 'class.create_space', null, 'erasing');
        return err(erasing());
      }
      if (!input.title.trim()) return err(new NoemaError('input.constraint', 'a class needs a title', { params: { rule: 'title' } }));
      if (input.unitId !== undefined && tenant?.structure !== 'units')
        return err(
          new NoemaError('input.constraint', 'this tenant has one level: a class names no unit', { params: { rule: 'no_units' } }),
        );
      // a class's place in the school is the tree's (docs/adr/081): with a unit, the class's own unit of kind class goes
      // under it in the same unit of work, checked as org.create_unit checks a new unit (the school's switch, unit.manage
      // there or above, where a unit may sit)
      let parent: OrgUnit | null = null;
      if (input.unitId !== undefined) {
        const op = 'class.create_space';
        if (!(await featureOn(tx, input.tenantId, 'school'))) {
          await denied(tx, ctx, now, input.tenantId, op, input.unitId, 'switched_off');
          return err(switchedOff(op));
        }
        const may = await check(
          tx,
          person,
          'unit.manage',
          { tenantId: input.tenantId, unitId: input.unitId },
          { now },
          'unit',
          ctx.correlationId,
        );
        if (!may.ok) return may;
        parent = await tx.school.unit(input.tenantId, input.unitId);
        if (!parent)
          return err(new NoemaError('state.not_found', `no unit ${input.unitId}`, { params: { entity: 'unit', id: input.unitId } }));
        const no = placementProblem({
          kind: 'class',
          parent,
          hasRoot: true,
          parentDepth: (await tx.school.ancestors(input.tenantId, parent.id)).length - 1,
          classId: 'new',
          units: (await tx.school.units(input.tenantId, { archived: true })).length,
        });
        if (no) {
          await denied(tx, ctx, now, input.tenantId, op, input.unitId, no);
          return err(schoolRule(no));
        }
      }
      const s: ClassSpace = {
        id: safeId('cl_', d.newId()),
        tenantId: input.tenantId,
        title: input.title.trim(),
        unitId: null,
        createdBy: person,
        createdAt: now,
      };
      await tx.classroom.createSpace(s);
      await audited(tx, ctx, now, s.tenantId, 'class.create_space', s.id);
      const e = event(ctx, 'noema.class.ClassSpaceCreated.v1', s.id, s.tenantId, { classId: s.id, tenantId: s.tenantId });
      const events = [e];
      let placed = s;
      if (parent) {
        const u: OrgUnit = {
          id: safeId('ou_', d.newId()),
          tenantId: s.tenantId,
          parentId: parent.id,
          kind: 'class',
          name: cleanName(s.title).slice(0, SCHOOL_LIMITS.maxName),
          code: null,
          classId: s.id,
          status: 'active',
          createdBy: person,
          createdAt: now,
          archivedAt: null,
          updatedAt: now,
          revision: 1,
        };
        await tx.school.createUnit(u);
        await audited(tx, ctx, now, s.tenantId, 'org.create_unit', u.id, [u.kind]);
        events.push(
          event(ctx, 'noema.org.OrgUnitCreated.v1', u.id, s.tenantId, {
            tenantId: s.tenantId,
            unitId: u.id,
            parentId: u.parentId,
            kind: u.kind,
            classId: s.id,
          }),
        );
        placed = { ...s, unitId: u.id };
      }
      await tx.outbox.append(events);
      return ok({ data: spaceView(placed, { teacher: true, member: true }), events: events.map(x => x.id) });
    });
  });

  bus.handle('class.list_spaces', async (input: { tenantId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const no = await reading(tx, ctx.principal.id, input.tenantId);
      if (no) return err(no);
      const spaces = await tx.classroom.spaces(input.tenantId);
      // the person's standing in every class at once (S2-16), not two queries per class
      const standing = await tx.classroom.standings(input.tenantId);
      const views = spaces.map(s => spaceView(s, standing.get(s.id) ?? { teacher: false, member: false }));
      return ok({ data: { spaces: views } });
    }),
  );

  bus.handle('class.get_space', async (input: { tenantId: string; classId: string }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const no = await reading(tx, ctx.principal.id, input.tenantId);
      if (no) return err(no);
      const seen = await visible(tx, input.tenantId, input.classId);
      if (!seen) return err(noClass(input.classId));
      const [roadmaps, members, held] = await Promise.all([
        tx.classroom.roadmaps(seen.space.id),
        tx.classroom.members(seen.space.id),
        // a Roadmap whose publication has not opened yet is not shown to the learners (D1-SYL, docs/adr/080)
        heldBackRoadmaps(tx, input.tenantId, seen.space.id, d.now()),
      ]);
      return ok({
        data: {
          space: spaceView(seen.space, seen.standing),
          roadmaps: roadmaps.filter(r => !held.has(r.roadmapId)).map(roadmapView),
          members: members.map(e => ({ personId: e.personId, role: e.role, since: iso(e.from) })),
        },
      });
    }),
  );

  bus.handle(
    'class.post',
    async (input: { tenantId: string; classId: string; body: string; attachments?: readonly PostAttachment[]; pinned?: boolean }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const run = await running(tx, ctx, now, 'class.post', input.tenantId, input.classId);
        if ('error' in run) return err(run.error);
        const p = await tx.classroom.post({
          id: safeId('cp_', d.newId()),
          tenantId: input.tenantId,
          classId: input.classId,
          authorId: person,
          body: input.body,
          attachments: input.attachments ?? [],
          pinned: input.pinned ?? false,
          createdAt: now,
        });
        await audited(tx, ctx, now, p.tenantId, 'class.post', p.id, [p.classId]);
        // the class's current members hear of it in the app (and by e-mail if they chose so)
        const members = await tx.classroom.members(p.classId);
        await tell(tx, {
          tenantId: p.tenantId,
          kind: 'class.posted',
          params: { classId: p.classId, postId: p.id },
          source: p.id,
          by: person,
          at: now,
          to: members.filter(m => m.until === null).map(m => m.personId),
          newId: d.newId,
        });
        const e = event(ctx, 'noema.class.ClassPostCreated.v1', p.id, p.tenantId, {
          postId: p.id,
          classId: p.classId,
          tenantId: p.tenantId,
        });
        await tx.outbox.append([e]);
        return ok({ data: postView(p), events: [e.id] });
      });
    },
  );

  bus.handle('class.get_stream', async (input: { tenantId: string; classId: string; cursor?: string; limit?: number }, ctx) =>
    d.transact(ctx.principal.id, async tx => {
      const no = await reading(tx, ctx.principal.id, input.tenantId);
      if (no) return err(no);
      const seen = await visible(tx, input.tenantId, input.classId);
      if (!seen) return err(noClass(input.classId));
      const limit = Math.min(input.limit ?? 20, MAX_STREAM_PAGE);
      const before = input.cursor === undefined ? null : Number(input.cursor);
      const [posts, pinned] = await Promise.all([
        tx.classroom.stream(seen.space.id, before, limit + 1),
        before === null ? tx.classroom.pinned(seen.space.id) : Promise.resolve([]),
      ]);
      const page = posts.slice(0, limit);
      const last = page[page.length - 1];
      return ok({
        data: {
          ...(before === null ? { pinned: pinned.map(postView) } : {}),
          posts: page.map(postView),
          ...(posts.length > limit && last ? { next: String(last.seq) } : {}),
        },
      });
    }),
  );

  bus.handle('class.attach_roadmap', async (input: { tenantId: string; classId: string; roadmapId: string; title: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const run = await running(tx, ctx, now, 'class.attach_roadmap', input.tenantId, input.classId);
      if ('error' in run) return err(run.error);
      if (!input.title.trim())
        return err(new NoemaError('input.constraint', 'a Roadmap is attached with its title', { params: { rule: 'title' } }));
      const r: ClassRoadmap = {
        tenantId: input.tenantId,
        classId: input.classId,
        roadmapId: input.roadmapId,
        title: input.title.trim(),
        attachedBy: person,
        attachedAt: now,
      };
      const fresh = await tx.classroom.attach(r);
      const kept = fresh ? r : ((await tx.classroom.roadmaps(r.classId)).find(x => x.roadmapId === r.roadmapId) ?? r);
      if (fresh) await audited(tx, ctx, now, r.tenantId, 'class.attach_roadmap', r.classId, [r.roadmapId]);
      // attached again: the same event's id as the first time; it is written only for a new attachment
      const e = event(
        ctx,
        'noema.class.ClassRoadmapAttached.v1',
        r.classId,
        r.tenantId,
        { classId: r.classId, tenantId: r.tenantId, roadmapId: r.roadmapId },
        `ev_attached_${r.classId}_${r.roadmapId}`,
      );
      if (fresh) await tx.outbox.append([e]);
      return ok({ data: { classId: r.classId, roadmap: roadmapView(kept), already: !fresh }, events: [e.id] });
    });
  });
}
