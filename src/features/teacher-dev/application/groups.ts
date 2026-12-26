/**
 * Practice groups on the operation bus (plan TD1-SIM, code Τ5, docs/adr/100), in the caller's unit of work:
 * tdev.join_practice_group, tdev.leave_practice_group and tdev.list_practice_groups.
 *
 *  · One group per subject in a tenant, made by its first member (the subject folded: domain/groups.ts); the tenant's
 *    subjects (its settings, docs/adr/049) are offered to start one.
 *  · A group is open to the tenant's teaching staff: they see the groups and who is in each, never anything of a member's
 *    training. A group is a pool of observers (tdev.list_observations suggests its members).
 */
import { err, ok } from '../../../kernel/result.ts';
import type { GroupMember, PracticeGroup } from '../../../contracts/tdev-community.ts';
import type { TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import { subjectKey, subjectLabel } from '../domain/groups.ts';
import { namesOf } from './observation.ts';
import { iso, notFound, rule, safeId, stale, tdevEvent } from './progress.ts';
import { trainingGate } from './gate.ts';

export interface GroupDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const groupView = (g: PracticeGroup, members: readonly GroupMember[], names: ReadonlyMap<string, string | null>, me: string) => {
  const mine = members.filter(m => m.groupId === g.id);
  return {
    id: g.id,
    subject: g.subject,
    createdAt: iso(g.createdAt),
    mine: mine.some(m => m.personId === me),
    members: mine.map(m => ({
      personId: m.personId,
      ...(names.get(m.personId) ? { displayName: names.get(m.personId) } : {}),
      joinedAt: iso(m.joinedAt),
    })),
  };
};

export function handlePracticeGroupOperations(bus: OperationBus, d: GroupDeps): void {
  bus.handle('tdev.join_practice_group', async (input: { tenantId: string; subject: string }, ctx) => {
    const now = d.now();
    const me = ctx.principal.id;
    const label = subjectLabel(input.subject);
    const key = label ? subjectKey(label) : '';
    if (!label || !key) return err(rule('subject', 'a subject has a name'));
    return d.transact(me, async tx => {
      const no = await trainingGate(tx, ctx, now, 'tdev.join_practice_group', input.tenantId, true);
      if (no) return err(no);
      const store = tx.tdevCommunity;
      const find = async () => (await store.groups(input.tenantId)).find(g => g.subjectKey === key);
      let group = await find();
      let created = false;
      if (!group) {
        const fresh = {
          id: safeId('tpg_', d.newId()),
          tenantId: input.tenantId,
          subject: label,
          subjectKey: key,
          createdBy: me,
          createdAt: now,
        };
        created = await store.addGroup(fresh);
        // someone started the subject's group at the same moment: join theirs
        group = created ? fresh : await find();
        if (!group) return err(stale('practice_group'));
      }
      const joined = await store.join({ tenantId: input.tenantId, groupId: group.id, personId: me, joinedAt: now });
      const members = await store.members(input.tenantId, group.id);
      const names = await namesOf(
        tx,
        input.tenantId,
        members.map(m => m.personId),
      );
      const view = groupView(group, members, names, me);
      if (!joined) return ok({ data: { group: view, joined }, noop: true });
      const e = tdevEvent(d.newId, ctx, now, 'PracticeGroupJoined', group.id, input.tenantId, {
        tenantId: input.tenantId,
        groupId: group.id,
        created,
      });
      await tx.outbox.append([e]);
      return ok({ data: { group: view, joined }, events: [e.id] });
    });
  });

  bus.handle('tdev.leave_practice_group', async (input: { tenantId: string; groupId: string }, ctx) => {
    const now = d.now();
    const me = ctx.principal.id;
    return d.transact(me, async tx => {
      const no = await trainingGate(tx, ctx, now, 'tdev.leave_practice_group', input.tenantId, true);
      if (no) return err(no);
      if (!(await tx.tdevCommunity.groups(input.tenantId)).some(g => g.id === input.groupId))
        return err(notFound('practice_group', input.groupId));
      const left = await tx.tdevCommunity.leave(input.tenantId, input.groupId);
      if (!left) return ok({ data: { groupId: input.groupId, left }, noop: true });
      const e = tdevEvent(d.newId, ctx, now, 'PracticeGroupLeft', input.groupId, input.tenantId, {
        tenantId: input.tenantId,
        groupId: input.groupId,
      });
      await tx.outbox.append([e]);
      return ok({ data: { groupId: input.groupId, left }, events: [e.id] });
    });
  });

  bus.handle('tdev.list_practice_groups', async (input: { tenantId: string }, ctx) => {
    const now = d.now();
    const me = ctx.principal.id;
    return d.transact(me, async tx => {
      const no = await trainingGate(tx, ctx, now, 'tdev.list_practice_groups', input.tenantId, false);
      if (no) return err(no);
      const [groups, members, settings] = await Promise.all([
        tx.tdevCommunity.groups(input.tenantId),
        tx.tdevCommunity.members(input.tenantId),
        tx.org.settings(input.tenantId),
      ]);
      const names = await namesOf(tx, input.tenantId, [...new Set(members.map(m => m.personId))]);
      return ok({ data: { groups: groups.map(g => groupView(g, members, names, me)), subjects: settings?.subjects ?? [] } });
    });
  });
}
