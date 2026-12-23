/**
 * Group work on the operation bus (plan A1-ASG, part 5, docs/adr/039): assign.form_groups, in the caller's unit of work.
 *
 *  · A class's teachers and the tenant's managers form an assignment's groups of the learners it is for, by hand or at
 *    random, in their own name, until work on it has started; forming them again replaces them, an empty list leaves
 *    it as each learner's own work. Row-level security and the triggers of 016_groups.sql keep the same rules.
 *  · Learners not put in a group work on their own.
 * Every change and refusal is audited; events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import type { Group } from '../../../contracts/groups.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited } from '../../identity/application/access.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';
import { addressedTo, mayRunAssignments } from '../domain/assignment.ts';
import { groupsProblem, randomGroups } from '../domain/groups.ts';

export interface GroupDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;

export const groupView = (g: Group): Record<string, unknown> => ({
  id: g.id,
  number: g.number,
  ...(g.name !== null ? { name: g.name } : {}),
  members: g.members,
});

interface FormInput {
  readonly tenantId: string;
  readonly assignmentId: string;
  readonly groups?: readonly { readonly name?: string; readonly members: readonly string[] }[];
  readonly size?: number;
}

export function handleGroupOperations(bus: OperationBus, d: GroupDeps): void {
  const denied = (tx: TenancyTx, ctx: CallContext, now: number, tenantId: string, target: string | null, reason: string) =>
    tx.audit.append(
      { tenantId, action: 'assign.form_groups', target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      now,
    );
  const rule = (r: string, message: string): NoemaError => new NoemaError('input.constraint', message, { params: { rule: r } });

  bus.handle('assign.form_groups', async (input: FormInput, ctx) => {
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const writable = await tx.classroom.writable(input.tenantId);
      const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
      if (!m || !tenant) return err(new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } }));
      const a = await tx.assign.get(input.assignmentId);
      if (!a || a.tenantId !== input.tenantId) {
        await denied(tx, ctx, now, input.tenantId, input.assignmentId, 'not_found');
        return err(new NoemaError('state.not_found', `no assignment ${input.assignmentId}`, { params: { entity: 'assignment' } }));
      }
      const no = mayRunAssignments(ctx.principal.id, tenant, m, await tx.classroom.standing(input.tenantId, a.classId));
      if (no) {
        await denied(tx, ctx, now, input.tenantId, a.id, no);
        return err(
          no === 'not_member'
            ? new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } })
            : new NoemaError('auth.forbidden', `assign.form_groups refused (${no})`, {
                params: { action: 'assign.form_groups', reason: no },
              }),
        );
      }
      if (!writable) {
        await denied(tx, ctx, now, input.tenantId, a.id, 'erasing');
        return err(rule('erasing', 'your data in this tenant is being erased'));
      }
      if ((await tx.submit.forAssignment(a.id)).length)
        return err(rule('work_started', 'work on it has started: the groups stay as they are'));
      // the learners it is for: the class's learners it is addressed to
      const learners = (await tx.classroom.members(a.classId))
        .filter(e => e.role === 'learner' && e.until === null && addressedTo(a, e.personId))
        .map(e => e.personId);
      let formed: { name: string | null; members: string[] }[];
      if (input.groups !== undefined) {
        const bad = groupsProblem(
          input.groups.map(g => g.members),
          learners,
        );
        if (bad) return err(rule(bad, 'groups of the learners the work is for, each in one group, 1 to 10 a group'));
        formed = input.groups.map(g => ({ name: g.name ?? null, members: [...g.members] }));
      } else if (input.size !== undefined) {
        formed = randomGroups(learners, input.size, `${a.id}:${d.newId()}`).map(members => ({ name: null, members }));
      } else return err(rule('groups_or_size', 'give the groups, or a size to form them at random'));
      const groups: Group[] = formed.map((g, i) => ({
        id: safeId('gp_', d.newId()),
        tenantId: a.tenantId,
        classId: a.classId,
        assignmentId: a.id,
        number: i + 1,
        name: g.name,
        members: g.members,
        formedBy: ctx.principal.id,
        formedAt: now,
      }));
      await tx.assign.setGroups(a.id, groups);
      await audited(tx, ctx, now, a.tenantId, 'assign.form_groups', a.id, [
        String(groups.length),
        input.groups !== undefined ? 'manual' : 'random',
      ]);
      const e: CloudEvent = {
        specversion: '1.0',
        id: d.newId(),
        source: '/noema/assign',
        type: 'noema.assign.GroupsFormed.v1',
        subject: a.id,
        time: iso(now),
        datacontenttype: 'application/json',
        tenantid: a.tenantId,
        ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
        data: { assignmentId: a.id, groupIds: groups.map(g => g.id), tenantId: a.tenantId },
      };
      await tx.outbox.append([e]);
      return ok({ data: { assignmentId: a.id, groups: groups.map(groupView) }, events: [e.id] });
    });
  });
}
