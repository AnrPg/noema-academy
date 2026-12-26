/**
 * Invitations on the operation bus (plan E1-INV, docs/adr/018): enrol.create_invitation, enrol.get_invitation,
 * enrol.accept_invitation and enrol.revoke_invitation, in the caller's unit of work.
 *
 *  · Who may invite is src/features/enrolment/domain/invitation.ts; row-level security keeps the same rules.
 *  · Accepting makes the membership and the enrolment in one transaction (EnrolmentStore.accept); the same person and
 *    invitation enrol once. A learner who says they are under the age of consent is marked so (iam's consent rules),
 *    and the answer asks for a guardian next.
 *  · Codes are guessed by nobody: 31^8 codes, the API's limit per caller, and on top a limit of failed lookups per
 *    person (`attempts`).
 * Every change and refusal is audited; events carry ids only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  invitationState,
  inviteCode,
  normaliseCode,
  INVITE_CODE_LENGTH,
  type Invitation,
  type InvitableRole,
} from '../../../contracts/enrolment.ts';
import type { RateLimiter } from '../../../ports/rate-limit.ts';
import type { AcceptRefusal, AcceptResult } from '../../../ports/enrolment.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { invitesAnyClass, mayInvite } from '../domain/invitation.ts';
import { mayRunClass } from '../../classroom/domain/space.ts';
import { audited } from '../../identity/application/access.ts';
import { tell } from '../../communication/application/notify.ts';
import type { CallContext, OperationBus } from '../../platform/application/operation-bus.ts';

type Accepted = Extract<AcceptResult, { status: 'enrolled' | 'already' }> & {
  readonly guardianNeeded: boolean;
  readonly events: readonly string[];
};

export interface InvitationDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  readonly random: (n: number) => Uint8Array;
  /** failed code lookups per person (none: no limit beyond the API's own) */
  readonly attempts?: RateLimiter;
}

const DAY = 86_400_000;
const iso = (t: number): string => new Date(t).toISOString();
const safeId = (prefix: string, raw: string): string => `${prefix}${raw.replace(/[^A-Za-z0-9_-]/g, '')}`;
/** where the app opens an invitation (the QR code is drawn from it on the device) */
export const joinPath = (code: string): string => `/#/join/${code}`;

const view = (i: Invitation, now: number): Record<string, unknown> => ({
  id: i.id,
  tenantId: i.tenantId,
  code: i.code,
  path: joinPath(i.code),
  role: i.role,
  ...(i.classId !== null ? { classId: i.classId } : {}),
  maxUses: i.maxUses,
  uses: i.uses,
  state: invitationState(i, now),
  ...(i.expiresAt !== null ? { expiresAt: iso(i.expiresAt) } : {}),
  createdBy: i.createdBy,
  createdAt: iso(i.createdAt),
});

const ACCEPT_REASONS: Readonly<Record<string, string>> = {
  revoked: 'the invitation was revoked',
  expired: 'the invitation has expired',
  used_up: 'the invitation has been used up',
  suspended: 'the tenant, or your membership in it, is suspended',
  full: 'the tenant has no room for more members',
  no_dpa: 'the tenant has not signed the data processing agreement in force yet',
};

export function handleInvitationOperations(bus: OperationBus, d: InvitationDeps): void {
  // `id`: an event that stands for one fact (an enrolment, a revocation) has an id of its own, so telling it again is the
  // same event (the outbox writes an event id once)
  const event = (ctx: CallContext, type: string, subject: string, tenant: string, data: unknown, id = d.newId()): CloudEvent => ({
    specversion: '1.0',
    id,
    source: '/noema/enrol',
    type,
    subject,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = async (
    tx: TenancyTx,
    ctx: CallContext,
    now: number,
    tenantId: string,
    action: string,
    target: string | null,
    reason: string,
  ) => {
    await tx.audit.append(
      { tenantId, action, target, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      now,
    );
  };
  const noTenant = (): NoemaError => new NoemaError('state.not_found', 'no tenant', { params: { entity: 'tenant' } });
  const noCode = (): NoemaError => new NoemaError('state.not_found', 'no invitation with this code', { params: { entity: 'invitation' } });
  /** a failed code lookup counts against the person; over the limit, rate.limited */
  const tried = async (person: string): Promise<NoemaError | null> => {
    if (!d.attempts) return null;
    const r = await d.attempts.take(`invite:${person}`);
    return r.allowed
      ? null
      : new NoemaError('rate.limited', `too many codes tried: try again in ${String(r.resetSec)} s`, {
          params: { retryAfterMs: r.resetSec * 1000 },
        });
  };
  const blocked = async (person: string): Promise<NoemaError | null> => {
    if (!d.attempts) return null;
    const r = await d.attempts.take(`invite:${person}`, 0);
    return r.allowed && r.remaining > 0
      ? null
      : new NoemaError('rate.limited', `too many codes tried: try again in ${String(r.resetSec)} s`, {
          params: { retryAfterMs: r.resetSec * 1000 },
        });
  };

  bus.handle(
    'enrol.create_invitation',
    async (input: { tenantId: string; role: InvitableRole; classId?: string; maxUses?: number; days?: number }, ctx) => {
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const [tenant, m] = await Promise.all([tx.tenancy.getTenant(input.tenantId), tx.tenancy.myMembership(input.tenantId)]);
        const no = mayInvite(person, input.role, tenant, m);
        if (no) {
          await denied(tx, ctx, now, input.tenantId, 'enrol.create_invitation', null, no);
          return err(
            no === 'not_member'
              ? noTenant()
              : new NoemaError('auth.forbidden', `enrol.create_invitation refused (${no})`, {
                  params: { action: 'enrol.create_invitation', reason: no },
                }),
          );
        }
        // an invitation into a class: the class is the tenant's, and the person teaches it, manages the tenant, or is the
        // office inviting a learner
        if (input.classId !== undefined) {
          // the office sees a class it does not teach through the school's tree (where the class is placed), as life.ts
          const c = await tx.classroom.space(input.classId);
          const there = c
            ? c.tenantId === input.tenantId
            : invitesAnyClass(input.role, m) && (await tx.school.unitOfClass(input.tenantId, input.classId)) !== null;
          if (!there) {
            await denied(tx, ctx, now, input.tenantId, 'enrol.create_invitation', input.classId, 'not_found');
            return err(new NoemaError('state.not_found', `no class ${input.classId}`, { params: { entity: 'class' } }));
          }
          const no = invitesAnyClass(input.role, m)
            ? null
            : mayRunClass(person, tenant, m, await tx.classroom.standing(input.tenantId, input.classId));
          if (no) {
            await denied(tx, ctx, now, input.tenantId, 'enrol.create_invitation', input.classId, no);
            return err(
              new NoemaError('auth.forbidden', `enrol.create_invitation refused (${no})`, {
                params: { action: 'enrol.create_invitation', reason: no },
              }),
            );
          }
        }
        // a new code until one is free (31^8 codes: a clash is rare)
        for (let tries = 0; tries < 5; tries++) {
          const i: Invitation = {
            id: safeId('iv_', d.newId()),
            tenantId: input.tenantId,
            code: inviteCode(d.random),
            role: input.role,
            classId: input.classId ?? null,
            maxUses: input.maxUses ?? (input.role === 'learner' ? 30 : 1),
            uses: 0,
            expiresAt: now + (input.days ?? 14) * DAY,
            status: 'active',
            createdBy: person,
            createdAt: now,
            revokedBy: null,
            revokedAt: null,
          };
          if (!(await tx.enrolment.createInvitation(i))) continue;
          await audited(tx, ctx, now, i.tenantId, 'enrol.create_invitation', i.id, [i.role]);
          const e = event(ctx, 'noema.enrol.InvitationCreated.v1', i.id, i.tenantId, {
            invitationId: i.id,
            tenantId: i.tenantId,
            role: i.role,
            ...(i.classId !== null ? { classId: i.classId } : {}),
          });
          await tx.outbox.append([e]);
          return ok({ data: view(i, now), events: [e.id] });
        }
        throw new Error('no free invitation code after 5 tries');
      });
    },
  );

  bus.handle('enrol.get_invitation', async (input: { code?: string; tenantId?: string; invitationId?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    if (input.code !== undefined) {
      const code = normaliseCode(input.code);
      const limited = await blocked(person);
      if (limited) return err(limited);
      const p = code.length === INVITE_CODE_LENGTH ? await d.transact(person, tx => tx.enrolment.preview(code, now)) : null;
      if (!p) {
        const over = await tried(person);
        return err(over ?? noCode());
      }
      return ok({
        data: {
          tenantId: p.tenantId,
          tenantName: p.tenantName,
          tenantKind: p.tenantKind,
          role: p.role,
          ...(p.classId !== null ? { classId: p.classId } : {}),
          state: p.state,
          ...(p.expiresAt !== null ? { expiresAt: iso(p.expiresAt) } : {}),
        },
      });
    }
    if (input.tenantId === undefined || input.invitationId === undefined)
      return err(new NoemaError('input.invalid', 'give a code, or a tenantId and an invitationId', { params: { field: 'code' } }));
    const { tenantId, invitationId } = input;
    return d.transact(person, async tx => {
      const i = await tx.enrolment.invitation(invitationId);
      if (!i || i.tenantId !== tenantId)
        return err(new NoemaError('state.not_found', `no invitation ${invitationId}`, { params: { entity: 'invitation' } }));
      return ok({
        data: {
          tenantId: i.tenantId,
          role: i.role,
          ...(i.classId !== null ? { classId: i.classId } : {}),
          state: invitationState(i, now),
          ...(i.expiresAt !== null ? { expiresAt: iso(i.expiresAt) } : {}),
          invitation: view(i, now),
        },
      });
    });
  });

  bus.handle('enrol.accept_invitation', async (input: { code: string; underAge?: boolean; displayName?: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    const code = normaliseCode(input.code);
    const limited = await blocked(person);
    if (limited) return err(limited);
    const r = await d.transact(person, async (tx): Promise<Accepted | { readonly status: AcceptRefusal }> => {
      const a = await tx.enrolment.accept(code, safeId('en_', d.newId()), now);
      if (!('tenantId' in a)) {
        if (a.status === 'not_found') return a;
        const p = await tx.enrolment.preview(code, now);
        if (p) await denied(tx, ctx, now, p.tenantId, 'enrol.accept_invitation', null, a.status);
        return a;
      }
      // the name they are shown by in the tenant, their own (S3-02); a name already set stays unless they give a new one
      const name = input.displayName?.trim().replace(/\s+/g, ' ');
      if (name) await tx.tenancy.setDisplayName(a.tenantId, name, now);
      let guardianNeeded = false;
      if (input.underAge && a.role === 'learner') {
        // the learner marks themselves (it only restricts them); a guardian of theirs consents next (iam, I1-CONS)
        if (!(await tx.consent.underAge(a.tenantId, person)))
          await tx.consent.markUnderAge({ tenantId: a.tenantId, personId: person, adultOn: null, markedBy: person, markedAt: now });
        guardianNeeded = true;
      }
      if (a.status === 'enrolled')
        await audited(tx, ctx, now, a.tenantId, 'enrol.accept_invitation', a.invitationId, [a.role, a.joined ? 'joined' : 'member']);
      // the one who invited them is told (once per enrolment; not when they are no longer a member)
      if (a.status === 'enrolled')
        await tell(tx, {
          tenantId: a.tenantId,
          kind: 'enrol.joined',
          params: { invitationId: a.invitationId, enrolmentId: a.enrolmentId },
          source: a.enrolmentId,
          by: person,
          at: now,
          to: [a.invitedBy],
          newId: d.newId,
        });
      // accepted again: the same event as the first time (its id is the enrolment's), written once
      const e = event(
        ctx,
        'noema.enrol.InvitationAccepted.v1',
        a.enrolmentId,
        a.tenantId,
        { invitationId: a.invitationId, tenantId: a.tenantId, enrolmentId: a.enrolmentId, personId: person, role: a.role },
        `ev_${a.enrolmentId}`,
      );
      await tx.outbox.append([e]);
      return { ...a, guardianNeeded, events: [e.id] };
    });
    if (!('tenantId' in r)) {
      if (r.status === 'not_found') return err((await tried(person)) ?? noCode());
      return err(
        new NoemaError('input.constraint', `cannot join: ${ACCEPT_REASONS[r.status] ?? r.status}`, { params: { rule: r.status } }),
      );
    }
    return ok({
      data: {
        tenantId: r.tenantId,
        invitationId: r.invitationId,
        enrolmentId: r.enrolmentId,
        role: r.role,
        joined: r.joined,
        already: r.status === 'already',
        guardianNeeded: r.guardianNeeded,
      },
      events: [...r.events],
      ...(r.guardianNeeded ? { nextActions: ['iam.request_guardian_consent'] } : {}),
    });
  });

  bus.handle('enrol.revoke_invitation', async (input: { tenantId: string; invitationId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const i = await tx.enrolment.invitation(input.invitationId);
      if (!i || i.tenantId !== input.tenantId) {
        if (await tx.tenancy.myMembership(input.tenantId))
          await denied(tx, ctx, now, input.tenantId, 'enrol.revoke_invitation', input.invitationId, 'not_found');
        return err(new NoemaError('state.not_found', `no invitation ${input.invitationId}`, { params: { entity: 'invitation' } }));
      }
      const revokedEvent = (): CloudEvent =>
        event(
          ctx,
          'noema.enrol.InvitationRevoked.v1',
          i.id,
          i.tenantId,
          { invitationId: i.id, tenantId: i.tenantId },
          `ev_revoked_${i.id}`,
        );
      if (i.status === 'revoked') {
        // revoked already: the same event again (written once)
        const e = revokedEvent();
        await tx.outbox.append([e]);
        return ok({ data: { id: i.id, state: 'revoked' }, events: [e.id] });
      }
      if (!(await tx.enrolment.revoke(i.id, now))) {
        // revoked by someone else meanwhile: done, the same event
        if ((await tx.enrolment.invitation(i.id))?.status === 'revoked') {
          const e = revokedEvent();
          await tx.outbox.append([e]);
          return ok({ data: { id: i.id, state: 'revoked' }, events: [e.id] });
        }
        await denied(tx, ctx, now, i.tenantId, 'enrol.revoke_invitation', i.id, 'not_allowed');
        return err(
          new NoemaError('auth.forbidden', 'enrol.revoke_invitation refused (not_allowed)', {
            params: { action: 'enrol.revoke_invitation', reason: 'not_allowed' },
          }),
        );
      }
      await audited(tx, ctx, now, i.tenantId, 'enrol.revoke_invitation', i.id);
      const e = revokedEvent();
      await tx.outbox.append([e]);
      return ok({ data: { id: i.id, state: 'revoked' }, events: [e.id] });
    });
  });
}
