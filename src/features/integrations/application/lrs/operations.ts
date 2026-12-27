/**
 * A school's learning record store on the operation bus (plan S1-LRS, docs/adr/097): integ.configure_lrs,
 * integ.get_lrs_status, integ.set_lrs_sending, integ.remove_lrs, integ.list_lrs_statements, integ.retry_lrs_statements.
 * Every call runs as the signed-in person in one unit of work, so row-level security applies and a change commits with its
 * event and its audit entry.
 *
 *  · The tenant's managers only (owner, admin), people only (an agent's or a service's call is refused: person_acts), behind
 *    the tenant's switch `lrs` (off: switched_off; the configuration and the record stay, nothing is queued or sent).
 *  · The credentials are sealed with the server's key (SecretBox, NOEMA_SECRETS_KEY) before the store sees them, and never
 *    shown back: the answer names the first characters of the key only. Without the server's key nothing is kept
 *    (no_secrets). The pseudonym key is made here (32 random bytes), sealed, and rotated on request.
 *  · The screen "Exports and learning record store" (UI-4, choice A: two cards) reads integ.get_lrs_status for its LRS card
 *    beside S1-REP's exports (integ.get_export); its layouts B and C use the same queries and commands.
 */
import { NoemaError } from '../../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../../kernel/result.ts';
import type { CloudEvent } from '../../../../contracts/events/cloudevents.ts';
import {
  DEFAULT_LRS_KINDS,
  defaultHomePage,
  LRS_KINDS,
  LRS_LIMITS as LL,
  type LrsActor,
  type LrsBasis,
  type LrsConfig,
  type LrsKind,
  type LrsRule,
  type LrsStatement,
  type LrsStatementStatus,
  type XapiVersion,
} from '../../../../contracts/lrs.ts';
import { holds, MANAGERS, type Tenant } from '../../../../contracts/tenancy.ts';
import type { SecretBox } from '../../../../ports/sso.ts';
import type { TenancyTx, TenancyUnitOfWork } from '../../../../ports/tenancy.ts';
import { audited, check } from '../../../identity/application/access.ts';
import { featureOn, switchedOff } from '../../../org/application/features.ts';
import type { CallContext, OperationBus } from '../../../platform/application/operation-bus.ts';
import { homePageProblem, keyHint, lrsEndpointProblem } from '../../domain/lrs/statements.ts';

export interface LrsDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** seals the credentials and the pseudonym key (null: NOEMA_SECRETS_KEY unset, nothing is kept) */
  readonly secrets: SecretBox | null;
  readonly random: (n: number) => Uint8Array;
}

const DAY = 86_400_000;
const iso = (t: number): string => new Date(t).toISOString();
const hex = (b: Uint8Array): string => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

export const lrsConfigView = (c: LrsConfig): Record<string, unknown> => ({
  tenantId: c.tenantId,
  endpoint: c.endpoint,
  version: c.version,
  actor: c.actor,
  homePage: c.homePage,
  kinds: [...c.kinds],
  basis: c.basis,
  status: c.status,
  keyHint: c.keyHint,
  updatedBy: c.updatedBy,
  updatedAt: iso(c.updatedAt),
  revision: c.revision,
  ...(c.lastSentAt !== null ? { lastSentAt: iso(c.lastSentAt) } : {}),
  ...(c.lastError !== null ? { lastError: c.lastError } : {}),
  ...(c.lastErrorAt !== null ? { lastErrorAt: iso(c.lastErrorAt) } : {}),
});
const statementView = (s: LrsStatement): Record<string, unknown> => ({
  id: s.id,
  kind: s.kind,
  object: s.object,
  objectId: s.objectId,
  status: s.status,
  attempts: s.attempts,
  occurredAt: iso(s.occurredAt),
  createdAt: iso(s.createdAt),
  ...(s.status === 'pending' ? { dueAt: iso(s.dueAt) } : {}),
  ...(s.sentAt !== null ? { sentAt: iso(s.sentAt) } : {}),
  ...(s.lastStatus !== null ? { lastStatus: s.lastStatus } : {}),
  ...(s.lastError !== null ? { lastError: s.lastError } : {}),
});

/** where credentials sent to an address go (null: not an address) */
const originOf = (url: string): string | null => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

export function handleLrsOperations(bus: OperationBus, d: LrsDeps): void {
  const event = (ctx: CallContext, name: string, tenant: string, data: unknown): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/integ',
    type: `noema.integ.${name}.v1`,
    subject: tenant,
    time: iso(d.now()),
    datacontenttype: 'application/json',
    tenantid: tenant,
    ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
    data,
  });
  const denied = (tx: TenancyTx, ctx: CallContext, tenantId: string, op: string, reason: string) =>
    tx.audit.append(
      { tenantId, action: op, target: tenantId, outcome: 'denied', reasons: [reason], correlationId: ctx.correlationId ?? null },
      d.now(),
    );
  const refuse = async (
    tx: TenancyTx,
    ctx: CallContext,
    tenantId: string,
    op: string,
    rule: LrsRule,
    message: string,
  ): Promise<Result<never>> => {
    await denied(tx, ctx, tenantId, op, rule);
    return err(new NoemaError('input.constraint', message, { params: { rule } }));
  };
  const forbidden = (op: string, reason: string): NoemaError =>
    new NoemaError('auth.forbidden', `${op} refused (${reason})`, { params: { action: op, reason } });
  const stale = (revision: number): NoemaError =>
    new NoemaError('state.stale_revision', `it is at revision ${String(revision)}`, { params: { revision } });

  /** a member (else not found), the switch on, a person, a manager; with `write`, not being erased */
  const gate = async (tx: TenancyTx, ctx: CallContext, op: string, tenantId: string, write: boolean): Promise<Result<Tenant>> => {
    const member = await check(tx, ctx.principal.id, 'tenant.read', { tenantId }, { now: d.now() }, 'tenant', ctx.correlationId);
    if (!member.ok) return member;
    if (!(await featureOn(tx, tenantId, 'lrs'))) {
      await denied(tx, ctx, tenantId, op, 'switched_off');
      return err(switchedOff(op));
    }
    if (ctx.principal.kind === 'agent' || ctx.principal.kind === 'service') {
      await denied(tx, ctx, tenantId, op, 'person_acts');
      return err(forbidden(op, 'person_acts'));
    }
    if (!holds(await tx.tenancy.myMembership(tenantId), MANAGERS)) {
      await denied(tx, ctx, tenantId, op, 'not_allowed');
      return err(forbidden(op, 'not_allowed'));
    }
    if (write && !(await tx.classroom.writable(tenantId))) {
      await denied(tx, ctx, tenantId, op, 'erasing');
      return err(
        new NoemaError('input.constraint', 'Your data in this institution is being erased: nothing is written in your name now.', {
          params: { rule: 'erasing' },
        }),
      );
    }
    return ok(member.value.tenant as Tenant);
  };

  bus.handle(
    'integ.configure_lrs',
    async (
      input: {
        tenantId: string;
        endpoint: string;
        version: XapiVersion;
        key?: string;
        secret?: string;
        actor?: LrsActor;
        homePage?: string;
        kinds?: LrsKind[];
        basis?: LrsBasis;
        rotatePseudonyms?: boolean;
        revision: number;
      },
      ctx,
    ) => {
      const op = 'integ.configure_lrs';
      const person = ctx.principal.id;
      const now = d.now();
      return d.transact(person, async tx => {
        const g = await gate(tx, ctx, op, input.tenantId, true);
        if (!g.ok) return g;
        if (!d.secrets) return refuse(tx, ctx, input.tenantId, op, 'no_secrets', 'The server cannot keep secrets now: ask the operator.');
        const endpoint = input.endpoint.trim().replace(/\/+$/, '');
        if (lrsEndpointProblem(endpoint))
          return refuse(tx, ctx, input.tenantId, op, 'endpoint', 'The address of the LRS must be https and a public name.');
        const homePage = (input.homePage ?? '').trim() || null;
        if (homePage !== null && homePageProblem(homePage))
          return refuse(tx, ctx, input.tenantId, op, 'home_page', 'The home page must be an https address.');
        const was = await tx.lrs.config(input.tenantId);
        if ((was?.revision ?? 0) !== input.revision) return err(stale(was?.revision ?? 0));
        const giving = input.key !== undefined || input.secret !== undefined;
        // the credentials go to the endpoint: one on another origin gets them only given again (phase-4 review S1-04)
        const moved = was !== null && originOf(was.endpoint) !== originOf(endpoint);
        if ((giving && (!input.key || !input.secret)) || ((!was || moved) && !giving))
          return refuse(tx, ctx, input.tenantId, op, 'credentials_needed', 'Give both the key and the secret of the LRS.');
        const kinds = input.kinds ? LRS_KINDS.filter(k => input.kinds?.includes(k)) : (was?.kinds ?? DEFAULT_LRS_KINDS);
        const credentials = giving ? await d.secrets.seal(`${input.key ?? ''}:${input.secret ?? ''}`) : null;
        const rotate = !was || input.rotatePseudonyms === true;
        const pseudonymKey = rotate ? await d.secrets.seal(hex(d.random(32))) : null;
        const c: LrsConfig = {
          tenantId: input.tenantId,
          endpoint,
          version: input.version,
          actor: input.actor ?? was?.actor ?? 'pseudonym',
          homePage: homePage ?? was?.homePage ?? defaultHomePage(input.tenantId),
          kinds,
          basis: input.basis ?? was?.basis ?? 'school',
          status: was?.status ?? 'active',
          keyHint: giving ? keyHint(input.key ?? '') : (was?.keyHint ?? '…'),
          createdBy: was?.createdBy ?? person,
          createdAt: was?.createdAt ?? now,
          updatedBy: person,
          updatedAt: now,
          revision: input.revision + 1,
          lastSentAt: was?.lastSentAt ?? null,
          lastError: giving ? null : (was?.lastError ?? null),
          lastErrorAt: giving ? null : (was?.lastErrorAt ?? null),
        };
        if (!(await tx.lrs.saveConfig(c, { credentials, pseudonymKey }, input.revision))) return err(stale(input.revision));
        // the audit keeps codes, never the address's secrets
        await audited(tx, ctx, now, input.tenantId, op, input.tenantId, [
          was ? 'changed' : 'created',
          c.version,
          c.actor,
          c.basis,
          ...c.kinds,
          ...(giving ? ['credentials'] : []),
          ...(rotate && was ? ['pseudonyms_rotated'] : []),
        ]);
        const e = event(ctx, 'LrsConfigured', input.tenantId, { tenantId: input.tenantId, revision: c.revision, rotated: rotate && !!was });
        await tx.outbox.append([e]);
        return ok({ data: { config: lrsConfigView(c), pseudonymsRotated: rotate && !!was }, events: [e.id] });
      });
    },
  );

  bus.handle('integ.get_lrs_status', async (input: { tenantId: string }, ctx) => {
    const op = 'integ.get_lrs_status';
    const now = d.now();
    return d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, false);
      if (!g.ok) return g;
      const c = await tx.lrs.config(input.tenantId);
      const since = now - 30 * DAY;
      const counts = await tx.lrs.counts(input.tenantId, since);
      return ok({
        data: { configured: c !== null, ...(c ? { config: lrsConfigView(c) } : {}), counts, since: iso(since), at: iso(now) },
      });
    });
  });

  bus.handle('integ.set_lrs_sending', async (input: { tenantId: string; sending: boolean; revision: number }, ctx) => {
    const op = 'integ.set_lrs_sending';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const was = await tx.lrs.config(input.tenantId);
      if (!was) return refuse(tx, ctx, input.tenantId, op, 'not_configured', 'The school has no learning record store.');
      if (was.revision !== input.revision) return err(stale(was.revision));
      const status = input.sending ? 'active' : 'paused';
      if (was.status === status) return ok({ data: { config: lrsConfigView(was) }, noop: true });
      const c: LrsConfig = { ...was, status, updatedBy: person, updatedAt: now, revision: was.revision + 1 };
      if (!(await tx.lrs.saveConfig(c, { credentials: null, pseudonymKey: null }, was.revision))) return err(stale(was.revision));
      await audited(tx, ctx, now, input.tenantId, op, input.tenantId, [status]);
      const e = event(ctx, 'LrsSendingSet', input.tenantId, { tenantId: input.tenantId, sending: input.sending, revision: c.revision });
      await tx.outbox.append([e]);
      return ok({ data: { config: lrsConfigView(c) }, events: [e.id] });
    });
  });

  bus.handle('integ.remove_lrs', async (input: { tenantId: string }, ctx) => {
    const op = 'integ.remove_lrs';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      const cancelled = await tx.lrs.removeConfig(input.tenantId, now);
      if (cancelled === null) return ok({ data: { removed: false, cancelled: 0 }, noop: true });
      await audited(tx, ctx, now, input.tenantId, op, input.tenantId, [String(cancelled)]);
      const e = event(ctx, 'LrsRemoved', input.tenantId, { tenantId: input.tenantId, cancelled });
      await tx.outbox.append([e]);
      return ok({ data: { removed: true, cancelled }, events: [e.id] });
    });
  });

  bus.handle('integ.list_lrs_statements', async (input: { tenantId: string; status?: LrsStatementStatus; limit?: number }, ctx) => {
    const op = 'integ.list_lrs_statements';
    return d.transact(ctx.principal.id, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, false);
      if (!g.ok) return g;
      const rows = await tx.lrs.statements(input.tenantId, {
        ...(input.status ? { status: input.status } : {}),
        limit: Math.min(input.limit ?? 50, LL.maxList),
      });
      return ok({ data: { statements: rows.map(statementView) } });
    });
  });

  bus.handle('integ.retry_lrs_statements', async (input: { tenantId: string; cancelled?: boolean }, ctx) => {
    const op = 'integ.retry_lrs_statements';
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const g = await gate(tx, ctx, op, input.tenantId, true);
      if (!g.ok) return g;
      if (!(await tx.lrs.config(input.tenantId)))
        return refuse(tx, ctx, input.tenantId, op, 'not_configured', 'The school has no learning record store.');
      const retried = await tx.lrs.retry(input.tenantId, now, { cancelled: input.cancelled ?? false, limit: LL.maxRetry });
      if (!retried) return ok({ data: { retried: 0 }, noop: true });
      await audited(tx, ctx, now, input.tenantId, op, input.tenantId, [String(retried)]);
      const e = event(ctx, 'LrsStatementsRetried', input.tenantId, { tenantId: input.tenantId, retried });
      await tx.outbox.append([e]);
      return ok({ data: { retried }, events: [e.id] });
    });
  });
}
