/**
 * The data processing agreement on the operation bus (plan I1-CONS, docs/adr/023; GDPR art. 28): audit.sign_dpa (the
 * tenant's owner signs the version in force, DPA_VERSION, once) and audit.get_dpa (any member sees whether that
 * version is signed; the newest signature is shown either way). The signer's name and role stay in the signature; the
 * event carries ids and the version only.
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import { DPA_VERSION, type DpaSignature } from '../../../contracts/consent.ts';
import type { TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import { audited, check } from '../../identity/application/access.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';

export interface DpaDeps {
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
}

const iso = (t: number): string => new Date(t).toISOString();
const view = (s: DpaSignature | null): Record<string, unknown> =>
  s
    ? {
        signed: s.textVersion === DPA_VERSION,
        currentVersion: DPA_VERSION,
        textVersion: s.textVersion,
        signedBy: s.signedBy,
        signerName: s.signerName,
        signerRole: s.signerRole,
        signedAt: iso(s.signedAt),
      }
    : { signed: false, currentVersion: DPA_VERSION };

export function handleDpaOperations(bus: OperationBus, d: DpaDeps): void {
  bus.handle('audit.sign_dpa', async (input: { tenantId: string; textVersion: string; signerName: string; signerRole: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'dpa.sign', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      if (input.textVersion !== DPA_VERSION)
        return err(
          new NoemaError('input.constraint', `the DPA in force is ${DPA_VERSION}, not ${input.textVersion}`, {
            params: { rule: 'not_current' },
          }),
        );
      const s: DpaSignature = {
        tenantId: input.tenantId,
        textVersion: input.textVersion,
        signedBy: person,
        signerName: input.signerName.trim(),
        signerRole: input.signerRole.trim(),
        signedAt: now,
      };
      // a version is signed once (an earlier one, or a signing that got there first, answers the same)
      if (!(await tx.consent.signDpa(s)))
        return err(
          new NoemaError('input.constraint', `the DPA ${input.textVersion} is signed already`, { params: { rule: 'already_signed' } }),
        );
      await audited(tx, ctx, now, s.tenantId, 'audit.sign_dpa', s.tenantId, [s.textVersion]);
      const e: CloudEvent = {
        specversion: '1.0',
        id: d.newId(),
        source: '/noema/audit',
        type: 'noema.audit.DpaSigned.v1',
        subject: s.tenantId,
        time: iso(now),
        datacontenttype: 'application/json',
        tenantid: s.tenantId,
        ...(ctx.correlationId ? { correlationid: ctx.correlationId } : {}),
        data: { tenantId: s.tenantId, textVersion: s.textVersion },
      };
      await tx.outbox.append([e]);
      return ok({ data: view(s), events: [e.id] });
    });
  });

  bus.handle('audit.get_dpa', async (input: { tenantId: string }, ctx) => {
    const person = ctx.principal.id;
    const now = d.now();
    return d.transact(person, async tx => {
      const allowed = await check(tx, person, 'tenant.read', { tenantId: input.tenantId }, { now }, 'tenant', ctx.correlationId);
      if (!allowed.ok) return allowed;
      return ok({ data: view(await tx.consent.dpa(input.tenantId)) });
    });
  });
}
